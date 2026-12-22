import test from "node:test";
import assert from "node:assert/strict";
import {
  generateDemoData,
  summary,
  scenarios,
} from "../../frontend/src/mocks/generateDemoData.js";
import { demoTarget, neonTarget } from "../scripts/demo-target.js";
import { seedDemo } from "../src/services/demo.js";
import {seedGarages} from "../src/services/seedGarages.js";
import { engine, accountTransaction, closeEngine } from "../src/services/engine.js";

test("deterministic demo, valid references, reservations, sessions and scenario counts", () => {
  const config = { now: 1797423627 };
  const data = generateDemoData(config);
  assert.deepEqual(generateDemoData(config), data);
  assert.notDeepEqual(generateDemoData({ ...config, seed: 13 }), data);
  assert.deepEqual(summary(data).states, {
    Available: 35,
    Occupied: 30,
    Charging: 12,
    Reserved: 15,
    Maintenance: 8,
  });
  assert.equal(summary(data).ready, 8);
  for (const scenario of scenarios) {
    const d = generateDemoData({ ...config, scenario });
    const used = new Map();
    assert.equal(
      new Set(d.waiting.map((r) => r.customer)).size,
      d.waiting.length,
    );
    for (const r of [...d.bookings, ...d.sessions, ...d.waiting]) {
      assert.ok(
        d.users.some(
          (u) => u.id === r.customer && u.email.endsWith("@example.com"),
        ),
      );
      if (!r.slot) continue;
      assert.ok(d.slots.some((s) => s.id === r.slot));
      if (r.charger)
        assert.ok(
          d.chargers.some(
            (c) =>
              c.id === r.charger &&
              c.slot === r.slot &&
              c.connector === r.connector &&
              c.power >= r.power,
          ),
        );
      assert.ok(r.start < r.end);
      if (r.status === "cancelled") continue;
      for (const k of [r.slot, r.charger, r.customer].filter(Boolean)) {
        const others = used.get(k) || [];
        assert.ok(!others.some((o) => o.start < r.end && o.end > r.start), k);
        others.push(r);
        used.set(k, others);
      }
    }
  }
});
test("seed refuses unconfirmed names and occupied targets, ignores inherited database URL", async (t) => {
  process.env.DATABASE_URL = "invalid";
  assert.throws(() => demoTarget("../data", "../data"));
  assert.throws(() => demoTarget("demo-one", "demo-two"));
  demoTarget("demo-one", "demo-one");
  assert.equal(process.env.DATABASE_URL, undefined);
  process.env.PARKING_DATA_DIR = "memory://";
  t.after(closeEngine);
  await engine("slot", ["existing", 1, 100, false]);
  await assert.rejects(seedDemo(generateDemoData()), /existing records/);
  assert.equal((await engine("state")).slots.length, 1);
});

test("remote demo guard requires an explicit dedicated database and rotation confirmation", () => {
  const name = "demo-park";
  const host = "ep-example.region.neon.tech";
  const target = host + "/" + name;
  const raw = "postgresql://demo:" + crypto.randomUUID() + "@" + target;
  process.env.PARKVOLT_DEMO_DATABASE_URL = raw;
  assert.throws(() => neonTarget(name, target, false));
  assert.throws(() => neonTarget(name, "other", true));
  assert.throws(() => neonTarget("neondb", target, true));
  process.env.DATABASE_URL = raw;
  assert.throws(() => neonTarget(name, target, true));
  delete process.env.DATABASE_URL;
  assert.equal(neonTarget(name, target, true), name);
  delete process.env.PARKVOLT_DEMO_DATABASE_URL;
  delete process.env.DATABASE_URL;
});

test("synthetic garages preserve defaults and skip repeated seeds",async t=>{
  delete process.env.DATABASE_URL;
  process.env.PARKING_DATA_DIR="memory://";
  t.after(closeEngine);
  const data=generateDemoData();
  await seedDemo(data);
  await accountTransaction(async db=>{
    assert.equal(await seedGarages(db,data.users,true),0);
    const {rows:[row]}=await db.query("SELECT count(*)::int n,count(distinct fuel)::int fuels FROM parking_vehicles WHERE is_default");
    assert.deepEqual(row,{n:50,fuels:4});
  });
});
