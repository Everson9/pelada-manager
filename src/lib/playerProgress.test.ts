import { buildPlayerProgress, xpRequiredForLevel } from '@/src/lib/playerProgress';
import type { HistoryEntry, Member, VoteAverage } from '@/src/state/types';

const member: Member = {
  id: 'm1',
  peladaId: 'p1',
  name: 'Rafa',
  stats: { gols: 3, assistencias: 2, faltas: 0, desarmes: 0, defesasDificeis: 0 },
};
const history: HistoryEntry[] = [{
  id: 'h1', peladaId: 'p1', startedAt: null, finishedAt: '2026-07-23T00:00:00Z', matchesCount: 4, votingClosesAt: '2026-07-23T01:00:00Z',
  participants: [{
    memberId: 'm1', name: 'Rafa', golsDia: 3, assistenciasDia: 2, faltasDia: 0,
    desarmesDia: 0, defesasDificeisDia: 0, vitoriasDia: 0, empatesDia: 0, derrotasDia: 0, gamesPlayed: 3,
  }],
}];

describe('player progress', () => {
  it('uses only the member history and weighted rating to derive XP', () => {
    const votes: VoteAverage[] = [{ historyId: 'h1', rateeMemberId: 'm1', avgStars: 4.5, voteCount: 2 }];
    const progress = buildPlayerProgress(member, history, votes);
    expect(progress).toMatchObject({ participations: 1, matchesPlayed: 3, goals: 3, assists: 2, averageRating: 4.5, xp: 391 });
    expect(progress.level).toBeGreaterThan(1);
  });

  it('has a zero-XP first level and increasing requirements', () => {
    expect(xpRequiredForLevel(1)).toBe(0);
    expect(xpRequiredForLevel(4)).toBeGreaterThan(xpRequiredForLevel(3));
  });

  it('counts desarmes e defesas difíceis toward XP and overall', () => {
    // tackles+greatSaves >= 8 on purpose — the overall bonus is a floor of
    // (tackles+greatSaves)/8, so this needs to cross that regardless of
    // where the XP curve happens to place the level boundary.
    const defensiveMember: Member = {
      ...member,
      stats: { gols: 0, assistencias: 0, faltas: 0, desarmes: 6, defesasDificeis: 2 },
    };
    const defensiveHistory: HistoryEntry[] = [{
      ...history[0],
      participants: [{
        memberId: 'm1', name: 'Rafa', golsDia: 0, assistenciasDia: 0, faltasDia: 0,
        desarmesDia: 6, defesasDificeisDia: 2, vitoriasDia: 0, empatesDia: 0, derrotasDia: 0, gamesPlayed: 3,
      }],
    }];
    const withoutDefense = buildPlayerProgress(
      { ...defensiveMember, stats: { gols: 0, assistencias: 0, faltas: 0, desarmes: 0, defesasDificeis: 0 } },
      defensiveHistory,
      []
    );
    const withDefense = buildPlayerProgress(defensiveMember, defensiveHistory, []);
    expect(withDefense.tackles).toBe(6);
    expect(withDefense.greatSaves).toBe(2);
    // desarme=12xp cada, defesa difícil=20xp cada: 6*12 + 2*20 = 112
    expect(withDefense.xp - withoutDefense.xp).toBe(112);
    expect(withDefense.overall).toBeGreaterThan(withoutDefense.overall);
  });
});
