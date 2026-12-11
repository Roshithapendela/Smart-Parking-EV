-- PostgreSQL / Neon schema. Run on a new database with psql and ON_ERROR_STOP.
BEGIN;

CREATE TABLE IF NOT EXISTS parking_slots (
    id TEXT PRIMARY KEY CHECK (length(id) > 0),
    floor INTEGER NOT NULL CHECK (floor >= 0),
    hourly_rate_cents INTEGER NOT NULL CHECK (hourly_rate_cents >= 0),
    is_available BOOLEAN NOT NULL,
    supports_ev_charging BOOLEAN NOT NULL
);

CREATE TABLE IF NOT EXISTS chargers (
    id TEXT PRIMARY KEY CHECK (length(id) > 0),
    parking_slot_id TEXT NOT NULL REFERENCES parking_slots(id) ON DELETE RESTRICT,
    connector_type TEXT NOT NULL CHECK (length(connector_type) > 0),
    power_kw DOUBLE PRECISION NOT NULL CHECK (power_kw > 0 AND power_kw < 'Infinity'::double precision),
    is_available BOOLEAN NOT NULL
);

CREATE TABLE IF NOT EXISTS bookings (
    id TEXT PRIMARY KEY CHECK (length(id) > 0),
    parking_slot_id TEXT NOT NULL REFERENCES parking_slots(id) ON DELETE RESTRICT,
    customer_id TEXT NOT NULL CHECK (length(customer_id) > 0),
    vehicle_id TEXT NOT NULL,
    start_time BIGINT NOT NULL,
    end_time BIGINT NOT NULL CHECK (end_time > start_time),
    status TEXT NOT NULL CHECK (status IN ('active', 'cancelled', 'completed')),
    requires_charging BOOLEAN NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_bookings_slot_interval ON bookings (parking_slot_id, status, start_time, end_time);
CREATE INDEX IF NOT EXISTS idx_bookings_customer ON bookings (customer_id);
CREATE INDEX IF NOT EXISTS idx_chargers_slot ON chargers (parking_slot_id);

COMMIT;
