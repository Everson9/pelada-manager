/** Regras do calendário de temporadas — puras, sem banco e sem React.
 *
 *  Dividir um ciclo em N temporadas, batizar cada uma e descobrir se a
 *  proposta encosta no que já existe são exatamente as decisões que o dono vai
 *  conferir na tela antes de confirmar. Ficando aqui, dá pra provar por teste
 *  (REGRA-09 da spec) sem subir Postgres nenhum.
 *
 *  Spec: .specs/features/temporadas/spec.md (CAL-06, CAL-07, ADM-04). */

export type SeasonStatus = 'planned' | 'active' | 'finished';

export interface Season {
  id: string;
  peladaId: string;
  name: string;
  /** ISO `YYYY-MM-DD`. */
  startsOn: string;
  /** ISO `YYYY-MM-DD`, ou null na temporada legada, que vale até segunda ordem. */
  endsOn: string | null;
  status: SeasonStatus;
  endedAt: string | null;
  summary: SeasonSummary | null;
}

export interface SeasonSummary {
  rounds: number;
  matches: number;
  players: number;
  goals: number;
  leaders: {
    memberId: string;
    name: string;
    gols: number;
    assistencias: number;
    desarmes: number;
    defesasDificeis: number;
    faltas: number;
    jogos: number;
  }[];
}

/** Uma temporada ainda não gravada, do jeito que o assistente propõe. */
export interface SeasonDraft {
  name: string;
  startsOn: string;
  endsOn: string;
}

export const MIN_SEASONS_PER_CYCLE = 2;
export const MAX_SEASONS_PER_CYCLE = 6;

export function toISODate(date: Date): string {
  const month = String(date.getUTCMonth() + 1).padStart(2, '0');
  const day = String(date.getUTCDate()).padStart(2, '0');
  return `${date.getUTCFullYear()}-${month}-${day}`;
}

/** Datas de calendário são tratadas em UTC de ponta a ponta: `new Date('2026-01-01')`
 *  já é meia-noite UTC, e somar meses no fuso local faria a divisão pular um dia
 *  em quem está a oeste de Greenwich — que é o caso do Brasil inteiro. */
function parseISODate(iso: string): Date {
  return new Date(`${iso}T00:00:00.000Z`);
}

function addMonths(date: Date, months: number): Date {
  const result = new Date(date.getTime());
  const targetDay = result.getUTCDate();
  result.setUTCMonth(result.getUTCMonth() + months, 1);
  // 31 de janeiro + 1 mês não existe: cai no último dia de fevereiro em vez de
  // vazar pra março, senão a temporada seguinte começaria antes da anterior
  // acabar e o trigger de sobreposição recusaria o calendário inteiro.
  const lastDayOfTargetMonth = new Date(Date.UTC(result.getUTCFullYear(), result.getUTCMonth() + 1, 0)).getUTCDate();
  result.setUTCDate(Math.min(targetDay, lastDayOfTargetMonth));
  return result;
}

function addDays(date: Date, days: number): Date {
  const result = new Date(date.getTime());
  result.setUTCDate(result.getUTCDate() + days);
  return result;
}

/** O app inteiro digita data como DD/MM/AAAA (ver `isValidRoundDate` e o
 *  OpenPeladaModal); o banco guarda ISO. A conversão fica aqui pra que a aba de
 *  temporada não invente um formato próprio. */
export function brToISO(br: string): string | null {
  const match = br.trim().match(/^(\d{2})\/(\d{2})\/(\d{4})$/);
  if (!match) return null;
  const [, day, month, year] = match;
  const iso = `${year}-${month}-${day}`;
  const parsed = parseISODate(iso);
  // Rejeita 31/02: o Date rola pro mês seguinte em vez de falhar.
  if (Number.isNaN(parsed.getTime()) || toISODate(parsed) !== iso) return null;
  return iso;
}

export function isoToBR(iso: string): string {
  const [year, month, day] = iso.split('-');
  return `${day}/${month}/${year}`;
}

export function formatPeriod(startsOn: string, endsOn: string | null): string {
  const short = (iso: string) => {
    const date = parseISODate(iso);
    return `${String(date.getUTCDate()).padStart(2, '0')}/${String(date.getUTCMonth() + 1).padStart(2, '0')}/${date.getUTCFullYear()}`;
  };
  return endsOn ? `${short(startsOn)} → ${short(endsOn)}` : `desde ${short(startsOn)}`;
}

/** Divide um ciclo de 12 meses em `count` temporadas seguidas, sem buraco entre
 *  elas: cada uma termina na véspera do início da próxima. */
export function proposeSeasons(count: number, cycleStartsOn: string, cycleMonths = 12): SeasonDraft[] {
  if (!Number.isInteger(count) || count < MIN_SEASONS_PER_CYCLE || count > MAX_SEASONS_PER_CYCLE) {
    throw new Error(`O ciclo precisa ter de ${MIN_SEASONS_PER_CYCLE} a ${MAX_SEASONS_PER_CYCLE} temporadas.`);
  }
  const start = parseISODate(cycleStartsOn);
  const drafts: SeasonDraft[] = [];
  for (let index = 0; index < count; index += 1) {
    // Os meses são distribuídos pelas bordas (não `cycleMonths / count` fixo),
    // então 12/5 vira 3+2+3+2+2 em vez de deixar sobra sem dono no fim do ano.
    const seasonStart = addMonths(start, Math.round((cycleMonths * index) / count));
    const nextStart = addMonths(start, Math.round((cycleMonths * (index + 1)) / count));
    drafts.push({
      name: suggestSeasonName(index, count, seasonStart),
      startsOn: toISODate(seasonStart),
      endsOn: toISODate(addDays(nextStart, -1)),
    });
  }
  return drafts;
}

export function suggestSeasonName(index: number, count: number, start: Date): string {
  const year = start.getUTCFullYear();
  if (count === 2) return `${index + 1}º semestre ${year}`;
  if (count === 3) return `${index + 1}º quadrimestre ${year}`;
  if (count === 4) return `${index + 1}º trimestre ${year}`;
  return `${index + 1}ª temporada ${year}`;
}

export interface CalendarConflict {
  /** Nome da temporada proposta que bateu. */
  draftName: string;
  /** Nome da temporada que já existe. */
  existingName: string;
}

function overlaps(aStart: string, aEnd: string | null, bStart: string, bEnd: string | null): boolean {
  // Sem data de fim, a temporada vale até segunda ordem — qualquer coisa que
  // comece depois dela colide.
  if (aEnd !== null && aEnd < bStart) return false;
  if (bEnd !== null && bEnd < aStart) return false;
  return true;
}

/** Mesma regra do trigger `assert_season_range_free`, rodada antes de gravar
 *  para que o usuário conserte na tela em vez de levar erro do banco. */
export function findConflicts(drafts: SeasonDraft[], existing: Season[]): CalendarConflict[] {
  const conflicts: CalendarConflict[] = [];
  for (const draft of drafts) {
    for (const season of existing) {
      if (overlaps(draft.startsOn, draft.endsOn, season.startsOn, season.endsOn)) {
        conflicts.push({ draftName: draft.name, existingName: season.name });
      }
    }
  }
  return conflicts;
}

/** Erros de proposta que não dependem do que já existe. */
export function validateDrafts(drafts: SeasonDraft[]): string | null {
  for (const draft of drafts) {
    if (!draft.name.trim()) return 'Toda temporada precisa de um nome.';
    if (draft.name.trim().length > 80) return `O nome "${draft.name.trim().slice(0, 20)}..." passa de 80 caracteres.`;
    if (!draft.startsOn || !draft.endsOn) return `A temporada "${draft.name}" precisa de data de início e de fim.`;
    if (draft.endsOn < draft.startsOn) return `A temporada "${draft.name}" termina antes de começar.`;
  }
  const sorted = [...drafts].sort((a, b) => a.startsOn.localeCompare(b.startsOn));
  for (let index = 1; index < sorted.length; index += 1) {
    if (sorted[index].startsOn <= sorted[index - 1].endsOn) {
      return `"${sorted[index - 1].name}" e "${sorted[index].name}" pegam os mesmos dias.`;
    }
  }
  const names = drafts.map((draft) => draft.name.trim().toLowerCase());
  if (new Set(names).size !== names.length) return 'Duas temporadas do calendário têm o mesmo nome.';
  return null;
}

function containsDate(season: Season, today: string): boolean {
  return season.startsOn <= today && (season.endsOn === null || today <= season.endsOn);
}

/** A temporada corrente é derivada da data, nunca de uma coluna de status —
 *  é isso que faz a virada acontecer sozinha (CAL-03).
 *
 *  Encerrada nunca é corrente, mesmo que o intervalo pegue hoje: o ranking dela
 *  está congelado e o resumo já foi calculado. Acontece de verdade quando a
 *  diretoria encerra antes da data — o fim vira hoje, e o dia de hoje continua
 *  dentro dela até virar a meia-noite. */
export function currentSeason(seasons: Season[], today: string): Season | null {
  const matches = seasons.filter((season) => season.status !== 'finished' && containsDate(season, today));
  if (matches.length === 0) return null;
  // Empate só acontece com dado legado anterior ao trigger; a mais recente vence.
  return matches.sort((a, b) => b.startsOn.localeCompare(a.startsOn))[0];
}

/** Tudo que já se fechou: por data ou por encerramento manual. A encerrada que
 *  ainda cobre hoje entra aqui, não em "próximas". */
export function pastSeasons(seasons: Season[], today: string): Season[] {
  return seasons
    .filter((season) => season.status === 'finished' || (season.endsOn !== null && season.endsOn < today))
    .sort((a, b) => b.startsOn.localeCompare(a.startsOn));
}

export function futureSeasons(seasons: Season[], today: string): Season[] {
  return seasons
    .filter((season) => season.status !== 'finished' && season.startsOn > today)
    .sort((a, b) => a.startsOn.localeCompare(b.startsOn));
}

export type PeriodCut = 'all' | 'week' | 'month' | 'threeMonths';

export const PERIOD_OPTIONS: { key: PeriodCut; label: string }[] = [
  { key: 'all', label: 'Temporada inteira' },
  { key: 'week', label: 'Última semana' },
  { key: 'month', label: 'Último mês' },
  { key: 'threeMonths', label: 'Últimos 3 meses' },
];

/** Corta uma janela DENTRO da temporada escolhida — não da pelada inteira.
 *  "Última semana" numa temporada passada é a última semana ANTES dela
 *  terminar, não os últimos 7 dias corridos a partir de hoje.
 *
 *  `'all'` devolve `{}` de propósito: sem `since`/`until`, a RPC usa só o
 *  `season_id`, que já é "a temporada inteira" — não precisa recalcular o
 *  intervalo aqui pra depois o servidor comparar com o mesmo intervalo. */
export function periodCutRange(season: Season, cut: PeriodCut, today: string): { since?: string; until?: string } {
  if (cut === 'all') return {};
  const untilISO = season.endsOn !== null && season.endsOn < today ? season.endsOn : today;
  const until = parseISODate(untilISO);
  const since = cut === 'week' ? addDays(until, -7) : cut === 'month' ? addMonths(until, -1) : addMonths(until, -3);
  const sinceISO = toISODate(since);
  return { since: sinceISO < season.startsOn ? season.startsOn : sinceISO, until: untilISO };
}

/** "1 gol" / "2 gols". Sem isso a tela escreve "1 gols em 1 rodadas". */
export function plural(count: number, singular: string, pluralForm: string): string {
  return `${count} ${count === 1 ? singular : pluralForm}`;
}

/** Traduz o que o Postgres devolve nas RPCs de temporada. Sem isso o dono lê
 *  "duplicate key value violates unique constraint pelada_seasons_pelada_id_name_key"
 *  na tela do celular. */
export function seasonErrorMessage(error: { message?: string; code?: string } | null | undefined): string | null {
  if (!error) return null;
  const message = error.message ?? '';
  if (error.code === '23505' || message.includes('duplicate key')) {
    return 'Já existe uma temporada com esse nome nesta pelada.';
  }
  // A mensagem do trigger de sobreposição já vem pronta e nomeia a temporada
  // conflitante — repassar é melhor do que genericizar.
  if (message.includes('se sobrepõe à temporada')) return message;
  if (message.includes('apenas dono e diretoria') || message.includes('apenas diretoria')) {
    return 'Só o dono e a diretoria mexem nas temporadas.';
  }
  if (message.includes('encerrada não pode ser alterada')) {
    return 'Temporada encerrada não muda mais — o ranking dela está congelado.';
  }
  return message || 'Não deu pra falar com o servidor agora.';
}
