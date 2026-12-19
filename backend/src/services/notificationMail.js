import { sendBrevo, settings } from "./brevo.js";

// Claim one committed notification per transaction. Never hold the journal lock over HTTPS.
export async function drainMail(transaction, deliver = sendBrevo) {
  for (let i = 0; i < 10; i++) {
    const item = await transaction(async (db) => {
      const result = await db.query(`WITH candidate AS (
    SELECT id FROM parkvolt.notifications WHERE email_status='pending' AND email_due<=now()
    ORDER BY email_due,id LIMIT 1 FOR UPDATE SKIP LOCKED
   ) UPDATE parkvolt.notifications n SET email_status='sending',email_attempts=email_attempts+1,email_due=now()
    FROM candidate WHERE n.id=candidate.id RETURNING n.id,n.customer,n.kind,n.message,n.record_id,n.email_attempts`);
      const row = result.rows[0];
      if (!row) return;
      const { rows } = await db.query(
        `SELECT u.email FROM parking_users u WHERE u.id::text=$1 AND u.status='ACTIVE' AND u.role='CUSTOMER'
    AND ($2::text NOT IN ('confirmed','upcoming') OR EXISTS(
      SELECT FROM parkvolt.reservations WHERE id=$3 AND customer=$1 AND status='active'
      AND "end">extract(epoch from now()) AND ($2<>'upcoming' OR start>extract(epoch from now()))))
    AND ($2<>'allocated' OR EXISTS(SELECT FROM parkvolt.charging_sessions WHERE id=$3 AND customer=$1 AND status='active'))`,
        [row.customer, row.kind, row.record_id],
      );
      return { ...row, email: rows[0]?.email };
    });
    if (!item) return;
    let status = "skipped";
    if (item.email) {
      try {
        ({ status } = await deliver(item.email, item.kind, {
          message: item.message,
        }));
      } catch {
        status = "failed";
      } // A timeout may have occurred after acceptance. Avoid duplicate sends.
    }
    if (status === "retry")
      status = item.email_attempts < 3 ? "pending" : "failed";
    await transaction((db) =>
      db.query(
        `UPDATE parkvolt.notifications SET email_status=$2,email_due=CASE WHEN $2='pending'
   THEN now()+interval '1 minute'*email_attempts ELSE NULL END WHERE id=$1 AND email_status='sending'`,
        [item.id, status],
      ),
    );
    if (status === "failed")
      console.error("ParkVolt notification email failed");
    if (status === "pending") return;
  }
}

export function startMail(transaction, updates) {
  if (!settings()) return { stop() {} };
  let timer,
    stopped = false,
    running;
  function wake() {
    if (stopped || running) return;
    clearTimeout(timer);
    timer = setTimeout(() => {
      running = drainMail(transaction)
        .catch(() => console.error("Notification delivery interrupted"))
        .finally(() => {
          running = null;
          if (!stopped) timer = setTimeout(wake, 30000);
        });
    }, 150);
  }
  transaction((db) =>
    db.query(
      "UPDATE parkvolt.notifications SET email_status='failed' WHERE email_status='sending' AND email_due<now()-interval '2 minutes'",
    ),
  ).catch(() => console.error("Mail recovery failed"));
  updates.on("changed", wake);
  wake();
  return {
    stop() {
      stopped = true;
      clearTimeout(timer);
      updates.off("changed", wake);
      return running;
    },
  };
}
