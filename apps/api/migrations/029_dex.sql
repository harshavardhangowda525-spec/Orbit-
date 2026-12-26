-- 029: Dex works on the owner's laptop, through the Orbit laptop app. An add-on to any plan.
-- A laptop asking to be connected. Holds no business data, so it sits outside RLS (like device_links).
CREATE TABLE dex_pairings (
  code         text PRIMARY KEY,
  secret_hash  text NOT NULL,             -- becomes the laptop's own key once a phone says yes
  name         text NOT NULL,
  os           text NOT NULL,
  machine_hash text NOT NULL,
  status       text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'approved', 'denied')),
  business_id  uuid,
  laptop_id    uuid,
  created_at   timestamptz NOT NULL DEFAULT now(),
  expires_at   timestamptz NOT NULL
);
CREATE INDEX ON dex_pairings (expires_at);
GRANT SELECT, INSERT, UPDATE, DELETE ON dex_pairings TO orbit_app, orbit_admin;

CREATE TABLE dex_laptops (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id  uuid NOT NULL DEFAULT app_current_business() REFERENCES businesses(id) ON DELETE CASCADE,
  user_id      uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,  -- the only person who can give it work
  name         text NOT NULL,
  os           text NOT NULL,
  secret_hash  text NOT NULL,
  machine_hash text NOT NULL,
  folder       text,                      -- the folder's name only, chosen on the laptop
  settings     jsonb NOT NULL DEFAULT '{}',
  accepted_at  timestamptz,               -- the person at the laptop said yes too
  conn_id      uuid,                      -- the live connection, null when off
  last_seen_at timestamptz,
  revoked_at   timestamptz,
  created_at   timestamptz NOT NULL DEFAULT now(),
  UNIQUE (business_id, id)
);
CREATE UNIQUE INDEX dex_one_laptop ON dex_laptops (business_id) WHERE revoked_at IS NULL;

CREATE TABLE dex_repeats (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id uuid NOT NULL DEFAULT app_current_business() REFERENCES businesses(id) ON DELETE CASCADE,
  ask         text NOT NULL,
  title       text NOT NULL,
  dow         int  NOT NULL CHECK (dow BETWEEN 0 AND 6),
  at_time     time NOT NULL,
  enabled     boolean NOT NULL DEFAULT true,
  next_at     timestamptz NOT NULL,
  created_by  uuid NOT NULL,
  created_at  timestamptz NOT NULL DEFAULT now(),
  UNIQUE (business_id, id)
);
CREATE INDEX dex_repeats_due ON dex_repeats (next_at) WHERE enabled;

CREATE TABLE dex_jobs (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id  uuid NOT NULL DEFAULT app_current_business() REFERENCES businesses(id) ON DELETE CASCADE,
  laptop_id    uuid NOT NULL,
  repeat_id    uuid REFERENCES dex_repeats(id) ON DELETE SET NULL,
  ask          text NOT NULL,
  title        text NOT NULL,
  status       text NOT NULL CHECK (status IN ('offline', 'waiting', 'queued', 'running', 'paused', 'asking', 'signin', 'done', 'stopped', 'failed', 'cancelled')),
  steps        jsonb NOT NULL DEFAULT '[]',
  note         text,
  pending      jsonb,                     -- what Dex is asking, and the answer
  result       jsonb,
  actions      int NOT NULL DEFAULT 0,
  counted      boolean NOT NULL DEFAULT false,  -- uses one of the month's jobs
  free         boolean NOT NULL DEFAULT false,
  machine_hash text NOT NULL,
  cost_usd     numeric(10, 5) NOT NULL DEFAULT 0,
  error        text,
  shot         bytea,                     -- the last picture of the screen, kept 7 days
  shot_at      timestamptz,
  created_by   uuid NOT NULL,
  created_at   timestamptz NOT NULL DEFAULT now(),
  started_at   timestamptz,
  ended_at     timestamptz,
  updated_at   timestamptz NOT NULL DEFAULT now(),
  UNIQUE (business_id, id),
  FOREIGN KEY (business_id, laptop_id) REFERENCES dex_laptops (business_id, id) ON DELETE CASCADE
);
CREATE INDEX ON dex_jobs (business_id, created_at DESC);
CREATE INDEX dex_jobs_free ON dex_jobs (machine_hash) WHERE counted AND free;
-- One job at a time on a laptop.
CREATE UNIQUE INDEX dex_one_live_job ON dex_jobs (laptop_id) WHERE status IN ('queued', 'running', 'paused', 'asking', 'signin');

CREATE TABLE dex_messages (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id uuid NOT NULL DEFAULT app_current_business() REFERENCES businesses(id) ON DELETE CASCADE,
  job_id      uuid REFERENCES dex_jobs(id) ON DELETE CASCADE,
  mine        boolean NOT NULL,
  body        jsonb NOT NULL,             -- {text} or a sentence, so Orbit's own lines read in the owner's language
  created_at  timestamptz NOT NULL DEFAULT clock_timestamp()
);
CREATE INDEX ON dex_messages (business_id, created_at DESC);

CREATE TABLE dex_subscriptions (
  id                       uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id              uuid NOT NULL DEFAULT app_current_business() REFERENCES businesses(id) ON DELETE CASCADE,
  provider_subscription_id text NOT NULL UNIQUE,
  status                   text NOT NULL DEFAULT 'created',
  amount_paise             int NOT NULL,
  current_end              timestamptz,
  cancel_at_cycle_end      boolean NOT NULL DEFAULT false,
  created_by               uuid,
  created_at               timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX ON dex_subscriptions (business_id, created_at DESC);
CREATE TABLE dex_charges (
  provider_payment_id text PRIMARY KEY,
  business_id         uuid NOT NULL DEFAULT app_current_business() REFERENCES businesses(id) ON DELETE CASCADE,
  subscription_id     uuid NOT NULL REFERENCES dex_subscriptions(id) ON DELETE CASCADE,
  amount_paise        int NOT NULL,
  charged_at          timestamptz NOT NULL DEFAULT now()
);

DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['dex_laptops', 'dex_repeats', 'dex_jobs', 'dex_messages', 'dex_subscriptions', 'dex_charges'] LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY', t);
    EXECUTE format('CREATE POLICY tenant_isolation ON %I USING (business_id = app_current_business()) WITH CHECK (business_id = app_current_business())', t);
    EXECUTE format('GRANT SELECT, INSERT, UPDATE, DELETE ON %I TO orbit_app, orbit_admin', t);
  END LOOP;
END
$$;
