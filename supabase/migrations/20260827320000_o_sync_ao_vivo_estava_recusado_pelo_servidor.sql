-- O sync ao vivo não estava chegando — e não era o cliente.
--
-- A correção de 27/08 (`canalUnico`) resolveu um erro real, mas não este. Com
-- o app publicado, um navegador logado na tela de lista **não recebia nada**:
-- uma escrita em `event_participants` chegava a um cliente Node com a mesma
-- conta e os mesmos filtros, e não chegava ao navegador.
--
-- A mensagem estava no próprio socket, num quadro `system` que o cliente
-- nunca mostra:
--
--   Unable to subscribe to changes with given parameters. An exception
--   happened [...] table: pelada_vote_completions, filters:
--   [{"history_id","in", ...}]. Exception: ERROR P0001 invalid column for
--   filter history_id
--
-- **Uma assinatura inválida derruba o canal inteiro.** O canal `pelada-sync`
-- registra oito tabelas de uma vez; a oitava era recusada, e com ela morriam
-- as sete que estavam corretas — inclusive `event_participants`, que é a que
-- carrega o check-in. Daí o sintoma que o dono via: "a chegada do jogador só
-- aparece no outro aparelho depois de recarregar".
--
-- O Realtime só aceita filtro em coluna que faça parte da identidade de
-- réplica. Cinco das oito tabelas já estavam com `replica identity full`; as
-- que sobraram eram filtradas por `history_id`, que não é a identidade delas.
-- `peladas` continua como está: é filtrada por `id`, que é a chave primária.
alter table pelada_votes replica identity full;
alter table pelada_vote_completions replica identity full;

-- E o sino nunca atualizou ao vivo, pelo mesmo canal e por outro motivo:
--
--   Unable to subscribe to changes with given parameters. Please check
--   Realtime is enabled [...] table: notifications
--
-- `notifications` simplesmente não estava na publicação. `notifications.ts`
-- assina essa tabela desde sempre, filtrando por `user_id` — que também não é
-- a chave primária, então a identidade cheia é necessária junto.
alter table notifications replica identity full;
alter publication supabase_realtime add table notifications;
