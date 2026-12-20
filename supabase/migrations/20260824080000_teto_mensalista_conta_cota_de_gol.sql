-- `mensalista_effective_limit` contava goleiro contra a capacidade de LINHA.
--
-- Com o limite de mensalista desligado, o teto de mensalistas garantidos é a
-- capacidade da rodada. A contagem de quem já ocupou (`v_taken`, em
-- `set_my_status`) inclui os mensalistas goleiros, mas desde
-- `20260824000000_capacidade_goleiros.sql` a `capacidade` já não os comporta:
-- ela virou capacidade de linha sempre que a rodada tem cota de gol.
--
-- Resultado, numa pelada com capacidade 25 e cota de gol 3: os 3 goleiros
-- mensalistas comem 3 lugares do teto de linha, e o 26º mensalista cai na fila
-- com 3 vagas de linha ainda livres. Diferente dos outros defeitos desta
-- família — que erravam só o texto na tela —, este decide QUEM FICA COM VAGA.
--
-- Quarto caso da mesma origem hoje, junto com o cabeçalho "4/3" (351b8a8), o
-- rótulo de capacidade (0a29ed6) e a notificação "27/25" (2036f65): a separação
-- da cota mudou o significado de `capacidade` e as contagens antigas ficaram.
--
-- O teto passa a ser o total que o organizador combina com a quadra, linha +
-- gol, que é contra o que a contagem de ocupados de fato se compara. Sem cota
-- de gol nada muda: `coalesce(...)` devolve a capacidade de sempre.
create or replace function public.mensalista_effective_limit(p_pelada_id uuid, p_event_id uuid)
returns integer
language plpgsql
security definer
set search_path to 'public'
as $function$
declare
  v_mode boolean;
  v_limit_enabled boolean;
  v_mens_limit int;
  v_diarista_limit int;
  v_diarista_taken int;
  v_capacidade int;
  v_cap_gol int;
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

  select capacidade, capacidade_goleiros into v_capacidade, v_cap_gol
    from events where id = p_event_id;
  if v_capacidade is null then
    return null; -- sem limite, como antes
  end if;
  return v_capacidade + coalesce(v_cap_gol, 0);
end;
$function$;
