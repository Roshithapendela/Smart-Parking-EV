CREATE TABLE IF NOT EXISTS parking_engine_events (
  id bigserial PRIMARY KEY, command text NOT NULL
);

-- This schema is exclusively a read model of the command journal.
CREATE SCHEMA parkvolt;
CREATE TABLE parkvolt.parking_slots (
  id text PRIMARY KEY CHECK (id <> ''), floor integer NOT NULL CHECK (floor >= 0),
  rate integer NOT NULL CHECK (rate >= 0), available boolean NOT NULL,
  ev boolean NOT NULL, maintenance boolean NOT NULL,
  CHECK (NOT (maintenance AND available))
);
CREATE INDEX slots_availability ON parkvolt.parking_slots(available,floor,rate,id);
CREATE TABLE parkvolt.chargers (
  id text PRIMARY KEY, slot text NOT NULL REFERENCES parkvolt.parking_slots,
  connector text NOT NULL, power double precision NOT NULL CHECK (power > 0),
  enabled boolean NOT NULL, available boolean NOT NULL
);
CREATE INDEX chargers_lookup ON parkvolt.chargers(connector,available);
CREATE INDEX chargers_slot ON parkvolt.chargers(slot);
CREATE TABLE parkvolt.reservations (
  id text PRIMARY KEY, slot text NOT NULL REFERENCES parkvolt.parking_slots,
  customer text NOT NULL, start bigint NOT NULL, "end" bigint NOT NULL CHECK ("end">start),
  status text NOT NULL CHECK (status IN ('active','completed','cancelled'))
);
CREATE INDEX reservations_interval ON parkvolt.reservations(slot,status,start,"end");
CREATE INDEX reservations_owner ON parkvolt.reservations(customer);
-- Historical sessions can outlive their charger or parking slot.
CREATE TABLE parkvolt.charging_sessions (
  id text PRIMARY KEY, customer text NOT NULL, charger text NOT NULL, slot text NOT NULL,
  start bigint NOT NULL, "end" bigint NOT NULL CHECK ("end">start),
  status text NOT NULL CHECK (status IN ('active','completed','cancelled'))
);
CREATE INDEX sessions_owner ON parkvolt.charging_sessions(customer);
CREATE UNIQUE INDEX active_charger ON parkvolt.charging_sessions(charger) WHERE status='active';
CREATE UNIQUE INDEX active_slot ON parkvolt.charging_sessions(slot) WHERE status='active';
CREATE TABLE parkvolt.waiting_queue (
  id text PRIMARY KEY, customer text NOT NULL, connector text NOT NULL,
  power double precision NOT NULL CHECK (power>0), energy double precision NOT NULL CHECK (energy>0),
  position integer UNIQUE NOT NULL CHECK (position>0)
);
CREATE INDEX queue_owner ON parkvolt.waiting_queue(customer);
CREATE INDEX parking_sessions_owner ON parking_sessions(user_id);
CREATE INDEX parking_limits_expiry ON parking_auth_limits(expires_at);

CREATE FUNCTION parkvolt.refresh_facility(snapshot jsonb) RETURNS void LANGUAGE plpgsql AS $$
BEGIN
  DELETE FROM parkvolt.waiting_queue;
  DELETE FROM parkvolt.charging_sessions;
  DELETE FROM parkvolt.reservations;
  DELETE FROM parkvolt.chargers;
  DELETE FROM parkvolt.parking_slots;
  INSERT INTO parkvolt.parking_slots SELECT * FROM jsonb_populate_recordset(NULL::parkvolt.parking_slots,snapshot->'slots');
  INSERT INTO parkvolt.chargers SELECT * FROM jsonb_populate_recordset(NULL::parkvolt.chargers,snapshot->'chargers');
  INSERT INTO parkvolt.reservations SELECT * FROM jsonb_populate_recordset(NULL::parkvolt.reservations,snapshot->'bookings');
  INSERT INTO parkvolt.charging_sessions SELECT * FROM jsonb_populate_recordset(NULL::parkvolt.charging_sessions,snapshot->'sessions');
  INSERT INTO parkvolt.waiting_queue SELECT * FROM jsonb_populate_recordset(NULL::parkvolt.waiting_queue,snapshot->'waiting');
END $$;
