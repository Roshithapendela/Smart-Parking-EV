# Database placeholder

The planned database is Neon (PostgreSQL). `neon-schema.sql` is a starter
schema for a new database; booking times are Unix seconds and prices are cents.
It has not been applied to a database. Once a Neon database and `psql` are
available, set `DATABASE_URL` in your shell and run:

```powershell
psql "$env:DATABASE_URL" -v ON_ERROR_STOP=1 -f backend/database/neon-schema.sql
```

Treat the connection string as a secret and do not commit it. This schema is
not connected to the backend or C++ services yet. Overlapping bookings still
require transactional conflict prevention when database integration is added.
The existing SQLite prototype is separate and is not the chosen placeholder.
