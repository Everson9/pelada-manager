import { supabase } from '@/src/lib/supabase';

/**
 * Chama uma RPC de "manda e esquece" — e de fato manda.
 *
 * Existe por causa de uma armadilha do supabase-js que custou três defeitos
 * silenciosos, achados de uma vez em 02/09: `supabase.rpc(...)` **não dispara
 * requisição nenhuma**. Ele devolve um construtor de query que é apenas
 * *thenable*: o HTTP só sai quando alguém chama `.then()` — o que `await` faz, e
 * o que `void` não faz. Escrever `void supabase.rpc(...)` parece fire-and-forget
 * e é, na verdade, código morto que não deixa rastro: sem erro, sem log, sem
 * requisição na aba de rede.
 *
 * O que estava quebrado por isso, e ninguém tinha como perceber:
 *   1. `registrar_origem_da_conta` — a etiqueta de aquisição. **0 de 55 contas**
 *      etiquetadas desde 27/08; a aba Marketing do painel media o vazio, e a
 *      conclusão natural ("ninguém chega por campanha") era só o efeito disto.
 *   2. `claim_expo_push_token` — o token de push nunca era reivindicado no
 *      aparelho, o que entra direto na conta do alcance de push medido.
 *   3. `feedback_mark_prompted` — a marca de "já perguntei" nunca era gravada.
 *
 * Erro aqui é engolido de propósito: quem chama não tem o que fazer com a
 * falha, e derrubar a tela por causa de uma etiqueta seria pior que perdê-la.
 * O que NÃO se engole é a requisição.
 */
export function dispararRpc(nome: string, args?: Record<string, unknown>): void {
  void supabase.rpc(nome, args).then(
    () => {},
    () => {}
  );
}
