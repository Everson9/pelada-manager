import { supabase } from '@/src/lib/supabase';

/**
 * Canal realtime com nome garantidamente único.
 *
 * `supabase.channel(nome)` **reaproveita** o canal já existente com aquele
 * nome. Se ele já recebeu `subscribe()`, o `.on()` seguinte estoura
 * ("cannot add `postgres_changes` callbacks ... after `subscribe()`") e
 * derruba a tela inteira no error boundary — foi o que aconteceu no Tribunal
 * durante o UAT de 2026-08-22, e o mesmo erro já estava em `app_errors` desde
 * 08-12 sem ninguém ligar uma coisa na outra.
 *
 * Colide quando duas telas usam o mesmo hook, ou quando a tela nova monta
 * antes de a antiga rodar o cleanup (navegação, StrictMode, hot reload).
 *
 * `notifications.ts` resolveu o próprio caso com um registro compartilhado e
 * contagem de referências — vale quando o MESMO canal serve vários pontos ao
 * mesmo tempo (o sino do header e a tela de notificações). Aqui o caso é
 * outro: cada tela quer o próprio, e só esbarra no nome. Sufixo único é a
 * correção proporcional.
 */
let sequencia = 0;

export function canalUnico(base: string) {
  sequencia += 1;
  return supabase.channel(`${base}#${sequencia}`);
}
