# Facility persistence

With DATABASE_URL set in the server environment, Express uses PostgreSQL through the pg pool. Supply the Neon connection string with TLS enabled. The database role needs permission to create and read/write the parking_engine_events table. Without a connection string, a single local server uses embedded PostgreSQL (PGlite) under backend/.parking-data. PARKING_DATA_DIR overrides that directory.

Successful commands are journaled in order. At startup or after a worker failure, the server rebuilds the C++ indexes and facility state by replaying the journal. On remote PostgreSQL, a transaction-level advisory lock serializes synchronization and writes across application instances. A database failure discards speculative worker state. Replay time grows with history. Treat stored commands as private customer data.

The earlier neon-schema.sql is a relational schema prototype. The running application persists through its command journal and does not import existing rows from that prototype. The optional C++ SQLite wrapper remains separate.
