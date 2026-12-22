import {verifiedFixture} from "../scripts/verified-fixture.js";
import { test } from "node:test";
import assert from "node:assert/strict";
import { once } from "node:events";
import { randomUUID } from "node:crypto";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { app } from "../src/app.js";
import {
  engine,
  accountTransaction,
  closeEngine,
} from "../src/services/engine.js";
import { createAccount, login } from "../src/services/accounts.js";

test("visit calendar, conflicts, pass ownership, replay, restart and car location", async (t) => {
  delete process.env.DATABASE_URL;
  delete process.env.BREVO_API_KEY;
  const dir = await mkdtemp(join(tmpdir(), "visit-"));
  process.env.PARKING_DATA_DIR = dir;
  const server = app.listen(0, "127.0.0.1");
  await once(server, "listening");
  t.after(async () => {
    server.close();
    await closeEngine();
    await rm(dir, { recursive: true, force: true });
  });
  async function client(name, role = "CUSTOMER") {
    const email = name + "@example.test",
      password = randomUUID();
    await createAccount({ name, email, password }, role);
  await verifiedFixture();
    const { token } = await login(email, password, "", role);
    return async (path, body, status = 200, method = body ? "POST" : "GET") => {
      const r = await fetch(
        "http://127.0.0.1:" + server.address().port + "/api/" + path,
        {
          method,
          headers: {
            cookie: "parking_session=" + token,
            "content-type": "application/json",
            "X-Parking-Request": "1",
          },
          body: JSON.stringify(body),
        },
      );
      if (!status) return r.status;
      const data = await r.json();
      assert.equal(r.status, status, path + " " + (data.error?.message || ""));
      return data;
    };
  }
  const a = await client("driver"),
    b = await client("other"),
    admin = await client("admin", "ADMIN");
  for (const id of ["A", "B", "C"])
    await engine("slot", [id, id === "C" ? 2 : 1, 200, false]);
  const now = Math.floor(Date.now() / 1000),
    start = now - 60,
    end = now + 600;
  const { id: vehicleId } = await a(
    "vehicles",
    {
      brand: "Demo",
      model: "City",
      registration: "PV123",
      colour: "Red",
      body_style: "SUV",
      fuel: "Petrol",
      connector: "",
    },
    201,
  );
  const booking = { id: "one", slot: "A", vehicleId, start, end };
  await a("reservations", booking);
  await b("reservations", { id: "two", slot: "A", start, end }, 409);
  const calendar = "calendar?from=" + start + "&to=" + end + "&floor=";
  assert.equal((await a(calendar + 1)).bookings[0].vehicle.body_style, "SUV");
  assert.equal((await a(calendar + 2)).bookings.length, 0);
  assert.equal((await b(calendar + 1)).bookings.length, 0);
  assert.deepEqual(
    (await a("availability?floor=1&start=" + start + "&end=" + end)).map(
      (x) => x.id,
    ),
    ["B"],
  );
  const coords = { floor: 1, page: 0, positions: ["B", "A"], reverse: true };
  await a("coordinates", coords, 403, "PUT");
  await admin("coordinates", coords, 200, "PUT");
  await b("passes", { id: "one" }, 404);
  const verify = "passes/verify";
  const old = await a("passes", { id: "one" }),
    entry = await a("passes", { id: "one" });
  await admin(verify, old, 409);
  await a(verify, entry, 403);
  await admin(verify, { ...entry, checkout: true }, 409);
  await closeEngine();
  assert.deepEqual(
    (
      await Promise.all([admin(verify, entry, 0), admin(verify, entry, 0)])
    ).sort(),
    [200, 409],
  );
  const map = await b("experience/layout");
  assert.equal(map.bays[1].id, "A");
  assert.equal(map.bays[1].vehicle.colour, "Red");
  assert.equal(map.bays[1].vehicle.registration, undefined);
  assert.equal((await a("locate"))[0].slot, "A");
  assert.deepEqual(await b("locate"), []);
  const exit = await a("passes", { id: "one" });
  assert.equal(exit.checkout, true);
  assert.deepEqual((await Promise.all([admin(verify, exit, 0), admin(verify, exit, 0)])).sort(), [200,409]);
  await admin(verify, exit, 409);
  assert.equal((await a("reservations/one")).status, "completed");
  await a("reservations", { ...booking, id: "later", slot: "B" });
  const cancelled = await a("passes", { id: "later" });
  await a("reservations/later/cancel", {}, 200, "PATCH");
  await admin(verify, cancelled, 409);
  await a("reservations", { ...booking, id: "expired", slot: "C" });
  const expired = await a("passes", { id: "expired" });
  await accountTransaction((db) =>
    db.query("UPDATE parking_passes SET expires=0"),
  );
  await admin(verify, expired, 409);
});
