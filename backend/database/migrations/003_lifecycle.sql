ALTER TABLE parkvolt.reservations DROP CONSTRAINT reservations_status_check;
ALTER TABLE parkvolt.reservations ADD CONSTRAINT reservations_status_check
  CHECK (status IN ('active','completed','cancelled','expired'));
ALTER TABLE parkvolt.reservations ADD COLUMN checked_in boolean NOT NULL DEFAULT false;
CREATE INDEX reservation_due ON parkvolt.reservations ("end") WHERE status='active';
CREATE INDEX charge_due ON parkvolt.charging_sessions ("end") WHERE status='active';

-- These tables survive reporting projection rebuilds. A request keeps its ID on dispatch.
CREATE TABLE parkvolt.simulated_requests (
  id text PRIMARY KEY, customer text NOT NULL
);
CREATE TABLE parkvolt.notifications (
  id bigserial PRIMARY KEY,
  customer text NOT NULL, kind text NOT NULL, record_id text NOT NULL,
  message text NOT NULL, created_at timestamptz NOT NULL DEFAULT now(),
  read_at timestamptz,
  UNIQUE (customer,kind,record_id)
);
CREATE INDEX customer_inbox ON parkvolt.notifications (customer,id DESC);
CREATE INDEX unread_inbox ON parkvolt.notifications (customer) WHERE read_at IS NULL;
