-- ============================================================================
-- M2.1 Membership & Invites — DRAFT, NOT YET APPLIED.
-- The `DRAFT_` filename prefix makes `supabase db push` SKIP this file (it only
-- applies `<timestamp>_*.sql`). To go live: review with the user, rename to
-- e.g. 20260720120000_membership.sql, then `supabase db push` and run the
-- 2-account smoke test in .specs/features/fase2-membership/spec.md.
-- RLS here is security-critical and multi-account — do not apply unsupervised.
-- ============================================================================

-- R1: link members to accounts ------------------------------------------------
alter table members add column if not exists user_id uuid references auth.users(id) on delete set null;
create unique index if not exists members_pelada_user_uq
  on members(pelada_id, user_id) where user_id is not null;

-- R5.1: membership predicate --------------------------------------------------
create or replace function is_pelada_member(p_pelada_id uuid)
returns boolean language sql security definer stable set search_path = public as $$
  select exists (
    select 1 from members where pelada_id = p_pelada_id and user_id = auth.uid()
  );
$$;

-- R5.2: broaden SELECT to members (organizers keep full write) -----------------
drop policy if exists "select own peladas" on peladas;
create policy "select own peladas" on peladas for select
  using (is_pelada_organizer(id) or is_pelada_member(id));

drop policy if exists "org manage members" on members;
create policy "read members" on members for select
  using (is_pelada_organizer(pelada_id) or is_pelada_member(pelada_id));
create policy "org write members" on members for all
  using (is_pelada_organizer(pelada_id)) with check (is_pelada_organizer(pelada_id));

drop policy if exists "org manage events" on events;
create policy "read events" on events for select
  using (is_pelada_organizer(pelada_id) or is_pelada_member(pelada_id));
create policy "org write events" on events for all
  using (is_pelada_organizer(pelada_id)) with check (is_pelada_organizer(pelada_id));

-- event_participants: organizers full; members read; member self-report only ---
drop policy if exists "org manage event_participants" on event_participants;
create policy "read participants" on event_participants for select using (
  exists (select 1 from events e where e.id = event_id
          and (is_pelada_organizer(e.pelada_id) or is_pelada_member(e.pelada_id))));
create policy "org write participants" on event_participants for all using (
  exists (select 1 from events e where e.id = event_id and is_pelada_organizer(e.pelada_id)))
  with check (
  exists (select 1 from events e where e.id = event_id and is_pelada_organizer(e.pelada_id)));
create policy "member self-report" on event_participants for update using (
  exists (select 1 from members m where m.id = event_participants.member_id and m.user_id = auth.uid()))
  with check (
  status in ('confirmou','desistiu')
  and exists (select 1 from members m where m.id = event_participants.member_id and m.user_id = auth.uid()));

-- R2: pending email invites ---------------------------------------------------
create table if not exists pelada_invites (
  id uuid primary key default gen_random_uuid(),
  pelada_id uuid not null references peladas(id) on delete cascade,
  email text not null,
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  unique (pelada_id, email)
);
alter table pelada_invites enable row level security;
create policy "org manage invites" on pelada_invites for all
  using (is_pelada_organizer(pelada_id)) with check (is_pelada_organizer(pelada_id));

-- R2.3: resolve invites for the current user's email --------------------------
create or replace function claim_pelada_invites()
returns void language plpgsql security definer set search_path = public as $$
declare
  v_email text;
  inv record;
begin
  select email into v_email from auth.users where id = auth.uid();
  if v_email is null then return; end if;
  for inv in select * from pelada_invites where lower(email) = lower(v_email) loop
    insert into members (pelada_id, user_id, name)
    values (inv.pelada_id, auth.uid(), split_part(v_email, '@', 1))
    on conflict (pelada_id, user_id) where user_id is not null do nothing;
    delete from pelada_invites where id = inv.id;
  end loop;
end;
$$;
revoke all on function claim_pelada_invites() from public;
grant execute on function claim_pelada_invites() to authenticated;

-- R3: code redemption now joins as MEMBRO, not diretoria ----------------------
create or replace function join_pelada_by_code(p_code text)
returns peladas language plpgsql security definer set search_path = public as $$
declare
  target peladas;
  v_email text;
begin
  select * into target from peladas where invite_code = p_code;
  if target.id is null then raise exception 'Código de convite inválido'; end if;
  select email into v_email from auth.users where id = auth.uid();
  insert into members (pelada_id, user_id, name)
  values (target.id, auth.uid(), coalesce(split_part(v_email, '@', 1), 'jogador'))
  on conflict (pelada_id, user_id) where user_id is not null do nothing;
  return target;
end;
$$;
