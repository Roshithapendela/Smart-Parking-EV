ALTER TABLE parking_users
 ADD COLUMN verified_at timestamptz,
 ADD COLUMN mfa_secret text,
 ADD COLUMN last_step bigint NOT NULL DEFAULT -1,
 ADD COLUMN deletion_requested timestamptz;
ALTER TABLE parking_sessions
 ADD COLUMN sid uuid NOT NULL DEFAULT gen_random_uuid() UNIQUE,
 ADD COLUMN started timestamptz DEFAULT now(),
 ADD COLUMN seen timestamptz DEFAULT now(),
 ADD COLUMN device text NOT NULL DEFAULT 'Unknown',
 ADD COLUMN confirmed timestamptz;
CREATE TABLE parking_challenges (
 user_id uuid REFERENCES parking_users NOT NULL,
 kind text CHECK(kind IN ('verify','login','setup')),
 digest text NOT NULL UNIQUE, secret text,
 remember boolean NOT NULL DEFAULT false,
 created timestamptz NOT NULL DEFAULT now(), expires timestamptz NOT NULL,
 PRIMARY KEY(user_id,kind)
);
CREATE TABLE parking_recovery (
 user_id uuid REFERENCES parking_users NOT NULL, digest text PRIMARY KEY
);
CREATE TABLE parking_activity (
 user_id uuid REFERENCES parking_users NOT NULL, event text NOT NULL,
 device text NOT NULL, at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX activity_owner ON parking_activity(user_id,at DESC);
CREATE INDEX activity_age ON parking_activity(at);
CREATE TABLE parking_audit (
 id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
 actor uuid REFERENCES parking_users NOT NULL, at timestamptz NOT NULL DEFAULT now(),
 action text NOT NULL, resource text NOT NULL, result integer NOT NULL, request uuid NOT NULL
);
CREATE INDEX audit_time ON parking_audit(at DESC,id DESC);
CREATE FUNCTION reject_audit_edit() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN RAISE EXCEPTION 'Audit history is append only'; END $$;
CREATE TRIGGER immutable_history BEFORE DELETE OR UPDATE OR TRUNCATE ON parking_audit
 FOR EACH STATEMENT EXECUTE FUNCTION reject_audit_edit();
