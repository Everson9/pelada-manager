-- "Quantos times" da organização prévia só existia como estado local da tela:
-- trocar de aba, recarregar ou abrir em outro aparelho voltava pro padrão e o
-- organizador via os times "sumirem" (os grupos vazios, que ainda não tinham
-- ninguém, deixavam de ser exibidos). Passa a ser config da rodada, junto de
-- team_size. Nullable: rodada que não usa a feature simplesmente não tem.
alter table events add column if not exists pre_organized_team_count smallint;
