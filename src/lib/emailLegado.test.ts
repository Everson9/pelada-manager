import { deveTrancar, type MigracaoEmailLegado } from './emailLegado';

const AGORA = Date.parse('2026-09-10T12:00:00Z');
const ONTEM = '2026-09-09T12:00:00Z';
const AMANHA = '2026-09-11T12:00:00Z';

describe('deveTrancar', () => {
  it('não tranca quem nunca foi conta legada', () => {
    expect(deveTrancar(null, AGORA)).toBe(false);
  });

  it('não tranca dentro do prazo', () => {
    expect(deveTrancar({ status: 'pending', grace_ends_at: AMANHA }, AGORA)).toBe(false);
  });

  it('tranca depois do prazo, tenha ou não pedido o link', () => {
    expect(deveTrancar({ status: 'pending', grace_ends_at: ONTEM }, AGORA)).toBe(true);
    expect(deveTrancar({ status: 'confirmation_sent', grace_ends_at: ONTEM }, AGORA)).toBe(true);
  });

  it('destranca no instante em que a confirmação chega — a saída do modal', () => {
    // Este é o caso que estava quebrado: o componente só sabia ligar a trava.
    // Quem confirmava pelo link no navegador do celular continuava preso.
    expect(deveTrancar({ status: 'completed', grace_ends_at: ONTEM }, AGORA)).toBe(false);
  });

  it('não tranca com data ilegível', () => {
    const torta = { status: 'pending', grace_ends_at: 'Sábado' } as unknown as MigracaoEmailLegado;
    expect(deveTrancar(torta, AGORA)).toBe(false);
  });

  it('tranca no segundo exato do vencimento', () => {
    expect(deveTrancar({ status: 'pending', grace_ends_at: '2026-09-10T12:00:00Z' }, AGORA)).toBe(true);
  });
});
