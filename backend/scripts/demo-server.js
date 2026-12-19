import { demoTarget, neonTarget } from "./demo-target.js";
import { existsSync } from "node:fs";
const name = process.argv[2] ?? "demo-park";
if (process.argv[3] === "--neon") {
  neonTarget(name, process.argv[4], process.argv[5] === "--rotated");
} else {
  demoTarget(name, name);
  if (!existsSync(process.env.PARKING_DATA_DIR))
    throw Error("Seed the local demo first");
}
process.env.PORT = process.env.DEMO_PORT || "3010";
if (process.argv[3] === "init-admin") await import("./init-admin.js");
else await import("../src/server.js");
