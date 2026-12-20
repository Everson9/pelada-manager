/** Catálogo de features do plano Pro — fonte única de texto.
 *
 *  Antes de existir este arquivo, o que era Pro estava espalhado em strings
 *  soltas dentro de cada tela (`unlocks={[...]}` escrito à mão em nove
 *  lugares), e a lista completa não existia em canto nenhum — nem no código,
 *  nem na SDD. Isso é o que permitiu o bug de 2026-08-14: automações pagas
 *  rodando em pelada free porque ninguém tinha a lista pra conferir.
 *
 *  Espelha `.specs/features/pro-entitlement-server/spec.md`. Ao adicionar uma
 *  feature Pro, adicione aqui PRIMEIRO — o gate do servidor e o texto da
 *  interface saem os dois desta lista. */

export type ProScope = 'pelada' | 'member';

export interface ProFeature {
  /** Nome curto, do jeito que aparece no controle bloqueado. */
  titulo: string;
  /** Uma linha explicando o que a função faz — é o que convence a assinar.
   *  Sempre concreto: o que passa a acontecer, não adjetivo. */
  oQueFaz: string;
  escopo: ProScope;
}

export const PRO_FEATURES = {
  caixa: {
    titulo: 'Caixa',
    oQueFaz: 'Lança entrada e saída do dinheiro da pelada, com saldo e histórico do mês.',
    escopo: 'pelada',
  },
  cobrancas: {
    titulo: 'Gestão de cobranças',
    oQueFaz: 'Controla quem pagou mensalidade e diária, com baixa da diretoria.',
    escopo: 'pelada',
  },
  cobrancaAutomatica: {
    titulo: 'Cobrança automática',
    oQueFaz: 'Avisa cada mensalista quando abre a mensalidade, quando está perto de vencer e quando atrasa.',
    escopo: 'pelada',
  },
  bloqueioInadimplencia: {
    titulo: 'Bloqueio por inadimplência',
    oQueFaz: 'Quem está com a mensalidade vencida sem baixa não confirma presença até acertar.',
    escopo: 'pelada',
  },
  comandoEmDupla: {
    titulo: 'Comando em dupla',
    oQueFaz: 'Dono e diretoria gerenciam a rodada juntos, cada um do seu celular, se vendo ao vivo.',
    escopo: 'pelada',
  },
  mural: {
    titulo: 'Mural de avisos',
    oQueFaz: 'A diretoria posta recado pra pelada inteira e todo mundo recebe notificação.',
    escopo: 'pelada',
  },
  ranking: {
    titulo: 'Ranking e artilharia',
    oQueFaz: 'Pódio e tabela de estatísticas da pelada — gols, vitórias, participações.',
    escopo: 'pelada',
  },
  temporadas: {
    titulo: 'Temporadas',
    oQueFaz: 'Divide o ano em temporadas com data marcada — o ranking vira e a anterior fica guardada com o campeão.',
    escopo: 'pelada',
  },
  classificacao: {
    titulo: 'Classificação técnica',
    oQueFaz: 'Dá nota de 1 a 5 estrelas pra cada jogador, usada pra equilibrar os times.',
    escopo: 'pelada',
  },
  /** Só o AJUSTE do Tribunal é pago — o Tribunal em si (votar, receber nota,
   *  ver o resultado da rodada) continua livre em qualquer pelada, de
   *  propósito. Decisão do dono, 2026-08-21: o Tribunal é o que faz o grupo
   *  abrir o app depois do jogo, e pelada free é o funil que vira pelada
   *  paga. O que se cobra é dor de organizador (caixa, cobrança, ranking,
   *  automação), não a diversão do jogador. Pelada free usa os padrões: 5
   *  estrelas, 5 horas de votação e contestação ligada. */
  tribunalConfig: {
    titulo: 'Ajustes do Tribunal',
    oQueFaz: 'Define quantas horas a votação fica aberta e se cada jogador pode contestar os próprios números.',
    escopo: 'pelada',
  },
  brasao: {
    titulo: 'Brasão personalizado',
    oQueFaz: 'Escudo da pelada no topo da tela e na carta evolutiva dos jogadores.',
    escopo: 'pelada',
  },
  autoAbertura: {
    titulo: 'Abertura automática',
    oQueFaz: 'A rodada da semana abre sozinha no dia e hora marcados, sem ninguém precisar lembrar.',
    escopo: 'pelada',
  },
  autoEncerramento: {
    titulo: 'Encerramento automático',
    oQueFaz: 'A pelada se finaliza sozinha no horário de término, com aviso antes pra dar tempo de esticar.',
    escopo: 'pelada',
  },
  mensalista: {
    titulo: 'Modo mensalista',
    oQueFaz: 'Separa mensalista de diarista em grupos de vaga próprios — mensalista confirma direto, sem esperar baixa.',
    escopo: 'pelada',
  },
  sorteioPrioridade: {
    titulo: 'Prioridade de mensalista no sorteio',
    oQueFaz: 'Mensalista que chega até o horário de corte entra na frente na primeira escalação do dia.',
    escopo: 'pelada',
  },
  sorteioClassificacao: {
    titulo: 'Sorteio equilibrado',
    oQueFaz: 'Rebalanceia os times por estrelas da Classificação pra os lados ficarem parecidos em nível.',
    escopo: 'pelada',
  },
  sorteioDesempate: {
    titulo: 'Desempate do sorteio',
    oQueFaz: 'Escolhe como desempatar quem tem o mesmo número de partidas: ordem de chegada ou sorteio aleatório.',
    escopo: 'pelada',
  },
  timesDistribuicaoAutomatica: {
    titulo: 'Distribuir times automaticamente',
    oQueFaz: 'Monta os times antecipados já equilibrados por estrelas, em vez de escalar um por um.',
    escopo: 'pelada',
  },
  caixaTransparencia: {
    titulo: 'Transparência do Caixa',
    oQueFaz: 'Deixa qualquer membro ver o resumo do financeiro — saldo, entradas e saídas do mês.',
    escopo: 'pelada',
  },
  notasRecebidas: {
    titulo: 'Notas recebidas',
    oQueFaz: 'Mostra quem te deu quantas estrelas no Tribunal, ao vivo ou depois.',
    escopo: 'member',
  },
  vetar: {
    titulo: 'Veto do Tribunal',
    oQueFaz: 'Vota no pior da rodada, anonimamente.',
    escopo: 'member',
  },
  cartaEstudio: {
    titulo: 'Estúdio da carta',
    oQueFaz: 'Métricas exclusivas de evolução e cosméticos desbloqueados na sua carta.',
    escopo: 'member',
  },
} satisfies Record<string, ProFeature>;

export type ProFeatureId = keyof typeof PRO_FEATURES;

/** Explicitamente NÃO-Pro. Existe pelo mesmo motivo que a lista acima: o bug de
 *  2026-08-14 nasceu de features cuja cobrança nunca tinha sido escrita em
 *  lugar nenhum, então "não decidido" virou "acidentalmente Pro". Registrar o
 *  que é free custa uma linha e impede a mesma classe de engano na direção
 *  oposta.
 *
 *  Feedback in-app é free por decisão de produto: cobrar para o usuário fazer
 *  um favor ao produto é ruim, e a coleta vale mais justamente na base free,
 *  que é o funil da paga. */
export const EXPLICITLY_FREE = ['feedback-in-app'] as const;

/** Pelada Pro (ferramenta de gestão, valor pra quem organiza) custa mais que
 *  Jogador Pro (perk pessoal) — produtos diferentes na Stripe, ver
 *  STRIPE_PRICE_ID_PELADA / STRIPE_PRICE_ID_MEMBER. */
export const PRO_PRICE_LABEL: Record<ProScope, string> = {
  pelada: 'R$ 41,00/mês',
  member: 'R$ 12,00/mês',
};

export const PRO_SCOPE_LABEL: Record<ProScope, string> = {
  pelada: 'PELADA PRO',
  member: 'JOGADOR PRO',
};

/** Bullets do `PaywallCard` a partir dos ids — mantém o texto de venda igual
 *  ao texto do controle bloqueado. */
export function unlocksFor(ids: ProFeatureId[]): string[] {
  return ids.map((id) => `${PRO_FEATURES[id].titulo} — ${PRO_FEATURES[id].oQueFaz}`);
}

/** Duas contagens de dias que ficaram iguais até 14/09/2026 e por isso viviam
 *  soltas como o literal "7 dias" em seis arquivos. Agora são diferentes, e
 *  confundir uma com a outra é erro de consumidor, não de texto:
 *
 *  - `TRIAL_DIAS` é OFERTA nossa. Muda quando a gente quiser — subiu de 7 para
 *    14 em 14/09/2026, na véspera de publicar na Play, para tirar peso do topo
 *    do funil. O período real de cada canal ainda é configurado fora daqui
 *    (`nextDueDate` no checkout da Asaas, campo do SKU na Play Console): este
 *    valor é o que a interface PROMETE, e os três têm que bater.
 *  - `ARREPENDIMENTO_DIAS` é LEI — art. 49 do CDC, compra fora do
 *    estabelecimento. Não se negocia, não sobe junto com a oferta, e só vale
 *    para quem FOI COBRADO (quem está no teste grátis não tem o que estornar).
 *
 *  Regra prática: se a frase fala de "grátis", é TRIAL_DIAS; se fala de
 *  "estorno" ou "dinheiro de volta", é ARREPENDIMENTO_DIAS. */
export const TRIAL_DIAS = 14;
export const ARREPENDIMENTO_DIAS = 7;
