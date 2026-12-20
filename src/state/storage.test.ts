import AsyncStorage from '@react-native-async-storage/async-storage';
import { loadState, saveState } from './storage';
import type { AppState } from './types';

const USER_ID = 'user-1';

const sample: AppState = {
  peladas: [{ id: 'pelada-1', name: 'Pelada dos Amigos' }],
  activePeladaId: 'pelada-1',
  members: [{ id: 'member-1', peladaId: 'pelada-1', name: 'João' }],
  events: [
    {
      id: 'evt-1',
      peladaId: 'pelada-1',
      date: '2026-07-20',
      local: 'Quadra do Bairro',
      started: false,
      participants: [{ memberId: 'member-1', status: 'confirmou' }],
    },
  ],
  history: [],
  voteAverages: [],
  vetoCounts: [],
  voteProgress: [],
  voteCompletions: [],
  subscriptions: [],
  trialsUsados: [],
};

describe('storage', () => {
  afterEach(async () => {
    await AsyncStorage.clear();
  });

  it('returns null when nothing stored', async () => {
    const result = await loadState(USER_ID);
    expect(result).toBeNull();
  });

  it('saves and loads state round-trip', async () => {
    await saveState(USER_ID, sample);
    const result = await loadState(USER_ID);
    expect(result).toEqual(sample);
  });

  it('scopes state per user id — different users do not see each other\'s cache', async () => {
    await saveState(USER_ID, sample);
    const result = await loadState('other-user');
    expect(result).toBeNull();
  });

  it('returns null on malformed JSON instead of throwing', async () => {
    await AsyncStorage.setItem(`pelada-manager:app-state:v2:${USER_ID}`, '{not valid json');
    const result = await loadState(USER_ID);
    expect(result).toBeNull();
  });

  it('returns null on stale/incompatible cached shape instead of crashing downstream', async () => {
    await AsyncStorage.setItem(
      `pelada-manager:app-state:v2:${USER_ID}`,
      JSON.stringify({ pelada: { id: 'x', name: 'old shape' }, members: [], currentEvent: null })
    );
    const result = await loadState(USER_ID);
    expect(result).toBeNull();
  });
});

describe('cache gravado antes de um campo existir', () => {
  it('hidrata com as coleções novas vazias em vez de undefined', async () => {
    // Exatamente o que estava no aparelho de quem instalou antes de
    // `subscriptions` existir: forma válida pelo gate antigo, campo ausente.
    const { subscriptions: _ignorado, ...antigo } = sample;
    await AsyncStorage.setItem(
      `pelada-manager:app-state:v2:${USER_ID}`,
      JSON.stringify(antigo)
    );

    const loaded = await loadState(USER_ID);

    expect(loaded).not.toBeNull();
    // `state.subscriptions.some(...)` no PaywallCard derrubava a tela aqui.
    expect(loaded!.subscriptions).toEqual([]);
    expect(loaded!.peladas).toEqual(sample.peladas);
  });

  it('não confia em campo com o tipo errado', async () => {
    await AsyncStorage.setItem(
      `pelada-manager:app-state:v2:${USER_ID}`,
      JSON.stringify({ ...sample, voteAverages: null })
    );

    const loaded = await loadState(USER_ID);

    expect(loaded!.voteAverages).toEqual([]);
  });

  it('preserva o que o cache já tem', async () => {
    await saveState(USER_ID, sample);

    const loaded = await loadState(USER_ID);

    expect(loaded).toEqual(sample);
  });
});
