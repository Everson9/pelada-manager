/**
 * Regras puras de quando o app PODE pedir feedback.
 *
 * Puras de propósito: o Success Criteria da spec exige "zero pedido exibido
 * durante partida ao vivo ou fluxo de cobrança — verificado por teste, não por
 * leitura". Regra que mora num componente só se testa montando tela; regra que
 * mora aqui se testa direto.
 *
 * O que este arquivo NÃO faz: calcular o próximo prazo. Os degraus de backoff
 * (21 / 45 / 120 dias / nunca) são calculados no servidor, em
 * `feedback_record_outcome`. Aqui só se LÊ `nextEligibleAt`. Reimplementar a
 * conta em TypeScript criaria dois donos do mesmo número, e eles divergiriam.
 */

export type FeedbackFeatureKey = 'rodada_encerrada' | 'times_automaticos' | 'primeira_pelada' | 'espontaneo';

export type FeedbackPromptState = {
  nextEligibleAt: string;
  consecutiveDismissals: number;
  optedOut: boolean;
  askedKeys: string[];
};

export type FeedbackPromptContext = {
  now: number;
  featureKey: FeedbackFeatureKey;
  /** `null` quando o usuário ainda não tem linha — nunca foi perguntado. */
  state: FeedbackPromptState | null;
  accountCreatedAt: string | null;
  /** Dias distintos em que o app foi aberto. Sete dias de calendário não fazem
   *  um usuário; três aberturas sim. */
  distinctUseDays: number;
  route: string;
  liveMatch: boolean;
  legacyGateVisible: boolean;
  /** Epoch ms do último erro capturado, ou null. */
  lastErrorAt: number | null;
  promptedThisSession: boolean;
};

export type FeedbackPromptDecision = { allowed: boolean; reason: string };

export const MIN_ACCOUNT_AGE_DAYS = 7;
export const MIN_DISTINCT_USE_DAYS = 3;
/** Pedir opinião logo depois de o app quebrar coleta raiva, não sinal. */
export const ERROR_COOLDOWN_MS = 60_000;

/**
 * Rotas onde nunca se pergunta. Dinheiro e conclusão de compra dominam a
 * atenção do usuário, e interromper ali não é só inconveniente: é arriscar o
 * próprio fluxo que paga o produto.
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

function daysBetween(fromIso: string, now: number): number {
  const from = new Date(fromIso).getTime();
  if (Number.isNaN(from)) return Number.POSITIVE_INFINITY;
  return (now - from) / 86_400_000;
}

export function canPrompt(context: FeedbackPromptContext): FeedbackPromptDecision {
  const { state } = context;

  // O opt-out vale inclusive para o pedido espontâneo: quem pediu silêncio não
  // deve ver a entrada de opinião piscando em lugar nenhum.
  if (state?.optedOut) return { allowed: false, reason: 'usuário pediu para não receber' };

  // Espontâneo pula o orçamento por definição. O orçamento existe para
  // proteger de interrupção, e aqui quem procurou foi o usuário.
  if (context.featureKey === 'espontaneo') return { allowed: true, reason: 'pedido espontâneo' };

  if (context.promptedThisSession) return { allowed: false, reason: 'teto de um pedido por sessão' };
  if (context.liveMatch) return { allowed: false, reason: 'partida ao vivo' };
  if (context.legacyGateVisible) return { allowed: false, reason: 'bloqueio de e-mail legado no ar' };
  if (isForbiddenRoute(context.route)) return { allowed: false, reason: `rota proibida: ${context.route}` };
  if (context.lastErrorAt !== null && context.now - context.lastErrorAt < ERROR_COOLDOWN_MS) {
    return { allowed: false, reason: 'erro recente' };
  }
  if (!context.accountCreatedAt || daysBetween(context.accountCreatedAt, context.now) < MIN_ACCOUNT_AGE_DAYS) {
    return { allowed: false, reason: 'conta com menos de 7 dias' };
  }
  if (context.distinctUseDays < MIN_DISTINCT_USE_DAYS) {
    return { allowed: false, reason: 'menos de 3 dias distintos de uso' };
  }
  if (state?.askedKeys.includes(context.featureKey)) {
    return { allowed: false, reason: 'esta funcionalidade já foi perguntada' };
  }
  if (state && new Date(state.nextEligibleAt).getTime() > context.now) {
    return { allowed: false, reason: 'em período de silêncio' };
  }
  return { allowed: true, reason: 'elegível' };
}
