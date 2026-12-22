import {revoked} from "../services/security.js";
import { Router } from "express";
import { randomUUID } from "node:crypto";
import { accountTransaction, ServiceError } from "../services/engine.js";
import { limitAttempt } from "../services/accounts.js";
import {
  changePassword,
  forgot,
  reset,
  invalidate,
  mailer,
} from "../services/passwords.js";
import { authenticated, administrator } from "./auth.js";

export const members = Router();
const connectors = ["CCS", "CCS1", "CCS2", "CHAdeMO", "Type1", "Type2", "NACS"];
const profile = "name,phone,preferred_connector,preferred_floor";
const columns = "id,registration,brand,model,colour,fuel,connector,body_style,is_default";
const customer = [
  authenticated,
  (req, res, next) => {
    if (req.user.role !== "CUSTOMER")
      throw new ServiceError(403, "Customer account required");
    next();
  },
];
function requireValue(condition, message = "Invalid details") {
  if (!condition) throw new ServiceError(400, message);
}
function clean(value, max = 60) {
  requireValue(
    typeof value === "string" &&
      value.trim() &&
      value.length <= max &&
      !/[\x00-\x1f]/.test(value),
  );
  return value.trim();
}
function uuid(id) {
  requireValue(
    /^[a-f\d]{8}(?:-[a-f\d]{4}){3}-[a-f\d]{12}$/i.test(id),
    "Invalid ID",
  );
  return id;
}
const query = (sql, args) =>
  accountTransaction(async (db) => (await db.query(sql, args)).rows);
function first(rows) {
  if (!rows.length) throw new ServiceError(404, "Record not found");
  return rows[0];
}

for (const [prefix, role] of [["/auth","CUSTOMER"],["/auth/admin","ADMIN"]]) {
  members.post(prefix + "/forgot", async (req, res) => {
    await limitAttempt("forgot:" + req.ip, 30);
    await forgot(req.body?.email, req.app.locals.sendReset ?? mailer(), role);
    res.json({ ok: true });
  });
  members.post(prefix + "/reset", async (req, res) => {
    await limitAttempt("reset:" + req.ip, 30);
    await reset(req.body, role);
    res.json({ ok: true });
  });
}
members.post("/account/password", ...customer, async (req, res) => {
  await changePassword(req.user, req.body);
  res.json({ ok: true });
});
members.get("/account", ...customer, async (req, res) => {
  res.json(
    first(
      await query("SELECT " + profile + " FROM parking_users WHERE id=$1", [
        req.user.id,
      ]),
    ),
  );
});
members.put("/account", ...customer, async (req, res) => {
  const {
    name,
    phone,
    preferred_connector: connector,
    preferred_floor: floor,
  } = req.body ?? {};
  requireValue(
    typeof phone === "string" && (!phone || /^\+?[0-9]{7,15}$/.test(phone)),
    "Enter 7 to 15 digits with optional +",
  );
  requireValue(connector === "" || connectors.includes(connector));
  requireValue(
    floor === null ||
      (Number.isInteger(floor) && floor >= 0 && floor <= 2147483647),
  );
  res.json(
    first(
      await query(
        "UPDATE parking_users SET name=$2,phone=$3,preferred_connector=$4,preferred_floor=$5 WHERE id=$1 RETURNING " +
          profile,
        [req.user.id, clean(name, 100), phone, connector, floor],
      ),
    ),
  );
});
members.get("/vehicles", ...customer, async (req, res) => {
  res.json(
    await query(
      "SELECT " +
        columns +
        " FROM parking_vehicles WHERE owner=$1 ORDER BY registration",
      [req.user.id],
    ),
  );
});
async function save(req, res) {
  const { registration, brand, model, colour, fuel, connector } =
    req.body ?? {};
  const plate = clean(registration, 24).toUpperCase().replace(/[ -]/g, "");
  requireValue(
    /^[A-Z0-9]{3,16}$/.test(plate),
    "Use 3 to 16 letters or digits for registration",
  );
  requireValue(
    [
      "Electric",
      "Plug-in hybrid",
      "Petrol",
      "Diesel",
      "Hybrid",
      "CNG",
    ].includes(fuel),
  );
  requireValue(
    ["Electric", "Plug-in hybrid"].includes(fuel)
      ? connectors.includes(connector)
      : connector === "",
    "Check fuel and connector",
  );
  const style=req.body.body_style??"Sedan";
  requireValue(["Sedan","SUV","Hatchback","Coupe"].includes(style));
  const edit = req.method === "PUT";
  const sql = edit
    ? "UPDATE parking_vehicles SET registration=$3,brand=$4,model=$5,colour=$6,fuel=$7,connector=$8,body_style=$9 WHERE id=$1 AND owner=$2"
    : "INSERT INTO parking_vehicles VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9)";
  try {
    const rows = await query(sql + " RETURNING " + columns, [
      edit ? uuid(req.params.id) : randomUUID(),
      req.user.id,
      plate,
      clean(brand),
      clean(model),
      clean(colour),
      fuel,
      connector,style,
    ]);
    res.status(edit ? 200 : 201).json(first(rows));
  } catch (error) {
    if (error.code === "23505")
      throw new ServiceError(409, "Registration already saved");
    throw error;
  }
}
members.put("/vehicles/:id/default",...customer,async(req,res)=>{
 const id=uuid(req.params.id);
 await accountTransaction(async db=>{
   await db.query("SELECT id FROM parking_users WHERE id=$1 FOR UPDATE",[req.user.id]);
   await db.query("UPDATE parking_vehicles SET is_default=false WHERE owner=$1 AND is_default",[req.user.id]);
   first((await db.query("UPDATE parking_vehicles SET is_default=true WHERE id=$1 AND owner=$2 RETURNING id",[id,req.user.id])).rows);
 });
 res.json({ok:true});
});
members.get("/driver-summary",...customer,async(req,res)=>{
 const [summary]=await query(`SELECT
   (SELECT to_jsonb(v)-'owner' FROM parking_vehicles v WHERE owner=$1 ORDER BY is_default DESC,registration LIMIT 1) vehicle,
   (SELECT count(*)::int FROM parking_vehicles WHERE owner=$1) vehicles,
   (SELECT coalesce(sum(total),0)::text FROM parking_bills WHERE customer=$1 AND status IN ('failed','due')) due,
   ARRAY(SELECT message FROM parkvolt.notifications WHERE customer=$1::uuid::text ORDER BY id DESC LIMIT 3) notices`,[req.user.id]);
 res.json(summary);
});
members.post("/vehicles", ...customer, save);
members.put("/vehicles/:id", ...customer, save);
members.delete("/vehicles/:id", ...customer, async (req, res) => {
  first(
    await query(
      "DELETE FROM parking_vehicles WHERE id=$1 AND owner=$2 RETURNING id",
      [uuid(req.params.id), req.user.id],
    ),
  );
  res.json({ ok: true });
});
members.get("/users", authenticated, administrator, async (req, res) => {
  const { search = "", status = "", role = "", page = "0" } = req.query;
  requireValue(
    typeof search === "string" &&
      search.length <= 254 &&
      ["", "ACTIVE", "DISABLED"].includes(status) &&
      ["", "ADMIN", "CUSTOMER"].includes(role) &&
      typeof page === "string" &&
      /^\d{1,6}$/.test(page),
  );
  res.json(
    await query(
      `SELECT id,name,email,role,status FROM parking_users
    WHERE ($1='' OR strpos(lower(name||' '||email),lower($1))>0) AND ($2='' OR status=$2)
    AND ($3='' OR role=$3) ORDER BY name,id LIMIT 25 OFFSET $4`,
      [search.trim(), status, role, Number(page) * 25],
    ),
  );
});
members.patch("/users/:id", authenticated, administrator, async (req, res) => {
  const id = uuid(req.params.id),
    status = req.body?.status;
  requireValue(["ACTIVE", "DISABLED"].includes(status));
  await accountTransaction(async (db) => {
    first(
      (
        await db.query(
          "UPDATE parking_users SET status=$2 WHERE id=$1 AND role='CUSTOMER' RETURNING id",
          [id, status],
        )
      ).rows,
    );
    if (status === "DISABLED") await invalidate(db, id);
  });
  if(status==="DISABLED")revoked.emit("check",id);
  res.json({ ok: true });
});

// Called under the journal lock, before C++ validation. A rejected command rolls back the snapshot.
export function attachVehicle(req, op, args) {
  if (
    !["book", "allocate", "enqueue"].includes(op) ||
    req.user.role !== "CUSTOMER"
  )
    return;
  const id = req.body.vehicleId;
  if (id !== undefined) requireValue(typeof id === "string" && uuid(id));
  return async (db) => {
    const kind = op === "book" ? "book" : "charge";
    if(kind==="book" && ("expectedFloor" in req.body || "expectedRate" in req.body)){
      const {expectedFloor,expectedRate}=req.body;
      const current=(await db.query("SELECT floor,rate FROM parkvolt.parking_slots WHERE id=$1",[args[1]])).rows[0];
      if(!current || current.floor!==expectedFloor || current.rate!==expectedRate || args[4]<=Date.now()/1000)
        throw new ServiceError(409,"Space or rate changed. Review availability again.");
    }
    const key = [kind, args[0], req.user.id];
    await db.query(
      "DELETE FROM parking_vehicle_history WHERE kind=$1 AND request_id=$2 AND owner=$3",
      key,
    );
    if (!id) return;
    const car = first(
      (
        await db.query(
          "SELECT " +
            columns +
            " FROM parking_vehicles WHERE id=$1 AND owner=$2 FOR SHARE",
          [id, req.user.id],
        )
      ).rows,
    );
    requireValue(
      kind === "book" || car.connector === args[2],
      "Incompatible vehicle connector",
    );
    await db.query("INSERT INTO parking_vehicle_history VALUES($1,$2,$3,$4)", [
      ...key,
      JSON.stringify(car),
    ]);
  };
}
export async function withCars(user, key, rows) {
  if (user.role !== "CUSTOMER" || !rows.length) return rows;
  const cars = new Map(
    (
      await query(
        "SELECT request_id,vehicle FROM parking_vehicle_history WHERE owner=$1 AND kind=$2",
        [user.id, key === "bookings" ? "book" : "charge"],
      )
    ).map((r) => [r.request_id, r.vehicle]),
  );
  return rows.map((r) =>
    cars.has(r.id) ? { ...r, vehicle: cars.get(r.id) } : r,
  );
}
