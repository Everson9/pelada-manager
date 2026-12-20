-- `app_errors` passa a CONTAR em vez de repetir.
--
-- Spec: `.specs/features/app-errors-com-teto/spec.md` (APE-01 a APE-04).
--
-- `reportError` gravava uma linha por chamada, sem nenhuma trava, na base de
-- produção. O atacante mais provável não é atacante nenhum: é um laço de
-- render do próprio app, que chama `reportError` a cada frame. Já aconteceu
-- aqui (o crash do `unhandledrejection`, 08-12).
--
-- As duas saídas óbvias eram ruins, e é por isso que isto virou spec em vez de
-- remendo: descartar o excedente em silêncio repete o defeito do teto de
-- chegada — some informação sem dizer que sumiu — e deduplicar numa janela
-- estraga a contagem de ocorrências, que é justamente como o /admin ORDENA a
-- lista ("o que está quebrando mais").
--
-- A saída boa é mudar a forma do registro: uma linha por GRUPO, com contador.
-- A lista do /admin já agrupa por (source, message) e já mostra `N×`; ela nunca
-- quis as linhas cruas. Rajada de mil vira uma linha com `occurrences = 1000`,
-- e **nada se perde** — que é a diferença entre agregar e limitar.
--
-- Decisão de forma que vale registrar: o cliente NÃO muda. Um `insert` comum
-- continua sendo a interface, e um gatilho `before insert` desvia pro update
-- quando o grupo já existe. Se a dedupe morasse no cliente (`upsert` com
-- `onConflict`), todo aparelho com a versão antiga passaria a bater no índice
-- único e teria o relatório recusado — e `reportError` engole erro de
-- propósito, então esses relatórios sumiriam calados. Regra no banco vale pras
-- três portas de uma vez.

-- ---------------------------------------------------------------------------
-- APE-01 — contador e data de nascimento do grupo.
--
-- `occurred_at` passa a significar a ÚLTIMA vez, que é o que a lista já mostra
-- ("última vez: ..."). `first_occurred_at` guarda a primeira.
alter table app_errors
  add column if not exists occurrences integer not null default 1;

alter table app_errors
  add column if not exists first_occurred_at timestamptz;

update app_errors set first_occurred_at = occurred_at where first_occurred_at is null;

-- ---------------------------------------------------------------------------
-- Colapsa o histórico. Volume baixo (38 linhas em 9 grupos em 27/08), nada a
-- preservar além da contagem e do primeiro `stack`.
--
-- O sobrevivente é escolhido ANTES de qualquer update, numa tabela temporária,
-- e o delete apaga por `id`. A primeira versão disto escolhia o sobrevivente
-- pelo `occurred_at` no próprio delete — e o update logo acima já tinha posto
-- nele o `occurred_at` do ÚLTIMO evento do grupo, então o delete apagaria
-- justamente a linha que era pra ficar. Escolher por um campo que a própria
-- migration reescreve é armadilha; escolher por `id` congelado, não.
create temp table _app_errors_sobreviventes as
select distinct on (coalesce(user_id, '00000000-0000-0000-0000-000000000000'::uuid), source, message)
  id,
  coalesce(user_id, '00000000-0000-0000-0000-000000000000'::uuid) as chave_user,
  source,
  message
from app_errors
order by
  coalesce(user_id, '00000000-0000-0000-0000-000000000000'::uuid),
  source,
  message,
  occurred_at asc,
  id asc;

-- `stack` e `context` que interessam são os da primeira vez: guardar o de cada
-- ocorrência era o único ganho real de ter mil linhas, e o da primeira basta
-- pra diagnosticar.
with agrupado as (
  select
    coalesce(user_id, '00000000-0000-0000-0000-000000000000'::uuid) as chave_user,
    source,
    message,
    count(*)         as quantos,
    min(occurred_at) as primeiro,
    max(occurred_at) as ultimo
  from app_errors
  group by 1, 2, 3
)
update app_errors e
   set occurrences       = a.quantos,
       first_occurred_at = a.primeiro,
       occurred_at       = a.ultimo
  from _app_errors_sobreviventes s
  join agrupado a
    on a.chave_user = s.chave_user and a.source = s.source and a.message = s.message
 where e.id = s.id;

delete from app_errors
 where id not in (select id from _app_errors_sobreviventes);

drop table _app_errors_sobreviventes;

alter table app_errors
  alter column first_occurred_at set not null,
  alter column first_occurred_at set default now();

-- Rede contra corrida: o gatilho abaixo já desvia o caminho comum, mas duas
-- escritas simultâneas do mesmo grupo poderiam passar juntas pela checagem.
create unique index if not exists app_errors_grupo_idx
  on app_errors (coalesce(user_id, '00000000-0000-0000-0000-000000000000'::uuid), source, message);

-- ---------------------------------------------------------------------------
-- O gatilho: repetição vira contagem.
--
-- APE-04, e é o ponto mais fácil de errar da mudança inteira: quando um grupo
-- JÁ RESOLVIDO acontece de novo, `resolved_at` tem que voltar a ser nulo.
-- Sem isso o grupo cresceria na contagem sem reaparecer na lista de abertos —
-- ou seja, o erro voltaria e o /admin continuaria dizendo que está resolvido.
create or replace function trg_app_errors_conta_em_vez_de_repetir()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_chave uuid := coalesce(new.user_id, '00000000-0000-0000-0000-000000000000'::uuid);
  v_existente uuid;
  v_grupos_na_hora int;
  c_teto_grupos constant int := 200;
begin
  select id into v_existente
    from app_errors
   where coalesce(user_id, '00000000-0000-0000-0000-000000000000'::uuid) = v_chave
     and source = new.source
     and message = new.message
   limit 1;

  if v_existente is not null then
    update app_errors
       set occurrences = occurrences + 1,
           occurred_at = greatest(occurred_at, coalesce(new.occurred_at, now())),
           -- Erro resolvido que volta a acontecer REABRE. Ver APE-04.
           resolved_at = null,
           -- Dizer "esse erro é da pelada X" quando ele é de cinco peladas é
           -- pior do que não dizer.
           pelada_id = case when pelada_id is distinct from new.pelada_id then null else pelada_id end
     where id = v_existente;
    -- Pula o insert: a linha do grupo já existe e acabou de ser atualizada.
    return null;
  end if;

  -- APE-03 — teto de GRUPOS distintos por conta por hora. Com a agregação, o
  -- volume só cresce se cada ocorrência inventar uma mensagem diferente (um
  -- timestamp dentro do texto, por exemplo). 200 não atrapalha ninguém real.
  --
  -- A própria linha do teto não passa por esta checagem, senão o corte se
  -- cortaria — e ela se agrega pelo caminho de cima, virando um contador de
  -- quantos relatórios foram descartados.
  if new.source <> 'app_errors_teto' then
    select count(*) into v_grupos_na_hora
      from app_errors
     where coalesce(user_id, '00000000-0000-0000-0000-000000000000'::uuid) = v_chave
       and first_occurred_at > now() - interval '1 hour';

    if v_grupos_na_hora >= c_teto_grupos then
      -- Sumiço tem que aparecer: o corte vira registro, com contador próprio.
      insert into app_errors (source, message, platform, user_id, pelada_id, context)
      values (
        'app_errors_teto',
        'Relatorios de erro descartados: a conta passou de ' || c_teto_grupos || ' grupos distintos numa hora.',
        'database',
        new.user_id,
        new.pelada_id,
        jsonb_build_object('teto', c_teto_grupos, 'source_descartado', new.source)
      );
      return null;
    end if;
  end if;

  new.first_occurred_at := coalesce(new.first_occurred_at, new.occurred_at, now());
  return new;
end;
$$;

drop trigger if exists app_errors_conta_em_vez_de_repetir on app_errors;
create trigger app_errors_conta_em_vez_de_repetir
  before insert on app_errors
  for each row execute function trg_app_errors_conta_em_vez_de_repetir();

-- ---------------------------------------------------------------------------
-- A lista do /admin passa a SOMAR o contador em vez de contar linhas.
--
-- Sem isto, todo grupo apareceria como "1×" no dia seguinte à migration — o
-- número que ordena a lista viraria constante, e a lista pararia de responder
-- a pergunta que ela existe pra responder.
drop function if exists admin_get_recent_errors(integer, integer, text, timestamptz, boolean);

create function admin_get_recent_errors(
  p_limit integer default 20,
  p_offset integer default 0,
  p_source text default null,
  p_since timestamptz default null,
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
      sum(e.occurrences)::bigint as ocorrencias,
      max(e.occurred_at) as ultima,
      max(e.resolved_at) as resolvido_em
    from app_errors e
    where (p_source is null or e.source = p_source)
      and (p_since is null or e.occurred_at >= p_since)
      and (case when coalesce(p_resolvidos, false) then e.resolved_at is not null
                else e.resolved_at is null end)
    group by e.source, e.message
  ),
  contagem as (select count(*) as total from agrupados)
  select a.src, a.msg, a.ocorrencias, a.ultima, a.resolvido_em, c.total
  from agrupados a cross join contagem c
  order by a.ocorrencias desc, a.ultima desc
  limit p_limit offset p_offset;
end;
$$;

revoke all on function admin_get_recent_errors(integer, integer, text, timestamptz, boolean) from public;
revoke execute on function admin_get_recent_errors(integer, integer, text, timestamptz, boolean) from anon;
grant execute on function admin_get_recent_errors(integer, integer, text, timestamptz, boolean) to authenticated;
