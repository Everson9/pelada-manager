-- Pedido do usuário testando o Mercado das Notas ao vivo: em vez de esperar
-- a janela de votação inteira (padrão 5h) passar, fechar assim que todo
-- mundo que jogou aquela rodada tiver marcado "terminei de votar" -- e
-- mostrar quem já votou / quem falta (não quem votou EM QUEM, isso continua
-- anônimo via pelada_votes/pelada_vote_averages).

create table if not exists pelada_vote_completions (
  history_id uuid not null references pelada_history(id) on delete cascade,
  voter_member_id uuid not null references members(id) on delete cascade,
  completed_at timestamptz not null default now(),
  primary key (history_id, voter_member_id)
);

alter table pelada_vote_completions enable row level security;
-- Sem policy de select/insert direta pro client -- só a RPC (security
-- definer) escreve; leitura pública passa pela view abaixo, que já filtra
-- por membership.
revoke all on pelada_vote_completions from public, anon, authenticated;

create or replace function complete_voting(p_history_id uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_pelada_id uuid;
  v_voter_member_id uuid;
  v_voting_closes_at timestamptz;
  v_total_eligible integer;
  v_total_completed integer;
begin
  select pelada_id, voting_closes_at into v_pelada_id, v_voting_closes_at
    from pelada_history where id = p_history_id;
  if v_pelada_id is null then raise exception 'histórico não encontrado'; end if;
  if now() > v_voting_closes_at then raise exception 'janela de votação encerrada'; end if;

  select m.id into v_voter_member_id
    from members m where m.pelada_id = v_pelada_id and m.user_id = auth.uid();
  if v_voter_member_id is null then raise exception 'você não é membro desta pelada'; end if;

  if not exists (
    select 1 from pelada_history_participants
    where history_id = p_history_id and member_id = v_voter_member_id
  ) then raise exception 'você não jogou nesta pelada'; end if;

  insert into pelada_vote_completions (history_id, voter_member_id)
  values (p_history_id, v_voter_member_id)
  on conflict (history_id, voter_member_id) do nothing;

  -- Eleitorado = quem jogou a rodada E tem conta pra votar -- mesmo grupo que
  -- o client já trata como "eligibleVoters" na barra de progresso hoje.
  select count(*) into v_total_eligible
    from pelada_history_participants hp
    join members m on m.id = hp.member_id
   where hp.history_id = p_history_id and m.user_id is not null;

  select count(*) into v_total_completed
    from pelada_vote_completions
   where history_id = p_history_id;

  if v_total_eligible > 0 and v_total_completed >= v_total_eligible then
    -- Só encurta, nunca estende -- e check_mercado_results (oportunista, já
    -- existente) dispara a notificação de resultado no próximo pull de
    -- qualquer um, sem precisar duplicar essa lógica aqui.
    update pelada_history set voting_closes_at = now()
     where id = p_history_id and voting_closes_at > now();
  end if;
end;
$$;

revoke all on function complete_voting(uuid) from public;
revoke execute on function complete_voting(uuid) from anon;
grant execute on function complete_voting(uuid) to authenticated;

-- Quem já terminou de votar / quem falta -- visível pra qualquer membro da
-- pelada (organizer ou não), igual pelada_vote_progress já é hoje. Revela só
-- identidade + status de conclusão, nunca voto/nota.
create or replace view pelada_vote_completion_status as
  select hp.history_id, hp.member_id, hp.name,
         (c.voter_member_id is not null) as completed
  from pelada_history_participants hp
  join members m on m.id = hp.member_id
  left join pelada_vote_completions c
    on c.history_id = hp.history_id and c.voter_member_id = hp.member_id
  where m.user_id is not null
    and exists (
      select 1 from pelada_history h
      where h.id = hp.history_id
        and (is_pelada_organizer(h.pelada_id) or is_pelada_member(h.pelada_id))
    );

grant select on pelada_vote_completion_status to authenticated;
