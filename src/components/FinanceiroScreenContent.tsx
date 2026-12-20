import { useEffect, useMemo, useState } from 'react';
import { ActivityIndicator, KeyboardAvoidingView, Modal, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { Redirect, router } from 'expo-router';
import { SafeAreaView } from 'react-native-safe-area-context';
import Ionicons from '@expo/vector-icons/Ionicons';

import { useAuth } from '@/src/state/AuthContext';
import { useAppState } from '@/src/state/AppStateContext';
import { supabase } from '@/src/lib/supabase';
import { Avatar } from '@/src/components/Avatar';
import { IconButton } from '@/src/components/IconButton';
import { PaywallCard } from '@/src/components/PaywallCard';
import { unlocksFor } from '@/src/components/pro/proCatalog';
import { proErrorMessage } from '@/src/lib/proError';
import { colors, radii, spacing } from '@/src/theme/colors';
import { TECLADO_EM_MODAL } from '@/src/lib/tecladoEmModal';
import { insetBarraInferior } from '@/src/theme/insets';
import { confirmAction } from '@/src/lib/confirm';
import { usePullRefresh } from '@/src/components/usePullRefresh';
import { fontSizes } from '@/src/theme/typography';

// Financeiro/Cobranças/Mensalistas/Minha cobrança used to be 4 separate menu
// entries (3 for dono/diretoria) — merged into one screen with role-aware
// tabs so the nav menu isn't cluttered with near-duplicate "money" entries.
// Resumo stays visible to every member (saldo + gráfico, no per-lançamento
// detail, no edit control) as the "transparência do caixa" the organizer
// asked for without handing out write access.
type Tab = 'resumo' | 'caixa' | 'cobrancas' | 'minha';
type Lancamento = { id: string; tipo: 'entrada' | 'saida'; descricao: string; valor: number; data: string };
type LedgerItem = { id?: string; tipo: 'entrada' | 'saida'; valor: number; data: string; label: string };

const TAB_LABELS: Record<Tab, string> = {
  resumo: 'Resumo',
  caixa: 'Caixa',
  cobrancas: 'Cobranças',
  minha: 'Extrato',
};

const money = (value: number) => `${value < 0 ? '-' : ''}R$ ${Math.abs(value).toFixed(2).replace('.', ',')}`;
const moneySigned = (value: number) => `${value < 0 ? '-' : '+'}R$ ${Math.abs(value).toFixed(2).replace('.', ',')}`;
// Fuso LOCAL, não UTC: com `toISOString()` o mês virava às 21h do último dia
// (Brasil, UTC-3) e, no dia 30/09 à noite, a aba Cobranças abria em outubro,
// a mensalidade paga em setembro aparecia "em aberto" e as contagens zeravam.
const monthKey = (d = new Date()) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
const MONTH_LABELS = ['jan', 'fev', 'mar', 'abr', 'mai', 'jun', 'jul', 'ago', 'set', 'out', 'nov', 'dez'];
function monthLabelFull(value: string) { return new Intl.DateTimeFormat('pt-BR', { month: 'long', year: 'numeric' }).format(new Date(value + 'T12:00:00')); }

// events.date is a free-form `text` column (not a real `date` type), and
// Supabase's embed for diarista_pagamentos.events comes back as an array
// in some query shapes and a single object in others — normalize both,
// and never blindly append 'T12:00:00' to a string that might already
// carry a time/offset (that's what produced "Invalid Date" before).
function formatEventDateSafe(raw: { date: string } | { date: string }[] | null | undefined): string {
  const row = Array.isArray(raw) ? raw[0] : raw;
  if (!row?.date) return '—';
  const parsed = row.date.includes('T') ? new Date(row.date) : new Date(`${row.date}T12:00:00`);
  return Number.isNaN(parsed.getTime()) ? '—' : parsed.toLocaleDateString('pt-BR');
}

export default function FinanceiroScreenContent() {
  // Arrow em vez da referencia direta: o hook e' chamado no topo, antes de
  // `loadAll` existir no escopo de execucao.
  const pullRefresh = usePullRefresh(() => loadAll());
  const { session, loaded: authLoaded } = useAuth();
  const {
    activePelada, activeEvent, state, loaded: stateLoaded, roleFor,
    setMemberTier, setMemberBlocked, refreshFromRemote, isPeladaPro,
  } = useAppState();
  const canManage = !!activePelada && ['dono', 'diretoria'].includes(roleFor(activePelada.id) ?? '');
  const isOwner = !!activePelada && roleFor(activePelada.id) === 'dono';
  const me = state.members.find((m) => m.peladaId === activePelada?.id && m.userId === session?.user.id);
  const isPro = !!activePelada && isPeladaPro(activePelada.id);

  const [tab, setTab] = useState<Tab>(canManage ? 'resumo' : 'minha');

  // --- Resumo/Caixa state. Caixa full detail + edit is organizer-only, and
  // so is reading the raw tables below (RLS: `caixa_lancamentos` is
  // organizer-only SELECT, `mensalista_pagamentos`/`diarista_pagamentos`
  // let a member read only their OWN row) — a non-organizer computing
  // "saldo em caixa" from these was really computing "meu total pago", not
  // the pelada's cash flow (real bug: looked like a personal wallet). Resumo
  // now reads the real aggregate via `get_pelada_cash_summary` (RPC,
  // SECURITY DEFINER) instead — see `resumo`/`resumoDenied` below. ---
  const [lancamentos, setLancamentos] = useState<Lancamento[]>([]);
  const [mensalistaPagos, setMensalistaPagos] = useState<{ member_id: string; competencia: string; pago_em: string; valor?: number | null }[]>([]);
  const [diaristaPagos, setDiaristaPagos] = useState<{ pago_em: string; valor: number | null }[]>([]);
  const [resumo, setResumo] = useState<{ saldo: number; entradas_mes: number; saidas_mes: number; balanco_mes: number } | null>(null);
  const [resumoDenied, setResumoDenied] = useState(false);
  const [expandedYear, setExpandedYear] = useState<number | null>(null);
  const [newOpen, setNewOpen] = useState(false);
  const [newSaving, setNewSaving] = useState(false);
  const [newTipo, setNewTipo] = useState<'entrada' | 'saida'>('saida');
  const [newDescricao, setNewDescricao] = useState('');
  const [newValor, setNewValor] = useState('');
  const [newError, setNewError] = useState<string | null>(null);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [adjustBalanceOpen, setAdjustBalanceOpen] = useState(false);
  const [adjustBalanceValue, setAdjustBalanceValue] = useState('');
  const [adjustBalanceError, setAdjustBalanceError] = useState<string | null>(null);
  const [adjustBalanceSaving, setAdjustBalanceSaving] = useState(false);

  // --- Cobranças state (organizer-only — manage mensalista/diarista status) ---
  const [cobSearch, setCobSearch] = useState('');
  const [cobPayments, setCobPayments] = useState<Record<string, string>>({});
  // Every unpaid/paid diária for this pelada, any round — not just the
  // current one. A guest ("convidado") only ever plays one round and now
  // sticks around (see 20260809140000 migration) until that specific
  // round's diária is settled, so their debt has to be resolvable even
  // after a newer round has already started.
  const [diaristaPagamentosAll, setDiaristaPagamentosAll] = useState<{ member_id: string; event_id: string; pago_em: string | null }[]>([]);
  const [cobReference, setCobReference] = useState(monthKey() + '-01');
  const [cobSelectedMemberId, setCobSelectedMemberId] = useState<string | null>(null);
  const [cobMemberHistory, setCobMemberHistory] = useState<{ competencia: string; pago_em: string | null; baixa_por?: string | null }[]>([]);
  const [cobMonthsOpen, setCobMonthsOpen] = useState(false);
  const [cobMonthCursor, setCobMonthCursor] = useState(monthKey() + '-01');
  // Overview-level "trocar mês" (no member selected yet) — separate from
  // cobMonthsOpen, which is the PER-MEMBER month manager and requires
  // cobSelected to be set (the "Trocar mês" pill used to call setCobMonthsOpen
  // with no member selected, so its modal's visibility guard — !!cobSelected
  // — was always false and it silently did nothing).
  const [cobOverviewMonthOpen, setCobOverviewMonthOpen] = useState(false);
  const [cobPaymentAction, setCobPaymentAction] = useState<{ competencia: string; paid: boolean } | null>(null);
  const [cobConfigOpen, setCobConfigOpen] = useState(false);
  // Valor da diária fora do paywall: `diarista_valor` nunca entrou na lista de
  // colunas congeladas de `20260821140000_ajustes_tribunal_sao_pro.sql` — só
  // `mensalista_valor` está lá —, então cobrar diária já era decisão de produto
  // como recurso livre. A tela é que trancava o campo junto com a aba inteira,
  // e o efeito era perverso: quem configurou a diária com Pro e depois saiu do
  // Pro ficava cobrando para sempre, sem botão para desligar. Gating tira
  // recurso; não pode deixar o recurso ligado e tirar o controle.
  const [diariaOnlyOpen, setDiariaOnlyOpen] = useState(false);
  const [diariaOnlyValor, setDiariaOnlyValor] = useState('');
  const [diariaOnlyError, setDiariaOnlyError] = useState<string | null>(null);
  const [cobPaymentDay, setCobPaymentDay] = useState('');
  const [cobDueDay, setCobDueDay] = useState('');
  const [cobMensalistaValor, setCobMensalistaValor] = useState('');
  const [cobDiaristaValor, setCobDiaristaValor] = useState('');
  const [cobConfigError, setCobConfigError] = useState<string | null>(null);
  const [cobBlockConfirmOpen, setCobBlockConfirmOpen] = useState(false);
  const [cobTierSaving, setCobTierSaving] = useState(false);
  const [chargeSending, setChargeSending] = useState(false);

  // --- Minha cobrança state (everyone — personal extract) ---
  const [minhaPaidAt, setMinhaPaidAt] = useState<string | null>(null);
  const [minhaExtrato, setMinhaExtrato] = useState<{ key: string; label: string; signedValor: number; date: string; pendente: boolean }[]>([]);

  const members = useMemo(
    () => state.members.filter((m) => m.peladaId === activePelada?.id),
    [state.members, activePelada?.id]
  );

  async function loadAll() {
    if (!activePelada) return;
    const [{ data: lanc }, { data: mensal }, { data: diaria }] = await Promise.all([
      supabase.from('caixa_lancamentos').select('id,tipo,descricao,valor,data').eq('pelada_id', activePelada.id).order('data', { ascending: false }),
      supabase.from('mensalista_pagamentos').select('member_id,competencia,pago_em,valor').eq('pelada_id', activePelada.id).not('pago_em', 'is', null),
      supabase.from('diarista_pagamentos').select('pago_em,valor').eq('pelada_id', activePelada.id).not('pago_em', 'is', null),
    ]);
    setLancamentos((lanc ?? []).map((l) => ({ ...l, valor: Number(l.valor) })));
    setMensalistaPagos((mensal ?? []) as { member_id: string; competencia: string; pago_em: string; valor?: number | null }[]);
    setDiaristaPagos((diaria ?? []) as { pago_em: string; valor: number | null }[]);
  }
  // Organizer only — the raw tables this reads are RLS-restricted to
  // organizer/own-row (see comment on the state above), so a member running
  // this would just get empty/partial data for no benefit; their Resumo
  // numbers come from the RPC effect below instead.
  useEffect(() => { if (canManage) void loadAll(); }, [activePelada?.id, canManage]);

  // Resumo's headline numbers (saldo/entradas/saídas do mês), for everyone.
  // Organizer already has the real thing via the client-side ledger below
  // (RLS grants them full read), but calling the same RPC for both keeps
  // one code path instead of branching Resumo's numbers by role.
  useEffect(() => {
    if (!activePelada) return;
    if (!canManage && !activePelada.financeiroTransparente) {
      setResumo(null);
      setResumoDenied(true);
      return;
    }
    setResumoDenied(false);
    let cancelled = false;
    supabase.rpc('get_pelada_cash_summary', { p_pelada_id: activePelada.id }).then(({ data, error }) => {
      if (cancelled) return;
      if (error || !data || !data[0]) { setResumo(null); setResumoDenied(true); return; }
      const row = data[0] as { saldo: number | null; entradas_mes: number | null; saidas_mes: number | null; balanco_mes: number | null };
      setResumo({
        saldo: Number(row.saldo ?? 0),
        entradas_mes: Number(row.entradas_mes ?? 0),
        saidas_mes: Number(row.saidas_mes ?? 0),
        balanco_mes: Number(row.balanco_mes ?? 0),
      });
    });
    return () => { cancelled = true; };
  }, [activePelada?.id, activePelada?.financeiroTransparente, canManage]);

  // Cobranças-only queries — gated so a regular member opening this screen
  // (Resumo/Minha cobrança only) never fires organizer-only requests.
  async function loadCobrancaPayments() {
    if (!activePelada || !canManage) return;
    const { data } = await supabase.from('mensalista_pagamentos').select('member_id,pago_em').eq('pelada_id', activePelada.id).eq('competencia', cobReference);
    setCobPayments(Object.fromEntries((data ?? []).filter((p) => p.pago_em).map((p) => [p.member_id, p.pago_em])));
    setCobPaymentDay(activePelada.mensalistaCobrancaDia ? String(activePelada.mensalistaCobrancaDia) : '');
    setCobDueDay(activePelada.mensalistaVencimentoDia ? String(activePelada.mensalistaVencimentoDia) : '');
    setCobMensalistaValor(activePelada.mensalistaValor != null ? String(activePelada.mensalistaValor) : '');
    setCobDiaristaValor(activePelada.diaristaValor != null ? String(activePelada.diaristaValor) : '');
  }
  useEffect(() => { void loadCobrancaPayments(); }, [activePelada?.id, cobReference, canManage]);
  // Pelada-wide, not scoped to activeEvent — a guest's diária can still be
  // pending from an OLDER round (they stick around until paid now), so the
  // Cobranças list needs to find/settle debts outside the current round too.
  async function loadDiaristaPagamentos() {
    if (!activePelada || !canManage) return;
    const { data } = await supabase.from('diarista_pagamentos').select('member_id,event_id,pago_em').eq('pelada_id', activePelada.id);
    setDiaristaPagamentosAll(data ?? []);
  }
  useEffect(() => { void loadDiaristaPagamentos(); }, [activePelada?.id, canManage]);
  useEffect(() => {
    if (!cobSelectedMemberId || !activePelada || !canManage) return;
    void supabase.from('mensalista_pagamentos').select('competencia,pago_em,baixa_por').eq('pelada_id', activePelada.id).eq('member_id', cobSelectedMemberId).order('competencia', { ascending: false })
      .then(({ data }) => setCobMemberHistory(data ?? []));
  }, [cobSelectedMemberId, activePelada?.id, cobPayments, canManage]);

  // Minha cobrança queries — everyone with a member row in this pelada.
  useEffect(() => {
    if (!activePelada || !me) return;
    void supabase.from('mensalista_pagamentos').select('pago_em').eq('member_id', me.id).eq('competencia', monthKey() + '-01').maybeSingle()
      .then(({ data }) => setMinhaPaidAt(data?.pago_em ?? null));
  }, [activePelada?.id, me?.id]);
  useEffect(() => {
    if (!activePelada || !me) return;
    const diaristaTier = me.tier !== 'mensalista';
    const currentCompetencia = monthKey() + '-01';
    (async () => {
      // Each period (mês/rodada) is either quitado (paid — net 0, shown only
      // as history) or pendente (owed — counts against the saldo below).
      // Old code pushed every past "baixa" as a positive amount that kept
      // stacking with no offset, so the total just grew forever after every
      // payment ("tive 2 baixas e ficou +80") — meaningless for "will devo
      // algo?". Saldo now sums ONLY pendente entries.
      const items: { key: string; label: string; signedValor: number; date: string; pendente: boolean }[] = [];
      if (!diaristaTier) {
        // `valor` congelado na baixa: sem ele o extrato reprecificava o
        // histórico depois de um reajuste (mensalidade antiga virava o valor
        // novo) e discordava do Caixa, que já lê a coluna congelada.
        const { data } = await supabase.from('mensalista_pagamentos').select('competencia,pago_em,valor').eq('member_id', me.id).order('competencia', { ascending: false });
        for (const row of (data ?? []) as { competencia: string; pago_em: string | null; valor: number | null }[]) {
          if (row.pago_em) items.push({ key: `m-${row.competencia}`, label: `Mensalidade paga · ${monthLabelFull(row.competencia)}`, signedValor: row.valor ?? activePelada.mensalistaValor ?? 0, date: row.pago_em, pendente: false });
        }
        if (!minhaPaidAt && activePelada.mensalistaCobrancaDia && owesCompetencia(me, currentCompetencia)) {
          items.unshift({ key: 'm-open', label: `Mensalidade em aberto · ${monthLabelFull(currentCompetencia)}`, signedValor: -(activePelada.mensalistaValor ?? 0), date: new Date().toISOString(), pendente: true });
        }
      } else {
        const { data } = await supabase.from('diarista_pagamentos').select('pago_em,valor,event_id,events(date)').eq('member_id', me.id).order('pago_em', { ascending: false });
        const linhas = (data ?? []) as unknown as { pago_em: string | null; valor: number | null; event_id: string; events: { date: string } | { date: string }[] | null }[];
        for (const row of linhas) {
          if (row.pago_em) items.push({ key: `d-${row.pago_em}`, label: `Diária paga · rodada de ${formatEventDateSafe(row.events)}`, signedValor: row.valor ?? activePelada.diaristaValor ?? 0, date: row.pago_em, pendente: false });
        }
        const participant = activeEvent?.participants.find((p) => p.memberId === me.id);
        if (participant && (participant.status === 'confirmou' || participant.status === 'confirmado') && !items.some((i) => i.key.startsWith('d-') && new Date(i.date).toDateString() === new Date().toDateString())) {
          // Pagou = existe BAIXA nesta rodada. Desde a AD-005 marcar
          // "Confirmado" pergunta antes de registrar o pagamento e "Deixar
          // devendo" é caminho normal: ler o status como quitação fazia a
          // diretoria ver "deve a diária" enquanto o próprio jogador lia
          // "você está em dia".
          const jaPagouRodada = linhas.some((r) => r.event_id === activeEvent?.id && r.pago_em);
          if (!jaPagouRodada) items.unshift({ key: 'd-open', label: 'Diária pendente · rodada atual', signedValor: -(activePelada.diaristaValor ?? 0), date: new Date().toISOString(), pendente: true });
        }
      }
      setMinhaExtrato(items);
    })();
  }, [activePelada?.id, me?.id, minhaPaidAt, activeEvent?.id]);

  if (authLoaded && !session) return <Redirect href="/login" />;
  if (!stateLoaded) return null;
  if (!activePelada) return <Redirect href="/peladas" />;

  const tabs: Tab[] = ['resumo', ...(canManage ? (['caixa', 'cobrancas'] as Tab[]) : []), ...(me ? (['minha'] as Tab[]) : [])];
  const activeTab = tabs.includes(tab) ? tab : tabs[0];

  // Every payment/lançamento reduced to one flat "entrada/saida" ledger, so
  // Resumo/Caixa read from a single timeline instead of juggling 3 sources.
  const ledger: LedgerItem[] = [
    ...lancamentos.map((l) => ({ id: l.id, tipo: l.tipo, valor: l.valor, data: l.data, label: l.descricao })),
    // Valor congelado no pagamento; só cai pro valor atual em linha antiga
    // (anterior à coluna), que é o melhor possível pra dado já gravado.
    ...mensalistaPagos.map((p) => ({ tipo: 'entrada' as const, valor: p.valor ?? activePelada.mensalistaValor ?? 0, data: p.pago_em.slice(0, 10), label: 'Mensalidade' })),
    ...diaristaPagos.map((p) => ({ tipo: 'entrada' as const, valor: p.valor ?? activePelada.diaristaValor ?? 0, data: p.pago_em.slice(0, 10), label: 'Diária' })),
  ];

  const saldoCaixa = ledger.reduce((sum, l) => sum + (l.tipo === 'entrada' ? l.valor : -l.valor), 0);
  const thisMonth = monthKey();
  const entradasMes = ledger.filter((l) => l.tipo === 'entrada' && l.data.slice(0, 7) === thisMonth).reduce((s, l) => s + l.valor, 0);
  const saidasMes = ledger.filter((l) => l.tipo === 'saida' && l.data.slice(0, 7) === thisMonth).reduce((s, l) => s + l.valor, 0);
  const balancoMes = entradasMes - saidasMes;

  const mensalistas = members.filter((m) => m.tier === 'mensalista');
  const diaristasCob = members.filter((m) => m.tier !== 'mensalista');
  // null mensalistaDesde = became mensalista before this field existed —
  // never gate them (would wrongly clear everyone's history). Only members
  // promoted from now on have a real date, and a competência before it was
  // never something they owed — they weren't mensalista yet.
  const owesCompetencia = (member: { mensalistaDesde?: string | null } | undefined, competencia: string) =>
    !member?.mensalistaDesde || member.mensalistaDesde <= competencia;
  const mensalistasOwingThisMonthResumo = mensalistas.filter((m) => owesCompetencia(m, thisMonth + '-01'));
  const mensalistasPagosCount = mensalistaPagos.filter((p) => p.competencia.slice(0, 7) === thisMonth).length;
  const mensalidadesAReceber =
    Math.max(0, mensalistasOwingThisMonthResumo.length - mensalistasPagosCount) * (activePelada.mensalistaValor ?? 0);

  // Last 6 months, oldest → newest, total entradas per month (bar heights).
  const now = new Date();
  const months = Array.from({ length: 6 }, (_, i) => {
    const d = new Date(now.getFullYear(), now.getMonth() - (5 - i), 1);
    const key = monthKey(d);
    const total = ledger.filter((l) => l.tipo === 'entrada' && l.data.slice(0, 7) === key).reduce((s, l) => s + l.valor, 0);
    return { key, label: MONTH_LABELS[d.getMonth()], total, current: key === thisMonth };
  });
  const maxMonth = Math.max(1, ...months.map((m) => m.total));

  const years = [...new Set(ledger.map((l) => Number(l.data.slice(0, 4))))].sort((a, b) => b - a);

  function openNewLancamento() {
    setEditingId(null); setNewTipo('saida'); setNewDescricao(''); setNewValor(''); setNewError(null);
    setNewOpen(true);
  }

  function openEditLancamento(l: LedgerItem) {
    if (!l.id) return; // Mensalidade/Diária rows are derived, not manual entries — not editable here
    setEditingId(l.id); setNewTipo(l.tipo); setNewDescricao(l.label); setNewValor(String(l.valor).replace('.', ',')); setNewError(null);
    setNewOpen(true);
  }

  async function saveLancamento() {
    if (newSaving) return;
    const valor = Number(newValor.replace(',', '.'));
    if (!newDescricao.trim()) { setNewError('Descreva o lançamento.'); return; }
    if (!Number.isFinite(valor) || valor <= 0) { setNewError('Informe um valor válido.'); return; }
    setNewSaving(true);
    const payload = { tipo: newTipo, descricao: newDescricao.trim(), valor };
    const { error } = editingId
      ? await supabase.from('caixa_lancamentos').update(payload).eq('id', editingId)
      : await supabase.from('caixa_lancamentos').insert({ pelada_id: activePelada!.id, ...payload });
    if (error) { setNewSaving(false); setNewError(proErrorMessage(error)); return; }
    // Wait for the reload before closing the sheet — closing right after the
    // insert, before the list refreshes, is the same "closes onto stale
    // data" bug fixed elsewhere this session.
    await loadAll();
    setNewSaving(false);
    setNewOpen(false); setEditingId(null); setNewDescricao(''); setNewValor(''); setNewError(null);
  }

  async function deleteLancamento() {
    if (!editingId || newSaving) return;
    setNewSaving(true);
    const { error } = await supabase.from('caixa_lancamentos').delete().eq('id', editingId);
    if (error) { setNewSaving(false); setNewError(proErrorMessage(error)); return; }
    await loadAll();
    setNewSaving(false);
    setNewOpen(false); setEditingId(null); setNewDescricao(''); setNewValor(''); setNewError(null);
  }

  function openAdjustBalance() {
    setAdjustBalanceValue(String(saldoCaixa).replace('.', ','));
    setAdjustBalanceError(null);
    setAdjustBalanceOpen(true);
  }
  // The saldo isn't a stored counter — it's always the sum of every
  // lançamento/mensalidade/diária. There's nothing to overwrite directly, so
  // "corrigir o saldo" for real cash-count-doesn't-match-app situations is
  // implemented as: figure out the gap between what's typed and what's
  // computed, and log a single manual lançamento (entrada or saída) for that
  // gap — same audit trail as any other lançamento, just auto-computed so
  // the organizer doesn't have to do the subtraction themselves.
  async function saveAdjustBalance() {
    if (adjustBalanceSaving) return;
    const target = Number(adjustBalanceValue.replace(',', '.'));
    if (!Number.isFinite(target)) { setAdjustBalanceError('Informe um valor válido.'); return; }
    const delta = Math.round((target - saldoCaixa) * 100) / 100;
    if (delta === 0) { setAdjustBalanceOpen(false); return; }
    setAdjustBalanceSaving(true);
    const { error } = await supabase.from('caixa_lancamentos').insert({
      pelada_id: activePelada!.id,
      tipo: delta > 0 ? 'entrada' : 'saida',
      descricao: 'Ajuste de saldo',
      valor: Math.abs(delta),
    });
    if (error) { setAdjustBalanceSaving(false); setAdjustBalanceError(proErrorMessage(error)); return; }
    // Só libera o botão depois do refresh: soltando antes, um segundo toque
    // recalculava o delta sobre o saldo VELHO e inseria um segundo "Ajuste de
    // saldo" — o caixa terminava errado pelo dobro da diferença.
    await loadAll();
    setAdjustBalanceSaving(false);
    setAdjustBalanceOpen(false);
  }

  // --- Cobranças helpers (ported from the old mensalistas.tsx screen) ---
  const cobDue = Number(cobDueDay || activePelada.mensalistaVencimentoDia || 0);
  const today = new Date().getDate();
  const cobStatusFor = (id: string) => {
    const member = members.find((m) => m.id === id);
    if (!owesCompetencia(member, cobReference)) {
      return `Mensalista a partir de ${member!.mensalistaDesde ? new Date(member!.mensalistaDesde + 'T12:00:00').toLocaleDateString('pt-BR') : ''} — ainda não cobra ${monthLabelFull(cobReference)}`;
    }
    return cobPayments[id]
      ? 'Pago'
      : member?.inadimplenteBloqueado
        ? `Bloqueado: ${monthLabelFull(cobReference)} · ${activePelada.mensalistaValor != null ? `R$ ${activePelada.mensalistaValor.toFixed(2).replace('.', ',')}` : 'valor não definido'} venceu dia ${cobDue} sem baixa`
        : !cobDue
          ? 'Configure a cobrança'
          // `today` é só o DIA do mês: olhando julho em setembro, uma
          // mensalidade não paga aparecia "A vencer" se hoje fosse antes do
          // dia do vencimento. Mês passado está em atraso; mês futuro, a vencer.
          : cobReference < monthKey() + '-01'
            ? 'Em atraso'
            : cobReference > monthKey() + '-01'
              ? 'A vencer'
              : today > cobDue ? 'Em atraso' : today === cobDue ? 'Vence hoje' : 'A vencer';
  };

  async function togglePayment(memberId: string, competencia: string = cobReference) {
    const already = cobMemberHistory.some((h) => h.competencia === competencia && h.pago_em);
    // O erro do banco (policy `is_pelada_pro`, RLS, rede) era descartado: o
    // toque não fazia nada, sem mensagem, e a tela voltava ao estado anterior
    // como se ninguém tivesse clicado.
    const { error } = already
      ? await supabase.from('mensalista_pagamentos').delete().eq('member_id', memberId).eq('competencia', competencia)
      // `valor` congelado no momento do pagamento: sem isso, reajustar a
      // mensalidade reprecificava todo o histórico (saldo, gráfico, totais).
      : await supabase.from('mensalista_pagamentos').upsert({ pelada_id: activePelada!.id, member_id: memberId, competencia, pago_em: new Date().toISOString(), valor: activePelada!.mensalistaValor ?? null, baixa_por: session?.user.id ?? null }, { onConflict: 'member_id,competencia' });
    if (error) {
      confirmAction('Não deu', proErrorMessage(error) ?? 'Não foi possível salvar agora.', 'Entendi', () => {});
      return;
    }
    await loadCobrancaPayments();
    await supabase.from('mensalista_pagamentos').select('competencia,pago_em,baixa_por').eq('pelada_id', activePelada!.id).eq('member_id', memberId).order('competencia', { ascending: false }).then(({ data }) => setCobMemberHistory(data ?? []));
  }
  function monthWindow(
    cursor: string,
    member?: { mensalistaDesde?: string | null },
    // O corte de "não inventar dívida antiga" só faz sentido no gerenciador
    // POR MEMBRO. Na visão geral de Cobranças ele apagava todo o passado: a
    // lista só mostrava do mês atual pra frente, e voltar com "‹" devolvia
    // lista VAZIA, sem explicação — a diretoria não conseguia conferir quem
    // pagou em julho.
    limitarAoInicioDoMensalista = true
  ): { competencia: string; label: string }[] {
    const base = new Date(`${cursor}T12:00:00`);
    // Legacy mensalistas have no trustworthy transition date in the database.
    // Never invent a debt from before this billing control/app existed: their
    // month manager starts at the current competência instead of exposing an
    // arbitrary backlog.
    const startsAt = limitarAoInicioDoMensalista ? member?.mensalistaDesde ?? `${monthKey()}-01` : '0000-01-01';
    return Array.from({ length: 12 }, (_, i) => {
      const date = new Date(base.getFullYear(), base.getMonth() + i - 5, 1);
      const competencia = `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-01`;
      return { competencia, label: monthLabelFull(competencia) };
    }).filter(({ competencia }) => competencia >= startsAt);
  }
  function moveMonthCursor(delta: number) {
    const date = new Date(`${cobMonthCursor}T12:00:00`);
    date.setMonth(date.getMonth() + delta);
    setCobMonthCursor(`${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-01`);
  }
  function closeMemberBillingFlow() {
    setCobPaymentAction(null);
    setCobMonthsOpen(false);
    setCobBlockConfirmOpen(false);
    setCobSelectedMemberId(null);
  }
  function closeMonthManager() {
    setCobPaymentAction(null);
    setCobMonthsOpen(false);
  }
  function cancelPaymentConfirmation() {
    setCobPaymentAction(null);
    setCobMonthsOpen(true);
  }
  async function toggleDiaristaPayment(memberId: string, eventId: string, alreadyPaid: boolean) {
    const currentParticipant = activeEvent?.id === eventId
      ? activeEvent.participants.find((participant) => participant.memberId === memberId)
      : undefined;
    if (!alreadyPaid && activeEvent?.id === eventId && currentParticipant?.status !== 'confirmado') {
      confirmAction('Aguardando confirmação', 'Só é possível dar baixa na diária de quem confirmou presença nesta rodada.', 'Entendi', () => {});
      return;
    }
    // Mesmo motivo do `togglePayment`: erro engolido deixava o organizador
    // achando que a baixa foi dada.
    const { error } = alreadyPaid
      ? await supabase.from('diarista_pagamentos').delete().eq('event_id', eventId).eq('member_id', memberId)
      : await supabase.from('diarista_pagamentos').upsert({ pelada_id: activePelada!.id, event_id: eventId, member_id: memberId, valor: activePelada!.diaristaValor ?? null, pago_em: new Date().toISOString(), baixa_por: session?.user.id ?? null }, { onConflict: 'event_id,member_id' });
    if (error) {
      confirmAction('Não deu', proErrorMessage(error) ?? 'Não foi possível salvar agora.', 'Entendi', () => {});
      return;
    }
    // A paid guest gets deleted server-side (trigger) — refreshFromRemote
    // picks that up too, not just loadDiaristaPagamentos.
    await Promise.all([loadDiaristaPagamentos(), refreshFromRemote()]);
  }
  // A guest only ever plays one round — if they're not in the CURRENT
  // round's roster, look for the one (older, already finalized) round
  // where they do have a participants row instead. Regular diaristas
  // normally resolve via the current round; this fallback mainly exists
  // for them, but also covers any diarista whose old debt never got paid.
  function relevantDiaristaEventId(memberId: string): string | undefined {
    if (activeEvent?.participants.some((p) => p.memberId === memberId)) return activeEvent.id;
    const candidates = state.events.filter(
      (e) => e.peladaId === activePelada!.id && e.id !== activeEvent?.id && e.participants.some((p) => p.memberId === memberId)
    );
    return candidates.at(-1)?.id;
  }
  function diariaPaidFor(memberId: string, eventId: string | undefined): boolean {
    if (!eventId) return false;
    return diaristaPagamentosAll.some((p) => p.member_id === memberId && p.event_id === eventId && p.pago_em);
  }

  // "A Receber" contava SÓ mensalidade, ignorando as diárias da rodada aberta.
  // Numa pelada com muito diarista — ou numa pelada sem mensalista nenhum, que
  // é o padrão do plano free — o número aparecia baixíssimo ou zerado enquanto
  // havia dinheiro real a receber naquele dia.
  //
  // Sem filtro de mês de propósito: `events.date` é "DD/MM/YYYY", não ISO
  // (ver `to_date(v_date, 'DD/MM/YYYY')` no banco), então recortar por mês
  // exigiria parsear o formato aqui só pra excluir o caso de uma rodada aberta
  // virar o mês — e essa diária continua sendo devida de qualquer jeito. É a
  // rodada em aberto, é dinheiro a receber.
  //
  // Fica aqui embaixo, e não junto do cálculo da mensalidade, porque depende
  // de `diariaPaidFor` — a mesma função que a lista de Cobranças usa pra
  // decidir quem está devendo. Duas contas diferentes pra mesma pergunta
  // divergiriam na primeira mudança de regra.
  const diariasAReceber = activeEvent
    ? diaristasCob.filter(
        (m) =>
          activeEvent.participants.some((p) => p.memberId === m.id && p.status === 'confirmado') &&
          !diariaPaidFor(m.id, activeEvent.id)
      ).length * (activePelada.diaristaValor ?? 0)
    : 0;
  const aReceber = mensalidadesAReceber + diariasAReceber;
  /**
   * Quem deu a baixa, pelo `user_id` gravado em `baixa_por` (FBN-04).
   *
   * Resolve contra os membros da pelada porque e' o nome que o grupo conhece —
   * o e-mail da conta nao diz nada pra ninguem, e expo-lo seria vazar dado que
   * a tela nao precisa. Sem correspondencia, devolve null e a tela nao afirma
   * nada: diretor que saiu da pelada nao vira "alguem" inventado.
   */
  function nomeDeQuemDeuBaixa(userId: string): string | null {
    const autor = state.members.find((m) => m.peladaId === activePelada?.id && m.userId === userId);
    return autor?.name ?? null;
  }

  async function chargeMember(memberId: string, memberName: string, message: string) {
    if (!activePelada || chargeSending) return;
    setChargeSending(true);
    const { error } = await supabase.rpc('charge_member_payment', {
      p_pelada_id: activePelada.id,
      p_member_id: memberId,
      p_message: message,
    });
    setChargeSending(false);
    if (error) {
      confirmAction('Não deu', error.message ?? 'Não foi possível cobrar agora — talvez esse jogador não tenha conta no app.', 'OK', () => {});
      return;
    }
    confirmAction('Cobrança enviada', `${memberName} recebeu a notificação.`, 'OK', () => {});
  }
  function openCobConfig() {
    setCobPaymentDay(activePelada!.mensalistaCobrancaDia ? String(activePelada!.mensalistaCobrancaDia) : '');
    setCobDueDay(activePelada!.mensalistaVencimentoDia ? String(activePelada!.mensalistaVencimentoDia) : '');
    setCobMensalistaValor(activePelada!.mensalistaValor != null ? String(activePelada!.mensalistaValor) : '');
    setCobDiaristaValor(activePelada!.diaristaValor != null ? String(activePelada!.diaristaValor) : '');
    setCobConfigError(null); setCobConfigOpen(true);
  }
  function openDiariaOnly() {
    setDiariaOnlyValor(activePelada!.diaristaValor != null ? String(activePelada!.diaristaValor) : '');
    setDiariaOnlyError(null);
    setDiariaOnlyOpen(true);
  }
  async function saveDiariaOnly() {
    // Campo vazio é uma resposta legítima, e a mais importante delas: é assim
    // que a pelada deixa de cobrar. `saveCobConfig` não serve aqui porque exige
    // os dias de cobrança do mensalista, que a pelada free não tem.
    const digitado = diariaOnlyValor.trim() === '' ? null : Number(diariaOnlyValor.replace(',', '.'));
    if (digitado != null && (!Number.isFinite(digitado) || digitado < 0)) {
      setDiariaOnlyError('Digite um valor válido, ou deixe em branco para não cobrar diária.');
      return;
    }
    // Zero e branco já significavam a mesma coisa pro app (`peladaCobra` testa
    // `> 0`), mas zero fazia o card anunciar "R$ 0,00 por rodada" em vez de
    // "não cobra diária". Guardar um só evita dois jeitos de dizer a mesma
    // coisa, com um deles lendo como cobrança de zero real.
    const diaria = digitado === 0 ? null : digitado;
    const { error } = await supabase
      .from('peladas')
      .update({ diarista_valor: diaria })
      .eq('id', activePelada!.id);
    if (error) { setDiariaOnlyError(error.message); return; }
    await refreshFromRemote();
    setDiariaOnlyOpen(false);
  }
  async function saveCobConfig() {
    const payment = Number(cobPaymentDay), day = Number(cobDueDay);
    const mensal = cobMensalistaValor === '' ? null : Number(cobMensalistaValor.replace(',', '.'));
    const diaria = cobDiaristaValor === '' ? null : Number(cobDiaristaValor.replace(',', '.'));
    if (!Number.isInteger(payment) || payment < 1 || payment > 31 || !Number.isInteger(day) || day < payment || day > 31 || (mensal != null && (!Number.isFinite(mensal) || mensal < 0)) || (diaria != null && (!Number.isFinite(diaria) || diaria < 0))) {
      setCobConfigError('Escolha dias válidos: o vencimento precisa ser igual ou depois do dia para pagar.');
      return;
    }
    const { error } = await supabase.from('peladas').update({ mensalista_cobranca_dia: payment, mensalista_vencimento_dia: day, mensalista_valor: mensal, diarista_valor: diaria }).eq('id', activePelada!.id);
    if (error) { setCobConfigError(error.message); return; }
    await refreshFromRemote(); setCobConfigOpen(false);
  }

  const cobSelected = members.find((m) => m.id === cobSelectedMemberId) ?? null;
  // Same guard as the Cobranças list rows — only fall back to an older
  // round for a GUEST not in the current one; otherwise a regular diarista
  // who once paid some unrelated ancient round would show as already paid
  // here just because relevantDiaristaEventId found *something*.
  const cobSelectedInCurrentRound = !!cobSelected && !!activeEvent?.participants.some((p) => p.memberId === cobSelected.id);
  const selectedDiariaEventId = !cobSelected
    ? undefined
    : cobSelectedInCurrentRound
      ? activeEvent?.id
      : cobSelected.isGuest
        ? relevantDiaristaEventId(cobSelected.id)
        : undefined;
  const selectedDiariaPaid = diariaPaidFor(cobSelected?.id ?? '', selectedDiariaEventId);
  // Excludes mensalistas whose mensalista_desde hasn't arrived yet — they
  // don't owe this competência, so they shouldn't inflate "EM ABERTO".
  const mensalistasOwingThisMonth = mensalistas.filter((m) => owesCompetencia(m, cobReference));
  const cobPaidCount = mensalistasOwingThisMonth.filter((m) => cobPayments[m.id]).length;

  // --- Minha cobrança derived values ---
  const minhaDiarista = me?.tier !== 'mensalista';
  // O que manda é a PELADA cobrar, não o tier do membro: numa pelada sem
  // cobrança o tier ainda existe (organiza o sorteio), mas não há dívida — a
  // tela chegou a ameaçar bloqueio por mensalidade "vence dia não definido"
  // numa pelada 100% grátis (dogfood 28/08, ISSUE-001).
  const peladaCobraMensalista = activePelada.mensalistaMode === true;
  const peladaCobraDiarista = activePelada.diaristaValor != null;
  const minhaCobranca = minhaDiarista ? peladaCobraDiarista : peladaCobraMensalista;
  const minhaParticipant = activeEvent?.participants.find((p) => p.memberId === me?.id);
  const minhaStatus = !me ? '' : !minhaCobranca
    ? 'Esta pelada não tem cobrança configurada'
    : minhaDiarista
    ? (minhaParticipant?.status === 'confirmado' ? 'Pagamento confirmado para esta rodada' : minhaParticipant?.status === 'confirmou' ? 'Você está na fila; falta confirmar o pagamento' : 'Você ainda não confirmou esta rodada')
    : (minhaPaidAt ? 'Mensalidade em dia' : me.inadimplenteBloqueado ? 'Participação bloqueada por falta de baixa' : 'Mensalidade aguardando baixa');
  // Devido agora = só o que está pendente. Itens quitados (paid) já se
  // resolveram no ato da baixa e não entram na conta — não é um "saldo
  // credor" que cresce a cada pagamento.
  const minhaDevido = minhaExtrato.filter((i) => i.pendente).reduce((s, i) => s + i.signedValor, 0);
  const minhaEmDia = minhaDevido >= 0;

  return (
    <SafeAreaView style={styles.page}>
      <View style={styles.header}>
        <View style={styles.headerBrand}>
          <View style={styles.headerIcon}><Ionicons name="wallet" size={22} color={colors.primary} /></View>
          <View style={{ flex: 1 }}>
            <Text style={styles.eyebrow}>FINANCEIRO DA PELADA</Text>
            <Text accessibilityRole="header" style={styles.title}>{activePelada.name}</Text>
            <Text style={styles.headerHint}>Caixa, cobranças e pagamentos em um só lugar</Text>
          </View>
        </View>
        <IconButton name="arrow-back-outline" onPress={() => (router.canGoBack() ? router.back() : router.push('/roster'))} />
      </View>

      <View style={styles.tabBar}>
        {tabs.map((t) => (
          <Pressable accessibilityRole="button" key={t} style={[styles.tabButton, activeTab === t && styles.tabButtonActive]} onPress={() => setTab(t)}>
            <Text style={[styles.tabButtonText, activeTab === t && styles.tabButtonTextActive]} numberOfLines={1}>{TAB_LABELS[t].toUpperCase()}</Text>
          </Pressable>
        ))}
      </View>

      <ScrollView refreshControl={pullRefresh} contentContainerStyle={styles.content}>
        {activeTab === 'resumo' && (
          <>
            {resumoDenied ? (
              <View style={styles.saldoCard}>
                <View style={styles.saldoKicker}>
                  <Ionicons name="lock-closed-outline" size={14} color={colors.gold} />
                  <Text style={styles.saldoKickerText}>Resumo do Caixa</Text>
                </View>
                <Text style={styles.hint}>
                  A diretoria ainda não ativou a transparência do Caixa pra esta pelada. Peça pra
                  ativar em Configurações da Pelada → Geral, se quiser acompanhar o saldo.
                </Text>
              </View>
            ) : (
              <>
                <View style={styles.saldoCard}>
                  <View style={styles.saldoKicker}><Ionicons name="wallet-outline" size={14} color={colors.primary} /><Text style={styles.saldoKickerText}>Saldo em caixa</Text></View>
                  <Text style={styles.saldoValue}>{money(resumo?.saldo ?? 0)}</Text>
                  {canManage && (
                    <View style={styles.chartRow}>
                      {months.map((m) => (
                        <View key={m.key} style={styles.chartCol}>
                          <View style={[styles.chartBar, { height: 6 + (m.total / maxMonth) * 60, backgroundColor: m.current ? colors.primary : colors.borderStrong }]} />
                          <Text style={[styles.chartLabel, m.current && { color: colors.primary }]}>{m.label}.</Text>
                        </View>
                      ))}
                    </View>
                  )}
                </View>

                <View style={styles.metricsGrid}>
                  <View style={styles.metricCard}>
                    <Ionicons name="trending-up-outline" size={16} color={colors.primary} />
                    <Text style={styles.metricLabel}>Entradas do mês</Text>
                    <Text style={[styles.metricValue, { color: colors.primary }]}>+{money(resumo?.entradas_mes ?? 0)}</Text>
                  </View>
                  <View style={styles.metricCard}>
                    <Ionicons name="trending-down-outline" size={16} color={colors.danger} />
                    <Text style={styles.metricLabel}>Saídas do mês</Text>
                    <Text style={[styles.metricValue, { color: colors.danger }]}>-{money(resumo?.saidas_mes ?? 0)}</Text>
                  </View>
                  <View style={styles.metricCard}>
                    <Ionicons name="git-compare-outline" size={16} color={(resumo?.balanco_mes ?? 0) >= 0 ? colors.primary : colors.danger} />
                    <Text style={styles.metricLabel}>Balanço do mês</Text>
                    <Text style={[styles.metricValue, { color: (resumo?.balanco_mes ?? 0) >= 0 ? colors.primary : colors.danger }]}>{money(resumo?.balanco_mes ?? 0)}</Text>
                  </View>
                  {canManage && (
                    <View style={styles.metricCard}>
                      <Ionicons name="arrow-down-circle-outline" size={16} color={colors.gold} />
                      <Text style={styles.metricLabel}>A Receber</Text>
                      <Text style={[styles.metricValue, { color: colors.gold }]}>{money(aReceber)}</Text>
                    </View>
                  )}
                </View>
              </>
            )}
          </>
        )}

        {activeTab === 'caixa' && canManage && !isPro && (
          <PaywallCard
            scope="pelada"
            scopeId={activePelada.id}
            canPurchase={isOwner}
            unlocks={unlocksFor(['caixa', 'cobrancas', 'cobrancaAutomatica'])}
          />
        )}

        {activeTab === 'caixa' && canManage && isPro && (
          <>
            <View style={styles.cashHero}><View><Text style={styles.cardKicker}>SALDO ACUMULADO</Text><Text style={styles.cashHeroValue}>{money(saldoCaixa)}</Text></View><View style={styles.cashHeroIcon}><Ionicons name="wallet-outline" size={22} color={colors.primary} /></View></View>
            <Pressable accessibilityRole="button" style={styles.adjustBalanceButton} onPress={openAdjustBalance}>
              <Ionicons name="swap-vertical-outline" size={14} color={colors.primary} />
              <Text style={styles.adjustBalanceButtonText}>Ajustar saldo</Text>
            </Pressable>
            <Text style={styles.section}>POR PERÍODO</Text>
            {years.length === 0 && <Text style={styles.hint}>Nenhum lançamento ainda.</Text>}
            {years.map((year) => {
              const yearLedger = ledger.filter((l) => l.data.slice(0, 4) === String(year));
              const yearTotal = yearLedger.reduce((s, l) => s + (l.tipo === 'entrada' ? l.valor : -l.valor), 0);
              const open = expandedYear === year;
              return (
                <View key={year}>
                  <Pressable accessibilityRole="button" style={styles.row} onPress={() => setExpandedYear(open ? null : year)}>
                    <Text style={styles.rowLabel}>{year}</Text>
                    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                      <Text style={[styles.rowValue, { color: yearTotal >= 0 ? colors.primary : colors.danger }]}>{money(yearTotal)}</Text>
                      <Ionicons name={open ? 'chevron-up' : 'chevron-down'} size={16} color={colors.textMuted} />
                    </View>
                  </Pressable>
                  {open && yearLedger
                    .sort((a, b) => b.data.localeCompare(a.data))
                    .map((l, i) => (
                      <Pressable accessibilityRole="button"
                        key={i}
                        style={styles.lancRow}
                        disabled={!l.id}
                        onPress={() => openEditLancamento(l)}
                      >
                        <View style={{ flex: 1 }}>
                          <Text style={styles.lancLabel}>{l.label}</Text>
                          <Text style={styles.lancDate}>{new Date(l.data + 'T12:00:00').toLocaleDateString('pt-BR')}</Text>
                        </View>
                        <Text style={[styles.lancValue, { color: l.tipo === 'entrada' ? colors.primary : colors.danger }]}>{l.tipo === 'entrada' ? '+' : '-'}{money(l.valor)}</Text>
                        {l.id && <Ionicons name="chevron-forward" size={14} color={colors.textMuted} style={{ marginLeft: 4 }} />}
                      </Pressable>
                    ))}
                </View>
              );
            })}
          </>
        )}

        {activeTab === 'cobrancas' && canManage && !isPro && (
          <View style={styles.billingCard}>
            <Text style={styles.cardKicker}>VALOR DA DIÁRIA</Text>
            <Text style={styles.billingTitle}>
              {activePelada.diaristaValor != null
                ? `R$ ${activePelada.diaristaValor.toFixed(2).replace('.', ',')} por rodada`
                : 'Esta pelada não cobra diária'}
            </Text>
            <Text style={styles.hint}>Cobrar (ou parar de cobrar) a diária não depende do Pro. Deixe em branco para não cobrar nada.</Text>
            <Pressable accessibilityRole="button" style={styles.configButton} onPress={openDiariaOnly}>
              <Text style={styles.configText}>{activePelada.diaristaValor != null ? 'Ajustar diária' : 'Definir diária'}</Text>
              <Text style={styles.configArrow}>›</Text>
            </Pressable>
          </View>
        )}

        {activeTab === 'cobrancas' && canManage && !isPro && (
          <PaywallCard
            scope="pelada"
            scopeId={activePelada.id}
            canPurchase={isOwner}
            unlocks={unlocksFor(['cobrancas', 'cobrancaAutomatica', 'bloqueioInadimplencia', 'caixa'])}
          />
        )}

        {activeTab === 'cobrancas' && canManage && isPro && (
          <>
            <View style={styles.billingCard}>
              <Text style={styles.cardKicker}>REGRA ATUAL DA PELADA</Text>
              <Text style={styles.billingTitle}>{activePelada.mensalistaVencimentoDia ? `Pagar dia ${activePelada.mensalistaCobrancaDia ?? '—'} · vence dia ${activePelada.mensalistaVencimentoDia}` : 'Cobrança ainda não configurada'}</Text>
              <Text style={styles.hint}>Mensalista: {activePelada.mensalistaValor != null ? `R$ ${activePelada.mensalistaValor.toFixed(2).replace('.', ',')}` : 'Não definido'} · Diarista por rodada: {activePelada.diaristaValor != null ? `R$ ${activePelada.diaristaValor.toFixed(2).replace('.', ',')}` : 'Não definido'}. A diretoria confirma a baixa manualmente.</Text>
              <Pressable accessibilityRole="button" style={styles.configButton} onPress={openCobConfig}>
                <Text style={styles.configText}>{activePelada.mensalistaVencimentoDia ? 'Ajustar cobrança' : 'Configurar cobrança'}</Text>
                <Text style={styles.configArrow}>›</Text>
              </Pressable>
            </View>
            <View style={styles.monthBar}>
              <View><Text style={styles.cardKicker}>COBRANÇA EM ACOMPANHAMENTO</Text><Text style={styles.monthText}>{monthLabelFull(cobReference)}</Text></View>
              <Pressable accessibilityRole="button" style={styles.currentPill} onPress={() => { setCobMonthCursor(cobReference); setCobOverviewMonthOpen(true); }}><Ionicons name="calendar-outline" size={13} color={colors.primary} /><Text style={styles.currentPillText}>TROCAR MÊS</Text></Pressable>
            </View>
            <View style={styles.summary}>
              <Metric value={cobPaidCount} label="PAGOS" />
              <Metric value={mensalistasOwingThisMonth.length - cobPaidCount} label="EM ABERTO" warn />
              <Metric value={mensalistas.length} label="MENSALISTAS" />
            </View>
            <View style={styles.searchBox}><Ionicons name="search-outline" size={16} color={colors.textMuted} /><TextInput style={styles.searchInput} value={cobSearch} onChangeText={setCobSearch} placeholder="Buscar" placeholderTextColor={colors.textMuted} /></View>
            <Text style={styles.section}>MENSALISTAS · TOQUE PARA GERENCIAR</Text>
            {mensalistas.filter((m) => m.name.toLowerCase().includes(cobSearch.toLowerCase())).map((m) => {
              const paid = !!cobPayments[m.id];
              return (
                <Pressable accessibilityRole="button" key={m.id} style={[styles.playerRow, paid && styles.playerRowPaid]} onPress={() => setCobSelectedMemberId(m.id)}>
                  <Avatar name={m.name} size={38} uri={m.fotoUrl} />
                  <View style={{ flex: 1 }}>
                    <Text style={styles.playerName}>{m.name}</Text>
                    <Text style={[styles.cobStatus, paid && styles.cobStatusPaid, { color: !owesCompetencia(m, cobReference) ? colors.textMuted : paid ? colors.primary : cobDue && today > cobDue ? colors.danger : colors.gold }]}>{paid ? 'Mensalidade paga neste mês' : cobStatusFor(m.id)}</Text>
                  </View>
                  {paid ? <View style={styles.paidPill}><Ionicons name="checkmark" size={11} color={colors.bg} /><Text style={styles.paidPillText}>PAGO</Text></View> : <Ionicons name="chevron-forward" size={16} color={colors.textMuted} />}
                </Pressable>
              );
            })}
            {(() => {
              const searched = diaristasCob.filter((m) => m.name.toLowerCase().includes(cobSearch.toLowerCase()));
              const withStatus = searched.map((m) => ({ m, p: activeEvent?.participants.find((item) => item.memberId === m.id) }));
              // Separated so the dono doesn't have to hunt a flat list for
              // who's actually playing (owes the diária) vs. who's just a
              // member of the group sitting this round out — same idea as
              // the mensalistas section above, but keyed on presence instead
              // of payment status. A guest not in the current round at all
              // (their one round already ended) gets its own bucket instead
              // of "fora da rodada" — they're not sitting this one out, they
              // have unfinished business from an older round.
              const confirmados = withStatus.filter(({ p }) => p?.status === 'confirmado');
              const oldGuestDebt = withStatus.filter(({ m, p }) => {
                if (p || !m.isGuest) return false;
                const eventId = relevantDiaristaEventId(m.id);
                return !!eventId && !diariaPaidFor(m.id, eventId);
              });
              const naoConfirmados = withStatus.filter(({ m, p }) => p?.status !== 'confirmado' && !oldGuestDebt.some((g) => g.m.id === m.id));
              const renderRow = ({ m, p }: (typeof withStatus)[number]) => {
                // Only ever look at an OLDER round's payment for someone who
                // actually belongs in the oldGuestDebt bucket — otherwise a
                // regular diarista simply not in this round (but who paid
                // some unrelated round ages ago) would show up green/"paga"
                // here, which has nothing to do with this round at all.
                const isOldRound = !p && m.isGuest && oldGuestDebt.some((g) => g.m.id === m.id);
                const eventId = p ? activeEvent?.id : isOldRound ? relevantDiaristaEventId(m.id) : undefined;
                const hasPayment = !!eventId && diariaPaidFor(m.id, eventId);
                const paid = hasPayment && (p?.status === 'confirmado' || isOldRound);
                const needsReview = hasPayment && !paid;
                return (
                <Pressable accessibilityRole="button" key={m.id} style={[styles.playerRow, paid && styles.playerRowPaid, needsReview && styles.playerRowPaymentReview]} onPress={() => setCobSelectedMemberId(m.id)}>
                  <Avatar name={m.name} size={38} uri={m.fotoUrl} />
                  <View style={{ flex: 1 }}>
                    <View style={styles.rowNameLine}>
                      <Text style={styles.playerName}>{m.name}</Text>
                      {m.isGuest && <View style={styles.guestBadge}><Text style={styles.guestBadgeText}>CONVIDADO</Text></View>}
                    </View>
                    <Text style={[styles.cobStatus, paid && styles.cobStatusPaid, needsReview && styles.cobStatusReview, ((p?.status === 'confirmado') || isOldRound) && !paid && { color: colors.danger }]}>
                      {paid
                        ? 'Diária paga'
                        : needsReview
                          ? 'Baixa registrada, mas não confirmou presença'
                        : isOldRound
                          ? 'Deve de rodada anterior — some ao dar baixa'
                          : p?.status === 'confirmado'
                            ? 'Confirmado — deve a diária'
                            : p?.status === 'confirmou'
                              ? 'Aguardando confirmação de presença'
                              : 'Fora desta rodada'}
                    </Text>
                  </View>
                  {paid ? <View style={styles.paidPill}><Ionicons name="checkmark" size={11} color={colors.bg} /><Text style={styles.paidPillText}>PAGO</Text></View> : needsReview ? <View style={styles.reviewPill}><Text style={styles.reviewPillText}>REVISAR</Text></View> : <Ionicons name="chevron-forward" size={16} color={colors.textMuted} />}
                </Pressable>
                );
              };
              return (
                <>
                  <Text style={styles.section}>DIARISTAS · CONFIRMARAM PRESENÇA ({confirmados.length})</Text>
                  <Text style={styles.hint}>O valor da diária só é baixado depois que a diretoria dá baixa manual.</Text>
                  {confirmados.length === 0 && <Text style={styles.hint}>Ninguém confirmou presença ainda nesta rodada.</Text>}
                  {confirmados.map(renderRow)}
                  {oldGuestDebt.length > 0 && (
                    <>
                      <Text style={styles.section}>CONVIDADOS · DÍVIDA DE RODADA ANTERIOR ({oldGuestDebt.length})</Text>
                      <Text style={styles.hint}>Convidado some da lista sozinho assim que a diretoria dá baixa na diária dele.</Text>
                      {oldGuestDebt.map(renderRow)}
                    </>
                  )}
                  <Text style={styles.section}>DIARISTAS · NÃO CONFIRMARAM / FORA DA RODADA ({naoConfirmados.length})</Text>
                  {naoConfirmados.map(renderRow)}
                </>
              );
            })()}
          </>
        )}

        {activeTab === 'minha' && me && (
          <>
            <View style={styles.card}>
              <Text style={styles.label}>{activePelada.name.toUpperCase()} · {minhaDiarista ? 'DIARISTA · RODADA ATUAL' : 'MENSALISTA · MÊS ATUAL'}</Text>
              <Text style={[styles.statusText, { color: !minhaCobranca || minhaPaidAt || minhaParticipant?.status === 'confirmado' ? colors.primary : me.inadimplenteBloqueado ? colors.danger : colors.gold }]}>{minhaStatus}</Text>
              {!minhaCobranca && (
                <Text style={styles.hint}>Aqui não se cobra nada por enquanto. Se a diretoria ligar mensalidade ou diária, sua situação aparece nesta tela.</Text>
              )}
              {minhaCobranca && !minhaDiarista && (
                <>
                  <Text style={styles.hint}>Pagamento a partir do dia {activePelada.mensalistaCobrancaDia ?? 'não definido'} · vence dia {activePelada.mensalistaVencimentoDia ?? 'não definido'}.</Text>
                  {me.inadimplenteBloqueado && (
                    <View style={styles.blockedNotice}>
                      <Text style={styles.blockedTitle}>Você está bloqueado nesta pelada</Text>
                      <Text style={styles.blockedText}>Débito: mensalidade deste mês de {activePelada.mensalistaValor != null ? `R$ ${activePelada.mensalistaValor.toFixed(2).replace('.', ',')}` : 'valor não definido'}, vencida no dia {activePelada.mensalistaVencimentoDia}. Envie o comprovante à diretoria para ela dar baixa e liberar sua participação.</Text>
                    </View>
                  )}
                  <Text style={styles.hint}>Já pagou? Envie o comprovante à diretoria. A baixa é manual; sem ela até o vencimento, sua participação fica bloqueada.</Text>
                </>
              )}
              {minhaCobranca && minhaDiarista && <Text style={styles.hint}>O pagamento do diarista é individual por rodada e define sua confirmação na fila.</Text>}
            </View>
            <View style={styles.extratoHeader}>
              <Text style={styles.section}>EXTRATO</Text>
              <Text style={[styles.extratoSaldo, { color: minhaEmDia ? colors.primary : colors.danger }]}>
                {minhaEmDia ? 'Você está em dia ✓' : `Você deve ${money(Math.abs(minhaDevido))}`}
              </Text>
            </View>
            {minhaExtrato.length === 0 && <Text style={styles.hint}>Nada por aqui ainda — cobranças e baixas aparecem neste extrato.</Text>}
            {minhaExtrato.map((item) => (
              <View key={item.key} style={styles.extratoRow}>
                <View style={{ flex: 1 }}>
                  <Text style={styles.lancLabel}>{item.label}</Text>
                  <Text style={styles.lancDate}>
                    {item.pendente ? 'Em aberto' : `Pago em ${new Date(item.date).toLocaleDateString('pt-BR')}`}
                  </Text>
                </View>
                <Text style={[styles.lancValue, { color: item.pendente ? colors.danger : colors.textMuted }]}>
                  {item.pendente ? moneySigned(item.signedValor) : money(item.signedValor)}
                </Text>
              </View>
            ))}
          </>
        )}
      </ScrollView>

      {activeTab === 'caixa' && canManage && isPro && (
        <Pressable accessibilityRole="button" accessibilityLabel="Novo lançamento" style={styles.fab} onPress={openNewLancamento}>
          <Ionicons name="add" size={26} color={colors.bg} />
        </Pressable>
      )}

      <Modal visible={newOpen} transparent animationType="slide" onRequestClose={() => setNewOpen(false)}>
        <KeyboardAvoidingView style={styles.scrim} behavior={TECLADO_EM_MODAL}>
          <SafeAreaView style={styles.sheet}>
            <View style={styles.sheetHandle} />
            <Text style={styles.sheetTitle}>{editingId ? 'Editar lançamento' : 'Novo lançamento'}</Text>
            <View style={styles.tipoRow}>
              <Pressable accessibilityRole="button" style={[styles.tipoButton, newTipo === 'entrada' && styles.tipoButtonEntrada]} onPress={() => setNewTipo('entrada')}>
                <Text style={[styles.tipoText, newTipo === 'entrada' && { color: colors.bg }]}>Entrada</Text>
              </Pressable>
              <Pressable accessibilityRole="button" style={[styles.tipoButton, newTipo === 'saida' && styles.tipoButtonSaida]} onPress={() => setNewTipo('saida')}>
                <Text style={[styles.tipoText, newTipo === 'saida' && { color: colors.bg }]}>Saída</Text>
              </Pressable>
            </View>
            <Text style={styles.fieldLabel}>Descrição</Text>
            <TextInput style={styles.field} value={newDescricao} onChangeText={setNewDescricao} placeholder="Ex.: Compra de coletes" placeholderTextColor={colors.textMuted} />
            <Text style={styles.fieldLabel}>Valor</Text>
            <TextInput style={styles.field} value={newValor} onChangeText={setNewValor} placeholder="Ex.: 50,00" placeholderTextColor={colors.textMuted} keyboardType="decimal-pad" />
            {newError && <Text style={styles.errorText}>{newError}</Text>}
            {editingId && (
              <Pressable accessibilityRole="button"
                style={styles.deleteRow}
                disabled={newSaving}
                onPress={() =>
                  confirmAction(
                    'Apagar lançamento',
                    'Isso remove o lançamento do Caixa. Não afeta baixas de mensalidade/diária, só o que foi digitado manualmente aqui.',
                    'Apagar',
                    deleteLancamento,
                    true
                  )
                }
              >
                <Ionicons name="trash-outline" size={14} color={colors.danger} />
                <Text style={styles.deleteRowText}>Apagar lançamento</Text>
              </Pressable>
            )}
            <View style={styles.actions}>
              <Pressable accessibilityRole="button" style={styles.cancel} onPress={() => setNewOpen(false)} disabled={newSaving}><Text style={styles.cancelText}>Cancelar</Text></Pressable>
              <Pressable accessibilityRole="button" style={styles.confirm} onPress={saveLancamento} disabled={newSaving}>
                {newSaving ? <ActivityIndicator size="small" color={colors.bg} /> : <Text style={styles.confirmText}>Salvar</Text>}
              </Pressable>
            </View>
          </SafeAreaView>
        </KeyboardAvoidingView>
      </Modal>

      <Modal visible={adjustBalanceOpen} transparent animationType="slide" onRequestClose={() => setAdjustBalanceOpen(false)}>
        <KeyboardAvoidingView style={styles.scrim} behavior={TECLADO_EM_MODAL}>
          <SafeAreaView style={styles.sheet}>
            <View style={styles.sheetHandle} />
            <Text style={styles.sheetTitle}>Ajustar saldo</Text>
            <Text style={styles.hint}>
              Digite o saldo real (o que tem de verdade guardado/no banco). O app lança um ajuste
              automático (entrada ou saída) pela diferença — o histórico de lançamentos não é apagado,
              só recebe um registro novo explicando a correção.
            </Text>
            <Text style={styles.fieldLabel}>Saldo real</Text>
            <TextInput
              style={styles.field}
              value={adjustBalanceValue}
              onChangeText={setAdjustBalanceValue}
              placeholder="Ex.: 300,00"
              placeholderTextColor={colors.textMuted}
              keyboardType="decimal-pad"
            />
            <Text style={styles.hint}>Saldo calculado hoje pelo app: {money(saldoCaixa)}</Text>
            {adjustBalanceError && <Text style={styles.errorText}>{adjustBalanceError}</Text>}
            <View style={styles.actions}>
              <Pressable accessibilityRole="button" style={styles.cancel} onPress={() => setAdjustBalanceOpen(false)} disabled={adjustBalanceSaving}>
                <Text style={styles.cancelText}>Cancelar</Text>
              </Pressable>
              <Pressable accessibilityRole="button" style={styles.confirm} onPress={saveAdjustBalance} disabled={adjustBalanceSaving}>
                {adjustBalanceSaving ? <ActivityIndicator size="small" color={colors.bg} /> : <Text style={styles.confirmText}>Salvar</Text>}
              </Pressable>
            </View>
          </SafeAreaView>
        </KeyboardAvoidingView>
      </Modal>

      <Modal visible={diariaOnlyOpen} transparent animationType="slide" onRequestClose={() => setDiariaOnlyOpen(false)}>
        <KeyboardAvoidingView style={styles.scrim} behavior={TECLADO_EM_MODAL}>
          <SafeAreaView style={styles.sheet}>
            <View style={styles.sheetHandle} />
            <Text style={styles.sheetKicker}>CONFIGURAÇÃO DA PELADA</Text>
            <Text style={styles.sheetTitle}>Valor da diária</Text>
            <Text style={styles.hint}>Cobrado por rodada de quem é diarista. Em branco, a pelada não cobra nada e o app para de falar em pagamento.</Text>
            <Text style={styles.fieldLabel}>Valor da diária por rodada</Text>
            <TextInput
              style={styles.field}
              value={diariaOnlyValor}
              onChangeText={(value) => { setDiariaOnlyValor(value); setDiariaOnlyError(null); }}
              placeholder="Ex.: 15,00 — ou deixe em branco"
              placeholderTextColor={colors.textMuted}
              keyboardType="decimal-pad"
            />
            {diariaOnlyError && <Text style={styles.errorText}>{diariaOnlyError}</Text>}
            <View style={styles.actions}>
              <Pressable accessibilityRole="button" style={styles.cancel} onPress={() => setDiariaOnlyOpen(false)}><Text style={styles.cancelText}>Cancelar</Text></Pressable>
              <Pressable accessibilityRole="button" style={styles.confirm} onPress={saveDiariaOnly}><Text style={styles.confirmText}>Salvar</Text></Pressable>
            </View>
          </SafeAreaView>
        </KeyboardAvoidingView>
      </Modal>

      <Modal visible={cobConfigOpen} transparent animationType="slide" onRequestClose={() => setCobConfigOpen(false)}>
        <KeyboardAvoidingView style={styles.scrim} behavior={TECLADO_EM_MODAL}>
          <SafeAreaView style={styles.sheet}>
            <View style={styles.sheetHandle} />
            <Text style={styles.sheetKicker}>CONFIGURAÇÃO DA PELADA</Text>
            <Text style={styles.sheetTitle}>Definir cobrança</Text>
            <Text style={styles.hint}>A cobrança abre no dia de pagamento e vence no dia definido. Após pagar, o jogador envia o comprovante; a diretoria dá baixa.</Text>
            <Text style={styles.fieldLabel}>Dia para pagar / receber o lembrete</Text>
            <TextInput style={styles.field} value={cobPaymentDay} onChangeText={(value) => { setCobPaymentDay(value.replace(/\D/g, '')); setCobConfigError(null); }} placeholder="Digite um dia de 1 a 31" placeholderTextColor={colors.textMuted} keyboardType="number-pad" maxLength={2} />
            <Text style={styles.fieldLabel}>Vencimento e bloqueio (igual ou após o pagamento)</Text>
            <TextInput style={styles.field} value={cobDueDay} onChangeText={(value) => { setCobDueDay(value.replace(/\D/g, '')); setCobConfigError(null); }} placeholder="Digite um dia de 1 a 31" placeholderTextColor={colors.textMuted} keyboardType="number-pad" maxLength={2} />
            <Text style={styles.fieldLabel}>Valor da mensalidade</Text>
            <TextInput style={styles.field} value={cobMensalistaValor} onChangeText={setCobMensalistaValor} placeholder="Ex.: 120,00" placeholderTextColor={colors.textMuted} keyboardType="decimal-pad" />
            <Text style={styles.fieldLabel}>Valor da diária por rodada</Text>
            <TextInput style={styles.field} value={cobDiaristaValor} onChangeText={setCobDiaristaValor} placeholder="Ex.: 15,00" placeholderTextColor={colors.textMuted} keyboardType="decimal-pad" />
            {cobConfigError && <Text style={styles.errorText}>{cobConfigError}</Text>}
            <View style={styles.actions}>
              <Pressable accessibilityRole="button" style={styles.cancel} onPress={() => setCobConfigOpen(false)}><Text style={styles.cancelText}>Cancelar</Text></Pressable>
              <Pressable accessibilityRole="button" style={styles.confirm} onPress={saveCobConfig}><Text style={styles.confirmText}>Confirmar configuração</Text></Pressable>
            </View>
          </SafeAreaView>
        </KeyboardAvoidingView>
      </Modal>

      <Modal visible={cobMonthsOpen && !!cobSelected && !cobPaymentAction} transparent animationType="slide" onRequestClose={closeMonthManager}>
        <View style={styles.scrim}>
          <SafeAreaView style={[styles.sheet, styles.monthSheet]}>
            <View style={styles.sheetHandle} />
            <View style={styles.monthSheetHeader}>
              <View><Text style={styles.sheetKicker}>MENSALIDADES</Text><Text style={styles.sheetTitle}>{cobSelected?.name}</Text></View>
              <Pressable accessibilityRole="button" accessibilityLabel="Fechar" style={styles.sheetClose} onPress={closeMonthManager}><Ionicons name="close" size={18} color={colors.textSecondary} /></Pressable>
            </View>
            <Text style={styles.hint}>Escolha qualquer competência. Você pode navegar quantos meses quiser para trás ou para frente.</Text>
            <View style={styles.monthNavigator}>
              <Pressable accessibilityRole="button" accessibilityLabel="Ano anterior" style={styles.monthNavButton} onPress={() => moveMonthCursor(-12)}><Ionicons name="chevron-back" size={18} color={colors.primary} /></Pressable>
              <Text style={styles.monthNavigatorLabel}>{new Date(`${cobMonthCursor}T12:00:00`).getFullYear()}</Text>
              <Pressable accessibilityRole="button" accessibilityLabel="Próximo ano" style={styles.monthNavButton} onPress={() => moveMonthCursor(12)}><Ionicons name="chevron-forward" size={18} color={colors.primary} /></Pressable>
            </View>
            <ScrollView contentContainerStyle={styles.monthList} showsVerticalScrollIndicator={false}>
              {monthWindow(cobMonthCursor, cobSelected ?? undefined).map(({ competencia, label }) => {
                const registro = cobMemberHistory.find((h) => h.competencia === competencia && h.pago_em);
                const paid = !!registro;
                // FBN-04: linha histórica não tem autor e não pode ganhar um
                // inventado — sem `baixa_por`, o texto volta a ser o de antes.
                const autor = registro?.baixa_por ? nomeDeQuemDeuBaixa(registro.baixa_por) : null;
                return (
                  <Pressable accessibilityRole="button" key={competencia} style={[styles.monthActionRow, paid && styles.monthActionRowPaid]} onPress={() => { setCobMonthsOpen(false); setCobPaymentAction({ competencia, paid }); }}>
                    <View style={[styles.monthStateIcon, paid && styles.monthStateIconPaid]}><Ionicons name={paid ? 'checkmark' : 'calendar-outline'} size={16} color={paid ? colors.bg : colors.gold} /></View>
                    <View style={{ flex: 1 }}><Text style={styles.monthActionLabel}>{label}</Text><Text style={styles.monthActionHint}>{paid ? (autor ? `Baixa dada por ${autor}` : 'Mensalidade paga') : 'Aguardando baixa'}</Text></View>
                    {paid ? <View style={styles.monthPaidAction}><View style={styles.paidPill}><Ionicons name="checkmark" size={11} color={colors.bg} /><Text style={styles.paidPillText}>PAGO</Text></View><Text style={styles.monthUndoText}>DESFAZER</Text></View> : <Text style={styles.monthActionCta}>DAR BAIXA</Text>}
                  </Pressable>
                );
              })}
            </ScrollView>
          </SafeAreaView>
        </View>
      </Modal>

      <Modal visible={cobOverviewMonthOpen} transparent animationType="slide" onRequestClose={() => setCobOverviewMonthOpen(false)}>
        <View style={styles.scrim}>
          <SafeAreaView style={[styles.sheet, styles.monthSheet]}>
            <View style={styles.sheetHandle} />
            <View style={styles.monthSheetHeader}>
              <View><Text style={styles.sheetKicker}>COBRANÇAS</Text><Text style={styles.sheetTitle}>Trocar mês em acompanhamento</Text></View>
              <Pressable accessibilityRole="button" accessibilityLabel="Fechar" style={styles.sheetClose} onPress={() => setCobOverviewMonthOpen(false)}><Ionicons name="close" size={18} color={colors.textSecondary} /></Pressable>
            </View>
            <Text style={styles.hint}>Escolhe a competência que a lista de Mensalistas acima passa a mostrar (pagos/em aberto).</Text>
            <View style={styles.monthNavigator}>
              <Pressable accessibilityRole="button" accessibilityLabel="Ano anterior" style={styles.monthNavButton} onPress={() => moveMonthCursor(-12)}><Ionicons name="chevron-back" size={18} color={colors.primary} /></Pressable>
              <Text style={styles.monthNavigatorLabel}>{new Date(`${cobMonthCursor}T12:00:00`).getFullYear()}</Text>
              <Pressable accessibilityRole="button" accessibilityLabel="Próximo ano" style={styles.monthNavButton} onPress={() => moveMonthCursor(12)}><Ionicons name="chevron-forward" size={18} color={colors.primary} /></Pressable>
            </View>
            <ScrollView contentContainerStyle={styles.monthList} showsVerticalScrollIndicator={false}>
              {monthWindow(cobMonthCursor, undefined, false).map(({ competencia, label }) => {
                const active = competencia === cobReference;
                return (
                  <Pressable accessibilityRole="button" key={competencia} style={[styles.monthActionRow, active && styles.monthActionRowPaid]} onPress={() => { setCobReference(competencia); setCobOverviewMonthOpen(false); }}>
                    <View style={[styles.monthStateIcon, active && styles.monthStateIconPaid]}><Ionicons name={active ? 'checkmark' : 'calendar-outline'} size={16} color={active ? colors.bg : colors.gold} /></View>
                    <View style={{ flex: 1 }}><Text style={styles.monthActionLabel}>{label}</Text></View>
                  </Pressable>
                );
              })}
            </ScrollView>
          </SafeAreaView>
        </View>
      </Modal>

      <Modal visible={!!cobPaymentAction && !!cobSelected} transparent animationType="fade" onRequestClose={cancelPaymentConfirmation}>
        <View style={[styles.scrim, styles.centeredScrim]}>
          <View style={styles.paymentConfirmModal}>
            <View style={[styles.paymentConfirmIcon, cobPaymentAction?.paid && styles.paymentConfirmIconDanger]}><Ionicons name={cobPaymentAction?.paid ? 'arrow-undo-outline' : 'checkmark-circle-outline'} size={25} color={cobPaymentAction?.paid ? colors.danger : colors.primary} /></View>
            <Text style={styles.paymentConfirmTitle}>{cobPaymentAction?.paid ? 'Desfazer baixa?' : 'Confirmar baixa?'}</Text>
            <Text style={styles.paymentConfirmText}>{cobSelected?.name} · {cobPaymentAction && monthLabelFull(cobPaymentAction.competencia)}. {cobPaymentAction?.paid ? 'A mensalidade voltará a ficar em aberto.' : 'A mensalidade ficará marcada como paga.'}</Text>
            <View style={styles.actions}>
              <Pressable accessibilityRole="button" style={styles.cancel} onPress={cancelPaymentConfirmation}><Text style={styles.cancelText}>Voltar</Text></Pressable>
              <Pressable accessibilityRole="button" style={[styles.confirm, cobPaymentAction?.paid && styles.confirmDanger]} onPress={async () => { if (!cobSelected || !cobPaymentAction) return; const action = cobPaymentAction; setCobMonthsOpen(true); setCobPaymentAction(null); await togglePayment(cobSelected.id, action.competencia); }}><Text style={styles.confirmText}>{cobPaymentAction?.paid ? 'Desfazer baixa' : 'Dar baixa'}</Text></Pressable>
            </View>
          </View>
        </View>
      </Modal>

      <Modal visible={!!cobSelectedMemberId && !!cobSelected && !cobMonthsOpen && !cobPaymentAction} transparent animationType="fade" onRequestClose={closeMemberBillingFlow}>
        <View style={styles.scrim}>
          <View style={styles.memberModal}>
            <ScrollView contentContainerStyle={styles.memberModalScroll} showsVerticalScrollIndicator={false}>
            {cobSelected && (
              <>
                <View style={styles.memberModalHeader}>
                  <Avatar name={cobSelected.name} size={46} uri={cobSelected.fotoUrl} />
                  <View style={{ flex: 1 }}>
                    <Text style={styles.sheetKicker}>
                      {cobSelected.tier === 'mensalista'
                        ? 'MENSALISTA · MÊS ATUAL'
                        : selectedDiariaEventId && selectedDiariaEventId !== activeEvent?.id
                          ? 'CONVIDADO · RODADA ANTERIOR'
                          : 'DIARISTA · RODADA ATUAL'}
                    </Text>
                    <Text style={styles.sheetTitle}>{cobSelected.name}</Text>
                  </View>
                  <Pressable accessibilityRole="button" accessibilityLabel="Fechar" style={styles.sheetClose} onPress={closeMemberBillingFlow}><Ionicons name="close" size={18} color={colors.textSecondary} /></Pressable>
                </View>
                {cobSelected.tier === 'mensalista' ? (
                  <>
                    <Text style={styles.hint}>{cobStatusFor(cobSelected.id)} · {activePelada.mensalistaValor != null ? `R$ ${activePelada.mensalistaValor.toFixed(2).replace('.', ',')}` : 'Não definido'}</Text>
                    <View style={styles.monthManagerCard}>
                      <View style={styles.monthManagerIcon}><Ionicons name="calendar" size={19} color={colors.primary} /></View>
                      <View style={{ flex: 1 }}><Text style={styles.monthManagerTitle}>Mensalidades</Text><Text style={styles.monthManagerText}>Dê baixa, desfaça e consulte qualquer mês — passado ou futuro.</Text></View>
                    </View>
                    <Pressable accessibilityRole="button" style={styles.monthManagerButton} onPress={() => { setCobMonthCursor(cobSelected.mensalistaDesde ?? `${monthKey()}-01`); setCobMonthsOpen(true); }}>
                      <Text style={styles.monthManagerButtonText}>Gerenciar meses</Text><Ionicons name="chevron-forward" size={16} color={colors.bg} />
                    </Pressable>
                  </>
                ) : (
                  <>
                    <Text style={styles.hint}>
                      Diária {selectedDiariaEventId && selectedDiariaEventId !== activeEvent?.id ? 'da rodada em que ele jogou' : 'da rodada atual'}: {activePelada.diaristaValor != null ? `R$ ${activePelada.diaristaValor.toFixed(2).replace('.', ',')}` : 'Não definido'}. Só registre se ele jogou.
                    </Text>
                    {cobSelected.isGuest && (
                      <Text style={styles.hint}>Conta de convidado temporário — some sozinha da lista assim que você der essa baixa.</Text>
                    )}
                    <Pressable accessibilityRole="button"
                      style={[styles.confirm, !selectedDiariaEventId && { opacity: 0.5 }]}
                      disabled={!selectedDiariaEventId}
                      onPress={() => selectedDiariaEventId && toggleDiaristaPayment(cobSelected.id, selectedDiariaEventId, selectedDiariaPaid)}
                    >
                      <Text style={styles.confirmText}>{!selectedDiariaEventId ? 'Sem rodada pra cobrar' : selectedDiariaPaid ? 'Desfazer baixa da diária' : 'Dar baixa da diária'}</Text>
                    </Pressable>
                    {!selectedDiariaPaid && (
                      <Pressable accessibilityRole="button"
                        style={styles.outlineBtn}
                        disabled={chargeSending}
                        onPress={() =>
                          confirmAction(
                            `Cobrar ${cobSelected.name}?`,
                            'Manda uma notificação lembrando de pagar a diária desta rodada.',
                            'Cobrar',
                            () => chargeMember(cobSelected.id, cobSelected.name, 'Você está devendo a diária desta rodada — dá uma acertada com a diretoria.')
                          )
                        }
                      >
                        {chargeSending ? <ActivityIndicator size="small" color={colors.textSecondary} /> : <Text style={styles.outlineText}>Cobrar</Text>}
                      </Pressable>
                    )}
                  </>
                )}
                {cobSelected.tier === 'mensalista' && owesCompetencia(cobSelected, cobReference) && !cobMemberHistory.some((h) => h.competencia === cobReference && h.pago_em) && (
                  <Pressable accessibilityRole="button"
                    style={styles.outlineBtn}
                    disabled={chargeSending}
                    onPress={() =>
                      confirmAction(
                        `Cobrar ${cobSelected.name}?`,
                        `Manda uma notificação lembrando de pagar a mensalidade de ${monthLabelFull(cobReference)}.`,
                        'Cobrar',
                        () => chargeMember(cobSelected.id, cobSelected.name, `Você está devendo a mensalidade de ${monthLabelFull(cobReference)} — dá uma acertada com a diretoria.`)
                      )
                    }
                  >
                    {chargeSending ? <ActivityIndicator size="small" color={colors.textSecondary} /> : <Text style={styles.outlineText}>Cobrar</Text>}
                  </Pressable>
                )}
                <Pressable accessibilityRole="button"
                  style={styles.outlineBtn}
                  disabled={cobTierSaving}
                  onPress={async () => { if (cobTierSaving) return; setCobTierSaving(true); await setMemberTier(cobSelected.id, cobSelected.tier === 'mensalista' ? 'diarista' : 'mensalista'); setCobTierSaving(false); }}
                >
                  {cobTierSaving ? <ActivityIndicator size="small" color={colors.textSecondary} /> : <Text style={styles.outlineText}>{cobSelected.tier === 'mensalista' ? 'Tornar diarista' : 'Tornar mensalista'}</Text>}
                </Pressable>
                {cobBlockConfirmOpen ? (
                  <View style={styles.blockConfirm}>
                    <Text style={styles.blockWarning}>Isso impedirá {cobSelected.name} de confirmar ou alterar sua participação nesta pelada. O histórico será preservado.</Text>
                    <View style={styles.actions}>
                      <Pressable accessibilityRole="button" style={styles.cancel} onPress={() => setCobBlockConfirmOpen(false)}><Text style={styles.cancelText}>Cancelar</Text></Pressable>
                      <Pressable accessibilityRole="button" style={styles.dangerButton} onPress={async () => { await setMemberBlocked(cobSelected.id, true); setCobBlockConfirmOpen(false); setCobSelectedMemberId(null); }}><Text style={styles.confirmText}>Confirmar bloqueio</Text></Pressable>
                    </View>
                  </View>
                ) : (
                  <Pressable accessibilityRole="button" style={[styles.outlineBtn, cobSelected.bloqueado && styles.unblockBtn]} onPress={async () => { if (cobSelected.bloqueado) { await setMemberBlocked(cobSelected.id, false); setCobSelectedMemberId(null); } else setCobBlockConfirmOpen(true); }}>
                    <Text style={[styles.outlineText, cobSelected.bloqueado && styles.unblockText]}>{cobSelected.bloqueado ? 'Desbloquear nesta pelada' : 'Bloquear nesta pelada'}</Text>
                  </Pressable>
                )}
                <Pressable accessibilityRole="button" style={styles.cancel} onPress={closeMemberBillingFlow}><Text style={styles.cancelText}>Fechar</Text></Pressable>
              </>
            )}
            </ScrollView>
          </View>
        </View>
      </Modal>
    </SafeAreaView>
  );
}

function Metric({ value, label, warn }: { value: number; label: string; warn?: boolean }) {
  return <View style={styles.metric}><Text style={[styles.metricValueSmall, warn && { color: colors.gold }]}>{value}</Text><Text style={styles.metricLabelSmall}>{label}</Text></View>;
}

const styles = StyleSheet.create({
  page: { flex: 1, backgroundColor: colors.bg, paddingHorizontal: spacing.lg },
  header: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: spacing.sm, backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.border, borderRadius: radii.lg, padding: spacing.md, marginTop: spacing.sm, marginBottom: spacing.sm },
  headerBrand: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: spacing.sm, minWidth: 0 },
  headerIcon: { width: 46, height: 46, borderRadius: 23, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.primaryMuted, borderWidth: 1, borderColor: 'rgba(200, 255, 61, 0.25)' },
  eyebrow: { color: colors.primary, fontSize: fontSizes.caption, fontWeight: '900', letterSpacing: 1 },
  title: { color: colors.textPrimary, fontSize: 20, fontWeight: '900', marginTop: 1 },
  headerHint: { color: colors.textMuted, fontSize: fontSizes.caption, marginTop: 2 },
  tabBar: { flexDirection: 'row', backgroundColor: colors.surface, borderRadius: radii.md, padding: 4, gap: 3, borderWidth: 1, borderColor: colors.border, marginBottom: spacing.sm },
  tabButton: { flex: 1, alignItems: 'center', justifyContent: 'center', paddingVertical: 10, borderRadius: radii.sm },
  tabButtonActive: { backgroundColor: colors.primary },
  tabButtonText: { color: colors.textSecondary, fontSize: fontSizes.caption, fontWeight: '800' },
  tabButtonTextActive: { color: colors.bg },
  content: { paddingBottom: spacing.xl * 3, gap: spacing.md },
  saldoCard: { backgroundColor: colors.surfaceRaised, borderWidth: 1, borderColor: colors.borderStrong, borderRadius: radii.lg, padding: spacing.lg, gap: spacing.xs },
  saldoKicker: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  saldoKickerText: { color: colors.textSecondary, fontSize: 12, fontWeight: '800' },
  saldoValue: { color: colors.primary, fontSize: fontSizes.display, fontWeight: '900', letterSpacing: -0.5 },
  chartRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-end', marginTop: spacing.md, height: 82, paddingTop: spacing.sm, borderTopWidth: 1, borderColor: 'rgba(255,255,255,0.06)' },
  chartCol: { alignItems: 'center', gap: 6, flex: 1 },
  chartBar: { width: 18, borderRadius: 6 },
  chartLabel: { color: colors.textMuted, fontSize: fontSizes.caption, fontWeight: '700' },
  metricsGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm },
  metricCard: { width: '47.5%', backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.border, borderRadius: radii.md, padding: spacing.md, gap: 5 },
  metricLabel: { color: colors.textSecondary, fontSize: fontSizes.caption, fontWeight: '700' },
  metricValue: { fontSize: 17, fontWeight: '900' },
  cashHero: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', backgroundColor: colors.surfaceRaised, borderRadius: radii.lg, borderWidth: 1, borderColor: 'rgba(200, 255, 61, 0.3)', padding: spacing.lg },
  cashHeroValue: { color: colors.primary, fontSize: 29, fontWeight: '900', marginTop: 3 },
  cashHeroIcon: { width: 48, height: 48, borderRadius: 24, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.primaryMuted },
  adjustBalanceButton: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, alignSelf: 'flex-start', paddingVertical: 8, paddingHorizontal: 12, borderRadius: radii.md, borderWidth: 1, borderColor: colors.border },
  adjustBalanceButtonText: { color: colors.primary, fontSize: 12, fontWeight: '800' },
  row: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.border, borderRadius: radii.md, padding: spacing.md },
  rowLabel: { color: colors.textPrimary, fontSize: 14, fontWeight: '800' },
  rowValue: { color: colors.textPrimary, fontSize: 14, fontWeight: '900' },
  section: { color: colors.textMuted, fontSize: fontSizes.caption, fontWeight: '900', letterSpacing: 0.8, marginTop: spacing.sm },
  hint: { color: colors.textSecondary, fontSize: 12, lineHeight: 18 },
  lancRow: { flexDirection: 'row', alignItems: 'center', backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.border, borderRadius: radii.sm, paddingVertical: 10, paddingHorizontal: spacing.sm, marginTop: 6 },
  lancLabel: { color: colors.textPrimary, fontSize: fontSizes.label, fontWeight: '700' },
  lancDate: { color: colors.textMuted, fontSize: fontSizes.caption },
  lancValue: { fontSize: fontSizes.label, fontWeight: '900' },
  searchBox: { flexDirection: 'row', alignItems: 'center', gap: 8, backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.borderStrong, borderRadius: radii.pill, paddingHorizontal: spacing.md, paddingVertical: 10 },
  searchInput: { flex: 1, color: colors.textPrimary, fontSize: fontSizes.label },
  playerRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.border, borderRadius: radii.md, padding: spacing.sm },
  playerRowPaid: { backgroundColor: colors.primaryMuted, borderColor: colors.primary },
  playerRowPaymentReview: { backgroundColor: colors.dangerMuted, borderColor: colors.danger },
  playerName: { flex: 1, color: colors.textPrimary, fontSize: 14, fontWeight: '800' },
  rowNameLine: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  guestBadge: { backgroundColor: colors.goldMuted, borderRadius: radii.pill, paddingHorizontal: 6, paddingVertical: 2 },
  guestBadgeText: { color: colors.gold, fontSize: fontSizes.caption, fontWeight: '900', letterSpacing: 0.4 },
  cobStatus: { color: colors.textSecondary, fontSize: 12, marginTop: 2 },
  cobStatusPaid: { color: colors.primary, fontWeight: '700' },
  cobStatusReview: { color: colors.danger, fontWeight: '700' },
  paidPill: { flexDirection: 'row', alignItems: 'center', gap: 3, backgroundColor: colors.primary, borderRadius: radii.pill, paddingHorizontal: 7, paddingVertical: 4 },
  paidPillText: { color: colors.bg, fontSize: fontSizes.caption, fontWeight: '900', letterSpacing: 0.4 },
  reviewPill: { backgroundColor: colors.danger, borderRadius: radii.pill, paddingHorizontal: 7, paddingVertical: 4 },
  reviewPillText: { color: colors.bg, fontSize: fontSizes.caption, fontWeight: '900', letterSpacing: 0.35 },
  fab: { position: 'absolute', right: spacing.lg, bottom: spacing.xl, width: 54, height: 54, borderRadius: 27, backgroundColor: colors.primary, alignItems: 'center', justifyContent: 'center', shadowColor: colors.primary, shadowOpacity: 0.4, shadowRadius: 10, elevation: 6 },
  scrim: { flex: 1, backgroundColor: colors.overlay, justifyContent: 'flex-end' },
  sheet: { backgroundColor: colors.surface, borderTopLeftRadius: 28, borderTopRightRadius: 28, padding: spacing.lg, gap: spacing.sm },
  sheetHandle: { alignSelf: 'center', width: 42, height: 4, borderRadius: 9, backgroundColor: colors.borderStrong, marginBottom: spacing.sm },
  sheetKicker: { color: colors.primary, fontSize: fontSizes.caption, fontWeight: '900', letterSpacing: 1 },
  sheetTitle: { color: colors.textPrimary, fontSize: 22, fontWeight: '900' },
  tipoRow: { flexDirection: 'row', gap: spacing.sm },
  tipoButton: { flex: 1, alignItems: 'center', paddingVertical: 12, borderRadius: radii.md, borderWidth: 1, borderColor: colors.borderStrong },
  tipoButtonEntrada: { backgroundColor: colors.primary, borderColor: colors.primary },
  tipoButtonSaida: { backgroundColor: colors.danger, borderColor: colors.danger },
  tipoText: { color: colors.textSecondary, fontWeight: '800' },
  fieldLabel: { color: colors.textSecondary, fontSize: 12, fontWeight: '800', marginTop: spacing.sm },
  field: { backgroundColor: colors.bg, borderWidth: 1, borderColor: colors.borderStrong, borderRadius: radii.md, color: colors.textPrimary, paddingHorizontal: 14, paddingVertical: 12 },
  errorText: { color: colors.danger, fontSize: 12, fontWeight: '700' },
  deleteRow: { flexDirection: 'row', alignItems: 'center', gap: 6, alignSelf: 'center', marginTop: spacing.sm, padding: 6 },
  deleteRowText: { color: colors.danger, fontSize: 12, fontWeight: '700' },
  actions: { flexDirection: 'row', gap: spacing.sm, marginTop: spacing.lg, width: '100%', alignSelf: 'stretch' },
  cancel: { flex: 1, borderWidth: 1, borderColor: colors.borderStrong, borderRadius: radii.md, alignItems: 'center', justifyContent: 'center', paddingVertical: 13 },
  cancelText: { color: colors.textSecondary, fontWeight: '900' },
  confirm: { flex: 2, backgroundColor: colors.primary, borderRadius: radii.md, alignItems: 'center', justifyContent: 'center', paddingVertical: 13 },
  dangerButton: { flex: 2, backgroundColor: colors.danger, borderRadius: radii.md, alignItems: 'center', justifyContent: 'center', paddingVertical: 13 },
  confirmText: { color: colors.bg, fontWeight: '900' },
  // Cobranças
  billingCard: { backgroundColor: colors.surfaceRaised, borderWidth: 1, borderColor: colors.borderStrong, borderRadius: radii.lg, padding: spacing.lg, gap: spacing.sm },
  cardKicker: { color: colors.textMuted, fontSize: fontSizes.caption, fontWeight: '900', letterSpacing: 1 },
  billingTitle: { color: colors.textPrimary, fontSize: 20, fontWeight: '900' },
  configButton: { marginTop: spacing.sm, flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', borderTopWidth: 1, borderColor: colors.border, paddingTop: spacing.md },
  configText: { color: colors.primary, fontWeight: '900' },
  configArrow: { color: colors.primary, fontSize: 25 },
  monthBar: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', padding: spacing.md, backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.border, borderRadius: radii.md },
  monthText: { color: colors.textPrimary, fontWeight: '900', textTransform: 'capitalize' },
  currentPill: { flexDirection: 'row', alignItems: 'center', gap: 4, borderWidth: 1, borderColor: colors.primary, borderRadius: radii.pill, paddingHorizontal: 8, paddingVertical: 6 },
  currentPillText: { color: colors.primary, fontSize: fontSizes.caption, fontWeight: '900' },
  summary: { flexDirection: 'row', gap: spacing.sm },
  metric: { flex: 1, backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.border, borderRadius: radii.md, padding: spacing.sm, alignItems: 'center' },
  metricValueSmall: { color: colors.primary, fontSize: 22, fontWeight: '900' },
  metricLabelSmall: { color: colors.textMuted, fontSize: fontSizes.caption, fontWeight: '900' },
  outlineBtn: { borderWidth: 1, borderColor: colors.borderStrong, borderRadius: radii.md, paddingHorizontal: 8, paddingVertical: 7 },
  outlineText: { color: colors.textSecondary, fontSize: fontSizes.caption, fontWeight: '800' },
  unblockBtn: { borderColor: colors.primary },
  unblockText: { color: colors.primary },
  memberModal: { width: '92%', maxWidth: 460, alignSelf: 'center', marginBottom: spacing.lg + insetBarraInferior, backgroundColor: colors.surface, borderRadius: radii.lg, padding: spacing.lg, maxHeight: '84%', borderWidth: 1, borderColor: colors.borderStrong },
  memberModalScroll: { gap: spacing.md },
  memberModalHeader: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, paddingBottom: spacing.md, borderBottomWidth: 1, borderBottomColor: colors.border },
  blockConfirm: { gap: spacing.sm },
  blockWarning: { color: colors.danger, fontSize: 12, lineHeight: 18 },
  monthManagerCard: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, padding: spacing.md, borderRadius: radii.md, backgroundColor: colors.surfaceRaised, borderWidth: 1, borderColor: colors.border },
  monthManagerIcon: { width: 38, height: 38, borderRadius: 19, backgroundColor: colors.primaryMuted, alignItems: 'center', justifyContent: 'center' },
  monthManagerTitle: { color: colors.textPrimary, fontSize: 14, fontWeight: '900' },
  monthManagerText: { color: colors.textSecondary, fontSize: fontSizes.caption, lineHeight: 16, marginTop: 2 },
  monthManagerButton: { flexDirection: 'row', justifyContent: 'center', alignItems: 'center', gap: 5, backgroundColor: colors.primary, paddingVertical: 12, borderRadius: radii.md },
  monthManagerButtonText: { color: colors.bg, fontSize: fontSizes.label, fontWeight: '900' },
  monthSheet: { maxHeight: '88%' },
  monthSheetHeader: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  sheetClose: { width: 34, height: 34, borderRadius: 17, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.surfaceRaised },
  monthNavigator: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', backgroundColor: colors.bg, padding: 5, borderRadius: radii.md, borderWidth: 1, borderColor: colors.border },
  monthNavButton: { width: 38, height: 34, borderRadius: radii.sm, backgroundColor: colors.surfaceRaised, alignItems: 'center', justifyContent: 'center' },
  monthNavigatorLabel: { color: colors.textPrimary, fontSize: fontSizes.body, fontWeight: '900' },
  monthList: { gap: 7, paddingBottom: spacing.md },
  monthActionRow: { flexDirection: 'row', alignItems: 'center', gap: 10, backgroundColor: colors.bg, borderWidth: 1, borderColor: colors.border, borderRadius: radii.md, padding: 10 },
  monthActionRowPaid: { borderColor: colors.primary, backgroundColor: colors.primaryMuted },
  monthActionRowDisabled: { opacity: 0.45 },
  monthStateIcon: { width: 32, height: 32, borderRadius: 16, backgroundColor: colors.goldMuted, alignItems: 'center', justifyContent: 'center' },
  monthStateIconPaid: { backgroundColor: colors.primary },
  monthActionLabel: { color: colors.textPrimary, fontSize: 14, fontWeight: '800', textTransform: 'capitalize' },
  monthActionHint: { color: colors.textSecondary, fontSize: fontSizes.caption, marginTop: 1 },
  monthActionCta: { color: colors.gold, fontSize: fontSizes.caption, fontWeight: '900' },
  monthActionCtaPaid: { color: colors.primary },
  monthPaidAction: { alignItems: 'flex-end', gap: 4 },
  monthUndoText: { color: colors.textSecondary, fontSize: fontSizes.caption, fontWeight: '900' },
  centeredScrim: { justifyContent: 'center', padding: spacing.lg },
  paymentConfirmModal: { backgroundColor: colors.surface, borderRadius: radii.lg, padding: spacing.lg, borderWidth: 1, borderColor: colors.border, alignItems: 'center' },
  paymentConfirmIcon: { width: 52, height: 52, borderRadius: 26, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.primaryMuted },
  paymentConfirmIconDanger: { backgroundColor: colors.dangerMuted },
  paymentConfirmTitle: { color: colors.textPrimary, fontSize: 19, fontWeight: '900', marginTop: spacing.md },
  paymentConfirmText: { color: colors.textSecondary, textAlign: 'center', fontSize: fontSizes.label, lineHeight: 19, marginTop: spacing.xs },
  confirmDanger: { backgroundColor: colors.danger },
  // Minha cobrança
  card: { backgroundColor: colors.surface, borderRadius: radii.lg, padding: spacing.lg, gap: spacing.sm, borderWidth: 1, borderColor: colors.borderStrong },
  label: { color: colors.textMuted, fontSize: 12, fontWeight: '900' },
  statusText: { fontSize: 21, fontWeight: '900' },
  blockedNotice: { backgroundColor: 'rgba(255,79,102,.12)', borderWidth: 1, borderColor: colors.danger, borderRadius: radii.md, padding: spacing.md, gap: 4 },
  blockedTitle: { color: colors.danger, fontWeight: '900' },
  blockedText: { color: colors.textSecondary, lineHeight: 19, fontSize: 12 },
  extratoHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'baseline', marginTop: spacing.lg },
  extratoSaldo: { fontSize: 16, fontWeight: '900' },
  extratoRow: { flexDirection: 'row', alignItems: 'center', backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.border, borderRadius: radii.md, padding: spacing.sm, marginTop: spacing.sm },
});
