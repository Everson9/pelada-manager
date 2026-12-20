-- "Não mostrar dicas" antes desta migration gravava as 9 chaves do catálogo daquele
-- dia, não um desligamento. Quem tocou naquele botão nas horas em que a primeira
-- versão esteve no ar receberia, um dia, a primeira dica de uma versão futura — que
-- é exatamente o que o botão prometeu que nunca aconteceria.
--
-- Consulta em produção no momento em que isto foi escrito: 0 perfis com qualquer
-- dica dispensada. Ou seja: hoje esta migration não muda uma linha sequer. Ela existe
-- porque a janela entre os dois deploys ficou aberta por alguns minutos, e porque o
-- custo de fechá-la é uma condição num update que roda uma vez.
--
-- O critério é "dispensou o catálogo inteiro daquele dia": ninguém dispensa nove
-- dicas uma a uma sem ter tocado no botão de desligar — as condições delas nem
-- coexistem (organizador e jogador não veem as mesmas). A lista está congelada aqui
-- de propósito, com as chaves da v1: se o catálogo crescer, esta migration continua
-- falando do passado, que é o que ela deve fazer.

update public.profiles
set dicas_vistas = array_append(dicas_vistas, 'guia-desligado')
where not ('guia-desligado' = any (dicas_vistas))
  and dicas_vistas @> array[
    'organizador-criar-pelada',
    'jogador-entrar-pelada',
    'organizador-convidar',
    'organizador-marcar-dia',
    'organizador-financeiro',
    'organizador-configuracoes',
    'jogador-confirmar-presenca',
    'jogador-minha-carta',
    'organizador-o-que-muda-no-pro'
  ]::text[];
