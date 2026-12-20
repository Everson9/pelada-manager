import { tribunalStatus, podeMarcarProximaPelada, nasceuFechada } from './tribunalStatus';

const AGORA = new Date('2026-08-22T12:00:00Z');
const daquiUmaHora = '2026-08-22T13:00:00Z';
const umaHoraAtras = '2026-08-22T11:00:00Z';

describe('tribunalStatus', () => {
  it('votação aberta é votação aberta, com ou sem pendência', () => {
    expect(tribunalStatus({ fechaEm: daquiUmaHora, pendentes: 0, agora: AGORA })).toEqual({
      fase: 'votando',
      revisao: false,
    });
    expect(tribunalStatus({ fechaEm: daquiUmaHora, pendentes: 3, agora: AGORA })).toEqual({
      fase: 'votando',
      revisao: false,
    });
  });

  it('marca a hora de revisão quando o último já concluiu', () => {
    const status = tribunalStatus({
      fechaEm: daquiUmaHora,
      revisaoComecouEm: '2026-08-22T11:59:00Z',
      pendentes: 0,
      agora: AGORA,
    });
    expect(status).toEqual({ fase: 'votando', revisao: true });
  });

  // O ponto da spec: o relógio sozinho não finaliza mais.
  it('prazo vencido com contestação pendente fica esperando a diretoria', () => {
    expect(tribunalStatus({ fechaEm: umaHoraAtras, pendentes: 2, agora: AGORA })).toEqual({
      fase: 'esperando_diretoria',
      pendentes: 2,
    });
  });

  it('prazo vencido e nada pendente finaliza', () => {
    expect(tribunalStatus({ fechaEm: umaHoraAtras, pendentes: 0, agora: AGORA })).toEqual({
      fase: 'finalizado',
    });
  });
});

describe('podeMarcarProximaPelada', () => {
  it('só com o Tribunal finalizado', () => {
    expect(podeMarcarProximaPelada({ fase: 'finalizado' })).toBe(true);
    expect(podeMarcarProximaPelada({ fase: 'votando', revisao: true })).toBe(false);
    expect(podeMarcarProximaPelada({ fase: 'esperando_diretoria', pendentes: 1 })).toBe(false);
  });
});

describe('nasceuFechada (TER-03)', () => {
  it('carimbos iguais = a votação nunca abriu', () => {
    const t = '2026-08-22T13:01:45.345Z';
    expect(nasceuFechada({ fechaEm: t, terminouEm: t })).toBe(true);
  });

  it('janela estendida = abriu normalmente', () => {
    expect(
      nasceuFechada({
        terminouEm: '2026-08-22T13:01:45.345Z',
        fechaEm: '2026-08-22T18:01:45.345Z',
      })
    ).toBe(false);
  });

  // A rodada real de 22/08: 5h de janela, então NÃO nasceu fechada — o dono
  // achou que sim por outro motivo (não estava escalado e, como foi ele quem
  // finalizou, não recebeu o convite pra votar).
  it('a rodada de 22/08 não nasceu fechada', () => {
    expect(
      nasceuFechada({
        terminouEm: '2026-08-22T13:01:45.345281Z',
        fechaEm: '2026-08-22T18:01:45.345281Z',
      })
    ).toBe(false);
  });

  it('carimbo inválido não vira alarme falso', () => {
    expect(nasceuFechada({ fechaEm: 'nada', terminouEm: 'nada' })).toBe(false);
  });
});
