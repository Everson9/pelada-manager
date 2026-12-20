import { canPrompt, type FeedbackPromptContext, type FeedbackPromptState } from './feedbackPrompt';

const NOW = new Date('2026-09-01T12:00:00Z').getTime();
const DAY = 86_400_000;

function state(overrides: Partial<FeedbackPromptState> = {}): FeedbackPromptState {
  return {
    nextEligibleAt: new Date(NOW - DAY).toISOString(),
    consecutiveDismissals: 0,
    optedOut: false,
    askedKeys: [],
    ...overrides,
  };
}

function context(overrides: Partial<FeedbackPromptContext> = {}): FeedbackPromptContext {
  return {
    now: NOW,
    featureKey: 'rodada_encerrada',
    state: state(),
    accountCreatedAt: new Date(NOW - 60 * DAY).toISOString(),
    distinctUseDays: 12,
    route: 'peladas',
    liveMatch: false,
    legacyGateVisible: false,
    lastErrorAt: null,
    promptedThisSession: false,
    ...overrides,
  };
}

describe('canPrompt', () => {
  it('permite quando tudo está elegível', () => {
    expect(canPrompt(context()).allowed).toBe(true);
  });

  it('nunca pergunta durante partida ao vivo', () => {
    expect(canPrompt(context({ liveMatch: true }))).toEqual({ allowed: false, reason: 'partida ao vivo' });
  });

  // O Success Criteria da spec pede este teste por escrito: "zero pedido
  // exibido durante fluxo de cobrança — verificado por teste, não por leitura".
  it.each(['financeiro', '/financeiro', 'checkout-success', 'checkout-cancel', 'login', 'reset-password', 'invite', 'auth-handoff'])(
    'nunca pergunta na rota %s',
    (route) => {
      expect(canPrompt(context({ route })).allowed).toBe(false);
    }
  );

  it('trata sub-rota de rota proibida como proibida', () => {
    expect(canPrompt(context({ route: 'invite/abc123' })).allowed).toBe(false);
  });

  it('pergunta normalmente em rota não listada', () => {
    expect(canPrompt(context({ route: 'ranking' })).allowed).toBe(true);
  });

  it('nunca pergunta com o bloqueio de e-mail legado no ar', () => {
    expect(canPrompt(context({ legacyGateVisible: true })).allowed).toBe(false);
  });

  it('não pergunta nos 60 s seguintes a um erro', () => {
    expect(canPrompt(context({ lastErrorAt: NOW - 30_000 })).allowed).toBe(false);
  });

  it('volta a permitir passados os 60 s do erro', () => {
    expect(canPrompt(context({ lastErrorAt: NOW - 61_000 })).allowed).toBe(true);
  });

  it('não pergunta a conta com menos de 7 dias', () => {
    expect(canPrompt(context({ accountCreatedAt: new Date(NOW - 6 * DAY).toISOString() })).allowed).toBe(false);
  });

  // Sete dias de calendário não fazem um usuário; três aberturas sim.
  it('não pergunta a quem abriu o app em menos de 3 dias distintos', () => {
    expect(canPrompt(context({ distinctUseDays: 2 })).allowed).toBe(false);
  });

  it('respeita o teto de um pedido por sessão', () => {
    expect(canPrompt(context({ promptedThisSession: true })).allowed).toBe(false);
  });

  it('nunca repete a mesma funcionalidade', () => {
    expect(canPrompt(context({ state: state({ askedKeys: ['rodada_encerrada'] }) })).allowed).toBe(false);
  });

  it('permite outra funcionalidade ainda não perguntada', () => {
    const decision = canPrompt(context({ featureKey: 'times_automaticos', state: state({ askedKeys: ['rodada_encerrada'] }) }));
    expect(decision.allowed).toBe(true);
  });

  it('cala enquanto next_eligible_at estiver no futuro', () => {
    const silenced = state({ nextEligibleAt: new Date(NOW + 10 * DAY).toISOString() });
    expect(canPrompt(context({ state: silenced }))).toEqual({ allowed: false, reason: 'em período de silêncio' });
  });

  it('volta a permitir quando o prazo vence', () => {
    const expired = state({ nextEligibleAt: new Date(NOW - 1_000).toISOString() });
    expect(canPrompt(context({ state: expired })).allowed).toBe(true);
  });

  it('permite quem nunca foi perguntado (sem linha de estado)', () => {
    expect(canPrompt(context({ state: null })).allowed).toBe(true);
  });

  describe('opt-out', () => {
    it('silencia todos os gatilhos', () => {
      expect(canPrompt(context({ state: state({ optedOut: true }) })).allowed).toBe(false);
    });

    // Vale inclusive para o espontâneo: quem pediu silêncio não deve ver a
    // entrada de opinião piscando em lugar nenhum.
    it('silencia também o pedido espontâneo', () => {
      const decision = canPrompt(context({ featureKey: 'espontaneo', state: state({ optedOut: true }) }));
      expect(decision.allowed).toBe(false);
    });
  });

  describe('pedido espontâneo', () => {
    it('ignora o orçamento de interrupção', () => {
      const silenced = state({ nextEligibleAt: new Date(NOW + 100 * DAY).toISOString(), askedKeys: ['espontaneo'] });
      const decision = canPrompt(context({ featureKey: 'espontaneo', state: silenced, promptedThisSession: true }));
      expect(decision.allowed).toBe(true);
    });

    // Mas não ignora as zonas proibidas de verdade: quem tocou em "enviar
    // opinião" no meio de uma partida ao vivo ainda assim não deve ser levado
    // para outra tela... exceto que aqui ele pediu. Esta é a única regra que o
    // espontâneo relaxa de propósito, e fica registrada para não surpreender.
    it('vale mesmo em partida ao vivo, porque foi o usuário quem pediu', () => {
      expect(canPrompt(context({ featureKey: 'espontaneo', liveMatch: true })).allowed).toBe(true);
    });
  });
});
