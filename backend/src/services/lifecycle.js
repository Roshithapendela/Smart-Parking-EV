import {settings} from "./brevo.js";
import { EventEmitter } from "node:events";

// Only invalidations leave the process. Clients read details using their own session.
export const updates = new EventEmitter();
updates.setMaxListeners(0);
export function publish(operation) {
  updates.emit("changed", operation);
}
export async function notify(db, customer, kind, id, message) {
  const result = await db.query(
    `INSERT INTO parkvolt.notifications(customer,kind,record_id,message)
 VALUES($1,$2,$3,$4) ON CONFLICT(customer,kind,record_id) DO NOTHING RETURNING id`,
    [customer, kind, id, message],
  );
  if(result.rows.length && ["confirmed","upcoming","charged","allocated","payment","refund"].includes(kind)){
    const config=settings();
    if(config)await db.query(`UPDATE parkvolt.notifications SET email_status='pending', email_due=now()
      WHERE id=$1 AND EXISTS(SELECT FROM parking_users WHERE id::text=$2 AND role='CUSTOMER'
      AND status='ACTIVE' AND email=ANY($3::text[]))`,[result.rows[0].id,customer,[...config.recipients]]);
  }
  return result.rows.length;
}
export async function recordChanges(db, op, args, changes) {
  const [id, slot, customer] = args;
  if (op === "book")
    await notify(
      db,
      customer,
      "confirmed",
      id,
      "Reservation " + id + " confirmed for " + slot + ".",
    );
  if (op === "cancelWait")
    await db.query("DELETE FROM parkvolt.simulated_requests WHERE id=$1", [id]);
  for (const s of changes.sessions) {
    if (op === "release" && s.status === "completed")
      await notify(
        db,
        s.customer,
        "charged",
        s.id,
        "Charging finished at " + s.charger + " · " + s.slot + ".",
      );
    if (op === "dispatch" || (op === "allocate" && s.id !== id))
      await notify(
        db,
        s.customer,
        "allocated",
        s.id,
        "Request " + s.id + " assigned to " + s.charger + " · " + s.slot + ".",
      );
  }
}

export async function reconcile(db, now, write) {
  const result = {
    expired: 0,
    completed: 0,
    released: 0,
    allocated: 0,
    notices: 0,
  };
  const bookings = await db.query(
    `SELECT id,customer,slot,start,"end",checked_in
 FROM parkvolt.reservations b WHERE status='active' AND start<=$1::bigint+900
 AND ("end"<=$1 OR NOT EXISTS(SELECT FROM parkvolt.notifications n WHERE n.customer=b.customer AND n.record_id=b.id AND n.kind=CASE WHEN b.start<=$1 THEN 'started' ELSE 'upcoming' END))
 ORDER BY "end",id`,
    [now],
  );
  for (const b of bookings.rows) {
    if (Number(b.end) <= now) {
      const kind = b.checked_in ? "completed" : "expired";
      await write(b.checked_in ? "completeBooking" : "expireBooking", [
        b.id,
        now,
      ]);
      result[kind]++;
      result.notices += await notify(
        db,
        b.customer,
        kind,
        b.id,
        "Reservation " + b.id + " " + kind + " · " + b.slot + ".",
      );
    } else if (Number(b.start) <= now) {
      result.notices += await notify(
        db,
        b.customer,
        "started",
        b.id,
        "Your arrival window is open · " + b.slot + ".",
      );
    } else if (Number(b.start) > now) {
      result.notices += await notify(
        db,
        b.customer,
        "upcoming",
        b.id,
        "Reservation " + b.id + " starts within 15 minutes · " + b.slot + ".",
      );
    }
  }
  const due = await db.query(
    `SELECT s.id,s.customer,s.charger,m.id IS NOT NULL AS simulated
 FROM parkvolt.charging_sessions s LEFT JOIN parkvolt.simulated_requests m USING(id,customer)
 WHERE s.status='active' AND s."end"<=$1
 AND (m.id IS NOT NULL OR NOT EXISTS(SELECT FROM parkvolt.notifications n WHERE n.customer=s.customer AND n.record_id=s.id AND n.kind='overdue')) ORDER BY s."end",s.id`,
    [now],
  );
  for (const s of due.rows) {
    if (s.simulated) {
      await write("release", [s.id, "completed"]);
      result.released++;
    } else
      result.notices += await notify(
        db,
        s.customer,
        "overdue",
        s.id,
        "Estimated finish passed at " +
          s.charger +
          ". Confirm when your session ends.",
      );
  }
  const pending = await db.query(
    "SELECT 1 FROM parkvolt.waiting_queue LIMIT 1",
  );
  if (pending.rows.length)
    result.allocated = (await write("dispatch", [now])).sessions.length;
  return result;
}

// One timer per API process. The engine serializes across processes with the journal lock.
export function scheduleLifecycle(engine) {
  let timer,
    stopped = false,
    running = false,
    again = false;
  async function run() {
    if (stopped) return;
    if (running) {
      again = true;
      return;
    }
    running = true;
    try {
      await engine("tick");
    } catch {
      console.error(
        "Lifecycle reconciliation failed. Retrying on the next cycle.",
      );
    } finally {
      running = false;
      if (!stopped) timer = setTimeout(run, again ? 100 : 30000);
      again = false;
    }
  }
  function wake(op) {
    if (
      ![
        "release",
        "availability",
        "charger",
        "editCharger",
        "chargerStatus",
        "maintenance",
        "cancelBooking",
        "enqueue",
        "editSlot",
      ].includes(op)
    )
      return;
    clearTimeout(timer);
    if (running) again = true;
    else timer = setTimeout(run, 100);
  }
  updates.on("changed", wake);
  const ready = run();
  return {
    ready,
    stop() {
      stopped = true;
      clearTimeout(timer);
      updates.off("changed", wake);
    },
  };
}
