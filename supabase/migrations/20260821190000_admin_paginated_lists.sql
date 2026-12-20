-- Listas do /admin deixam de crescer sem limite.
--
-- Motivo (observado pelo dono em 2026-08-21): `admin_get_recent_errors` trazia
-- 50 linhas fixas e `admin_get_subscription_details` **não tinha limite
-- nenhum** — uma linha por assinatura, direto num ScrollView. Com o volume de
-- hoje nada quebra; é por isso que dá pra arrumar agora barato. Uma lista de
-- 200 itens sem filtro também não responde a pergunta que ela existe pra
-- responder ("o que está quebrando mais", "quem é este cliente").
--
-- As duas passam a aceitar `p_limit`/`p_offset` e a devolver `total_count` na
-- própria linha, pra UI renderizar "página 2 de 7" sem uma segunda chamada.
--
-- Postgres não deixa CREATE OR REPLACE mudar as colunas de RETURNS TABLE —
-- precisa dropar antes, e DROP não preserva grants (a lição já está registrada
-- em 20260820040000). Os grants são reaplicados no fim.
-- Spec: .specs/features/admin-listas-paginadas/spec.md

drop function if exists admin_get_recent_errors(integer);

-- p_source e p_since respondem "o que está quebrando, e desde quando". Ambos
-- opcionais: null = sem filtro, que preserva o comportamento anterior.
create function admin_get_recent_errors(
  p_limit integer default 20,
  p_offset integer default 0,
  p_source text default null,
  p_since timestamptz default null
)
returns table (
  source text,
  message text,
  occurrences bigint,
  last_occurred_at timestamptz,
  total_count bigint
)
language plpgsql
security definer
stable
set search_path = public
as $$
begin
  if not is_platform_admin() then raise exception 'sem permissão'; end if;
  if p_limit is null or p_limit < 1 or p_limit > 100 then
    raise exception 'limite inválido';
  end if;
  if p_offset is null or p_offset < 0 then
    raise exception 'offset inválido';
  end if;

  return query
  with agrupados as (
    select e.source as src, e.message as msg, count(*) as ocorrencias, max(e.occurred_at) as ultima
    from app_errors e
    where (p_source is null or e.source = p_source)
      and (p_since is null or e.occurred_at >= p_since)
    group by e.source, e.message
  ),
  -- O total é de GRUPOS (source+message), não de linhas de app_errors: é o
  -- que a lista pagina, então é o que o rodapé precisa contar.
  contagem as (select count(*) as total from agrupados)
  select a.src, a.msg, a.ocorrencias, a.ultima, c.total
  from agrupados a cross join contagem c
  order by a.ocorrencias desc, a.ultima desc
  limit p_limit offset p_offset;
end;
$$;

-- Alimenta o seletor de origem sem que a UI precise varrer a lista inteira
-- (que é justamente o que a paginação passou a impedir).
create or replace function admin_get_error_sources()
returns table (source text)
language plpgsql
security definer
stable
set search_path = public
as $$
begin
  if not is_platform_admin() then raise exception 'sem permissão'; end if;
  return query select distinct e.source from app_errors e order by 1;
end;
$$;

drop function if exists admin_get_subscription_details();

-- p_search casa com o rótulo (nome da pelada ou e-mail do membro), que é como
-- o admin procura na prática: ele tem o nome de quem reclamou, não o uuid.
create function admin_get_subscription_details(
  p_limit integer default 20,
  p_offset integer default 0,
  p_search text default null,
  p_status text default null,
  p_scope text default null
)
returns table (
  scope text,
  scope_id uuid,
  status text,
  provider text,
  is_comp boolean,
  label text,
  current_period_end timestamptz,
  last_asaas_payment_id text,
  last_payment_value_cents integer,
  last_payment_status text,
  last_payment_date date,
  total_count bigint
)
language plpgsql
security definer
stable
set search_path = public, auth
as $$
begin
  if not is_platform_admin() then raise exception 'sem permissão'; end if;
  if p_limit is null or p_limit < 1 or p_limit > 100 then
    raise exception 'limite inválido';
  end if;
  if p_offset is null or p_offset < 0 then
    raise exception 'offset inválido';
  end if;

  return query
  with base as (
    select
      s.scope as sc,
      s.scope_id as sid,
      s.status as st,
      s.provider as pv,
      s.is_comp as comp,
      coalesce(p.name, u.email, 'pelada/membro removido') as rotulo,
      s.current_period_end as fim,
      lp.asaas_payment_id as pay_id,
      case when lp.value is not null then round(lp.value * 100)::int else null end as pay_cents,
      lp.status as pay_status,
      lp.payment_date as pay_date
    from subscriptions s
    left join peladas p on s.scope = 'pelada' and p.id = s.scope_id
    left join auth.users u on s.scope = 'member' and u.id = s.scope_id
    left join lateral (
      select sp.asaas_payment_id, sp.value, sp.status, sp.payment_date
      from subscription_payments sp
      where sp.scope = s.scope and sp.scope_id = s.scope_id
        and sp.status in ('CONFIRMED', 'RECEIVED')
      order by sp.payment_date desc nulls last
      limit 1
    ) lp on s.provider = 'asaas'
  ),
  filtrado as (
    select * from base
    where (p_status is null or st = p_status)
      and (p_scope is null or sc = p_scope)
      and (p_search is null or btrim(p_search) = '' or rotulo ilike '%' || btrim(p_search) || '%')
  ),
  contagem as (select count(*) as total from filtrado)
  select f.sc, f.sid, f.st, f.pv, f.comp, f.rotulo, f.fim,
         f.pay_id, f.pay_cents, f.pay_status, f.pay_date, c.total
  from filtrado f cross join contagem c
  order by f.comp asc, f.sc, f.st, f.rotulo
  limit p_limit offset p_offset;
end;
$$;

revoke all on function admin_get_recent_errors(integer, integer, text, timestamptz) from public;
revoke all on function admin_get_error_sources() from public;
revoke all on function admin_get_subscription_details(integer, integer, text, text, text) from public;
revoke execute on function admin_get_recent_errors(integer, integer, text, timestamptz) from anon;
revoke execute on function admin_get_error_sources() from anon;
revoke execute on function admin_get_subscription_details(integer, integer, text, text, text) from anon;
grant execute on function admin_get_recent_errors(integer, integer, text, timestamptz) to authenticated;
grant execute on function admin_get_error_sources() to authenticated;
grant execute on function admin_get_subscription_details(integer, integer, text, text, text) to authenticated;
