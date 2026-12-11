import pg from "pg";

let pool;

/** Create the pool only when a database operation is requested. */
export function getDatabasePool() {
  if (pool) return pool;

  const connectionString = process.env.DATABASE_URL;
  if (!connectionString) {
    throw new Error("DATABASE_URL must be set before using the database");
  }

  pool = new pg.Pool({ connectionString });
  return pool;
}

/** Close connections during server shutdown. */
export async function closeDatabasePool() {
  if (!pool) return;
  const currentPool = pool;
  pool = undefined;
  await currentPool.end();
}
