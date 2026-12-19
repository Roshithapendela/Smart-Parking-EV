ALTER TABLE parking_vehicles ADD COLUMN body_style text NOT NULL DEFAULT 'Sedan'
 CHECK (body_style IN ('Sedan','SUV','Hatchback','Coupe'));
CREATE TABLE parking_passes (
 booking text PRIMARY KEY, owner uuid NOT NULL REFERENCES parking_users,
 digest text UNIQUE NOT NULL, checkout boolean NOT NULL, expires bigint NOT NULL
);
CREATE INDEX parking_pass_expiry ON parking_passes(expires);
CREATE TABLE parking_coordinates (
 floor integer NOT NULL, section integer NOT NULL, positions jsonb NOT NULL,
 reverse_lane boolean NOT NULL, PRIMARY KEY(floor,section)
);
