import { useCallback, useEffect, useRef, useState } from 'react';
import { supabase } from '@/src/lib/supabase';
import { canalUnico } from '@/src/lib/realtime';
import { useAuth } from './AuthContext';
import type { NotificationEntry, NotificationType } from './types';

// `NotificationBellButton` (roster/matchday headers) and the /notifications
// screen both call this hook, and can be mounted at the same time (the header
// stays mounted while its route is on top of the stack). Supabase's client
// caches channels by topic name, so two `.channel(`notifications-${userId}`)`
// calls for the same user return/reuse the same object — the second
// `.on().subscribe()` then throws ("cannot add postgres_changes callbacks
// ... after subscribe()"), crashing whichever screen mounts second. A single
// ref-counted channel per userId, shared across every hook instance, avoids
// the collision entirely.
interface ChannelEntry {
  channel: ReturnType<typeof supabase.channel>;
  refCount: number;
  listeners: Set<() => void>;
}
const channelRegistry = new Map<string, ChannelEntry>();

function acquireNotificationsChannel(userId: string, onChange: () => void): () => void {
  let entry = channelRegistry.get(userId);
  if (!entry) {
    const listeners = new Set<() => void>();
    // Nome unico mesmo com o registro por refCount: entre o `removeChannel`
    // (assincrono) da ultima baixa e a proxima montagem, `supabase.channel`
    // com o mesmo nome devolveria o canal antigo, ja subscrito, e o `.on()`
    // abaixo estouraria. Ver src/lib/realtime.ts.
    const channel = canalUnico(`notifications-${userId}`)
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'notifications', filter: `user_id=eq.${userId}` },
        () => listeners.forEach((l) => l())
      )
      .subscribe();
    entry = { channel, refCount: 0, listeners };
    channelRegistry.set(userId, entry);
  }
  entry.refCount += 1;
  entry.listeners.add(onChange);
  return () => {
    entry!.listeners.delete(onChange);
    entry!.refCount -= 1;
    if (entry!.refCount <= 0) {
      void supabase.removeChannel(entry!.channel);
      channelRegistry.delete(userId);
    }
  };
}

interface NotificationRow {
  id: string;
  pelada_id: string;
  event_id: string | null;
  type: NotificationType;
  title: string;
  body: string;
  created_at: string;
  read_at: string | null;
}

function fromRow(row: NotificationRow): NotificationEntry {
  return {
    id: row.id,
    peladaId: row.pelada_id,
    eventId: row.event_id ?? undefined,
    type: row.type,
    title: row.title,
    body: row.body,
    createdAt: row.created_at,
    readAt: row.read_at ?? undefined,
  };
}

/** Standalone read model for the current user's notification feed. Kept out
 *  of AppStateContext/reducer on purpose — this is per-user data, not part
 *  of the offline-optimistic per-pelada snapshot model (see design.md's
 *  Tech Decisions, m2.6b-notifications).
 *
 *  Pass `scopePeladaId` to get a feed/badge/actions scoped to one pelada (the
 *  bell inside roster/matchday headers) — omit it for the global feed (home
 *  screen bell). Always fetches every notification for the user underneath;
 *  scoping only filters what's shown and which rows mark-all/clear touch, so
 *  a single realtime channel/subscription still covers both bells. */
export function useNotifications(scopePeladaId?: string) {
  const { session } = useAuth();
  const userId = session?.user.id ?? null;
  const [allNotifications, setAllNotifications] = useState<NotificationEntry[]>([]);
  const [loading, setLoading] = useState(true);
  const userIdRef = useRef<string | null>(null);
  userIdRef.current = userId;

  const refresh = useCallback(async () => {
    if (!userIdRef.current) {
      setAllNotifications([]);
      setLoading(false);
      return;
    }
    setLoading(true);
    const pedidoPara = userIdRef.current;
    const { data } = await supabase
      .from('notifications')
      .select('*')
      .order('created_at', { ascending: false })
      .limit(100);
    // Saiu da conta (ou trocou) enquanto a resposta viajava: lista de OUTRO
    // usuário — não repovoar depois do `setAllNotifications([])` do logout.
    if (userIdRef.current !== pedidoPara) return;
    setAllNotifications(((data ?? []) as NotificationRow[]).map(fromRow));
    setLoading(false);
  }, []);

  useEffect(() => {
    if (!userId) {
      setAllNotifications([]);
      setLoading(false);
      return;
    }
    void refresh();

    const release = acquireNotificationsChannel(userId, () => void refresh());
    return release;
  }, [userId, refresh]);

  const notifications = scopePeladaId
    ? allNotifications.filter((n) => n.peladaId === scopePeladaId)
    : allNotifications;

  async function markRead(id: string) {
    setAllNotifications((prev) =>
      prev.map((n) => (n.id === id ? { ...n, readAt: n.readAt ?? new Date().toISOString() } : n))
    );
    await supabase.from('notifications').update({ read_at: new Date().toISOString() }).eq('id', id);
  }

  async function markAllRead() {
    const unread = notifications.filter((notification) => !notification.readAt);
    if (unread.length === 0) return;
    const unreadIds = new Set(unread.map((n) => n.id));

    const readAt = new Date().toISOString();
    setAllNotifications((prev) =>
      prev.map((notification) =>
        unreadIds.has(notification.id) ? { ...notification, readAt: notification.readAt ?? readAt } : notification
      )
    );

    let query = supabase.from('notifications').update({ read_at: readAt }).is('read_at', null);
    if (scopePeladaId) query = query.eq('pelada_id', scopePeladaId);
    const { error } = await query;

    // Restore the server truth if the optimistic write could not be saved.
    if (error) await refresh();
  }

  async function clearAll() {
    if (notifications.length === 0) return;
    if (!scopePeladaId && !userIdRef.current) return;
    const clearedIds = new Set(notifications.map((n) => n.id));
    setAllNotifications((prev) => prev.filter((n) => !clearedIds.has(n.id)));

    let query = supabase.from('notifications').delete();
    query = scopePeladaId ? query.eq('pelada_id', scopePeladaId) : query.eq('user_id', userIdRef.current!);
    const { error } = await query;

    if (error) await refresh();
  }

  const unreadCount = notifications.filter((n) => !n.readAt).length;

  return { notifications, unreadCount, markRead, markAllRead, clearAll, loading };
}
