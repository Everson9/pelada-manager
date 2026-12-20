import { priorityOrder, balanceOrder, orderForDraw } from './drawOrder';
import type { Participant } from '@/src/state/types';

function p(memberId: string, overrides: Partial<Participant> = {}): Participant {
  return {
    memberId,
    status: 'confirmado',
    presente: true,
    gamesPlayed: 0,
    ...overrides,
  } as Participant;
}

describe('priorityOrder', () => {
  it('quem nunca jogou entra antes de quem já está na fila', () => {
    const novato = p('novato', { chegadaOrdem: 9 });
    const jaJogou = p('ja-jogou', { queuePosition: 0, gamesPlayed: 1, chegadaOrdem: 1 });
    expect(priorityOrder([jaJogou, novato])).toEqual(['novato', 'ja-jogou']);
  });

  it('dentro da fila, quem saiu primeiro volta primeiro', () => {
    const primeiro = p('saiu-1', { queuePosition: 0, gamesPlayed: 1 });
    const segundo = p('saiu-2', { queuePosition: 1, gamesPlayed: 1 });
    const terceiro = p('saiu-3', { queuePosition: 2, gamesPlayed: 1 });
    expect(priorityOrder([terceiro, primeiro, segundo])).toEqual(['saiu-1', 'saiu-2', 'saiu-3']);
  });

  // O caso que motivou a mudança inteira. Antes, gamesPlayed mandava e o time
  // que venceu 4x era ultrapassado por quem tinha acabado de sair.
  it('NÃO deixa quem jogou menos furar quem está esperando há mais tempo', () => {
    const esperandoHaMuito = p('time-3', { queuePosition: 0, gamesPlayed: 3 });
    const acabouDeSair = p('time-2', { queuePosition: 1, gamesPlayed: 2 });
    expect(priorityOrder([acabouDeSair, esperandoHaMuito])).toEqual(['time-3', 'time-2']);
  });

  it('quem venceu várias seguidas volta atrás de quem já esperava, não atrás de todo mundo', () => {
    const fila = [
      p('a', { queuePosition: 0, gamesPlayed: 1 }),
      p('b', { queuePosition: 1, gamesPlayed: 1 }),
    ];
    // Campeão sai depois de 5 vitórias: pega o próximo número da fila.
    const campeao = p('campeao', { queuePosition: 2, gamesPlayed: 5 });
    expect(priorityOrder([campeao, ...fila])).toEqual(['a', 'b', 'campeao']);
  });

  it('entre quem nunca jogou, vale a ordem de chegada', () => {
    const tarde = p('tarde', { chegadaOrdem: 5 });
    const cedo = p('cedo', { chegadaOrdem: 1 });
    expect(priorityOrder([tarde, cedo])).toEqual(['cedo', 'tarde']);
  });

  it('chegadaOrdem manual vence o timestamp de chegada', () => {
    const arrastado = p('arrastado', { chegadaOrdem: 0, chegouEm: '2026-08-21T23:00:00Z' });
    const cedo = p('cedo', { chegouEm: '2026-08-21T20:00:00Z' });
    expect(priorityOrder([cedo, arrastado])).toEqual(['arrastado', 'cedo']);
  });

  it('sem chegadaOrdem nem chegouEm, cai pro fim do próprio bloco em vez de quebrar', () => {
    const semDado = p('sem-dado');
    const comDado = p('com-dado', { chegouEm: '2026-08-21T20:00:00Z' });
    expect(priorityOrder([semDado, comDado])).toEqual(['com-dado', 'sem-dado']);
  });

  describe('boost de mensalista (só no primeiro sorteio)', () => {
    it('põe o mensalista na frente entre quem ainda não jogou', () => {
      const diarista = p('diarista', { chegadaOrdem: 1 });
      const mensalista = p('mensalista', { chegadaOrdem: 2 });
      expect(priorityOrder([diarista, mensalista], new Set(['mensalista']))).toEqual(['mensalista', 'diarista']);
    });

    // O boost nunca deve permitir furar a fila: quem já esperou a vez tem
    // precedência sobre qualquer prioridade de plano.
    it('não fura a fila de quem já jogou', () => {
      const mensalistaNovo = p('mensalista', { chegadaOrdem: 2 });
      const naFila = p('na-fila', { queuePosition: 0, gamesPlayed: 1 });
      expect(priorityOrder([naFila, mensalistaNovo], new Set(['mensalista']))).toEqual(['mensalista', 'na-fila']);
    });
  });

  describe('useChegada = false (pelada desligou ordem de chegada)', () => {
    it('embaralha quem ainda não jogou', () => {
      const participantes = Array.from({ length: 12 }, (_, i) => p(`p${i}`, { chegadaOrdem: i }));
      const emOrdem = participantes.map((x) => x.memberId);
      const resultados = new Set<string>();
      for (let i = 0; i < 40; i += 1) resultados.add(priorityOrder(participantes, undefined, false).join(','));
      expect(resultados.size).toBeGreaterThan(1);
      // Embaralha, não perde ninguém.
      for (const resultado of resultados) expect(resultado.split(',').sort()).toEqual([...emOrdem].sort());
    });

    // A fila é tempo de espera, não ordem de chegada. Sortear dentro dela
    // destruiria exatamente a informação que ela existe pra guardar.
    it('NÃO embaralha a fila', () => {
      const fila = Array.from({ length: 8 }, (_, i) => p(`f${i}`, { queuePosition: i, gamesPlayed: 1 }));
      for (let i = 0; i < 20; i += 1) {
        expect(priorityOrder(fila, undefined, false)).toEqual(fila.map((x) => x.memberId));
      }
    });
  });

  it('UNDO_DRAW devolve ao pool (queuePosition null) e o jogador volta a ter prioridade', () => {
    const desfeito = p('desfeito', { queuePosition: null, gamesPlayed: 2, chegadaOrdem: 1 });
    const naFila = p('na-fila', { queuePosition: 0, gamesPlayed: 1 });
    expect(priorityOrder([naFila, desfeito])).toEqual(['desfeito', 'na-fila']);
  });

  it('lista vazia não quebra', () => {
    expect(priorityOrder([])).toEqual([]);
  });
});

describe('balanceOrder', () => {
  it('divide os melhores entre os dois times em vez de empilhar num só', () => {
    const ids = ['a', 'b', 'c', 'd'];
    const ratings = new Map([['a', 5], ['b', 5], ['c', 1], ['d', 1]]);
    const resultado = balanceOrder(ids, ratings, 2, 2);
    const timeA = resultado.slice(0, 2);
    const timeB = resultado.slice(2, 4);
    const soma = (t: string[]) => t.reduce((total, id) => total + (ratings.get(id) ?? 3), 0);
    expect(soma(timeA)).toBe(soma(timeB));
  });

  it('sem notas, devolve a ordem de prioridade intacta', () => {
    const ids = ['a', 'b', 'c', 'd'];
    expect(balanceOrder(ids, new Map(), 2, 2)).toEqual(ids);
  });

  it('gente de menos pra dois times fecha: devolve intacto', () => {
    const ids = ['a', 'b'];
    expect(balanceOrder(ids, new Map([['a', 5]]), 2, 2)).toEqual(ids);
  });

  it('quem sobra além dos dois times mantém a ordem de prioridade no fim', () => {
    const ids = ['a', 'b', 'c', 'd', 'sobra1', 'sobra2'];
    const ratings = new Map([['a', 5], ['b', 4], ['c', 2], ['d', 1]]);
    const resultado = balanceOrder(ids, ratings, 2, 2);
    expect(resultado.slice(4)).toEqual(['sobra1', 'sobra2']);
  });
});

/**
 * Regressão do teste de fogo de 2026-08-22 (Aposentados FC, 26 presentes).
 *
 * O previsor da tela mostrou `Túlio, Guga, Adson87, Dogao, Douglas` e o sorteio
 * escalou `Dogao, Thiago Leal, Douglas, Rodrigo, Guga`. Três jogadores que nunca
 * tinham entrado em quadra terminaram o dia com zero partidas enquanto o Thiago
 * Leal, que já tinha jogado, entrou de novo.
 *
 * Ver `.specs/features/sorteio-espera-preservada/spec.md`.
 */
describe('sorteio de desafiante — caso real da P3 (SEP-06)', () => {
  // Notas reais de `member_skill_ratings`; chegadaOrdem real de
  // `event_participants`.
  const NUNCA_ENTRARAM: [string, number, number][] = [
    ['tulio', 3, 17],
    ['guga', 2, 18],
    ['adson', 3, 19],
    ['dogao', 4, 20],
    ['douglas', 3, 21],
    ['niel', 3, 22],
    ['rodrigo', 3, 23],
  ];
  const NA_FILA: [string, number][] = [
    ['jhoquinha', 4],
    ['italo', 3],
    ['thiago-leal', 4],
    ['joao-marcos', 4],
    ['gerson', 4],
    ['paulinho', 3],
  ];

  const esperando = [
    ...NUNCA_ENTRARAM.map(([id, , chegadaOrdem]) => p(id, { chegadaOrdem })),
    ...NA_FILA.map(([id], i) => p(id, { queuePosition: i, gamesPlayed: 1 })),
  ];
  const notas = new Map<string, number>([
    ...NUNCA_ENTRARAM.map(([id, stars]) => [id, stars] as [string, number]),
    ...NA_FILA.map(([id, stars]) => [id, stars] as [string, number]),
  ]);
  // teamSize 6 menos a vaga do gol, que sai por fila própria.
  const VAGAS_DE_LINHA = 5;

  it('escala os cinco que mais esperaram, não a metade equilibrada por estrela', () => {
    const escalados = orderForDraw(esperando, {
      ratings: notas,
      slotsPerTeam: VAGAS_DE_LINHA,
      balanceable: false,
    }).slice(0, VAGAS_DE_LINHA);
    expect(escalados).toEqual(['tulio', 'guga', 'adson', 'dogao', 'douglas']);
  });

  // Caracterização do defeito: fica aqui pra que uma volta acidental do
  // balanceamento no sorteio de um time só apareça como mudança de teste, não
  // como reclamação em campo.
  it('com balanceamento ligado, o mesmo estado escala outro conjunto', () => {
    const escalados = orderForDraw(esperando, {
      ratings: notas,
      slotsPerTeam: VAGAS_DE_LINHA,
      balanceable: true,
    }).slice(0, VAGAS_DE_LINHA);
    expect(escalados.sort()).toEqual(['dogao', 'douglas', 'guga', 'rodrigo', 'thiago-leal']);
    // E deixa de fora três que nunca entraram em quadra.
    expect(escalados).not.toContain('tulio');
    expect(escalados).not.toContain('adson');
    expect(escalados).not.toContain('niel');
  });
});

/**
 * SEP-05 — o previsor e o sorteio não podem divergir.
 *
 * O previsor da tela (`MatchdayScreenContent`) usa `priorityOrder` puro. Se o
 * sorteio passar a usar outra coisa no caminho de desafiante, a tela promete um
 * time e o botão escala outro — foi exatamente o que aconteceu em campo.
 */
describe('previsor e sorteio concordam (SEP-05)', () => {
  const esperando = Array.from({ length: 14 }, (_, i) =>
    p(`p${i}`, i < 6 ? { chegadaOrdem: i } : { queuePosition: i - 6, gamesPlayed: 1 })
  );
  const notas = new Map(esperando.map((x, i) => [x.memberId, (i % 5) + 1]));

  it('desafiante: mesma ordem, jogador por jogador', () => {
    const vagas = 5;
    const previsor = priorityOrder(esperando).slice(0, vagas);
    const sorteio = orderForDraw(esperando, {
      ratings: notas,
      slotsPerTeam: vagas,
      balanceable: false,
    }).slice(0, vagas);
    expect(sorteio).toEqual(previsor);
  });

  it('dois times juntos: mesmo conjunto (a ordem interna é do balanceamento)', () => {
    const vagas = 5;
    const previsor = priorityOrder(esperando).slice(0, vagas * 2);
    const sorteio = orderForDraw(esperando, {
      ratings: notas,
      slotsPerTeam: vagas,
      balanceable: true,
    }).slice(0, vagas * 2);
    expect([...sorteio].sort()).toEqual([...previsor].sort());
  });
});

/**
 * "Se ninguém atribuir classificação, o sorteio está seguro?" — dúvida do dono,
 * 2026-08-23. A resposta é sim, e fica travada aqui.
 */
describe('sorteio sem classificação, ou com ela pela metade', () => {
  const esperando = Array.from({ length: 14 }, (_, i) => p(`p${i}`, { chegadaOrdem: i }));

  it('sem nota nenhuma, o balanceamento é inerte — vale a prioridade pura', () => {
    const semNota = orderForDraw(esperando, {
      ratings: new Map(),
      slotsPerTeam: 5,
      balanceable: true,
    });
    expect(semNota).toEqual(priorityOrder(esperando));
  });

  // O ponto que importa: `balanceOrder` pode trocar de que LADO cada um fica,
  // nunca QUEM é escolhido. Com nota pela metade isso continua verdade — quem
  // não tem nota entra como mediano e é distribuído, não descartado.
  it('com nota pela metade, o conjunto dos escolhidos não muda', () => {
    const parcial = new Map([['p3', 5], ['p7', 1], ['p11', 4]]);
    const vagas = 5;
    const escolhidos = orderForDraw(esperando, {
      ratings: parcial,
      slotsPerTeam: vagas,
      balanceable: true,
    }).slice(0, vagas * 2);
    expect([...escolhidos].sort()).toEqual([...priorityOrder(esperando).slice(0, vagas * 2)].sort());
  });

  it('quem nunca foi classificado não é rebaixado na fila', () => {
    const soUmTemNota = new Map([['p9', 5]]);
    const ordem = orderForDraw(esperando, {
      ratings: soUmTemNota,
      slotsPerTeam: 5,
      balanceable: true,
    });
    // p0 chegou primeiro e não tem nota: segue entre os escolhidos.
    expect(ordem.slice(0, 10)).toContain('p0');
  });
});
