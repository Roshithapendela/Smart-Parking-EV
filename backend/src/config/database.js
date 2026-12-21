import {failure} from "../observability.js";
import pg from "pg";

let pool;

/** Create the pool only when a database operation is requested. */
export function getDatabasePool() {
  if (pool) return pool;

  const connectionString = process.env.DATABASE_URL;
  if (!connectionString) {
    throw new Error("DATABASE_URL must be set before using the database");
  }

  let url;
  try { url = new URL(connectionString); }
  catch { throw new Error("Invalid PostgreSQL configuration"); }
  if (!["postgres:", "postgresql:"].includes(url.protocol) || !url.hostname ||
      url.searchParams.has("host") || url.searchParams.has("hostaddr")) {
    throw new Error("Invalid PostgreSQL endpoint");
  }
  if (!["127.0.0.1", "localhost", "[::1]"].includes(url.hostname)) {
    url.searchParams.delete("ssl");
    url.searchParams.set("sslmode", "verify-full");
  }
  pool = new pg.Pool({
    connectionString: url.href,
    enableChannelBinding: url.searchParams.get("channel_binding") === "require",
    connectionTimeoutMillis: 10000,
    idleTimeoutMillis: 30000,
    query_timeout: 30000,
    keepAlive: true,
    max: 5,
  });
  pool.on("error", () => failure("database"));
  return pool;
}

/** Close connections during server shutdown. */
export async function closeDatabasePool() {
  if (!pool) return;
  const currentPool = pool;
  pool = undefined;
  await currentPool.end();
}
