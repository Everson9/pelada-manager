-- /admin ganha "resolver" e "respondido"; o painel passa a contar só o que está aberto.
--
-- Hoje o painel-cockpit conta erro e feedback em bruto: o número nunca desce,
-- então ele para de significar "o que falta olhar" e vira só "o que já
-- aconteceu". Alerta e e-mail já sabem encolher (`platform_alerts.resolved_at`);
-- erro e feedback não tinham onde marcar.
--
-- Duas colunas e dois botões. `app_errors.resolved_at` e
-- `feedback_responses.answered_at`, ambas nulas por padrão — aditivas, nada
-- que já existe muda de significado.
--
-- Decisão de forma, e ela importa: a lista de erros é agrupada por
-- (source, message), então "resolver" carimba o GRUPO inteiro. Se o mesmo erro
-- acontecer de novo depois disso, a linha nova nasce com `resolved_at` nulo e o
-- grupo REAPARECE na lista. É o comportamento certo: resolvido é um fato sobre
-- as ocorrências que eu já vi, não uma promessa sobre o futuro.

alter table app_errors
  add column if not exists resolved_at timestamptz;

alter table feedback_responses
  add column if not exists answered_at timestamptz;

-- A lista filtra por "aberto" em toda página; sem índice parcial isso vira
-- scan em `app_errors` a cada abertura do /admin.
create index if not exists app_errors_abertos_idx
  on app_errors (occurred_at desc) where resolved_at is null;

create index if not exists feedback_responses_abertos_idx
  on feedback_responses (created_at desc) where answered_at is null;

-- ---------------------------------------------------------------------------
-- Marcar / desmarcar.
--
-- Os dois aceitam desfazer (`p_resolvido`/`p_respondido` false). Marcar por
-- engano é barato de fazer e caro de reverter se só houver caminho de ida —
-- e não ter volta é o que ensina o dono a não usar o botão.

create or replace function admin_resolve_error_group(
  p_source text,
  p_message text,
  p_resolvido boolean default true
)
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare
  v_afetados integer;
begin
  if not is_platform_admin() then raise exception 'sem permissão'; end if;
  if p_source is null or p_message is null then raise exception 'erro não identificado'; end if;

  update app_errors
     set resolved_at = case when p_resolvido then now() else null end
   where source = p_source
     and message = p_message
     and (resolved_at is null) = p_resolvido;

  get diagnostics v_afetados = row_count;
  return v_afetados;
end;
$$;

create or replace function admin_mark_feedback_answered(
  p_id uuid,
  p_respondido boolean default true
)
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare
  v_afetados integer;
begin
  if not is_platform_admin() then raise exception 'sem permissão'; end if;
  if p_id is null then raise exception 'feedback não identificado'; end if;

  update feedback_responses
     set answered_at = case when p_respondido then now() else null end
   where id = p_id;

  get diagnostics v_afetados = row_count;
  return v_afetados;
end;
$$;

-- ---------------------------------------------------------------------------
-- As listas passam a mostrar só o que está aberto, com um chip pra ver o resto.
--
-- Postgres não deixa CREATE OR REPLACE mudar as colunas de RETURNS TABLE —
-- precisa dropar antes, e DROP não preserva grants. Reaplicados no fim.

drop function if exists admin_get_recent_errors(integer, integer, text, timestamptz);

create function admin_get_recent_errors(
  p_limit integer default 20,
  p_offset integer default 0,
  p_source text default null,
  p_since timestamptz default null,
  -- null/false = só os abertos (o padrão, e o que o painel conta);
  -- true = só os já resolvidos.
  p_resolvidos boolean default null
)
returns table (
  source text,
  message text,
  occurrences bigint,
  last_occurred_at timestamptz,
  resolved_at timestamptz,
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
    select
      e.source as src,
      e.message as msg,
      count(*) as ocorrencias,
      max(e.occurred_at) as ultima,
      max(e.resolved_at) as resolvido_em
    from app_errors e
    where (p_source is null or e.source = p_source)
      and (p_since is null or e.occurred_at >= p_since)
      and (case when coalesce(p_resolvidos, false) then e.resolved_at is not null
                else e.resolved_at is null end)
    group by e.source, e.message
  ),
  -- O total é de GRUPOS (source+message), não de linhas de app_errors: é o
  -- que a lista pagina, então é o que o rodapé precisa contar.
  contagem as (select count(*) as total from agrupados)
  select a.src, a.msg, a.ocorrencias, a.ultima, a.resolvido_em, c.total
  from agrupados a cross join contagem c
  order by a.ocorrencias desc, a.ultima desc
  limit p_limit offset p_offset;
end;
$$;

drop function if exists admin_get_feedback_comments(integer, integer, text, text);

create function admin_get_feedback_comments(
  p_limit integer default 20,
  p_offset integer default 0,
  p_feature_key text default null,
  p_sentiment text default null,
  p_respondidos boolean default null
)
returns table (
  id uuid,
  feature_key text,
  sentiment text,
  comment text,
  route text,
  app_version text,
  platform text,
  created_at timestamptz,
  answered_at timestamptz,
  total_count bigint
)
language plpgsql
security definer
stable
set search_path = public
as $$
begin
  if not is_platform_admin() then raise exception 'sem permissão'; end if;
  if p_limit is null or p_limit < 1 or p_limit > 100 then raise exception 'limite inválido'; end if;
  if p_offset is null or p_offset < 0 then raise exception 'offset inválido'; end if;

  return query
  with filtrado as (
    select f.id, f.feature_key, f.sentiment, f.comment, f.route,
           f.app_version, f.platform, f.created_at, f.answered_at
    from feedback_responses f
    where (p_feature_key is null or f.feature_key = p_feature_key)
      and (p_sentiment is null or f.sentiment = p_sentiment)
      and (case when coalesce(p_respondidos, false) then f.answered_at is not null
                else f.answered_at is null end)
  ),
  contagem as (select count(*) as total from filtrado)
  select f.id, f.feature_key, f.sentiment, f.comment, f.route,
         f.app_version, f.platform, f.created_at, f.answered_at, c.total
  from filtrado f cross join contagem c
  order by f.created_at desc
  limit p_limit offset p_offset;
end;
$$;

-- ---------------------------------------------------------------------------
-- O número que o painel-cockpit lê. Uma chamada só, contando ABERTOS — é a
-- diferença entre um painel que encolhe quando o dono trabalha e um contador
-- de histórico que nunca desce.
create or replace function admin_get_open_counts()
returns table (
  erros_abertos bigint,
  feedbacks_abertos bigint,
  alertas_abertos bigint
)
language plpgsql
security definer
stable
set search_path = public
as $$
begin
  if not is_platform_admin() then raise exception 'sem permissão'; end if;
  return query
    select
      (select count(*) from (select distinct source, message from app_errors where resolved_at is null) g),
      (select count(*) from feedback_responses where answered_at is null),
      (select count(*) from platform_alerts where resolved_at is null);
end;
$$;

-- ---------------------------------------------------------------------------
-- Privilégios: nenhuma função nova fica com PUBLIC/anon (auditoria de 08-12).
revoke all on function admin_get_recent_errors(integer, integer, text, timestamptz, boolean) from public;
revoke all on function admin_get_feedback_comments(integer, integer, text, text, boolean) from public;
revoke all on function admin_resolve_error_group(text, text, boolean) from public;
revoke all on function admin_mark_feedback_answered(uuid, boolean) from public;
revoke all on function admin_get_open_counts() from public;
revoke execute on function admin_get_recent_errors(integer, integer, text, timestamptz, boolean) from anon;
revoke execute on function admin_get_feedback_comments(integer, integer, text, text, boolean) from anon;
revoke execute on function admin_resolve_error_group(text, text, boolean) from anon;
revoke execute on function admin_mark_feedback_answered(uuid, boolean) from anon;
revoke execute on function admin_get_open_counts() from anon;
grant execute on function admin_get_recent_errors(integer, integer, text, timestamptz, boolean) to authenticated;
grant execute on function admin_get_feedback_comments(integer, integer, text, text, boolean) to authenticated;
grant execute on function admin_resolve_error_group(text, text, boolean) to authenticated;
grant execute on function admin_mark_feedback_answered(uuid, boolean) to authenticated;
grant execute on function admin_get_open_counts() to authenticated;
