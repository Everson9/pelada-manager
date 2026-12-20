-- Nothing tracked "when did this member become a mensalista" — so a
-- brand-new mensalista (promoted mid-cycle, after this month's vencimento
-- day already passed) immediately read as "em atraso"/pendente for months
-- before they were even a mensalista. Track the transition date and gate
-- every "owes this month" calculation on it (client-side, in financeiro.tsx).
alter table members add column if not exists mensalista_desde date;

create or replace function set_member_tier(p_pelada_id uuid, p_member_id uuid, p_tier text)
returns void language plpgsql security definer set search_path = public as $$
declare
  v_event_id uuid;
  v_current_tier text;
begin
  if p_tier not in ('mensalista','diarista') then raise exception 'tier inválido'; end if;
  if not is_pelada_organizer(p_pelada_id) then raise exception 'sem permissão'; end if;

  select tier into v_current_tier from members where id = p_member_id and pelada_id = p_pelada_id;

  -- Only stamped on an actual diarista->mensalista transition — re-saving
  -- an already-mensalista member (or demoting/promoting back later) doesn't
  -- reset it, so their real start date survives a brief tier flip-flop.
  update members
     set tier = p_tier,
         mensalista_desde = case
           when p_tier = 'mensalista' and coalesce(v_current_tier, '') <> 'mensalista'
             then current_date
           else mensalista_desde
         end
   where id = p_member_id and pelada_id = p_pelada_id;

  if p_tier = 'mensalista' then
    for v_event_id in select id from events where pelada_id = p_pelada_id and status = 'aberta'
    loop
      perform mensalista_try_promote(v_event_id);
    end loop;
  end if;
end;
$$;
