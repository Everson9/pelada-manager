import type { Subscription } from '@/src/state/types';

export type ManageAction = 'open-modal' | 'play-store' | 'comp-notice';

/** Product IDs cadastrados no Play Console (AD-021). Ficam aqui, e não em
 *  `googlePlayBilling.ts`, porque a tela de gerenciar assinatura roda também
 *  no web — importar aquele arquivo puxaria o `expo-iap` pro bundle do
 *  navegador só pra ler duas strings. */
export const GOOGLE_PLAY_PRODUCT_ID: Record<'pelada' | 'member', string> = {
  pelada: 'pelada_pro_mensal',
  member: 'jogador_pro_mensal',
};

const GOOGLE_PLAY_PACKAGE = 'com.peladamanager.app';

/** Onde o assinante da Play gerencia e cancela. Quem cobra é o Google, então
 *  cancelar dentro do app não existe — e a política da Play exige mandar pra
 *  esta tela. */
export function playStoreSubscriptionUrl(scope: 'pelada' | 'member'): string {
  return `https://play.google.com/store/account/subscriptions?sku=${GOOGLE_PLAY_PRODUCT_ID[scope]}&package=${GOOGLE_PLAY_PACKAGE}`;
}

/** Decides what "gerenciar" should do for a given subscription row — asaas
 *  has its own extrato/cancelamento modal; everything else is a liberação
 *  manual with no billing to manage.
 *
 *  The 'billing-portal' branch (Stripe Billing Portal) was removed in
 *  2026-08-21 when the Stripe integration was retired: migration
 *  20260821050000 converted every remaining `provider='stripe'` row into a
 *  permanent comp, and it fails loudly if one is left that isn't. So a
 *  non-asaas row here is a comp by construction — falling back to
 *  'comp-notice' can only ever show an explanatory message, never a broken
 *  portal ("No such customer", the failure 20260818004000 had to fix).
 *
 *  Shared between Jogador Pro (peladas.tsx) and the "Gerenciar assinaturas"
 *  hub so the call sites can't drift. */
export function resolveManageAction(subscription: Subscription | undefined): ManageAction {
  if (subscription?.provider === 'asaas') return 'open-modal';
  // Assinatura da Play é PAGA: mandar pra 'comp-notice' dizia a um cliente
  // real que o acesso dele "foi liberado manualmente, não tem o que cancelar".
  if (subscription?.provider === 'google_play') return 'play-store';
  return 'comp-notice';
}

/** `currentPeriodEnd` só importa pro caso 'canceled': cancelar não corta o
 *  período já pago (ver isSubscriptionLive), então o rótulo precisa deixar
 *  claro que ainda tá ativo até aquela data, não "morto" na hora. */
export function subscriptionStatusLabel(status: Subscription['status'], currentPeriodEnd?: string): string {
  switch (status) {
    case 'active':
      return 'Ativa';
    case 'trialing':
      return 'Em teste';
    case 'past_due':
      return 'Pagamento em atraso';
    case 'canceled': {
      const end = currentPeriodEnd ? Date.parse(currentPeriodEnd) : NaN;
      if (Number.isFinite(end) && end > Date.now()) {
        return `Cancelada — ativa até ${new Date(end).toLocaleDateString('pt-BR')}`;
      }
      return 'Cancelada';
    }
    case 'incomplete':
      return 'Pagamento pendente';
  }
}
