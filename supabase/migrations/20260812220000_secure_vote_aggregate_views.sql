-- The voting aggregate views must not run as their owner.  Each view is now
-- security_invoker, while a narrowly scoped RPC supplies its already-filtered
-- rows. This keeps the existing PostgREST view API intact and never exposes
-- individual votes or veto authors.

create or replace function public.get_pelada_vote_averages()
returns table (
  history_id uuid,
  ratee_member_id uuid,
  avg_stars numeric,
  vote_count bigint
)
language plpgsql
security definer
stable
set search_path = public
as $$
begin
  if auth.uid() is null then raise exception 'sessão expirada'; end if;

  return query
    select v.history_id, v.ratee_member_id,
           avg(v.stars)::numeric(10, 2), count(*)
      from pelada_votes v
      join pelada_history h on h.id = v.history_id
     where is_pelada_organizer(h.pelada_id) or is_pelada_member(h.pelada_id)
     group by v.history_id, v.ratee_member_id;
end;
$$;

create or replace function public.get_pelada_veto_counts()
returns table (
  history_id uuid,
  ratee_member_id uuid,
  veto_count bigint
)
language plpgsql
security definer
stable
set search_path = public
as $$
begin
  if auth.uid() is null then raise exception 'sessão expirada'; end if;

  return query
    select v.history_id, v.ratee_member_id, count(*)
      from pelada_vetos v
      join pelada_history h on h.id = v.history_id
     where is_pelada_organizer(h.pelada_id) or is_pelada_member(h.pelada_id)
     group by v.history_id, v.ratee_member_id;
end;
$$;

create or replace function public.get_pelada_vote_progress()
returns table (
  history_id uuid,
  voter_count bigint
)
language plpgsql
security definer
stable
set search_path = public
as $$
begin
  if auth.uid() is null then raise exception 'sessão expirada'; end if;

  return query
    select v.history_id, count(distinct v.voter_member_id)
      from pelada_votes v
      join pelada_history h on h.id = v.history_id
     where is_pelada_organizer(h.pelada_id) or is_pelada_member(h.pelada_id)
     group by v.history_id;
end;
$$;

create or replace function public.get_pelada_vote_completion_status()
returns table (
  history_id uuid,
  member_id uuid,
  name text,
  completed boolean
)
language plpgsql
security definer
stable
set search_path = public
as $$
begin
  if auth.uid() is null then raise exception 'sessão expirada'; end if;

  return query
    select hp.history_id, hp.member_id, hp.name,
           (c.voter_member_id is not null)
      from pelada_history_participants hp
      join members m on m.id = hp.member_id
      join pelada_history h on h.id = hp.history_id
      left join pelada_vote_completions c
        on c.history_id = hp.history_id and c.voter_member_id = hp.member_id
     where m.user_id is not null
       and (is_pelada_organizer(h.pelada_id) or is_pelada_member(h.pelada_id));
end;
$$;

revoke all on function public.get_pelada_vote_averages() from public;
revoke all on function public.get_pelada_veto_counts() from public;
revoke all on function public.get_pelada_vote_progress() from public;
revoke all on function public.get_pelada_vote_completion_status() from public;
grant execute on function public.get_pelada_vote_averages() to authenticated;
grant execute on function public.get_pelada_veto_counts() to authenticated;
grant execute on function public.get_pelada_vote_progress() to authenticated;
grant execute on function public.get_pelada_vote_completion_status() to authenticated;

create or replace view public.pelada_vote_averages
with (security_invoker = true) as
  select history_id, ratee_member_id, avg_stars::numeric(10, 2) as avg_stars, vote_count
    from public.get_pelada_vote_averages();

create or replace view public.pelada_veto_counts
with (security_invoker = true) as
  select * from public.get_pelada_veto_counts();

create or replace view public.pelada_vote_progress
with (security_invoker = true) as
  select * from public.get_pelada_vote_progress();

create or replace view public.pelada_vote_completion_status
with (security_invoker = true) as
  select * from public.get_pelada_vote_completion_status();

grant select on public.pelada_vote_averages to authenticated;
grant select on public.pelada_veto_counts to authenticated;
grant select on public.pelada_vote_progress to authenticated;
grant select on public.pelada_vote_completion_status to authenticated;
