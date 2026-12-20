import type { HistoryEntry, Member, VoteAverage } from '@/src/state/types';

export type CardTier = 'Novato' | 'Titular' | 'Destaque' | 'Craque' | 'Lenda';

export interface PlayerProgress {
  xp: number;
  level: number;
  xpIntoLevel: number;
  xpForNextLevel: number;
  tier: CardTier;
  overall: number;
  participations: number;
  matchesPlayed: number;
  goals: number;
  assists: number;
  tackles: number;
  greatSaves: number;
  averageRating: number | null;
  ratingCount: number;
}

const TIER_BY_LEVEL: Array<{ min: number; tier: CardTier }> = [
  { min: 8, tier: 'Lenda' },
  { min: 5, tier: 'Craque' },
  { min: 3, tier: 'Destaque' },
  { min: 2, tier: 'Titular' },
  { min: 1, tier: 'Novato' },
];

export function xpRequiredForLevel(level: number): number {
  const safeLevel = Math.max(1, level);
  return 170 * (safeLevel - 1) * safeLevel;
}

function levelForXp(xp: number): number {
  let level = 1;
  while (level < 10 && xp >= xpRequiredForLevel(level + 1)) level += 1;
  return level;
}

export function buildPlayerProgress(member: Member, history: HistoryEntry[], voteAverages: VoteAverage[]): PlayerProgress {
  const entries = history.filter((entry) =>
    entry.peladaId === member.peladaId && entry.participants.some((participant) => participant.memberId === member.id)
  );
  const snapshots = entries
    .map((entry) => entry.participants.find((participant) => participant.memberId === member.id))
    .filter((participant): participant is NonNullable<typeof participant> => !!participant);

  const goals = member.stats?.gols ?? snapshots.reduce((total, participant) => total + participant.golsDia, 0);
  const assists = member.stats?.assistencias ?? snapshots.reduce((total, participant) => total + participant.assistenciasDia, 0);
  const tackles = member.stats?.desarmes ?? snapshots.reduce((total, participant) => total + participant.desarmesDia, 0);
  const greatSaves =
    member.stats?.defesasDificeis ?? snapshots.reduce((total, participant) => total + participant.defesasDificeisDia, 0);
  const matchesPlayed = snapshots.reduce((total, participant, index) => total + (participant.gamesPlayed ?? entries[index]?.matchesCount ?? 0), 0);
  const relevantHistory = new Set(entries.map((entry) => entry.id));
  const ratings = voteAverages.filter((rating) => rating.rateeMemberId === member.id && relevantHistory.has(rating.historyId));
  const ratingCount = ratings.reduce((total, rating) => total + rating.voteCount, 0);
  const averageRating = ratingCount
    ? ratings.reduce((total, rating) => total + rating.avgStars * rating.voteCount, 0) / ratingCount
    : null;

  // XP: presença 100, partida 25, gol 30, assistência 18, desarme 12, defesa
  // difícil 20 e até 100 XP pelo reconhecimento das avaliações. Tudo vem de
  // histórico ou contadores salvos.
  const xp =
    entries.length * 100 +
    matchesPlayed * 25 +
    goals * 30 +
    assists * 18 +
    tackles * 12 +
    greatSaves * 20 +
    (averageRating ? Math.round(averageRating * 20) : 0);
  const level = levelForXp(xp);
  const levelStart = xpRequiredForLevel(level);
  const nextLevel = xpRequiredForLevel(level + 1);
  const tier = TIER_BY_LEVEL.find((entry) => level >= entry.min)?.tier ?? 'Novato';
  const overall = Math.min(
    99,
    45 +
      level * 2 +
      Math.round((averageRating ?? 0) * 2) +
      Math.min(8, Math.floor(goals / 5) + Math.floor((tackles + greatSaves) / 8))
  );

  return {
    xp,
    level,
    xpIntoLevel: xp - levelStart,
    xpForNextLevel: nextLevel - levelStart,
    tier,
    overall,
    participations: entries.length,
    matchesPlayed,
    goals,
    assists,
    tackles,
    greatSaves,
    averageRating,
    ratingCount,
  };
}
