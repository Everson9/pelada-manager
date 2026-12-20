import { Platform } from 'react-native';

import { supabase } from '@/src/lib/supabase';
import { ruidoConhecido } from '@/src/lib/ruidoConhecido';

export type ErrorReportContext = {
  source: string;
  peladaId?: string | null;
  context?: Record<string, unknown>;
};

function toErrorDetails(error: unknown) {
  if (error instanceof Error) return { message: error.message || error.name, stack: error.stack ?? null };
  if (typeof error === 'string') return { message: error, stack: null };
  try {
    return { message: JSON.stringify(error), stack: null };
  } catch {
    return { message: 'Erro não serializável', stack: null };
  }
}

let lastErrorAt: number | null = null;

/** When something last broke, for callers that must stay out of the way right
 *  after a failure — asking for an opinion seconds after a crash collects
 *  anger, not signal. Kept in memory on purpose: it only matters within the
 *  session where the error happened. */
export function lastReportedErrorAt(): number | null {
  return lastErrorAt;
}

/** Records diagnostics without ever changing the caller's control flow. */
export async function reportError(error: unknown, report: ErrorReportContext): Promise<void> {
  const details = toErrorDetails(error);

  // Erro já investigado e decidido não vira linha no painel: ele empurraria
  // pra baixo o que precisa de gente. O motivo da decisão vai pro console, pra
  // quem estiver depurando não achar que o erro sumiu sozinho.
  const decidido = ruidoConhecido(details.message);
  if (decidido) {
    console.warn(`[erro conhecido, não registrado] ${decidido}`);
    return;
  }

  lastErrorAt = Date.now();
  try {
    const { data: { session } } = await supabase.auth.getSession();
    await supabase.from('app_errors').insert({
      platform: Platform.OS === 'web' ? 'web' : 'native',
      source: report.source,
      message: details.message.slice(0, 4_000),
      stack: details.stack?.slice(0, 16_000) ?? null,
      // Coluna OMITIDA quando a sessão ainda não respondeu, em vez de enviada
      // como null: desde 20260821090000 o default é `auth.uid()` e a policy
      // exige que a linha pertença a quem escreveu, então mandar null
      // explícito faria o insert ser recusado justamente no caso em que há
      // usuário — o null sobrescreveria o default.
      ...(session?.user.id ? { user_id: session.user.id } : {}),
      pelada_id: report.peladaId ?? null,
      context: report.context ?? null,
    });
  } catch {
    // Error reporting is deliberately best-effort.
  }
}
