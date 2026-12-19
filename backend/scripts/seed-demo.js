import {readFileSync,statSync} from "node:fs";
import {parseEnv} from "node:util";
import {fileURLToPath} from "node:url";
import { parseArgs } from "node:util";
import { mkdirSync } from "node:fs";
import { closeDatabasePool } from "../src/config/database.js";
import { demoTarget, neonTarget } from "./demo-target.js";
import {
  defaults,
  generateDemoData,
  summary,
} from "../../frontend/src/mocks/generateDemoData.js";
import { seedDemo, verifyRecovery } from "../src/services/demo.js";
import { closeEngine } from "../src/services/engine.js";

try {
  const { values } = parseArgs({
    options: {
      neon: { type: "boolean" },
      append: {type:"boolean"},
      backup: {type:"string"},
      rotated: { type: "boolean" },
      "dry-run": { type: "boolean" },
      ...Object.fromEntries(
        [...Object.keys(defaults), "target", "confirm", "scenario", "now"].map(
          (k) => [k, { type: "string" }],
        ),
      ),
    },
  });
  const opts = Object.fromEntries(
    [...Object.keys(defaults), "now"]
      .filter((k) => values[k] !== undefined)
      .map((k) => [k, Number(values[k])]),
  );
  const data = generateDemoData({
    ...opts,
    scenario: values.scenario ?? "Normal",
  });
  console.log(
    "ParkVolt Tech Park |",
    values.append?"existing Neon":values.neon ? "dedicated Neon" : "isolated local PGlite",
    data.scenario,
    "| epoch",
    data.now,
    summary(data),
  );
  if (!values["dry-run"]) {
    let database;
    if(values.append){
      const raw=parseEnv(readFileSync(fileURLToPath(new URL("../.env",import.meta.url)),"utf8")).DATABASE_URL;
      const target=new URL(raw);
      if(values.neon||values.target||!values.confirm||target.protocol!=="postgresql:"||
        !target.hostname.endsWith(".neon.tech")||target.pathname!=="/"+values.confirm||
        !values.backup||!statSync(values.backup).isFile()||!statSync(values.backup).size)
        throw Error("Unverified target or backup");
      process.env.DATABASE_URL=raw;
      database=values.confirm;
    }else if (values.neon)
      database = neonTarget(values.target, values.confirm, values.rotated);
    else {
      demoTarget(values.target, values.confirm);
      mkdirSync(process.env.PARKING_DATA_DIR, { recursive: true });
    }
    const created = await seedDemo(
      data,
      process.env.DEMO_DRIVER_PASSWORD,
      database,
      values.append,
    );
    if (created) {
      await closeEngine();
      await verifyRecovery(values.append?undefined:data);
      console.log(
        "Seeded",
        values.append?"existing database":values.target,
        "and verified replay, indexes and projections.",
      );
    } else console.log("Already seeded. No demo records changed.");
  }
} catch (e) {
  console.error(
    "Demo seed failed.",
    e.message === "Confirm the dedicated demo target"
      ? "Use --target demo-park --confirm demo-park."
      : e.message === "Target contains existing records"
        ? "Nonempty target refused."
        : e.status ||
          e.code ||
          "Check options, password length and worker build.",
  );
  process.exitCode = 1;
} finally {
  await closeEngine();
  await closeDatabasePool();
}
