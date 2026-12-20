import AsyncStorage from '@react-native-async-storage/async-storage';
import { initialAppState } from './reducer';
import type { AppState } from './types';

// Bump the suffix whenever AppState's shape changes incompatibly — stale cached
// data in an old shape must not be hydrated into the new reducer.
const STORAGE_PREFIX = 'pelada-manager:app-state:v2';

function keyFor(userId: string): string {
  return `${STORAGE_PREFIX}:${userId}`;
}

function isValidShape(value: unknown): value is AppState {
  if (!value || typeof value !== 'object') return false;
  const v = value as Partial<AppState>;
  return Array.isArray(v.peladas) && Array.isArray(v.members) && Array.isArray(v.events);
}

/** Completa o que o cache não tem.
 *
 *  `isValidShape` guarda a forma antiga: exige `peladas`, `members` e `events`
 *  e deixa passar todo o resto. Só que `AppState` ganhou coleções depois que a
 *  chave `v2` foi criada — `subscriptions` é a mais nova — e um cache gravado
 *  antes delas hidrata sem o campo. Quem lê direto (`state.subscriptions.some`
 *  no PaywallCard) estoura, e o erro chegou duas vezes ao `app_errors`, de
 *  bundles diferentes: `undefined is not an object (evaluating
 *  'H.subscriptions.some')`.
 *
 *  Subir a chave para `v3` resolveria uma vez e cobraria a pelada offline de
 *  todo mundo. Completar a partir do `initialAppState` resolve **este** campo e
 *  os próximos: quem acrescentar uma coleção nova ao estado não precisa
 *  lembrar de nada aqui. Campo presente no cache vence; ausente ou com tipo
 *  errado cai no padrão, que é o mesmo estado de quem nunca abriu o app. */
function completaEstado(parcial: AppState): AppState {
  const completo = { ...initialAppState, ...parcial } as Record<string, unknown>;
  for (const [chave, padrao] of Object.entries(initialAppState)) {
    if (Array.isArray(padrao) && !Array.isArray(completo[chave])) completo[chave] = padrao;
  }
  return completo as unknown as AppState;
}

/** State is cached per authenticated user id so a shared device never leaks one account's peladas into another's session. */
export async function loadState(userId: string): Promise<AppState | null> {
  try {
    const raw = await AsyncStorage.getItem(keyFor(userId));
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    return isValidShape(parsed) ? completaEstado(parsed) : null;
  } catch {
    return null;
  }
}

export async function saveState(userId: string, state: AppState): Promise<void> {
  try {
    await AsyncStorage.setItem(keyFor(userId), JSON.stringify(state));
  } catch {
    // storage write failed (e.g. full disk) — session continues in-memory, no user-facing error per design
  }
}

// Cached separately from AppState (not persisted by the reducer's HYDRATE) so
// a cold app start can render dono/diretoria-gated buttons immediately from
// last-known-good, instead of everyone looking like a plain membro for the
// several seconds pullMyOrganizerPeladaIds' network round-trip takes.
function organizerIdsKeyFor(userId: string): string {
  return `pelada-manager:organizer-ids:v1:${userId}`;
}

export async function loadOrganizerPeladaIds(userId: string): Promise<string[]> {
  try {
    const raw = await AsyncStorage.getItem(organizerIdsKeyFor(userId));
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.filter((id): id is string => typeof id === 'string') : [];
  } catch {
    return [];
  }
}

export async function saveOrganizerPeladaIds(userId: string, ids: string[]): Promise<void> {
  try {
    await AsyncStorage.setItem(organizerIdsKeyFor(userId), JSON.stringify(ids));
  } catch {
    // storage write failed — next successful pullRemote will retry the save
  }
}

