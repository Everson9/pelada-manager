/**
 * Quando fecha a confirmação de uma rodada.
 *
 * A regra sempre foi "o dia ANTERIOR ao da rodada, no horário configurado". Ela
 * faz sentido para uma rodada marcada com antecedência e não faz nenhum para a
 * rodada marcada no próprio dia do jogo — que é o caso comum: o prazo nascia
 * vencido, e a lista abria direto em modo pós-corte, com quem já pagou na
 * frente de quem confirmou primeiro. O organizador não escolheu isso; era um
 * efeito colateral da data.
 *
 * Decisão do dono em 2026-08-27: se a rodada é hoje, o prazo é hoje, no mesmo
 * horário que ele já configura.
 *
 * O que continua possível, e é honesto: marcar às 21h uma rodada de hoje com
 * prazo às 19h. Aí o prazo está vencido de verdade, não por causa da conta —
 * e é disso que o aviso na tela fala.
 */
export function calculaCortePagamento(
  data: string,
  prazoHora: string,
  agora = new Date()
): Date | null {
  const dataValida = data.trim().match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/);
  const horaValida = prazoHora.trim().match(/^(\d{1,2}):(\d{2})$/);
  if (!dataValida || !horaValida) return null;

  const [, dia, mes, ano] = dataValida.map(Number) as unknown as [string, number, number, number];
  const [, hora, minuto] = horaValida.map(Number) as unknown as [string, number, number];

  const rodada = new Date(ano, mes - 1, dia);
  const hoje = new Date(agora.getFullYear(), agora.getMonth(), agora.getDate());
  const eHoje = rodada.getTime() === hoje.getTime();

  return new Date(ano, mes - 1, eHoje ? dia : dia - 1, hora, minuto);
}

/** O prazo calculado já passou? É o que decide se a tela avisa o organizador
 *  de que a lista vai abrir em modo pós-corte. */
export function cortePagamentoJaVencido(corte: Date | null, agora = new Date()): boolean {
  if (!corte || !Number.isFinite(corte.getTime())) return false;
  return corte.getTime() <= agora.getTime();
}
