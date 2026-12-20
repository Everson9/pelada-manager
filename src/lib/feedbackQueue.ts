import AsyncStorage from '@react-native-async-storage/async-storage';

import { supabase } from '@/src/lib/supabase';
import type { FeedbackFeatureKey } from '@/src/lib/feedbackPrompt';

/**
 * Primeira fila de escrita offline do app.
 *
 * `CONCERNS.md` registra que não existia nenhuma, e o design de
 * `clipes-multicamera` avisa que a fila de upload de clipes não pode virar
 * precedente informal. Então fica explícito aqui: feedback é o payload mais
 * barato do app — algumas centenas de bytes, e perder um item não custa nada.
 * Por isso esta fila é deliberadamente burra: sem retry com backoff, sem
 * ordenação garantida, sem confirmação de escrita.
 *
 * NÃO copiar isto para clipes. Lá o item é um arquivo de megabytes cuja perda o
 * usuário percebe e reclama, e precisa de retomada e confirmação.
 */

export type PendingFeedback = {
  feature_key: FeedbackFeatureKey;
  sentiment: 'positivo' | 'negativo';
  comment: string | null;
  route: string | null;
  pelada_id: string | null;
  role: string | null;
  app_version: string | null;
  runtime_id: string | null;
  platform: 'web' | 'native';
  collected_at: string;
};

/** Teto duro. Ao encher, o mais ANTIGO sai — opinião velha de app que já mudou
 *  vale menos que a de agora, e travar o app por causa de fila é inaceitável. */
export const FEEDBACK_QUEUE_LIMIT = 20;

function keyFor(userId: string): string {
  return `pelada-manager:feedback-queue:v1:${userId}`;
}

async function read(userId: string): Promise<PendingFeedback[]> {
  try {
    const raw = await AsyncStorage.getItem(keyFor(userId));
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as PendingFeedback[]) : [];
  } catch {
    return [];
  }
}

async function write(userId: string, items: PendingFeedback[]): Promise<void> {
  try {
    await AsyncStorage.setItem(keyFor(userId), JSON.stringify(items));
  } catch {
    // Disco cheio ou storage indisponível: o feedback se perde em silêncio, que
    // é o comportamento pedido (FDBK-04 diz "sem avisar o usuário de erro").
  }
}

export async function enqueueFeedback(userId: string, item: PendingFeedback): Promise<void> {
  const items = await read(userId);
  items.push(item);
  await write(userId, items.slice(-FEEDBACK_QUEUE_LIMIT));
}

/**
 * Tenta enviar tudo. O que falhar volta pra fila; o que subir sai.
 * Nunca lança, nunca avisa o usuário.
 */
export async function flushFeedbackQueue(userId: string): Promise<void> {
  const items = await read(userId);
  if (items.length === 0) return;

  const remaining: PendingFeedback[] = [];
  for (const item of items) {
    try {
      const { error } = await supabase.from('feedback_responses').insert(item);
      if (error) remaining.push(item);
    } catch {
      remaining.push(item);
    }
  }
  await write(userId, remaining.slice(-FEEDBACK_QUEUE_LIMIT));
}

/**
 * Envia agora; se falhar, enfileira. É o caminho que a UI chama — o usuário
 * responde e a tela fecha na hora, independente de rede.
 */
export async function submitFeedback(userId: string, item: PendingFeedback): Promise<void> {
  try {
    const { error } = await supabase.from('feedback_responses').insert(item);
    if (error) await enqueueFeedback(userId, item);
  } catch {
    await enqueueFeedback(userId, item);
  }
}

export async function clearFeedbackQueue(userId: string): Promise<void> {
  try {
    await AsyncStorage.removeItem(keyFor(userId));
  } catch {
    // idem: melhor esforço
  }
}
