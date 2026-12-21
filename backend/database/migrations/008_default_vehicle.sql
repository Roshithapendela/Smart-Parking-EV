ALTER TABLE parking_vehicles ADD COLUMN is_default boolean NOT NULL DEFAULT false;
CREATE UNIQUE INDEX one_default_vehicle ON parking_vehicles(owner) WHERE is_default;
