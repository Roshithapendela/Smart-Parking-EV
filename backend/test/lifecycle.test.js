import {verifiedFixture} from "../scripts/verified-fixture.js";
import test from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { app } from "../src/app.js";
import {
  engine,
  accountTransaction,
  closeEngine,
} from "../src/services/engine.js";
import { createAccount } from "../src/services/accounts.js";
import { scheduleLifecycle } from "../src/services/lifecycle.js";
import { closeStreams } from "../src/routes/streams.js";
delete process.env.DATABASE_URL;
process.env.PARKING_DATA_DIR = mkdtempSync(join(tmpdir(), "pv11-"));
const sql = (q, a) =>
  accountTransaction(async (db) => (await db.query(q, a)).rows);
test("check-in ownership, immutable occupancy, simulation, concurrent ticks, notifications, SSE and restart", async (t) => {
  const server = app.listen(0, "127.0.0.1");
  await new Promise((r) => server.once("listening", r));
  t.after(async () => {
    closeStreams();
    await new Promise((r) => server.close(r));
    await closeEngine();
  });
  const url = "http://127.0.0.1:" + server.address().port + "/api/";
  const call = (route, cookie = "", data) =>
    fetch(url + route, {
      method: data ? "POST" : "GET",
      headers: {
        cookie,
        "Content-Type": "application/json",
        "X-Parking-Request": "1",
      },
      body: JSON.stringify(data),
    });
  async function driver() {
    const info = {
      email: randomUUID() + "@example.com",
      name: "Driver",
      password: randomUUID(),
    };
    const user = await createAccount(info);
  await verifiedFixture();
    await assert.rejects(createAccount(info, "ADMIN"), { status: 409 });
    const res = await call("auth/login", "", info);
    return { ...user, cookie: res.headers.get("set-cookie").split(";")[0] };
  }
  const a = await driver(),
    b = await driver();
  assert.equal((await call("events")).status, 401);
  assert.equal((await call("notifications")).status, 401);
  const connect = async () => {
    const res = await call("events", a.cookie);
    const reader = res.body.getReader();
    assert.match(
      new TextDecoder().decode((await reader.read()).value),
      /event: ready/,
    );
    return reader;
  };
  const reader = await connect();
  const now = Math.floor(Date.now() / 1000);
  for (const id of ["A", "B", "C", "D", "E"])
    await engine("slot", [id, 1, 125, true]);
  const change = new TextDecoder().decode((await reader.read()).value);
  assert.match(change, /event: change/);
  await reader.cancel();
  await (await connect()).cancel();
  await engine("book", ["visit", "A", a.id, now - 10, now + 60]);
  await engine("book", ["absent", "B", a.id, now - 100, now - 50]);
  await engine("availability", ["B", false]);
  await engine("book", ["soon", "E", a.id, now + 500, now + 1000]);
  assert.equal(
    (await call("reservations/visit/check-in", b.cookie, {})).status,
    404,
  );
  assert.equal(
    (await call("reservations/visit/check-in", a.cookie, {})).status,
    200,
  );
  await assert.rejects(engine("availability", ["A", true]), { status: 409 });
  await assert.rejects(engine("cancelBooking", ["visit"]), { status: 409 });
  assert.equal(
    (await call("reservations/soon/check-in", a.cookie, {})).status,
    409,
  );
  for (const [id, type] of [
    ["C", "CCS"],
    ["D", "Type2"],
  ]) {
    await engine("charger", [id, id, type, 60]);
    await engine("allocate", [id, a.id, type, 60, 1, now - 100]);
  }
  await sql("INSERT INTO parkvolt.simulated_requests VALUES('C',$1)", [a.id]);
  for (const id of ["first", "second"])
    await engine("enqueue", [id, b.id, "CCS", 20, 5]);
  const ticks = await Promise.all([
    engine("tick", [now]),
    engine("tick", [now]),
  ]);
  assert.equal(ticks[0].released, 1);
  assert.equal(ticks[0].expired, 1);
  assert.equal(ticks[0].allocated, 1);
  assert.ok(Object.values(ticks[1]).every((n) => n === 0));
  const snapshot = await engine("state");
  assert.equal(snapshot.sessions.find((r) => r.id === "D").status, "active");
  assert.equal(snapshot.sessions.find((r) => r.id === "first").charger, "C");
  assert.equal(snapshot.waiting[0].id, "second");
  assert.equal(snapshot.slots.find((s) => s.id === "B").available, false);
  assert.equal(snapshot.slots.find((s) => s.id === "A").available, false);
  assert.equal((await engine("tick", [now + 60])).completed, 1);
  assert.equal((await engine("getSlot", ["A"])).slots[0].available, true);
  const inbox = async (user) =>
    (await call("notifications", user.cookie)).json();
  const notes = await inbox(a);
  for (const kind of [
    "confirmed",
    "upcoming",
    "expired",
    "overdue",
    "charged",
    "completed",
  ])
    assert.ok(
      notes.items.some((n) => n.kind === kind),
      kind,
    );
  const own = await inbox(b);
  assert.deepEqual(
    own.items.map((n) => n.kind),
    ["allocated"],
  );
  const read = "notifications/" + own.items[0].id + "/read";
  assert.equal((await call(read, a.cookie, {})).status, 404);
  assert.equal((await call(read, b.cookie, {})).status, 200);
  assert.equal((await inbox(b)).unread, 0);
  await engine("book", ["sleep", "A", a.id, now - 200, now - 100]);
  await closeEngine();
  const scheduler = scheduleLifecycle(engine);
  try {
    await scheduler.ready;
    assert.equal(
      (await engine("getBooking", ["sleep"])).bookings[0].status,
      "expired",
    );
    assert.equal((await inbox(b)).unread, 0);
    assert.equal(
      (await engine("getBooking", ["visit"])).bookings[0].status,
      "completed",
    );
    await engine("release", ["first", "completed"]);
    await new Promise((r) => setTimeout(r, 500));
    assert.equal((await engine("getWaiting")).waiting.length, 0);
    await engine("getIndexCheck");
  } finally {
    scheduler.stop();
  }
});
