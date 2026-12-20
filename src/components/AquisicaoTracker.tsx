import { useEffect } from 'react';
import { Platform } from 'react-native';

import { capturarOrigem, lerOrigemCapturada } from '@/src/lib/aquisicao';
import { supabase } from '@/src/lib/supabase';
import { dispararRpc } from '@/src/lib/dispararRpc';
import { useAuth } from '@/src/state/AuthContext';

/**
 * Etiqueta a conta com a porta por onde ela entrou. Não renderiza nada.
 *
 * Duas metades separadas de propósito: a captura acontece na primeira abertura,
 * ANTES de existir conta (é ali que a barra de endereço ainda tem o
 * `utm_source`), e o envio acontece quando a sessão aparece. Sem a primeira, a
 * campanha se perde no login; sem a segunda, não há a quem atribuir.
 *
 * O envio é uma chamada solta: falhar não pode atrapalhar nada, e o servidor
 * ignora quem já tem etiqueta, então repetir é inofensivo.
 */
export function AquisicaoTracker() {
  const { session } = useAuth();

  useEffect(() => {
    if (Platform.OS !== 'web' || typeof window === 'undefined') return;
    capturarOrigem();
  }, []);

  useEffect(() => {
    if (Platform.OS !== 'web' || typeof window === 'undefined') return;
    if (!session) return;
    const capturada = lerOrigemCapturada();
    if (!capturada) return;
    dispararRpc('registrar_origem_da_conta', {
      p_origem: capturada.origem,
      p_detalhe: capturada.detalhe,
    });
  }, [session]);

  return null;
}
