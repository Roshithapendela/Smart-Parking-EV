# ParkVolt Tech Park

Use PowerShell from the repository root. Install frontend and backend dependencies with npm ci in each directory. Use Node 22.12+ and g++ with C++17 for the server. No cloud account is required.

## Browser preview

```powershell
$env:VITE_DEMO_MODE = "true"
npm.cmd --prefix frontend run dev -- --port 5174 --strictPort
```

Open http://127.0.0.1:5174 and choose Parking layout. The operator can explore analytics, parking management, reservations, charging and waiting requests. Switch to the first driver to view an active session. Driver 28 has a pending request in the normal preset. Changing persona carries over browser changes. Changing scenario or refreshing resets the simulated data. Choose Normal, Morning rush, Nearly full, High EV demand, Maintenance or Empty. Empty retains the physical spaces and stations.

The browser simulation uses no API requests or real identities. The mock module is loaded only by the Vite development build with VITE_DEMO_MODE=true. The API proxy is disabled in that preview. No automatic fallback occurs. Stop Vite with Ctrl+C and clear the setting with `Remove-Item Env:VITE_DEMO_MODE` before normal development. Use the real seeded server for authentication, infrastructure editing, exact allocation policy and persistence. Mock mode does not reproduce the benchmark endpoint.

Optional Vite settings are VITE_DEMO_ENTRANCE=right to reverse the lane and swap the entry and exit, and VITE_DEMO_COLUMNS=4 for four bays per row. The defaults are left and six. The schematic uses slot ID order, 12 spaces per section and no geographic coordinates. Vehicle styles are illustrative. No battery telemetry is measured.

## Local persistent demo

```powershell
npm.cmd --prefix backend run build:engine
npm.cmd --prefix frontend run build
npm.cmd --prefix backend run seed:demo:dry-run
npm.cmd --prefix backend run seed:demo -- --target demo-park --confirm demo-park
npm.cmd --prefix backend run start:demo -- demo-park
```

Visit http://127.0.0.1:3010 and create a customer account. Set DEMO_PORT to override that port. This launcher ignores DATABASE_URL and uses a separate local session cookie and backend/.demo-data/demo-park. Stop it before running another command on the same PGlite directory.

To access the first seeded driver, set DEMO_DRIVER_PASSWORD privately before seeding a fresh target. Use at least 15 characters and at most 256 UTF-8 bytes. The email is pv10.driver001@example.com. Without the variable all seeded accounts use separate random discarded passwords. Rerunning the seed never changes passwords. No admin password ships with the demo. To initialize a local operator, supply PARKING_ADMIN_NAME, PARKING_ADMIN_EMAIL and PARKING_ADMIN_PASSWORD through your private environment. With the demo stopped run `npm.cmd --prefix backend run start:demo -- demo-park init-admin` and then restart the demo. This reuses the existing administrator initializer. Keep private values out of VITE variables and Git.

## Options and safeguards

Both seed commands accept --floors (1–20), --perFloor (4–100), --chargers (1 to half the capacity), --customers (10–500), --days (1–365), --seed (unsigned 32-bit), --scenario and --now (Unix seconds). Defaults are 5, 20, 20, 50, 90, 42, Normal and current time. Reuse the same seed, time zone and --now to repeat a fixture. Dry runs print the epoch and counts without opening a database. Review those values before running the matching write.

```powershell
npm.cmd --prefix backend run seed:demo:dry-run -- --scenario "Morning rush" --seed 77
npm.cmd --prefix backend run seed:demo -- --target demo-rush --confirm demo-rush --scenario "Morning rush" --seed 77
```

Use a new demo-* target for another preset or to get a fresh clock. Demo reservations have real time intervals and expire. Charging sessions remain active until explicitly released. Counts describe the generation instant. The seed returns without writing duplicate records when it finds the first deterministic driver and a journal. It refuses a nonempty facility or user store. No reset command is provided.

After migrations, synthetic accounts, worker-validated commands and a single projection initialization commit in one transaction. The C++ worker handles reservation completion, queue dispatch and station selection. A cold restart replays the journal, checks both custom indexes, verifies every slot and compares all five projections. Historical bookings use peak start hours and lower weekend volumes. Scheduled session duration comes from requested energy and power. Historical queue allocations use TP-QH- identifiers. Queue trends count these and TP-Q- demo allocations only. Older records have no general queue audit trail. Delivery telemetry, physical vehicle identities and actual unplug times are unavailable. The heatmap measures recorded starts, not sensor occupancy.

## Dedicated Neon option

Local testing is the default. Do not reuse the previously shared credential. Rotate it first and obtain permission for a dedicated empty Neon test branch with a separate database named demo-park or another demo-* name. Set PARKVOLT_DEMO_DATABASE_URL privately, never through Vite. The existing application DATABASE_URL is not a seed target. Use the dedicated hostname and database name for confirmation, without any password. The --rotated switch is operator attestation, not a provider-side check.

Only after approval, the remote CLI syntax is `npm.cmd --prefix backend run seed:demo -- --neon --target demo-park --confirm HOSTNAME/demo-park --rotated`. The script checks the hostname, requested database, server database name and existing records. For a dedicated demo server use `npm.cmd --prefix backend run start:demo -- demo-park --neon HOSTNAME/demo-park --rotated`. Do not connect a production deployment to this dataset. Remote operation has not been exercised in this milestone.

## Verification

```powershell
npm.cmd --prefix backend test
node backend/scripts/browser-smoke.js
node backend/scripts/experience-smoke.js
npm.cmd --prefix backend run test:demo
```

The last command uses headless Edge or BROWSER_PATH, an isolated Vite server and a temporary embedded database. It checks all six scenarios, API isolation, real customer and admin logins, competing requests, queue dispatch and application recovery. Captures go to frontend/screenshots/demo. The browser test restarts the listener, worker and database connection in the same Node process. The existing records test also covers recovery across Node processes.


## Existing database import

The existing-database option appends synthetic records to the ordinary application. All users see the combined facility. Use it only on an explicitly selected test database. Stop other writers first, create a current pg_dump backup and verify it with pg_restore before proceeding. Store backups outside Git. The CLI checks for a nonempty backup file. It cannot establish backup integrity or provenance on its own.

From backend, run `node scripts/seed-demo.js --append --dry-run --seed 86` and review counts. History varies by weekday, so use the same --now epoch for the write. Supply --append, --confirm with the current database name, --backup with the path of the verified backup, --seed and --now. This mode takes the connection only from backend/.env DATABASE_URL. Use the normal backend launcher after the import.

The importer holds the journal lock while replaying the old state, checking every retained facility row and appending the validated commands and new projections in one transaction. It refuses a pending pre-existing queue because dispatch could change its assignments. Existing available chargers are disabled and restored within the same worker batch to isolate synthetic allocations. Repeating an existing seed with the same deterministic account namespace skips insertion. No reset is performed.

For Windows CurrentUser DPAPI backups, use the same Windows profile to decrypt the file using System.Security.Cryptography.ProtectedData.Unprotect with null entropy and CurrentUser scope. Pass the decrypted custom archive to pg_restore for verification. Do not restore over active data.
