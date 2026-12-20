-- A curva que a série temporal passou a permitir.
--
-- `admin_get_platform_usage` responde "quanto está AGORA" — uma linha por
-- métrica, a mais recente. É o que os cartões do /admin mostram, e continua
-- sendo. O que faltava era a pergunta que o dono de fato tem: *sobe durante a
-- pelada?* Para isso é preciso ver várias leituras lado a lado, e é o que
-- `platform_runtime_samples` guarda desde 20260827280000.
--
-- A CPU não é lida, é calculada: os contadores do host são cumulativos, então
-- o uso entre duas amostras é 1 menos a fração do tempo em que o processador
-- ficou ocioso. `lag` dá a amostra anterior; a primeira linha da janela sai
-- com CPU nula, porque não há com o que compará-la.
create or replace function public.admin_get_runtime_curve(p_horas integer default 24)
returns table(collected_at timestamptz, cpu_percent numeric, memory_percent numeric)
language plpgsql
stable security definer
set search_path to 'public'
as $function$
begin
  if not is_platform_admin() then raise exception 'sem permissão'; end if;

  return query
    with amostras as (
      select s.collected_at,
             s.total_seconds,
             s.idle_seconds,
             s.memory_percent,
             lag(s.total_seconds) over (order by s.collected_at) as total_anterior,
             lag(s.idle_seconds) over (order by s.collected_at) as idle_anterior
        from platform_runtime_samples s
       where s.provider = 'supabase'
         and s.metric = 'database_cpu_counters'
         and s.collected_at > now() - make_interval(hours => greatest(1, least(p_horas, 168))))
    select a.collected_at,
           case
             when a.total_anterior is null then null
             when a.total_seconds - a.total_anterior <= 0 then null
             else round(
               greatest(0, least(100,
                 (1 - (a.idle_seconds - a.idle_anterior) / (a.total_seconds - a.total_anterior)) * 100
               )), 2)
           end as cpu_percent,
           round(a.memory_percent, 2) as memory_percent
      from amostras a
     order by a.collected_at desc;
end;
$function$;

grant execute on function public.admin_get_runtime_curve(integer) to authenticated;
