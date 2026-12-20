import AsyncStorage from '@react-native-async-storage/async-storage';

import type { FeedbackFeatureKey } from '@/src/lib/feedbackPrompt';

/**
 * Gatilhos e sinais de uso, guardados localmente.
 *
 * Por que local e não no banco: nada aqui decide comportamento sozinho — a
 * decisão final é do orçamento no servidor (`feedback_prompt_state`). Isto é
 * só o "aconteceu algo que talvez valha perguntar", e uma linha de banco por
 * clique em "distribuir automaticamente" seria escrita cara para um dado que
 * pode ser perdido sem prejuízo.
 */

const PENDING_KEY = 'pelada-manager:feedback-pending:v1';
const COUNTER_KEY = 'pelada-manager:feedback-counter:v1';
const USE_DAYS_KEY = 'pelada-manager:feedback-use-days:v1';

/** Quantas vezes "distribuir automaticamente" precisa rodar antes de perguntar.
 *  Na 1ª vez o usuário ainda está descobrindo; na 3ª já tem opinião. */
export const AUTO_TEAMS_THRESHOLD = 3;
/** Janela de dias distintos que interessa guardar. */
const USE_DAYS_WINDOW = 30;

function scoped(base: string, userId: string): string {
  return `${base}:${userId}`;
}

/**
 * Marca que um gatilho aconteceu. É lido na PRÓXIMA abertura do app, não na
 * hora: perguntar no calor do momento (logo após encerrar a rodada) disputa
 * atenção com o pós-jogo, e a resposta sai pior.
 */
export async function markFeedbackTrigger(userId: string, key: FeedbackFeatureKey): Promise<void> {
  try {
    await AsyncStorage.setItem(scoped(PENDING_KEY, userId), key);
  } catch {
    // best-effort: perder um gatilho não quebra nada
  }
}

export async function takeFeedbackTrigger(userId: string): Promise<FeedbackFeatureKey | null> {
  try {
    const raw = await AsyncStorage.getItem(scoped(PENDING_KEY, userId));
    if (!raw) return null;
    // Consome: um gatilho vale uma tentativa. Se o orçamento recusar, ele não
    // fica ressurgindo a cada abertura até conseguir passar.
    await AsyncStorage.removeItem(scoped(PENDING_KEY, userId));
    return raw as FeedbackFeatureKey;
  } catch {
    return null;
  }
}

/** Incrementa o contador e devolve se este uso atingiu o limiar. */
export async function bumpAutoTeamsCounter(userId: string): Promise<boolean> {
  try {
    const raw = await AsyncStorage.getItem(scoped(COUNTER_KEY, userId));
    // Valor corrompido virava NaN, era gravado como "NaN" e o contador nunca
    // mais alcançava o limiar naquele aparelho — o convite de feedback morria
    // em silêncio pra sempre.
    const atual = Number(raw);
    const next = (Number.isFinite(atual) ? atual : 0) + 1;
    await AsyncStorage.setItem(scoped(COUNTER_KEY, userId), String(next));
    return next === AUTO_TEAMS_THRESHOLD;
  } catch {
    return false;
  }
}

/**
 * Registra o dia de hoje como um dia de uso e devolve quantos dias distintos
 * há na janela. Sete dias de calendário não fazem um usuário; três aberturas
 * em dias diferentes, sim.
 */
export async function recordUseDay(userId: string, today: string): Promise<number> {
  try {
    const raw = await AsyncStorage.getItem(scoped(USE_DAYS_KEY, userId));
    const parsed: unknown = raw ? JSON.parse(raw) : [];
    const days = Array.isArray(parsed) ? parsed.filter((day): day is string => typeof day === 'string') : [];
    if (!days.includes(today)) days.push(today);
    const trimmed = days.slice(-USE_DAYS_WINDOW);
    await AsyncStorage.setItem(scoped(USE_DAYS_KEY, userId), JSON.stringify(trimmed));
    return trimmed.length;
  } catch {
    return 0;
  }
}
