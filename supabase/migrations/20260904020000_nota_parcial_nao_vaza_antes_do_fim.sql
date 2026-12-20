-- Média de notas e contagem de vetos só existem DEPOIS que a votação fecha.
--
-- `get_pelada_vote_averages()` e `get_pelada_veto_counts()` (as funções que as
-- views `pelada_vote_averages`/`pelada_veto_counts` expõem desde
-- 20260812220000) filtram por pertencimento à pelada e nada mais: qualquer
-- membro lia a parcial de todo mundo a qualquer momento. O aplicativo promete o
-- contrário — o hub do Tribunal só diz "os resultados e destaques já estão
-- disponíveis" quando a janela fecha —, mas a promessa era só de tela: as
-- telas de Vencedores e Resumo desenham MVP, Bagre, Pereba e o ranking de
-- notas sem olhar se a votação acabou.
--
-- Efeito prático: com a votação aberta, qualquer jogador abre "Destaques do
-- dia", vê a parcial de cada um e vota sabendo quantas estrelas faltam para
-- tirar ou empurrar alguém do MVP. É voto informado pelo placar — o oposto do
-- que uma votação de rodada quer medir.
--
-- A guarda vai para o SERVIDOR porque no cliente ela é decorativa: as views são
-- consultadas direto pelo app, e esconder na tela deixa o dado a um `select` de
-- distância.
--
-- Duas coisas que ficam como estavam, de propósito:
--   * rodada sem prazo gravado (`voting_closes_at` nulo) continua visível —
--     ausência de prazo não é votação em curso;
--   * a notificação `mercado_results` (`check_mercado_results`, 20260828160000)
--     não usa estas funções: ela lê `pelada_votes` direto e só roda quando
--     `now() >= voting_closes_at`. Nada a mudar lá.

create or replace function public.get_pelada_vote_averages()
returns table (
  history_id uuid,
  ratee_member_id uuid,
  avg_stars numeric,
  vote_count bigint
)
language plpgsql
security definer
stable
set search_path = public
as $$
begin
  if auth.uid() is null then raise exception 'sessão expirada'; end if;

  return query
    select v.history_id, v.ratee_member_id,
           avg(v.stars)::numeric(10, 2), count(*)
      from pelada_votes v
      join pelada_history h on h.id = v.history_id
     where (is_pelada_organizer(h.pelada_id) or is_pelada_member(h.pelada_id))
       and (h.voting_closes_at is null or h.voting_closes_at <= now())
     group by v.history_id, v.ratee_member_id;
end;
$$;

create or replace function public.get_pelada_veto_counts()
returns table (
  history_id uuid,
  ratee_member_id uuid,
  veto_count bigint
)
language plpgsql
security definer
stable
set search_path = public
as $$
begin
  if auth.uid() is null then raise exception 'sessão expirada'; end if;

  return query
    select v.history_id, v.ratee_member_id, count(*)
      from pelada_vetos v
      join pelada_history h on h.id = v.history_id
     where (is_pelada_organizer(h.pelada_id) or is_pelada_member(h.pelada_id))
       and (h.voting_closes_at is null or h.voting_closes_at <= now())
     group by v.history_id, v.ratee_member_id;
end;
$$;

revoke all on function public.get_pelada_vote_averages() from public;
revoke all on function public.get_pelada_veto_counts() from public;
grant execute on function public.get_pelada_vote_averages() to authenticated;
grant execute on function public.get_pelada_veto_counts() to authenticated;
