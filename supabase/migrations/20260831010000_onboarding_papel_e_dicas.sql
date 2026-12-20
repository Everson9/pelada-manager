-- Primeiro uso: guardar o papel que a pessoa escolheu e quais dicas ela já viu.
--
-- Por que no perfil e não no aparelho: dica guardada em AsyncStorage/localStorage
-- volta inteira quando a pessoa reinstala o app, troca de celular ou abre a versão
-- web depois de usar o APK. O app já é as duas coisas ao mesmo tempo; ensinar de
-- novo quem já aprendeu é o jeito mais rápido de fazer o guia virar incômodo.
--
-- `papel_inicial` NÃO é permissão nem papel dentro da pelada — isso continua sendo
-- dono/diretoria/membro, decidido pelo servidor. Aqui é só a porta de entrada: qual
-- fila de dicas começa. Quem marcou 'jogador' e um dia cria uma pelada recebe as
-- dicas de organizador na hora, porque o gatilho de cada dica é o ESTADO da conta
-- (tem pelada? é dono? já tem rodada?), nunca este campo.
--
-- `dicas_vistas` é a lista de chaves já dispensadas. Array em vez de tabela por
-- causa do custo de escrita: dispensar uma dica é um update na linha que já é lida
-- em toda abertura, e não uma linha nova numa tabela que passaria a ser lida junto.

alter table public.profiles
  add column if not exists papel_inicial text
  check (papel_inicial is null or papel_inicial in ('organizador', 'jogador'));

alter table public.profiles
  add column if not exists dicas_vistas text[] not null default '{}';

comment on column public.profiles.papel_inicial is
  'Porta de entrada escolhida no primeiro uso (organizador|jogador). Só decide qual fila de dicas começa — não dá nem tira permissão.';
comment on column public.profiles.dicas_vistas is
  'Chaves das dicas de primeiro uso já dispensadas. Dica dispensada não volta.';

-- RLS: profiles já tem policy de update da própria linha ("user updates own
-- profile", 20260715180000) e de leitura da própria linha e de co-membros
-- (20260821010000). Coluna nova entra debaixo das policies existentes; não há
-- policy nova a criar, e por isso este arquivo não mexe em nenhuma.
