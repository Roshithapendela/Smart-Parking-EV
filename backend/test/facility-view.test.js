import { test } from "node:test";
import assert from "node:assert/strict";
import { accountTransaction, closeEngine } from "../src/services/engine.js";
import { migrate } from "../src/services/accounts.js";
import { facilityView } from "../src/services/facilityView.js";

test("layout pages a 100,000-space floor and restricts reservation intervals", async (t) => {
  delete process.env.DATABASE_URL;
  process.env.PARKING_DATA_DIR = "memory://";
  t.after(closeEngine);
  await migrate();
  const user = { role: "CUSTOMER", id: "reader" };
  const view = (page) => facilityView(user, "layout", { page });
  assert.deepEqual((await view(0)).bays, []);
  // This isolated fixture exercises the read model only, without seeding a live journal.
  await accountTransaction(async (db) => {
    await db.query(
      "INSERT INTO parkvolt.parking_slots SELECT lpad(i::text,6,'0'),3,100,true,false,false FROM generate_series(1,100000) i",
    );
    const now = Math.floor(Date.now() / 1000);
    await db.query(
      `INSERT INTO parkvolt.reservations VALUES
 ('other','000001','someone',$1,$2,'active'),
 ('later','000002','reader',$2,$3,'active'),
 ('past','000003','reader',1,2,'active'),
 ('void','000004','reader',$1,$2,'cancelled')`,
      [now - 120, now + 120, now + 240],
    );
  });
  const start = performance.now();
  const map = await view(0);
  t.diagnostic(
    "First page query " + Math.round(performance.now() - start) + " ms",
  );
  assert.equal(map.bays.length, 12);
  assert.equal(map.pages, 8334);
  assert.equal(map.counts.Available, 99999);
  assert.equal(map.bays[0].state, "Reserved");
  assert.deepEqual(map.bays[0].reservations, []);
  assert.equal(map.bays[1].reservations[0].id, "later");
  assert.equal(map.bays[1].state, "Available");
  assert.deepEqual(map.bays[2].reservations, []);
  assert.deepEqual(map.bays[3].reservations, []);
  assert.equal((await view(99999)).bays.length, 4);
});
