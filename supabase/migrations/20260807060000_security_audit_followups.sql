-- Follow-ups from a full-repo security audit (banco/app/site):
--
-- 1. `sync_monthly_delinquency` is SECURITY DEFINER, takes an arbitrary
--    p_member_id, and had EXECUTE revoked from `anon` but not `authenticated`
--    — any logged-in user could recompute another pelada's member's
--    inadimplente_bloqueado flag with no ownership/organizer check. It's only
--    ever called internally (trg_sync_monthly_delinquency trigger and
--    check_payment_reminders(), both of which run as the function owner, so
--    they're unaffected by revoking the caller-facing grant).
-- 2. `avatars` bucket had no file_size_limit/allowed_mime_types codified in
--    a migration — the 5MB/jpeg-png-webp limit mentioned in project history
--    was applied out-of-band via dashboard, so it wasn't reproducible from
--    the migration history and could silently drift. Codified here so it's
--    tracked and idempotent.

revoke execute on function sync_monthly_delinquency(uuid) from authenticated;

update storage.buckets
   set file_size_limit = 5242880,
       allowed_mime_types = array['image/jpeg', 'image/png', 'image/webp']
 where id = 'avatars';
