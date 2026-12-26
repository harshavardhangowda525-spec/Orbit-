-- 032: how a Dex job talks to the laptop. The laptop asks for the next few actions and reports back, over plain requests.
ALTER TABLE dex_laptops DROP COLUMN conn_id;
ALTER TABLE dex_pairings ADD COLUMN business_id uuid REFERENCES businesses(id) ON DELETE CASCADE;
ALTER TABLE dex_jobs
  ADD COLUMN system     text,                       -- Dex's instructions for this job, fixed when it starts
  ADD COLUMN seq        int NOT NULL DEFAULT 0,     -- which batch of actions the laptop is on
  ADD COLUMN batch      jsonb,                      -- that batch, so a lost answer can be sent again
  ADD COLUMN turn       jsonb,                      -- Dex's last answer and what came back for each part of it
  ADD COLUMN busy_until timestamptz,                -- Dex is thinking; nobody else may ask meanwhile
  ADD COLUMN nudge      text,                       -- words to add to Dex's next turn (the owner wrote, or used the laptop)
  ADD COLUMN pointer    jsonb,                      -- {x, y} on the picture, 0 to 1
  ADD COLUMN file       bytea,                      -- a finished file for the owner's phone
  ADD COLUMN file_name  text,
  ADD COLUMN undone     boolean NOT NULL DEFAULT false;

-- The conversation behind a running job, pictures included. Deleted as soon as the job ends.
CREATE TABLE dex_turns (
  business_id uuid NOT NULL DEFAULT app_current_business() REFERENCES businesses(id) ON DELETE CASCADE,
  job_id      uuid NOT NULL,
  n           int  NOT NULL,
  role        text NOT NULL CHECK (role IN ('user', 'assistant')),
  content     jsonb NOT NULL,
  PRIMARY KEY (job_id, n),
  FOREIGN KEY (business_id, job_id) REFERENCES dex_jobs (business_id, id) ON DELETE CASCADE
);
ALTER TABLE dex_turns ENABLE ROW LEVEL SECURITY;
ALTER TABLE dex_turns FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON dex_turns USING (business_id = app_current_business()) WITH CHECK (business_id = app_current_business());
GRANT SELECT, INSERT, UPDATE, DELETE ON dex_turns TO orbit_app, orbit_admin;
