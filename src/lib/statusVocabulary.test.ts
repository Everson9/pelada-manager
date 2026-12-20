import { statusVocabulary } from './statusVocabulary';

describe('statusVocabulary', () => {
  it('fala de pagamento onde a pelada cobra', () => {
    const v = statusVocabulary(true);
    expect(v.aguardando).toBe('Fila de espera');
    expect(v.aguardandoDetalhe).toContain('pagamento');
    expect(v.confirmado).toBe('Confirmado (pago)');
  });

  // Inventar cobranca numa pelada sem valor e o mesmo defeito que o A2 corrigiu
  // no rotulo de capacidade: o app anunciava divida que ninguem tinha.
  it('nao menciona pagamento onde a pelada nao cobra', () => {
    const v = statusVocabulary(false);
    for (const texto of [v.aguardando, v.aguardandoDetalhe, v.confirmado]) {
      expect(texto.toLowerCase()).not.toContain('pag');
    }
  });

  it('quem esta dentro continua sendo chamado de confirmado nos dois casos', () => {
    expect(statusVocabulary(true).confirmado).toContain('Confirmado');
    expect(statusVocabulary(false).confirmado).toContain('Confirmado');
  });
});
