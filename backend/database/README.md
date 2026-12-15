# ParkVolt persistence

Run commands from backend with Node 22.12+, npm ci and a C++17 compiler on PATH. Build the worker with npm run build:engine before migrating or testing.

## Local development

With DATABASE_URL unset the application uses embedded PostgreSQL (PGlite). PARKING_DATA_DIR optionally changes the default backend/.parking-data directory. Use one process per embedded directory. Stop that server before running migrations from another process.

For a standalone server, create an empty development database owned by a dedicated role. For example, from an administrative PostgreSQL shell run the following commands, entering the password interactively.

~~~sql
CREATE ROLE parkvolt_dev LOGIN;
\password parkvolt_dev
CREATE DATABASE parkvolt_dev OWNER parkvolt_dev;
~~~

Supply DATABASE_URL through the process environment or an ignored backend/.env file. Use the form postgresql://ROLE:ENCODED_PASSWORD@127.0.0.1:5432/parkvolt_dev with percent-encoded credentials. Use a database with the public schema and permission to create tables, indexes, functions, triggers and the parkvolt schema. The application uses a transaction-local public search path.

With environment variables already exported, run npm run migrate followed by npm start. To load an ignored environment file explicitly, run the following commands instead.

~~~sh
node --env-file=.env scripts/migrate.js
node --env-file=.env src/server.js
~~~

## Neon configuration for a future test

Use a dedicated, empty Neon test database or branch. Store its connection URI as DATABASE_URL in a private process environment or an ignored backend/.env.test. Ensure an inherited DATABASE_URL does not point elsewhere because exported variables take precedence over Node environment files. Use the Neon endpoint hostname and sslmode=verify-full. After checking the target, use the same explicit Node commands above with .env.test. Keep connection strings out of logs, shell history and source control.

Non-loopback URLs use verify-full for TLS certificate chain and hostname verification. The pg pool allows five clients with ten seconds for connection acquisition, thirty seconds for query responses and thirty seconds idle lifetime. Transactions use one checked-out client. Broken clients are discarded. Reconnects happen on subsequent operations. The server listens on loopback.

## Schema and recovery

Migration 001 creates user accounts, authentication sessions and rate limits. Migration 002 preserves the existing public.parking_engine_events journal and adds indexed reporting tables under parkvolt for parking_slots, chargers, reservations, charging_sessions and waiting_queue. The schema is reserved for application-managed data. Historical customer IDs are text because legacy records predate accounts. Released sessions may refer to retired chargers and slots.

The migration runner tracks versions in public.parking_migrations under an advisory transaction lock. The migration command also replays earlier events to populate the reporting tables. The old neon-schema.sql is a separate prototype. Its manually created rows are outside journal recovery.

On first facility access, after restart or after a rejected transaction, Express starts a fresh C++ worker and replays committed commands in ID order. This rebuilds the B-Tree for exact slot IDs and B+ Tree for availability. Each later operation catches up under a transaction-level advisory lock. Writes append a command and refresh the derived tables in one transaction. A failed write discards speculative worker state. If the connection drops during COMMIT, check the record before retrying because the outcome may be unknown.

Replay cost grows with journal length. A reporting refresh rewrites the full facility snapshot and can increase write volume. Treat the journal and projections as private customer data. Direct edits to projections are overwritten on refresh.

## Verification

Run npm test for the isolated embedded suite. Run npm run verify:local-pg for the standalone suite. PG_BIN optionally points to the directory containing initdb and pg_ctl. The Windows default is C:/Program Files/PostgreSQL/18/bin. The runner starts a fresh loopback-only cluster with a generated password, uses separate Node processes, then stops and removes the temporary cluster. It ignores inherited database URLs.

Local PostgreSQL 18.3 passed repeated migration, HTTP customer registration, parking edits, reservation cancellation, allocation, session release, queue ordering, restart lookup by ID and availability, and persistence checks against the derived tables. A constraint violation after journal insertion tested rollback. The suite also exercised rejected credentials, refused connections, a stalled connection, termination of a test connection during a transaction and subsequent pool recovery.

Neon verification remains pending. The local suite exercises no remote endpoint, Neon TLS handshake, cloud pooling or compute wake-up behavior.
