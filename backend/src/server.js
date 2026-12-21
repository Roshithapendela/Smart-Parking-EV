import {failure} from "./observability.js";
import {startMail} from "./services/notificationMail.js";
import { app } from "./app.js";
import { scheduleLifecycle, updates } from "./services/lifecycle.js";
import { closeStreams } from "./routes/streams.js";
import { closeEngine,engine,accountTransaction } from "./services/engine.js";
import { environment } from "./config/environment.js";
import { closeDatabasePool } from "./config/database.js";

const lifecycle=scheduleLifecycle(engine);
await lifecycle.ready;
const mail=startMail(accountTransaction,updates);
const server = app.listen(environment.port, process.env.RENDER==="true"?"0.0.0.0":"127.0.0.1", () => {
  console.log(`Smart Parking API listening on port ${environment.port}`);
});

server.on("error", (error) => {
  failure("server");
  process.exitCode = 1;
});

function shutdown(signal) {
  console.log(`${signal} received; stopping API server`);
  lifecycle.stop();
  const finishing=mail.stop();
  closeStreams();
  server.close(async (error) => {
    try {
      await finishing;
      await closeEngine();
      await closeDatabasePool();
    } catch (closeError) {
      failure("server");
      process.exitCode = 1;
    }
    if (error) {
      failure("server");
      process.exitCode = 1;
    }
  });
}

process.once("SIGINT", () => shutdown("SIGINT"));
process.once("SIGTERM", () => shutdown("SIGTERM"));
