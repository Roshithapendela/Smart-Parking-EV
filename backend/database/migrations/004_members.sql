ALTER TABLE parking_users ADD COLUMN phone text NOT NULL DEFAULT '',
  ADD COLUMN preferred_connector text NOT NULL DEFAULT '',
  ADD COLUMN preferred_floor integer CHECK (preferred_floor >= 0);

CREATE TABLE parking_resets (
  user_id uuid PRIMARY KEY REFERENCES parking_users ON DELETE CASCADE,
  digest text UNIQUE NOT NULL, expires_at timestamptz NOT NULL
);

CREATE TABLE parking_vehicles (
  id uuid PRIMARY KEY, owner uuid NOT NULL REFERENCES parking_users,
  registration text NOT NULL, brand text NOT NULL, model text NOT NULL, colour text NOT NULL,
  fuel text NOT NULL, connector text NOT NULL,
  UNIQUE(owner,registration)
);

-- Independent of rebuildable projections. Queue IDs carry over to charging sessions.
CREATE TABLE parking_vehicle_history (
  kind text NOT NULL, request_id text NOT NULL, owner uuid NOT NULL REFERENCES parking_users,
  vehicle jsonb NOT NULL, PRIMARY KEY(kind,request_id,owner)
);
CREATE INDEX vehicle_history_owner ON parking_vehicle_history(owner);
