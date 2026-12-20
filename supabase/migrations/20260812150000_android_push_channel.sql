-- New APKs explicitly register their Android notification channel. Keep this
-- per-token so old APKs continue using Expo's fallback channel until they are
-- updated; sending a missing channelId would hide their notifications.

alter table expo_push_tokens
  add column if not exists channel_id text;

create or replace function claim_expo_push_token(
  p_token text,
  p_channel_id text default null
)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  if auth.uid() is null or p_token is null or length(trim(p_token)) = 0 then
    raise exception 'unauthorized or invalid push token';
  end if;

  insert into expo_push_tokens (user_id, token, channel_id)
  values (auth.uid(), p_token, nullif(trim(p_channel_id), ''))
  on conflict (token) do update
    set user_id = excluded.user_id,
        channel_id = excluded.channel_id,
        created_at = now();
end;
$$;

revoke all on function claim_expo_push_token(text, text) from public;
grant execute on function claim_expo_push_token(text, text) to authenticated;
