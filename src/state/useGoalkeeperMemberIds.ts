import { useCallback, useEffect, useState } from 'react';
import { supabase } from '@/src/lib/supabase';
import type { Member, Pelada } from './types';

/** Pelada members tagged posicao='goleiro' in their (account-level) profile,
 *  PLUS any member with `posicaoOverride === 'goleiro'` set directly on the members row
 *  (the only way to tag a guest — no account, so no profile to tag).
 *  Posicao lives outside AppState, so the account-tagged half is a
 *  standalone fetch — same pattern as /birthdays' nascimento lookup. Returns
 *  an empty set when goleiroMode is off or there's nothing to fetch, so
 *  callers can use it unconditionally.
 *
 *  Returns a `refetch` alongside the set — the effect only reruns on its own
 *  when the member list changes, not when someone edits posicao elsewhere
 *  (a different account, another tab). Callers should invoke `refetch` from
 *  their own pull-to-refresh so a tag change shows up without a full remount. */
export function useGoalkeeperMemberIds(
  pelada: Pelada | null,
  members: Member[]
): [Set<string>, () => void] {
  const [goalkeeperMemberIds, setGoalkeeperMemberIds] = useState<Set<string>>(new Set());
  const peladaMembers = pelada ? members.filter((m) => m.peladaId === pelada.id) : [];
  const accountMembers = peladaMembers.filter((m) => m.userId);
  const overrideIds = peladaMembers.filter((m) => m.posicaoOverride === 'goleiro').map((m) => m.id);
  const memberKey = peladaMembers.map((m) => `${m.id}:${m.posicaoOverride === 'goleiro' ? 1 : 0}`).join(',');

  const fetchGoalkeepers = useCallback(() => {
    if (!pelada?.goleiroMode || peladaMembers.length === 0) {
      setGoalkeeperMemberIds(new Set());
      return;
    }
    if (accountMembers.length === 0) {
      setGoalkeeperMemberIds(new Set(overrideIds));
      return;
    }
    supabase
      .from('profiles')
      .select('id, posicao, posicao2')
      .in('id', accountMembers.map((m) => m.userId!))
      .then(({ data }) => {
        const goleiroUserIds = new Set(
          (data ?? [])
            .filter((row: { posicao: string | null; posicao2: string | null }) => row.posicao === 'goleiro' || row.posicao2 === 'goleiro')
            .map((row: { id: string }) => row.id)
        );
        setGoalkeeperMemberIds(
          new Set([
            ...accountMembers.filter((m) => goleiroUserIds.has(m.userId!)).map((m) => m.id),
            ...overrideIds,
          ])
        );
      });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pelada?.id, pelada?.goleiroMode, memberKey]);

  useEffect(() => {
    fetchGoalkeepers();
  }, [fetchGoalkeepers]);

  return [goalkeeperMemberIds, fetchGoalkeepers];
}
