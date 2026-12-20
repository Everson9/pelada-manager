-- mensalista_effective_limit devolvia 0 quando o modo de limites separados
-- estava ligado mas mensalista_limit nunca foi preenchido. Na prática isso
-- zerava as vagas de mensalista: todo mensalista virava 'confirmou' (espera)
-- e nenhum recebia posição na lista, o que aparece pro usuário como "a
-- contagem parou". Limite não preenchido significa "sem limite" (mesma regra
-- de capacidade em todo o resto do app); só um 0 explícito quer dizer que
-- ninguém cabe. O cliente (src/lib/confirmation.ts) usa exatamente esta
-- regra — as duas precisam continuar iguais.
create or replace function mensalista_effective_limit(p_pelada_id uuid, p_event_id uuid)
-- Atributos idênticos aos da função original (volatile/security definer/
-- search_path fixo) — só o corpo muda.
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
      return null; -- sem limite (antes: 0, que zerava as vagas de mensalista)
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
