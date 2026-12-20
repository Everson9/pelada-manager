-- Reverses 20260807150000_diarista_confirm_creates_ledger.sql on purpose.
-- Pedido do dono: confirmar presença de um diarista não deve mais dar baixa
-- automática no pagamento — vira uma pendência visível em Financeiro >
-- Cobranças, e o dono/diretoria dá baixa manual de lá quando o dinheiro
-- realmente entrar (mesmo botão "Dar baixa da diária" que já existia,
-- agora a única forma de criar/remover a linha em diarista_pagamentos).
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
begin
  if p_status not in ('confirmou', 'confirmado', 'desistiu') then
    raise exception 'status inválido';
  end if;

  select pelada_id into v_pelada_id from events where id = p_event_id;
  if v_pelada_id is null then raise exception 'pelada não encontrada'; end if;
  if not is_pelada_organizer(v_pelada_id) then raise exception 'sem permissão'; end if;

  select tier into v_tier from members where id = p_member_id and pelada_id = v_pelada_id;
  if v_tier is null then raise exception 'jogador não pertence a esta pelada'; end if;

  insert into event_participants (event_id, member_id, status, confirmou_em, saida_motivo)
  values (
    p_event_id,
    p_member_id,
    p_status,
    case when p_status = 'desistiu' then null else now() end,
    case when p_status = 'desistiu' then p_motivo else null end
  )
  on conflict (event_id, member_id) do update set
    status = excluded.status,
    confirmou_em = case
      when p_status = 'desistiu' then null
      else coalesce(event_participants.confirmou_em, now())
    end,
    saida_motivo = case when p_status = 'desistiu' then p_motivo else null end;
end;
$$;

revoke all on function set_participant_status(uuid, uuid, text, text) from public;
revoke execute on function set_participant_status(uuid, uuid, text, text) from anon;
grant execute on function set_participant_status(uuid, uuid, text, text) to authenticated;
