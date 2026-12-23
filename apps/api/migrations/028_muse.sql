-- 028: Muse prepares social posts from the business's own facts and photos. Nothing is posted without the owner's OK.
CREATE TABLE muse_photos (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id uuid NOT NULL DEFAULT app_current_business() REFERENCES businesses(id) ON DELETE CASCADE,
  file_id uuid NOT NULL REFERENCES files(id) ON DELETE CASCADE,
  label text,
  topic text NOT NULL DEFAULT 'other' CHECK (topic IN ('service', 'team', 'other')),
  service_id uuid REFERENCES services(id) ON DELETE SET NULL,
  has_face boolean,                       -- null: not known, so the owner is reminded anyway
  tint jsonb,                             -- {bg, ink, full}: colours taken from the photo itself
  source_id text,                         -- the WhatsApp message it came in, so a repeat is not saved twice
  used_at timestamptz,
  removed_at timestamptz,
  created_by uuid,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (business_id, id)
);
CREATE INDEX ON muse_photos (business_id, created_at DESC) WHERE removed_at IS NULL;
CREATE UNIQUE INDEX ON muse_photos (business_id, source_id) WHERE source_id IS NOT NULL;

CREATE TABLE muse_posts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id uuid NOT NULL DEFAULT app_current_business() REFERENCES businesses(id) ON DELETE CASCADE,
  kind text NOT NULL CHECK (kind IN ('slots', 'occasion', 'service', 'team')),
  title jsonb NOT NULL,                   -- a sentence, so it reads in the owner's language
  why jsonb NOT NULL,
  headline text NOT NULL,
  caption text NOT NULL,
  words jsonb NOT NULL DEFAULT '{}',      -- each way of saying it: muse, shorter, warmer, hi, ...
  tone text NOT NULL DEFAULT 'muse',      -- a key of words, or 'own' when the owner wrote it
  facts jsonb NOT NULL DEFAULT '{}',      -- checked again just before posting
  service_id uuid REFERENCES services(id) ON DELETE SET NULL,
  photo_id uuid REFERENCES muse_photos(id) ON DELETE SET NULL,
  picture_id uuid REFERENCES files(id) ON DELETE SET NULL,  -- exactly the picture the owner approved
  targets text[] NOT NULL DEFAULT '{}',   -- instagram, facebook, google; empty: the owner shares it
  scheduled_at timestamptz NOT NULL,
  status text NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'approved', 'posting', 'posted', 'share', 'held', 'failed', 'skipped', 'expired')),
  delivery jsonb NOT NULL DEFAULT '{}',   -- per place: {state, id, container, url, error, at}
  insights jsonb NOT NULL DEFAULT '{}',
  hold_reason text,
  code text NOT NULL,                     -- in the booking link, so bookings can be counted
  approved_by uuid, approved_at timestamptz, posted_at timestamptz, claimed_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (business_id, id),
  UNIQUE (business_id, code)
);
CREATE INDEX ON muse_posts (business_id, scheduled_at);
CREATE INDEX muse_posts_due ON muse_posts (scheduled_at) WHERE status IN ('approved', 'draft', 'posting');

CREATE TABLE muse_settings (
  business_id uuid PRIMARY KEY DEFAULT app_current_business() REFERENCES businesses(id) ON DELETE CASCADE,
  weekly_service_id uuid REFERENCES services(id) ON DELETE SET NULL,
  declined_service_id uuid REFERENCES services(id) ON DELETE SET NULL,
  planned_at timestamptz
);

DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['muse_photos', 'muse_posts', 'muse_settings'] LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY', t);
    EXECUTE format('CREATE POLICY tenant_isolation ON %I USING (business_id = app_current_business()) WITH CHECK (business_id = app_current_business())', t);
  END LOOP;
END
$$;
GRANT SELECT, INSERT, UPDATE, DELETE ON muse_photos, muse_posts, muse_settings TO orbit_app, orbit_admin;

-- Which post brought a booking (from the code in the post's booking link).
ALTER TABLE bookings ADD COLUMN post_id uuid REFERENCES muse_posts(id) ON DELETE SET NULL;
CREATE INDEX ON bookings (business_id, post_id) WHERE post_id IS NOT NULL;

-- Muse joins the Crew: on Pro and above without a limit, on Plus with a few posts a month.
UPDATE plans SET features = jsonb_set(features, '{agents}', (features->'agents') || '"muse"'::jsonb)
  WHERE code IN ('plus', 'pro', 'business', 'enterprise') AND NOT (features->'agents') ? 'muse';
UPDATE plans SET limits = limits || jsonb_build_object('postsPerMonth', CASE code WHEN 'free' THEN to_jsonb(0) WHEN 'plus' THEN to_jsonb(4) ELSE 'null'::jsonb END)
  WHERE NOT limits ? 'postsPerMonth';

ALTER TABLE agents DROP CONSTRAINT agents_agent_key_check;
ALTER TABLE agents ADD CONSTRAINT agents_agent_key_check CHECK (agent_key IN ('orbit', 'aria', 'vox', 'nudge', 'ledger', 'spark', 'muse', 'khata'));
-- (Row-level security applies to migrations too, so each business is set in turn.)
DO $$
DECLARE b record;
BEGIN
  FOR b IN SELECT x.id, COALESCE((p.features->'agents') ? 'muse', false) AS on_plan FROM businesses x LEFT JOIN plans p ON p.id = x.plan_id LOOP
    PERFORM set_config('app.business_id', b.id::text, true);
    INSERT INTO agents (business_id, agent_key, display_name, personality, enabled)
    VALUES (b.id, 'muse', 'Muse', 'friendly', b.on_plan) ON CONFLICT (business_id, agent_key) DO NOTHING;
  END LOOP;
  PERFORM set_config('app.business_id', '', true);
END
$$;
