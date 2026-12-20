-- A tela de Votação do Tribunal só refletia votos novos recarregando a página
-- inteira: o cliente até assina mudanças por history_id, mas estas duas
-- tabelas nunca entraram na publicação de realtime, então nenhum evento
-- chegava. Publica as duas (mesmo escopo das demais já publicadas).
-- RLS continua valendo por cima: cada cliente só recebe linha que já poderia
-- ler, e o cliente ainda filtra por history_id das próprias peladas.
alter publication supabase_realtime add table public.pelada_votes;
alter publication supabase_realtime add table public.pelada_vote_completions;
