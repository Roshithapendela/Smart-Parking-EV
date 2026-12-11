-- Enable foreign-key enforcement for each connection before starting transactions.
PRAGMA foreign_keys = ON;

CREATE TABLE IF NOT EXISTS parking_slots (
    id TEXT PRIMARY KEY NOT NULL CHECK (length(id) > 0),
    floor INTEGER NOT NULL CHECK (floor >= 0),
    hourly_rate_cents INTEGER NOT NULL CHECK (hourly_rate_cents >= 0),
    is_available INTEGER NOT NULL CHECK (is_available IN (0, 1)),
    supports_ev_charging INTEGER NOT NULL CHECK (supports_ev_charging IN (0, 1))
);

CREATE TABLE IF NOT EXISTS chargers (
    id TEXT PRIMARY KEY NOT NULL CHECK (length(id) > 0),
    parking_slot_id TEXT NOT NULL REFERENCES parking_slots(id) ON DELETE RESTRICT,
    connector_type TEXT NOT NULL CHECK (length(connector_type) > 0),
    power_kw REAL NOT NULL CHECK (power_kw > 0),
    is_available INTEGER NOT NULL CHECK (is_available IN (0, 1))
);

CREATE TABLE IF NOT EXISTS bookings (
    id TEXT PRIMARY KEY NOT NULL CHECK (length(id) > 0),
    parking_slot_id TEXT NOT NULL REFERENCES parking_slots(id) ON DELETE RESTRICT,
    customer_id TEXT NOT NULL CHECK (length(customer_id) > 0),
    vehicle_id TEXT NOT NULL,
    start_time INTEGER NOT NULL,
    end_time INTEGER NOT NULL CHECK (end_time > start_time),
    status TEXT NOT NULL CHECK (status IN ('active', 'cancelled', 'completed')),
    requires_charging INTEGER NOT NULL CHECK (requires_charging IN (0, 1))
);

CREATE INDEX IF NOT EXISTS idx_bookings_slot_interval ON bookings(parking_slot_id, status, start_time, end_time);
CREATE INDEX IF NOT EXISTS idx_bookings_customer ON bookings(customer_id);
CREATE INDEX IF NOT EXISTS idx_chargers_slot ON chargers(parking_slot_id);
