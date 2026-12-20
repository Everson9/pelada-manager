import { effectiveSorteioOptions, isSubscriptionLive } from './proEntitlement';
import type { Pelada, Subscription } from './types';

const NOW = Date.parse('2026-08-15T12:00:00Z');

function sub(partial: Partial<Subscription>): Subscription {
  return { scope: 'pelada', scopeId: 'p1', status: 'active', provider: 'stripe', isComp: false, ...partial };
}

describe('isSubscriptionLive', () => {
  it('accepts active and trialing without a period end', () => {
    expect(isSubscriptionLive(sub({ status: 'active' }), NOW)).toBe(true);
    expect(isSubscriptionLive(sub({ status: 'trialing' }), NOW)).toBe(true);
  });

  it('rejects every non-live status, past_due included', () => {
    for (const status of ['past_due', 'canceled', 'incomplete'] as const) {
      expect(isSubscriptionLive(sub({ status }), NOW)).toBe(false);
    }
  });

  // Este é o caso que motivou o alinhamento: o cliente olhava só o status e
  // liberava a interface enquanto o banco (que também checa o período) já
  // recusava a escrita.
  it('rejects an active subscription whose period already ended', () => {
    expect(isSubscriptionLive(sub({ currentPeriodEnd: '2026-08-14T12:00:00Z' }), NOW)).toBe(false);
  });

  it('accepts an active subscription whose period is still running', () => {
    expect(isSubscriptionLive(sub({ currentPeriodEnd: '2026-09-14T12:00:00Z' }), NOW)).toBe(true);
  });

  it('accepts when the period end is unparseable rather than locking a payer out', () => {
    expect(isSubscriptionLive(sub({ currentPeriodEnd: 'sei lá' }), NOW)).toBe(true);
  });

  // Cancelar não deve cortar o que já foi pago (mesma lógica de
  // Netflix/Spotify) — o dono pediu isso depois de testar o checkout Asaas
  // de verdade e notar que cancelar no meio do mês pago perdia os dias
  // restantes sem reembolso nenhum.
  it('keeps a canceled subscription live until the paid period actually ends', () => {
    expect(isSubscriptionLive(sub({ status: 'canceled', currentPeriodEnd: '2026-09-14T12:00:00Z' }), NOW)).toBe(true);
  });

  it('rejects a canceled subscription once the paid period has passed', () => {
    expect(isSubscriptionLive(sub({ status: 'canceled', currentPeriodEnd: '2026-08-14T12:00:00Z' }), NOW)).toBe(false);
  });

  it('rejects a canceled subscription with no period end at all', () => {
    expect(isSubscriptionLive(sub({ status: 'canceled' }), NOW)).toBe(false);
  });
});

describe('effectiveSorteioOptions', () => {
  const proPelada = {
    sorteioOrdemChegadaEnabled: false,
    sorteioClassificacaoEnabled: true,
    sorteioMensalistaPrioridade: true,
    sorteioMensalistaCutoffHora: '18:50',
  } as Pelada;

  it('reads the saved columns when the pelada is Pro', () => {
    expect(effectiveSorteioOptions(proPelada, true)).toEqual({
      ordemChegada: false,
      classificacao: true,
      mensalistaPrioridade: true,
      mensalistaCutoffHora: '18:50',
    });
  });

  // Uma pelada que FOI Pro mantém as colunas gravadas. Sem forçar o padrão
  // aqui, ela continuaria rebalanceando por estrelas e dando prioridade de
  // mensalista de graça.
  it('forces the plain draw in a free pelada even with every toggle stored as on', () => {
    expect(effectiveSorteioOptions(proPelada, false)).toEqual({
      ordemChegada: true,
      classificacao: false,
      mensalistaPrioridade: false,
    });
  });

  it('falls back to the historical defaults for a Pro pelada with nothing set', () => {
    expect(effectiveSorteioOptions(null, true)).toEqual({
      ordemChegada: true,
      classificacao: true,
      mensalistaPrioridade: false,
      mensalistaCutoffHora: undefined,
    });
  });
});
