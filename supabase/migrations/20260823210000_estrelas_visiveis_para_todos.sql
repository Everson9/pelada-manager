-- Quem enxerga as estrelas da classificação dentro da pelada.
--
-- O indicador de equilíbrio (`.specs/features/equilibrio-visivel/spec.md`)
-- mostra a média de estrelas de cada time e a estrela de cada jogador nas
-- listas. Até agora a nota era privada da diretoria — a tela de Classificação
-- é `canManage`, e a RLS abaixo diz a mesma coisa. Expor pro grupo inteiro é
-- uma mudança de divulgação, e o dono quis que fosse escolha de cada pelada,
-- com "todos veem" como padrão.
--
-- **Por que é da pelada e não de cada membro:** o que se controla aqui é se os
-- OUTROS veem a nota de alguém. Se cada um pudesse esconder a própria estrela,
-- a média do time deixaria de fechar e o indicador viraria mentira.
--
-- A diretoria vê sempre, independente desta coluna — ela já vê tudo na tela de
-- Classificação, e é ela quem monta os times.
alter table peladas
  add column if not exists estrelas_visiveis_para_todos boolean not null default true;

-- DELIBERADAMENTE FORA do congelamento de colunas pagas de
-- `20260821140000_ajustes_tribunal_sao_pro.sql`.
--
-- Aquele trigger existe pra impedir que pelada free ligue recurso pago. Esta
-- coluna não é recurso: é controle de privacidade, e travá-la deixaria uma
-- pelada que perdeu o Pro sem conseguir voltar atrás numa exposição que ela não
-- escolheu mais manter. Além disso, sem Pro a porta já está fechada por outro
-- caminho — `effectiveSorteioOptions().classificacao` vira `false` e não há nota
-- nenhuma pra mostrar.

-- ---------------------------------------------------------------------------
-- A coluna sozinha não faz nada: a RLS não deixa membro comum ler nota alheia.
--
-- A policy de leitura em vigor desde `20260807030000` é:
--
--   using (exists (select 1 from members m
--                   where m.id = member_id and m.user_id = auth.uid()))
--
-- ou seja, cada um lê **a própria linha e mais nada**. Organizador lê tudo por
-- uma policy separada (`20260814230000_fix_organizer_read_skill_ratings.sql`).
--
-- Sem a policy abaixo, "todos veem" seria verdade só na tela: o cliente pediria
-- as notas, receberia uma linha só e desenharia um indicador degenerado. Achado
-- na revisão pré-deploy de 2026-08-23, antes de ir pro ar.
--
-- A leitura é liberada exatamente na condição que o dono da pelada escolheu, e
-- some no instante em que ele desliga o ajuste — a decisão vale no banco, não
-- só na interface.
drop policy if exists "members read pelada skill ratings when shared" on public.member_skill_ratings;
create policy "members read pelada skill ratings when shared" on public.member_skill_ratings
  for select
  using (
    is_pelada_member(pelada_id)
    and exists (
      select 1 from peladas p
       where p.id = member_skill_ratings.pelada_id
         and p.estrelas_visiveis_para_todos
    )
  );
