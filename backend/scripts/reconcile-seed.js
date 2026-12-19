// One-time upgrade of the verified ParkVolt Tech Park import. No ID-prefix guessing.
import { generateDemoData } from "../../frontend/src/mocks/generateDemoData.js";
import { getDatabasePool, closeDatabasePool } from "../src/config/database.js";
import { closeEngine, reconcileWithPreview } from "../src/services/engine.js";
import { parseEnv } from "node:util";
import { readFileSync } from "node:fs";

export async function validatePreview(db, now) {
  const seed = generateDemoData({ seed: 86, now: 1797530709 });
  const approved = [];
  const counts = {};
  for (const [table, key, count] of [
    ["reservations", "bookings", 15],
    ["charging_sessions", "sessions", 12],
    ["waiting_queue", "waiting", 8],
  ]) {
    const waiting = key === "waiting";
    const { rows } = await db.query(
      "SELECT * FROM parkvolt." +
        table +
        (waiting
          ? " ORDER BY position"
          : " WHERE status='active' AND \"end\"<=$1"),
      waiting ? [] : [now],
    );
    const expected = seed[key].filter(
      (r) => waiting || (r.status === "active" && r.end <= 1797530709 + 14400),
    );
    if (rows.length !== count || expected.length !== count)
      throw Error("Preview no longer matches");
    for (const [i, r] of rows.entries()) {
      const candidate = expected.find((s) => s.id === r.id);
      if (
        !candidate ||
        r.checked_in ||
        (waiting && candidate.id !== expected[i].id) ||
        Object.keys(r).some(
          (k) =>
            !["position", "checked_in"].includes(k) &&
            String(r[k]) !== String(candidate[k]),
        )
      )
        throw Error("Unexpected record");
      if (key !== "bookings") approved.push({ id: r.id, customer: r.customer });
    }
    counts[key] = rows.length;
  }
  return { approved, counts };
}
export async function approveSeed(db, now) {
  const { approved } = await validatePreview(db, now);
  await db.query(
    "INSERT INTO parkvolt.simulated_requests(id,customer) SELECT id,customer FROM jsonb_to_recordset($1) AS r(id text,customer text) ON CONFLICT DO NOTHING",
    [JSON.stringify(approved)],
  );
}
async function main() {
  process.env.DATABASE_URL = parseEnv(
    readFileSync(new URL("../.env", import.meta.url), "utf8"),
  ).DATABASE_URL;
  const url = new URL(process.env.DATABASE_URL);
  if (!url.hostname.endsWith(".neon.tech") || url.pathname !== "/neondb")
    throw Error("Wrong database");
  if (process.argv[2] === "--apply-reviewed-seed") {
    console.log("Committed", await reconcileWithPreview(approveSeed));
  } else {
    const db = await getDatabasePool().connect();
    try {
      await db.query("BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY");
      const { counts } = await validatePreview(
        db,
        Math.floor(Date.now() / 1000),
      );
      console.log(
        "Validated synthetic records for expiration, completion and FIFO dispatch",
        counts,
      );
    } finally {
      await db.query("ROLLBACK");
      db.release();
    }
  }
}
if (
  process.argv[1] &&
  new URL(import.meta.url).pathname.endsWith(
    "/" + process.argv[1].split(/[\\/]/).pop(),
  )
) {
  try {
    await main();
  } catch (e) {
    console.error(
      "Reconciliation stopped. Review target and preview.",
      e.code || e.name,
    );
    process.exitCode = 1;
  } finally {
    await closeEngine();
    await closeDatabasePool();
  }
}
