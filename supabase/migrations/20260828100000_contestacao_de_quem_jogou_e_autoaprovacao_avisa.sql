-- Duas decisões do dono (2026-08-28), nascidas do mesmo fato no UAT: um membro
-- que NÃO entrou em quadra contestou "3 gols", aprovou a própria contestação e
-- terminou ARTILHEIRO da rodada.
--
-- 1) Contestar exige ter ENTRADO EM QUADRA — mesma régua do voto recebido
--    (`pode_receber_nota`, 20260827340000): o histórico arquiva todo presente,
--    mas estatística é de quem jogou. A ressalva de rodada antiga (sem
--    games_played gravado) vem de graça com o predicado.
--
-- 2) Diretoria PODE aprovar a própria contestação — pelada de diretor único
--    não pode travar — mas a aprovação da própria deixa de ser silenciosa:
--    dono e demais diretores recebem aviso. Transparência sem deadlock.

create or replace function submit_stat_contestation(p_history_id uuid, p_changes jsonb)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_pelada_id uuid;
  v_member_id uuid;
  v_enabled boolean;
  v_voting_closes_at timestamptz;
  v_allowed_keys text[] := array['gols_dia', 'assistencias_dia', 'faltas_dia', 'desarmes_dia', 'defesas_dificeis_dia', 'defesas_dia', 'dribles_dia'];
  v_key text;
begin
  select pelada_id, voting_closes_at into v_pelada_id, v_voting_closes_at from pelada_history where id = p_history_id;
  if v_pelada_id is null then
    raise exception 'rodada não encontrada';
  end if;
  if v_voting_closes_at is not null and now() > v_voting_closes_at then
    raise exception 'a janela do Tribunal desta rodada já fechou — não dá mais pra contestar';
  end if;

  select contestar_stats_enabled into v_enabled from peladas where id = v_pelada_id;
  if coalesce(v_enabled, true) = false then
    raise exception 'contestação de estatísticas está desativada nessa pelada';
  end if;

  select m.id into v_member_id
    from members m where m.pelada_id = v_pelada_id and m.user_id = auth.uid();
  if v_member_id is null then
    raise exception 'você não é membro desta pelada';
  end if;

  if not exists (
    select 1 from pelada_history_participants
    where history_id = p_history_id and member_id = v_member_id
  ) then
    raise exception 'você não jogou esta rodada';
  end if;

  -- Estatística é de quem entrou em quadra. Sem isto, quem só assistiu (ou nem
  -- estava) contestava números que não existem e podia virar destaque do dia.
  if not pode_receber_nota(p_history_id, v_member_id) then
    raise exception 'você não entrou em quadra nesta rodada — não há estatística sua pra corrigir';
  end if;

  if p_changes is null or p_changes = '{}'::jsonb then
    raise exception 'nada pra contestar';
  end if;

  for v_key in select jsonb_object_keys(p_changes) loop
    if not (v_key = any(v_allowed_keys)) then
      raise exception 'campo inválido: %', v_key;
    end if;
    if jsonb_typeof(p_changes -> v_key) != 'number' or (p_changes ->> v_key)::numeric < 0 then
      raise exception 'valor inválido pra %', v_key;
    end if;
  end loop;

  delete from stat_contestations
    where history_id = p_history_id and member_id = v_member_id and status = 'pending';

  insert into stat_contestations (history_id, pelada_id, member_id, changes)
  values (p_history_id, v_pelada_id, v_member_id, p_changes);
end;
$$;

create or replace function resolve_stat_contestation(p_id uuid, p_approve boolean)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_contestation record;
  v_key text;
  v_resolvedor_e_o_contestante boolean;
  v_nome text;
  v_event_id uuid;
  r record;
begin
  select * into v_contestation from stat_contestations where id = p_id;
  if v_contestation is null then
    raise exception 'contestação não encontrada';
  end if;
  if not is_pelada_organizer(v_contestation.pelada_id) then
    raise exception 'sem permissão';
  end if;
  if v_contestation.status != 'pending' then
    raise exception 'contestação já foi resolvida';
  end if;

  if p_approve then
    for v_key in select jsonb_object_keys(v_contestation.changes) loop
      execute format(
        'update pelada_history_participants set %I = $1 where history_id = $2 and member_id = $3',
        v_key
      ) using (v_contestation.changes ->> v_key)::integer, v_contestation.history_id, v_contestation.member_id;
    end loop;
  end if;

  update stat_contestations
    set status = case when p_approve then 'approved' else 'rejected' end,
        resolved_at = now(),
        resolved_by = auth.uid()
    where id = p_id;

  -- Aprovou a PRÓPRIA contestação: permitido, mas nunca em silêncio. O aviso
  -- vai pro dono e pros demais diretores (nunca pra quem aprovou). Recusa da
  -- própria não mexe em número nenhum e segue sem aviso. Best-effort: aviso
  -- falhando não desfaz a resolução.
  if p_approve then
    select (m.user_id = auth.uid()), m.name into v_resolvedor_e_o_contestante, v_nome
      from members m where m.id = v_contestation.member_id;
    if coalesce(v_resolvedor_e_o_contestante, false) then
      begin
        select event_id into v_event_id from pelada_history where id = v_contestation.history_id;
        for r in
          select distinct m.user_id from members m
           where m.pelada_id = v_contestation.pelada_id
             and m.user_id is not null
             and m.user_id <> auth.uid()
             and (
               exists (select 1 from peladas p where p.id = v_contestation.pelada_id and p.owner_id = m.user_id)
               or exists (select 1 from pelada_organizers o where o.pelada_id = v_contestation.pelada_id and o.user_id = m.user_id)
             )
        loop
          insert into notifications (user_id, pelada_id, event_id, type, title, body)
          values (
            r.user_id, v_contestation.pelada_id, v_event_id, 'stat_contestation',
            'Contestação aprovada pelo próprio autor',
            coalesce(v_nome, 'Alguém') || ' da diretoria aprovou a própria contestação de estatística (' || v_contestation.changes::text || '). Dá uma conferida no histórico da rodada.'
          );
          perform notif_fire_push(r.user_id, 'Contestação aprovada pelo próprio autor', coalesce(v_nome, 'Alguém') || ' aprovou a própria correção de números — confere no Tribunal.');
        end loop;
      exception when others then
        raise warning 'aviso de auto-aprovação falhou: %', sqlerrm;
      end;
    end if;
  end if;
end;
$$;
