# ParkVolt lifecycle and automation

Run commands from the repository root. Use Node 22.12+ and a C++17 compiler.

## Startup and accounts

Build with `npm.cmd --prefix backend run build:engine` and `npm.cmd --prefix frontend run build`. Start with `npm.cmd --prefix backend start`. Use worker v4 with migration 003. Earlier workers cannot replay check-in and expiration commands. Stop older servers before upgrading. Keep the database URL private.

For a permanent operator, privately supply PARKING_ADMIN_NAME, PARKING_ADMIN_EMAIL and PARKING_ADMIN_PASSWORD through the backend process environment or ignored backend/.env. Run `npm.cmd --prefix backend run admin:init` once on the intended database. Use a unique email and a random password of 15 characters or more, up to 256 UTF-8 bytes. The initializer uses the existing salted scrypt account service. A duplicate email fails without replacing the existing account. Before removing the private bootstrap values, run `npm.cmd --prefix backend run admin:verify` after building the frontend and worker. The check uses a temporary loopback listener, Edge or BROWSER_PATH, and the configured database. It signs in, checks protected pages and APIs, signs out, and verifies the old session is invalid. It never creates an account or edits facility records. Remove bootstrap values after verification. Public registration remains customer-only. No administrator is provisioned automatically.

## Rules

- An active reservation has a half-open validity interval. A customer can check in to their own booking during that interval using POST /api/reservations/:id/check-in. Administrators can check in an eligible reservation on behalf of a customer. Check-in claims a physically available bay. A checked-in booking cannot be cancelled or manually marked available.
- At the end of the interval a checked-in booking completes. An unchecked booking expires without writing a physical availability change. There is no early no-show cutoff. The map and filtered lists continue to respect current reservation holds. The worker checks the entire requested charging interval.
- Requested charging duration is an estimate. Unmarked sessions remain active after that estimate, hold their space, show an overdue indicator and require manual release. Only explicitly recorded simulated requests can auto-complete. New demo seeds register active sessions and waiting requests transactionally. Queue IDs survive allocation. Browser simulation is separate from persisted automation.
- The server runs one reconciliation before listening, retries every 30 seconds and wakes after relevant changes. An idle or sleeping server runs no background work until it wakes. Missed reminder windows are skipped. Deadlines are evaluated against current time. No external scheduler is required.
- The journal advisory lock, local serialization, unique notification keys and transactional projection updates cover concurrent runs. Unsuccessful dispatch passes do not write empty journal events. The existing C++ queue scans in arrival order, leaving incompatible requests queued.
- The one-time script `node backend/scripts/reconcile-seed.js` previews the original reviewed import using the India time zone and exact fixture metadata. It deliberately rejects any mismatch, including an already reconciled dataset. Never use this one-time operation as a scheduled task.

## Live updates

GET /api/events is authenticated. EventSource receives change signals with no private record data. The browser refetches authorized records, refreshing on reconnection. The stream has 20-second heartbeats, periodic session validation and a 3-second retry hint. A single API process broadcasts changes locally. No distributed pub/sub is required. Other processes detect new journal events on a later transaction.

GET /api/notifications returns the signed-in customer's unread count and latest 50 items. Pass before with the last numeric ID for older items. POST /api/notifications/:id/read marks one owned item read. Confirmation, reminders up to 15 minutes before arrival, check-in window, expiration, completion, charging overdue and queue allocation notices are durable. Availability and session state come from the engine. The circular indicator represents elapsed scheduled time, never battery charge.

## Isolated checks

Run `npm.cmd --prefix backend test` and `npm.cmd --prefix backend run test:lifecycle`. The browser suite uses headless Edge or BROWSER_PATH, synthetic users and embedded PostgreSQL. Captures are under frontend/screenshots/lifecycle. The rehearsal covers legacy demo provenance, idempotence, transaction replay, simulated charging, independent occupancy, queue order, ownership, and a forced stream disconnect.
