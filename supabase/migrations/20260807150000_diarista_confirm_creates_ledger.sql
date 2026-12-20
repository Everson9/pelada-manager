-- Achado testando /minha-cobranca ao vivo: confirmar um diarista via
-- MemberActionsModal (set_participant_status, único caminho pra status vira
-- 'confirmado' -- set_my_status recusa isso no self-service, só aceita
-- 'confirmou'/'desistiu') deixava o badge "Pagamento confirmado" aparecer,
-- mas NUNCA criava linha em diarista_pagamentos -- essa tabela só era escrita
-- pelo toggle manual e separado em /mensalistas. Resultado: extrato do
-- jogador ficava sem o crédito, e o Caixa/financeiro (que lê
-- diarista_pagamentos) nunca via esse dinheiro entrar, mesmo com o status
-- dizendo "confirmado".
create or replace function set_participant_status(
  p_event_id uuid,
  p_member_id uuid,
  p_status text,
  p_motivo text default null
)
returns void language plpgsql security definer set search_path = public as $$
declare
  v_pelada_id uuid;
  v_tier text;
  v_diarista_valor numeric;
begin
  if p_status not in ('confirmou', 'confirmado', 'desistiu') then
    raise exception 'status inválido';
  end if;

  select pelada_id into v_pelada_id from events where id = p_event_id;
  if v_pelada_id is null then raise exception 'pelada não encontrada'; end if;
  if not is_pelada_organizer(v_pelada_id) then raise exception 'sem permissão'; end if;

  select tier into v_tier from members where id = p_member_id and pelada_id = v_pelada_id;
  if v_tier is null then raise exception 'jogador não pertence a esta pelada'; end if;

  insert into event_participants (event_id, member_id, status, confirmou_em, pagou_em, saida_motivo)
  values (
    p_event_id,
    p_member_id,
    p_status,
    case when p_status = 'desistiu' then null else now() end,
    case when p_status = 'confirmado' then now() else null end,
    case when p_status = 'desistiu' then p_motivo else null end
  )
  on conflict (event_id, member_id) do update set
    status = excluded.status,
    confirmou_em = case
      when p_status = 'desistiu' then null
      else coalesce(event_participants.confirmou_em, now())
    end,
    pagou_em = case
      when p_status = 'confirmado' then coalesce(event_participants.pagou_em, now())
      else null
    end,
    saida_motivo = case when p_status = 'desistiu' then p_motivo else null end;

  -- Mensalista fica de fora de propósito -- pagamento dele é mensal
  -- (mensalista_pagamentos), sem relação com confirmar presença numa rodada
  -- específica; só diarista tem cobrança por rodada.
  if p_status = 'confirmado' and v_tier = 'diarista' then
    select diarista_valor into v_diarista_valor from peladas where id = v_pelada_id;
    insert into diarista_pagamentos (pelada_id, event_id, member_id, valor, pago_em)
    values (v_pelada_id, p_event_id, p_member_id, v_diarista_valor, now())
    on conflict (event_id, member_id) do update set pago_em = coalesce(diarista_pagamentos.pago_em, now());
  end if;
end;
$$;

revoke all on function set_participant_status(uuid, uuid, text, text) from public;
revoke execute on function set_participant_status(uuid, uuid, text, text) from anon;
grant execute on function set_participant_status(uuid, uuid, text, text) to authenticated;
