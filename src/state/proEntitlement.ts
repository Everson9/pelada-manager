import type { Pelada, Subscription } from './types';

/** Mesma regra do `is_pelada_pro()` do banco (migration
 *  20260818005000_pro_grace_period_after_cancel): trialing/active COM
 *  período ainda válido, OU canceled mas o período pago ainda não venceu
 *  (cancelar não corta o que já foi pago — mesma lógica de Netflix/Spotify).
 *
 *  O cliente checava só o `status` e ignorava `currentPeriodEnd`, ou seja,
 *  era mais permissivo que o servidor. Depois que o gate virou real (RLS,
 *  triggers e crons), essa folga passaria a produzir o pior sintoma possível:
 *  a interface libera o controle, o usuário age, e o banco recusa com erro de
 *  RLS. Aplicando a mesma regra dos dois lados, quem trava primeiro é sempre
 *  a interface — o usuário vê paywall, não erro. */
export function isSubscriptionLive(s: Subscription, now: number = Date.now()): boolean {
  const end = s.currentPeriodEnd ? Date.parse(s.currentPeriodEnd) : null;
  const periodStillValid = end == null || !Number.isFinite(end) || end > now;
  if (s.status === 'trialing' || s.status === 'active') return periodStillValid;
  if (s.status === 'canceled') return end != null && Number.isFinite(end) && end > now;
  return false;
}

export interface SorteioOptions {
  /** Desempate entre quem tem o mesmo número de partidas jogadas. */
  ordemChegada: boolean;
  /** Rebalancear os times por estrelas da Classificação técnica. */
  classificacao: boolean;
  /** Mensalista que chegou até o corte entra na frente na primeira escalação. */
  mensalistaPrioridade: boolean;
  mensalistaCutoffHora?: string;
}

/** Sorteio de pelada FREE é o padrão, sem ajustes: por partidas jogadas com
 *  ordem de chegada como desempate.
 *
 *  Não basta congelar as colunas no banco (trigger de 20260815045000). Uma
 *  pelada que FOI Pro e voltou pro free continua com
 *  `sorteio_classificacao_enabled = true` gravado, e seguiria rebalanceando
 *  por estrelas de graça. Por isso o valor EFETIVO é derivado aqui, e é este
 *  o único que o sorteio enxerga.
 *
 *  Só o sorteio passa por aqui — ele roda no reducer local, então não há
 *  caminho de servidor a proteger. O pior caso de um cliente adulterado é
 *  sortear melhor pra si mesmo, sem tocar em dado de ninguém; o que tem dado
 *  no servidor (classificação, mensalista, financeiro) está protegido por
 *  RLS. */
export function effectiveSorteioOptions(
  pelada: Pick<
    Pelada,
    | 'sorteioOrdemChegadaEnabled'
    | 'sorteioClassificacaoEnabled'
    | 'sorteioMensalistaPrioridade'
    | 'sorteioMensalistaCutoffHora'
  > | null
  | undefined,
  isPro: boolean
): SorteioOptions {
  if (!isPro) {
    return { ordemChegada: true, classificacao: false, mensalistaPrioridade: false };
  }
  return {
    ordemChegada: pelada?.sorteioOrdemChegadaEnabled ?? true,
    classificacao: pelada?.sorteioClassificacaoEnabled ?? true,
    mensalistaPrioridade: pelada?.sorteioMensalistaPrioridade ?? false,
    mensalistaCutoffHora: pelada?.sorteioMensalistaCutoffHora,
  };
}
