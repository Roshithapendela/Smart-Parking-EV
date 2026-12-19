-- Existing notifications stay in-app only. Never backfill customer mail.
ALTER TABLE parkvolt.notifications
  ADD COLUMN email_status text CHECK (email_status IN ('pending','sending','accepted','failed','skipped')),
  ADD COLUMN email_due timestamptz,
  ADD COLUMN email_attempts integer NOT NULL DEFAULT 0;
CREATE INDEX notifications_email_due ON parkvolt.notifications(email_due,id)
  WHERE email_status='pending';
