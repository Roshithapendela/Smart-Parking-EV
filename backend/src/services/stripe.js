import {failure} from "../observability.js";
import Stripe from "stripe";
import { randomUUID } from "node:crypto";
import { accountTransaction as tx, ServiceError } from "./engine.js";
import { notify, publish } from "./lifecycle.js";
import { money } from "./pricing.js";

export const query = (sql, args = []) =>
  tx(async (db) => (await db.query(sql, args)).rows);
export const uuid = (id) =>
  typeof id === "string" &&
  /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/.test(id);
function check(ok, message = "Payment verification failed") {
  if (!ok) throw new ServiceError(409, message);
}
export function enabled() {
  const {
    STRIPE_SECRET_KEY: key,
    STRIPE_WEBHOOK_SECRET: hook,
    APP_ORIGIN: origin,
  } = process.env;
  try {
    const u = new URL(origin);
    return (
      /^sk_test_[A-Za-z0-9]+$/.test(key) &&
      /^whsec_.+/.test(hook) &&
      u.origin === origin &&
      (u.protocol === "https:" ||
        (u.protocol === "http:" &&
          ["localhost", "127.0.0.1"].includes(u.hostname) &&
          process.env.NODE_ENV !== "production"))
    );
  } catch {
    return false;
  }
}
export function provider(req) {
  if (!enabled())
    throw new ServiceError(503, "Stripe test checkout is not configured");
  return (
    req.app.locals.stripeTest ??
    new Stripe(process.env.STRIPE_SECRET_KEY, {
      maxNetworkRetries: 1,
      timeout: 10000,
    })
  );
}
export async function bill(db, id, user) {
  const b =
    uuid(id) &&
    (
      await db.query(
        "SELECT * FROM parking_bills WHERE id=$1 AND ($2::uuid IS NULL OR customer=$2) FOR UPDATE",
        [id, user.role === "ADMIN" ? null : user.id],
      )
    ).rows[0];
  if (!b) throw new ServiceError(404, "Invoice not found");
  return b;
}
async function call(fn) {
  try {
    return await fn();
  } catch {
    failure("payment");
    throw new ServiceError(
      502,
      "Stripe test request unavailable. Refresh status before retrying.",
    );
  }
}
const current = async (db, id) =>
  (
    await db.query(
      "SELECT * FROM parking_attempts WHERE bill=$1 AND state NOT IN ('expired','cancelled')",
      [id],
    )
  ).rows[0];

export async function checkout(client, user, id) {
  const { b, a } = await tx(async (db) => {
    const b = await bill(db, id, user);
    check(
      ["due", "failed"].includes(b.status) && !b.cancelled,
      "This invoice is no longer payable",
    );
    check(
      BigInt(b.total) > 0n && BigInt(b.total) <= 99999999n,
      "Amount outside checkout range",
    );
    if (b.kind === "parking") {
      const r = await db.query(
        `SELECT 1 FROM parkvolt.reservations WHERE id=$1 AND customer=$2 AND (status='completed' OR (status='active' AND "end">extract(epoch from now())))`,
        [b.reference, b.customer],
      );
      check(r.rows.length, "Booking no longer payable");
    }
    let a = await current(db, id);
    if (!a)
      a = (
        await db.query(
          "INSERT INTO parking_attempts(id,bill,state) VALUES($1,$2,'creating') RETURNING *",
          [randomUUID(), id],
        )
      ).rows[0];
    return { b, a };
  });
  check(
    a.session_id || Date.now() - new Date(a.created).getTime() < 23 * 3600000,
    "Unresolved checkout. Reconcile with Stripe before creating another payment.",
  );
  const metadata = { bill: b.id, attempt: a.id, owner: b.customer };
  const origin = process.env.APP_ORIGIN;
  const session = a.session_id
    ? await call(() => client.checkout.sessions.retrieve(a.session_id))
    : await call(() =>
        client.checkout.sessions.create(
          {
            mode: "payment",
            payment_method_types: ["card"],
            client_reference_id: b.id,
            metadata,
            payment_intent_data: { metadata },
            success_url: origin + "/#/billing",
            cancel_url: origin + "/#/billing",
            line_items: [
              {
                quantity: 1,
                price_data: {
                  currency: "inr",
                  unit_amount: Number(b.total),
                  product_data: {
                    name: "ParkVolt test · " + b.kind + " · PV-" + b.invoice,
                  },
                },
              },
            ],
          },
          { idempotencyKey: a.id },
        ),
      );
  validate(session, b, a);
  await query(
    "UPDATE parking_attempts SET session_id=$2,state='pending' WHERE id=$1 AND state='creating'",
    [a.id, session.id],
  );
  if (session.status !== "open") {
    await settle(client, session.id);
    throw new ServiceError(
      409,
      "Checkout ended. Refresh to see the latest status.",
    );
  }
  check(session.url?.startsWith("https://checkout.stripe.com/"));
  return { url: session.url };
}
function validate(s, b, a) {
  check(
    s.livemode === false &&
      s.id?.startsWith("cs_test_") &&
      s.mode === "payment" &&
      s.currency === "inr" &&
      String(s.amount_total) === String(b.total) &&
      s.client_reference_id === b.id &&
      s.metadata?.bill === b.id &&
      s.metadata.owner === b.customer &&
      s.metadata.attempt === a.id &&
      (!a.session_id || a.session_id === s.id),
  );
}
export async function settle(client, sid, hint = "") {
  check(sid?.startsWith("cs_test_"));
  const s = await call(() =>
    client.checkout.sessions.retrieve(sid, { expand: ["payment_intent"] }),
  );
  check(s.id === sid && uuid(s.metadata?.attempt));
  const pi = s.payment_intent;
  const paid = s.payment_status === "paid";
  if (paid)
    check(
      s.status === "complete" &&
        pi?.status === "succeeded" &&
        pi.livemode === false &&
        pi.currency === "inr" &&
        pi.amount_received === s.amount_total &&
        pi.metadata?.attempt === s.metadata.attempt,
    );
  await tx(async (db) => {
    const b = await bill(db, s.metadata.bill, { role: "ADMIN" });
    const a = (
      await db.query("SELECT * FROM parking_attempts WHERE id=$1 AND bill=$2", [
        s.metadata.attempt,
        b.id,
      ])
    ).rows[0];
    check(a);
    validate(s, b, a);
    if (b.payment_id || ["expired", "cancelled"].includes(a.state)) return;
    let state = paid
      ? "paid"
      : s.status === "expired"
        ? hint === "cancelled"
          ? "cancelled"
          : "expired"
        : hint === "failed" || pi?.last_payment_error || a.state === "failed"
          ? "failed"
          : "pending";
    await db.query(
      "UPDATE parking_attempts SET state=$2,session_id=$3 WHERE id=$1",
      [a.id, state, sid],
    );
    if (paid) {
      await db.query(
        `UPDATE parking_bills SET status='paid',paid_at=now(),payment_id=$2,
 refund_status=CASE WHEN cancelled IS NOT NULL THEN 'eligible' ELSE 'none' END WHERE id=$1`,
        [b.id, pi.id],
      );
      await notify(
        db,
        b.customer,
        "payment",
        b.id,
        "Test payment confirmed for PV-" + b.invoice + " · " + money(b.total),
      );
    } else if (!b.cancelled) {
      await db.query("UPDATE parking_bills SET status=$2 WHERE id=$1", [
        b.id,
        state === "failed" ? "failed" : "due",
      ]);
    }
  });
  publish("payment");
}

export async function sync(client, user, id, cancel = false) {
  const { b, a } = await tx(async (db) => ({
    b: await bill(db, id, user),
    a: await current(db, id),
  }));
  if (a?.session_id && !b.payment_id) {
    if (cancel) await call(() => client.checkout.sessions.expire(a.session_id));
    await settle(client, a.session_id, cancel ? "cancelled" : "");
  }
  if (b.refund_id && b.refund_status !== "processed")
    await reconcileRefund(client, b.refund_id);
}
export async function refund(client, user, id) {
  const b = await tx(async (db) => {
    const row = await bill(db, id, user);
    check(
      row.payment_id &&
        BigInt(row.refund_due) > 0n &&
        ["eligible", "pending"].includes(row.refund_status),
      "Refund unavailable",
    );
    if (!row.refund_key) {
      row.refund_key = randomUUID();
      await db.query(
        "UPDATE parking_bills SET refund_key=$2,refund_status='pending' WHERE id=$1",
        [id, row.refund_key],
      );
    }
    return row;
  });
  const r = b.refund_id
    ? { id: b.refund_id }
    : await call(() =>
        client.refunds.create(
          {
            payment_intent: b.payment_id,
            amount: Number(b.refund_due),
            metadata: { bill: id, request: b.refund_key },
          },
          { idempotencyKey: b.refund_key },
        ),
      );
  return reconcileRefund(client, r.id);
}
async function reconcileRefund(client, id) {
  const r = await call(() => client.refunds.retrieve(id));
  check(
    r.id === id &&
      r.currency === "inr" &&
      uuid(r.metadata?.bill) &&
      r.livemode !== true,
  );
  await tx(async (db) => {
    const b = await bill(db, r.metadata.bill, { role: "ADMIN" });
    check(
      b.refund_key &&
        b.refund_key === r.metadata.request &&
        b.payment_id === r.payment_intent &&
        String(b.refund_due) === String(r.amount) &&
        (!b.refund_id || b.refund_id === id),
    );
    if (b.refund_status === "processed") return;
    const status =
      r.status === "succeeded"
        ? "processed"
        : ["failed", "canceled"].includes(r.status)
          ? "failed"
          : "pending";
    await db.query(
      "UPDATE parking_bills SET refund_id=$2,refund_status=$3,refund_at=CASE WHEN $3='processed' THEN now() END WHERE id=$1",
      [b.id, id, status],
    );
    if (status === "processed")
      await notify(
        db,
        b.customer,
        "refund",
        b.id,
        "Test refund confirmed for PV-" +
          b.invoice +
          " · " +
          money(b.refund_due),
      );
  });
  publish("refund");
}

export async function webhook(req, res) {
  const client = provider(req);
  let event;
  try {
    event = client.webhooks.constructEvent(
      req.body,
      req.get("stripe-signature"),
      process.env.STRIPE_WEBHOOK_SECRET,
    );
  } catch {
    failure("webhook");
    return res.sendStatus(400);
  }
  if (event.livemode !== false || !event.id) return res.sendStatus(400);
  const obj = event.data.object;
  if (
    (
      await query("SELECT 1 FROM parking_gateway_events WHERE id=$1", [
        event.id,
      ])
    ).length
  )
    return res.sendStatus(200);
  if (!uuid(obj.metadata?.bill)) return res.sendStatus(200);
  if (event.type.startsWith("checkout.session."))
    await settle(client, obj.id, event.type.endsWith("failed") ? "failed" : "");
  else if (event.type === "payment_intent.payment_failed") {
    failure("payment");
    const [a] = await query(
      "SELECT session_id FROM parking_attempts WHERE bill=$1 AND id=$2",
      [obj.metadata.bill, obj.metadata.attempt],
    );
    if (a?.session_id) await settle(client, a.session_id, "failed");
  } else if (event.type.startsWith("refund."))
    await reconcileRefund(client, obj.id);
  else return res.sendStatus(200);
  await query(
    "INSERT INTO parking_gateway_events(id,event_type) VALUES($1,$2) ON CONFLICT DO NOTHING",
    [event.id, event.type],
  );
  res.sendStatus(200);
}
