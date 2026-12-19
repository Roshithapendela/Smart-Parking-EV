# Express API

Run the full application using the instructions in the [root README](../README.md). Express serves the built React assets and binds to loopback. Set PORT to change the default port 3000. The dashboard supports administrator and customer accounts.

## Administrator initialization

For embedded storage, stop the backend before running the initializer. Use the same database configuration as the application. From the backend directory, run the following in PowerShell. Enter a new email address and a password of at least 15 characters. The script refuses an existing email, including an existing customer account.

```powershell
$env:PARKING_ADMIN_NAME = Read-Host "Administrator name"
$env:PARKING_ADMIN_EMAIL = Read-Host "Administrator email"
$secret = Read-Host "Administrator password" -AsSecureString
try {
    $env:PARKING_ADMIN_PASSWORD = [System.Net.NetworkCredential]::new('', $secret).Password
    node --env-file-if-exists=.env scripts/init-admin.js
} finally {
    Remove-Item Env:PARKING_ADMIN_PASSWORD
    $secret.Dispose()
}
```

## Authentication and access

Account initialization and the first authentication operation apply migration 001 transactionally. PostgreSQL stores salted scrypt hashes and the digests of opaque, random session tokens. Sessions expire after eight hours. Logout deletes the session and each authenticated request checks the current account status and role. Production mode sets Secure on the host-only HttpOnly SameSite=Strict cookie and requires HTTPS. Local development uses loopback HTTP.

| Path | Method | Behavior |
| --- | --- | --- |
| `/api/auth/register` | POST | Accepts name, email and password. Creates a customer account. |
| `/api/auth/login` | POST | Accepts email and password. Issues a fresh session cookie. |
| `/api/auth/me` | GET | Returns the signed-in user's public account fields. |
| `/api/auth/logout` | POST | Revokes the session and clears the cookie. |

Send the cookie with authenticated requests. All facility and authentication writes require the header `X-Parking-Request: 1`. Browser requests must match the application origin. Set `APP_ORIGIN` to the exact frontend origin if the development proxy rewrites the Host header. The API enables no cross-origin credential sharing. Login limits use fifteen-minute windows per email and per client IP.

Administrators have facility-wide access. Customers see available infrastructure and their own bookings, sessions and queue entries. The server assigns the signed-in customer's account ID when creating these records. Legacy free-text customer identifiers remain available to administrators. The system does not associate them with new accounts by name or email.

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

### Record routes

All paths below are relative to `/api`. Collection reads return an array, including an empty array when no records match. Individual reads return an object. Missing records return 404, invalid input returns 400 and domain conflicts return 409. Mutations return `{"ok":true}` on success.

| Resource | Method and path | Input |
| --- | --- | --- |
| Parking list | GET `/parking` | Optional exact `id`, `floor`, `status`, `minRate`, `maxRate` query parameters. Rates are inclusive integer cents per hour. Status accepts available, occupied, maintenance or unavailable. Unavailable includes occupied and maintenance. |
| Parking record | GET, PUT, DELETE `/parking/:id` | PUT takes `floor`, `rate`, `ev`. |
| Parking status | PATCH `/parking/:id/availability` or `/parking/:id/maintenance` | Boolean `available` or `enabled`, respectively. |
| Charger list | GET `/chargers` | Optional `connector` and `available=true` or `available=false`. Availability accounts for the attached slot and the charger's enabled status. |
| Charger record | GET, PUT, DELETE `/chargers/:id` | PUT takes `slot`, `connector`, `power`. |
| Charger status | PATCH `/chargers/:id/status` | Boolean `enabled`. |
| Reservations | GET `/reservations` or `/reservations/:id` | Returns booking history or one booking. |
| Cancellation | PATCH `/reservations/:id/cancel` | No fields required. |
| Charging sessions and waiting list | GET `/charging/sessions` or `/queue` | Returns the corresponding collection. |

For example, `GET /api/parking?status=available&floor=2&minRate=100&maxRate=300` lists available slots on floor 2 costing 100 through 300 cents per hour.

The worker accepts one operation per line. Arguments are hex-encoded UTF-8 so identifiers cannot introduce new commands. A state response contains typed rows and a terminal status. Express serializes worker calls, times them out and replays committed history after a worker restart.

After building the worker, run `npm test` here. After building the frontend, `node scripts/browser-smoke.js` tests the dashboard in headless Edge. Set BROWSER_PATH to another installed Chromium executable if needed.
