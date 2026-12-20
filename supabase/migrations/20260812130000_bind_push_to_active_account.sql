-- A push token belongs to a physical device/browser, not permanently to an
-- account. Claim it atomically on sign-in so a token stranded by an app crash
-- or an older logout is moved to the active account.

create or replace function claim_expo_push_token(p_token text)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  if auth.uid() is null or p_token is null or length(trim(p_token)) = 0 then
    raise exception 'unauthorized or invalid push token';
  end if;

  insert into expo_push_tokens (user_id, token)
  values (auth.uid(), p_token)
  on conflict (token) do update
    set user_id = excluded.user_id,
        created_at = now();
end;
$$;

revoke all on function claim_expo_push_token(text) from public;
grant execute on function claim_expo_push_token(text) to authenticated;

create or replace function claim_push_subscription(
  p_endpoint text,
  p_p256dh text,
  p_auth_key text
)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  if auth.uid() is null
    or p_endpoint is null or p_endpoint !~ '^https://'
    or p_p256dh is null or length(trim(p_p256dh)) = 0
    or p_auth_key is null or length(trim(p_auth_key)) = 0 then
    raise exception 'unauthorized or invalid push subscription';
  end if;

  insert into push_subscriptions (user_id, endpoint, p256dh, auth_key)
  values (auth.uid(), p_endpoint, p_p256dh, p_auth_key)
  on conflict (endpoint) do update
    set user_id = excluded.user_id,
        p256dh = excluded.p256dh,
        auth_key = excluded.auth_key;
end;
$$;

revoke all on function claim_push_subscription(text, text, text) from public;
grant execute on function claim_push_subscription(text, text, text) to authenticated;
