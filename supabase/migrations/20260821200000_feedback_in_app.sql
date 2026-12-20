-- Feedback in-app: coleta ancorada em evento concreto.
-- Spec: .specs/features/feedback-in-app/spec.md · Design: design.md
--
-- Domínio satélite: estas tabelas são escritas por chamada direta, FORA de
-- `pushState`. Nenhuma coluna daqui entra no motor de sync — foi ele que
-- causou os incidentes de 08-12 e 08-15, e toda entidade nova que entra
-- amplia aquela superfície. Mesmo princípio já fixado no design de
-- clipes-multicamera.

-- ---------------------------------------------------------------------------
-- 1. As respostas
create table public.feedback_responses (
  id uuid primary key default gen_random_uuid(),
  -- NULLABLE DE PROPÓSITO, e não é descuido. Apagar a conta precisa
  -- DESVINCULAR o feedback (é o que a Política de Privacidade vai dizer), o
  -- que exige `on delete set null`. Em 2026-08-21 foi achado em produção que
  -- `diarista_pagamentos.member_id` era `not null` COM `on delete set null` —
  -- as duas regras se anulam e a transação inteira abortava, quebrando "dar
  -- baixa em convidado" (corrigido em 20260821110000). Não pôr `not null`
  -- aqui depois.
  user_id uuid references auth.users(id) on delete set null default auth.uid(),
  feature_key text not null,
  sentiment text not null check (sentiment in ('positivo', 'negativo')),
  comment text check (comment is null or length(comment) <= 2000),
  route text,
  pelada_id uuid references public.peladas(id) on delete set null,
  role text,
  app_version text,
  runtime_id text,
  platform text check (platform is null or platform in ('web', 'native')),
  -- Dois tempos: `collected_at` é o instante em que o usuário respondeu (vem
  -- do cliente) e `created_at` é o instante em que a linha chegou. Se um OTA
  -- entrar entre a coleta e o envio, `app_version`/`runtime_id` continuam
  -- sendo os da COLETA, como manda o Edge Case da spec.
  collected_at timestamptz not null,
  created_at timestamptz not null default now()
);

create index feedback_responses_feature_idx on public.feedback_responses (feature_key, created_at desc);
create index feedback_responses_created_idx on public.feedback_responses (created_at desc);

alter table public.feedback_responses enable row level security;

-- Insert do próprio, e SÓ insert. Comentário de usuário não é conteúdo
-- público: nem para quem divide pelada com ele. Leitura existe apenas pelas
-- RPCs de admin, mais abaixo.
create policy "authenticated users write own feedback" on public.feedback_responses
  for insert to authenticated
  with check (user_id = auth.uid());

-- ---------------------------------------------------------------------------
-- 2. O orçamento de interrupção
--
-- Mora no servidor, não no aparelho. Em `AsyncStorage` a mesma pessoa seria
-- perguntada uma vez no APK e outra no PWA, e o "não quero mais" valeria só no
-- aparelho onde foi apertado — que é exatamente a promessa que não pode ser
-- quebrada.
create table public.feedback_prompt_state (
  user_id uuid primary key references auth.users(id) on delete cascade,
  next_eligible_at timestamptz not null default now(),
  consecutive_dismissals smallint not null default 0,
  opted_out boolean not null default false,
  asked_keys text[] not null default '{}',
  last_prompted_at timestamptz,
  updated_at timestamptz not null default now()
);

alter table public.feedback_prompt_state enable row level security;

create policy "users read own prompt state" on public.feedback_prompt_state
  for select to authenticated using (user_id = auth.uid());
create policy "users create own prompt state" on public.feedback_prompt_state
  for insert to authenticated with check (user_id = auth.uid());
create policy "users update own prompt state" on public.feedback_prompt_state
  for update to authenticated using (user_id = auth.uid()) with check (user_id = auth.uid());
-- Sem policy de delete de propósito: apagar a linha zeraria o opt-out, que é
-- justamente o estado que precisa sobreviver.

-- ---------------------------------------------------------------------------
-- 3. O backoff é calculado no SERVIDOR
--
-- Se o cliente escrevesse `next_eligible_at` livremente, ele poderia escrever
-- o número que quisesse — e um bug de cliente viraria "perguntar todo dia".
-- Mesmo princípio do REQ-3 de sync-conflitos: quando o valor decide
-- comportamento, quem calcula é o servidor.
create or replace function feedback_mark_prompted(p_feature_key text)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  if auth.uid() is null then raise exception 'sem sessão'; end if;
  if p_feature_key is null or btrim(p_feature_key) = '' then raise exception 'chave inválida'; end if;

  insert into feedback_prompt_state (user_id, last_prompted_at, asked_keys, updated_at)
  values (auth.uid(), now(), array[p_feature_key], now())
  on conflict (user_id) do update set
    last_prompted_at = now(),
    asked_keys = (
      select array(select distinct unnest(feedback_prompt_state.asked_keys || array[p_feature_key]))
    ),
    updated_at = now();
end;
$$;

-- Os prazos vêm da tabela do design. Estão aqui, num lugar só, porque número
-- espalhado por três arquivos é número que diverge.
create or replace function feedback_record_outcome(p_feature_key text, p_answered boolean)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_dismissals smallint;
begin
  if auth.uid() is null then raise exception 'sem sessão'; end if;
  if p_answered is null then raise exception 'resultado inválido'; end if;

  insert into feedback_prompt_state (user_id) values (auth.uid())
  on conflict (user_id) do nothing;

  select consecutive_dismissals into v_dismissals
  from feedback_prompt_state where user_id = auth.uid();

  if p_answered then
    -- Responder ZERA o contador de dispensas: quem voltou a interagir não
    -- deve carregar o silêncio anterior.
    update feedback_prompt_state set
      next_eligible_at = now() + interval '21 days',
      consecutive_dismissals = 0,
      last_prompted_at = now(),
      updated_at = now()
    where user_id = auth.uid();
  else
    v_dismissals := least(v_dismissals + 1, 3);
    update feedback_prompt_state set
      consecutive_dismissals = v_dismissals,
      -- 1 dispensa: 45 dias. 2: 120 dias. 3: nunca mais — quem ignorou três
      -- vezes já respondeu com clareza, e não deve precisar apertar botão.
      next_eligible_at = case v_dismissals
        when 1 then now() + interval '45 days'
        when 2 then now() + interval '120 days'
        else now() + interval '100 years'
      end,
      opted_out = (v_dismissals >= 3),
      last_prompted_at = now(),
      updated_at = now()
    where user_id = auth.uid();
  end if;
end;
$$;

-- Opt-out explícito e o desfazer dele. Quem calou pode voltar a falar sem
-- precisar falar com ninguém.
create or replace function feedback_set_opt_out(p_opted_out boolean)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  if auth.uid() is null then raise exception 'sem sessão'; end if;
  if p_opted_out is null then raise exception 'valor inválido'; end if;

  insert into feedback_prompt_state (user_id, opted_out, updated_at)
  values (auth.uid(), p_opted_out, now())
  on conflict (user_id) do update set
    opted_out = p_opted_out,
    -- Voltar atrás também limpa o silêncio acumulado; senão o usuário
    -- reativaria e continuaria mudo por 120 dias sem entender por quê.
    consecutive_dismissals = case when p_opted_out then feedback_prompt_state.consecutive_dismissals else 0 end,
    next_eligible_at = case when p_opted_out then feedback_prompt_state.next_eligible_at else now() end,
    updated_at = now();
end;
$$;

-- ---------------------------------------------------------------------------
-- 4. Leitura do admin — paginada desde o nascimento
--
-- Nasce com p_limit/p_offset/total_count porque a lista sem limite é
-- exatamente o defeito que 20260821190000 acabou de corrigir nas outras duas.
create or replace function admin_get_feedback_summary()
returns table (
  feature_key text,
  positivos bigint,
  negativos bigint,
  total bigint,
  ultimo_em timestamptz
)
language plpgsql
security definer
stable
set search_path = public
as $$
begin
  if not is_platform_admin() then raise exception 'sem permissão'; end if;
  return query
    select f.feature_key,
           count(*) filter (where f.sentiment = 'positivo'),
           count(*) filter (where f.sentiment = 'negativo'),
           count(*),
           max(f.created_at)
    from feedback_responses f
    group by f.feature_key
    order by count(*) desc, max(f.created_at) desc;
end;
$$;

create or replace function admin_get_feedback_comments(
  p_limit integer default 20,
  p_offset integer default 0,
  p_feature_key text default null,
  p_sentiment text default null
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
    select f.id, f.feature_key, f.sentiment, f.comment, f.route, f.app_version, f.platform, f.created_at
    from feedback_responses f
    where (p_feature_key is null or f.feature_key = p_feature_key)
      and (p_sentiment is null or f.sentiment = p_sentiment)
  ),
  contagem as (select count(*) as total from filtrado)
  select f.id, f.feature_key, f.sentiment, f.comment, f.route, f.app_version, f.platform, f.created_at, c.total
  from filtrado f cross join contagem c
  order by f.created_at desc
  limit p_limit offset p_offset;
end;
$$;

-- Saúde da coleta. Sem isto não dá pra saber se o Success Criteria de 20% de
-- resposta foi atingido, e uma taxa despencando é o primeiro sinal de que o
-- orçamento de interrupção está errado.
create or replace function admin_get_feedback_health()
returns table (
  usuarios_perguntados bigint,
  usuarios_que_responderam bigint,
  opt_outs bigint,
  respostas_total bigint,
  com_comentario bigint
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
      (select count(*) from feedback_prompt_state where last_prompted_at is not null),
      (select count(distinct user_id) from feedback_responses where user_id is not null),
      (select count(*) from feedback_prompt_state where opted_out),
      (select count(*) from feedback_responses),
      (select count(*) from feedback_responses where comment is not null and btrim(comment) <> '');
end;
$$;

-- ---------------------------------------------------------------------------
-- 5. Privilégios. Regra fixa desde a auditoria de 08-12: nenhuma função nova
-- fica com PUBLIC/anon, e o grant é explícito por função.
revoke all on function feedback_mark_prompted(text) from public;
revoke all on function feedback_record_outcome(text, boolean) from public;
revoke all on function feedback_set_opt_out(boolean) from public;
revoke all on function admin_get_feedback_summary() from public;
revoke all on function admin_get_feedback_comments(integer, integer, text, text) from public;
revoke all on function admin_get_feedback_health() from public;
revoke execute on function feedback_mark_prompted(text) from anon;
revoke execute on function feedback_record_outcome(text, boolean) from anon;
revoke execute on function feedback_set_opt_out(boolean) from anon;
revoke execute on function admin_get_feedback_summary() from anon;
revoke execute on function admin_get_feedback_comments(integer, integer, text, text) from anon;
revoke execute on function admin_get_feedback_health() from anon;
grant execute on function feedback_mark_prompted(text) to authenticated;
grant execute on function feedback_record_outcome(text, boolean) to authenticated;
grant execute on function feedback_set_opt_out(boolean) to authenticated;
grant execute on function admin_get_feedback_summary() to authenticated;
grant execute on function admin_get_feedback_comments(integer, integer, text, text) to authenticated;
grant execute on function admin_get_feedback_health() to authenticated;
