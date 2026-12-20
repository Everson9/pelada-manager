/**
 * Regras puras de quando o app PODE oferecer notificação.
 *
 * Por que isto existe: em 2026-08-27 a auditoria de entrega mediu **1 conta
 * alcançável em 38 reais**. Não era defeito de envio — o leque, o teto de
 * rajada e o aviso agregado de chegada estavam todos corretos e servindo uma
 * pessoa só. O registro só acontecia quando alguém abria a tela de
 * Notificações e apertava "Ativar", e ninguém abre uma tela que não pediu.
 * `PushAutoRefresh` re-registra sozinho, mas só quem JÁ concedeu antes: ele
 * nunca pergunta.
 *
 * Puras de propósito, pelo mesmo motivo de `feedbackPrompt.ts`: a regra que
 * mais importa aqui — não interromper a primeira impressão de ninguém — se
 * testa direto, sem montar tela.
 */

export type PushPermission = 'unsupported' | 'default' | 'granted' | 'denied';

export type PushOfferState = {
  /** Quantas vezes o convite já foi mostrado neste aparelho. */
  count: number;
  /** Epoch ms da última vez, ou null se nunca. */
  lastAt: number | null;
};

export type PushOfferContext = {
  now: number;
  permission: PushPermission;
  state: PushOfferState;
  /** Partida rolando: a tela é o jogo, não um convite. */
  liveMatch: boolean;
  legacyGateVisible: boolean;
  route: string;
  offeredThisSession: boolean;
};

export type PushOfferDecision = { allowed: boolean; reason: string };

/** Duas vezes é insistência suficiente. A terceira é assédio. */
export const MAX_OFFERS = 2;
/** Entre um convite e outro. Quem disse "agora não" quis dizer isso. */
export const OFFER_COOLDOWN_MS = 30 * 86_400_000;

/**
 * Rotas onde nunca se oferece — as mesmas de feedback, e pelo mesmo motivo:
 * dinheiro e autenticação dominam a atenção, e interromper ali arrisca o
 * fluxo que paga o produto.
 */
export const FORBIDDEN_ROUTES = [
  'financeiro',
  'checkout-success',
  'checkout-cancel',
  'login',
  'reset-password',
  'invite',
  'auth-handoff',
] as const;

function isForbiddenRoute(route: string): boolean {
  const normalized = route.replace(/^\/+/, '').toLowerCase();
  return FORBIDDEN_ROUTES.some((forbidden) => normalized === forbidden || normalized.startsWith(`${forbidden}/`));
}

export function canOfferPush(context: PushOfferContext): PushOfferDecision {
  if (context.permission === 'unsupported') return { allowed: false, reason: 'aparelho/navegador não suporta push' };
  if (context.permission === 'granted') return { allowed: false, reason: 'já recebe notificação' };
  // Negado é definitivo do lado do navegador: uma segunda chamada de
  // `requestPermission()` volta 'denied' na hora, sem mostrar nada. Insistir
  // aqui só gastaria a paciência de quem já disse não, e num diálogo que o
  // sistema operacional nem exibe.
  if (context.permission === 'denied') return { allowed: false, reason: 'permissão negada no sistema' };

  if (context.offeredThisSession) return { allowed: false, reason: 'teto de um convite por sessão' };
  if (context.liveMatch) return { allowed: false, reason: 'partida ao vivo' };
  if (context.legacyGateVisible) return { allowed: false, reason: 'bloqueio de e-mail legado no ar' };
  if (isForbiddenRoute(context.route)) return { allowed: false, reason: `rota proibida: ${context.route}` };
  if (context.state.count >= MAX_OFFERS) return { allowed: false, reason: 'já foi convidado duas vezes' };
  if (context.state.lastAt !== null && context.now - context.state.lastAt < OFFER_COOLDOWN_MS) {
    return { allowed: false, reason: 'em período de silêncio' };
  }
  return { allowed: true, reason: 'elegível' };
}
