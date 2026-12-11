# Backend

Node.js and Express API for parking slots, bookings, and EV charging allocation.

The server code is organised by routes, controllers, services, models, middleware,
configuration, and shared utilities. Neon (PostgreSQL) is the planned persistence
layer; its schema and setup notes are in `database/`. The database pool is created
only when requested and requires `DATABASE_URL` in the process environment.
The example `.env.example` is a reference and is not loaded automatically.

## Run locally

With Node.js installed, run from the repository root:

```powershell
cd backend
npm install
npm start
```

Open `http://localhost:3000/api/health` to check the API. Set `PORT` in the
shell before starting if you want a different port. The health endpoint does
not connect to Neon or check database availability.

Run `npm test` in `backend` to test the HTTP foundation. Invalid `PORT` values
are rejected at startup. Unknown routes, malformed JSON, and oversized bodies
return JSON errors.
