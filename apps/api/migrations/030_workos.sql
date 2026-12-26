-- 030: Sign-in moves from Supabase Auth to WorkOS.
ALTER TABLE users ADD COLUMN workos_id text UNIQUE;
-- Sign-ins made before this moment no longer count (set when the password is reset).
ALTER TABLE users ADD COLUMN sessions_after timestamptz;
-- Deleted people's sign-ins still to be removed at the sign-in service.
ALTER TABLE deleted_logins RENAME COLUMN supabase_uid TO login_id;
