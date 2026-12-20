-- O gate do Pelada Pro não pode barrar quem está APAGANDO.
--
-- Achado em 2026-08-27, testando os caminhos destrutivos depois de descobrir
-- que "excluir conta" estava quebrado. É o mesmo padrão de defeito: uma ação
-- rara, irreversível, que só o dono do dado executa — e que ninguém nunca
-- exercitou.
--
-- `pelada_seasons_require_pro` estava declarado `before insert or update or
-- delete`. Um gate existe pra impedir que alguém **use** um recurso pago.
-- Apagar não é usar: é ir embora. E como `pelada_seasons.pelada_id` é `on
-- delete cascade`, o gate também disparava no DELETE em cascata — o que
-- acontece quando o dono apaga a PELADA inteira.
--
-- Resultado, medido na base de produção: **6 das 10 peladas** são free e têm
-- pelo menos uma temporada. Nenhum desses donos conseguia excluir a própria
-- pelada, e o que aparecia na tela era:
--
--   "Temporadas fazem parte do Pelada Pro. As temporadas que já existem
--    continuam valendo e o histórico segue sendo carimbado normalmente."
--
-- ...pra quem está tentando sair. A mensagem está certa pro caso pra que foi
-- escrita e é absurda neste.
--
-- Pior: isso batia de frente com a guarda que `20260827170000` acabou de pôr
-- na exclusão de conta, que manda "exclua a pelada antes". Excluir a pelada
-- era impossível. As duas correções precisavam sair juntas, e é por isso que
-- vale testar o caminho inteiro e não só o pedaço que se mexeu.
--
-- Não há brecha aberta aqui: apagar a própria temporada não destrava recurso
-- nenhum, e o dado destruído é do próprio dono. Insert e update seguem
-- cobrados exatamente como antes.
drop trigger if exists pelada_seasons_require_pro on pelada_seasons;
create trigger pelada_seasons_require_pro
  before insert or update on pelada_seasons
  for each row execute function trg_pelada_seasons_require_pro();
