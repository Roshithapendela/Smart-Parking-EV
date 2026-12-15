import {migrate} from "../src/services/accounts.js";
import {engine,closeEngine} from "../src/services/engine.js";
import {closeDatabasePool} from "../src/config/database.js";

try {
  await migrate();
  await engine("state");
  console.log("Migrations and journal recovery complete");
} catch (error) {
  console.error("Migration or journal recovery failed",error.code||error.name,error.position||"");
  process.exitCode=1;
} finally {
  await closeEngine();
  await closeDatabasePool();
}
