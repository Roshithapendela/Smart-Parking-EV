CREATE TABLE parking_users (
  id uuid PRIMARY KEY,
  name text NOT NULL,
  email text NOT NULL UNIQUE CHECK (email = lower(email)),
  password_hash text NOT NULL,
  role text NOT NULL CHECK (role IN ('ADMIN','CUSTOMER')),
  status text NOT NULL DEFAULT 'ACTIVE' CHECK (status IN ('ACTIVE','DISABLED')),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE FUNCTION parking_touch_user() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  NEW.updated_at := now();
  RETURN NEW;
END $$;
CREATE TRIGGER parking_user_updated BEFORE UPDATE ON parking_users
FOR EACH ROW EXECUTE FUNCTION parking_touch_user();
CREATE TABLE parking_sessions (
  digest text PRIMARY KEY,
  user_id uuid NOT NULL REFERENCES parking_users(id) ON DELETE CASCADE,
  expires_at timestamptz NOT NULL
);
CREATE INDEX parking_session_expiry ON parking_sessions(expires_at);
CREATE TABLE parking_auth_limits (
  key text PRIMARY KEY,
  attempts integer NOT NULL,
  expires_at timestamptz NOT NULL
);
