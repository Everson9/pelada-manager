-- Apagar a LINHA de uma assinatura paga viva passa a ser recusado.
--
-- Contexto, porque esta migration nasce de um erro meu: em 03/09 a
-- 20260903020000 subiu com uma faxina que apagava qualquer assinatura órfã,
-- paga inclusive. Eu percebi depois e EDITEI o arquivo já aplicado para
-- restringi-la a cortesias. Isso foi desfeito: o arquivo voltou ao texto exato
-- que produção executou, porque uma migration que não é igual ao que rodou
-- envenena a confiança em todo o histórico — quem lê amanhã não sabe mais quais
-- arquivos dizem a verdade. Em produção aquele delete rodou contra 0 linhas
-- (conferido antes e depois), então nada se perdeu.
--
-- O que NÃO dá para consertar de forma aditiva, dito na cara: num `restore +
-- replay` sobre um banco JÁ POPULADO, a 20260903020000 roda antes desta e
-- apagaria assinaturas pagas órfãs. Nenhuma migration posterior alcança isso —
-- o dano acontece antes dela existir. Fica registrado aqui e como pendência.
-- Na prática esse fluxo não é usado (restore traz os dados prontos; `db reset`
-- roda em banco vazio), mas quem for replayar sobre dados tem que saber.
--
-- O que ESTA migration faz, e vale para sempre daqui pra frente: proteger a
-- linha da mão humana e da automação distraída. `subscriptions` é o único
-- registro local de que existe cobrança rodando num provedor; apagá-la não
-- cancela nada na Asaas nem no Play, e deixa o dinheiro saindo sem rastro para
-- reconciliar o webhook que ainda vem, nem para saber a quem devolver.
--
-- Cortesia (`is_comp`) e assinatura `canceled` continuam apagáveis: a primeira
-- não tem dinheiro, a segunda já não cobra. É exatamente o que o seed de teste
-- e o F19 apagam — conferido antes de subir isto, para não travar a suíte.
create or replace function public.impedir_apagar_assinatura_viva()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if old.is_comp is not true and old.status <> 'canceled' then
    raise exception
      'assinatura % (% / %, status %) ainda cobra no provedor — cancele antes de apagar a linha, senão a cobrança segue sem rastro',
      old.id,
      old.scope,
      coalesce(old.asaas_subscription_id, old.stripe_subscription_id, old.play_purchase_token, '?'),
      old.status
      using errcode = 'restrict_violation';
  end if;
  return old;
end;
$$;

drop trigger if exists trg_impedir_apagar_assinatura_viva on public.subscriptions;
create trigger trg_impedir_apagar_assinatura_viva
  before delete on public.subscriptions
  for each row execute function public.impedir_apagar_assinatura_viva();
