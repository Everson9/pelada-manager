import AsyncStorage from '@react-native-async-storage/async-storage';

import type { PushOfferState } from '@/src/lib/pushPrompt';

/**
 * Quantas vezes já convidamos esta pessoa a ligar as notificações, guardado
 * localmente.
 *
 * Por que local e não no banco, diferente de `feedback_prompt_state`: a
 * permissão de notificação é do APARELHO, não da conta. A mesma pessoa no
 * celular e no navegador tem duas respostas possíveis e legítimas, e um
 * contador compartilhado calaria o convite no aparelho onde ele ainda faz
 * sentido. Perder este dado (limpar dados do site, reinstalar) custa, no
 * pior caso, um convite a mais — e o teto de dois continua valendo dali em
 * diante.
 */

const OFFER_KEY = 'pelada-manager:push-offer:v1';

function scoped(userId: string): string {
  return `${OFFER_KEY}:${userId}`;
}

export const ESTADO_INICIAL: PushOfferState = { count: 0, lastAt: null };

export async function loadPushOfferState(userId: string): Promise<PushOfferState> {
  try {
    const raw = await AsyncStorage.getItem(scoped(userId));
    if (!raw) return ESTADO_INICIAL;
    const parsed: unknown = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object') return ESTADO_INICIAL;
    const { count, lastAt } = parsed as Partial<PushOfferState>;
    return {
      count: typeof count === 'number' && Number.isFinite(count) ? count : 0,
      lastAt: typeof lastAt === 'number' && Number.isFinite(lastAt) ? lastAt : null,
    };
  } catch {
    return ESTADO_INICIAL;
  }
}

export async function recordPushOffer(userId: string, state: PushOfferState, now: number): Promise<PushOfferState> {
  const next: PushOfferState = { count: state.count + 1, lastAt: now };
  try {
    await AsyncStorage.setItem(scoped(userId), JSON.stringify(next));
  } catch {
    // best-effort: perder a contagem custa, no máximo, um convite a mais
  }
  return next;
}
