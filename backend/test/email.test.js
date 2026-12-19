import { test } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { sendBrevo, settings, render } from "../src/services/brevo.js";
import { drainMail } from "../src/services/notificationMail.js";
import { notify } from "../src/services/lifecycle.js";
import {
  accountTransaction,
  closeEngine,
  engine,
} from "../src/services/engine.js";
import { createAccount } from "../src/services/accounts.js";
import { mailer } from "../src/services/passwords.js";

test("Brevo templates, recipient limits and safe reset links", async () => {
  const env = {
    APP_ORIGIN: "http://localhost:3000",
    EMAIL_PROVIDER: "brevo",
    BREVO_API_KEY: randomUUID(),
    SMTP_FROM: "mail@parkvolt.example",
  };
  assert.equal(settings({ ...env, NODE_ENV: "production" }), undefined);
  assert.equal(settings({ ...env, RENDER: "true" }), undefined);
  assert.equal(settings({ ...env, PARKVOLT_ISOLATED_DEMO: "yes" }), undefined);
  const token = "a".repeat(64);
  const calls = [];
  const request = async (url, options) => {
    assert.equal(url, "https://api.brevo.com/v3/smtp/email");
    assert.ok(options.headers["api-key"] === env.BREVO_API_KEY);
    calls.push(JSON.parse(options.body));
    return { ok: true, json: async () => ({ messageId: "accepted" }) };
  };
  for (const kind of [
    "confirmed",
    "upcoming",
    "charged",
    "allocated",
    "reset",
  ]) {
    const { status } = await sendBrevo(
      env.SMTP_FROM,
      kind,
      { message: "<script>{{params.name}}", token },
      env,
      request,
    );
    assert.equal(status, "accepted");
    const body = calls.at(-1);
    assert.equal(body.to.length, 1);
    assert.ok(
      body.textContent.includes("ParkVolt") &&
        !body.htmlContent.includes("<script>") &&
        !body.htmlContent.includes("{{"),
    );
    assert.equal(
      body.htmlContent.includes("/#/reset/" + token),
      kind === "reset",
    );
  }
  assert.ok(
    !render("reset", env.APP_ORIGIN, {
      preview: true,
      token,
    }).htmlContent.includes(token),
  );
  for (const email of ["synthetic@example.test", "someone@parkvolt.example"])
    assert.equal(
      (await sendBrevo(email, "charged", {}, env, request)).status,
      "skipped",
    );
  assert.equal(calls.length, 5);
  assert.equal(
    (
      await sendBrevo(env.SMTP_FROM, "charged", {}, env, async () => ({
        status: 429,
      }))
    ).status,
    "retry",
  );
});

test("committed mail only, deduplication, stale reminders, queue dispatch and charge completion", async (t) => {
  delete process.env.DATABASE_URL;
  Object.assign(process.env, {
    PARKING_DATA_DIR: "memory://",
    EMAIL_PROVIDER: "brevo",
    SMTP_FROM: "mail@parkvolt.example",
    BREVO_API_KEY: randomUUID(),
    APP_ORIGIN: "https://parkvolt.example",
    PARKVOLT_EMAIL_ALLOWLIST: "",
  });
  t.after(closeEngine);
  const calls = [];
  const deliver = async (email, kind) => {
    assert.equal(email, process.env.SMTP_FROM);
    calls.push(kind);
    return { status: "accepted" };
  };
  const { id } = await createAccount({
    name: "Test",
    email: process.env.SMTP_FROM,
    password: randomUUID(),
  });
  const other = await createAccount({
    name: "Other",
    email: "driver@example.test",
    password: randomUUID(),
  });
  await accountTransaction((db) =>
    notify(db, other.id, "charged", "demo", "demo"),
  );
  await assert.rejects(
    accountTransaction(async (db) => {
      await notify(db, id, "charged", "failed", "rollback");
      throw Error();
    }),
  );
  const now = Math.floor(Date.now() / 1000);
  await engine("slot", ["P", 1, 50, false]);
  await engine("slot", ["E", 1, 50, true]);
  await engine("charger", ["C", "E", "CCS", 30]);
  await engine("book", ["R", "P", id, now + 300, now + 3600]);
  await engine("tick");
  await engine("tick");
  const run = () => drainMail(accountTransaction, deliver);
  await Promise.all([run(), run()]);
  assert.deepEqual(calls.sort(), ["confirmed", "upcoming"]);
  await engine("book", ["X", "P", id, now + 4000, now + 5000]);
  await engine("cancelBooking", ["X"]);
  await run();
  assert.equal(calls.length, 2);
  await engine("allocate", ["S", id, "CCS", 20, 10, now]);
  await engine("enqueue", ["Q", id, "CCS", 20, 10]);
  await engine("release", ["S", "completed"]);
  await engine("tick");
  await run();
  await run();
  assert.deepEqual(calls.sort(), [
    "allocated",
    "charged",
    "confirmed",
    "upcoming",
  ]);
  const original = globalThis.fetch;
  let sent = 0;
  try {
    globalThis.fetch = async () => {
      sent++;
      return { ok: true, json: async () => ({ messageId: "test" }) };
    };
    await mailer()(process.env.SMTP_FROM, "a".repeat(64));
    await mailer()(other.email, "a".repeat(64));
    assert.equal(sent, 1);
  } finally {
    globalThis.fetch = original;
  }
});
