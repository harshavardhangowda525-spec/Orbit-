-- 025: Open Orbit on a computer from the phone. The computer shows a short code
-- (and a QR of it); the signed-in phone approves it; the computer then gets its
-- own sign-in, listed under "Use on computer" where it can be logged out.
-- Neither table holds business data, so they sit outside RLS.
CREATE TABLE device_links (
  code         text PRIMARY KEY,
  secret_hash  text NOT NULL,
  status       text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'approved', 'denied', 'used')),
  user_agent   text,
  ip           text,
  device_id    uuid,
  opens_business uuid,  -- which business the computer opens first (a pointer, not business data)
  created_at   timestamptz NOT NULL DEFAULT now(),
  expires_at   timestamptz NOT NULL
);
CREATE INDEX device_links_expires ON device_links (expires_at);

CREATE TABLE linked_devices (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id      uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  label        text,
  user_agent   text,
  created_at   timestamptz NOT NULL DEFAULT now(),
  last_seen_at timestamptz NOT NULL DEFAULT now(),
  revoked_at   timestamptz
);
CREATE INDEX linked_devices_user ON linked_devices (user_id) WHERE revoked_at IS NULL;

GRANT SELECT, INSERT, UPDATE, DELETE ON device_links, linked_devices TO orbit_app, orbit_admin;
