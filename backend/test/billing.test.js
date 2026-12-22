import {verifiedFixture} from "../scripts/verified-fixture.js";
import { test } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { mkdtemp, rm } from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { once } from "node:events";
import { app } from "../src/app.js";
import { engine, closeEngine } from "../src/services/engine.js";
import { createAccount, login } from "../src/services/accounts.js";
import { query, enabled } from "../src/services/stripe.js";
import { price } from "../src/services/pricing.js";
import { sendBrevo } from "../src/services/brevo.js";
import { drainMail } from "../src/services/notificationMail.js";
import { accountTransaction } from "../src/services/engine.js";
import { csvCell } from "../src/routes/billing.js";
import { sandbox } from "../scripts/stripe-fixture.js";

test("integer tariff boundaries, configured tax, discount and spreadsheet protection", () => {
  assert.deepEqual(price(100, 18, 0), ["1", "0", "1", "0"]);
  assert.equal(price(100, 17, 0)[2], "0");
  assert.deepEqual(price(10000, 3600, 1800, 1000), [
    "10000",
    "1620",
    "10620",
    "1000",
  ]);
  assert.equal(price(2147483647, 3600000000, 0)[2], "2147483647000000");
  assert.ok(csvCell("\t=1+2").startsWith("\"'"));
});
test("Stripe test mode, signed events, idempotent settlement, refunds, PDFs and recovery", async (t) => {
  const { sessions, refunds, client, pay } = sandbox(app);
  const dir = await mkdtemp(join(tmpdir(), "billing-"));
  process.env.PARKING_DATA_DIR = dir;
  const server = app.listen(0, "127.0.0.1");
  await once(server, "listening");
  const url = (process.env.APP_ORIGIN =
    "http://127.0.0.1:" + server.address().port);
  t.after(async () => {
    server.close();
    await closeEngine();
    await rm(dir, { recursive: true, force: true });
  });
  const key = process.env.STRIPE_SECRET_KEY;
  process.env.STRIPE_SECRET_KEY = "sk_live_" + randomUUID();
  assert.equal(enabled(), false);
  process.env.STRIPE_SECRET_KEY = key;
  async function account(name, role = "CUSTOMER") {
    const email = name + "@parkvolt.example",
      password = randomUUID();
    const { id } = await createAccount({ email, password, name }, role);
  await verifiedFixture();
    const { token } = await login(email, password, "", role);
    const call = async (
      path = "",
      body,
      status = 200,
      method = body ? "POST" : "GET",
    ) => {
      const r = await fetch(url + "/api/billing" + path, {
        method,
        headers: {
          cookie: "parking_session=" + token,
          "content-type": "application/json",
          "X-Parking-Request": "1",
        },
        body: JSON.stringify(body),
      });
      assert.equal(r.status, status, path + " " + r.status);
      return r.headers.get("content-type")?.includes("json")
        ? r.json()
        : Buffer.from(await r.arrayBuffer());
    };
    call.id = id;
    return call;
  }
  Object.assign(process.env, {
    BREVO_API_KEY: randomUUID(),
    EMAIL_PROVIDER: "brevo",
    SMTP_FROM: "ava@parkvolt.example",
  });
  const a = await account("ava"),
    b = await account("bea"),
    admin = await account("admin", "ADMIN");
  async function event(
    type,
    obj,
    status = 200,
    id = randomUUID(),
    bad = false,
  ) {
    const payload = JSON.stringify({
      type,
      id,
      livemode: false,
      data: { object: obj },
    });
    const signature = client.webhooks.generateTestHeaderString({
      payload,
      secret: process.env.STRIPE_WEBHOOK_SECRET,
    });
    const r = await fetch(url + "/api/stripe/webhook", {
      method: "POST",
      headers: {
        "stripe-signature": signature,
        "content-type": "application/json",
      },
      body: payload + (bad ? " " : ""),
    });
    assert.equal(r.status, status, type);
  }
  await admin(
    "/policy",
    {
      ev_hourly: 3600,
      tax_bps: 1000,
      discount_bps: 0,
      cutoff_minutes: 30,
      early_bps: 10000,
      late_bps: 2000,
    },
    200,
    "PUT",
  );
  const now = Math.floor(Date.now() / 1000);
  await engine("slot", ["A", 1, 5000, false]);
  await engine("book", ["First", "A", a.id, now + 7200, now + 10800]);
  const [bill] = (await a()).rows;
  assert.equal(String(bill.total), "5500");
  const path = "/" + bill.id;
  await b(path + "/invoice.pdf", undefined, 404);
  await b(path + "/checkout", {}, 404);
  await a("/report.csv", undefined, 403);
  await Promise.all([
    a(path + "/checkout", { amount: 1 }),
    a(path + "/checkout", {}),
  ]);
  assert.equal(sessions.size, 1);
  const [s] = sessions.values();
  assert.equal(s.amount_total, 5500);
  const complete = "checkout.session.completed";
  await event(complete, s, 400, randomUUID(), true);
  await event("payment_intent.payment_failed", { metadata: s.metadata });
  assert.equal((await a()).rows[0].payment, "failed");
  await a(path + "/cancel", {});
  assert.equal((await a()).rows[0].payment, "cancelled");
  await a(path + "/checkout", {});
  const next = [...sessions.values()].at(-1);
  next.status = "expired";
  await event("checkout.session.expired", next);
  await a(path + "/checkout", {});
  const final = [...sessions.values()].at(-1);
  pay(final);
  final.currency = "usd";
  await event(complete, final, 409);
  final.currency = "inr";
  final.metadata.owner = b.id;
  await event(complete, final, 409);
  final.metadata.owner = a.id;
  final.amount_total++;
  await event(complete, final, 409);
  final.amount_total--;
  await Promise.all([1,2,3].map(()=>event(complete, final, 200, "duplicate")));
  await event("payment_intent.payment_failed", final.payment_intent);
  await a(path + "/checkout", {}, 409);
  assert.equal((await a()).rows[0].payment, "paid");
  assert.equal(
    (await a(path + "/invoice.pdf")).subarray(0, 4).toString(),
    "%PDF",
  );
  await admin(path + "/invoice.pdf");
  await engine("cancelBooking", ["First"]);
  await a(path + "/refund", {}, 403);
  await admin(path + "/refund", {});
  await admin(path + "/refund", {});
  assert.equal(refunds.size, 1);
  assert.equal((await a()).rows[0].refund_status, "pending");
  const [refund] = refunds.values();
  refund.status = "succeeded";
  await event("refund.updated", refund);
  await event("refund.updated", refund);
  assert.equal((await admin("?period=week")).summary.refunded, "5500");
  assert.match((await admin("/report.csv")).toString(), /processed/);
  await engine("slot", ["B", 2, 100, true]);
  await engine("charger", ["CC", "B", "CCS", 40]);
  await engine("allocate", ["EV", a.id, "CCS", 10, 100, now - 1800]);
  assert.equal((await a("?kind=charging")).rows[0].status, "active");
  await engine("release", ["EV", "completed"]);
  assert.ok(Number((await a("?kind=charging")).rows[0].subtotal) >= 1800);
  await closeEngine();
  await engine("state");
  assert.equal((await a("?kind=parking")).rows[0].refund_status, "processed");
  assert.equal(
    (
      await query(
        "SELECT id FROM parkvolt.notifications WHERE kind IN ('payment','refund')",
      )
    ).length,
    2,
  );
  const messages = [];
  await drainMail(accountTransaction, (email, kind, data) =>
    sendBrevo(email, kind, data, process.env, async (_, options) => {
      const body = JSON.parse(options.body);
      if (["payment", "refund"].includes(kind)) {
        assert.ok(
          body.textContent.includes("Test") &&
            body.htmlContent.includes("/#/billing"),
        );
        messages.push(kind);
      }
      return { ok: true, json: async () => ({ messageId: "test" }) };
    }),
  );
  assert.deepEqual(messages, ["payment", "refund"]);
  await engine("book", ["Late", "A", a.id, now + 600, now + 1500]);
  const late = (await a("?search=Late")).rows[0];
  await a("/" + late.id + "/checkout", {});
  const delayed = [...sessions.values()].at(-1);
  await engine("tick", [now + 1600]);
  assert.equal((await a("?search=Late")).rows[0].status, "void");
  pay(delayed);
  await event(complete, delayed);
  const after = (await a("?search=Late")).rows[0];
  assert.equal(after.refund_status, "eligible");
  assert.equal(after.refund_due, after.total);
  assert.equal(
    (await engine("getBooking", ["Late"])).bookings[0].status,
    "expired",
  );
});
