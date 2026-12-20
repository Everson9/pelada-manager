import { calculaCortePagamento, cortePagamentoJaVencido } from './cortePagamento';

// Quinta, 27/08/2026, 15:00 local.
const AGORA = new Date(2026, 7, 27, 15, 0);

describe('calculaCortePagamento', () => {
  it('rodada futura fecha no dia anterior', () => {
    const corte = calculaCortePagamento('30/08/2026', '19:00', AGORA)!;
    expect(corte).toEqual(new Date(2026, 7, 29, 19, 0));
  });

  it('rodada de hoje fecha HOJE, no mesmo horário', () => {
    // Antes, isto caía em 26/08 19:00 — vencido antes de a rodada existir.
    const corte = calculaCortePagamento('27/08/2026', '19:00', AGORA)!;
    expect(corte).toEqual(new Date(2026, 7, 27, 19, 0));
  });

  it('atravessa a virada do mês sem estragar a data', () => {
    const corte = calculaCortePagamento('01/09/2026', '19:00', AGORA)!;
    expect(corte).toEqual(new Date(2026, 7, 31, 19, 0));
  });

  it('devolve nulo para data ou hora ilegível', () => {
    expect(calculaCortePagamento('Sábado', '19:00', AGORA)).toBeNull();
    expect(calculaCortePagamento('30/08/2026', 'depois', AGORA)).toBeNull();
  });
});

describe('cortePagamentoJaVencido', () => {
  it('rodada de hoje marcada ANTES do prazo abre a lista normal', () => {
    const corte = calculaCortePagamento('27/08/2026', '19:00', AGORA);
    expect(cortePagamentoJaVencido(corte, AGORA)).toBe(false);
  });

  it('rodada de hoje marcada DEPOIS do prazo avisa que já venceu', () => {
    const tarde = new Date(2026, 7, 27, 21, 0);
    const corte = calculaCortePagamento('27/08/2026', '19:00', tarde);
    expect(cortePagamentoJaVencido(corte, tarde)).toBe(true);
  });

  it('rodada futura nunca nasce vencida', () => {
    const corte = calculaCortePagamento('30/08/2026', '19:00', AGORA);
    expect(cortePagamentoJaVencido(corte, AGORA)).toBe(false);
  });

  it('sem prazo calculado, não avisa nada', () => {
    expect(cortePagamentoJaVencido(null, AGORA)).toBe(false);
  });
});
