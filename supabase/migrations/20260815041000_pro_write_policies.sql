-- Gating do plano Pro no servidor — camada 1: escrita das tabelas Pro.
--
-- Todas essas policies exigiam apenas `is_pelada_organizer(pelada_id)`. Ou
-- seja: qualquer dono/diretoria de pelada FREE podia escrever normalmente,
-- e o que segurava era só o paywall da interface. Passa a exigir assinatura
-- ativa também.
--
-- Regra do downgrade (decisão do dono, 2026-08-15): CONGELA, NÃO APAGA. Só a
-- escrita é bloqueada — nenhuma policy de `select` é tocada aqui. Lançamento
-- de caixa, post de mural, nota de classificação e baixa de pagamento feitos
-- durante a assinatura continuam legíveis pra sempre, e voltam a ser
-- editáveis se a pelada reassinar.

-- caixa_lancamentos ainda estava com a policy original de 20260806010000,
-- um `for all` que também cobre SELECT. Dividir é obrigatório: mantê-la
-- inteira com a condição de Pro faria a pelada que saiu do plano parar de
-- LER o próprio histórico de caixa — exatamente o que "congela, não apaga"
-- não pode permitir.
drop policy if exists "organizers manage caixa lancamentos" on public.caixa_lancamentos;
create policy "organizers read caixa lancamentos" on public.caixa_lancamentos for select
  using (is_pelada_organizer(pelada_id));
create policy "organizers insert caixa lancamentos" on public.caixa_lancamentos for insert
  with check (is_pelada_organizer(pelada_id) and is_pelada_pro(pelada_id));
create policy "organizers update caixa lancamentos" on public.caixa_lancamentos for update
  using (is_pelada_organizer(pelada_id) and is_pelada_pro(pelada_id))
  with check (is_pelada_organizer(pelada_id) and is_pelada_pro(pelada_id));
create policy "organizers delete caixa lancamentos" on public.caixa_lancamentos for delete
  using (is_pelada_organizer(pelada_id) and is_pelada_pro(pelada_id));

-- As quatro tabelas abaixo já tinham sido divididas em insert/update/delete
-- por 20260812223000_consolidate_permissive_rls_policies. Aqui só o predicado
-- de cada uma ganha a condição de assinatura; os nomes são preservados pra
-- que uma eventual reversão seja um recreate por nome, sem arqueologia.

drop policy if exists "organizers insert pelada posts" on public.pelada_posts;
drop policy if exists "organizers update pelada posts" on public.pelada_posts;
drop policy if exists "organizers delete pelada posts" on public.pelada_posts;
create policy "organizers insert pelada posts" on public.pelada_posts for insert
  with check (is_pelada_organizer(pelada_id) and is_pelada_pro(pelada_id));
create policy "organizers update pelada posts" on public.pelada_posts for update
  using (is_pelada_organizer(pelada_id) and is_pelada_pro(pelada_id))
  with check (is_pelada_organizer(pelada_id) and is_pelada_pro(pelada_id));
create policy "organizers delete pelada posts" on public.pelada_posts for delete
  using (is_pelada_organizer(pelada_id) and is_pelada_pro(pelada_id));

drop policy if exists "organizers insert skill ratings" on public.member_skill_ratings;
drop policy if exists "organizers update skill ratings" on public.member_skill_ratings;
drop policy if exists "organizers delete skill ratings" on public.member_skill_ratings;
create policy "organizers insert skill ratings" on public.member_skill_ratings for insert
  with check (is_pelada_organizer(pelada_id) and is_pelada_pro(pelada_id));
create policy "organizers update skill ratings" on public.member_skill_ratings for update
  using (is_pelada_organizer(pelada_id) and is_pelada_pro(pelada_id))
  with check (is_pelada_organizer(pelada_id) and is_pelada_pro(pelada_id));
create policy "organizers delete skill ratings" on public.member_skill_ratings for delete
  using (is_pelada_organizer(pelada_id) and is_pelada_pro(pelada_id));

drop policy if exists "organizers insert monthly payments" on public.mensalista_pagamentos;
drop policy if exists "organizers update monthly payments" on public.mensalista_pagamentos;
drop policy if exists "organizers delete monthly payments" on public.mensalista_pagamentos;
create policy "organizers insert monthly payments" on public.mensalista_pagamentos for insert
  with check (is_pelada_organizer(pelada_id) and is_pelada_pro(pelada_id));
create policy "organizers update monthly payments" on public.mensalista_pagamentos for update
  using (is_pelada_organizer(pelada_id) and is_pelada_pro(pelada_id))
  with check (is_pelada_organizer(pelada_id) and is_pelada_pro(pelada_id));
create policy "organizers delete monthly payments" on public.mensalista_pagamentos for delete
  using (is_pelada_organizer(pelada_id) and is_pelada_pro(pelada_id));

drop policy if exists "organizers insert diarista payments" on public.diarista_pagamentos;
drop policy if exists "organizers update diarista payments" on public.diarista_pagamentos;
drop policy if exists "organizers delete diarista payments" on public.diarista_pagamentos;
create policy "organizers insert diarista payments" on public.diarista_pagamentos for insert
  with check (is_pelada_organizer(pelada_id) and is_pelada_pro(pelada_id));
create policy "organizers update diarista payments" on public.diarista_pagamentos for update
  using (is_pelada_organizer(pelada_id) and is_pelada_pro(pelada_id))
  with check (is_pelada_organizer(pelada_id) and is_pelada_pro(pelada_id));
create policy "organizers delete diarista payments" on public.diarista_pagamentos for delete
  using (is_pelada_organizer(pelada_id) and is_pelada_pro(pelada_id));
