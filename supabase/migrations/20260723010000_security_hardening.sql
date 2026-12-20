-- Security audit findings (requested by user, 2026-07-23). Three real issues:
--
-- 1. `match_results` — orphaned table from the very first schema (before
--    the app switched to events.match_state/match_history JSON columns).
--    Zero rows, zero references anywhere in the client. Its leftover
--    policy is `anon full access ... using (true)` — anyone, unauthenticated,
--    could read/write/delete it. Unused, so just drop it.
--
-- 2. `is_pelada_organizer` — every other SECURITY DEFINER function sets
--    `search_path = public`; this one (the core permission check used by
--    nearly every RLS policy) didn't. Low real exploitability here (no
--    dynamic SQL / unqualified risky calls in the body) but it's the most
--    load-bearing function in the schema — fix it to match the rest.
--
-- 3. Supabase grants EXECUTE on every new `public` function to `anon` by
--    default (ALTER DEFAULT PRIVILEGES at the project level). Every prior
--    migration's `revoke all on function X from public` only revoked the
--    PUBLIC pseudo-role grant, not the separate explicit `anon` grant — so
--    `anon` (fully unauthenticated) has had EXECUTE on every RPC in this
--    schema the whole time. Most fail safely today because they check
--    auth.uid()/is_pelada_organizer internally and auth.uid() is null for
--    anon — EXCEPT `notif_fire_push`, which takes an arbitrary
--    (p_user_id, title, body) and fires a real push notification via the
--    service_role key with NO caller-identity check at all. That one was
--    genuinely exploitable: anyone, no login required, could push
--    arbitrary notification text to any user's device. `notif_recipients`
--    similarly leaked any pelada's member user_ids to an unauthenticated
--    caller who knew/guessed its UUID. Both are internal helpers, never
--    meant to be public RPC surface — revoked from anon AND authenticated.
--    Every other client-facing RPC gets anon revoked (authenticated kept).

drop table if exists match_results;

create or replace function is_pelada_organizer(p_pelada_id uuid)
returns boolean
language sql
security definer
stable
set search_path = public
as $$
  select exists (
    select 1 from peladas where id = p_pelada_id and owner_id = auth.uid()
  ) or exists (
    select 1 from pelada_organizers where pelada_id = p_pelada_id and user_id = auth.uid()
  );
$$;

-- Internal-only helpers: no client should ever call these directly.
revoke execute on function notif_fire_push(uuid, text, text) from anon, authenticated;
revoke execute on function notif_recipients(uuid, uuid) from anon, authenticated;

-- Client-facing RPCs: authenticated only, never anon.
revoke execute on function set_my_status(uuid, text) from anon;
revoke execute on function set_participant_status(uuid, uuid, text) from anon;
revoke execute on function set_member_tier(uuid, uuid, text) from anon;
revoke execute on function join_pelada_by_code(text) from anon;
revoke execute on function claim_pelada_invites() from anon;
revoke execute on function archive_pelada_history(uuid, integer) from anon;
revoke execute on function submit_vote(uuid, uuid, integer) from anon;
revoke execute on function check_payment_reminders() from anon;
revoke execute on function is_pelada_organizer(uuid) from anon;
revoke execute on function is_pelada_member(uuid) from anon;
