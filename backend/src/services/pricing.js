import { randomUUID } from "node:crypto";

// Positive rational amounts, half up once per line. PostgreSQL bigint maps to decimal strings.
export function rounded(n, d) {
  return (BigInt(n) + BigInt(d) / 2n) / BigInt(d);
}
export function price(rate, seconds, taxBps, discountBps = 0) {
  const subtotal = rounded(BigInt(rate) * BigInt(seconds), 3600);
  const discount = rounded(subtotal * BigInt(discountBps), 10000);
  const tax = rounded((subtotal - discount) * BigInt(taxBps), 10000);
  return [subtotal, tax, subtotal - discount + tax, discount].map(String);
}
export function money(cents) {
  const n = BigInt(cents);
  return "INR " + n / 100n + "." + String(n % 100n).padStart(2, "0");
}
async function open(
  db,
  kind,
  reference,
  customer,
  location,
  start,
  seconds,
  slotRate,
) {
  const p = (await db.query("SELECT * FROM parking_billing_policy")).rows[0];
  const rate = slotRate ?? p.ev_hourly;
  const amounts = price(rate, seconds, p.tax_bps, p.discount_bps);
  const active = kind === "charging";
  await db.query(
    `INSERT INTO parking_bills(id,kind,reference,customer,location,begins,seconds,rate,policy,subtotal,tax,total,discount,status,issued,details)
 SELECT $1,$2,$3,id,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,CASE WHEN $14='active' THEN NULL ELSE now() END,
 jsonb_build_object('name',name,'email',email,'vehicle',(SELECT vehicle FROM parking_vehicle_history h WHERE h.owner=parking_users.id AND h.request_id=$3 AND h.kind=CASE WHEN $2='parking' THEN 'book' ELSE 'charge' END))
 FROM parking_users WHERE id::text=$4 AND role='CUSTOMER'
 ON CONFLICT(kind,reference) DO NOTHING`,
    [
      randomUUID(),
      kind,
      reference,
      customer,
      location,
      start,
      seconds,
      rate,
      JSON.stringify(p),
      ...amounts,
      active ? "active" : amounts[2] === "0" ? "free" : "due",
    ],
  );
}
export async function recordBilling(db, op, args, delta, clock) {
  const [id, slot, customer, start, end] = args;
  if (op === "book") {
    const { rate } = (
      await db.query("SELECT rate FROM parkvolt.parking_slots WHERE id=$1", [
        slot,
      ])
    ).rows[0];
    await open(
      db,
      "parking",
      id,
      customer,
      slot,
      start,
      BigInt(end) - BigInt(start),
      rate,
    );
  }
  if (op === "cancelBooking" || op === "expireBooking") {
    const b = (
      await db.query(
        "SELECT * FROM parking_bills WHERE kind='parking' AND reference=$1 AND cancelled IS NULL FOR UPDATE",
        [id],
      )
    ).rows[0];
    if (b) {
      const p = b.policy;
      const bps =
        op === "expireBooking"
          ? p.late_bps
          : Number(b.begins) - clock >= 60 * p.cutoff_minutes
            ? p.early_bps
            : p.late_bps;
      const refund = String(rounded(BigInt(b.total) * BigInt(bps), 10000));
      await db.query(
        `UPDATE parking_bills SET cancelled=now(),status=CASE WHEN status='paid' THEN status ELSE 'void' END,
 refund_due=CASE WHEN status='paid' THEN $2 ELSE total END,
 refund_status=CASE WHEN status='paid' AND $2::bigint>0 THEN 'eligible' ELSE 'none' END WHERE id=$1`,
        [b.id, refund],
      );
    }
  }
  for (const s of delta.sessions ?? []) {
    if (s.status === "active" && ["dispatch", "allocate"].includes(op)) {
      await open(
        db,
        "charging",
        s.id,
        s.customer,
        s.charger + " / " + s.slot,
        s.start,
        0,
      );
    } else if (op === "release") {
      const b = (
        await db.query(
          "SELECT * FROM parking_bills WHERE kind='charging' AND reference=$1 AND status='active' FOR UPDATE",
          [s.id],
        )
      ).rows[0];
      if (!b) continue;
      const simulated = (
        await db.query(
          "SELECT 1 FROM parkvolt.simulated_requests WHERE id=$1 AND customer=$2",
          [s.id, s.customer],
        )
      ).rows.length;
      const seconds = Math.max(
        0,
        (simulated ? Math.min(clock, s.end) : clock) - Number(b.begins),
      );
      const amounts = price(
        b.rate,
        seconds,
        b.policy.tax_bps,
        b.policy.discount_bps,
      );
      await db.query(
        "UPDATE parking_bills SET seconds=$2,subtotal=$3,tax=$4,total=$5,discount=$6,status=$7,issued=now() WHERE id=$1",
        [
          b.id,
          seconds,
          ...amounts,
          s.status === "cancelled"
            ? "void"
            : amounts[2] === "0"
              ? "free"
              : "due",
        ],
      );
    }
  }
}
