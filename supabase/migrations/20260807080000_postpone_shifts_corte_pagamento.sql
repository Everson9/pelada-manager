-- postpone_event only moved date/hora, leaving corte_pagamento pointing at
-- "day before the OLD date" — found while testing the confirmation-deadline
-- feature: adiar uma rodada com corte já marcado deixava o prazo desalinhado
-- da nova data (podia até cair no passado, tirando a prioridade de todo
-- mensalista sem ninguém perceber). Preserva o horário do corte, só move a
-- data pra "dia anterior" da NOVA data — mesma regra do OpenPeladaModal.
create or replace function postpone_event(p_event_id uuid, p_new_date text, p_new_hora text default null)
returns void language plpgsql security definer set search_path = public as $$
declare
  v_pelada_id uuid;
begin
  select pelada_id into v_pelada_id from events where id = p_event_id;
  if v_pelada_id is null then raise exception 'rodada não encontrada'; end if;
  if not is_pelada_organizer(v_pelada_id) then raise exception 'sem permissão'; end if;

  update events
     set date = p_new_date,
         hora = coalesce(p_new_hora, hora),
         corte_pagamento = case when corte_pagamento is not null then
           timezone(
             'America/Recife',
             (to_date(p_new_date, 'DD/MM/YYYY') - 1) + timezone('America/Recife', corte_pagamento)::time
           )
         else corte_pagamento end
   where id = p_event_id;
end;
$$;

revoke all on function postpone_event(uuid, text, text) from public;
revoke execute on function postpone_event(uuid, text, text) from anon;
grant execute on function postpone_event(uuid, text, text) to authenticated;
