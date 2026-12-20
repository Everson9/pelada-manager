-- Reverte 20260815010000. Aquela migration passou a tratar mensalista_limit
-- nulo como "sem limite", mas isso contraria uma decisão explícita da spec
-- (.specs/features/mensalista/design.md, "Limit 0/unset with mode on":
-- limite nulo/0 com o modo ligado significa ZERO vagas de mensalista, por
-- exigência do produto), coberta por teste em src/lib/confirmation.test.ts.
-- Volta ao comportamento documentado para o banco não divergir do cliente.
create or replace function mensalista_effective_limit(p_pelada_id uuid, p_event_id uuid)
returns int language plpgsql security definer set search_path = public as $$
declare
  v_mode boolean;
  v_limit_enabled boolean;
  v_mens_limit int;
  v_diarista_limit int;
  v_diarista_taken int;
  v_capacidade int;
begin
  select mensalista_mode, mensalista_limit_enabled, mensalista_limit, diarista_limit
    into v_mode, v_limit_enabled, v_mens_limit, v_diarista_limit
    from peladas where id = p_pelada_id;

  if not v_mode then
    return null;
  end if;

  if v_limit_enabled then
    if v_mens_limit is null then
      return 0;
    end if;
    if v_diarista_limit is null then
      return v_mens_limit;
    end if;
    select count(*) into v_diarista_taken
      from event_participants ep join members m on m.id = ep.member_id
      where ep.event_id = p_event_id and m.tier = 'diarista'
        and ep.status in ('confirmou', 'confirmado') and not m.bloqueado;
    return v_mens_limit + greatest(0, v_diarista_limit - v_diarista_taken);
  end if;

  select capacidade into v_capacidade from events where id = p_event_id;
  return v_capacidade; -- null = sem limite
end;
$$;
