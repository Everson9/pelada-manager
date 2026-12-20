import AsyncStorage from '@react-native-async-storage/async-storage';

import { enqueueFeedback, flushFeedbackQueue, submitFeedback, clearFeedbackQueue, FEEDBACK_QUEUE_LIMIT, type PendingFeedback } from './feedbackQueue';
import { supabase } from '@/src/lib/supabase';

jest.mock('@/src/lib/supabase', () => ({ supabase: { from: jest.fn() } }));

const USER_ID = 'user-1';
const QUEUE_KEY = `pelada-manager:feedback-queue:v1:${USER_ID}`;

function item(index: number): PendingFeedback {
  return {
    feature_key: 'rodada_encerrada',
    sentiment: 'positivo',
    comment: `comentário ${index}`,
    route: 'peladas',
    pelada_id: null,
    role: 'membro',
    app_version: '1.0.0',
    runtime_id: null,
    platform: 'native',
    collected_at: new Date(1_700_000_000_000 + index).toISOString(),
  };
}

function mockInsert(result: { error: unknown }) {
  const insert = jest.fn().mockResolvedValue(result);
  (supabase.from as jest.Mock).mockReturnValue({ insert });
  return insert;
}

async function queued(): Promise<PendingFeedback[]> {
  const raw = await AsyncStorage.getItem(QUEUE_KEY);
  return raw ? JSON.parse(raw) : [];
}

describe('feedbackQueue', () => {
  afterEach(async () => {
    await clearFeedbackQueue(USER_ID);
    jest.clearAllMocks();
  });

  it('mantém os mais NOVOS ao estourar o teto', async () => {
    for (let index = 0; index < FEEDBACK_QUEUE_LIMIT + 5; index += 1) {
      await enqueueFeedback(USER_ID, item(index));
    }
    const stored = await queued();
    expect(stored).toHaveLength(FEEDBACK_QUEUE_LIMIT);
    // Opinião velha de um app que já mudou vale menos que a de agora.
    expect(stored[0].comment).toBe('comentário 5');
    expect(stored[stored.length - 1].comment).toBe(`comentário ${FEEDBACK_QUEUE_LIMIT + 4}`);
  });

  it('submitFeedback envia direto quando a rede responde', async () => {
    const insert = mockInsert({ error: null });
    await submitFeedback(USER_ID, item(1));
    expect(insert).toHaveBeenCalledTimes(1);
    expect(await queued()).toHaveLength(0);
  });

  it('submitFeedback enfileira quando o insert falha', async () => {
    mockInsert({ error: { message: 'offline' } });
    await submitFeedback(USER_ID, item(1));
    expect(await queued()).toHaveLength(1);
  });

  it('submitFeedback enfileira quando a chamada lança', async () => {
    (supabase.from as jest.Mock).mockImplementation(() => { throw new Error('sem rede'); });
    await submitFeedback(USER_ID, item(1));
    expect(await queued()).toHaveLength(1);
  });

  it('flush esvazia a fila quando tudo sobe', async () => {
    mockInsert({ error: { message: 'offline' } });
    await submitFeedback(USER_ID, item(1));
    await submitFeedback(USER_ID, item(2));
    expect(await queued()).toHaveLength(2);

    mockInsert({ error: null });
    await flushFeedbackQueue(USER_ID);
    expect(await queued()).toHaveLength(0);
  });

  it('flush com rede falhando preserva a fila e não lança', async () => {
    mockInsert({ error: { message: 'offline' } });
    await submitFeedback(USER_ID, item(1));
    await expect(flushFeedbackQueue(USER_ID)).resolves.toBeUndefined();
    expect(await queued()).toHaveLength(1);
  });

  it('flush em fila vazia não chama a rede', async () => {
    const insert = mockInsert({ error: null });
    await flushFeedbackQueue(USER_ID);
    expect(insert).not.toHaveBeenCalled();
  });
});
