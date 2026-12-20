/**
 * Como o app chama os dois estados de participação, conforme a pelada cobre ou
 * não.
 *
 * `confirmou` sempre quis dizer "declarou que vai e ainda não teve a presença
 * fechada pela diretoria". Onde existe valor, o que falta é pagar, e "Fila de
 * espera" descreve isso bem. Numa pelada que não cobra nada, ninguém deve nada
 * a ninguém — falar em espera de pagamento ali é inventar cobrança, do mesmo
 * jeito que o rótulo de capacidade inventava "a pagar" antes do A2.
 *
 * Decisão do dono em 2026-08-24, durante o UAT: só mensalista entra confirmado
 * sozinho; todo o resto passa pela mão da diretoria, inclusive em pelada free.
 * Isso torna a fila o caminho normal de todo mundo numa pelada sem cobrança, e
 * é justamente onde a palavra errada mais aparece.
 */
export interface StatusVocabulary {
  /** Título da seção e rótulo da opção de status. */
  aguardando: string;
  /** Frase que o próprio membro lê sobre si. */
  aguardandoDetalhe: string;
  /** Como chamar quem já está dentro pra valer. */
  confirmado: string;
}

export function statusVocabulary(peladaCobra: boolean): StatusVocabulary {
  if (peladaCobra) {
    return {
      aguardando: 'Fila de espera',
      aguardandoDetalhe: 'Você está na fila de espera — aguardando pagamento',
      confirmado: 'Confirmado (pago)',
    };
  }
  return {
    aguardando: 'Aguardando confirmação',
    aguardandoDetalhe: 'Você entrou — aguardando a diretoria confirmar',
    confirmado: 'Confirmado',
  };
}
