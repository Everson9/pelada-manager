import {
  alternarTranca,
  aplicarComTrancas,
  buildNextTeams,
  completeNextTeam,
  estaTrancado,
  indicesTrancados,
  moveManyToTeam,
  placeInNextTeams,
  quantosSaemDoTime,
  removeFromNextTeams,
  sanearTrancas,
  swapInNextTeams,
  swapManyBetweenTeams,
  toOverride,
} from './nextTeams';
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

/** Ordem de chegada explícita — sem ela `priorityOrder` desempata por
 *  `chegouEm` ausente e a ordem vira detalhe de implementação. */
function fila(...ids: string[]): Participant[] {
  return ids.map((id, i) => p(id, { chegadaOrdem: i }));
}

describe('buildNextTeams', () => {
  it('fatia a fila em blocos de teamSize, na ordem de prioridade', () => {
    const teams = buildNextTeams({ waiting: fila('a', 'b', 'c', 'd', 'e'), teamSize: 2 });
    expect(teams).toEqual([
      ['a', 'b'],
      ['c', 'd'],
      ['e', null],
    ]);
  });

  // GSF-03 — a mesma regra do sorteio: a vaga do gol sai antes do fatiamento.
  describe('vaga do gol', () => {
    it('dá um goleiro a cada bloco sugerido em vez de juntar os dois', () => {
      const teams = buildNextTeams({
        waiting: fila('gk1', 'gk2', 'l1', 'l2'),
        teamSize: 2,
        goalkeeperMemberIds: new Set(['gk1', 'gk2']),
      });
      // Sem a regra isto sairia [gk1, gk2] e [l1, l2] — o segundo time sem
      // ninguém pro gol, com goleiro sobrando na fila.
      expect(teams).toEqual([
        ['gk1', 'l1'],
        ['gk2', 'l2'],
      ]);
    });

    it('o goleiro fura a fila para pegar a vaga dele', () => {
      const teams = buildNextTeams({
        waiting: fila('l1', 'l2', 'l3', 'gk1'),
        teamSize: 2,
        goalkeeperMemberIds: new Set(['gk1']),
      });
      expect(teams[0]).toEqual(['gk1', 'l1']);
    });

    it('acabando os goleiros livres, os times seguintes guardam a vaga do gol', () => {
      const teams = buildNextTeams({
        waiting: fila('gk1', 'l1', 'l2', 'l3'),
        teamSize: 2,
        goalkeeperMemberIds: new Set(['gk1']),
      });
      expect(teams).toEqual([
        ['gk1', 'l1'],
        [null, 'l2'],
        [null, 'l3'],
      ]);
    });

    it('não põe goleiro num time montado à mão', () => {
      const teams = buildNextTeams({
        waiting: fila('gk1', 'l1', 'l2'),
        teamSize: 2,
        override: [['l1']],
        goalkeeperMemberIds: new Set(['gk1']),
      });
      // A vaga aberta do time editado continua aberta; o goleiro vai para o
      // bloco sugerido seguinte.
      expect(teams).toEqual([
        ['l1', null],
        ['gk1', 'l2'],
      ]);
    });

    it('goleiro não ocupa vaga de linha enquanto houver gente de linha', () => {
      const teams = buildNextTeams({
        waiting: fila('gk1', 'gk2', 'l1', 'l2', 'l3'),
        teamSize: 2,
        goalkeeperMemberIds: new Set(['gk1', 'gk2']),
      });
      // gk2 esperou mais que l2, mas a vaga de linha do 1º time é de linha —
      // segurar gk2 é o que dá goleiro ao 2º time.
      expect(teams).toEqual([
        ['gk1', 'l1'],
        ['gk2', 'l2'],
        // Acabaram os goleiros livres, mas eles giram: o 3º time guarda a vaga
        // do gol em vez de fechar com dois de linha.
        [null, 'l3'],
      ]);
    });

    it('acabando a linha, o goleiro que sobrou pega vaga de linha', () => {
      const teams = buildNextTeams({
        waiting: fila('gk1', 'gk2', 'gk3'),
        teamSize: 2,
        goalkeeperMemberIds: new Set(['gk1', 'gk2', 'gk3']),
      });
      expect(teams).toEqual([
        ['gk1', 'gk2'],
        ['gk3', null],
      ]);
    });

    it('sem goleiro livre mas com um em quadra, a vaga do gol fica aberta', () => {
      const teams = buildNextTeams({
        waiting: fila('l1', 'l2', 'l3'),
        teamSize: 2,
        goalkeeperMemberIds: new Set(['gkEmQuadra']),
      });
      // O time que perder devolve o goleiro dele no apito; a vaga espera por
      // ele em vez de virar jogador de linha no gol.
      expect(teams[0]).toEqual([null, 'l1']);
    });

    // Decisão do dono, 2026-08-29. Antes, sem NENHUM goleiro girando, a vaga
    // era entregue a um jogador de linha — o app carimbava alguém de goleiro
    // sem ninguém combinar. Agora a vaga fica aberta e quem preenche é gente.
    it('goleiro marcado que não chegou: a vaga fica aberta do mesmo jeito', () => {
      const teams = buildNextTeams({
        waiting: fila('l1', 'l2', 'l3'),
        teamSize: 2,
        goalkeeperMemberIds: new Set(['gkQueNaoVeio']),
      });
      expect(teams[0]).toEqual([null, 'l1']);
      expect(teams[1]).toEqual([null, 'l2']);
    });

    it('o time montado à mão não ganha vaga de gol, os sugeridos ganham', () => {
      const teams = buildNextTeams({
        waiting: fila('l1', 'l2', 'l3'),
        teamSize: 2,
        override: [['l1']],
        goalkeeperMemberIds: new Set(['gkEmQuadra']),
      });
      // O time editado é intenção do dono e fica como ele deixou; os sugeridos
      // seguem a regra e guardam o lugar do goleiro que está jogando.
      expect(teams).toEqual([
        ['l1', null],
        [null, 'l2'],
        [null, 'l3'],
      ]);
    });

    it('sem goleiro nenhum na pelada, ninguém guarda vaga', () => {
      const teams = buildNextTeams({
        waiting: fila('l1', 'l2'),
        teamSize: 2,
        goalkeeperMemberIds: new Set(),
      });
      expect(teams).toEqual([['l1', 'l2']]);
    });

    it('sem lista de goleiros, o comportamento é o fatiamento cru', () => {
      const teams = buildNextTeams({ waiting: fila('a', 'b', 'c', 'd'), teamSize: 2 });
      expect(teams).toEqual([
        ['a', 'b'],
        ['c', 'd'],
      ]);
    });
  });

  it('não devolve time nenhum sem gente esperando', () => {
    expect(buildNextTeams({ waiting: [], teamSize: 3 })).toEqual([]);
  });

  it('respeita o teto de times', () => {
    const teams = buildNextTeams({ waiting: fila('a', 'b', 'c', 'd', 'e', 'f'), teamSize: 1, maxTeams: 2 });
    expect(teams).toHaveLength(2);
  });

  // PTE-05 — o editado vence o motor, e a vaga que o dono abriu FICA aberta.
  it('mantém o time editado como está, sem recompletar pelo motor', () => {
    const teams = buildNextTeams({
      waiting: fila('a', 'b', 'c', 'd'),
      teamSize: 2,
      override: [['d']],
    });
    expect(teams[0]).toEqual(['d', null]);
    // o motor segue a partir de quem sobrou, sem repetir o 'd'
    expect(teams[1]).toEqual(['a', 'b']);
    expect(teams[2]).toEqual(['c', null]);
  });

  // O override é parcial: quem não está mais livre cai fora sozinho.
  it('descarta do override quem deixou de estar disponível', () => {
    const teams = buildNextTeams({
      waiting: fila('a', 'b'),
      teamSize: 2,
      override: [['saiu-de-quadra', 'a']],
    });
    expect(teams[0]).toEqual(['a', null]);
  });

  it('nunca escala a mesma pessoa em dois times', () => {
    const teams = buildNextTeams({
      waiting: fila('a', 'b', 'c'),
      teamSize: 2,
      override: [['c'], ['c']],
    });
    const todos = teams.flat().filter((id): id is string => id != null);
    expect(new Set(todos).size).toBe(todos.length);
  });
});

describe('edição da fila', () => {
  it('troca duas pessoas de time (PTE-03)', () => {
    const teams = [
      ['a', 'b'],
      ['c', 'd'],
    ];
    expect(swapInNextTeams(teams, { team: 0, slot: 0 }, { team: 1, slot: 1 })).toEqual([
      ['d', 'b'],
      ['c', 'a'],
    ]);
  });

  it('trocar com uma vaga vazia move a pessoa para lá', () => {
    const teams = [
      ['a', null],
      ['c', 'd'],
    ];
    expect(swapInNextTeams(teams, { team: 1, slot: 1 }, { team: 0, slot: 1 })).toEqual([
      ['a', 'd'],
      ['c'],
    ]);
  });

  it('colocar alguém que já está na fila MOVE em vez de duplicar (PTE-02)', () => {
    const teams = [
      ['a', 'b'],
      ['c', null],
    ];
    const out = placeInNextTeams(teams, 'a', { team: 1, slot: 1 });
    expect(out).toEqual([['b'], ['c', 'a']]);
    expect(out.flat().filter((id) => id === 'a')).toHaveLength(1);
  });

  it('remover tira só a pessoa e preserva o resto', () => {
    expect(removeFromNextTeams([['a', 'b'], ['c']], 'b')).toEqual([['a'], ['c']]);
  });

  it('toOverride descarta vagas vazias e times que ficaram sem ninguém', () => {
    expect(toOverride([['a', null], [null, null], ['b', 'c']])).toEqual([['a'], ['b', 'c']]);
  });
});

// PTE-06 — o requisito mais frágil da spec: editar a fila não é escalar, e não
// pode reescrever o tempo de espera de ninguém.
describe('PTE-06 — a fila de times não toca no lugar de espera', () => {
  it('nenhuma operação de edição devolve queuePosition', () => {
    const teams = [
      ['a', 'b'],
      ['c', 'd'],
    ];
    const resultados = [
      swapInNextTeams(teams, { team: 0, slot: 0 }, { team: 1, slot: 0 }),
      placeInNextTeams(teams, 'a', { team: 1, slot: 1 }),
      removeFromNextTeams(teams, 'a'),
      toOverride(teams),
    ];
    // O tipo já garante (string[][]), mas o teste existe para travar a forma:
    // no dia em que alguém quiser devolver Participant daqui, ele quebra.
    for (const r of resultados) {
      expect(Array.isArray(r)).toBe(true);
      for (const time of r) {
        for (const id of time) expect(typeof id).toBe('string');
      }
    }
  });

  it('a fila reconstruída não altera os participantes de entrada', () => {
    const waiting = fila('a', 'b', 'c');
    const antes = JSON.stringify(waiting);
    buildNextTeams({ waiting, teamSize: 2, override: [['c']] });
    expect(JSON.stringify(waiting)).toBe(antes);
  });
});

describe('completeNextTeam', () => {
  it('fecha a vaga do gol com o goleiro que ficou livre', () => {
    // A fila guardou o lugar porque os goleiros estavam jogando; no apito um
    // deles saiu e é ele quem fecha a vaga.
    expect(completeNextTeam([null, 'l1'], ['l2', 'gk1'], new Set(['gk1']))).toEqual(['gk1', 'l1']);
  });

  it('as vagas de linha preferem jogador de linha', () => {
    expect(completeNextTeam(['gk1', null], ['gk2', 'l1'], new Set(['gk1', 'gk2']))).toEqual([
      'gk1',
      'l1',
    ]);
  });

  // Mudou em 29/08, por decisão do dono: a vaga do gol só se fecha com goleiro
  // de verdade. Antes, no último passo — pôr o time em quadra — ela era
  // entregue a um jogador de linha, desfazendo em silêncio a regra que a fila
  // tinha respeitado o caminho todo.
  it('sem goleiro livre, a vaga do gol vai pra quadra ABERTA', () => {
    expect(completeNextTeam([null, 'l1'], ['l2', 'l3'], new Set(['gkEmQuadra']))).toEqual(['l1']);
  });

  it('sem goleiro livre, só a vaga do gol fica aberta — as de linha fecham', () => {
    // Bloco com gol aberto + duas vagas de linha, três de linha esperando:
    // o time entra com l3 + dois da fila, não com l3 sozinho.
    expect(completeNextTeam([null, 'l3', null, null], ['l4', 'l5', 'l6'], new Set(['gkFora']))).toEqual([
      'l3',
      'l4',
      'l5',
    ]);
  });

  it('mas a vaga de LINHA continua sendo preenchida por quem esperou mais', () => {
    // Aqui o time já tem goleiro; o buraco é de linha, e esse fecha normal.
    expect(completeNextTeam(['gk1', null], ['l2', 'l3'], new Set(['gk1']))).toEqual(['gk1', 'l2']);
  });

  it('sem ninguém livre, o time entra como está', () => {
    expect(completeNextTeam([null, 'l1'], [], new Set())).toEqual(['l1']);
  });

  it('time já completo não é mexido', () => {
    expect(completeNextTeam(['gk1', 'l1'], ['l2'], new Set(['gk1']))).toEqual(['gk1', 'l1']);
  });
});

// Montagem em lote (29/08). O dono relatou minutos perdidos em quadra trocando
// jogador de um em um: tocar na vaga, procurar o nome, trocar, voltar, repetir.
describe('moveManyToTeam', () => {
  const fila = () => [
    ['a1', 'a2', 'a3'],
    ['b1', 'b2', 'b3'],
  ];

  it('leva os marcados para o time de destino', () => {
    expect(moveManyToTeam(fila(), ['b1', 'b2'], 0, 3)).toEqual([['a1', 'b1', 'b2'], ['b3']]);
  });

  it('quem estava no destino e não foi marcado só sai se faltar lugar', () => {
    // Três marcados num time de três: o time vira exatamente eles.
    expect(moveManyToTeam(fila(), ['b1', 'b2', 'b3'], 0, 3)).toEqual([['b1', 'b2', 'b3']]);
  });

  it('não duplica quem já estava no time de destino', () => {
    const resultado = moveManyToTeam(fila(), ['a1', 'b1'], 0, 3);
    expect(resultado[0].filter((id) => id === 'a1')).toHaveLength(1);
    expect(resultado[0]).toEqual(['a2', 'a1', 'b1']);
  });

  it('marcado a mais que o tamanho do time é descartado, o time não incha', () => {
    const resultado = moveManyToTeam(fila(), ['b1', 'b2', 'b3', 'a3'], 0, 3);
    expect(resultado[0]).toHaveLength(3);
  });

  it('quem veio da lista de disponíveis entra igual', () => {
    expect(moveManyToTeam(fila(), ['novo'], 1, 3)).toEqual([
      ['a1', 'a2', 'a3'],
      ['b1', 'b2', 'novo'],
    ]);
  });

  it('conta quantos voltam pra lista ANTES de mover', () => {
    expect(quantosSaemDoTime(fila(), ['b1', 'b2'], 0, 3)).toBe(2);
    expect(quantosSaemDoTime(fila(), ['b1'], 0, 3)).toBe(1);
    expect(quantosSaemDoTime([['a1'], ['b1']], ['b1'], 0, 3)).toBe(0);
  });
});

describe('swapManyBetweenTeams', () => {
  it('troca os grupos em par, um a um', () => {
    const teams = [
      ['a1', 'a2'],
      ['b1', 'b2'],
    ];
    expect(swapManyBetweenTeams(teams, ['a1', 'a2'], ['b1', 'b2'])).toEqual([
      ['b1', 'b2'],
      ['a1', 'a2'],
    ]);
  });

  it('quem está na lista de disponíveis toma o lugar do par, e o par sai', () => {
    const teams = [['a1', 'a2']];
    expect(swapManyBetweenTeams(teams, ['a1'], ['deFora'])).toEqual([['deFora', 'a2']]);
  });

  it('ignora o par em que os dois estão fora da fila', () => {
    const teams = [['a1', 'a2']];
    expect(swapManyBetweenTeams(teams, ['x'], ['y'])).toEqual([['a1', 'a2']]);
  });

  it('troca só os pares que existem quando os grupos têm tamanhos diferentes', () => {
    const teams = [
      ['a1', 'a2'],
      ['b1', 'b2'],
    ];
    expect(swapManyBetweenTeams(teams, ['a1', 'a2'], ['b1'])).toEqual([
      ['b1', 'a2'],
      ['a1', 'b2'],
    ]);
  });
});


// PTE-07 — times trancados.
describe('tranca de time da fila', () => {
  it('reconhece o bloco trancado pelo elenco, mesmo depois de ele encolher', () => {
    // O bloco perdeu 'b' (entrou em quadra) e continua trancado: a tranca é
    // guardada por quem está nela, não pela posição na fila.
    expect(estaTrancado(['a', null], [['a', 'b']])).toBe(true);
    expect(estaTrancado(['c', 'd'], [['a', 'b']])).toBe(false);
    expect(estaTrancado([null, null], [['a', 'b']])).toBe(false);
  });

  it('indicesTrancados aponta a posição ATUAL do bloco, não a de quando trancou', () => {
    const teams = [
      ['x', 'y'],
      ['a', 'b'],
    ];
    expect([...indicesTrancados(teams, [['a', 'b']])]).toEqual([1]);
  });

  it('alternarTranca liga e desliga o mesmo bloco', () => {
    const ligada = alternarTranca(null, ['a', 'b']);
    expect(ligada).toEqual([['a', 'b']]);
    // Destrancar pelo bloco atual, que pode ter encolhido: encostar em um nome
    // já basta.
    expect(alternarTranca(ligada, ['a'])).toBeNull();
  });

  it('sanearTrancas descarta a tranca de quem saiu da fila', () => {
    expect(sanearTrancas([['a', 'b']], [['a', 'b']])).toEqual([['a', 'b']]);
    expect(sanearTrancas([['a']], [['a', 'b']])).toEqual([['a']]);
    expect(sanearTrancas([['z']], [['a', 'b']])).toBeNull();
    expect(sanearTrancas(null, [['a', 'b']])).toBeNull();
  });

  it('aplicarComTrancas devolve o bloco trancado à posição dele e expulsa quem tentou levá-lo', () => {
    const anterior = [
      ['a', 'b'],
      ['c', 'd'],
    ];
    // A tela mandou 'a' para o segundo time: a tranca desfaz a mudança em vez
    // de confiar que a tela sabia o que fazia.
    const novo = aplicarComTrancas(anterior, [['b'], ['c', 'd', 'a']], [['a', 'b']]);
    expect(novo).toEqual([
      ['a', 'b'],
      ['c', 'd'],
    ]);
  });

  it('aplicarComTrancas preserva o time trancado quando a fila inteira é apagada', () => {
    // "Voltar pra sugestão do sorteio" com um time trancado: só o resto some.
    expect(aplicarComTrancas([['a', 'b'], ['c', 'd']], [], [['a', 'b']])).toEqual([['a', 'b']]);
  });

  it('sem tranca nenhuma, aplicarComTrancas não mexe no que a tela mandou', () => {
    expect(aplicarComTrancas([['a']], [['b'], ['c']], null)).toEqual([['b'], ['c']]);
  });
});
