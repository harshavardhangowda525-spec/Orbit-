-- 020: Phone alerts, staff "My day", counter QR kit, referrals, Google Maps setup, welcome guides.

-- ---------------------------------------------------------------- phone alerts (Web Push)
-- One row per phone/browser that said yes to alerts.
CREATE TABLE push_subscriptions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id uuid NOT NULL DEFAULT app_current_business() REFERENCES businesses(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  endpoint text NOT NULL,
  p256dh text NOT NULL,
  auth text NOT NULL,
  user_agent text,
  failures int NOT NULL DEFAULT 0,
  last_ok_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (business_id, endpoint),
  UNIQUE (business_id, id)
);

-- What each person wants on their phone (quiet hours already live in notification_preferences).
ALTER TABLE notification_preferences
  ADD COLUMN push jsonb NOT NULL DEFAULT '{"bookings":true,"payments":true,"needsYou":true,"morning":false}';

-- Alerts waiting to go out. Filled by triggers so no code path can forget to alert.
CREATE TABLE push_outbox (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id uuid NOT NULL DEFAULT app_current_business() REFERENCES businesses(id) ON DELETE CASCADE,
  kind text NOT NULL CHECK (kind IN ('bookings', 'payments', 'needsYou', 'morning', 'staff')),
  title jsonb NOT NULL,
  body jsonb,
  link text NOT NULL DEFAULT '/bridge',
  agent text,                           -- whose words these are (its name is filled in when sent)
  user_id uuid,                         -- one person (e.g. a staff member), or NULL = owners/managers
  sent_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (business_id, id)
);
CREATE INDEX ON push_outbox (created_at) WHERE sent_at IS NULL;

CREATE OR REPLACE FUNCTION push_from_feed() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.event_type = 'booking_created' THEN
    INSERT INTO push_outbox (business_id, kind, title, body, link, agent) VALUES (NEW.business_id, 'bookings', '{"key":"push.booking.title"}', NEW.sentence, '/bridge', NEW.agent_key);
  ELSIF NEW.event_type IN ('payment_received', 'counter_payment') THEN
    INSERT INTO push_outbox (business_id, kind, title, body, link, agent) VALUES (NEW.business_id, 'payments', '{"key":"push.payment.title"}', NEW.sentence, '/bridge?view=money', NEW.agent_key);
  ELSIF NEW.event_type = 'briefing_ready' THEN
    INSERT INTO push_outbox (business_id, kind, title, body, link, agent) VALUES (NEW.business_id, 'morning', '{"key":"push.morning.title"}', NEW.sentence, '/bridge', NEW.agent_key);
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER feed_events_push AFTER INSERT ON feed_events FOR EACH ROW EXECUTE FUNCTION push_from_feed();

CREATE OR REPLACE FUNCTION push_from_card() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  -- Quiet money check-ins are not worth waking anyone for.
  IF NEW.type NOT IN ('cash_checkin') THEN
    INSERT INTO push_outbox (business_id, kind, title, body, link, agent) VALUES (NEW.business_id, 'needsYou', '{"key":"push.needs_you.title"}', NEW.title, '/bridge', NEW.agent_key);
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER approval_cards_push AFTER INSERT ON approval_cards FOR EACH ROW EXECUTE FUNCTION push_from_card();

-- ---------------------------------------------------------------- staff "My day"
-- An invite link the owner sends on WhatsApp; whoever opens it and signs in joins the team.
CREATE TABLE team_invites (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id uuid NOT NULL DEFAULT app_current_business() REFERENCES businesses(id) ON DELETE CASCADE,
  token_hash text NOT NULL UNIQUE,
  role text NOT NULL DEFAULT 'staff' CHECK (role IN ('manager', 'staff')),
  staff_id uuid,
  name text,
  created_by uuid,
  created_at timestamptz NOT NULL DEFAULT now(),
  expires_at timestamptz NOT NULL DEFAULT now() + interval '7 days',
  accepted_by uuid,
  accepted_at timestamptz,
  revoked_at timestamptz,
  UNIQUE (business_id, id),
  FOREIGN KEY (business_id, staff_id) REFERENCES staff(business_id, id)
);

ALTER TABLE bookings ADD COLUMN arrived_at timestamptz, ADD COLUMN completed_by uuid;
-- Money staff take at the counter (UPI to the shop's QR, or cash) is linked to the booking.
ALTER TABLE payments ADD COLUMN booking_id uuid, ADD COLUMN collected_by uuid;
-- The shop's UPI ID for "Pay by UPI" (counter QR, staff collecting payment).
ALTER TABLE business_profiles ADD COLUMN upi_id text, ADD COLUMN upi_name text;

-- ---------------------------------------------------------------- referrals ("Invite a friend")
-- Platform table (one row per invited business): read and written by Orbit itself, never by a tenant.
ALTER TABLE businesses ADD COLUMN referral_code text UNIQUE;
CREATE TABLE business_referrals (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  referrer_id uuid NOT NULL REFERENCES businesses(id) ON DELETE CASCADE,
  referred_id uuid NOT NULL UNIQUE REFERENCES businesses(id) ON DELETE CASCADE,
  code text NOT NULL,
  status text NOT NULL DEFAULT 'signed_up' CHECK (status IN ('signed_up', 'rewarded', 'blocked')),
  rewarded_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  CHECK (referrer_id <> referred_id)
);
CREATE INDEX ON business_referrals (referrer_id);
CREATE TABLE referral_clicks (
  code text NOT NULL,
  day date NOT NULL DEFAULT current_date,
  clicks int NOT NULL DEFAULT 0,
  PRIMARY KEY (code, day)
);

-- ---------------------------------------------------------------- welcome video, tour, guides
-- Per person: video watched, tour finished, which guides are done.
ALTER TABLE users ADD COLUMN guides jsonb NOT NULL DEFAULT '{}';

ALTER TABLE push_subscriptions ENABLE ROW LEVEL SECURITY;
ALTER TABLE push_subscriptions FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON push_subscriptions USING (business_id = app_current_business()) WITH CHECK (business_id = app_current_business());
ALTER TABLE push_outbox ENABLE ROW LEVEL SECURITY;
ALTER TABLE push_outbox FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON push_outbox USING (business_id = app_current_business()) WITH CHECK (business_id = app_current_business());
ALTER TABLE team_invites ENABLE ROW LEVEL SECURITY;
ALTER TABLE team_invites FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON team_invites USING (business_id = app_current_business()) WITH CHECK (business_id = app_current_business());
GRANT SELECT, INSERT, UPDATE, DELETE ON push_subscriptions, push_outbox, team_invites TO orbit_app, orbit_admin;
GRANT SELECT, INSERT, UPDATE, DELETE ON business_referrals, referral_clicks TO orbit_admin;
