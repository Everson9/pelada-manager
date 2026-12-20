import type { MemberTier, Participant } from '@/src/state/types';

/** Why a player has no reserved place: 'diarista' = mensalista quota is full
 *  and they're diarista tier, 'capacidade' = confirmed players already fill
 *  the event's/tier's slot count. Null when they do have a place. */
export type WaitlistReason = 'diarista' | 'capacidade' | null;

export interface ConfirmationPriority {
  participant: Participant;
  /** One-based position reserved for this player, or null when they lost priority. */
  position: number | null;
  /** Set only when position is null — why they're waitlisted. */
  reason: WaitlistReason;
}

function timestamp(value?: string): number {
  const parsed = value ? Date.parse(value) : Number.NaN;
  return Number.isFinite(parsed) ? parsed : Number.MAX_SAFE_INTEGER;
}

/** Header text for "how full is this round".
 *
 *  Exceeding capacity is allowed on purpose — nobody is blocked from
 *  confirming, and the organizer sorts out the overflow (dono's call,
 *  2026-08-21). What was wrong was the counter: it added the overflow into
 *  "confirmados", so 25 slots with 28 confirmations read "28 confirmados · 25
 *  vagas", as if all 28 had a place. That hid the very number the organizer
 *  needs in order to adjust — how many are over.
 *
 *  Lives here, not inline in the screens, because both call sites in
 *  RosterScreenContent duplicated the same expression and could drift apart
 *  (the "posição na fila diverge entre telas" complaint).
 *
 *  O A2 (UAT 22/08) já dividiu este texto em "pagos · a pagar", porque
 *  "confirmados" somava quem só declarou com quem pagou enquanto a mesma tela
 *  mandava o primeiro aguardar pagamento. A divisão foi RETIRADA em 24/08, por
 *  decisão do dono: este rótulo aparece no card do próprio membro e no modal
 *  "Minha participação", então era a pelada inteira vendo quantos devem. Quem
 *  precisa desse número é a diretoria, e ela tem o Financeiro.
 *
 *  A honestidade que o A2 buscava não se perdeu — mudou de lugar. A seção de
 *  espera separa quem falta confirmar de quem está dentro, e é ela que fala com
 *  cada pessoa sobre o próprio estado.
 *
 *  Contar os dois na OCUPAÇÃO continua certo: antes do corte ambos seguram vaga
 *  (`orderConfirmed`). */
/**
 * O "N/M" de um cabeçalho de seção, com o excedente ao lado em vez de embutido
 * no numerador.
 *
 * Sem isso a seção imprimia o total cru contra a capacidade — "26/25", que não
 * pode existir — enquanto o rótulo de capacidade, olhando o MESMO estado,
 * mostrava "25/25 · 1 sem vaga". A tela se contradizia (UAT 24/08).
 *
 * Sem capacidade conhecida devolve só a contagem: quem não sabe o teto não deve
 * inventar um.
 */
export function sectionCount(count: number, capacidade?: number): string {
  if (capacidade == null) return String(count);
  const slots = Math.max(0, capacidade);
  const excedente = Math.max(0, count - slots);
  const base = `${Math.min(count, slots)}/${slots}`;
  return excedente === 0 ? base : `${base} · ${excedente} sem vaga`;
}

export function capacityLabel(confirmedCount: number, capacidade: number): string {
  const slots = Math.max(0, capacidade);
  const overflow = Math.max(0, confirmedCount - slots);
  const vagas = `${slots} vagas`;
  // "sem vaga", e nao "na espera": a secao Fila de espera da tela lista quem
  // confirmou e ainda deve pagar — gente que, pela regra, JA SEGURA VAGA. Usar
  // a mesma palavra para "passou da capacidade" fazia a tela mostrar dois
  // numeros diferentes com o mesmo nome, e o dono lia os dois como a mesma
  // coisa (UAT 24/08, B3-02).
  const espera = overflow === 0 ? '' : ` · ${overflow} sem vaga`;
  const dentro = overflow === 0 ? confirmedCount : slots;
  return `${dentro} confirmados · ${vagas}${espera}`;
}

/**
 * Calculates the places reserved in an opened round.
 *
 * Before the payment cutoff, confirmation time defines the order. At and after
 * the cutoff, paid players move to the front in payment order; only the first
 * `capacidade` paid players retain a place. Everyone may still confirm, forming
 * the payment-phase waiting list. A missing capacity means every player has a place.
 */
export function orderConfirmed(
  participants: Participant[],
  capacidade?: number,
  cortePagamento?: string,
  now = new Date()
): ConfirmationPriority[] {
  const confirmed = participants.filter(
    (participant) => participant.status === 'confirmou' || participant.status === 'confirmado'
  );
  const limit = capacidade == null ? confirmed.length : Math.max(0, capacidade);
  const afterCutoff = !!cortePagamento && now.getTime() >= timestamp(cortePagamento);

  const ordered = afterCutoff
    ? [...confirmed].sort((a, b) => {
        const aPaid = a.status === 'confirmado' && !!a.pagouEm;
        const bPaid = b.status === 'confirmado' && !!b.pagouEm;
        if (aPaid !== bPaid) return aPaid ? -1 : 1;
        return aPaid
          ? timestamp(a.pagouEm) - timestamp(b.pagouEm)
          : timestamp(a.confirmouEm) - timestamp(b.confirmouEm);
      })
    : [...confirmed].sort((a, b) => timestamp(a.confirmouEm) - timestamp(b.confirmouEm));

  return ordered.map((participant, index) => ({
    participant,
    position: index < limit ? index + 1 : null,
    reason: index < limit ? null : 'capacidade',
  }));
}

/**
 * Modo mensalista: two fully independent capped queues instead of one shared
 * pool (see .specs/features/mensalista/design.md). Mensalistas rank purely by
 * confirmouEm (no payment-cutoff phase — they never lose priority to a
 * diarista or to corte_pagamento). Diaristas keep exactly orderConfirmed's
 * existing two-phase logic, just capped by diaristaLimit instead of capacidade.
 *
 * Spillover: an overflow mensalista (beyond mensalistaLimit) isn't stuck
 * forever — they wait in confirmouEm order, but can occupy an unfilled
 * diarista slot when diarista demand hasn't used up diaristaLimit. One
 * direction only: diaristas never reclaim a mensalista-reserved slot.
 */
export function orderConfirmedWithTiers(
  participants: Participant[],
  tierByMemberId: Map<string, MemberTier>,
  mensalistaLimit: number | undefined,
  diaristaLimit: number | undefined,
  cortePagamento?: string,
  now = new Date()
): { mensalistas: ConfirmationPriority[]; diaristas: ConfirmationPriority[] } {
  const tierOf = (p: Participant) => tierByMemberId.get(p.memberId) ?? 'diarista';
  const mensalistaParticipants = participants.filter((p) => tierOf(p) === 'mensalista');
  const diaristaParticipants = participants.filter((p) => tierOf(p) !== 'mensalista');

  const confirmedMensalistas = mensalistaParticipants.filter(
    (p) => p.status === 'confirmou' || p.status === 'confirmado'
  );
  const confirmedDiaristas = diaristaParticipants.filter(
    (p) => p.status === 'confirmou' || p.status === 'confirmado'
  );
  const mensLimitBase = mensalistaLimit == null ? 0 : Math.max(0, mensalistaLimit);
  const diaristaSpare =
    diaristaLimit == null ? 0 : Math.max(0, diaristaLimit - confirmedDiaristas.length);
  const mensLimit = mensLimitBase + diaristaSpare;
  const orderedMensalistas = [...confirmedMensalistas].sort(
    (a, b) => timestamp(a.confirmouEm) - timestamp(b.confirmouEm)
  );
  const mensalistas = orderedMensalistas.map((participant, index) => ({
    participant,
    position: index < mensLimit ? index + 1 : null,
    reason: (index < mensLimit ? null : 'capacidade') as WaitlistReason,
  }));

  // Tagged 'diarista' rather than 'capacidade': in mensalista mode the diarista
  // pool is a separate, smaller track by design — missing a place here reads
  // as "you're on the diarista track" rather than "the event is full".
  const diaristas = orderConfirmed(diaristaParticipants, diaristaLimit, cortePagamento, now).map(
    (entry) => ({ ...entry, reason: entry.reason ? ('diarista' as WaitlistReason) : null })
  );

  return { mensalistas, diaristas };
}

/**
 * Modo mensalista com mensalistaLimitEnabled desligado: no separate capped
 * pools — mensalista always gets priority within the event's capacidade,
 * diarista gets whatever capacidade is left over. Mirrors
 * orderConfirmedWithTiers' two-map shape so roster.tsx doesn't need a third
 * rendering path.
 */
export function orderConfirmedPriority(
  participants: Participant[],
  tierByMemberId: Map<string, MemberTier>,
  capacidade: number | undefined,
  cortePagamento?: string,
  now = new Date()
): { mensalistas: ConfirmationPriority[]; diaristas: ConfirmationPriority[] } {
  const tierOf = (p: Participant) => tierByMemberId.get(p.memberId) ?? 'diarista';
  const mensalistaParticipants = participants.filter((p) => tierOf(p) === 'mensalista');
  const diaristaParticipants = participants.filter((p) => tierOf(p) !== 'mensalista');

  const confirmedMensalistas = mensalistaParticipants.filter(
    (p) => p.status === 'confirmou' || p.status === 'confirmado'
  );
  const orderedMensalistas = [...confirmedMensalistas].sort(
    (a, b) => timestamp(a.confirmouEm) - timestamp(b.confirmouEm)
  );
  const mensLimit =
    capacidade == null ? orderedMensalistas.length : Math.min(orderedMensalistas.length, Math.max(0, capacidade));
  const mensalistas = orderedMensalistas.map((participant, index) => ({
    participant,
    position: index < mensLimit ? index + 1 : null,
    reason: (index < mensLimit ? null : 'capacidade') as WaitlistReason,
  }));

  const diaristaCapacity = capacidade == null ? undefined : Math.max(0, capacidade - mensLimit);
  const diaristas = orderConfirmed(diaristaParticipants, diaristaCapacity, cortePagamento, now).map(
    (entry) => ({ ...entry, reason: entry.reason ? ('diarista' as WaitlistReason) : null })
  );

  return { mensalistas, diaristas };
}

/**
 * Reserva as vagas de goleiro antes de qualquer outra conta (CAP-01/CAP-02).
 *
 * **É um pré-passe, de propósito.** A pelada tem três ordenações diferentes
 * conforme a configuração — `orderConfirmed`, `orderConfirmedWithTiers` e
 * `orderConfirmedPriority` — e enfiar cota de gol dentro das três seria
 * triplicar a mesma regra em lugares que já divergem sozinhos. Aqui os goleiros
 * com vaga saem do bolo, e o que sobra segue pelo caminho de sempre com a
 * capacidade de LINHA.
 *
 * O problema que isso resolve, nas palavras do dono (2026-08-22, em campo):
 * *"o goleiro ter contagem à parte, não a capacidade somar com isso, senão vai
 * quebrar sempre"*. Ele queria 23 de linha + 3 goleiros, configurou 25, e ficou
 * recalculando o número toda semana — quando esquecia, alguém legítimo caía na
 * espera.
 *
 * **Goleiro além da cota vira jogador de linha** (decisão do dono, 2026-08-23):
 * ele volta pro bolo e disputa vaga de linha pela ordem normal, que é o mesmo
 * que `goleiro_limit` já faz no sorteio. Ninguém fica sentado esperando uma vaga
 * de gol que não vai abrir.
 *
 * Com `capacidadeGol` nulo ou zero **nada muda**: devolve a lista intacta e
 * nenhum goleiro é reservado. É o estado de toda pelada que existe hoje.
 *
 * Ver `.specs/features/capacidade-goleiro-separada/spec.md`.
 */
export function reserveGoalkeeperSlots(
  participants: Participant[],
  goalkeeperMemberIds: Set<string>,
  capacidadeGol: number | undefined,
  cortePagamento?: string,
  now = new Date()
): { goleiros: ConfirmationPriority[]; restante: Participant[] } {
  const cota = capacidadeGol == null ? 0 : Math.max(0, capacidadeGol);
  if (cota === 0 || goalkeeperMemberIds.size === 0) {
    return { goleiros: [], restante: participants };
  }

  // Goleiro dispensado da cota NESTA rodada sai da disputa e cai no bolo de
  // linha, e a vaga que ele deixou é preenchida pelo próximo na ordem normal —
  // não existe fila paralela (GD-01, GD-03). O cadastro do membro não muda.
  const candidatos = participants.filter(
    (p) => goalkeeperMemberIds.has(p.memberId) && !p.golDispensado
  );
  // Mesma regra de desempate do resto do app: hora de confirmação, e pagamento
  // na frente depois do corte. Reusar `orderConfirmed` mantém as duas coisas
  // em sincronia sem repetir a lógica de corte aqui.
  const ordenados = orderConfirmed(candidatos, cota, cortePagamento, now);
  const comVaga = ordenados.filter((entry) => entry.position != null);
  const reservados = new Set(comVaga.map((entry) => entry.participant.memberId));

  return {
    goleiros: comVaga,
    // O goleiro excedente NÃO é removido: ele volta pro bolo e disputa vaga de
    // linha como qualquer um.
    restante: participants.filter((p) => !reservados.has(p.memberId)),
  };
}

/**
 * O cabeçalho quando a pelada separa a cota de gol.
 *
 * Mostra o total, porque é o número que o organizador combina com a quadra, mas
 * mostra as duas cotas ao lado — sem isso, trocar um problema de conta por um de
 * interpretação era o risco registrado em CAP-05.
 */
export function capacityLabelComGol(
  confirmedLinha: number,
  capacidadeLinha: number,
  confirmedGol: number,
  capacidadeGol: number
): string {
  const vagasLinha = Math.max(0, capacidadeLinha);
  const vagasGol = Math.max(0, capacidadeGol);
  const excedente = Math.max(0, confirmedLinha - vagasLinha);
  const base = `${Math.min(confirmedLinha, vagasLinha)}/${vagasLinha} linha · ${Math.min(confirmedGol, vagasGol)}/${vagasGol} gol`;
  // Mesma troca de palavra de `capacityLabel` (B3-02): quem excede a capacidade
  // esta SEM VAGA, e nao "na espera" — a Fila de espera e' outra coisa.
  return excedente === 0 ? base : `${base} · ${excedente} sem vaga`;
}
