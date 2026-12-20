import { teamQueueOrder, missingFor, lendersFor, lateArrivalTarget, teamSizeOptions } from './teamQueue';
import type { Participant } from '@/src/state/types';

function p(memberId: string, groupLabel: number | null, overrides: Partial<Participant> = {}): Participant {
  return {
    memberId,
    status: 'confirmado',
    presente: true,
    groupLabel,
    gamesPlayed: 0,
    ...overrides,
  } as Participant;
}

/** Monta N times de `size`, mais uma sobra, todos ainda sem jogar. */
function buildTeams(teamCount: number, size: number, leftover = 0): Participant[] {
  const out: Participant[] = [];
  for (let t = 1; t <= teamCount; t += 1) {
    for (let i = 0; i < size; i += 1) out.push(p(`t${t}-${i}`, t));
  }
  for (let i = 0; i < leftover; i += 1) out.push(p(`sobra-${i}`, teamCount + 1));
  return out;
}

/** Simula "esse grupo saiu da quadra agora": recebe queuePosition sequencial. */
function leavePitch(participants: Participant[], groupLabel: number, startAt: number): Participant[] {
  let next = startAt;
  return participants.map((x) =>
    x.groupLabel === groupLabel ? { ...x, teamId: null, queuePosition: next++ } : x
  );
}

describe('teamQueueOrder', () => {
  it('grupo que nunca jogou vem primeiro, por número', () => {
    const participants = buildTeams(3, 5);
    expect(teamQueueOrder(participants).map((e) => e.groupLabel)).toEqual([1, 2, 3]);
  });

  it('quem saiu da quadra antes volta antes', () => {
    let participants = buildTeams(3, 5);
    participants = leavePitch(participants, 2, 0);
    participants = leavePitch(participants, 1, 10);
    // Time 3 nunca jogou -> primeiro. Depois o 2 (saiu antes), depois o 1.
    expect(teamQueueOrder(participants).map((e) => e.groupLabel)).toEqual([3, 2, 1]);
  });

  it('time em quadra não aparece na fila — ele está jogando', () => {
    const participants = buildTeams(3, 5).map((x) =>
      x.groupLabel === 1 ? { ...x, teamId: 'A' as const } : x
    );
    expect(teamQueueOrder(participants).map((e) => e.groupLabel)).toEqual([2, 3]);
  });

  it('ignora quem não está em grupo nenhum', () => {
    const participants = [...buildTeams(2, 5), p('avulso', null)];
    const queue = teamQueueOrder(participants);
    expect(queue.flatMap((e) => e.memberIds)).not.toContain('avulso');
  });
});

describe('missingFor', () => {
  it('conta o que falta pro time fechar', () => {
    const participants = buildTeams(2, 5, 3);
    expect(missingFor(participants, 3, 5)).toBe(2);
  });

  // TF-09: quando fecha certinho, nada disso roda.
  it('zero quando o time está completo', () => {
    const participants = buildTeams(4, 5);
    expect(missingFor(participants, 1, 5)).toBe(0);
  });
});

describe('lendersFor', () => {
  it('puxa do PRÓXIMO da fila, nunca de um mais distante', () => {
    let participants = buildTeams(4, 5, 3);
    // Fila: T5 (sobra, nunca jogou) ... mas todos nunca jogaram, então a ordem
    // é por número: 1,2,3,4,5. O próximo depois do 3 é o 4.
    const resultado = lendersFor(participants, 3);
    expect(resultado?.fromGroupLabel).toBe(4);
    expect(resultado?.candidateIds.every((id) => id.startsWith('t4-'))).toBe(true);

    // E depois de o time 2 sair da quadra, a fila muda e o "próximo" muda junto.
    participants = leavePitch(participants, 2, 0);
    expect(lendersFor(participants, 5)?.fromGroupLabel).toBe(2);
  });

  it('é circular: o último puxa do primeiro', () => {
    const participants = buildTeams(3, 5);
    expect(lendersFor(participants, 3)?.fromGroupLabel).toBe(1);
  });

  it('devolve null quando só existe um grupo', () => {
    const participants = buildTeams(1, 5);
    expect(lendersFor(participants, 1)).toBeNull();
  });

  it('puxa do próximo mesmo que ele também esteja incompleto', () => {
    const participants = [
      ...buildTeams(1, 5),
      p('t2-0', 2), p('t2-1', 2), p('t2-2', 2),
      p('t3-0', 3), p('t3-1', 3),
    ];
    expect(lendersFor(participants, 3)?.fromGroupLabel).toBe(1);
    expect(lendersFor(participants, 2)?.fromGroupLabel).toBe(3);
  });
});

// O comportamento que decide se o modelo presta: o time desfalcado tem que
// MUDAR a cada rodada, senão o mesmo grupo fica eternamente curto.
describe('o buraco gira', () => {
  function completeAndPlay(participants: Participant[], groupLabel: number, teamSize: number, queueAt: number) {
    const faltam = missingFor(participants, groupLabel, teamSize);
    if (faltam > 0) {
      const lenders = lendersFor(participants, groupLabel);
      const puxados = lenders!.candidateIds.slice(0, faltam);
      // TF-01: quem é puxado MUDA de grupo. É isso que faz o buraco girar.
      participants = participants.map((x) =>
        puxados.includes(x.memberId) ? { ...x, groupLabel } : x
      );
    }
    // Joga e perde: sai da quadra e vai pro fim da fila.
    return leavePitch(participants, groupLabel, queueAt);
  }

  it('P=23, M=5 — o grupo curto muda a cada rodada', () => {
    let participants = buildTeams(4, 5, 3); // T1..T4 de 5, T5 com 3
    expect(missingFor(participants, 5, 5)).toBe(2);

    // Vez do T5: puxa 2 do próximo (T1, primeiro da fila) e joga.
    participants = completeAndPlay(participants, 5, 5, 100);
    expect(missingFor(participants, 5, 5)).toBe(0);
    expect(missingFor(participants, 1, 5)).toBe(2);

    // Vez do T1: agora é ele o curto. Puxa do próximo e joga.
    participants = completeAndPlay(participants, 1, 5, 200);
    expect(missingFor(participants, 1, 5)).toBe(0);
    expect(missingFor(participants, 2, 5)).toBe(2);

    // Vez do T2: mesma coisa. O buraco andou 3 vezes, sempre em grupo diferente.
    participants = completeAndPlay(participants, 2, 5, 300);
    expect(missingFor(participants, 2, 5)).toBe(0);
    expect(missingFor(participants, 3, 5)).toBe(2);
  });

  // A regra não precisa de limiar mínimo de sobra: com buraco de 4 ela é a
  // mesma, só esvazia mais o grupo seguinte — que se completa na vez dele.
  it('P=21, M=5 — buraco de 4 gira igual, sem número mágico', () => {
    let participants = buildTeams(4, 5, 1);
    expect(missingFor(participants, 5, 5)).toBe(4);

    participants = completeAndPlay(participants, 5, 5, 100);
    expect(missingFor(participants, 5, 5)).toBe(0);
    expect(missingFor(participants, 1, 5)).toBe(4);

    participants = completeAndPlay(participants, 1, 5, 200);
    expect(missingFor(participants, 1, 5)).toBe(0);
    expect(missingFor(participants, 2, 5)).toBe(4);
  });

  it('P mod M == 0 — ninguém empresta nada', () => {
    const participants = buildTeams(4, 5);
    for (const group of [1, 2, 3, 4]) expect(missingFor(participants, group, 5)).toBe(0);
  });

  it('total de jogadores nunca muda ao longo do ciclo', () => {
    let participants = buildTeams(4, 5, 3);
    const total = participants.length;
    participants = completeAndPlay(participants, 5, 5, 100);
    participants = completeAndPlay(participants, 1, 5, 200);
    participants = completeAndPlay(participants, 2, 5, 300);
    expect(participants).toHaveLength(total);
    expect(new Set(participants.map((x) => x.memberId)).size).toBe(total);
  });
});

// TF-10 — quem chega depois dos times montados.
describe('lateArrivalTarget', () => {
  it('entra no time que ainda não fechou', () => {
    const participants = buildTeams(2, 5, 3); // T3 com 3 de 5
    expect(lateArrivalTarget(participants, 5)).toEqual({ groupLabel: 3, isNewTeam: false });
  });

  it('todos completos: abre um time novo no fim da fila', () => {
    const participants = buildTeams(3, 5);
    expect(lateArrivalTarget(participants, 5)).toEqual({ groupLabel: 4, isNewTeam: true });
  });

  it('time em quadra não recebe retardatário — ele não está na fila', () => {
    // T1 incompleto mas jogando; o chegante vai pro T3, o incompleto que espera.
    const participants = [
      p('t1-0', 1, { teamId: 'A' }), p('t1-1', 1, { teamId: 'A' }),
      p('t2-0', 2), p('t2-1', 2), p('t2-2', 2), p('t2-3', 2), p('t2-4', 2),
      p('t3-0', 3), p('t3-1', 3),
    ];
    expect(lateArrivalTarget(participants, 5)?.groupLabel).toBe(3);
  });

  it('passada a metade da partida, não mexe no time prestes a entrar', () => {
    // T3 é o primeiro da fila E o incompleto. Com a partida na metade final,
    // o chegante espera: aqui não há outro incompleto, então abre time novo.
    const participants = [
      ...buildTeams(2, 5).map((x) => ({ ...x, queuePosition: 10 })),
      p('t3-0', 3), p('t3-1', 3),
    ];
    expect(lateArrivalTarget(participants, 5, { matchElapsedRatio: 0.2 })?.groupLabel).toBe(3);
    expect(lateArrivalTarget(participants, 5, { matchElapsedRatio: 0.8 })).toEqual({
      groupLabel: 4,
      isNewTeam: true,
    });
  });

  it('sem grupo nenhum não há o que sugerir', () => {
    expect(lateArrivalTarget([p('avulso', null)], 5)).toBeNull();
  });
});

describe('teamSizeOptions', () => {
  it('mostra o que fecha certinho e o que sobra', () => {
    expect(teamSizeOptions(15)).toEqual([
      { size: 3, teams: 5, leftover: 0 },
      { size: 4, teams: 3, leftover: 3 },
      { size: 5, teams: 3, leftover: 0 },
      { size: 6, teams: 2, leftover: 3 },
      { size: 7, teams: 2, leftover: 1 },
    ]);
  });

  it('não oferece tamanho que não dá nem dois times', () => {
    expect(teamSizeOptions(9).map((o) => o.size)).toEqual([3, 4]);
  });
});
