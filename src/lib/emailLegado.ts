export type MigracaoEmailLegado = {
  status: 'pending' | 'confirmation_sent' | 'completed';
  grace_ends_at: string;
};

/**
 * Se a conta deve ficar presa na tela de confirmar o email.
 *
 * A regra mora aqui, fora do componente, porque ela é a única coisa entre 32
 * contas reais e o app delas: a partir de 2026-09-10 quem não confirmou o
 * endereço fica num modal sem botão de fechar até confirmar. Errar para o lado
 * de trancar demais tira a pessoa da própria pelada.
 *
 * Três "não" antes do "sim":
 *
 * - **Sem linha de migração**, não tranca. A conta nunca foi legada.
 * - **`completed`**, não tranca. Esta é a saída, e é o caso que estava
 *   quebrado: o componente só sabia LIGAR a trava, nunca desligá-la, então
 *   quem confirmava pelo link no navegador continuava preso até matar o app.
 * - **Data que não dá para ler**, não tranca. É o mesmo cuidado que
 *   `events.date` já cobrou uma vez: campo de texto com conteúdo torto não
 *   pode virar decisão destrutiva. Prender alguém por causa de um `NaN` é pior
 *   do que deixar passar um dia a mais.
 */
export function deveTrancar(migracao: MigracaoEmailLegado | null, agoraMs: number): boolean {
  if (!migracao) return false;
  if (migracao.status === 'completed') return false;

  const prazo = new Date(migracao.grace_ends_at).getTime();
  if (!Number.isFinite(prazo)) return false;

  return prazo <= agoraMs;
}
