import {verifiedFixture} from "../scripts/verified-fixture.js";
import { test } from "node:test";
import assert from "node:assert/strict";
import { once } from "node:events";
import { randomUUID } from "node:crypto";
import { app } from "../src/app.js";
import {
  accountTransaction,
  closeEngine,
  engine,
} from "../src/services/engine.js";
import { createAccount } from "../src/services/accounts.js";

test("profile, garage snapshots, permissions and credential rotation", async (t) => {
  delete process.env.DATABASE_URL;
  process.env.PARKING_DATA_DIR = "memory://";
  const server = app.listen(0, "127.0.0.1");
  await once(server, "listening");
  t.after(async () => {
    server.close();
    await closeEngine();
  });
  const base = "http://127.0.0.1:" + server.address().port + "/api/";
  async function call(
    cookie,
    path,
    body,
    status = 200,
    method = body ? "POST" : "GET",
  ) {
    const r = await fetch(base + path, {
      method,
      headers: {
        cookie,
        "X-Parking-Request": "1",
        "Content-Type": "application/json",
      },
      body: JSON.stringify(body),
    });
    assert.equal(
      r.status,
      status,
      method + " " + path + " returned " + r.status,
    );
    return path.endsWith("/login")
      ? r.headers.get("set-cookie")?.split(";")[0]
      : r.json();
  }
  const person = (name) => ({
    name,
    email: name + "@example.test",
    password: randomUUID(),
  });
  const a = person("ava"),
    b = person("ben"),
    admin = person("operator");
  const { id } = await createAccount(a);
  await createAccount(b);
  await verifiedFixture();
  await createAccount(admin, "ADMIN");
  const login = (u) => call("", u===admin?"auth/admin/login":"auth/login", u);
  const ca = await login(a),
    cb = await login(b),
    op = await login(admin);
  await call(ca, "users", undefined, 403);
  await call(op, "vehicles", undefined, 403);
  const profile = {
    name: "Ava Test",
    phone: "+12025550123",
    preferred_connector: "CCS",
    preferred_floor: 2,
  };
  await call(ca, "account", { ...profile, phone: "xx" }, 400, "PUT");
  await call(ca, "account", profile, 200, "PUT");
  assert.deepEqual(await call(ca, "account"), profile);
  const car = {
    brand: "Test",
    model: "One",
    registration: "AB-123",
    colour: "Blue",
    fuel: "Electric",
    connector: "CCS",
  };
  const { id: vehicleId } = await call(ca, "vehicles", car, 201);
  await call(ca, "vehicles", { ...car, registration: "ab123" }, 409);
  await call(cb, "vehicles/" + vehicleId, car, 404, "PUT");
  await call(cb, "vehicles/" + vehicleId, {}, 404, "DELETE");
  assert.deepEqual(await call(cb, "vehicles"), []);
  await engine("slot", ["A", 1, 100, true]);
  await engine("slot", ["B", 1, 100, false]);
  await engine("charger", ["E", "A", "CCS", 50]);
  const start = Math.floor(Date.now() / 1000) + 3000;
  const booking = { id: "R", slot: "B", start, end: start + 900, vehicleId };
  await call(cb, "reservations", booking, 404);
  await call(ca, "reservations", booking);
  const charge = { id: "S", connector: "CCS", power: 10, energy: 1, vehicleId };
  await call(ca, "charging/allocate", { ...charge, connector: "Type1" }, 400);
  await call(ca, "charging/allocate", charge);
  await call(ca, "queue", { ...charge, id: "Q" });
  assert.equal((await call(ca, "queue"))[0].vehicle.id, vehicleId);
  await call(
    ca,
    "vehicles/" + vehicleId,
    { ...car, colour: "Gold" },
    200,
    "PUT",
  );
  assert.equal((await call(ca, "vehicles"))[0].colour, "Gold");
  await call(ca,"vehicles/"+vehicleId+"/default",{},200,"PUT");
 await call(cb,"vehicles/"+vehicleId+"/default",{},404,"PUT");
 assert.equal((await call(ca,"driver-summary")).vehicle.is_default,true);
 await call(ca, "vehicles/" + vehicleId, {}, 200, "DELETE");
  assert.equal((await call(ca, "reservations/R")).vehicle.colour, "Blue");
  assert.equal(
    (await call(ca, "charging/sessions"))[0].vehicle.registration,
    "AB123",
  );
  const update = (status) => call(op, "users/" + id, { status }, 200, "PATCH");
  await update("DISABLED");
  await call(ca, "account", undefined, 401);
  await call("", "auth/login", a, 401);
  assert.equal(
    (await call(op, "users?search=AVA&role=CUSTOMER&status=DISABLED"))[0].id,
    id,
  );
  await update("ACTIVE");
  const session = await login(a),
    password = randomUUID();
  await call(
    session,
    "account/password",
    { currentPassword: randomUUID(), password },
    400,
  );
  await call(session, "account/password", {
    currentPassword: a.password,
    password,
  });
  await call(session, "account", undefined, 401);
  const fresh = await login({ ...a, password });
  let token;
  app.locals.sendReset = (_, value) => {
    token = value;
  };
  const forgot = (email) => call("", "auth/forgot", { email });
  assert.deepEqual(await forgot("unknown@example.test"), await forgot(a.email));
  assert.ok(token);
  await accountTransaction((db) =>
    db.query("UPDATE parking_resets SET expires_at=now()"),
  );
  const next = randomUUID();
  const reset = (status) =>
    call("", "auth/reset", { token, password: next }, status);
  await reset(400);
  await forgot(a.email);
  await reset(200);
  await reset(400);
  await call(fresh, "account", undefined, 401);
  await login({ ...a, password: next });
});
