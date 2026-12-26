-- 031: Background jobs kept in the database, for hosts without an always-on server or Redis (JOBS_MODE=db).
-- Holds only job names and ids, never customer details; handlers do their work under the business's own isolation.
CREATE TABLE background_jobs (
  id           bigserial PRIMARY KEY,
  name         text NOT NULL,
  key          text UNIQUE,               -- the same job is never queued twice
  data         jsonb NOT NULL DEFAULT '{}',
  run_at       timestamptz NOT NULL DEFAULT now(),
  every_ms     int,                       -- set for jobs that repeat
  attempts     int NOT NULL DEFAULT 0,
  locked_until timestamptz,
  done_at      timestamptz,
  last_error   text,
  created_at   timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX ON background_jobs (run_at) WHERE done_at IS NULL;
GRANT SELECT, INSERT, UPDATE, DELETE ON background_jobs TO orbit_app, orbit_admin;
GRANT USAGE ON SEQUENCE background_jobs_id_seq TO orbit_app, orbit_admin;
