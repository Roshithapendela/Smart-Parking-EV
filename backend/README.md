# Express API

Run the full application using the instructions in the [root README](../README.md). Express serves the built React assets and binds to loopback. Set PORT to change the default port 3000. The dashboard is intended for a trusted local operator.

GET /api/health checks HTTP availability. GET /api/state returns slots, chargers, bookings, sessions and the waiting list. POST requests accept JSON and return HTTP 200 on success, 400 for invalid inputs or 409 for domain conflicts.

| POST path under /api | Required fields |
| --- | --- |
| parking | id, floor, rate (cents), ev (boolean) |
| parking/remove, chargers/remove, reservations/cancel, queue/cancel | id |
| parking/maintenance | id, enabled |
| chargers | id, slot, connector, power (kW) |
| reservations | id, slot, customer, start, end (Unix seconds) |
| charging/allocate | id, customer, connector, power, energy (kWh), start |
| charging/release | id, outcome (completed or cancelled) |
| queue | id, customer, connector, power, energy |
| queue/dispatch | now (Unix seconds) |

The worker accepts one operation per line. Arguments are hex-encoded UTF-8 so identifiers cannot introduce new commands. A state response contains typed rows and a terminal status. Express serializes worker calls, times them out and replays committed history after a worker restart.

After building the worker, run `npm test` here. After building the frontend, `node scripts/browser-smoke.js` tests the dashboard in headless Edge. Set BROWSER_PATH to another installed Chromium executable if needed.
