import {
  endConnection,
  fetchProducts,
  finishTransaction,
  getAvailablePurchases,
  initConnection,
  purchaseErrorListener,
  purchaseUpdatedListener,
  requestPurchase,
  type Purchase,
  type ProductSubscriptionAndroid,
} from 'expo-iap';

import { supabase } from '@/src/lib/supabase';
import { functionErrorMessage } from '@/src/lib/functionError';
import { GOOGLE_PLAY_PRODUCT_ID } from '@/src/lib/subscriptionManage';

// Product ID cadastrado no Google Play Console — combinado com o dono
// (AD-021, 2026-09). A constante vive em `subscriptionManage.ts` porque a
// tela de gerenciar assinatura também precisa dela e roda no web, onde o
// `expo-iap` não deve entrar no bundle.
export { GOOGLE_PLAY_PRODUCT_ID };

/** Compra Pro pela Google Play Billing (Android nativo). Espelha o formato de
 *  retorno do `startCheckout` da Asaas: null = sucesso, string = mensagem de
 *  erro pra mostrar.
 *
 *  Fluxo: conecta na loja → busca o produto e o offerToken do plano base
 *  (obrigatório em toda compra de assinatura Android, Billing Library 5+) →
 *  dispara `requestPurchase`, cujo resultado chega pelo listener, não pelo
 *  retorno da chamada → manda pro servidor validar o `purchaseToken` na API
 *  do Google e ativar `subscriptions` → só então `finishTransaction`
 *  (Android reembolsa sozinho se a compra não for finalizada em 3 dias).
 *
 *  Não testado de ponta a ponta ainda: precisa do produto cadastrado no Play
 *  Console, que precisa da conta paga (US$25, pendência separada). */
export async function comprarProGooglePlay(
  scope: 'pelada' | 'member',
  scopeId: string
): Promise<string | null> {
  const sku = GOOGLE_PLAY_PRODUCT_ID[scope];

  // A compra é CARIMBADA com o id da conta. É esse carimbo que o servidor
  // confere depois: sem ele, um `purchaseToken` válido que vazasse (aparelho
  // compartilhado, conta familiar) podia ser apresentado por outra conta e
  // vinculado à pelada dela — a única barreira era o unique da coluna, ou
  // seja, "o primeiro que chegar leva".
  const { data: usuario } = await supabase.auth.getUser();
  const contaId = usuario.user?.id;
  if (!contaId) return 'Sua sessão expirou. Entre novamente para assinar.';

  try {
    await initConnection();
  } catch {
    return 'Não foi possível conectar à Google Play. Tente de novo em instantes.';
  }

  try {
    const products = (await fetchProducts({ skus: [sku], type: 'subs' })) as ProductSubscriptionAndroid[];
    const product = products?.[0];
    const offerToken = product?.subscriptionOffers?.[0]?.offerTokenAndroid;
    if (!product || !offerToken) {
      return 'Esse plano não está disponível na Play Store agora. Tente mais tarde.';
    }

    const purchase = await new Promise<Purchase>((resolve, reject) => {
      const updateSub = purchaseUpdatedListener((p) => {
        // Logo depois de `initConnection` o Google reenvia compras pendentes
        // ou não finalizadas de sessões anteriores. Resolver com a primeira
        // que chegasse fazia a compra ATUAL acontecer sem ninguém escutando e
        // o servidor recusar um recibo de outro plano. Só a compra deste SKU,
        // e só já paga, encerra a espera.
        if (p.productId !== sku || p.purchaseState !== 'purchased') return;
        updateSub.remove();
        errorSub.remove();
        resolve(p);
      });
      const errorSub = purchaseErrorListener((err) => {
        updateSub.remove();
        errorSub.remove();
        reject(err);
      });
      requestPurchase({
        request: {
          google: {
            skus: [sku],
            subscriptionOffers: [{ sku, offerToken }],
            // Volta na resposta da Play Developer API como
            // `externalAccountIdentifiers.obfuscatedExternalAccountId`, e é lá
            // que o servidor confere de quem é a compra.
            obfuscatedAccountId: contaId,
          },
        },
        type: 'subs',
      }).catch((e) => {
        updateSub.remove();
        errorSub.remove();
        reject(e);
      });
    });

    const purchaseToken = purchase.purchaseToken;
    const productId = purchase.productId;
    if (!purchaseToken || !productId) {
      return 'A compra foi concluída sem os dados esperados da Google Play. Fale com o suporte.';
    }

    // Servidor é quem decide se a compra é válida — o cliente nunca ativa
    // Pro sozinho, mesma regra do checkout Asaas (o gate é `is_pelada_pro`/
    // `is_member_pro`, sempre server-side).
    const { data, error } = await supabase.functions.invoke('google-play-verify-purchase', {
      body: { scope, scopeId, purchaseToken, productId },
    });
    if (error) return `Não foi possível confirmar a compra: ${await functionErrorMessage(error)}`;
    if (!data?.ativo) return data?.error ?? 'Não foi possível confirmar a compra agora.';

    // Só finaliza (e libera o reembolso automático de 3 dias) depois que o
    // servidor confirmou — reordenar isso permitiria um recibo inválido
    // "sumir" da fila do Google antes de barrado no backend.
    await finishTransaction({ purchase, isConsumable: false });
    return null;
  } catch (e) {
    // "Já é dono deste item": existe compra na Play que nunca chegou ao nosso
    // banco (verify falhou, app morreu antes de finalizar). Sem este caminho o
    // usuário fica pagando sem Pro e nenhuma tentativa nova resolve, porque a
    // Play recusa comprar de novo.
    const codigo = (e as { code?: string })?.code;
    if (codigo === 'E_ALREADY_OWNED' || codigo === 'already-owned') {
      const restaurado = await restaurarComprasGooglePlay(scope, scopeId);
      if (restaurado === null) return null;
    }
    return e instanceof Error ? e.message : 'Não foi possível concluir a compra pela Google Play.';
  } finally {
    endConnection().catch(() => {});
  }
}

/** Reenvia ao servidor uma compra que já existe na Play mas não chegou ao
 *  banco. É o "Restaurar compras" da loja: sem ele, quem pagou e perdeu a
 *  confirmação (rede caiu no meio do verify) fica sem Pro e sem saída, porque
 *  a Play recusa uma segunda compra do mesmo item.
 *
 *  Assume conexão já aberta quando chamado de dentro de `comprarProGooglePlay`;
 *  abre a sua quando chamado sozinho. null = restaurado, string = motivo. */
export async function restaurarComprasGooglePlay(
  scope: 'pelada' | 'member',
  scopeId: string,
  opcoes?: { conectar?: boolean }
): Promise<string | null> {
  const sku = GOOGLE_PLAY_PRODUCT_ID[scope];
  const precisaConectar = opcoes?.conectar ?? false;
  try {
    if (precisaConectar) await initConnection();
    const compras = await getAvailablePurchases();
    const compra = (compras ?? []).find((p) => p.productId === sku && p.purchaseToken);
    if (!compra?.purchaseToken) return 'Nenhuma compra pendente encontrada nesta conta da Play Store.';

    const { data, error } = await supabase.functions.invoke('google-play-verify-purchase', {
      body: { scope, scopeId, purchaseToken: compra.purchaseToken, productId: compra.productId },
    });
    if (error) return `Não foi possível confirmar a compra: ${await functionErrorMessage(error)}`;
    if (!data?.ativo) return data?.error ?? 'Não foi possível confirmar a compra agora.';

    await finishTransaction({ purchase: compra, isConsumable: false });
    return null;
  } catch (e) {
    return e instanceof Error ? e.message : 'Não foi possível restaurar a compra pela Google Play.';
  } finally {
    if (precisaConectar) endConnection().catch(() => {});
  }
}
