# ParkVolt

**Smart parking and EV charging allocation**

A practical guide for drivers, facility staff, students and developers. The examples use synthetic data. Payments operate in Stripe test mode.

![Operator overview](../frontend/screenshots/responsive/Overview-1366.png)

## Contents

1. [Introduction](#1-introduction)
2. [Features and navigation](#2-features-and-navigation)
3. [Technology stack](#3-technology-stack)
4. [System architecture](#4-system-architecture)
5. [Database design](#5-database-design)
6. [B-Tree and B+ Tree](#6-b-tree-and-b-tree)
7. [Workflows](#7-workflows)
8. [Project structure](#8-project-structure)
9. [Installation and local setup](#9-installation-and-local-setup)
10. [Customer guide](#10-customer-guide)
11. [Administrator guide](#11-administrator-guide)
12. [Seed data](#12-seed-data)
13. [HTTP API reference](#13-http-api-reference)
14. [Security and reliability](#14-security-and-reliability)
15. [Performance and benchmarks](#15-performance-and-benchmarks)
16. [Responsive design](#16-responsive-design)
17. [Testing and manual checklist](#17-testing-and-manual-checklist)
18. [Troubleshooting](#18-troubleshooting)
19. [Limitations and future scope](#19-limitations-and-future-scope)
20. [Conclusion](#20-conclusion)

## 1. Introduction

A driver looking for a charger needs more than a count of free spaces. The space must be open at the right time and the charger must match the car. Two drivers may try to book the same bay while an operator takes a station offline.

ParkVolt is a web application for a shared facility such as an office garage, campus or shopping centre. Drivers plan visits and track bills. Staff manage bays, check arrivals and see queues. A C++ engine checks each change against the current state. PostgreSQL keeps the history so a restart does not erase bookings.

The objectives are to prevent conflicting allocations, reduce searching, keep private records separate and make the decisions and their costs easy to inspect. Students can compare custom tree indexes with simple scans using measured results.

## 2. Features and navigation

Sign in with your own account. The sidebar changes with your role. On small screens use Toggle navigation. The sun or moon button changes the saved theme.

| Where to go | What you can do |
|---|---|
| Landing page | Explore an illustrative parking and charging preview. Sign in or register as a customer. |
| Home | See your saved car, available bays, upcoming visits, active charging, outstanding balance and recent notices. |
| My profile and My Garage | Update contact details and preferences, change your password and choose a default vehicle. |
| Find parking and Parking layout | Search by ID, floor and price, inspect a bay, change floors and zoom. Empty bays are distinct from reservations, parked cars, charging and maintenance. |
| Visit calendar and My reservations | Check dates, choose a car, reserve a space, cancel an eligible visit and open its QR pass. |
| Locate My Car | Find the floor and section for an active charge or checked-in visit. This uses the assigned bay, not GPS. |
| EV charging and My waiting requests | Request a compatible charger, join or cancel a queue, see the timer and stop charging. |
| Billing | Review estimates and final INR charges, access test Checkout and see invoices and refund progress. |
| Notification bell | Read notices and unread counts. Server-sent events refresh the active view. Eligible addresses may also receive Brevo mail. |
| Operator Overview and Analytics | Check occupancy and historical activity. |
| Parking management, Parking layout and EV charging | Add, update and remove eligible infrastructure, change availability and configure map order. |
| User management and Reservations | Filter accounts, change customer access and manage visits. |
| Visit calendar and Waiting queue | Verify entry and exit, review waiting drivers and dispatch compatible requests. |
| Revenue and Engine performance | Review payment trends, manage test refunds, export reports and inspect recorded benchmarks. |

## 3. Technology stack

| Technology | Why and where it is used |
|---|---|
| React and Vite | React keeps forms, dialogs and maps in sync with data. Vite builds the site into static assets served by Express. |
| CSS, SVG, Inter and Lucide | Responsive styles, scalable cars, typography and icons keep the interface lightweight. |
| Recharts | Draws the technical performance charts from recorded results. |
| qrcode.react and jsQR | Generate passes and decode local camera or image pixels without sending frames to a scanner service. |
| Node.js and Express | Serve browser requests, authenticate users, coordinate database transactions and supervise the worker. |
| C++17, g++, CMake, Ninja and CTest | Implement and compile the allocation engine, configure builds and execute native tests. |
| PostgreSQL, Neon and pg | PostgreSQL provides transactions and constraints. Neon hosts the existing database. The Node driver reuses connections. |
| PGlite | Embedded PostgreSQL for isolated workflows and tests without remote credentials. |
| Node crypto | Provides password hashing, random tokens and digests. |
| Stripe SDK and PDFKit | Create test payment sessions, verify signed callbacks and render private PDF receipts. |
| Brevo and Nodemailer | Brevo REST sends eligible transactional mail. Nodemailer supports the optional SMTP reset path. |
| EventSource | Receives lightweight change notices over an open HTTP connection. |
| Node test runner and Playwright Core | Exercise services and drive real browser workflows using synthetic users. |

## 4. System architecture

![Request and data flow](diagrams/architecture.svg)

1. The driver submits a time range and a bay. React sends a same-origin request with the session cookie.
2. Express verifies the session, supplies the customer identity and validates the input. The browser cannot choose a different owner.
3. The server starts a transaction. An advisory lock serializes facility mutations. The worker replays any commands committed by another writer since its last read.
4. The worker checks the slot and overlapping intervals. A conflict returns HTTP 409. A successful change produces a small description of what changed.
5. The backend saves the command to the journal, updates reporting tables and records applicable costs and notices. A failed transaction rolls back and discards the changed worker.
6. After commit, the API replies and publishes a change. EventSource tells connected browsers to fetch the latest authorized records.

A journal is an ordered list of accepted commands. A projection is a table prepared for reading, such as the current list of bays. The worker runs as a child process with a line protocol over standard input and output. Stripe and email run through server-side integrations.

## 5. Database design

![Simplified relationships](diagrams/er-simple.svg)

The public schema stores accounts and durable business records. The parkvolt schema contains facility projections and supporting operational data. A primary key (PK) identifies a row. A foreign key (FK) requires a matching parent. Solid arrows show enforced links, pointing from parent to child. Dashed arrows show application associations or data flow. A user can have many sessions but only one current reset row.

![All application tables](diagrams/er-complete.svg)

The following enlargements and dictionary use the PostgreSQL catalog at migration 008 plus migration 009. Text identifiers in worker records can outlive changes to a car or charger. They do not imply foreign keys.

| Table | Purpose | Columns | Primary key | Foreign keys |
|---|---|---|---|---|
| parkvolt.chargers | Station linked to one bay | id, slot, connector, power, enabled, available | (id) | (slot) REFERENCES parkvolt.parking_slots(id) |
| parkvolt.charging_sessions | Session and assigned charger | id, customer, charger, slot, start, end, status | (id) | None |
| parkvolt.notifications | Inbox and email delivery | id, customer, kind, record_id, message, created_at, read_at, email_status, email_due, email_attempts | (id) | None |
| parkvolt.parking_slots | Physical bay inventory | id, floor, rate, available, ev, maintenance | (id) | None |
| parkvolt.reservations | Time window and check-in | id, slot, customer, start, end, status, checked_in | (id) | (slot) REFERENCES parkvolt.parking_slots(id) |
| parkvolt.simulated_requests | Explicit simulation tags | id, customer | (id) | None |
| parkvolt.waiting_queue | Ordered charging requests | id, customer, connector, power, energy, position | (id) | None |
| public.parking_attempts | Checkout attempts | id, bill, session_id, state, created | (id) | (bill) REFERENCES parking_bills(id) |
| public.parking_auth_limits | Hashed rate limit buckets | key, attempts, expires_at | (key) | None |
| public.parking_billing_policy | Pricing defaults | singleton, discount_bps, ev_hourly, tax_bps, cutoff_minutes, early_bps, late_bps | (singleton) | None |
| public.parking_bills | Historical charges and refunds | id, invoice, customer, kind, reference, location, begins, seconds, details, discount, rate, policy, subtotal, tax, total, status, issued, cancelled, paid_at, payment_id, refund_due, refund_key, refund_id, refund_at, refund_status | (id) | (customer) REFERENCES parking_users(id) |
| public.parking_coordinates | Map section overrides | floor, section, positions, reverse_lane | (floor, section) | None |
| public.parking_engine_events | Committed worker commands | id, command | (id) | None |
| public.parking_gateway_events | Deduplicated Stripe callbacks | id, event_type, received | (id) | None |
| public.parking_migrations | Installed schema versions | version | (version) | None |
| public.parking_passes | Current QR digest | booking, owner, digest, checkout, expires | (booking) | (owner) REFERENCES parking_users(id) |
| public.parking_resets | Single-use password reset | user_id, digest, expires_at | (user_id) | (user_id) REFERENCES parking_users(id) ON DELETE CASCADE |
| public.parking_sessions | Hashed login sessions | digest, user_id, expires_at | (digest) | (user_id) REFERENCES parking_users(id) ON DELETE CASCADE |
| public.parking_users | Identity and access | id, name, email, password_hash, role, status, created_at, updated_at, phone, preferred_connector, preferred_floor | (id) | None |
| public.parking_vehicle_history | Immutable vehicle snapshots | kind, request_id, owner, vehicle | (kind, request_id, owner) | (owner) REFERENCES parking_users(id) |
| public.parking_vehicles | Saved cars | id, owner, registration, brand, model, colour, fuel, connector, body_style, is_default | (id) | (owner) REFERENCES parking_users(id) |

### Reading the relationships

![Accounts and vehicles](diagrams/er-identity.svg)

One account can own several vehicles. Owner plus registration is unique. A partial unique index allows at most one default per owner. A saved vehicle is optional. A vehicle history row preserves the chosen details for a request even if the garage entry later changes.

![Parking and passes](diagrams/er-parking.svg)

A slot has many time-separated reservations. The booking key permits one current pass per booking. Its owner must exist. The booking link is checked by application code. A floor is a numeric attribute, not a separate table.

![Charging and queue](diagrams/er-charging.svg)

A charger references a bay. A request can become a session under the same ID. Session history stores identifiers without requiring a current charger row. Queue positions are unique.

![Billing and notifications](diagrams/er-payments.svg)

A chargeable parking or charging record can have one bill per kind and reference. A bill may have multiple attempts. A provider event ID is recorded once. Notification delivery is tracked separately from payment confirmation.

![Journal and reporting](diagrams/er-journal.svg)

The journal stores commands, not customer passwords. The event sequence rebuilds the facility through the worker. It does not replace backups of accounts, passes, payments or notifications.

## 6. B-Tree and B+ Tree

Consider three bay IDs A, B and C. A multiway tree compares a key with several sorted separators before choosing a child. Keeping leaves at the same depth avoids a long chain of comparisons.

![Tree example](diagrams/trees.svg)

| Operation | B-Tree | B+ Tree |
|---|---|---|
| Find one key | A match can occur in an internal node | Descend to the matching leaf |
| Storage | IDs appear throughout the tree | Leaves store composite keys and slot IDs |
| Insert | Split a full node and promote a separator | Split a leaf, repair links and copy a separator upward |
| Delete | Borrow from a sibling or merge underfull nodes | Rebalance and maintain separators and next-leaf links |
| Range | The implementation provides ordered traversal | Find the lower bound, follow linked leaves through the upper bound |

From dsa-engine/src/ParkingService.cpp, the service constructs two indexes.

```cpp
ParkingService::ParkingService() : ids_(std::make_unique<BTree>(3)),
    availability_(std::make_unique<BPlusTree>(4)) {}
```

The ID lookup checks the tree against the record store. The following lines come from different lookup paths.

```cpp
const bool indexed = ids_->search(id);
const auto ids = availability_->range_query(prefix, upper);
```

Availability comes first, followed by ten-digit floor and rate fields and the bay ID. For example, an available A1 on floor 2 at 150 paise per hour sorts under `1|0000000002|0000000150|A1`. Padding keeps numeric order when comparing text. The prefix ending in a vertical bar is bounded by incrementing that final character. A status change removes the old key and inserts a new one. The API additionally subtracts reservations covering the current time.

Read BTree.cpp for search, traversal and deletion. BPlusTree.cpp contains split_leaf, split_internal, range_query and rebalance_after_remove. ParkingService.cpp owns the records, rebuild_indexes and indexes_consistent. ReservationService.cpp handles time conflicts and ChargingService.cpp handles connector matching and queue rules.

For fixed node size, balanced point operations take O(log n) tree levels. A B+ scan visits O(log n + k) entries for k candidates. Both trees use O(n) space. Shifting vector entries, comparing strings, filtering rates, ordering results and serializing responses add work. A broad query can inspect all slots. Building by repeated insertion costs O(n log n). PostgreSQL indexes serve SQL reads independently.

### Reservation boundaries and locking

Bookings use Unix timestamps in seconds and half-open intervals `[start, end)`.
An active booking conflicts when its start is before the requested end and its
end is after the requested start. Adjacent bookings do not conflict. Cancelled
and completed bookings do not block new requests. A future booking does not
change the parking slot's availability flag.

Each ParkingService owns the facility's booking history and a recursive mutex.
ReservationService instances reference that facility and share its history. Booking
creation locks the facility across lookup, conflict checking and insertion.
Parking operations acquire the same mutex, including when a service calls another
parking method on the same thread. Slot deletion preserves all booking history.
Entering maintenance requires a free slot with no active booking.

ParkingApplication acquires its coordinator lock before the facility lock during
operations involving chargers and sessions. Facility methods never acquire the
coordinator lock. Independent facilities have independent state.

## 7. Workflows

![Accounts and visits](diagrams/flow-visits.svg)

1. Register with an email and password. The server stores a salted hash. Sign in to receive a session.
2. Choose a calendar interval. Select a vehicle, floor and slot. Review the rate and confirm. The server checks again under the transaction lock.
3. A reservation holds an interval. Check-in records occupancy. At the end, an unchecked visit expires and a checked-in visit completes.
4. Show the entry pass to an administrator. After entry request a new exit pass. Verification consumes the matching token and rejects duplicates.

![Operations and recovery](diagrams/flow-operations.svg)

1. Request charging with connector, power and energy needs. A compatible available station starts a session. Otherwise join the waiting list.
2. When a charger becomes available, dispatch examines requests in arrival order and chooses a compatible request. An incompatible request keeps its place.
3. The scheduler checks for upcoming bookings within 15 minutes and reconciles overdue work. Only explicitly simulated charging can finish on time alone. A real overdue session needs confirmation.
4. A change triggers an SSE notice. Reconnection refreshes data. After restart the worker reads committed events and rebuilds the custom indexes.

![Payment, refund and email](diagrams/flow-billing.svg)

1. Snapshot rates and policy. Compute the subtotal in paise, subtract the discount and add tax. Each line uses half-up integer rounding. At 200 paise per hour, 90 minutes costs 300 paise before adjustments.
2. Request a server-created test Checkout session. A return to Billing is not proof of payment. Signed events and provider reconciliation determine status.
3. Cancelling or expiring a booking releases its hold according to lifecycle rules. A late payment does not revive an expired reservation. Review refund eligibility and reconcile the provider response.
4. Eligible notices are claimed transactionally. The email service checks the recipient and records delivery status. An uncertain delivery should be investigated before sending again.
## 8. Project structure

```text
smart-parking-ev/
  frontend/
    src/              React screens, shared components and API calls
      styles/         Responsive themes and motion
      mocks/          Deterministic facility generator and preview
    public/           Browser icon
    screenshots/      Browser test evidence
  backend/
    src/
      config/         PostgreSQL pool and environment
      routes/         Permissions, validation and HTTP handlers
      services/       Engine bridge, journal, payments and mail
      middleware/     Safe errors
    database/migrations/  Ordered SQL scripts 001 through 009
    scripts/          Build, seed, profile and browser commands
    test/             Node test suites
  dsa-engine/
    include/          C++ interfaces and models
    src/              Trees, services and worker protocol
    tests/            Native assertions and reference model
    benchmarks/       Measurement program and recorded results
  docs/diagrams/      Graphviz source and SVG illustrations
```

Start at frontend/src/main.jsx and follow one action into backend/src/app.js, routes/facility.js and services/engine.js. Open dsa-engine/src/worker.cpp to see command dispatch. Read projections.js and lifecycle.js to see how a committed action changes later views. The active database path is Node and PostgreSQL. The optional native database adapter is outside the web request path.

## 9. Installation and local setup

### Prepare the laptop

Use Git, Node.js 22.12 or later with npm, a C++17 compiler supporting g++, CMake, Ninja and Microsoft Edge. PostgreSQL 18 command-line tools are needed for backup and standalone recovery tests. These instructions use PowerShell. On another platform set BROWSER_PATH to a compatible Chromium executable and PG_BIN to the PostgreSQL binary directory.

```powershell
git clone https://github.com/Roshithapendela/Smart-Parking-EV.git
Set-Location Smart-Parking-EV
node --version
g++ --version
npm.cmd --prefix backend ci
npm.cmd --prefix frontend ci
npm.cmd --prefix backend run build:engine
npm.cmd --prefix frontend run build
```

Use the existing folder if you have the local changes. A fresh clone only includes published commits. The worker build produces dsa-engine/build/parking_worker_v4.exe on Windows. The React build produces frontend/dist. Rebuild after changing the respective source.

For the native test build, use the installed CMake and Ninja or install the user-local tools with Python 3.

```powershell
python -m pip install --user cmake ninja
$scripts = python -c 'import sysconfig;print(sysconfig.get_path("scripts","nt_user"))'
$env:Path = "$scripts;$env:Path"
cmake -S dsa-engine -B dsa-engine/build/debug -G Ninja -DCMAKE_BUILD_TYPE=Debug -DCMAKE_CXX_COMPILER=g++
cmake --build dsa-engine/build/debug
ctest --test-dir dsa-engine/build/debug --output-on-failure
```

### Configure private settings

Keep backend/.env on the laptop. Never overwrite an existing file. Only on first setup, copy backend/.env.example if the destination is absent. Edit privately and keep all secrets out of frontend variables and screenshots.

| Setting | Use |
|---|---|
| DATABASE_URL | Existing Neon connection string. Remote connections enforce certificate and hostname verification. A missing URL selects embedded storage, so verify the intended target before startup. |
| PORT, APP_ORIGIN | Default port 3000. For local testing use http://localhost:3000 without a trailing slash. Use the same hostname in the browser. |
| PARKING_ADMIN_NAME, PARKING_ADMIN_EMAIL, PARKING_ADMIN_PASSWORD | Set privately for initial setup. Use a unique password of at least 15 characters. Remove initialization values after use. |
| STRIPE_SECRET_KEY, STRIPE_WEBHOOK_SECRET | Test credentials only. The application requires a valid origin and webhook secret to enable Checkout. Never bypass verification. |
| EMAIL_PROVIDER, BREVO_API_KEY, SMTP_FROM | Select brevo, supply a private API key and verified sender. Restrict delivery with PARKVOLT_EMAIL_ALLOWLIST. Keep test recipients limited to your own verified address. |
| SMTP_HOST, SMTP_USER, SMTP_PASSWORD | Only for the alternate SMTP password-reset path. Do not use for synthetic identities. |
| REQUEST_LOG | Set to 1 for local structured request logs. |
| DEMO_DRIVER_PASSWORD | Process environment for first creation of the local synthetic driver only. |

### Initialize and start

Back up the intended database before schema changes. Use the migration command once per update. It checks version history and runs pending migrations. Startup also reconciles due lifecycle work. Starting on Neon can change overdue records.

```powershell
git check-ignore backend/.env
npm.cmd --prefix backend run migrate
# Only for a new administrator
npm.cmd --prefix backend run admin:init
npm.cmd --prefix backend start
```

Expect migration and journal recovery confirmation, then a listening message. Use a second terminal for the next checks.

```powershell
Invoke-RestMethod http://localhost:3000/api/health
Invoke-RestMethod http://localhost:3000/api/ready
Start-Process http://localhost:3000
```

Expect ok and ready. A duplicate admin email should be rejected. Use the existing account instead of replacing it. Stop with Ctrl+C.

### Phone on the same private Wi-Fi

Leave Express on loopback. On an Android device with wireless debugging, use the free Android Platform Tools on a trusted private network. Pair only your own phone. Use its pairing and connection addresses from Developer options. They normally have different ports.

```powershell
$pair = Read-Host "Phone pairing IP and port"
adb pair $pair
$phone = Read-Host "Phone debugging IP and port"
adb connect $phone
adb reverse tcp:3000 tcp:3000
```

Enter the temporary pairing code at the prompt. Open http://localhost:3000 in the phone browser. Camera permission still requires a secure browser context. Finish with the following commands, then turn wireless debugging off.

```powershell
adb reverse --remove tcp:3000
adb disconnect $phone
```

For iOS or a phone without ADB, use a trusted private HTTPS reverse proxy restricted by firewall to the phone IP, point it at loopback and match APP_ORIGIN to that HTTPS origin. Do not expose a public tunnel or open router ports. Device forwarding and iOS remain manual checks.

### Choosing a portal and origin

Use the origin that matches APP_ORIGIN. The production bundle is served by Express at http://localhost:3000. During development set APP_ORIGIN to http://localhost:5173, restart the backend and run `npm.cmd --prefix frontend run dev` in a second terminal. Vite proxies /api to the backend. Never weaken the origin check to accommodate a second tab.

| Purpose | Customer | Administrator |
|---|---|---|
| Sign in | #/login | #/admin/login |
| Recover | #/forgot | #/admin/forgot |
| Reset from private link | #/reset/T | #/admin/reset/T |
| Dashboard | #/customer | #/admin |

Append the fragment to the site address followed by a slash. T is a private token supplied by email. Do not copy it into reports. A valid session survives reload until revoked or expired. Sign out before changing portals or use separate browser profiles. After expiration follow Sign in on the access screen. If access is forbidden, choose Return to dashboard.

## 10. Customer guide

Open [customer login](http://localhost:5173/#/login) in development or [customer login on Express](http://localhost:3000/#/login). Get started opens #/register. Enter your password twice. The strength hint is local guidance. A passphrase must be at least 15 characters and no more than 256 bytes.

![Customer sign in](../frontend/screenshots/portals/login-light-1440.png)
![Create a customer account](../frontend/screenshots/portals/register-light-390.png)

For recovery select Forgot password, enter the account email and submit. If eligible, use the latest email within 20 minutes. Confirm the new password. Successful reset revokes previous sessions and returns you to customer login. Request another link if the previous link is expired or already used.

![Customer recovery](../frontend/screenshots/portals/forgot-dark-390.png)

![Customer home](../frontend/screenshots/responsive/Home-1366.png)

1. Choose Register, enter your name and email and create a unique password. Sign in. Check the Home greeting. Use My profile to change phone and preferences. Change password requires the current password.
2. Open My Garage. Add a registration, make, model, colour, body style and fuel. Select a connector for an electric or plug-in vehicle. Choose Make default and reopen the screen. Use Edit or Remove only on your own test cars.

![Garage](../frontend/screenshots/members/garage.png)

3. Open Find parking. Search by ID or combine floor, availability and price. Check units before entering a value. Parking layout shows bay states and a selectable detail panel. Zoom and pan to inspect a smaller section.
4. In Visit calendar choose a day, week or month. Select the start and end, vehicle, floor and available bay. Review the time, location and cost before confirming. An adjacent interval can start at the preceding end. A conflicting interval must be rejected.

![Visit calendar](../frontend/screenshots/visits/calendar.png)
![Booking review](../frontend/screenshots/visits/review.png)

5. Open My reservations or the calendar to view the pass. Show it to the operator during the valid interval. After check-in use Locate My Car. Request a new pass at exit. To cancel an eligible unchecked visit, choose Cancel and confirm. Review the refund policy first.

![Synthetic pass](../frontend/screenshots/visits/pass-mobile.png)

6. Open EV charging, choose an electric car and enter required power and requested energy. If no station matches, submit a waiting request. Check My waiting requests and the notification bell. Cancel an unwanted request. When allocated, inspect the station, elapsed time and estimated cost. Select End Charging and confirm.

![Charging session](../frontend/screenshots/visits/charging.png)

7. In Billing, inspect the breakdown and payment status. For an eligible item open the test Checkout review. Proceed only when it clearly indicates test mode. Use provider test inputs exclusively. A pending result must stay pending until confirmed. Open a finalized row to download its PDF. Check the refund state separately.

![Customer billing](../frontend/screenshots/billing/customer.png)

## 11. Administrator guide

Use Administrator Portal in the footer, [Vite operations login](http://localhost:5173/#/admin/login) or [Express operations login](http://localhost:3000/#/admin/login). Check for the Operations name and Restricted access indicator. No public administrator signup exists. Use Forgot password here for a role-specific email link. Sign in again after reset. Back to ParkVolt returns to the public site.

![Operations sign in](../frontend/screenshots/portals/admin-login-dark-1440.png)
![Operations on mobile](../frontend/screenshots/portals/admin-login-light-390.png)

1. Sign in using the initialized administrator account. Compare Overview counts with Analytics and the floor plan. Check the time period before comparing totals.
2. Under Parking management create a uniquely named test slot with floor, hourly rate in paise and EV capability. Inspect Details, edit the rate and test maintenance. Use Parking layout to order a section and reverse its direction.

![Facility layout](../frontend/screenshots/visits/layout.png)

3. In EV charging add a station on an EV bay. Set its connector and rated power. Check that an active session blocks incompatible edits or removal. Inspect Waiting queue, release an eligible test charger and confirm compatible dispatch.
4. Open User management. Search by role, status or text. Disable and reactivate only a disposable customer. Under Reservations and Visit calendar filter the test visit.

![User management](../frontend/screenshots/members/users.png)

5. Open the pass verifier in Visit calendar. Choose Start camera and grant access. Present one entry code, confirm the result, clear the scan and try a duplicate. Test image upload and manual entry. Obtain a fresh exit pass for checkout. Stop the camera.

![Pass verifier with a synthetic QR](../frontend/screenshots/visits/camera.png)

6. In Revenue choose daily, weekly or monthly aggregation. Separate parking from charging totals. Filter a transaction, inspect refund eligibility, reconcile provider status and export the filtered CSV. Keep private exports out of Git.
7. Open Engine performance and compare recorded workloads. Opening this page reads stored results without launching a load test.

![Revenue dashboard](../frontend/screenshots/billing/revenue.png)
![Technical dashboard](../frontend/screenshots/premium/performance-1440.png)

## 12. Seed data

Seed data is a set of invented examples for exercising the interface without relying on real customers. ParkVolt uses a deterministic generator. A fixed seed and Unix timestamp allow comparisons. The default profile has 5 floors, 100 spaces, 20 chargers, 50 driver accounts and a 90-day history.

```powershell
npm.cmd --prefix backend run seed:demo:dry-run
npm.cmd --prefix backend run seed:demo:dry-run -- --now 1797423627 --seed 42
npm.cmd --prefix backend run test:demo
```

The normal preview for this review showed 35 available, 30 occupied, 15 reserved, 12 charging and 8 maintenance bays. It included 8 ready chargers, 8 waiting requests, 498 historical bookings and 205 historical charging sessions. History can vary with the chosen clock. Preview alternatives include Morning rush, Nearly full, High EV demand, Maintenance and Empty.

Both seed commands accept --floors (1–20), --perFloor (4–100), --chargers (1 to half the capacity), --customers (10–500), --days (1–365), --seed (unsigned 32-bit), --scenario and --now (Unix seconds). Defaults are 5, 20, 20, 50, 90, 42, Normal and current time. Reuse the same seed, time zone and --now to repeat a fixture. Dry runs print the epoch and counts without opening a database. Review those values before running the matching write.

### Existing Neon data

The read-only inventory found 101 spaces, 21 chargers, 53 accounts, 527 reservations, 226 charging sessions, 2,176 journal commands and zero current waiting requests. Those totals differ from a newly generated facility. The original 50 synthetic identities were already present. No facility reseed was required.

The approved garage update created exactly 50 vehicles for those identities after a verified backup. An immediate retry inserted zero. Each got one default. The model set covers petrol, diesel, hybrid and electric cars with multiple colours and connector types. Real accounts, existing garage data, the journal and billing were preserved.

```powershell
Push-Location backend
node --env-file=.env scripts/seed-garages.js --dry-run
Pop-Location
```

The garage script requires both the generated UUID and matching pv10.driver address, an active customer role and an empty garage. It uses PVTEST registrations. Only after a new approval and backup, run the same script with `--apply DATABASE_NAME BACKUP_PATH` in place of `--dry-run`. Do not publish a password or pass a URL on the command line. Original facility import is a separate guarded operation. Never clear a marker or replay a full facility seed to fill one missing scenario.

### Test access

Use your own freshly registered test account on the existing application. For disposable local testing only, the generator can create an embedded fixture under backend/.demo-data. This does not require a second hosted database. In a clean PowerShell session with no remote variables loaded, set DEMO_DRIVER_PASSWORD privately before first creation.

```powershell
$env:DEMO_DRIVER_PASSWORD = Read-Host "New local fixture password" -MaskInput
npm.cmd --prefix backend run seed:demo -- --target demo-park --confirm demo-park
Remove-Item Env:DEMO_DRIVER_PASSWORD
npm.cmd --prefix backend run start:demo -- demo-park
```

Use PowerShell 7 and at least 15 characters. Open http://localhost:3010 and sign in as pv10.driver001@example.com using the local password you chose. Repeating the seed does not reset a password. Do not assume access to a previously seeded Neon identity.

Pass tokens are generated on demand. Valid, expired and replayed passes, late payments, failures, pending Checkout, refunds and notification delivery use isolated test fixtures. These cases intentionally do not create synthetic provider confirmations on Neon. Use the visits, billing, lifecycle and email tests for repeatable edge cases.
## 13. HTTP API reference

Prefix each path with `/api/`. P is public, S is signed in, C is customer only, A is administrator only and W requires a verified Stripe signature. S routes restrict customers to their own private records and eligible infrastructure. Supply a session cookie and `X-Parking-Request: 1` for normal mutations. Send JSON with the correct content type. The webhook takes its original raw bytes.

Examples use compact field notation. Replace :id with the indicated resource ID. S and E in time fields are Unix seconds with S before E. T denotes a fresh private token. Administrators supply customer on bookings, charging requests and queue entries and start on allocation. Customer identity comes from the session. A saved vehicleId can accompany booking, charging and queue requests. Empty requests have no required fields. The response shorthand ok means `{"ok":true}`.

```json
{"id":"A1","floor":1,"rate":150,"ev":true}
```

A car request includes registration, brand, model, colour, fuel, connector and body_style. For example, use PVTEST1, Tata, Nexon, Blue, Electric, CCS2 and SUV. Send an empty connector for petrol. A pricing policy includes ev_hourly, tax_bps, discount_bps, cutoff_minutes, early_bps and late_bps. Basis points are hundredths of one percent. A coordinate list must match the section.

### Access and profiles

| Method and path | Role | Action | Request | Response |
|---|---|---|---|---|
| GET health | P | Check liveness | — | status=ok |
| GET ready | P | Probe worker and DB | — | status=ready or 503 |
| POST auth/register | P | Register a customer | name=Ada email=you@example.test password=private | 201 user |
| POST auth/admin/login | P | Administrator only | email=staff@example.test password=private | user + cookie |
| POST auth/admin/forgot | P | Request staff recovery | email=staff@example.test | ok |
| POST auth/admin/reset | P | Consume staff token | token=T password=private | ok |
| POST auth/login | P | Customer only | email=you@example.test password=private | user + cookie |
| POST auth/logout | S | Invalidate session | — | 204 |
| GET auth/me | S | Read current identity | — | user |
| POST auth/forgot | P | Request recovery | email=you@example.test | ok |
| POST auth/reset | P | Consume reset token | token=T password=private | ok |
| POST account/password | C | Change password | currentPassword=old password=new | ok |
| GET account | C | Read profile | — | name, phone, preferences |
| PUT account | C | Save profile | name=Ada phone="" preferred_connector=CCS preferred_floor=1 | saved profile |
| GET driver-summary | C | Load home cards | — | vehicle, vehicles, due, notices |
| GET users | A | Filter users | ?status=ACTIVE&role=CUSTOMER | user array |
| PATCH users/:id | A | Change access | status=DISABLED | ok |
| GET vehicles | C | View garage | — | vehicle array |
| POST vehicles | C | Add car | car | 201 vehicle |
| PUT vehicles/:id | C | Replace car details | car | vehicle |
| PUT vehicles/:id/default | C | Choose default | — | ok |
| DELETE vehicles/:id | C | Remove car | — | ok |

### Parking and visits

| Method and path | Role | Action | Request | Response |
|---|---|---|---|---|
| GET parking | S | Filter bays | ?floor=1&status=available&minRate=50&maxRate=500 | slot array |
| GET parking/:id | S | Look up slot | A1 | slot |
| POST parking | A | Add bay | id=A1 floor=1 rate=150 ev=true | ok |
| PUT parking/:id | A | Edit bay | floor=1 rate=175 ev=true | ok |
| PATCH parking/:id/availability | A | Set occupancy | available=false | ok |
| PATCH parking/:id/maintenance | A | Set maintenance | enabled=true | ok |
| POST parking/maintenance | A | Maintenance shortcut | id=A1 enabled=false | ok |
| DELETE parking/:id | A | Remove eligible bay | A1 | ok |
| POST parking/remove | A | Remove by body ID | id=A1 | ok |
| GET reservations | S | List visible visits | — | booking array |
| GET reservations/:id | S | View a visit | R1 | booking |
| POST reservations | S | Book a time range | id=R1 slot=A1 start=S end=E | ok |
| PATCH reservations/:id/cancel | S | Cancel a visit | R1 | ok |
| POST reservations/cancel | S | Cancel by body ID | id=R1 | ok |
| POST reservations/:id/check-in | S | Check in within interval | R1 | ok |
| GET calendar | S | Read up to 44 days | ?from=S&to=E&floor=1 | floors, bookings |
| GET availability | S | Check interval | ?start=S&end=E&floor=1&page=0 | available slots |
| GET locate | C | Find current assignments | — | slot, floor and page array |
| POST passes | C | Issue or rotate a pass | id=R1 | token, checkout, expires |
| POST passes/verify | A | Consume pass | token=T checkout=false | id, checkout |
| PUT coordinates | A | Save section order | floor=1 page=0 positions=["A1"] reverse=false | ok |

### Charging, live views and reports

| Method and path | Role | Action | Request | Response |
|---|---|---|---|---|
| GET chargers | S | Find stations | ?connector=CCS&available=true | charger array |
| GET chargers/:id | S | View a station | C1 | charger |
| POST chargers | A | Add station | id=C1 slot=A1 connector=CCS power=50 | ok |
| PUT chargers/:id | A | Update station | slot=A1 connector=CCS power=60 | ok |
| PATCH chargers/:id/status | A | Disable or enable | enabled=false | ok |
| DELETE chargers/:id | A | Remove idle station | C1 | ok |
| POST chargers/remove | A | Remove by ID | id=C1 | ok |
| GET charging/sessions | S | List visible sessions | — | session array |
| POST charging/allocate | S | Request compatible EV bay | id=S1 connector=CCS power=20 energy=5 | ok |
| POST charging/end | S | Complete session | id=S1 | ok |
| POST charging/release | A | Release station | id=S1 outcome=completed | ok |
| GET queue | S | Read waiting requests | — | request array |
| POST queue | S | Join queue | id=Q1 connector=CCS power=20 energy=5 | ok |
| POST queue/cancel | S | Cancel request | id=Q1 | ok |
| POST queue/dispatch | A | Match eligible requests | now=S | ok |
| GET experience/layout | S | Read map | ?floor=1&page=0 | bays and layout |
| GET experience/charging | S | Read charging view | — | session and station details |
| GET experience/queue | S | Read queue view | — | queue details |
| GET events | S | Listen for updates | — | SSE ready, change, expired |
| GET notifications | S | Read earlier notices | ?before=150 | items, unread |
| POST notifications/:id/read | S | Mark as read | 12 | ok |
| GET state | A | Facility snapshot | — | slots, bookings, chargers, sessions, waiting |
| GET benchmarks | A | Stored engine measurements | — | benchmark data |

### Payments

| Method and path | Role | Action | Request | Response |
|---|---|---|---|---|
| GET billing | S | Filter bill history | ?kind=parking&status=due | rows, more, summary |
| PUT billing/policy | A | Set future pricing | policy | ok |
| GET billing/report.csv | A | Export matching records | ?kind=charging | CSV attachment |
| GET billing/:id/invoice.pdf | S | Download issued receipt | bill UUID | PDF attachment |
| POST billing/:id/checkout | C | Start test Checkout | — | url |
| POST billing/:id/sync | S | Reconcile test status | — | ok |
| POST billing/:id/cancel | C | Cancel checkout attempt | — | ok |
| POST billing/:id/refund | A | Request eligible refund | — | ok |
| POST stripe/webhook | W | Verify provider event | signed raw event | HTTP 200 on acceptance |

An invalid request can return 400, a missing session 401, forbidden access or origin 403, a missing or concealed record 404 and an overlap, stale pass or ineligible payment 409. Rate limits return 429. Check provider configuration for 502 or 503. After a network failure read the current status before retrying a mutation.

### Security API additions

All paths use the /api prefix. JSON mutations require X-Parking-Request set to 1. Login accepts an optional boolean remember. Administrator login can return HTTP 202 with a short-lived challenge. The client must finish that challenge before entering Operations.

| Method and route | Access and purpose |
| --- | --- |
| POST /auth/verify | Submit a single-use token from the email fragment |
| POST /auth/resend | Limited customer session, subject to cooldown |
| POST /auth/admin/challenge | Submit challenge and code for staff login |
| GET /security | Own sessions, activity and security status |
| POST /security/confirm | Refresh five-minute authorization with password and enrolled factor |
| POST /security/revoke | Own session ID, others or all in scope |
| POST /security/mfa/setup | Recently authenticated administrator starts five-minute enrollment |
| POST /security/mfa/enable | Verify setup code and receive recovery codes once |
| POST /security/mfa/regenerate | Replace recovery codes after recent authentication |
| POST /security/mfa/disable | Disable protection after recent authentication |
| GET /security/audit | Staff search, action, actor, from, to, page and optional csv=1 |
| GET /security/export | Recently authenticated customer downloads own JSON |
| POST /security/deletion | Recently authenticated customer submits confirm set to REQUEST |

## 14. Security and reliability

### Account security and recovery

![Authentication flows for customers and staff](diagrams/flow-auth.svg)

Customers receive limited access at registration. Follow the link and press **Verify email**. The link opens a confirmation page so a mail scanner visiting it cannot consume it by GET. The session can still sign out, recover a password and request another email. Resending replaces the previous link. After confirmation select **Continue**. Sign in again in another browser. Existing customers must confirm their own address. The migration provides no verification evidence. Never deliver to synthetic addresses. Use the isolated fixture suite or isolated demo with reserved identities for demonstrations.

![Customer security and session management](../frontend/screenshots/security/CUSTOMER-1440-light.png)

Open the profile menu and choose **Security and sessions**. Review sign-in times, expiry, activity and browser labels. These labels are estimates. End an unfamiliar session or sign out everywhere. To download your own data or request deletion, confirm your identity if more than five minutes have elapsed. The download contains private information. Keep it in a safe place.

![Mobile account controls](../frontend/screenshots/security/CUSTOMER-390-dark.png)

### Authenticator setup for operations

1. Sign in through the administrator portal. Existing administrators keep password access until enrollment. Open **Security and sessions**. Confirm your password if prompted.
2. Select **Set up authenticator**. Scan the QR in Google Authenticator, Microsoft Authenticator or another TOTP app. Alternatively type the manual key into your app. Never send a screenshot or save it with a password.
3. Type the six digits and select **Enable MFA**. Only this confirmation activates MFA. Save the ten recovery codes offline before leaving. Each works once. Enabling or changing protection ends other sessions.
4. Next time enter the password and one fresh authenticator code. A code changes every 30 seconds. The server permits one step on either side and rejects previously accepted steps. The challenge expires after three minutes. A recovery code can replace the authenticator at login.
5. If a phone is lost, sign in with a recovery code. Within five minutes, disable protection and re-enroll using the replacement device. Regeneration invalidates earlier recovery codes. If all factors are lost, contact the system owner for supervised identity review. No self-service MFA bypass exists. An email password reset leaves MFA enabled.

![Operations security and audit](../frontend/screenshots/security/ADMIN-1440-dark.png)

![Operations on mobile](../frontend/screenshots/security/ADMIN-390-light.png)

### Configuration and retention

- Keep PARKVOLT_MFA_KEY in the private server environment. Generate 32 random bytes encoded as 64 hexadecimal characters once. Back it up separately from database dumps before enabling MFA. Losing or changing the key makes existing encrypted secrets unreadable. Never put it in the frontend. TOTP secrets use AES-256-GCM with the account ID as associated data. Verification links, session tokens, challenge identifiers and recovery codes use random values stored as SHA-256 digests.
- VERIFY_MINUTES defaults to 30 with a maximum of 1440. Resend waits 60 seconds and allows four issuances per 15 minutes. Configure APP_ORIGIN, EMAIL_PROVIDER, SMTP_FROM, BREVO_API_KEY and PARKVOLT_EMAIL_ALLOWLIST. Only permitted real addresses can receive verification. Add the intended real customer to the allowlist before onboarding. Security alerts use a 15-minute per-message cooldown and a five-message account limit per window. Failed sends are not queued for retry.
- Customer sessions last eight hours or 336 hours with Remember me. REMEMBER_HOURS accepts up to 720 hours. Administrator sessions last two or twelve hours. New sign-in rotates the cookie. Accounts retain up to eight customer or three administrator sessions. Activity updates are coalesced for two minutes. Connected streams recheck revocation locally and on a 20-second heartbeat. The security screen displays the latest 60 events. Activity expires from view after 90 days and is purged on subsequent activity.
- Migration 009 adds verified_at, mfa_secret, last_step and deletion_requested to parking_users and sid, started, seen, device and confirmed to parking_sessions. Historical sessions receive migration-time activity defaults and require fresh confirmation for sensitive actions. New parking_challenges, parking_recovery, parking_activity and parking_audit tables refer to parking_users. Only after approval and verified backup, use PARKVOLT_APPROVE_009=backup-verified for the one remote migration process. Remove the flag afterwards. Never run a reset against live data.
- Audit rows include the actor, route action, safe resource label, HTTP outcome, timestamp and request ID. An append-only trigger prevents ordinary changes. Database owners can change this protection. The application writes after the response, so a crash or database failure can lose an entry. CSV downloads cover the filtered page of 25.
- A deletion request records a timestamp only. Proposed policy is manual identity review, settlement of open visits and bills, followed by separately approved anonymization of profile and vehicle identifiers. Retain required financial, visit, audit and journal evidence until retention obligations are reviewed. No automatic erasure, destructive journal edit or fixed legal retention period is assumed.


### Scope and findings

Portal routes select the required role on the server. Login verifies the password and rechecks role, active status and hash while locking the account before inserting a session. The same rate limit buckets apply to both portals. Mismatched accounts receive the same message as invalid credentials. Forgot-password responses do not disclose account existence. The reset query checks the account role before consuming the digest. Administrator recovery requires a permitted recipient in Brevo. Customers require email verification and enrolled administrators must pass MFA.

The review covered the Express and React code, PostgreSQL boundaries, automated integration tests and npm lockfiles. The test runs used synthetic accounts. No live payment endpoint or customer email was used.

- Authentication uses scrypt, random session cookies and server-side digests. Session lifetimes depend on role and Remember me. Production cookies use the Secure, HttpOnly and SameSite Strict attributes. Set NODE_ENV=production and the exact HTTPS APP_ORIGIN in hosted environments. Login limits apply by IP and account. Confirm the trusted proxy chain before enabling proxy-derived client addresses. Shared proxies can currently share an IP quota.
- The PostgreSQL session query still checks expiry, account status and role on every request. Only successful schema initialization is remembered per pool. Reset tokens expire after 20 minutes, are stored as digests and consumed conditionally. Password changes invalidate sessions.
- Role and ownership checks run on the server. Tests cover cross-account requests, infrastructure changes, PDF ownership, admin-only reports, customer identity and QR pass replay. Parallel check-in and check-out attempts each admit one scan. QR camera decoding runs locally.
- Mutations require the application header and reject foreign browser origins. Stripe uses its own raw-body verification before JSON parsing. Checkout accepts test credentials only and verifies signed events, account, amount and currency. Concurrent retries, invalid signatures, refunds and delayed settlement after expiration are covered by fixtures. A redirect grants no payment authority. Configure external webhooks in Milestone 17.
- Reviewed parameter binding in account, booking and billing queries. Keep dynamic SQL identifiers restricted to application constants. React escapes text by default. No raw HTML rendering sinks were found in frontend/src. The existing same-origin CSP is supplemented with frame denial and a camera policy restricted to this origin. Microphone and geolocation are disabled.
- Removed raw server exception messages from shutdown and startup error logs. Every response has a server-generated X-Request-ID. Production or REQUEST_LOG=1 emits JSON completion records with time, request ID, HTTP method, status and duration. Component events identify worker, database, payment, webhook, lifecycle or email failures. Avoid logging request URLs, bodies, cookies, tokens or exception objects. The readiness test checks log output with a canary.
- Both npm audits returned zero known advisories at review time. No dependency upgrades were required. A local file scan checked configured secrets and common credential patterns. It cannot establish that past copies of credentials are safe. Rotate any credential previously shared in chat and update private environment settings.

### Email delivery safeguards

By default only the sender address can receive Brevo mail. To onboard real customers, explicitly add approved addresses to PARKVOLT_EMAIL_ALLOWLIST as a comma-separated list. Never add demo addresses. Demo mode and reserved example/test domains are excluded. An unapproved reset request receives the usual generic answer without sending mail.

Migration 005 adds email state to in-app notifications. Existing records are never mailed retroactively. Reservation confirmations, reminders in the 15-minute window, charging completion and queue assignments are claimed after commit. Pending rows survive restarts. A sleeping service cannot guarantee timed delivery. On wake, stale reminders, cancelled bookings and inactive assignments are skipped. HTTP 429 and server failures retry up to three attempts total. Ambiguous network failures are not retried automatically to avoid duplicate mail. Accepted means the provider accepted the request. Confirm delivery in Brevo's transactional logs.

The original SMTP adapter requires SMTP_HOST, SMTP_USER, SMTP_PASSWORD and SMTP_FROM with implicit TLS on port 465 and an HTTPS APP_ORIGIN. Password resets use immediate asynchronous delivery and no persistent email queue. A mail failure logs a generic warning. Customers can request another email subject to rate limits.

### Backup and recovery

1. Use the direct Neon host with verified TLS and a trusted CA bundle. Supply credentials through protected process settings. Never put a URL containing a password in command arguments. Quiesce writes for a reproducible source comparison.
2. Outside the repository, use PostgreSQL 18 pg_dump -Fc -n public -n parkvolt --no-acl -f backup.dump. Include both schemas to capture the command journal, accounts, billing and projections. Protect the archive as production data. Record a SHA-256 checksum and retain an encrypted copy with restricted access. This logical backup excludes cluster roles and provider configuration.
3. Inspect the archive with pg_restore -l and restore only trusted archives into a fresh loopback-only SCRAM cluster. For a vanilla PostgreSQL target, render a separate SQL copy using pg_restore --no-owner --no-acl -f local.sql backup.dump. Omit the CREATE SCHEMA public statement only if already present. Neon generated ALTER TABLE ONLY statements setting pg_attver on columns including quoted names. Omit only those unsupported metadata statements in the local copy. Keep the original archive unchanged.
4. Use psql -X -v ON_ERROR_STOP=1 with an explicit local target. Keep application workers and outbound email off. Compare table counts and hashes of sorted canonical JSON rows with both connections in UTC. Verify sequences, migration versions and domain invariants before using any restore for service. Stop the temporary cluster and securely remove local restore copies.
5. The pre-008 rehearsal matched 21 application tables. Migration 008 ran transactionally after the match. Existing row values were compared excluding the new default flag and the migration ledger. A new connection verified version 8 and the partial unique index. Local PostgreSQL tested duplicate rejection and default persistence across process restarts. No customer vehicle was selected on live Neon.

Run npm test and npm run verify:local-pg in backend. The latter creates a disposable cluster, tests interrupted connections, invalid credentials, timeout handling, transaction rollback, journal replay and pool recovery. Never run fault injection on Neon.

### Pricing and lifecycle

All rates are integer INR paise per hour. The former generic cents fields retain their numeric values. Confirm facility rates in Parking management before a test. This is a denomination choice, with no exchange-rate conversion. Parking charges cover reserved time, including early departure. EV charging uses elapsed seconds until release, with explicitly simulated sessions capped at the simulated finish. No energy readings are inferred. Active charging is estimated and becomes payable on completion.

The booking or allocation transaction stores customer and vehicle snapshots, rate, tariff and policy. The calculation rounds to nearest paise, ties up, for the base, discount, tax on discounted value and refund separately. Default EV tariff is INR 60/hour. Default discount and test tax are zero. Administrators can configure future tariffs, tax, discount and cancellation settings in Revenue. The initial policy allows 100% back at least 60 minutes before arrival, otherwise 50%, including no-shows. Cancellation eligibility follows the existing reservation service. Unpaid cancelled or expired bookings are void. Payments captured after voiding qualify for full refunds. Existing unpaid bookings hold a space only under existing reservation rules. Checkout never extends, confirms, cancels or revives occupancy.

### Rules

- An active reservation has a half-open validity interval. A customer can check in to their own booking during that interval using POST /api/reservations/:id/check-in. Administrators can check in an eligible reservation on behalf of a customer. Check-in claims a physically available bay. A checked-in booking cannot be cancelled or manually marked available.
- At the end of the interval a checked-in booking completes. An unchecked booking expires without writing a physical availability change. There is no early no-show cutoff. The map and filtered lists continue to respect current reservation holds. The worker checks the entire requested charging interval.
- Requested charging duration is an estimate. Unmarked sessions remain active after that estimate, hold their space, show an overdue indicator and require manual release. Only explicitly recorded simulated requests can auto-complete. New demo seeds register active sessions and waiting requests transactionally. Queue IDs survive allocation. Browser simulation is separate from persisted automation.
- The server runs one reconciliation before listening, retries every 30 seconds and wakes after relevant changes. An idle or sleeping server runs no background work until it wakes. Missed reminder windows are skipped. Deadlines are evaluated against current time. No external scheduler is required.
- The journal advisory lock, local serialization, unique notification keys and transactional projection updates cover concurrent runs. Unsuccessful dispatch passes do not write empty journal events. The existing C++ queue scans in arrival order, leaving incompatible requests queued.
- The one-time script `node backend/scripts/reconcile-seed.js` previews the original reviewed import using the India time zone and exact fixture metadata. It deliberately rejects any mismatch, including an already reconciled dataset. Never use this one-time operation as a scheduled task.

### Live updates

GET /api/events is authenticated. EventSource receives change signals with no private record data. The browser refetches authorized records, refreshing on reconnection. The stream has 20-second heartbeats, periodic session validation and a 3-second retry hint. A single API process broadcasts changes locally. No distributed pub/sub is required. Other processes detect new journal events on a later transaction.

GET /api/notifications returns the signed-in customer's unread count and latest 50 items. Pass before with the last numeric ID for older items. POST /api/notifications/:id/read marks one owned item read. Confirmation, reminders up to 15 minutes before arrival, check-in window, expiration, completion, charging overdue and queue allocation notices are durable. Availability and session state come from the engine. The circular indicator represents elapsed scheduled time, never battery charge.


## 15. Performance and benchmarks

### Reproduction

From the repository root run `node backend/scripts/verify-local-pg.js --profile`. The launcher creates a random-password loopback PostgreSQL cluster. The workload refuses external endpoints. Use the same harness on the Milestone 15 server and the current server. Keep request logging off for this comparison.

The Node HTTP client runs in the Express process. It registers a synthetic user, adds 100 slots across five floors, restarts the worker and reads state, then measures 20 sequential reservation writes. After 20 warmup reads, eight clients each perform 50 authenticated floor-filtered availability requests per round. Each result must contain 20 slots. Three rounds run per variant. Memory includes the local client and API process, excluding PostgreSQL and the C++ process. Pool and memory samples are taken every 5 ms.

### Local results

| Metric | Milestone 15 | Milestone 16 |
| --- | ---: | ---: |
| Median latency per round, ms | 50.79 / 83.42 / 88.81 | 54.45 / 51.32 / 61.16 |
| p95 per round, ms | 84.80 / 99.72 / 105.80 | 79.72 / 63.22 / 104.14 |
| Requests per second | 154.42 / 94.25 / 88.84 | 135.09 / 154.90 / 123.35 |
| Errors | 0 of 1200 | 0 of 1200 |
| Peak Node RSS, MiB | 115.46 | 116.22 |
| Peak active connections out of five | 1 | 5 |
| Peak pool waiters | 0 | 3 |
| Restart, replay and state read, ms | 23.64 | 66.41 |
| Mean reservation write, ms | 3.24 | 11.19 |

Authenticated reads previously ran migration DDL checks and acquired a migration lock every time. The application now shares a successful migration check per PostgreSQL pool and retries failures. A separate intermediate run with only this change yielded 95.94 / 104.02 / 109.07 requests per second. A single parameterized session read now uses the pool independently of the serialized engine. Embedded access stays serialized. No authorization decisions are cached.

The median of the three round medians fell from 83.42 to 54.45 ms. Median round throughput rose from 94.25 to 135.09 requests per second. The pool reached capacity. The slower single restart sample and write timings warrant repeated profiling on an idle machine. These short runs varied substantially with machine load. They do not predict hosted capacity. No load ran against Neon.

### Indexes and recovery

Configure CMake and Ninja on PATH, then run from the root.

```sh
cmake -S dsa-engine -B dsa-engine/build/debug -G Ninja -DCMAKE_BUILD_TYPE=Debug -DCMAKE_CXX_COMPILER=g++
cmake --build dsa-engine/build/debug
ctest --test-dir dsa-engine/build/debug --output-on-failure
```

The model test rejects disabled assertions. It uses seed 16015 and 36,000 randomized steps over three configurations, comparing the custom B-Tree traversal and B+ Tree inclusive leaf scans with an ordered set. Complete drains exercise merges. Existing service tests cover indexed updates.

The command journal remains authoritative. Replay reads ordered batches of 128 and refreshes projections on cold recovery. A checkpoint built from reporting tables alone would risk losing queue order or lifecycle state. No truncation or checkpoint shortcut was introduced. A future checkpoint needs a versioned worker snapshot, committed journal position, replay parity checks and fallback to full recovery.

GET /api/health reports liveness and uptime. GET /api/ready checks a journal-backed worker read and returns 503 on failure. Requests share a probe and its result for 1.5 seconds. Probe traffic should remain sparse. The concurrency tests cover a single Node process and its worker. Cross-host saturation and external Stripe delivery remain unmeasured.

### Reproducing historical native results

Use a disposable checkout for historical commands that regenerate tracked benchmark files.


From the repository root in PowerShell, with g++ and Node on PATH, run the following commands. Keep the compiler and reporting machine the same. The report generator reads compiler and hardware metadata on the reporting machine. Stop on any nonzero exit code.

~~~powershell
Set-Location dsa-engine
New-Item -ItemType Directory -Force build | Out-Null
g++ -std=c++17 -O3 -DNDEBUG -pthread -Iinclude benchmarks/benchmark.cpp src/BTree.cpp src/BPlusTree.cpp src/ParkingService.cpp -o build/parkvolt_benchmark.exe
if ($LASTEXITCODE) { throw "Compilation failed" }
& ./build/parkvolt_benchmark.exe benchmarks/raw.csv
if ($LASTEXITCODE) { throw "Measurement failed" }
Set-Location ..
node dsa-engine/benchmarks/report.mjs
~~~

The optional CMake target is excluded from the default build and CTest. For a single-configuration GNU build, from the repository root use the following commands. Match compiler flags to the recorded configuration before publishing another report.

~~~sh
cmake -S dsa-engine -B dsa-engine/build/release -DCMAKE_BUILD_TYPE=Release
cmake --build dsa-engine/build/release --target parkvolt_benchmark
dsa-engine/build/release/parkvolt_benchmark dsa-engine/benchmarks/raw.csv
node dsa-engine/benchmarks/report.mjs
~~~

Use the [raw elapsed nanoseconds](../dsa-engine/benchmarks/raw.csv) to audit the [JSON medians](../dsa-engine/benchmarks/results.json). The original API read that fixed JSON file, checks the complete matrix and requires an administrator session. In ParkVolt open Engine performance. An absent file yields an empty state and a malformed file yields an error. Running the server or opening the page never launches the executable.


### Historical native workload

The following reference measurements come from earlier runs checked into the repository. They were not rerun for the cleanup.


The release run used Windows NT 10.0.26300 x64, Intel Core Ultra 7 155U, 14 logical processors reported by Node, and MSYS2 g++ 16.1.0. The benchmark uses the revised custom indexes. At reference f111a84 the B+ implementation recursively rebuilt all separators after each mutation. The measured version updates split nodes, affected siblings and remaining deletion ancestors. No baseline timing for the prior code was collected.

* For each n, seed mt19937 with 81073 + n. IDs use PV- and the decimal value 1000000 + 2i. The generator draws roughly 65% available and 25% EV-capable, floors 0 through 9 and hourly rates 100 through 500 cents in steps of 25. Shuffle once per fixture with the same seed sequence. Standard-library shuffle details can vary by toolchain.
* Each size gets a discarded warmup and five fresh fixtures. Trial j uses probe seed 19273 + j. All point indexes use identical shuffled IDs, including a dedicated B+ ID tree storing the same ID as its value. Production B+ keys use the service encoder, with availability, zero-padded ten-digit floor and cents, then ID separated by vertical bars. B-Tree minimum degree is 3 and B+ order is 4.
* Point batches contain 512 probes per method and workload. Misses use interleaved odd identifiers. Mixed probes alternate hits and misses. Range batches materialize 12 inclusive windows selected by rank over the full composite order. Windows cover exactly 0.1%, 1% or 10% of n. Each baseline emits the same IDs, with order normalized outside the timer.
* Build measures a fresh copy for each ID vector, with a separate sorted-vector sort. Composite construction includes ordering. Updates insert 64 unique odd IDs into each index then erase those exact IDs. Linear vector insertion appends and may reallocate. Erasing those recently appended IDs involves a long search and a short shift. Sorted insertion and removal use lower_bound. The test excludes duplicate checking for vector appends.
* An untimed friend fixture calls the real ParkingService commit method once to avoid n staged rebuilds during setup. Timed service reads use the mixed probes and one availability query on floor 3. Writes add a slot, mark it occupied, edit its rate and remove it, so later writes operate on n+1 records. The service checks consistency and stages both indexes. No HTTP, serialization, PostgreSQL transaction, snapshot refresh, journal replay or network time is included.
* steady_clock measures each batch. Raw elapsed nanoseconds divided by batch size give one estimate per trial. The reported median is the middle of five estimates. It is a median of batch averages. Output checks compare point flags, range contents, full index contents and service state. Checks and printing are outside timed regions and remain enabled under NDEBUG.
* The fixed test order, allocator reuse, other resident fixtures, hardware load and cache locality affect results. These are single-process, single-machine observations. Individual data-structure allocations, process resident memory and peak resident memory were unavailable. A process high-water mark would include multiple indexes, reference vectors, results and runtime overhead.

### Measured medians

Mixed ID search in microseconds per lookup and service edits in milliseconds.

| Slots | Linear | Binary | B-Tree | B+ ID | Service lookup | Edit (ms) |
|---:|---:|---:|---:|---:|---:|---:|
| 1,000 | 2.355 | 0.099 | 0.132 | 0.145 | 0.218 | 3.498 |
| 10,000 | 29.241 | 0.302 | 0.633 | 0.874 | 1.062 | 56.614 |
| 50,000 | 133.900 | 0.423 | 1.036 | 1.470 | 1.539 | 490.172 |
| 100,000 | 555.552 | 0.821 | 1.971 | 2.708 | 3.110 | 1872.405 |

At 100,000 slots, all columns below use microseconds per query.

| Query | Linear | Sorted | B-Tree | B+ |
|---|---:|---:|---:|---:|
| Hit | 374.925 | 0.995 | 2.040 | 2.624 |
| Miss | 738.252 | 0.966 | 2.263 | 2.726 |
| 100 matches | 3693.675 | 17.017 | — | 44.017 |
| 1,000 matches | 3700.042 | 89.475 | — | 276.217 |
| 10,000 matches | 4290.758 | 911.092 | — | 2409.742 |

| ID index at 100,000 | Build (ms) | Insert (µs) | Delete (µs) |
|---|---:|---:|---:|
| Linear | 1.463 | 38.378 | 737.930 |
| Sorted | 1.385 copy + 39.216 sort | 533.311 | 469.578 |
| B-Tree | 177.755 | 4.761 | 4.513 |
| B+ ID | 364.358 | 6.192 | 13.808 |

Composite construction took 103.849 ms for the sorted pairs and 559.960 ms for the B+ Tree. At 100,000 slots the service filter took 30.010 ms. Add, availability change, edit and remove took 1.948, 1.831, 1.872 and 1.807 seconds respectively. These include the entire service write path. This experiment does not isolate the rebuild portion.

### Interpretation

Under fixed node capacity and bounded key length, balanced B-Tree and B+ Tree point search, insertion and deletion have textbook O(log n) cost. A B+ range scan is O(log n + k) for k returned keys. This implementation descends to a first leaf when refreshing internal separators, so cascading updates can take O(log² n). Repeated insertion builds are more expensive than copying a vector. Service writes copy the record map, check consistency and rebuild both trees by repeated insertion. They exceed a single logarithmic update. Service filtering also verifies individual candidate IDs.

Linear search is O(n), append amortized O(1), and ordered vector search O(log n) after an O(n log n) sort. Contiguous storage can improve cache locality. Tree node pointers, string values and partial occupancy add memory overhead. Sorted vector inserts and erases can shift O(n) elements. Here the sorted vector led point and range reads while both trees had lower ordered update costs. The charts use log time scales, and each bar is accompanied by its numeric value.

### Reproducing the earlier optimization study


Use an isolated checkout and Node 22 with backend dependencies installed. The before checkout needs the original 1dd5a53 service and worker, the new storage profiler and the same Windows memory counters in benchmark.cpp. Retain the original fixture call to service.commit(move(rows)) for that checkout. The optimized fixture fills the same map and calls rebuild_indexes once outside the timers. Run the commands below from dsa-engine, substituting before for after on the baseline. Copy the before files to the optimized benchmarks directory before running compare.mjs. The phase label selects the projection path in the profiler. It does not switch the compiled service or replay implementation.

~~~powershell
New-Item -ItemType Directory -Force build | Out-Null
node ../backend/scripts/build-worker.js
g++ -std=c++17 -O3 -DNDEBUG -pthread -Iinclude benchmarks/benchmark.cpp src/BTree.cpp src/BPlusTree.cpp src/ParkingService.cpp -lpsapi -o build/parkvolt_benchmark.exe
& ./build/parkvolt_benchmark.exe benchmarks/after.csv
node ../backend/scripts/profile-storage.js after
node benchmarks/compare.mjs
~~~

Use the same host for reporting. The comparison generator expects Windows working-set counters. The optional CMake target links psapi on Windows. CMake and CTest were unavailable here. Direct g++ test compilation enabled assertions explicitly with -UNDEBUG, including the randomized reference model and injected failed key replacement. CMake test targets also undefine NDEBUG.

Hardware and run settings

- **cpu** Intel(R) Core(TM) Ultra 7 155U
- **os** Windows_NT 10.0.26300 x64
- **compiler** g++ (Rev5, Built by MSYS2 project) 16.1.0
- **flags** -std=c++17 -O3 -DNDEBUG -pthread -lpsapi
- **memory** Windows whole-process working set and cumulative peak. Node RSS includes PGlite. Per-index memory unavailable.

The original [benchmark workload](#15-performance-and-benchmarks) uses MT19937 seeded with 81073 + n for slots and 19273 + trial for probes. One discarded warmup precedes five measured trials. Point figures are batch averages for 512 probes, alternating hits and misses. Each availability filter returns available floor 3 records. Tree-only range batches select 12 windows per selectivity. Service writes are single timed calls on one preloaded service, using n and then n+1 records. The baseline is freshly measured and differs from the earlier published values.

Storage uses the -O2 worker and Node performance.now with a disposable in-memory PGlite instance, one warmup and three measured trials. Sync measures a transaction editing one slot with n projected slots, including JSON serialization. The previous full refresh is compared to the production incremental SQL writer supplied with the changed row in memory. This excludes worker transport, API authentication, journal insertion, disk durability and network latency. The separate replay fixture measures a cold worker read after one slot creation and n-1 empty queue dispatches. That isolates command traffic with a small final state. It does not measure reconstruction of n distinct slots. End-to-end HTTP behavior was tested functionally.

Windows working set is sampled after the service workload while reference vectors and benchmark indexes coexist. Peak is cumulative for the process, including preceding sizes. Node RSS is sampled after checking the storage fixture and includes PGlite and JavaScript allocations. Node RSS excludes the child worker. Separate worker RSS, individual allocation counts, node/string footprints, database-server memory and transient snapshot peaks were unavailable. Fewer temporary trees and copied strings are expected from the code path. No bytes are attributed to individual structures.


### Earlier optimization measurements


Values are medians with slowest trial in parentheses. Five or three observations do not support a stable p95. Reduction = 100 × (before − after) / before. Ratio = before / after. A ratio below one indicates regression. Negative results are retained. Full matrix and input files are in [benchmarks](../dsa-engine/benchmarks/).

### 1,000 slots or replay events

| Operation | Unit | Before (max) | After (max) | Reduction | Ratio |
|---|---|---:|---:|---:|---:|
| B-Tree Build | ms | 0.317 (0.351) | 1.020 (1.238) | -221.7734% | 0.31× |
| B+ Tree Build | ms | 0.467 (0.533) | 1.666 (2.005) | -256.6688% | 0.28× |
| B-Tree Mixed | µs | 0.125 (0.131) | 0.387 (0.452) | -208.7363% | 0.32× |
| B+ Tree Mixed | µs | 0.132 (0.141) | 0.417 (0.535) | -215.3619% | 0.32× |
| ParkingService Mixed | µs | 0.193 (0.287) | 0.617 (0.865) | -219.8582% | 0.31× |
| B+ Tree Medium | µs | 1.250 (1.608) | 3.642 (9.433) | -191.3333% | 0.34× |
| B-Tree Insert | µs | 0.412 (0.483) | 1.364 (2.458) | -230.6818% | 0.30× |
| B+ Tree Insert | µs | 0.564 (0.606) | 2.659 (3.186) | -371.4681% | 0.21× |
| B-Tree Delete | µs | 0.291 (0.325) | 0.748 (1.277) | -157.5269% | 0.39× |
| B+ Tree Delete | µs | 0.481 (0.541) | 1.517 (4.009) | -215.2597% | 0.32× |
| ParkingService Filter | ms | 0.052 (0.057) | 0.050 (0.054) | 3.4749% | 1.04× |
| ParkingService Add | µs | 2,710.700 (3,621.700) | 13.200 (14.200) | 99.5130% | 205.36× |
| ParkingService Availability | µs | 2,779.200 (3,628.900) | 25.800 (27.700) | 99.0717% | 107.72× |
| ParkingService Edit | µs | 2,776.900 (3,365.800) | 16.300 (23.000) | 99.4130% | 170.36× |
| ParkingService Remove | µs | 2,893.800 (4,523.100) | 8.100 (10.300) | 99.7201% | 357.26× |
| Storage sync | ms | 60.912 (63.886) | 6.004 (6.989) | 90.1435% | 10.15× |
| Storage replay | ms | 100.017 (110.333) | 82.244 (103.593) | 17.7701% | 1.22× |
| Storage rss | MiB | 329.527 (506.004) | 334.422 (506.066) | -1.4853% | 0.99× |
| Process Working set | MiB | 7.930 (7.996) | 7.633 (7.652) | 3.7438% | 1.04× |
| Process Peak working set | MiB | 7.996 (7.996) | 7.652 (7.652) | 4.2990% | 1.04× |

### 10,000 slots or replay events

| Operation | Unit | Before (max) | After (max) | Reduction | Ratio |
|---|---|---:|---:|---:|---:|
| B-Tree Build | ms | 4.329 (5.407) | 14.218 (15.637) | -228.4256% | 0.30× |
| B+ Tree Build | ms | 5.941 (9.373) | 20.263 (29.027) | -241.0810% | 0.29× |
| B-Tree Mixed | µs | 0.479 (0.530) | 1.322 (1.742) | -176.0604% | 0.36× |
| B+ Tree Mixed | µs | 0.747 (1.250) | 1.748 (2.729) | -133.9780% | 0.43× |
| ParkingService Mixed | µs | 0.925 (1.650) | 2.083 (2.840) | -125.2165% | 0.44× |
| B+ Tree Medium | µs | 15.000 (17.692) | 33.317 (47.317) | -122.1111% | 0.45× |
| B-Tree Insert | µs | 1.598 (1.786) | 3.591 (4.378) | -124.6334% | 0.45× |
| B+ Tree Insert | µs | 2.217 (9.600) | 3.952 (10.628) | -78.2241% | 0.56× |
| B-Tree Delete | µs | 0.588 (1.509) | 2.527 (3.711) | -330.0532% | 0.23× |
| B+ Tree Delete | µs | 1.809 (3.025) | 5.073 (9.064) | -180.3972% | 0.36× |
| ParkingService Filter | ms | 1.076 (1.109) | 0.561 (0.972) | 47.8911% | 1.92× |
| ParkingService Add | µs | 41,552.300 (44,594.200) | 29.500 (50.400) | 99.9290% | 1,408.55× |
| ParkingService Availability | µs | 40,448.300 (42,137.100) | 57.600 (65.900) | 99.8576% | 702.23× |
| ParkingService Edit | µs | 39,693.200 (55,971.800) | 37.500 (42.200) | 99.9055% | 1,058.49× |
| ParkingService Remove | µs | 39,689.600 (60,285.100) | 23.200 (32.400) | 99.9415% | 1,710.76× |
| Storage sync | ms | 415.751 (472.512) | 3.154 (3.793) | 99.2413% | 131.81× |
| Storage replay | ms | 549.066 (606.161) | 386.003 (411.302) | 29.6982% | 1.42× |
| Storage rss | MiB | 554.305 (684.887) | 543.316 (545.262) | 1.9824% | 1.02× |
| Process Working set | MiB | 25.535 (26.488) | 21.473 (21.574) | 15.9094% | 1.19× |
| Process Peak working set | MiB | 27.195 (27.195) | 22.664 (22.910) | 16.6619% | 1.20× |

### 50,000 slots or replay events

| Operation | Unit | Before (max) | After (max) | Reduction | Ratio |
|---|---|---:|---:|---:|---:|
| B-Tree Build | ms | 29.031 (34.318) | 64.245 (109.209) | -121.3005% | 0.45× |
| B+ Tree Build | ms | 39.946 (73.969) | 105.184 (194.685) | -163.3171% | 0.38× |
| B-Tree Mixed | µs | 1.007 (1.103) | 1.845 (2.271) | -83.1491% | 0.55× |
| B+ Tree Mixed | µs | 1.476 (1.816) | 2.391 (2.747) | -61.9905% | 0.62× |
| ParkingService Mixed | µs | 1.477 (1.624) | 2.496 (2.691) | -68.9938% | 0.59× |
| B+ Tree Medium | µs | 72.950 (80.117) | 114.517 (147.500) | -56.9797% | 0.64× |
| B-Tree Insert | µs | 2.539 (2.991) | 4.575 (6.172) | -80.1846% | 0.55× |
| B+ Tree Insert | µs | 3.464 (4.680) | 5.956 (7.480) | -71.9441% | 0.58× |
| B-Tree Delete | µs | 1.497 (2.141) | 4.206 (5.031) | -181.0021% | 0.36× |
| B+ Tree Delete | µs | 5.006 (5.548) | 10.869 (19.194) | -117.1036% | 0.46× |
| ParkingService Filter | ms | 7.305 (8.402) | 1.763 (2.798) | 75.8624% | 4.14× |
| ParkingService Add | µs | 361,085.200 (413,903.500) | 35.600 (54.300) | 99.9901% | 10,142.84× |
| ParkingService Availability | µs | 325,142.400 (389,765.300) | 59.900 (110.800) | 99.9816% | 5,428.09× |
| ParkingService Edit | µs | 315,260.800 (425,522.500) | 50.200 (61.500) | 99.9841% | 6,280.10× |
| ParkingService Remove | µs | 315,716.100 (377,231.200) | 30.600 (41.000) | 99.9903% | 10,317.52× |
| Storage sync | ms | 2,062.399 (3,257.102) | 4.292 (4.858) | 99.7919% | 480.47× |
| Storage replay | ms | 2,823.999 (2,901.431) | 1,323.802 (2,044.876) | 53.1231% | 2.13× |
| Storage rss | MiB | 530.402 (541.480) | 498.836 (499.996) | 5.9514% | 1.06× |
| Process Working set | MiB | 104.055 (104.320) | 81.859 (82.906) | 21.3304% | 1.27× |
| Process Peak working set | MiB | 107.879 (107.879) | 85.789 (87.094) | 20.4765% | 1.26× |

### 100,000 slots or replay events

| Operation | Unit | Before (max) | After (max) | Reduction | Ratio |
|---|---|---:|---:|---:|---:|
| B-Tree Build | ms | 72.453 (75.125) | 154.940 (213.737) | -113.8472% | 0.47× |
| B+ Tree Build | ms | 118.416 (131.513) | 235.926 (328.587) | -99.2338% | 0.50× |
| B-Tree Mixed | µs | 1.283 (1.336) | 2.518 (3.003) | -96.2253% | 0.51× |
| B+ Tree Mixed | µs | 1.783 (1.808) | 2.954 (3.600) | -65.7209% | 0.60× |
| ParkingService Mixed | µs | 1.796 (1.851) | 2.889 (3.563) | -60.8483% | 0.62× |
| B+ Tree Medium | µs | 152.675 (249.192) | 232.600 (388.433) | -52.3498% | 0.66× |
| B-Tree Insert | µs | 2.936 (3.595) | 5.205 (84.272) | -77.2751% | 0.56× |
| B+ Tree Insert | µs | 4.109 (6.280) | 5.025 (5.544) | -22.2814% | 0.82× |
| B-Tree Delete | µs | 2.566 (2.652) | 4.983 (12.916) | -94.2144% | 0.51× |
| B+ Tree Delete | µs | 6.670 (7.972) | 12.775 (16.819) | -91.5203% | 0.52× |
| ParkingService Filter | ms | 14.828 (18.777) | 3.865 (4.497) | 73.9332% | 3.84× |
| ParkingService Add | µs | 832,813.100 (985,205.900) | 47.100 (52.900) | 99.9943% | 17,681.81× |
| ParkingService Availability | µs | 810,152.300 (843,398.100) | 63.700 (77.600) | 99.9921% | 12,718.25× |
| ParkingService Edit | µs | 774,980.200 (822,313.500) | 54.000 (57.700) | 99.9930% | 14,351.49× |
| ParkingService Remove | µs | 762,658.100 (826,513.000) | 41.700 (50.700) | 99.9945% | 18,289.16× |
| Storage sync | ms | 4,688.514 (4,833.324) | 2.556 (3.436) | 99.9455% | 1,834.17× |
| Storage replay | ms | 4,409.216 (4,746.952) | 1,820.483 (2,668.600) | 58.7119% | 2.42× |
| Storage rss | MiB | 721.812 (726.316) | 666.113 (670.273) | 7.7166% | 1.08× |
| Process Working set | MiB | 198.883 (199.879) | 157.094 (157.289) | 21.0119% | 1.27× |
| Process Peak working set | MiB | 206.863 (207.371) | 167.641 (167.641) | 18.9607% | 1.23× |

### Interpretation and verification

All four service writes exceeded the 90% reduction target at 100,000 slots. The gain measures avoiding a whole staged rebuild in this synthetic workload. It cannot be applied directly to request throughput. Filtering improved after removing redundant per-candidate tree searches. Mixed ID lookup and several tree-only operations were slower in the second run. Unchanged binary and linear controls also slowed. The two runs were sequential, without CPU affinity, frequency or background-load control. Small read differences cannot be confidently attributed to the code changes.

All six native executables, nine backend tests, standalone local PostgreSQL creation/recovery/failure checks, the frontend build and the Edge workflow passed. The workflow exercised the selector and two screen widths. The authenticated read-only API validates comparison.json. The browser performs no benchmark execution.

[Desktop](../frontend/screenshots/optimization-1440.png) · [Mobile](../frontend/screenshots/optimization-360.png)

## 16. Responsive design

The authentication suite also checks seven sign-in, registration, recovery and reset screens in two themes at all 14 widths (196 combinations).

![Mobile sign-in](../frontend/screenshots/portals/login-light-390.png)

The Edge matrix exercised ten customer pages and eleven admin pages at 320, 360, 375, 390, 414, 430, 768, 820, 1024, 1280, 1366, 1440, 1920 and 2560 CSS pixels. It checks document width across 294 page and viewport combinations. The 820 by 390 case covers mobile landscape. Smaller widths use portrait. Tablet testing includes 768 by 1024. The test toggles themes and exercises touch navigation and keyboard input.

The sidebar collapses for narrow screens. The map remains pannable in its own region. Tables can scroll locally and receive keyboard focus. Touch layouts suppress redundant tracks, while thin scrollbars remain as a cue for fine pointers. Forced-colour preferences retain native controls. Automated checks cannot guarantee visual quality in every dialog. Confirm real-device gestures, Safari and Firefox manually.

![Mobile home at 375 pixels](../frontend/screenshots/responsive/Home-375.png)
![Tablet overview at 768 pixels](../frontend/screenshots/responsive/Overview-768.png)
![Laptop home at 1366 pixels](../frontend/screenshots/responsive/Home-1366.png)
![Desktop overview at 1920 pixels](../frontend/screenshots/responsive/Overview-1920.png)

## 17. Testing and manual checklist

### Automated verification

Run from the repository root after building the worker and site. Keep external service secrets out of the test shell. Tests use isolated fixtures. Browser tests regenerate example images.

```powershell
ctest --test-dir dsa-engine/build/debug --output-on-failure
npm.cmd --prefix backend test
npm.cmd --prefix backend run verify:local-pg
npm.cmd --prefix backend run seed:demo:dry-run
npm.cmd --prefix frontend run build
foreach ($suite in 'browser','members','visits','billing','experience','lifecycle','demo','responsive','portals') {
  node "backend/scripts/$suite-smoke.js"
  if ($LASTEXITCODE) { throw "Failed $suite" }
}
npm.cmd --prefix backend audit
npm.cmd --prefix frontend audit
git diff --check
```

| Check | Observed result |
|---|---|
| Native assertions | 7 passed including randomized tree comparisons |
| Backend | 25 passed including cross-portal isolation, ownership, concurrent allocation, retry, email fixtures, readiness and duplicate-safe garages |
| PostgreSQL | Creation, migration rerun, recovery, connection faults and rollback passed |
| Browser | Seven original suites, the dashboard matrix and the portal suite passed |
| Accessibility | Keyboard, reduced motion, heading and label checks. Full assistive-technology review remains manual. |
| Production build and npm audits | Built successfully. Both audits reported zero advisories at the time of review |
| External Stripe test | Test connectivity succeeded. An unpaid test session opened and was immediately expired. No real charge. |
| Notifications | Local delivery fixtures and reconnect tested. No email sent to synthetic customers. |

### Manual run sheet

Run in order. Record device, date and browser with each run. Use a separate customer and administrator session. Reserve disposable data for changes. Mark provider-dependent steps blocked when unavailable. Never include secrets or a usable QR code in remarks. Copy the table for a second device.

**PV-01 · Startup**

| Seed and preconditions | Steps | Expected result |
|---|---|---|
| Built worker and site | Start API. Open localhost:3000 | Landing page loads |
| Actual __________ | Pass / fail ______ | Remarks __________ |

**PV-02 · Database**

| Seed and preconditions | Steps | Expected result |
|---|---|---|
| Migrated database | Open health and ready | Both respond successfully |
| Actual __________ | Pass / fail ______ | Remarks __________ |

**PV-03 · Seed**

| Seed and preconditions | Steps | Expected result |
|---|---|---|
| Fixture users | Run garage dry run twice | No writes or duplicate proposals |
| Actual __________ | Pass / fail ______ | Remarks __________ |

**PV-04 · Register**

| Seed and preconditions | Steps | Expected result |
|---|---|---|
| Unused test address | Create customer. Repeat same email | First succeeds, second rejected |
| Actual __________ | Pass / fail ______ | Remarks __________ |

**PV-05 · Authentication**

| Seed and preconditions | Steps | Expected result |
|---|---|---|
| Test customer | Try wrong password, then correct. Sign out and revisit | Only correct password grants access. Logout ends access |
| Actual __________ | Pass / fail ______ | Remarks __________ |

**PV-06 · Recovery**

| Seed and preconditions | Steps | Expected result |
|---|---|---|
| Own allowlisted inbox | Request reset, use once, try link again | Old token and password fail |
| Actual __________ | Pass / fail ______ | Remarks __________ |

**PV-07 · Profile**

| Seed and preconditions | Steps | Expected result |
|---|---|---|
| Customer session | Edit phone and floor. Reload | Saved values remain |
| Actual __________ | Pass / fail ______ | Remarks __________ |

**PV-08 · Password**

| Seed and preconditions | Steps | Expected result |
|---|---|---|
| Disposable account | Enter wrong current password then correct one | Wrong attempt rejected. New password works |
| Actual __________ | Pass / fail ______ | Remarks __________ |

**PV-09 · Garage**

| Seed and preconditions | Steps | Expected result |
|---|---|---|
| Customer session | Add electric and petrol cars. Edit colour. Change default | One default remains on reload |
| Actual __________ | Pass / fail ______ | Remarks __________ |

**PV-10 · Remove car**

| Seed and preconditions | Steps | Expected result |
|---|---|---|
| Spare test vehicle | Remove it with confirmation | Other cars and historical visits remain |
| Actual __________ | Pass / fail ______ | Remarks __________ |

**PV-11 · Parking search**

| Seed and preconditions | Steps | Expected result |
|---|---|---|
| Priced slots | Combine ID, floor and price. Try unmatched range | Only eligible results or empty state |
| Actual __________ | Pass / fail ______ | Remarks __________ |

**PV-12 · Layout**

| Seed and preconditions | Steps | Expected result |
|---|---|---|
| Multiple floors | Switch floor. Zoom, pan and select a bay | Details follow the chosen bay |
| Actual __________ | Pass / fail ______ | Remarks __________ |

**PV-13 · Calendar**

| Seed and preconditions | Steps | Expected result |
|---|---|---|
| Customer session | Change month, week, day and floor | Only matching visits appear |
| Actual __________ | Pass / fail ______ | Remarks __________ |

**PV-14 · Customer privacy**

| Seed and preconditions | Steps | Expected result |
|---|---|---|
| Two test accounts | Compare private lists and try another test bill | No other customer's records or invoice |
| Actual __________ | Pass / fail ______ | Remarks __________ |

**PV-15 · Dashboard**

| Seed and preconditions | Steps | Expected result |
|---|---|---|
| Administrator | Compare Overview and Analytics with floor states | Counts match the selected scope |
| Actual __________ | Pass / fail ______ | Remarks __________ |

**PV-16 · Slot controls**

| Seed and preconditions | Steps | Expected result |
|---|---|---|
| Unused test bay | Add, change price, close for maintenance and reopen | Map follows server state |
| Actual __________ | Pass / fail ______ | Remarks __________ |

**PV-17 · Station controls**

| Seed and preconditions | Steps | Expected result |
|---|---|---|
| EV test bay | Add a station. Edit power, disable and enable | Unavailable station cannot allocate |
| Actual __________ | Pass / fail ______ | Remarks __________ |

**PV-18 · Access controls**

| Seed and preconditions | Steps | Expected result |
|---|---|---|
| Disposable customer | Filter users, disable then reactivate test account | Access follows account status |
| Actual __________ | Pass / fail ______ | Remarks __________ |

**PV-19 · Booking**

| Seed and preconditions | Steps | Expected result |
|---|---|---|
| Open interval | Select vehicle, floor and space. Review and confirm | One reservation and correct estimate |
| Actual __________ | Pass / fail ______ | Remarks __________ |

**PV-20 · Overlap**

| Seed and preconditions | Steps | Expected result |
|---|---|---|
| Two drivers | Submit overlapping intervals on one bay | At most one accepted |
| Actual __________ | Pass / fail ______ | Remarks __________ |

**PV-21 · Cancellation**

| Seed and preconditions | Steps | Expected result |
|---|---|---|
| Future unchecked booking | Cancel and reopen the interval | Hold released and policy reflected |
| Actual __________ | Pass / fail ______ | Remarks __________ |

**PV-22 · Lifecycle**

| Seed and preconditions | Steps | Expected result |
|---|---|---|
| Short unchecked visit | Wait until after end and reconciliation | Visit expires and no stale hold remains |
| Actual __________ | Pass / fail ______ | Remarks __________ |

**PV-23 · Charging**

| Seed and preconditions | Steps | Expected result |
|---|---|---|
| Compatible EV | Start session. Inspect cable, power rating and timer | One active session without invented telemetry |
| Actual __________ | Pass / fail ______ | Remarks __________ |

**PV-24 · Locate**

| Seed and preconditions | Steps | Expected result |
|---|---|---|
| Active charging or checked-in visit | Choose Locate My Car | Correct floor and section highlighted |
| Actual __________ | Pass / fail ______ | Remarks __________ |

**PV-25 · Queue**

| Seed and preconditions | Steps | Expected result |
|---|---|---|
| Busy compatible station | Join from second account. End first charge | First eligible request allocated once |
| Actual __________ | Pass / fail ______ | Remarks __________ |

**PV-26 · Incompatible**

| Seed and preconditions | Steps | Expected result |
|---|---|---|
| Unmatched connector | Request station then cancel wait | No incompatible allocation |
| Actual __________ | Pass / fail ______ | Remarks __________ |

**PV-27 · Entry QR**

| Seed and preconditions | Steps | Expected result |
|---|---|---|
| Current active visit | Issue pass. Scan with admin camera. Rescan | First succeeds, duplicate fails |
| Actual __________ | Pass / fail ______ | Remarks __________ |

**PV-28 · Fallback**

| Seed and preconditions | Steps | Expected result |
|---|---|---|
| Unused valid pass | Deny camera. Use upload or manual code | Fallback verifies without camera |
| Actual __________ | Pass / fail ______ | Remarks __________ |

**PV-29 · Exit QR**

| Seed and preconditions | Steps | Expected result |
|---|---|---|
| Checked-in visit | Generate exit pass and verify twice | One completion only |
| Actual __________ | Pass / fail ______ | Remarks __________ |

**PV-30 · Invalid QR**

| Seed and preconditions | Steps | Expected result |
|---|---|---|
| Expired or cancelled visit | Try verification | No change to occupancy |
| Actual __________ | Pass / fail ______ | Remarks __________ |

**PV-31 · Checkout**

| Seed and preconditions | Steps | Expected result |
|---|---|---|
| Eligible test bill | Open test review. Cancel and return | Return alone never marks paid |
| Actual __________ | Pass / fail ______ | Remarks __________ |

**PV-32 · Payment failure**

| Seed and preconditions | Steps | Expected result |
|---|---|---|
| Isolated billing fixture | Run billing tests for failure, duplicate callback and retry | No duplicate credit |
| Actual __________ | Pass / fail ______ | Remarks __________ |

**PV-33 · Invoice**

| Seed and preconditions | Steps | Expected result |
|---|---|---|
| Issued test bill | Download PDF. Inspect amounts and status | Correct INR itemization and test label |
| Actual __________ | Pass / fail ______ | Remarks __________ |

**PV-34 · Refund**

| Seed and preconditions | Steps | Expected result |
|---|---|---|
| Isolated billing fixture | Reconcile eligible refund in fixture | Shows only confirmed fixture state |
| Actual __________ | Pass / fail ______ | Remarks __________ |

**PV-35 · Reports**

| Seed and preconditions | Steps | Expected result |
|---|---|---|
| Operator with fixture history | Filter period and kind. Export CSV | Matching rows and safe cells |
| Actual __________ | Pass / fail ______ | Remarks __________ |

**PV-36 · Technical**

| Seed and preconditions | Steps | Expected result |
|---|---|---|
| Benchmark results | Open Engine performance. Change dataset size | Chart matches recorded run |
| Actual __________ | Pass / fail ______ | Remarks __________ |

**PV-37 · Notifications**

| Seed and preconditions | Steps | Expected result |
|---|---|---|
| Two sessions | Book and watch bell. Read one notice | Unread count changes and persists |
| Actual __________ | Pass / fail ______ | Remarks __________ |

**PV-38 · Email**

| Seed and preconditions | Steps | Expected result |
|---|---|---|
| Verified address only | Request recovery for own address. Check provider status | Only authorized address eligible |
| Actual __________ | Pass / fail ______ | Remarks __________ |

**PV-39 · Live updates**

| Seed and preconditions | Steps | Expected result |
|---|---|---|
| Two tabs | Change a bay in one. Reconnect second tab | Latest committed state appears |
| Actual __________ | Pass / fail ______ | Remarks __________ |

**PV-40 · Phone**

| Seed and preconditions | Steps | Expected result |
|---|---|---|
| Trusted device | Open forwarded site. Rotate and use menu | Navigation, forms and dialogs usable |
| Actual __________ | Pass / fail ______ | Remarks __________ |

**PV-41 · Laptop**

| Seed and preconditions | Steps | Expected result |
|---|---|---|
| Keyboard only | Use Tab, Enter and Escape across controls | Visible focus and operable controls |
| Actual __________ | Pass / fail ______ | Remarks __________ |

**PV-42 · Theme**

| Seed and preconditions | Steps | Expected result |
|---|---|---|
| Any user | Change theme, refresh and inspect map | Choice persists and states remain readable |
| Actual __________ | Pass / fail ______ | Remarks __________ |

**PV-43 · Scrolling**

| Seed and preconditions | Steps | Expected result |
|---|---|---|
| Long table and panel | Use wheel, touch, arrows and trackpad | All rows reachable without page clipping |
| Actual __________ | Pass / fail ______ | Remarks __________ |

**PV-44 · Validation**

| Seed and preconditions | Steps | Expected result |
|---|---|---|
| Test account | Try invalid rates, dates, plate and missing fields | Helpful errors without partial save |
| Actual __________ | Pass / fail ______ | Remarks __________ |

**PV-45 · Recovery drill**

| Seed and preconditions | Steps | Expected result |
|---|---|---|
| Isolated PostgreSQL only | Run local recovery script | Rollback and restart checks pass |
| Actual __________ | Pass / fail ______ | Remarks __________ |

**PV-46 · Cleanup**

| Seed and preconditions | Steps | Expected result |
|---|---|---|
| Disposable infrastructure | Release sessions and remove eligible test charger then bay | Dependencies respected and unrelated rows preserved |
| Actual __________ | Pass / fail ______ | Remarks __________ |


### Additional portal checks

| ID | Seed and preconditions | Steps | Expected | Actual | Pass / fail | Remarks |
|---|---|---|---|---|---|---|
| PV-47 | Both roles, signed out | Use each account on the other portal | Generic rejection and no new session | ___ | ___ | ___ |
| PV-48 | Authorized staff mailbox | Request admin reset, complete it and retry the same link | Admin login after reset, reused token rejected | ___ | ___ | ___ |
| PV-49 | Signed-in test customer | Reload, open #/admin, then sign out | Session persists, forbidden screen, then customer login | ___ | ___ | ___ |
| PV-50 | Phone and laptop | Toggle password visibility and theme on both screens | Operable controls and visible focus | ___ | ___ | ___ |

### Security walkthrough

Run node backend/scripts/security-smoke.js from the root after building React. Use isolated accounts for manual tests.

| Case | Steps and expected outcome |
| --- | --- |
| PV-51 | Register, verify restricted access, resend after one minute and confirm only the latest link works. |
| PV-52 | Enroll an administrator. Save codes offline. Reusing the last accepted authenticator step must fail. |
| PV-53 | Sign in with a recovery code once. Replace codes and verify the old set fails. |
| PV-54 | Sign in twice. Revoke the other session. Its next private request fails and its event stream closes. |
| PV-55 | Confirm identity after five minutes, export personal JSON and submit a deletion request. History remains intact. |
| PV-56 | Filter audit rows by administrator, date and action. Download one CSV page. A customer must receive 403. |

## 18. Troubleshooting

| Symptom | Check and remedy |
|---|---|
| Compiler or Ninja missing | Check g++ --version and Get-Command cmake,ninja. Add the scripts directory to this terminal and use a fresh build directory after switching compilers. |
| Worker unavailable | Rebuild with build:engine. A CTest build in a nested directory alone does not install the worker at the expected path. |
| API fails to start | Check the port, environment and migration output. Stop the duplicate process before retrying. |
| Blank site or build failure | Run npm ci inside the correct package, rebuild frontend/dist and reload the Express origin. |
| Neon connection fails | Confirm the current private URL, host and certificate trust. Never disable certificate checks. |
| Restore fails on pg_attver | Use the local compatibility procedure in chapter 14. Keep the original archive unchanged. |
| Migration fails | Stop writers, inspect the version ledger and restore rehearsal. Resolve the cause before retrying. Never drop history to force a match. |
| Login or origin error | Match the hostname and APP_ORIGIN exactly. Check account status, cookie settings and recent rate limits. |
| Missing configuration | Verify backend/.env and the npm script being used. Restart after changes. Keep secrets off the client. |
| Camera denied | Use localhost or trusted HTTPS. Allow camera access and close competing apps. Try image upload or manual verification. |
| Test Checkout disabled | Check test credentials and the configured origin. Never substitute a live key or skip verification. |
| Email absent | Check sender verification, allowlist and provider status. Synthetic recipients are excluded. |
| View no longer updates | Check the events stream, connectivity and session expiry. Sign in again and compare with a fresh view. |
| Seed refused | Check the target, identity markers and existing data. A zero-row rerun may be correct. Never clear records as a shortcut. |

## 19. Limitations and future scope

External Stripe webhook delivery and provider-confirmed refund verification are pending. Browser tests use controlled provider fixtures for those states. Hosted multi-server concurrency is unverified. Repeat write and replay measurements under stable conditions before scaling. Docker, deployment and continuous delivery are deferred.

No physical charging station is connected. OCPP, the protocol used to communicate with charging equipment, is outside this implementation. Rated station power and estimated duration are not measured battery state or delivered energy. Physical QR decoding was checked separately from the automated synthetic pass flow. A full phone-to-operator visit remains a manual task.

### Maintenance record

The cleanup removed 15 empty source placeholders, retired landing rules, unused icon and hook imports, unused browser fixture bindings and diagnostic camera text dumps. The responsive test and accessibility fixes cover the replacement interface. Older topic guides were consolidated here. Benchmark source data, migrations, test fixtures, both custom trees and compatibility routes remain available. Existing dependency audits found no reason to upgrade. No application dependency was removed.

### Milestone 18 verification record

On 22 December 2026, a PostgreSQL 18 archive of public and parkvolt was restored on loopback. All 21 original tables matched by row count and content digest. Migration 009 was rehearsed locally and applied in a transaction on Neon. All original account and application fields were preserved. The ledger advanced to 009 and reconnection found 25 tables. None of the 53 accounts were marked verified or enrolled by this change.

Seven native tests, 26 backend tests and ten browser suites passed. Browser testing included 294 dashboard widths, 196 portal combinations and 56 security settings combinations. Browser tests used generated accounts and a simulated mailbox. Brevo separately reported six delivered test previews to the authorized sender. The previews contained no working links. Actual authenticator enrollment on a physical phone remains a manual check.

## 20. Conclusion

ParkVolt connects a driver's visit to an operator's view of the same facility. The B-Tree checks individual IDs and the B+ Tree groups candidate spaces. Transactional journal replay keeps those in-memory decisions recoverable. The project demonstrates why index correctness, time conflicts, ownership and verified payment state all matter in a single booking.
