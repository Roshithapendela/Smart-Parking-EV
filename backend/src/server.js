import { app } from "./app.js";
import { scheduleLifecycle } from "./services/lifecycle.js";
import { closeStreams } from "./routes/streams.js";
import { closeEngine,engine } from "./services/engine.js";
import { environment } from "./config/environment.js";
import { closeDatabasePool } from "./config/database.js";

const lifecycle=scheduleLifecycle(engine);
await lifecycle.ready;
const server = app.listen(environment.port, "127.0.0.1", () => {
  console.log(`Smart Parking API listening on port ${environment.port}`);
});

server.on("error", (error) => {
  console.error("Could not start the API server:", error.message);
  process.exitCode = 1;
});

function shutdown(signal) {
  console.log(`${signal} received; stopping API server`);
  lifecycle.stop();
  closeStreams();
  server.close(async (error) => {
    try {
      await closeEngine();
      await closeDatabasePool();
    } catch (closeError) {
      console.error("Could not close database connections:", closeError.message);
      process.exitCode = 1;
    }
    if (error) {
      console.error("Could not stop the API server:", error.message);
      process.exitCode = 1;
    }
  });
}

process.once("SIGINT", () => shutdown("SIGINT"));
process.once("SIGTERM", () => shutdown("SIGTERM"));
