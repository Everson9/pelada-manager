-- Desfaz o gatilho duplicado que 20260903090000 criou.
--
-- `trg_event_participants_marca_quando_mudou` já mantinha `updated_at` desde
-- 27/08 (20260827350000_quando_a_linha_mudou.sql), com a MESMA regra
-- (`new.updated_at := now()` em BEFORE UPDATE). Eu criei um segundo gatilho
-- fazendo exatamente isso: dois BEFORE UPDATE disputando a mesma coluna,
-- trabalho dobrado por linha e uma armadilha para quem for mexer nisso depois —
-- mudar um e achar que mudou o comportamento.
--
-- Como o erro aconteceu, porque vale mais que o conserto: eu listei os gatilhos
-- da tabela, a saída veio CORTADA em 4 linhas, e a busca seguinte filtrou por
-- nome contendo "updated" — que não casa com `marca_quando_mudou`. Concluí "não
-- existe" a partir de uma lista que eu não tinha lido inteira. É a lição que
-- este projeto já tinha escrito: resultado de busca não é leitura.
--
-- O que NÃO muda: `updated_at` continua sendo mantido, pelo gatilho de 27/08. A
-- espera do UAT (`participantesEstaveis`) segue ancorada nele — ela nunca
-- dependeu do meu gatilho, dependia da coluna estar correta, e ela já estava.
drop trigger if exists trg_event_participants_updated_at on public.event_participants;
drop function if exists public.carimba_updated_at();
