-- 023: Terms of Service consent. Every owner agrees to the current Terms before using Orbit.
-- users keeps the latest answer (quick check on every sign-in); terms_acceptances keeps
-- every answer ever given, append-only, as the record of who agreed to which version and when.
ALTER TABLE users
  ADD COLUMN terms_version text,
  ADD COLUMN terms_accepted_at timestamptz,
  ADD COLUMN marketing_opt_in boolean NOT NULL DEFAULT false;

CREATE TABLE terms_acceptances (
  id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id          uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  version          text NOT NULL,
  customer_consent boolean NOT NULL,
  ai_acknowledged  boolean NOT NULL,
  marketing_opt_in boolean NOT NULL DEFAULT false,
  ip               text,
  user_agent       text,
  accepted_at      timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX terms_acceptances_user ON terms_acceptances (user_id, accepted_at DESC);

-- Append-only: the app may add answers but never change or remove one.
REVOKE UPDATE, DELETE ON terms_acceptances FROM orbit_app, orbit_admin;
