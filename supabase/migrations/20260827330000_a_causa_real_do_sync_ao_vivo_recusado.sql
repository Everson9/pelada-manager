-- A causa real, e ela não era a identidade de réplica.
--
-- A migration anterior (`20260827320000`) atacou o sintoma certo pela razão
-- errada. A validação do Realtime está em `realtime.subscription_check_filters`,
-- e ela monta a lista de colunas filtráveis assim:
--
--   where a.attrelid = new.entity
--     and pg_catalog.has_column_privilege((new.claims ->> 'role'), ...)
--
-- Ou seja: **só entram na lista as colunas que o papel do assinante pode
-- SELECT**. `pelada_vote_completions` era a única das oito tabelas sincronizadas
-- sem `grant select` para `authenticated` — a lista saía vazia, e o filtro por
-- `history_id` era recusado com "invalid column for filter history_id".
--
-- E uma assinatura recusada derruba o canal inteiro: as outras sete tabelas,
-- todas corretas, morriam junto. Era por isso que o check-in não chegava ao
-- outro aparelho.
--
-- Por que ninguém tinha notado a falta do grant: o app nunca lê esta tabela
-- direto. A tela do Tribunal lê a view `pelada_vote_completion_status`. O
-- `grant` só passou a ser necessário no dia em que a tabela virou assinatura de
-- realtime — e o erro daquele dia foi para um quadro `system` do socket, que
-- nenhum cliente mostra.
grant select on public.pelada_vote_completions to authenticated;

-- O grant sozinho conserta a assinatura, mas não faria chegar nada: a tabela
-- tem RLS ligada e ZERO políticas de leitura, então toda linha seria filtrada.
-- A política espelha a de `pelada_votes`, uma casa acima: quem participou da
-- rodada enxerga quem já concluiu a votação dela. É informação de progresso —
-- "faltam três" —, não o voto de ninguém.
create policy pelada_vote_completions_select_da_rodada
  on public.pelada_vote_completions
  for select
  using (
    exists (
      select 1
        from pelada_history_participants hp
        join members m on m.id = hp.member_id
       where hp.history_id = pelada_vote_completions.history_id
         and m.user_id = (select auth.uid())
    )
  );

-- A identidade cheia posta na migration anterior FICA, agora pelo motivo certo:
-- estas assinaturas filtram por `history_id`, e num DELETE o registro antigo só
-- carrega as colunas da identidade de réplica. Com a identidade padrão (a chave
-- primária), um voto apagado nunca casaria com o filtro e a tela do Tribunal
-- não veria a remoção. O mesmo vale para `notifications`, filtrada por
-- `user_id`.
comment on table public.pelada_vote_completions is
  'Quem já concluiu a votação de uma rodada. Identidade de réplica cheia porque a assinatura de realtime filtra por history_id, que não é a chave primária.';
