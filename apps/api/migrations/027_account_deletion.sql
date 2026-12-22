-- 027: Owners can delete their own account from inside the app.
-- A deleted person's id must not hold up the delete, and must not stay on records other people keep.
ALTER TABLE businesses         DROP CONSTRAINT businesses_created_by_fkey,         ADD CONSTRAINT businesses_created_by_fkey         FOREIGN KEY (created_by)    REFERENCES users(id) ON DELETE SET NULL;
ALTER TABLE memberships        DROP CONSTRAINT memberships_invited_by_fkey,        ADD CONSTRAINT memberships_invited_by_fkey        FOREIGN KEY (invited_by)    REFERENCES users(id) ON DELETE SET NULL;
ALTER TABLE business_templates DROP CONSTRAINT business_templates_updated_by_fkey, ADD CONSTRAINT business_templates_updated_by_fkey FOREIGN KEY (updated_by)    REFERENCES users(id) ON DELETE SET NULL;
ALTER TABLE audit_log          DROP CONSTRAINT audit_log_actor_id_fkey,            ADD CONSTRAINT audit_log_actor_id_fkey            FOREIGN KEY (actor_id)      REFERENCES users(id) ON DELETE SET NULL;
ALTER TABLE staff              DROP CONSTRAINT staff_user_id_fkey,                 ADD CONSTRAINT staff_user_id_fkey                 FOREIGN KEY (user_id)       REFERENCES users(id) ON DELETE SET NULL;
ALTER TABLE conversations      DROP CONSTRAINT conversations_taken_over_by_fkey,   ADD CONSTRAINT conversations_taken_over_by_fkey   FOREIGN KEY (taken_over_by) REFERENCES users(id) ON DELETE SET NULL;
ALTER TABLE notifications      DROP CONSTRAINT notifications_user_id_fkey,         ADD CONSTRAINT notifications_user_id_fkey         FOREIGN KEY (user_id)       REFERENCES users(id) ON DELETE CASCADE;
ALTER TABLE admin_notes        DROP CONSTRAINT admin_notes_author_id_fkey,         ADD CONSTRAINT admin_notes_author_id_fkey         FOREIGN KEY (author_id)     REFERENCES users(id) ON DELETE SET NULL;

-- The audit log stays append-only: what happened and when can never change. The only edit allowed is
-- forgetting who it was about: ids and details may go from a value to empty, never to another value.
CREATE OR REPLACE FUNCTION audit_log_immutable() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'UPDATE'
     AND NEW.id = OLD.id AND NEW.action = OLD.action AND NEW.at = OLD.at AND NEW.actor_kind = OLD.actor_kind
     AND NEW.entity IS NOT DISTINCT FROM OLD.entity AND NEW.entity_id IS NOT DISTINCT FROM OLD.entity_id
     AND (NEW.business_id IS NULL OR NEW.business_id = OLD.business_id)
     AND (NEW.actor_id IS NULL OR NEW.actor_id = OLD.actor_id)
     AND (NEW.before IS NULL OR NEW.before = OLD.before)
     AND (NEW.after IS NULL OR NEW.after = OLD.after)
     AND (NEW.ip IS NULL OR NEW.ip = OLD.ip)
     AND ((OLD.business_id IS NOT NULL AND NEW.business_id IS NULL) OR (OLD.actor_id IS NOT NULL AND NEW.actor_id IS NULL)) THEN
    RETURN NEW;
  END IF;
  RAISE EXCEPTION 'audit_log is append-only';
END $$;

-- Sign-ins to finish removing: the login itself lives with Supabase, so its removal is retried until it works.
-- Also refuses a deleted person's old sign-in token. Holds no name, email or phone.
CREATE TABLE deleted_logins (
  supabase_uid text PRIMARY KEY,
  deleted_at   timestamptz NOT NULL DEFAULT now(),
  removed_at   timestamptz
);
GRANT SELECT, INSERT, UPDATE, DELETE ON deleted_logins TO orbit_app, orbit_admin;
