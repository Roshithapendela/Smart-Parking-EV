-- Independent of rebuildable C++ projections. Historical rows have no reliable rate snapshot.
CREATE TABLE parking_billing_policy (
 singleton boolean PRIMARY KEY DEFAULT true CHECK(singleton),
 discount_bps integer NOT NULL DEFAULT 0 CHECK(discount_bps BETWEEN 0 AND 10000),
 ev_hourly integer NOT NULL CHECK(ev_hourly BETWEEN 0 AND 1000000),
 tax_bps integer NOT NULL CHECK(tax_bps BETWEEN 0 AND 10000),
 cutoff_minutes integer NOT NULL CHECK(cutoff_minutes BETWEEN 0 AND 43200),
 early_bps integer NOT NULL CHECK(early_bps BETWEEN 0 AND 10000),
 late_bps integer NOT NULL CHECK(late_bps BETWEEN 0 AND 10000)
);
INSERT INTO parking_billing_policy VALUES(true,0,6000,0,60,10000,5000);

CREATE TABLE parking_bills (
 id uuid PRIMARY KEY, invoice bigint GENERATED ALWAYS AS IDENTITY UNIQUE,
 customer uuid NOT NULL REFERENCES parking_users, kind text NOT NULL CHECK(kind IN ('parking','charging')),
 reference text NOT NULL, location text NOT NULL, begins bigint NOT NULL, seconds bigint NOT NULL,
 details jsonb NOT NULL, discount bigint NOT NULL DEFAULT 0, rate integer NOT NULL, policy jsonb NOT NULL, subtotal bigint NOT NULL, tax bigint NOT NULL, total bigint NOT NULL,
 CHECK (subtotal>=0 AND tax>=0 AND total=subtotal-discount+tax AND rate>=0 AND seconds>=0),
 status text NOT NULL CHECK(status IN ('active','due','failed','paid','void','free')),
 issued timestamptz DEFAULT now(), cancelled timestamptz, paid_at timestamptz,
 payment_id text UNIQUE,
 refund_due bigint NOT NULL DEFAULT 0, refund_key uuid, refund_id text UNIQUE, refund_at timestamptz,
 refund_status text NOT NULL DEFAULT 'none' CHECK(refund_status IN ('none','eligible','pending','processed','failed')),
 CHECK (refund_due>=0 AND refund_due<=total),
 UNIQUE(kind,reference)
);
CREATE INDEX billing_owner ON parking_bills(customer,issued DESC);
CREATE INDEX billing_status ON parking_bills(status,issued DESC);
CREATE TABLE parking_attempts (
 id uuid PRIMARY KEY, bill uuid NOT NULL REFERENCES parking_bills,
 session_id text UNIQUE, state text NOT NULL CHECK(state IN ('creating','pending','failed','expired','cancelled','paid')),
 created timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX one_checkout ON parking_attempts(bill) WHERE state IN ('creating','pending','failed','paid');
CREATE TABLE parking_gateway_events (
 id text PRIMARY KEY, event_type text NOT NULL, received timestamptz NOT NULL DEFAULT now()
);
