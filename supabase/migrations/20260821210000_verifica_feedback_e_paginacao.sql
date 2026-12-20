-- VERIFICAÇÃO da T10 (.specs/features/feedback-in-app/tasks.md).
--
-- As migrations 20260821190000 e 20260821200000 foram escritas sem nunca terem
-- rodado — a máquina de desenvolvimento não tem Docker, então
-- `supabase db reset --local` não é uma opção. Chegar aqui já prova a sintaxe
-- das duas (o push aplica em ordem, em transação). O que falta é provar o
-- COMPORTAMENTO, e é o que este bloco faz.
--
-- Ele escreve e apaga uma linha de `feedback_prompt_state` para um usuário real
-- — não há outro jeito de exercitar `feedback_record_outcome`, que exige
-- `auth.uid()`. A linha é removida no fim; qualquer erro no meio derruba a
-- transação inteira e não deixa resíduo.
do $$
declare
  v_user uuid;
  v_admin uuid;
  v_next timestamptz;
  v_dismissals smallint;
  v_opted boolean;
  v_dias numeric;
  v_select_policies int;
  v_total bigint;
  v_linhas int;
begin
  select user_id into v_admin from platform_admins limit 1;
  select id into v_user from auth.users order by created_at limit 1;
  if v_user is null then raise exception 'sem usuário para testar'; end if;

  -- `auth.uid()` lê o claim do JWT. Definir o claim na sessão é o que permite
  -- exercitar uma função `security definer` de usuário dentro da migration.
  perform set_config('request.jwt.claims', json_build_object('sub', v_user)::text, true);

  ---------------------------------------------------------------------------
  raise notice '--- Degraus do backoff (feedback_record_outcome) ---';

  -- Responder: 21 dias e contador zerado.
  perform feedback_record_outcome('rodada_encerrada', true);
  select next_eligible_at, consecutive_dismissals into v_next, v_dismissals
    from feedback_prompt_state where user_id = v_user;
  v_dias := round(extract(epoch from (v_next - now())) / 86400);
  raise notice 'respondeu    -> % dias, dispensas=%', v_dias, v_dismissals;
  if v_dias <> 21 or v_dismissals <> 0 then raise exception 'FALHOU: responder deveria dar 21 dias e zerar o contador'; end if;

  -- 1ª dispensa: 45 dias.
  perform feedback_record_outcome('rodada_encerrada', false);
  select next_eligible_at, consecutive_dismissals into v_next, v_dismissals
    from feedback_prompt_state where user_id = v_user;
  v_dias := round(extract(epoch from (v_next - now())) / 86400);
  raise notice 'dispensou 1x -> % dias, dispensas=%', v_dias, v_dismissals;
  if v_dias <> 45 or v_dismissals <> 1 then raise exception 'FALHOU: 1a dispensa deveria dar 45 dias'; end if;

  -- 2ª dispensa: 120 dias.
  perform feedback_record_outcome('rodada_encerrada', false);
  select next_eligible_at, consecutive_dismissals into v_next, v_dismissals
    from feedback_prompt_state where user_id = v_user;
  v_dias := round(extract(epoch from (v_next - now())) / 86400);
  raise notice 'dispensou 2x -> % dias, dispensas=%', v_dias, v_dismissals;
  if v_dias <> 120 or v_dismissals <> 2 then raise exception 'FALHOU: 2a dispensa deveria dar 120 dias'; end if;

  -- 3ª dispensa: silêncio definitivo, sem precisar de botão.
  perform feedback_record_outcome('rodada_encerrada', false);
  select next_eligible_at, consecutive_dismissals, opted_out into v_next, v_dismissals, v_opted
    from feedback_prompt_state where user_id = v_user;
  v_dias := round(extract(epoch from (v_next - now())) / 86400);
  raise notice 'dispensou 3x -> % dias, dispensas=%, opt_out=%', v_dias, v_dismissals, v_opted;
  if not v_opted or v_dismissals <> 3 or v_dias < 36000 then raise exception 'FALHOU: 3a dispensa deveria silenciar de vez'; end if;

  ---------------------------------------------------------------------------
  raise notice '--- Desfazer o opt-out ---';
  perform feedback_set_opt_out(false);
  select next_eligible_at, consecutive_dismissals, opted_out into v_next, v_dismissals, v_opted
    from feedback_prompt_state where user_id = v_user;
  raise notice 'reativou     -> opt_out=%, dispensas=%, elegivel agora=%', v_opted, v_dismissals, (v_next <= now());
  if v_opted or v_dismissals <> 0 or v_next > now() then
    raise exception 'FALHOU: reativar deveria zerar o silencio acumulado';
  end if;

  ---------------------------------------------------------------------------
  raise notice '--- asked_keys nao repete chave ---';
  perform feedback_mark_prompted('times_automaticos');
  perform feedback_mark_prompted('times_automaticos');
  if (select cardinality(asked_keys) from feedback_prompt_state where user_id = v_user) <> 1 then
    raise exception 'FALHOU: asked_keys deveria guardar a chave uma vez so';
  end if;
  raise notice 'ok: chave repetida entra uma vez so';

  -- Limpa o rastro do teste. A tabela nasceu vazia nesta mesma sessão de
  -- migrations; deixar a linha falsearia o painel de saúde da coleta.
  delete from feedback_prompt_state where user_id = v_user;

  ---------------------------------------------------------------------------
  raise notice '--- RLS de feedback_responses ---';
  select count(*) into v_select_policies
    from pg_policies
   where schemaname = 'public' and tablename = 'feedback_responses' and cmd = 'SELECT';
  raise notice 'policies de SELECT: % (esperado 0 — leitura so por RPC de admin)', v_select_policies;
  if v_select_policies <> 0 then raise exception 'FALHOU: comentario de usuario nao pode ser legivel por outro usuario'; end if;

  ---------------------------------------------------------------------------
  raise notice '--- Paginacao do /admin ---';
  if v_admin is null then
    raise notice 'sem admin cadastrado; paginacao nao verificada';
  else
    perform set_config('request.jwt.claims', json_build_object('sub', v_admin)::text, true);

    select count(*) into v_linhas from admin_get_recent_errors(20, 0, null, null);
    select coalesce(max(total_count), 0) into v_total from admin_get_recent_errors(20, 0, null, null);
    raise notice 'erros: % linha(s) na pagina, total_count=%', v_linhas, v_total;
    if v_linhas > 20 then raise exception 'FALHOU: limite de erros nao respeitado'; end if;
    if v_total < v_linhas then raise exception 'FALHOU: total_count menor que a pagina'; end if;

    select count(*) into v_linhas from admin_get_subscription_details(20, 0, null, null, null);
    select coalesce(max(total_count), 0) into v_total from admin_get_subscription_details(20, 0, null, null, null);
    raise notice 'assinantes: % linha(s) na pagina, total_count=%', v_linhas, v_total;
    if v_linhas > 20 then raise exception 'FALHOU: limite de assinantes nao respeitado'; end if;
    if v_total <> (select count(*) from subscriptions) then
      raise exception 'FALHOU: total_count nao bate com o total real de assinaturas';
    end if;

    select count(*) into v_linhas from admin_get_feedback_comments(20, 0, null, null);
    raise notice 'comentarios: % linha(s) (tabela recem-criada, esperado 0)', v_linhas;
  end if;

  raise notice '--- TUDO PASSOU ---';
end $$;
