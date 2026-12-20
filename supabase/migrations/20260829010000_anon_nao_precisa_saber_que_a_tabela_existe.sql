-- Sonda de segurança de 2026-08-28 (noite), rodada contra produção depois do
-- vídeo de pentest de SaaS Supabase. As três falhas do vídeo foram testadas de
-- verdade, com requisição real, e NENHUMA existe aqui:
--
--   1. anon lendo tabela privada: profiles, members, peladas, subscriptions,
--      subscription_payments, pelada_organizers, event_participants e
--      system_heartbeats respondem 401. `app_errors` e `pro_trials` respondiam
--      200 — mas com `[]`, porque a RLS barra. Insert anônimo em `app_errors`
--      recusado com 42501.
--   2. Edge Function sem auth: as sete funções recusam sem header. O
--      `asaas-webhook`, que precisa ser público porque quem chama é a Asaas,
--      valida token próprio ("invalid webhook token").
--   3. Realtime sem login: o canal ASSINA (SUBSCRIBED em seis tabelas) e não
--      ENTREGA nada — provado gerando mudança real em `app_errors` e `peladas`
--      com service_role e contando zero eventos no cliente anônimo. Assinar não
--      é receber, e essa distinção é a única prova que vale.
--
-- Sobra a diferença entre 200 e 401, que não é vazamento mas é informação: o
-- 200 confirma pra quem sonda que a tabela existe e tem RLS, o 401 não diz nada.
-- `anon` não precisa de select em nenhuma das duas — o app só reporta erro e lê
-- trial com sessão, e as duas policies exigem `authenticated`.
revoke select on table public.app_errors from anon;
revoke select on table public.pro_trials from anon;

notify pgrst, 'reload schema';
