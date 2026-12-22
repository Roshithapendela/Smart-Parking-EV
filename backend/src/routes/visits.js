import { Router } from "express";
import { randomBytes } from "node:crypto";
import { authenticated, administrator } from "./auth.js";
import { digest, limitAttempt } from "../services/accounts.js";
import {
  engine,
  accountTransaction,
  ServiceError,
} from "../services/engine.js";
import { publish } from "../services/lifecycle.js";

export const visits = Router();
const query = (sql, args) =>
  accountTransaction(async (db) => (await db.query(sql, args)).rows);
const now = () => Math.floor(Date.now() / 1000);
const int = (n) => Number.isSafeInteger(n) && n >= 0 && n <= 2147483647;
function requireValid(value) {
  if (!value) throw new ServiceError(400, "Invalid selection");
}
function owner(req) {
  if (req.user.role !== "CUSTOMER")
    throw new ServiceError(403, "Customer account required");
  return req.user.id;
}
visits.get("/calendar", authenticated, async (req, res) => {
  const { from, to, floor } = req.query;
  requireValid(
    [from, to].every((x) => typeof x === "string" && /^\d{1,11}$/.test(x)) &&
      +from < +to &&
      to - from <= 44 * 86400,
  );
  requireValid(
    floor === undefined || (typeof floor === "string" && int(+floor)),
  );
  const user = req.user.role === "ADMIN" ? null : req.user.id;
  const [result] = await query(
    `SELECT ARRAY(SELECT DISTINCT floor FROM parkvolt.parking_slots ORDER BY floor) floors,
 ARRAY(SELECT jsonb_build_object('id',b.id,'start',b.start,'end',b."end",'slot',b.slot,'floor',p.floor,
 'checked_in',b.checked_in,'status',b.status,'vehicle',h.vehicle)
 FROM parkvolt.reservations b JOIN parkvolt.parking_slots p ON p.id=b.slot
 LEFT JOIN parking_vehicle_history h ON h.kind='book' AND h.owner::text=b.customer AND h.request_id=b.id
 WHERE ($1::text IS NULL OR b.customer=$1) AND b.start<$3 AND b."end">$2
 AND ($4::integer IS NULL OR p.floor=$4) ORDER BY b.start,b.id) bookings`,
    [user, from, to, floor ?? null],
  );
  res.json(result);
});

visits.get("/availability", authenticated, async (req, res) => {
  const { start, end, floor, page = "0" } = req.query;
  requireValid(
    [start, end, floor, page].every(
      (x) => typeof x === "string" && /^\d{1,11}$/.test(x),
    ) &&
      int(+floor) &&
      +page <= 1000000 &&
      +start < +end &&
      +end > now(),
  );
  res.json(
    await query(
      `SELECT p.id,p.rate,p.ev FROM parkvolt.parking_slots p
 WHERE p.floor=$1 AND p.available AND NOT p.maintenance AND NOT EXISTS(
 SELECT FROM parkvolt.reservations r WHERE r.slot=p.id AND r.status='active' AND r.start<$3 AND r."end">$2)
 ORDER BY p.id COLLATE "C" LIMIT 25 OFFSET $4`,
      [floor, start, end, page * 24],
    ),
  );
});

visits.post("/passes", authenticated, async (req, res) => {
  const user = owner(req),
    id = req.body?.id;
  requireValid(typeof id === "string" && id.length <= 160);
  const token = randomBytes(32).toString("hex");
  const pass = await accountTransaction(async (db) => {
    if (process.env.DATABASE_URL)
      await db.query("SELECT pg_advisory_xact_lock(58792133)");
    await db.query("DELETE FROM parking_passes WHERE expires<=$1", [now()]);
    return (
      await db.query(
        `INSERT INTO parking_passes(booking,owner,digest,checkout,expires)
 SELECT id,$2::uuid,$3,checked_in,"end" FROM parkvolt.reservations
 WHERE id=$1 AND customer=$2::uuid::text AND status='active' AND "end">$4
 ON CONFLICT(booking) DO UPDATE SET digest=excluded.digest,owner=excluded.owner,checkout=excluded.checkout,expires=excluded.expires
 RETURNING checkout,expires`,
        [id, user, digest(token), now()],
      )
    ).rows[0];
  });
  if (!pass) throw new ServiceError(404, "Reservation unavailable");
  res.json({ ...pass, token });
});
visits.post(
  "/passes/verify",
  authenticated,
  administrator,
  async (req, res) => {
    await limitAttempt("passes:" + req.user.id, 120);
    const { token, checkout } = req.body ?? {};
    requireValid(
      typeof token === "string" &&
        /^[a-f0-9]{64}$/.test(token) &&
        typeof checkout === "boolean",
    );
    const hash = digest(token);
    req.auditId=checkout?"check-out":"check-in";
    const [pass] = await query(
      "SELECT booking FROM parking_passes WHERE digest=$1 AND checkout=$2",
      [hash, checkout],
    );
    const invalid = () =>
      new ServiceError(
        409,
        "Pass is invalid, already used or outside the reservation window",
      );
    if (!pass) throw invalid();
    req.auditId=pass.booking;
    // The conditional delete and worker command commit together under the journal lock.
    await engine(
      checkout ? "completeBooking" : "checkIn",
      [pass.booking],
      null,
      async (db) => {
        const result = await db.query(
          `DELETE FROM parking_passes p USING parkvolt.reservations b,parking_users u
 WHERE p.digest=$1 AND p.checkout=$2 AND p.booking=$3 AND b.id=p.booking AND p.owner::text=b.customer
 AND u.id=p.owner AND u.status='ACTIVE' AND b.status='active' AND b.checked_in=p.checkout
 AND b.start<=$4 AND b."end">$4 AND p.expires>$4 RETURNING p.booking`,
          [hash, checkout, pass.booking, now()],
        );
        if (!result.rows.length) throw invalid();
      },
    );
    res.json({ id: pass.booking, checkout });
  },
);

visits.get("/locate", authenticated, async (req, res) => {
  const cars = await query(
    `WITH mine AS (
 SELECT slot,id,'charge' kind FROM parkvolt.charging_sessions WHERE customer=$1 AND status='active'
 UNION ALL SELECT slot,id,'book' FROM parkvolt.reservations WHERE customer=$1 AND checked_in AND status='active')
 SELECT m.*,p.floor,(SELECT count(*)::int/12 FROM parkvolt.parking_slots x WHERE x.floor=p.floor AND x.id COLLATE "C"<p.id COLLATE "C") page,
 h.vehicle->>'registration' registration FROM mine m JOIN parkvolt.parking_slots p ON p.id=m.slot
 LEFT JOIN parking_vehicle_history h ON h.request_id=m.id AND h.kind=m.kind AND h.owner::text=$1 ORDER BY m.slot`,
    [owner(req)],
  );
  res.json(cars);
});

visits.put("/coordinates", authenticated, administrator, async (req, res) => {
  const { floor, page, positions, reverse } = req.body ?? {};
  requireValid(
    int(floor) &&
      int(page) &&
      page <= 1000000 &&
      typeof reverse === "boolean" &&
      Array.isArray(positions) &&
      positions.length <= 12 &&
      positions.length > 0 &&
      positions.every((x) => typeof x === "string" && x.length <= 160) &&
      new Set(positions).size === positions.length,
  );
  await accountTransaction(async (db) => {
    if (process.env.DATABASE_URL)
      await db.query("SELECT pg_advisory_xact_lock(58792133)");
    const { rows } = await db.query(
      'SELECT id FROM parkvolt.parking_slots WHERE floor=$1 ORDER BY id COLLATE "C" LIMIT 12 OFFSET $2',
      [floor, page * 12],
    );
    requireValid(
      rows.length === positions.length &&
        rows.every((r) => positions.includes(r.id)),
    );
    await db.query(
      `INSERT INTO parking_coordinates VALUES($1,$2,$3,$4) ON CONFLICT(floor,section)
 DO UPDATE SET positions=excluded.positions,reverse_lane=excluded.reverse_lane`,
      [floor, page, JSON.stringify(positions), reverse],
    );
  });
  publish("coordinates");
  res.json({ ok: true });
});
