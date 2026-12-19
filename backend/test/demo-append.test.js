import { approveSeed } from "../scripts/reconcile-seed.js";
import { reconcileWithPreview } from "../src/services/engine.js";
import test from "node:test";
import assert from "node:assert/strict";
import { generateDemoData } from "../../frontend/src/mocks/generateDemoData.js";
import {
  engine,
  accountTransaction,
  closeEngine,
} from "../src/services/engine.js";
import { createAccount } from "../src/services/accounts.js";
import { seedDemo, verifyRecovery } from "../src/services/demo.js";
import { randomUUID } from "node:crypto";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
test("append to a running facility preserves existing rows and journal on restart and rerun", async (t) => {
  delete process.env.DATABASE_URL;
  process.env.PARKING_DATA_DIR = mkdtempSync(join(tmpdir(), "pv-append-"));
  t.after(closeEngine);
  const admin = await createAccount(
    { name: "Existing", email: "existing@example.com", password: randomUUID() },
    "ADMIN",
  );
  await engine("slot", ["original", 3, 120, true]);
  await engine("charger", ["existing", "original", "CCS", 60]);
  await engine("book", ["original-book", "original", admin.id, 1, 3]);
  await engine("completeBooking", ["original-book"]);
  const before = await engine("state");
  await closeEngine();
  const data = generateDemoData({ seed: 86, now: 1797530709 });
  assert.ok(await seedDemo(data, undefined, undefined, true));
  await closeEngine();
  const after = await verifyRecovery();
  assert.equal(after.slots.length, 101);
  for (const key of Object.keys(before))
    for (const row of before[key])
      assert.deepEqual(
        after[key].find((r) => r.id === row.id),
        row,
      );
  assert.equal(await seedDemo(data, undefined, undefined, true), false);
  const r = await accountTransaction((db) =>
    db.query("SELECT role FROM parking_users WHERE id=$1", [admin.id]),
  );
  assert.equal(r.rows[0].role, "ADMIN");
  await accountTransaction((db) =>
    db.query("DELETE FROM parkvolt.simulated_requests"),
  );
  const when = 1797530709 + 55000;
  const result = await reconcileWithPreview(approveSeed, when);
  assert.equal(result.expired, 15);
  assert.equal(result.released, 12);
  assert.equal(result.allocated, 8);
  await closeEngine();
  const restored = await verifyRecovery();
  assert.equal(
    restored.sessions.filter((r) => r.status === "active").length,
    8,
  );
  assert.equal(restored.waiting.length, 0);
  assert.equal(
    restored.bookings.filter((r) => r.status === "expired").length,
    15,
  );
  assert.ok(Object.values(await engine("tick", [when])).every((n) => !n));
});
