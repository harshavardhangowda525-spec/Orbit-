-- 024: Remembered computers for the admin console. After the password and one
-- authenticator code, a computer can be remembered for 30 days so the next
-- sign-in there needs only the password. Each one can be forgotten (revoked).
CREATE TABLE admin_devices (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id      uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  label        text,
  ip           text,
  created_at   timestamptz NOT NULL DEFAULT now(),
  last_used_at timestamptz NOT NULL DEFAULT now(),
  expires_at   timestamptz NOT NULL,
  revoked_at   timestamptz
);
CREATE INDEX admin_devices_user ON admin_devices (user_id) WHERE revoked_at IS NULL;
GRANT SELECT, INSERT, UPDATE ON admin_devices TO orbit_admin;
