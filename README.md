# ParkVolt · Smart Parking and EV Charging

![C++17](https://img.shields.io/badge/C%2B%2B-17-102943) ![React](https://img.shields.io/badge/React-19-087661) ![Express](https://img.shields.io/badge/Express-5-102943) ![PostgreSQL](https://img.shields.io/badge/PostgreSQL-Neon-087661)

ParkVolt helps drivers reserve a bay, find a compatible charger and manage a visit. Operators manage the same facility through a role-protected dashboard.

[Complete guide and manual checklist](docs/PARKVOLT_DOCUMENTATION.md) · [Download the illustrated PDF](docs/ParkVolt_Complete_Documentation.pdf)

![ParkVolt dashboard](frontend/screenshots/responsive/Overview-1366.png)

## Problem and approach

An empty bay may already be reserved. A free charger may be incompatible with a car. A second driver may submit a request at the same time. ParkVolt checks each allocation against current facility state and committed booking intervals.

The goals are to prevent double bookings, dispatch compatible waiting requests in order and recover the facility after a restart.

| Customer | Administrator |
|---|---|
| Save cars and a preferred vehicle | Manage customers, bays, stations and maintenance |
| Explore the map, calendar and rates | Review occupancy, reservations and queues |
| Reserve, cancel, locate a car and present a QR pass | Scan entry and exit passes with replay protection |
| Track EV charging, queue position and notifications | Monitor lifecycle events and historical analytics |
| Review INR costs and download test receipts | Manage tariffs, test refunds, revenue and CSV reports |

## Architecture

![Architecture](docs/diagrams/architecture.svg)

React, Vite and SVG provide the interface. Express manages cookie sessions, validation, SSE updates, Stripe test Checkout and Brevo notifications. A C++17 worker checks the facility. PostgreSQL keeps an ordered event journal and reporting tables.

**Why two trees?** ParkingService uses the custom B-Tree to locate an exact bay ID. Its B+ Tree stores availability, floor, rate and ID in a sortable key. Linked leaves let the service scan a group of candidates without beginning a new search for every result. Reservation intervals still require a separate conflict check.

![Simplified data relationships](docs/diagrams/er-simple.svg)

Solid lines represent foreign keys. Dashed lines represent application links. See the [complete ER diagram](docs/diagrams/er-complete.svg) and [data dictionary](docs/PARKVOLT_DOCUMENTATION.md#5-database-design).

## Sign in

Choose **Sign in** for drivers or **Administrator Portal** in the landing-page footer for staff. Register creates a customer only. Staff accounts are initialized privately. The server checks the stored role before creating a session.

| Portal | Express build | Vite development |
|---|---|---|
| Customer | [Sign in](http://localhost:3000/#/login) | [Sign in](http://localhost:5173/#/login) |
| ParkVolt Operations | [Administrator sign in](http://localhost:3000/#/admin/login) | [Administrator sign in](http://localhost:5173/#/admin/login) |

| Driver sign-in | Restricted operations |
|---|---|
| ![Customer sign-in](frontend/screenshots/portals/login-light-1440.png) | ![Operations sign-in](frontend/screenshots/portals/admin-login-dark-1440.png) |

Use Forgot password from the portal for your account. A reset link is valid for 20 minutes and can be used once. [Portal walkthrough](docs/PARKVOLT_DOCUMENTATION.md#10-customer-guide)

## Repository map

| Directory | Contents |
|---|---|
| frontend/ | React screens, styles, fixture generator and screenshots |
| backend/ | Express routes, services, SQL migrations, scripts and integration tests |
| dsa-engine/ | Tree and allocation sources, worker, CTest suites and benchmarks |
| docs/ | Complete Markdown guide, PDF and editable Graphviz diagrams |

## Run locally

Use Node.js 22, npm, Git and a C++17 g++ compiler. Use CMake and Ninja for native tests. On Windows run PowerShell from the repository root after cloning.

```powershell
git clone https://github.com/Roshithapendela/Smart-Parking-EV.git
Set-Location Smart-Parking-EV
npm.cmd --prefix backend ci
npm.cmd --prefix frontend ci
npm.cmd --prefix backend run build:engine
npm.cmd --prefix frontend run build
if (!(Test-Path backend/.env)) { Copy-Item backend/.env.example backend/.env }
```

Set DATABASE_URL privately in backend/.env for the intended PostgreSQL database. Set APP_ORIGIN to http://localhost:3000. For initial administrator creation supply PARKING_ADMIN_NAME, PARKING_ADMIN_EMAIL and PARKING_ADMIN_PASSWORD privately. Keep provider credentials server-side. [Environment and mobile setup](docs/PARKVOLT_DOCUMENTATION.md#9-installation-and-local-setup)

Back up the target before migration. Startup reconciles overdue records. Skip admin initialization if the account already exists.

```powershell
npm.cmd --prefix backend run migrate
npm.cmd --prefix backend run admin:init
npm.cmd --prefix backend run seed:demo:dry-run
npm.cmd --prefix backend start
```

For Vite development instead, set APP_ORIGIN to http://localhost:5173 before starting the API. Run `npm.cmd --prefix frontend run dev` in a second terminal and open [the development site](http://localhost:5173). Use only one configured origin at a time.

Open [ParkVolt locally](http://localhost:3000). The dry run prints an example distribution without writing it. See [safe seed instructions](docs/PARKVOLT_DOCUMENTATION.md#12-seed-data) before importing anything.

## Account security

Drivers confirm their address with a single-use Brevo link. Add real recipients to the private allowlist before registration. Existing accounts retain their records and require verification. Staff can enroll an authenticator and save single-use recovery codes. Open **Profile → Security and sessions** or [the security page](http://localhost:3000/#/security) after sign-in.

Keep PARKVOLT_MFA_KEY private and stable. Read the [security and recovery guide](docs/PARKVOLT_DOCUMENTATION.md#14-security-and-reliability) before enabling MFA or applying migration 009. Remote migration requires approval and a verified backup.

![Customer security](frontend/screenshots/security/CUSTOMER-1440-light.png)

![Operations security](frontend/screenshots/security/ADMIN-1440-dark.png)

## Verification

```powershell
cmake -S dsa-engine -B dsa-engine/build/debug -G Ninja -DCMAKE_BUILD_TYPE=Debug -DCMAKE_CXX_COMPILER=g++
cmake --build dsa-engine/build/debug
ctest --test-dir dsa-engine/build/debug --output-on-failure
npm.cmd --prefix backend test
npm.cmd --prefix backend run verify:local-pg
node backend/scripts/security-smoke.js
npm.cmd --prefix backend run test:responsive
npm.cmd --prefix backend run test:portals
```

The [testing chapter](docs/PARKVOLT_DOCUMENTATION.md#17-testing-and-manual-checklist) includes all browser commands and 56 manual checks. Latest local results include 7 native suites, 26 backend tests and 10 browser suites. Local PostgreSQL verification needs PostgreSQL binaries. Browser tests use Edge by default.

## Measured performance

Eight concurrent clients made 1,200 local requests per variant. The figures below summarize three rounds on the development laptop.

| Measure | Before | After |
|---|---:|---:|
| Median round latency | 83.42 ms | 54.45 ms |
| Median round p95 | 99.72 ms | 79.72 ms |
| Median throughput | 94.25 req/s | 135.09 req/s |
| Mean reservation write | 3.24 ms | 11.19 ms |
| Cold replay and read | 23.64 ms | 66.41 ms |

The historical native benchmark at 100,000 slots measured 1.971 microseconds per mixed B-Tree ID lookup. The local API run had zero request errors. Writes and cold recovery were slower, and all five pool connections were used. See [measurements and methodology](docs/PARKVOLT_DOCUMENTATION.md#15-performance-and-benchmarks).

## Responsive gallery

The Edge matrix checks 21 role-specific views at 320, 360, 375, 390, 414, 430, 768, 820, 1024, 1280, 1366, 1440, 1920 and 2560 pixels.

| Phone · 375 | Tablet · 768 |
|---|---|
| ![Mobile](frontend/screenshots/responsive/Home-375.png) | ![Tablet](frontend/screenshots/responsive/Overview-768.png) |
| Laptop · 1366 | Desktop · 1920 |
| ![Laptop](frontend/screenshots/responsive/Home-1366.png) | ![Desktop](frontend/screenshots/responsive/Overview-1920.png) |

## Boundaries and next steps

Stripe is test-only. External webhook delivery and provider-confirmed refunds remain pending. Charging costs use time, with no hardware or live battery telemetry. Real-device checks, multi-server concurrency, repeated write and replay profiling and deployment remain future work.
