import { capacityLabel, capacityLabelComGol, orderConfirmed, orderConfirmedPriority, orderConfirmedWithTiers, reserveGoalkeeperSlots, sectionCount } from './confirmation';
import type { MemberTier, Participant } from '@/src/state/types';

const participant = (
  memberId: string,
  status: Participant['status'],
  confirmouEm?: string,
  pagouEm?: string
): Participant => ({ memberId, status, confirmouEm, pagouEm });

describe('orderConfirmed', () => {
  const cutoff = '2026-07-20T19:00:00.000Z';

  it('uses confirmation order before the cutoff and caps the reserved places', () => {
    const result = orderConfirmed(
      [
        participant('late', 'confirmou', '2026-07-20T18:02:00.000Z'),
        participant('first', 'confirmado', '2026-07-20T18:00:00.000Z', '2026-07-20T18:03:00.000Z'),
        participant('second', 'confirmou', '2026-07-20T18:01:00.000Z'),
      ],
      2,
      cutoff,
      new Date('2026-07-20T18:59:00.000Z')
    );

    expect(result.map(({ participant: row, position }) => [row.memberId, position])).toEqual([
      ['first', 1],
      ['second', 2],
      ['late', null],
    ]);
  });

  it('uses payment order after the cutoff and removes unpaid players from reserved places', () => {
    const result = orderConfirmed(
      [
        participant('unpaid-first', 'confirmou', '2026-07-20T18:00:00.000Z'),
        participant('paid-late', 'confirmado', '2026-07-20T18:02:00.000Z', '2026-07-20T18:05:00.000Z'),
        participant('paid-first', 'confirmado', '2026-07-20T18:03:00.000Z', '2026-07-20T18:04:00.000Z'),
      ],
      2,
      cutoff,
      new Date('2026-07-20T19:00:00.000Z')
    );

    expect(result.map(({ participant: row, position }) => [row.memberId, position])).toEqual([
      ['paid-first', 1],
      ['paid-late', 2],
      ['unpaid-first', null],
    ]);
  });

  it('treats missing capacity as unlimited', () => {
    const result = orderConfirmed([
      participant('a', 'confirmou', '2026-07-20T18:00:00.000Z'),
      participant('b', 'confirmou', '2026-07-20T18:01:00.000Z'),
    ]);

    expect(result.map(({ position }) => position)).toEqual([1, 2]);
  });
});

describe('orderConfirmedWithTiers', () => {
  const tiers = (entries: [string, MemberTier][]) => new Map(entries);

  it('ranks mensalistas by confirmouEm only, ignoring corte_pagamento entirely', () => {
    const cutoff = '2026-07-20T19:00:00.000Z';
    const result = orderConfirmedWithTiers(
      [
        participant('m-late', 'confirmou', '2026-07-20T18:02:00.000Z'),
        participant('m-first', 'confirmado', '2026-07-20T18:00:00.000Z'),
      ],
      tiers([
        ['m-late', 'mensalista'],
        ['m-first', 'mensalista'],
      ]),
      2,
      undefined,
      cutoff,
      new Date('2026-07-21T00:00:00.000Z') // well after cutoff — irrelevant for mensalistas
    );

    expect(result.mensalistas.map(({ participant: p, position }) => [p.memberId, position])).toEqual([
      ['m-first', 1],
      ['m-late', 2],
    ]);
  });

  it('caps mensalistas at mensalistaLimit when the diarista pool has no spare slots', () => {
    const result = orderConfirmedWithTiers(
      [
        participant('m1', 'confirmado', '2026-07-20T18:00:00.000Z'),
        participant('m2', 'confirmou', '2026-07-20T18:01:00.000Z'),
        participant('d1', 'confirmou', '2026-07-20T18:00:30.000Z'),
      ],
      tiers([
        ['m1', 'mensalista'],
        ['m2', 'mensalista'],
        ['d1', 'diarista'],
      ]),
      1,
      1 // diaristaLimit already used up by d1 — no spare for m2 to spill into
    );

    expect(result.mensalistas.map(({ participant: p, position }) => [p.memberId, position])).toEqual([
      ['m1', 1],
      ['m2', null],
    ]);
    expect(result.diaristas.map(({ participant: p, position }) => [p.memberId, position])).toEqual([
      ['d1', 1],
    ]);
  });

  it('spills an overflow mensalista into an unfilled diarista slot, still FIFO by confirmouEm', () => {
    const result = orderConfirmedWithTiers(
      [
        participant('m1', 'confirmado', '2026-07-20T18:00:00.000Z'),
        participant('m2', 'confirmou', '2026-07-20T18:01:00.000Z'), // over mensalistaLimit
        participant('d1', 'confirmou', '2026-07-20T18:00:30.000Z'),
      ],
      tiers([
        ['m1', 'mensalista'],
        ['m2', 'mensalista'],
        ['d1', 'diarista'],
      ]),
      1, // mensalistaLimit
      5 // diaristaLimit — only 1 diarista confirmed, 4 slots spare
    );

    expect(result.mensalistas.map(({ participant: p, position }) => [p.memberId, position])).toEqual([
      ['m1', 1],
      ['m2', 2], // spilled into diarista's spare capacity, not waitlisted
    ]);
    // Spillover doesn't touch the diarista pool's own accounting — d1 still just #1/5.
    expect(result.diaristas.map(({ participant: p, position }) => [p.memberId, position])).toEqual([
      ['d1', 1],
    ]);
  });

  it('treats a missing/zero mensalistaLimit as zero slots, not unlimited', () => {
    const result = orderConfirmedWithTiers(
      [participant('m1', 'confirmado', '2026-07-20T18:00:00.000Z')],
      tiers([['m1', 'mensalista']]),
      undefined,
      undefined
    );

    expect(result.mensalistas).toEqual([
      { participant: expect.objectContaining({ memberId: 'm1' }), position: null, reason: 'capacidade' },
    ]);
  });
});

describe('orderConfirmedPriority', () => {
  const tiers = (entries: [string, MemberTier][]) => new Map(entries);

  it('gives every mensalista a slot before any diarista, capped by total capacidade', () => {
    const result = orderConfirmedPriority(
      [
        participant('m1', 'confirmado', '2026-07-20T18:00:00.000Z'),
        participant('m2', 'confirmou', '2026-07-20T18:01:00.000Z'),
        participant('d1', 'confirmou', '2026-07-20T18:00:00.000Z'), // earlier than both mensalistas
        participant('d2', 'confirmou', '2026-07-20T18:00:10.000Z'),
      ],
      tiers([
        ['m1', 'mensalista'],
        ['m2', 'mensalista'],
        ['d1', 'diarista'],
        ['d2', 'diarista'],
      ]),
      3 // capacidade total
    );

    expect(result.mensalistas.map(({ participant: p, position }) => [p.memberId, position])).toEqual([
      ['m1', 1],
      ['m2', 2],
    ]);
    // Only 1 slot left after the 2 mensalistas take theirs, despite d1/d2 confirming earlier.
    expect(result.diaristas.map(({ participant: p, position }) => [p.memberId, position])).toEqual([
      ['d1', 1],
      ['d2', null],
    ]);
  });

  it('waitlists mensalistas only once their own demand exceeds capacidade', () => {
    const result = orderConfirmedPriority(
      [
        participant('m1', 'confirmado', '2026-07-20T18:00:00.000Z'),
        participant('m2', 'confirmou', '2026-07-20T18:01:00.000Z'),
      ],
      tiers([
        ['m1', 'mensalista'],
        ['m2', 'mensalista'],
      ]),
      1
    );

    expect(result.mensalistas.map(({ participant: p, position }) => [p.memberId, position])).toEqual([
      ['m1', 1],
      ['m2', null],
    ]);
  });

  it('treats missing capacidade as unlimited for both pools', () => {
    const result = orderConfirmedPriority(
      [
        participant('m1', 'confirmou', '2026-07-20T18:00:00.000Z'),
        participant('d1', 'confirmou', '2026-07-20T18:00:00.000Z'),
      ],
      tiers([
        ['m1', 'mensalista'],
        ['d1', 'diarista'],
      ]),
      undefined
    );

    expect(result.mensalistas.map(({ position }) => position)).toEqual([1]);
    expect(result.diaristas.map(({ position }) => position)).toEqual([1]);
  });
});

describe('capacityLabel', () => {
  it('counts everyone as confirmed while the round still has room', () => {
    expect(capacityLabel(20, 25)).toBe('20 confirmados · 25 vagas');
  });

  it('reads the same when the round fills exactly', () => {
    expect(capacityLabel(25, 25)).toBe('25 confirmados · 25 vagas');
  });

  // The bug this replaced: 28 confirmations against 25 slots rendered
  // "28 confirmados · 25 vagas", counting the 3 overflow players as if they
  // had a place. Exceeding is allowed — the organizer sorts it out — but the
  // header has to say how many are over, which is the number they need.
  it('splits the overflow out instead of inflating the confirmed count', () => {
    expect(capacityLabel(28, 25)).toBe('25 confirmados · 25 vagas · 3 sem vaga');
  });

  it('treats a zero/negative capacity as no slots at all', () => {
    expect(capacityLabel(3, 0)).toBe('0 confirmados · 0 vagas · 3 sem vaga');
  });

  /**
   * O A2 (UAT 2026-08-22) dividia este texto em "pagos · a pagar". A divisão
   * saiu em 24/08 por decisão do dono: o rótulo aparece no card do próprio
   * membro e no modal "Minha participação", então era a pelada inteira vendo
   * quantos devem. Quem precisa desse número é a diretoria, e ela tem o
   * Financeiro.
   */
  // O cabeçalho da seção imprimia o total cru contra a capacidade, e o dono viu
  // "26/25" ao confirmar alguém com a quadra cheia — enquanto o rótulo, no mesmo
  // estado, dizia "25/25 · 1 sem vaga".
  describe('sectionCount', () => {
    it('nunca deixa o numerador passar do total', () => {
      expect(sectionCount(26, 25)).toBe('25/25 · 1 sem vaga');
    });

    it('cabendo, mostra a contagem normal', () => {
      expect(sectionCount(20, 25)).toBe('20/25');
      expect(sectionCount(25, 25)).toBe('25/25');
    });

    it('sem capacidade conhecida, nao inventa um teto', () => {
      expect(sectionCount(7)).toBe('7');
    });

    it('usa a mesma palavra do rotulo de capacidade para o excedente', () => {
      expect(sectionCount(30, 25)).toContain('sem vaga');
      expect(capacityLabel(30, 25)).toContain('sem vaga');
    });
  });

  describe('sem divisão por pagamento (decisão de 24/08)', () => {
    it('conta quem declarou e quem pagou sob a mesma ocupação', () => {
      expect(capacityLabel(2, 25)).toBe('2 confirmados · 25 vagas');
      expect(capacityLabel(20, 25)).toBe('20 confirmados · 25 vagas');
    });

    it('o excedente continua aparecendo ao lado', () => {
      expect(capacityLabel(28, 25)).toBe('25 confirmados · 25 vagas · 3 sem vaga');
    });

    it('nunca menciona dinheiro', () => {
      for (const texto of [capacityLabel(2, 25), capacityLabel(28, 25), capacityLabel(0, 25)]) {
        expect(texto.toLowerCase()).not.toContain('pag');
      }
    });
  });
});

describe('reserveGoalkeeperSlots (CAP-01/CAP-02)', () => {
  const gk = new Set(['g1', 'g2', 'g3', 'g4']);
  const p = (memberId: string, confirmouEm: string): Participant =>
    ({ memberId, status: 'confirmou', confirmouEm } as Participant);

  const pessoal = [
    p('l1', '2026-08-22T10:00:00Z'),
    p('g1', '2026-08-22T10:01:00Z'),
    p('l2', '2026-08-22T10:02:00Z'),
    p('g2', '2026-08-22T10:03:00Z'),
    p('g3', '2026-08-22T10:04:00Z'),
    p('g4', '2026-08-22T10:05:00Z'),
  ];

  it('sem cota de gol, nada muda — é o estado de toda pelada de hoje', () => {
    const r = reserveGoalkeeperSlots(pessoal, gk, 0);
    expect(r.goleiros).toEqual([]);
    expect(r.restante).toBe(pessoal);
  });

  it('cota nula tambem nao mexe em nada', () => {
    expect(reserveGoalkeeperSlots(pessoal, gk, undefined).restante).toBe(pessoal);
  });

  it('reserva os primeiros goleiros por ordem de confirmação', () => {
    const r = reserveGoalkeeperSlots(pessoal, gk, 2);
    expect(r.goleiros.map((e) => e.participant.memberId)).toEqual(['g1', 'g2']);
  });

  describe('dispensa da cota de gol por rodada (GD-01/GD-03/GD-04)', () => {
    const dispensando = (id: string) =>
      pessoal.map((x) => (x.memberId === id ? { ...x, golDispensado: true } : x));

    it('goleiro dispensado sai da disputa e a vaga vai pro proximo da ordem', () => {
      const r = reserveGoalkeeperSlots(dispensando('g1'), gk, 2);
      expect(r.goleiros.map((e) => e.participant.memberId)).toEqual(['g2', 'g3']);
    });

    it('o dispensado continua na rodada, so muda de fila', () => {
      const r = reserveGoalkeeperSlots(dispensando('g1'), gk, 2);
      expect(r.restante.map((x) => x.memberId)).toEqual(['l1', 'g1', 'l2', 'g4']);
    });

    it('dispensar todo mundo esvazia a cota sem derrubar ninguem da rodada', () => {
      const todos = pessoal.map((x) =>
        gk.has(x.memberId) ? { ...x, golDispensado: true } : x
      );
      const r = reserveGoalkeeperSlots(todos, gk, 3);
      expect(r.goleiros).toEqual([]);
      expect(r.restante).toHaveLength(pessoal.length);
    });

    it('sem dispensa nada muda em relacao ao comportamento anterior', () => {
      const r = reserveGoalkeeperSlots(pessoal, gk, 2);
      expect(r.goleiros.map((e) => e.participant.memberId)).toEqual(['g1', 'g2']);
    });
  });

  it('goleiro além da cota volta pro bolo e disputa vaga de linha', () => {
    const r = reserveGoalkeeperSlots(pessoal, gk, 2);
    const ids = r.restante.map((x) => x.memberId);
    expect(ids).toContain('g3');
    expect(ids).toContain('g4');
    expect(ids).not.toContain('g1');
    // E a ordem original é preservada, então ele compete pela hora que chegou.
    expect(ids).toEqual(['l1', 'l2', 'g3', 'g4']);
  });

  // O caso do dono: 23 de linha + 3 de gol, em vez de um 25 que ele recalculava
  // toda semana.
  it('goleiro nao rouba vaga de linha nem e' + "'" + ' empurrado por jogador de linha', () => {
    const { goleiros, restante } = reserveGoalkeeperSlots(pessoal, gk, 3);
    expect(goleiros).toHaveLength(3);
    const linha = orderConfirmed(restante, 2);
    // Só sobrou l1, l2 e g4 para 2 vagas de linha: g4 é o excedente por ter
    // confirmado por último, não por ser goleiro.
    expect(linha.filter((e) => e.position != null).map((e) => e.participant.memberId)).toEqual(['l1', 'l2']);
    expect(linha.find((e) => e.participant.memberId === 'g4')?.reason).toBe('capacidade');
  });

  it('pelada sem nenhum goleiro marcado não quebra', () => {
    const r = reserveGoalkeeperSlots(pessoal, new Set(), 3);
    expect(r.goleiros).toEqual([]);
    expect(r.restante).toBe(pessoal);
  });
});

describe('capacityLabelComGol (CAP-05)', () => {
  it('mostra as duas cotas', () => {
    expect(capacityLabelComGol(20, 23, 2, 3)).toBe('20/23 linha · 2/3 gol');
  });

  it('excedente de linha aparece separado', () => {
    expect(capacityLabelComGol(26, 23, 3, 3)).toBe('23/23 linha · 3/3 gol · 3 sem vaga');
  });

  it('nunca mostra mais confirmados do que vagas na parte de dentro', () => {
    expect(capacityLabelComGol(30, 10, 9, 2)).toBe('10/10 linha · 2/2 gol · 20 sem vaga');
  });
});

/**
 * "Quero que, se o usuário mudar algo, as informações se adaptem" — pedido do
 * dono, 2026-08-23: *"se eu abrir +1 vaga pra goleiro, o fulano já vai pra lá,
 * que era goleiro, e sai da linha"*.
 *
 * A adaptação não precisa de código de migração porque **nada é armazenado**: a
 * divisão é recalculada a cada render a partir da cota. Estes testes existem pra
 * garantir que ninguém introduza um cache "pra otimizar" e quebre isso.
 */
describe('mudar a cota no meio da confirmação (CAP-02)', () => {
  const gk = new Set(['g1', 'g2']);
  const p = (memberId: string, confirmouEm: string): Participant =>
    ({ memberId, status: 'confirmou', confirmouEm } as Participant);
  const pessoal = [
    p('g1', '2026-08-22T10:00:00Z'),
    p('l1', '2026-08-22T10:01:00Z'),
    p('l2', '2026-08-22T10:02:00Z'),
    p('g2', '2026-08-22T10:03:00Z'),
  ];

  const comCota = (cota: number, vagasDeLinha: number) => {
    const { goleiros, restante } = reserveGoalkeeperSlots(pessoal, gk, cota);
    const linha = orderConfirmed(restante, vagasDeLinha);
    return {
      noGol: goleiros.map((e) => e.participant.memberId),
      naLinha: linha.filter((e) => e.position != null).map((e) => e.participant.memberId),
      naEspera: linha.filter((e) => e.position == null).map((e) => e.participant.memberId),
    };
  };

  it('com 1 vaga de gol, o segundo goleiro ocupa vaga de LINHA', () => {
    const r = comCota(1, 3);
    expect(r.noGol).toEqual(['g1']);
    expect(r.naLinha).toEqual(['l1', 'l2', 'g2']);
    expect(r.naEspera).toEqual([]);
  });

  it('abrindo +1 vaga de gol, ele SAI da linha e vai pro gol na hora', () => {
    const r = comCota(2, 3);
    expect(r.noGol).toEqual(['g1', 'g2']);
    expect(r.naLinha).toEqual(['l1', 'l2']);
    // E a vaga de linha que ele ocupava fica livre — é o efeito que o dono
    // descreveu, e ele acontece sozinho.
    expect(r.naLinha).not.toContain('g2');
  });

  it('fechando a cota de gol, os dois voltam a disputar a linha', () => {
    const r = comCota(0, 3);
    expect(r.noGol).toEqual([]);
    expect(r.naLinha).toEqual(['g1', 'l1', 'l2']);
    expect(r.naEspera).toEqual(['g2']);
  });

  it('a mudança é reversível e não deixa resíduo', () => {
    const antes = comCota(1, 3);
    comCota(2, 3);
    expect(comCota(1, 3)).toEqual(antes);
  });
});

/**
 * Achado da revisão pré-deploy: o rótulo descontava TODOS os goleiros
 * confirmados da conta de linha, mas só os que estão dentro da cota saem do
 * bolo — o excedente ocupa vaga de linha de verdade. Com 5 goleiros e cota 3,
 * dois deles somem da conta e o "na espera" nunca aparece, que é exatamente o
 * número que este rótulo existe pra mostrar.
 */
describe('capacityLabelComGol com goleiro excedente (CAP-03)', () => {
  it('o goleiro além da cota conta como linha, e a espera aparece', () => {
    const cota = 3;
    const goleirosPresentes = 5;
    const totalConfirmados = 28;
    const reservados = Math.min(goleirosPresentes, cota);
    expect(capacityLabelComGol(totalConfirmados - reservados, 23, reservados, cota)).toBe(
      '23/23 linha · 3/3 gol · 2 sem vaga'
    );
  });

  it('sem excedente, a conta não muda', () => {
    expect(capacityLabelComGol(20 - 0, 23, 2, 3)).toBe('20/23 linha · 2/3 gol');
  });
});
