import { useCallback, useEffect, useRef, useState } from 'react';
import { supabase } from '@/src/lib/supabase';
import { canalUnico } from '@/src/lib/realtime';
import { isProDenied, proErrorMessage } from '@/src/lib/proError';

export interface MuralPost {
  id: string;
  peladaId: string;
  authorMemberId: string;
  texto: string;
  createdAt: string;
}

interface PeladaPostRow {
  id: string;
  pelada_id: string;
  author_member_id: string;
  texto: string;
  created_at: string;
}

function fromRow(row: PeladaPostRow): MuralPost {
  return {
    id: row.id,
    peladaId: row.pelada_id,
    authorMemberId: row.author_member_id,
    texto: row.texto,
    createdAt: row.created_at,
  };
}

/** Standalone read model for one pelada's mural — kept out of
 *  AppStateContext like notifications.ts, since posts aren't part of the
 *  offline-optimistic round snapshot (see src/state/notifications.ts). */
export function useMural(peladaId: string | null) {
  const [posts, setPosts] = useState<MuralPost[]>([]);
  const [loading, setLoading] = useState(true);
  const peladaIdRef = useRef<string | null>(null);
  peladaIdRef.current = peladaId;

  const refresh = useCallback(async () => {
    if (!peladaIdRef.current) {
      setPosts([]);
      setLoading(false);
      return;
    }
    setLoading(true);
    const pedidoPara = peladaIdRef.current;
    const { data } = await supabase
      .from('pelada_posts')
      .select('*')
      .eq('pelada_id', pedidoPara)
      .order('created_at', { ascending: false });
    // Trocou de pelada enquanto a resposta viajava: avisos de OUTRA pelada.
    if (peladaIdRef.current !== pedidoPara) return;
    setPosts(((data ?? []) as PeladaPostRow[]).map(fromRow));
    setLoading(false);
  }, []);

  useEffect(() => {
    if (!peladaId) {
      setPosts([]);
      setLoading(false);
      return;
    }
    void refresh();

    const channel = canalUnico(`pelada-posts-${peladaId}`)
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'pelada_posts', filter: `pelada_id=eq.${peladaId}` },
        () => void refresh()
      )
      .subscribe();

    return () => {
      void supabase.removeChannel(channel);
    };
  }, [peladaId, refresh]);

  async function postAnnouncement(authorMemberId: string, texto: string): Promise<string | null> {
    const trimmed = texto.trim();
    if (!trimmed) return 'Escreva algo antes de postar.';
    const { error } = await supabase
      .from('pelada_posts')
      .insert({ pelada_id: peladaIdRef.current, author_member_id: authorMemberId, texto: trimmed });
    if (error) return isProDenied(error) ? proErrorMessage(error) : `Não foi possível postar: ${error.message}`;
    await refresh();
    return null;
  }

  async function deleteAnnouncement(id: string): Promise<string | null> {
    const { error } = await supabase.from('pelada_posts').delete().eq('id', id);
    if (error) return isProDenied(error) ? proErrorMessage(error) : `Não foi possível apagar: ${error.message}`;
    setPosts((prev) => prev.filter((p) => p.id !== id));
    return null;
  }

  return { posts, loading, postAnnouncement, deleteAnnouncement, refresh };
}
