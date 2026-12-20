import { canOfferPush, MAX_OFFERS, OFFER_COOLDOWN_MS, type PushOfferContext } from './pushPrompt';

const AGORA = Date.parse('2026-08-27T12:00:00Z');

function contexto(overrides: Partial<PushOfferContext> = {}): PushOfferContext {
  return {
    now: AGORA,
    permission: 'default',
    state: { count: 0, lastAt: null },
    liveMatch: false,
    legacyGateVisible: false,
    route: 'roster',
    offeredThisSession: false,
    ...overrides,
  };
}

describe('canOfferPush', () => {
  it('convida quem nunca foi perguntado', () => {
    expect(canOfferPush(contexto()).allowed).toBe(true);
  });

  it('não convida quem já recebe notificação', () => {
    expect(canOfferPush(contexto({ permission: 'granted' })).allowed).toBe(false);
  });

  it('não insiste com quem negou no sistema — o diálogo nem apareceria', () => {
    expect(canOfferPush(contexto({ permission: 'denied' })).allowed).toBe(false);
  });

  it('não convida onde push não existe', () => {
    expect(canOfferPush(contexto({ permission: 'unsupported' })).allowed).toBe(false);
  });

  it('para depois do teto de convites', () => {
    const state = { count: MAX_OFFERS, lastAt: AGORA - OFFER_COOLDOWN_MS - 1 };
    expect(canOfferPush(contexto({ state })).allowed).toBe(false);
  });

  it('respeita o silêncio entre um convite e outro', () => {
    const state = { count: 1, lastAt: AGORA - OFFER_COOLDOWN_MS + 1000 };
    expect(canOfferPush(contexto({ state })).allowed).toBe(false);
  });

  it('volta a convidar depois do silêncio, dentro do teto', () => {
    const state = { count: 1, lastAt: AGORA - OFFER_COOLDOWN_MS - 1000 };
    expect(canOfferPush(contexto({ state })).allowed).toBe(true);
  });

  it('nunca interrompe partida ao vivo', () => {
    expect(canOfferPush(contexto({ liveMatch: true })).allowed).toBe(false);
  });

  it('nunca aparece por cima do bloqueio de e-mail legado', () => {
    expect(canOfferPush(contexto({ legacyGateVisible: true })).allowed).toBe(false);
  });

  it.each(['financeiro', 'checkout-success', 'login', '/invite/abc'])(
    'não aparece na rota %s',
    (route) => {
      expect(canOfferPush(contexto({ route })).allowed).toBe(false);
    }
  );

  it('só convida uma vez por sessão', () => {
    expect(canOfferPush(contexto({ offeredThisSession: true })).allowed).toBe(false);
  });
});
