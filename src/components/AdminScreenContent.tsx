import { useCallback, useEffect, useState, type ReactNode } from 'react';
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, Text, View, useWindowDimensions } from 'react-native';
import { Redirect, router } from 'expo-router';
import { SafeAreaView } from 'react-native-safe-area-context';

import { AdminChips, AdminList, AdminSearch, ADMIN_PAGE_SIZE } from '@/src/components/admin/AdminList';
import { IconButton } from '@/src/components/IconButton';
import { formatRelativeDate, formatUsage, usagePercent, usageStatus } from '@/src/lib/platformUsage';
import { supabase } from '@/src/lib/supabase';
import { useAuth } from '@/src/state/AuthContext';
import { colors, radii, spacing } from '@/src/theme/colors';
import { confirmAction } from '@/src/lib/confirm';
import { functionErrorMessage } from '@/src/lib/functionError';
import { usePullRefresh } from '@/src/components/usePullRefresh';
import { fontSizes } from '@/src/theme/typography';

type Loadable<T> = { loading: boolean; data: T | null; error: boolean };
type Adoption = { total_peladas: number; total_members_with_account: number; active_last_7d: number; push_alcancaveis: number; push_total_contas: number; contas_menores_de_16: number; contas_de_16_a_18: number; contas_sem_nascimento: number };
/** `total_count` repeats on every row: the RPCs compute it in the same query
 *  that pages the rows, so the footer never costs a second round-trip. */
type RecentError = { source: string; message: string; occurrences: number; last_occurred_at: string; resolved_at: string | null; total_count: number };
type ErrorPeriod = '24h' | '7d' | '30d' | 'all';
type Subscription = { scope: string; status: string; total: number };
type SubscriptionDetail = {
  scope: string;
  scope_id: string;
  status: string;
  provider: string;
  is_comp: boolean;
  label: string;
  current_period_end: string | null;
  last_asaas_payment_id: string | null;
  last_payment_value_cents: number | null;
  last_payment_status: string | null;
  last_payment_date: string | null;
  total_count: number;
};
type Usage = { provider: string; metric: string; used_value: number; limit_value: number | null; unit: string; collected_at: string };
type Aquisicao = { origem: string; detalhe: string; contas: number; contas_30d: number };
type RuntimeCurvePoint = { collected_at: string; cpu_percent: number | null; memory_percent: number | null };
type Financial = { period_start: string; currency: string; gross_cents: number; stripe_fees_cents: number; refunds_cents: number; net_cents: number; mrr_cents: number; active_subscriptions: number; trialing_subscriptions: number; collected_at: string };
type ServiceCheck = { service: string; status: 'healthy' | 'warning' | 'critical' | 'unavailable'; detail: string; response_ms: number | null; checked_at: string };
/** `blocked_now` é o número que importa: contas cujo prazo JÁ venceu e que,
 *  neste minuto, estão presas no modal do LegacyEmailExpiryGate sem conseguir
 *  usar o app. Enquanto for zero o problema é futuro. */
type LegacyEmailStatus = { total: number; completed: number; pending: number; confirmation_sent: number; blocked_now: number; first_deadline: string | null; days_to_first_deadline: number | null };
type PlatformAlert = { fingerprint: string; severity: 'warning' | 'critical'; title: string; detail: string; first_detected_at: string; last_detected_at: string; resolved_at: string | null };
type FeedbackSummary = { feature_key: string; positivos: number; negativos: number; total: number; ultimo_em: string };
type FeedbackComment = { id: string; feature_key: string; sentiment: string; comment: string | null; route: string | null; app_version: string | null; platform: string | null; created_at: string; answered_at: string | null; total_count: number };
type FeedbackHealth = { usuarios_perguntados: number; usuarios_que_responderam: number; opt_outs: number; respostas_total: number; com_comentario: number };

/** Nome legível de cada gatilho. A chave crua ("rodada_encerrada") serve ao
 *  banco; quem lê o painel quer a pergunta que foi feita. */
const FEATURE_LABELS: Record<string, string> = {
  rodada_encerrada: 'Rodada encerrada',
  times_automaticos: 'Distribuir times automaticamente',
  primeira_pelada: 'Criação da primeira pelada',
  espontaneo: 'Opinião espontânea',
};

const initial = <T,>(): Loadable<T> => ({ loading: true, data: null, error: false });

/** `null` means "no lower bound" — the RPC skips the filter entirely. */
function periodStart(period: ErrorPeriod): string | null {
  if (period === 'all') return null;
  const hours = period === '24h' ? 24 : period === '7d' ? 24 * 7 : 24 * 30;
  return new Date(Date.now() - hours * 60 * 60 * 1000).toISOString();
}

function Section({ title, children }: { title: string; children: ReactNode }) {
  return <View style={styles.card}><Text accessibilityRole="header" style={styles.sectionTitle}>{title}</Text>{children}</View>;
}

function EmptyOrError({ error, empty }: { error: boolean; empty: string }) {
  return <Text style={error ? styles.error : styles.empty}>{error ? 'Não foi possível carregar esta seção.' : empty}</Text>;
}

function CapacityBar({ item, label, detail }: { item: Usage; label: string; detail: string }) {
  const status = usageStatus(item.used_value, item.limit_value);
  const percent = usagePercent(item.used_value, item.limit_value);
  const color = status === 'danger' ? colors.danger : status === 'warning' ? colors.warning : colors.primary;
  return (
    <View style={styles.capacityItem}>
      <View style={styles.capacityHeader}><View><Text style={styles.rowTitle}>{label}</Text><Text style={styles.rowMeta}>{detail}</Text></View><Text style={[styles.percent, { color }]}>{percent}%</Text></View>
      <View style={styles.track}><View style={[styles.fill, { width: `${percent}%`, backgroundColor: color }]} /></View>
      <Text style={styles.capacityValue}>{formatUsage(item.used_value, item.unit)} de {item.limit_value === null ? 'limite indisponível' : formatUsage(item.limit_value, item.unit)}</Text>
      <Text style={styles.updated}>Atualizado: {formatRelativeDate(item.collected_at)}</Text>
    </View>
  );
}

function DatabaseHealth({ connections }: { connections?: Usage }) {
  const status = connections ? usageStatus(connections.used_value, connections.limit_value) : 'unknown';
  const tone = status === 'danger' ? colors.danger : status === 'warning' ? colors.warning : colors.primary;
  const message = status === 'danger'
    ? 'Atenção: conexões próximas do limite. Revise picos, pool e considere aumentar o compute antes de haver recusas.'
    : status === 'warning'
      ? 'Acompanhar: há uso relevante de conexões. Observe se este nível se mantém durante os horários de pico.'
      : 'Saudável: conexões estão com folga. Nenhuma ação necessária agora.';
  return <View style={[styles.health, { borderColor: tone }]}><Text style={[styles.healthTitle, { color: tone }]}>Saúde do banco · {status === 'healthy' ? 'saudável' : status === 'warning' ? 'acompanhar' : status === 'danger' ? 'atenção' : 'sem leitura'}</Text><Text style={styles.healthText}>{message}</Text></View>;
}

export default function AdminScreenContent() {
  const pullRefresh = usePullRefresh(() => loadDashboard());
  const { session, loaded: authLoaded } = useAuth();
  const { width } = useWindowDimensions();
  const [isAdmin, setIsAdmin] = useState<boolean | null>(null);
  const [activeArea, setActiveArea] = useState<'operacao' | 'financeiro' | 'feedback'>('operacao');
  const [adoption, setAdoption] = useState<Loadable<Adoption>>(initial);
  const [errors, setErrors] = useState<Loadable<RecentError[]>>(initial);
  const [subscriptions, setSubscriptions] = useState<Loadable<Subscription[]>>(initial);
  const [subscriptionDetails, setSubscriptionDetails] = useState<Loadable<SubscriptionDetail[]>>(initial);
  const [usage, setUsage] = useState<Loadable<Usage[]>>(initial);
  const [curve, setCurve] = useState<Loadable<RuntimeCurvePoint[]>>(initial);
  const [aquisicao, setAquisicao] = useState<Loadable<Aquisicao[]>>(initial);
  const [financial, setFinancial] = useState<Loadable<Financial>>(initial);
  const [serviceChecks, setServiceChecks] = useState<Loadable<ServiceCheck[]>>(initial);
  const [alerts, setAlerts] = useState<Loadable<PlatformAlert[]>>(initial);
  const [legacyEmail, setLegacyEmail] = useState<Loadable<LegacyEmailStatus>>(initial);
  const [refreshing, setRefreshing] = useState(false);
  const [refundingPaymentId, setRefundingPaymentId] = useState<string | null>(null);
  // Pagination and filters live outside the loaders on purpose: "Atualizar
  // leituras" must not throw the admin back to page 1 of an unfiltered list.
  const [errorPage, setErrorPage] = useState(0);
  const [errorSource, setErrorSource] = useState<string | null>(null);
  const [errorPeriod, setErrorPeriod] = useState<ErrorPeriod>('all');
  const [errorSources, setErrorSources] = useState<string[]>([]);
  // "Aberto" é o padrão nas duas listas: o /admin existe pra mostrar o que
  // falta olhar, não o arquivo do que já foi olhado.
  const [errorResolvidos, setErrorResolvidos] = useState(false);
  const [marcandoErro, setMarcandoErro] = useState<string | null>(null);
  const [subPage, setSubPage] = useState(0);
  const [subSearch, setSubSearch] = useState('');
  const [subStatus, setSubStatus] = useState<string | null>(null);
  const [subScope, setSubScope] = useState<string | null>(null);
  const [listRefreshToken, setListRefreshToken] = useState(0);
  const [feedbackSummary, setFeedbackSummary] = useState<Loadable<FeedbackSummary[]>>(initial);
  const [feedbackHealth, setFeedbackHealth] = useState<Loadable<FeedbackHealth>>(initial);
  const [feedbackComments, setFeedbackComments] = useState<Loadable<FeedbackComment[]>>(initial);
  const [feedbackPage, setFeedbackPage] = useState(0);
  const [feedbackKey, setFeedbackKey] = useState<string | null>(null);
  const [feedbackSentiment, setFeedbackSentiment] = useState<string | null>(null);
  const [feedbackRespondidos, setFeedbackRespondidos] = useState(false);
  const [marcandoFeedback, setMarcandoFeedback] = useState<string | null>(null);

  const loadErrors = useCallback(async () => {
    setErrors((current) => ({ ...current, loading: true }));
    const { data, error } = await supabase.rpc('admin_get_recent_errors', {
      p_limit: ADMIN_PAGE_SIZE,
      p_offset: errorPage * ADMIN_PAGE_SIZE,
      p_source: errorSource,
      p_since: periodStart(errorPeriod),
      p_resolvidos: errorResolvidos,
    });
    setErrors({ loading: false, data: error ? null : (data as RecentError[] | null), error: !!error });
  }, [errorPage, errorPeriod, errorResolvidos, errorSource]);

  const loadSubscriptionDetails = useCallback(async () => {
    setSubscriptionDetails((current) => ({ ...current, loading: true }));
    const { data, error } = await supabase.rpc('admin_get_subscription_details', {
      p_limit: ADMIN_PAGE_SIZE,
      p_offset: subPage * ADMIN_PAGE_SIZE,
      p_search: subSearch.trim() || null,
      p_status: subStatus,
      p_scope: subScope,
    });
    setSubscriptionDetails({ loading: false, data: error ? null : (data as SubscriptionDetail[] | null), error: !!error });
  }, [subPage, subScope, subSearch, subStatus]);

  const loadFeedbackComments = useCallback(async () => {
    setFeedbackComments((current) => ({ ...current, loading: true }));
    const { data, error } = await supabase.rpc('admin_get_feedback_comments', {
      p_limit: ADMIN_PAGE_SIZE,
      p_offset: feedbackPage * ADMIN_PAGE_SIZE,
      p_feature_key: feedbackKey,
      p_sentiment: feedbackSentiment,
      p_respondidos: feedbackRespondidos,
    });
    setFeedbackComments({ loading: false, data: error ? null : (data as FeedbackComment[] | null), error: !!error });
  }, [feedbackKey, feedbackPage, feedbackRespondidos, feedbackSentiment]);

  const loadDashboard = useCallback(async () => {
    setRefreshing(true);
    await Promise.all([supabase.functions.invoke('refresh-platform-usage'), supabase.functions.invoke('refresh-platform-financials'), supabase.functions.invoke('refresh-platform-monitoring')]);
    const [adoptionResult, subscriptionsResult, usageResult, curveResult, aquisicaoResult, financialResult, checksResult, alertsResult, legacyResult, sourcesResult, feedbackSummaryResult, feedbackHealthResult] = await Promise.all([
      supabase.rpc('admin_get_adoption_stats'),
      supabase.rpc('admin_get_subscription_summary'),
      supabase.rpc('admin_get_platform_usage'),
      supabase.rpc('admin_get_runtime_curve', { p_horas: 24 }),
      supabase.rpc('admin_get_aquisicao'),
      supabase.rpc('admin_get_financial_summary'),
      supabase.rpc('admin_get_service_checks'),
      supabase.rpc('admin_get_platform_alerts', { p_limit: 20 }),
      supabase.rpc('admin_get_legacy_email_status'),
      supabase.rpc('admin_get_error_sources'),
      supabase.rpc('admin_get_feedback_summary'),
      supabase.rpc('admin_get_feedback_health'),
    ]);
    setFeedbackSummary({ loading: false, data: feedbackSummaryResult.error ? null : (feedbackSummaryResult.data as FeedbackSummary[] | null), error: !!feedbackSummaryResult.error });
    setFeedbackHealth({ loading: false, data: feedbackHealthResult.error ? null : (feedbackHealthResult.data?.[0] as FeedbackHealth | undefined) ?? null, error: !!feedbackHealthResult.error });
    setAdoption({ loading: false, data: adoptionResult.error ? null : (adoptionResult.data?.[0] as Adoption | undefined) ?? null, error: !!adoptionResult.error });
    setSubscriptions({ loading: false, data: subscriptionsResult.error ? null : (subscriptionsResult.data as Subscription[] | null), error: !!subscriptionsResult.error });
    setUsage({ loading: false, data: usageResult.error ? null : (usageResult.data as Usage[] | null), error: !!usageResult.error });
    setCurve({ loading: false, data: curveResult.error ? null : (curveResult.data as RuntimeCurvePoint[] | null), error: !!curveResult.error });
    setAquisicao({ loading: false, data: aquisicaoResult.error ? null : (aquisicaoResult.data as Aquisicao[] | null), error: !!aquisicaoResult.error });
    setFinancial({ loading: false, data: financialResult.error ? null : (financialResult.data?.[0] as Financial | undefined) ?? null, error: !!financialResult.error });
    setServiceChecks({ loading: false, data: checksResult.error ? null : (checksResult.data as ServiceCheck[] | null), error: !!checksResult.error });
    setAlerts({ loading: false, data: alertsResult.error ? null : (alertsResult.data as PlatformAlert[] | null), error: !!alertsResult.error });
    setLegacyEmail({ loading: false, data: legacyResult.error ? null : (legacyResult.data?.[0] as LegacyEmailStatus | undefined) ?? null, error: !!legacyResult.error });
    setErrorSources(sourcesResult.error ? [] : ((sourcesResult.data as { source: string }[] | null) ?? []).map((item) => item.source));
    // The paginated lists reload through their own effect, keyed on this
    // token. Calling them here too would fire each RPC twice on mount.
    setListRefreshToken((token) => token + 1);
    setRefreshing(false);
  }, []);

  async function handleRefund(item: SubscriptionDetail) {
    if (!item.last_asaas_payment_id || refundingPaymentId) return;
    const paymentId = item.last_asaas_payment_id;
    setRefundingPaymentId(paymentId);
    const { data, error } = await supabase.functions.invoke<{ refunded?: boolean }>('asaas-refund-payment', {
      body: { asaasPaymentId: paymentId },
    });
    setRefundingPaymentId(null);
    if (error || !data?.refunded) {
      confirmAction('Não deu', error ? await functionErrorMessage(error) : 'Não foi possível reembolsar agora.', 'OK', () => {});
      return;
    }
    await loadDashboard();
  }

  // Marcar carimba o GRUPO (source+message), que é a unidade que a lista
  // mostra. Se o erro voltar a acontecer depois disso, a ocorrência nova nasce
  // aberta e o grupo reaparece sozinho — resolvido é um fato sobre o passado.
  async function handleResolveError(item: RecentError) {
    const chave = `${item.source}-${item.message}`;
    if (marcandoErro) return;
    setMarcandoErro(chave);
    const { error } = await supabase.rpc('admin_resolve_error_group', {
      p_source: item.source,
      p_message: item.message,
      p_resolvido: !item.resolved_at,
    });
    setMarcandoErro(null);
    if (error) {
      confirmAction('Não deu', 'Não foi possível marcar este erro agora.', 'OK', () => {});
      return;
    }
    await loadErrors();
  }

  async function handleFeedbackAnswered(item: FeedbackComment) {
    if (marcandoFeedback) return;
    setMarcandoFeedback(item.id);
    const { error } = await supabase.rpc('admin_mark_feedback_answered', {
      p_id: item.id,
      p_respondido: !item.answered_at,
    });
    setMarcandoFeedback(null);
    if (error) {
      confirmAction('Não deu', 'Não foi possível marcar este feedback agora.', 'OK', () => {});
      return;
    }
    await loadFeedbackComments();
  }

  useEffect(() => {
    if (!session) return;
    let mounted = true;
    void (async () => {
      const { data, error } = await supabase.rpc('is_platform_admin');
      if (!mounted) return;
      const allowed = !error && data === true;
      setIsAdmin(allowed);
      if (allowed) void loadDashboard();
    })();
    return () => { mounted = false; };
  }, [loadDashboard, session]);

  // Reload on page/filter change, and whenever loadDashboard bumps the token.
  useEffect(() => { if (isAdmin) void loadErrors(); }, [isAdmin, loadErrors, listRefreshToken]);
  useEffect(() => { if (isAdmin) void loadSubscriptionDetails(); }, [isAdmin, loadSubscriptionDetails, listRefreshToken]);
  useEffect(() => { if (isAdmin) void loadFeedbackComments(); }, [isAdmin, loadFeedbackComments, listRefreshToken]);

  if (!authLoaded) return null;
  if (!session) return <Redirect href="/login" />;
  if (isAdmin === false) return <Redirect href="/" />;
  if (isAdmin === null) return <View style={styles.loading}><ActivityIndicator color={colors.primary} /></View>;

  const usageByMetric = new Map((usage.data ?? []).map((item) => [item.metric, item]));
  const compactNavigation = width < 760;
  const supabaseItems = [
    { metric: 'database_bytes', label: 'Banco de dados', detail: 'Limite do plano Free: 500 MB' },
    { metric: 'storage_bytes', label: 'Arquivos e imagens', detail: 'Limite do plano Free: 1 GB' },
    { metric: 'auth_mau', label: 'Usuários ativos', detail: 'MAU nos últimos 30 dias' },
    { metric: 'database_connections', label: 'Conexões do banco', detail: 'Conexões abertas agora · limite Nano: 60' },
    { metric: 'database_memory_percent', label: 'RAM do banco', detail: 'Uso real via Metrics API do Supabase' },
    { metric: 'database_cpu_percent', label: 'CPU do banco', detail: 'Uso real entre as duas últimas amostras' },
    { metric: 'transactional_emails_daily', label: 'E-mails enviados hoje', detail: 'Limite diário do Brevo Free: 300' },
  ];

  return (
    <SafeAreaView style={styles.container}>
      <View style={styles.header}>
        <View><Text accessibilityRole="header" style={styles.title}>Central de operação</Text><Text style={styles.subtitle}>Capacidade, saúde e crescimento da plataforma</Text></View>
        <IconButton name="arrow-back-outline" onPress={() => router.canGoBack() ? router.back() : router.replace('/')} />
      </View>
      <View style={[styles.workspace, compactNavigation && styles.workspaceCompact]}>
        <View style={[styles.navigation, compactNavigation && styles.navigationCompact]}>
          <Text style={[styles.navigationTitle, compactNavigation && styles.navigationTitleCompact]}>ÁREAS</Text>
          <NavItem active={activeArea === 'operacao'} label="Dados e operação" detail="Uso, saúde e erros" onPress={() => setActiveArea('operacao')} compact={compactNavigation} />
          <NavItem active={activeArea === 'financeiro'} label="Financeiro" detail="Asaas e assinaturas" onPress={() => setActiveArea('financeiro')} compact={compactNavigation} />
          <NavItem active={activeArea === 'feedback'} label="Feedback" detail="O que os usuários dizem" onPress={() => setActiveArea('feedback')} compact={compactNavigation} />
        </View>
        <ScrollView refreshControl={pullRefresh} style={styles.mainScroll} contentContainerStyle={styles.content}>
        {activeArea === 'operacao' ? <>
        <Section title="Visão geral">
          {adoption.loading ? <ActivityIndicator color={colors.primary} /> : adoption.data ? <View style={styles.metrics}>
            <Metric label="Peladas" value={adoption.data.total_peladas} />
            <Metric label="Membros com conta" value={adoption.data.total_members_with_account} />
            <Metric label="Ativos (7 dias)" value={adoption.data.active_last_7d} />
          </View> : <EmptyOrError error={adoption.error} empty="Nenhum dado de adoção." />}
          {/* Medido em 27/08: 1 conta de 66 conseguia receber push. Nao e'
              defeito de envio — o registro so acontece quando alguem abre a
              tela de Notificacoes e aperta "Ativar", e o PushAutoRefresh nunca
              pergunta, so re-registra quem ja concedeu. Sem este numero na
              tela, toda a maquina de notificacao parece funcionar enquanto
              serve uma pessoa. */}
          {/* Idade na tela para que "não sabíamos" pare de ser verdade: os
              termos proíbem conta de menor de 16 e pedem autorização entre 16 e
              18, e até 28/08 a única forma de saber quantos eram era rodar SQL
              à mão. Menor de 16 é alarme — não deveria existir, e o
              procedimento está em `.lgpd/menores.md`. */}
          {adoption.data && adoption.data.contas_menores_de_16 > 0 ? (
            <Text style={styles.legacyAlert}>
              ⚠ {adoption.data.contas_menores_de_16} conta(s) de menor de 16 anos — os Termos não permitem.
              Siga o procedimento de `.lgpd/menores.md`: avisar, dar prazo e encerrar se ninguém regularizar.
            </Text>
          ) : null}
          {adoption.data && (adoption.data.contas_de_16_a_18 > 0 || adoption.data.contas_sem_nascimento > 0) ? (
            <Text style={styles.financialDisclaimer}>
              Idade: {adoption.data.contas_de_16_a_18} conta(s) de 16 a 18 anos (uso com autorização de quem responde
              por elas; não podem assinar o Pro) · {adoption.data.contas_sem_nascimento} sem data informada.
            </Text>
          ) : null}
          {adoption.data && adoption.data.push_total_contas > 0 ? (
            <Text style={adoption.data.push_alcancaveis * 5 < adoption.data.push_total_contas ? styles.legacyAlert : styles.financialDisclaimer}>
              {adoption.data.push_alcancaveis * 5 < adoption.data.push_total_contas ? '⚠ ' : ''}
              Alcance de push: {adoption.data.push_alcancaveis} de {adoption.data.push_total_contas} contas
              ({Math.round((adoption.data.push_alcancaveis / adoption.data.push_total_contas) * 100)}%).
              O registro só acontece quando a pessoa abre Notificações e ativa — o app nunca pede sozinho.
            </Text>
          ) : null}
        </Section>

        {/* Ate 27/08 nao havia NENHUMA fonte de aquisicao instrumentada: a aba
            Marketing do painel estava com `marketing: null` e a unica resposta
            possivel sobre crescimento era um palpite. "Sem etiqueta" e' toda
            conta anterior a esta medicao, e toda conta de aparelho — a captura
            depende da barra de endereco, que so existe na web. */}
        <Section title="De onde vêm as contas">
          {aquisicao.loading ? <ActivityIndicator color={colors.primary} /> : aquisicao.data?.length ? <>
            {aquisicao.data.map((item) => (
              <View key={`${item.origem}-${item.detalhe}`} style={styles.row}>
                <View style={styles.rowMain}>
                  <Text style={styles.rowTitle}>{item.origem}{item.detalhe && item.detalhe !== '—' ? ` · ${item.detalhe}` : ''}</Text>
                  <Text style={styles.rowMeta}>{item.contas_30d} nos últimos 30 dias</Text>
                </View>
                <Text style={styles.rowTitle}>{item.contas}</Text>
              </View>
            ))}
            <View style={styles.note}><Text style={styles.noteText}>A etiqueta é gravada uma vez, na primeira visita, e não se sobrescreve. Campanha vem de `utm_source` na URL; indicação, do site que trouxe a pessoa; o resto é direto. O canal "convite" voltou a ser medido em 02/09, quando o link de convite passou a existir: ele carrega `?convite=CODIGO` e o detalhe guardado é o código da pelada que trouxe a conta. Nunca por `?code=`, que é do retorno do login com Google. Campanha vence convite quando a URL traz as duas coisas.</Text></View>
          </> : <EmptyOrError error={aquisicao.error} empty="Ainda não há contas etiquetadas." />}
        </Section>

        <Section title="E-mail legado">
          {legacyEmail.loading ? <ActivityIndicator color={colors.primary} /> : legacyEmail.data ? <>
            {legacyEmail.data.blocked_now > 0 ? (
              <Text style={styles.legacyAlert}>
                🔒 {legacyEmail.data.blocked_now} {legacyEmail.data.blocked_now === 1 ? 'conta está trancada' : 'contas estão trancadas'} fora do app AGORA — o prazo venceu e elas só saem do bloqueio confirmando um e-mail.
              </Text>
            ) : legacyEmail.data.pending + legacyEmail.data.confirmation_sent > 0 ? (
              <Text style={styles.legacyAlert}>
                ⚠ {legacyEmail.data.pending + legacyEmail.data.confirmation_sent} contas serão trancadas fora do app em {legacyEmail.data.days_to_first_deadline} dias ({legacyEmail.data.first_deadline}). O bloqueio é automático.
              </Text>
            ) : null}
            <View style={styles.metrics}>
              <Metric label="No programa" value={legacyEmail.data.total} />
              <Metric label="Resolvidas" value={legacyEmail.data.completed} />
              <Metric label="Pendentes" value={legacyEmail.data.pending + legacyEmail.data.confirmation_sent} />
            </View>
          </> : <EmptyOrError error={legacyEmail.error} empty="Nenhuma conta no programa de migração." />}
        </Section>

        <Section title="Estado dos serviços">
          {serviceChecks.loading ? <ActivityIndicator color={colors.primary} /> : serviceChecks.data?.length ? <View style={styles.serviceGrid}>{serviceChecks.data.map((item) => <ServiceStatus key={item.service} item={item} />)}</View> : <EmptyOrError error={serviceChecks.error} empty="Ainda não há verificações de serviço." />}
        </Section>

        <Section title="Capacidade e limites">
          <DatabaseHealth connections={usageByMetric.get('database_connections')} />
          {usage.loading ? <ActivityIndicator color={colors.primary} /> : usage.data ? supabaseItems.map((definition) => {
            const item = usageByMetric.get(definition.metric);
            return item ? <CapacityBar key={definition.metric} item={item} label={definition.label} detail={definition.detail} /> : <View key={definition.metric} style={styles.unavailable}><Text style={styles.rowTitle}>{definition.label}</Text><Text style={styles.empty}>Ainda sem leitura disponível.</Text></View>;
          }) : <EmptyOrError error={usage.error} empty="Ainda não há leituras de capacidade." />}
          <View style={styles.note}><Text style={styles.noteText}>Verde: até 49% · Amarelo: 50–79% · Vermelho: 80% ou mais. A primeira leitura de CPU apenas cria a referência; atualize de novo após alguns minutos para ver o percentual.</Text></View>
        </Section>

        {/* Os cartoes acima dizem quanto esta AGORA. Esta secao responde a
            outra pergunta, que e a que estava em aberto: sobe durante a
            pelada? Ate 27/08 nao dava pra responder — a leitura horaria era
            gravada com upsert por DIA e sobrescrevia a anterior. A serie mora
            em platform_runtime_samples desde entao. */}
        <Section title="Curva das últimas 24h">
          {curve.loading ? <ActivityIndicator color={colors.primary} /> : curve.data?.length ? <>
            {curve.data.slice(0, 24).map((ponto) => (
              <View key={ponto.collected_at} style={styles.curveRow}>
                <Text style={styles.curveTime}>{new Date(ponto.collected_at).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })}</Text>
                <View style={styles.curveTrack}>
                  <View style={[styles.curveFill, { width: `${Math.min(100, Number(ponto.cpu_percent ?? 0))}%` }]} />
                </View>
                <Text style={styles.curveValue}>
                  CPU {ponto.cpu_percent == null ? '—' : `${Number(ponto.cpu_percent).toFixed(1)}%`} · RAM {ponto.memory_percent == null ? '—' : `${Number(ponto.memory_percent).toFixed(0)}%`}
                </Text>
              </View>
            ))}
            <View style={styles.note}><Text style={styles.noteText}>Uma leitura por hora, do cron de monitoramento. RAM em branco é leitura anterior a 27/08, quando a série passou a guardá-la; CPU em branco é a primeira leitura da janela, que não tem com o que ser comparada.</Text></View>
          </> : <EmptyOrError error={curve.error} empty="Ainda não há leituras suficientes para uma curva." />}
        </Section>

        <Section title="Alertas">
          {alerts.loading ? <ActivityIndicator color={colors.primary} /> : alerts.data?.length ? alerts.data.map((item) => <View key={item.fingerprint} style={styles.row}><View style={styles.rowMain}><Text style={styles.rowTitle}>{item.title}</Text><Text style={styles.rowMeta}>{item.detail} · {item.resolved_at ? 'resolvido' : 'ativo'} · {formatRelativeDate(item.last_detected_at)}</Text></View><Text style={[styles.alertSeverity, item.severity === 'critical' && styles.alertCritical]}>{item.severity === 'critical' ? 'crítico' : 'atenção'}</Text></View>) : <EmptyOrError error={alerts.error} empty="Nenhum alerta registrado." />}
        </Section>

        <AdminList
          title="Erros recentes"
          total={errors.data?.[0]?.total_count ?? 0}
          page={errorPage}
          loading={errors.loading}
          error={errors.error}
          emptyText="Nenhum erro registrado."
          filtered={errorSource !== null || errorPeriod !== 'all'}
          compact={compactNavigation}
          onPageChange={setErrorPage}
          filters={<>
            <AdminChips
              label="Origem"
              value={errorSource}
              options={[{ value: null, label: 'Todas' }, ...errorSources.map((source) => ({ value: source, label: source }))]}
              onChange={(value) => { setErrorSource(value); setErrorPage(0); }}
            />
            <AdminChips<ErrorPeriod>
              label="Período"
              value={errorPeriod}
              options={[{ value: '24h', label: '24 h' }, { value: '7d', label: '7 dias' }, { value: '30d', label: '30 dias' }, { value: 'all', label: 'Tudo' }]}
              onChange={(value) => { setErrorPeriod(value ?? 'all'); setErrorPage(0); }}
            />
            <AdminChips<boolean>
              label="Situação"
              value={errorResolvidos}
              options={[{ value: false, label: 'Abertos' }, { value: true, label: 'Resolvidos' }]}
              onChange={(value) => { setErrorResolvidos(value ?? false); setErrorPage(0); }}
            />
          </>}
        >
          {(errors.data ?? []).map((item) => {
            const chave = `${item.source}-${item.message}`;
            return (
              <View key={chave} style={styles.row}>
                <View style={styles.rowMain}>
                  <Text style={styles.rowTitle} numberOfLines={2}>{item.message}</Text>
                  <Text style={styles.rowMeta}>
                    {item.source} · última vez: {formatRelativeDate(item.last_occurred_at)}
                    {item.resolved_at ? ` · resolvido ${formatRelativeDate(item.resolved_at)}` : ''}
                  </Text>
                </View>
                <Text style={styles.count}>{item.occurrences}×</Text>
                <Pressable accessibilityRole="button"
                  style={[styles.markBtn, item.resolved_at && styles.markBtnDone]}
                  disabled={marcandoErro === chave}
                  onPress={() => void handleResolveError(item)}
                >
                  <Text style={[styles.markBtnText, item.resolved_at && styles.markBtnTextDone]}>
                    {marcandoErro === chave ? '...' : item.resolved_at ? 'Reabrir' : 'Resolver'}
                  </Text>
                </Pressable>
              </View>
            );
          })}
        </AdminList>
        </> : activeArea === 'financeiro' ? <>

        <Section title="Financeiro do SaaS">
          {financial.loading ? <ActivityIndicator color={colors.primary} /> : financial.data ? <>
            <Text style={styles.financialPeriod}>Visão operacional de {new Date(`${financial.data.period_start}T12:00:00`).toLocaleDateString('pt-BR', { month: 'long', year: 'numeric' })}</Text>
            <View style={styles.financialMetrics}>
              <FinancialMetric label="Recebido" value={formatMoney(financial.data.gross_cents, financial.data.currency)} />
              <FinancialMetric label="Taxas" value={`− ${formatMoney(financial.data.stripe_fees_cents, financial.data.currency)}`} muted />
              <FinancialMetric label="Líquido" value={formatMoney(financial.data.net_cents, financial.data.currency)} highlight />
            </View>
            <View style={styles.row}><View style={styles.rowMain}><Text style={styles.rowTitle}>MRR previsto</Text><Text style={styles.rowMeta}>Assinaturas ativas contratadas</Text></View><Text style={styles.count}>{formatMoney(financial.data.mrr_cents, financial.data.currency)}</Text></View>
            <View style={styles.row}><View style={styles.rowMain}><Text style={styles.rowTitle}>Reembolsos</Text><Text style={styles.rowMeta}>De pagamentos deste mês</Text></View><Text style={styles.count}>{formatMoney(financial.data.refunds_cents, financial.data.currency)}</Text></View>
            <View style={styles.row}><View style={styles.rowMain}><Text style={styles.rowTitle}>Base recorrente</Text><Text style={styles.rowMeta}>Ativas e em período de teste</Text></View><Text style={styles.count}>{financial.data.active_subscriptions} ativa{financial.data.active_subscriptions === 1 ? '' : 's'} · {financial.data.trialing_subscriptions} teste</Text></View>
            <Text style={styles.financialDisclaimer}>Números da Asaas, pra gestão operacional; não substituem conciliação bancária, impostos ou demonstrativo contábil. Atualizado: {formatRelativeDate(financial.data.collected_at)}</Text>
          </> : <EmptyOrError error={financial.error} empty="Ainda não há dados financeiros." />}
        </Section>

        <Section title="Assinaturas por status">
          {subscriptions.loading ? <ActivityIndicator color={colors.primary} /> : subscriptions.data?.length ? subscriptions.data.map((item) => (
            <View key={`${item.scope}-${item.status}`} style={styles.row}><Text style={styles.rowTitle}>{item.scope === 'member' ? 'Membro' : 'Pelada'} · {translateStatus(item.status)}</Text><Text style={styles.count}>{item.total}</Text></View>
          )) : <EmptyOrError error={subscriptions.error} empty="Nenhuma assinatura registrada." />}
        </Section>

        <AdminList
          title="Assinantes"
          total={subscriptionDetails.data?.[0]?.total_count ?? 0}
          page={subPage}
          loading={subscriptionDetails.loading}
          error={subscriptionDetails.error}
          emptyText="Nenhuma assinatura registrada."
          filtered={!!subSearch.trim() || subStatus !== null || subScope !== null}
          compact={compactNavigation}
          onPageChange={setSubPage}
          filters={<>
            <AdminSearch value={subSearch} placeholder="Nome da pelada ou e-mail" onChange={(value) => { setSubSearch(value); setSubPage(0); }} />
            <AdminChips
              label="Status"
              value={subStatus}
              options={[{ value: null, label: 'Todos' }, { value: 'active', label: 'Ativa' }, { value: 'trialing', label: 'Em teste' }, { value: 'past_due', label: 'Em atraso' }, { value: 'canceled', label: 'Cancelada' }]}
              onChange={(value) => { setSubStatus(value); setSubPage(0); }}
            />
            <AdminChips
              label="Escopo"
              value={subScope}
              options={[{ value: null, label: 'Todos' }, { value: 'pelada', label: 'Pelada' }, { value: 'member', label: 'Membro' }]}
              onChange={(value) => { setSubScope(value); setSubPage(0); }}
            />
          </>}
        >
          {subscriptionDetails.data?.some((item) => item.is_comp) ? (
            <Text style={styles.financialDisclaimer}>
              {'⚠ Itens marcados "CORTESIA/TESTE" foram liberados manualmente no banco pelo dono — não são clientes pagantes de verdade.'}
            </Text>
          ) : null}
          {(subscriptionDetails.data ?? []).map((item) => {
            const canRefund =
              !item.is_comp &&
              item.provider === 'asaas' &&
              !!item.last_asaas_payment_id &&
              (item.last_payment_status === 'CONFIRMED' || item.last_payment_status === 'RECEIVED');
            return (
              <View key={`${item.scope}-${item.scope_id}`} style={styles.row}>
                <View style={styles.rowMain}>
                  <Text style={styles.rowTitle} numberOfLines={1}>{item.label}</Text>
                  <Text style={styles.rowMeta}>{item.scope === 'member' ? 'Membro' : 'Pelada'} · {translateStatus(item.status)} · {item.provider}</Text>
                  {canRefund && item.last_payment_value_cents != null && (
                    <Text style={styles.rowMeta}>Última cobrança: {formatMoney(item.last_payment_value_cents, 'brl')} em {item.last_payment_date}</Text>
                  )}
                </View>
                {item.is_comp ? <Text style={styles.compBadge}>CORTESIA/TESTE</Text> : null}
                {canRefund && (
                  <Pressable accessibilityRole="button"
                    style={styles.refundBtn}
                    disabled={refundingPaymentId === item.last_asaas_payment_id}
                    onPress={() =>
                      confirmAction(
                        'Reembolsar cobrança',
                        `Devolver ${item.last_payment_value_cents != null ? formatMoney(item.last_payment_value_cents, 'brl') : 'este valor'} pro cartão de ${item.label}? Essa ação é feita direto na Asaas e não tem volta.`,
                        'Reembolsar',
                        () => void handleRefund(item),
                        true
                      )
                    }
                  >
                    <Text style={styles.refundBtnText}>{refundingPaymentId === item.last_asaas_payment_id ? 'Reembolsando...' : 'Reembolsar'}</Text>
                  </Pressable>
                )}
              </View>
            );
          })}
        </AdminList>
        </> : <>

        <Section title="Saúde da coleta">
          {feedbackHealth.loading ? <ActivityIndicator color={colors.primary} /> : feedbackHealth.data ? <>
            <View style={styles.metrics}>
              <Metric label="Perguntados" value={feedbackHealth.data.usuarios_perguntados} />
              <Metric label="Responderam" value={feedbackHealth.data.usuarios_que_responderam} />
              <Metric label="Pediram silêncio" value={feedbackHealth.data.opt_outs} />
            </View>
            {/* Sem esta taxa não dá pra saber se o Success Criteria de 20% foi
                atingido — e ela caindo é o primeiro sinal de que o orçamento de
                interrupção está errado, antes de virar reclamação. */}
            <Text style={styles.financialDisclaimer}>
              {feedbackHealth.data.usuarios_perguntados > 0
                ? `Taxa de resposta: ${Math.round((feedbackHealth.data.usuarios_que_responderam / feedbackHealth.data.usuarios_perguntados) * 100)}% · ${feedbackHealth.data.respostas_total} resposta(s), ${feedbackHealth.data.com_comentario} com texto. Meta: 20%.`
                : 'Ninguém foi perguntado ainda.'}
            </Text>
          </> : <EmptyOrError error={feedbackHealth.error} empty="Ainda não há coleta." />}
        </Section>

        <Section title="Por funcionalidade">
          {feedbackSummary.loading ? <ActivityIndicator color={colors.primary} /> : feedbackSummary.data?.length ? feedbackSummary.data.map((item) => (
            <View key={item.feature_key} style={styles.row}>
              <View style={styles.rowMain}>
                <Text style={styles.rowTitle}>{FEATURE_LABELS[item.feature_key] ?? item.feature_key}</Text>
                <Text style={styles.rowMeta}>último em {formatRelativeDate(item.ultimo_em)}</Text>
              </View>
              <Text style={styles.feedbackPositive}>👍 {item.positivos}</Text>
              <Text style={styles.feedbackNegative}>👎 {item.negativos}</Text>
            </View>
          )) : <EmptyOrError error={feedbackSummary.error} empty="Nenhum feedback recebido." />}
        </Section>

        <AdminList
          title="Comentários"
          total={feedbackComments.data?.[0]?.total_count ?? 0}
          page={feedbackPage}
          loading={feedbackComments.loading}
          error={feedbackComments.error}
          emptyText="Nenhum comentário recebido."
          filtered={feedbackKey !== null || feedbackSentiment !== null}
          compact={compactNavigation}
          onPageChange={setFeedbackPage}
          filters={<>
            <AdminChips
              label="Funcionalidade"
              value={feedbackKey}
              options={[{ value: null, label: 'Todas' }, ...(feedbackSummary.data ?? []).map((item) => ({ value: item.feature_key, label: FEATURE_LABELS[item.feature_key] ?? item.feature_key }))]}
              onChange={(value) => { setFeedbackKey(value); setFeedbackPage(0); }}
            />
            <AdminChips
              label="Sentimento"
              value={feedbackSentiment}
              options={[{ value: null, label: 'Todos' }, { value: 'positivo', label: '👍 Positivo' }, { value: 'negativo', label: '👎 Negativo' }]}
              onChange={(value) => { setFeedbackSentiment(value); setFeedbackPage(0); }}
            />
            <AdminChips<boolean>
              label="Situação"
              value={feedbackRespondidos}
              options={[{ value: false, label: 'A responder' }, { value: true, label: 'Respondidos' }]}
              onChange={(value) => { setFeedbackRespondidos(value ?? false); setFeedbackPage(0); }}
            />
          </>}
        >
          {(feedbackComments.data ?? []).map((item) => (
            <View key={item.id} style={styles.row}>
              <View style={styles.rowMain}>
                <Text style={styles.rowTitle}>{item.comment?.trim() || '(sem texto — só o toque)'}</Text>
                <Text style={styles.rowMeta}>
                  {FEATURE_LABELS[item.feature_key] ?? item.feature_key} · {item.route ?? 'rota desconhecida'} · v{item.app_version ?? '?'} · {item.platform ?? '?'} · {formatRelativeDate(item.created_at)}
                  {item.answered_at ? ` · respondido ${formatRelativeDate(item.answered_at)}` : ''}
                </Text>
              </View>
              <Text style={item.sentiment === 'positivo' ? styles.feedbackPositive : styles.feedbackNegative}>{item.sentiment === 'positivo' ? '👍' : '👎'}</Text>
              <Pressable accessibilityRole="button"
                style={[styles.markBtn, item.answered_at && styles.markBtnDone]}
                disabled={marcandoFeedback === item.id}
                onPress={() => void handleFeedbackAnswered(item)}
              >
                <Text style={[styles.markBtnText, item.answered_at && styles.markBtnTextDone]}>
                  {marcandoFeedback === item.id ? '...' : item.answered_at ? 'Reabrir' : 'Respondido'}
                </Text>
              </Pressable>
            </View>
          ))}
        </AdminList>
        </>}

        <Pressable accessibilityRole="button" style={[styles.refresh, refreshing && styles.refreshDisabled]} disabled={refreshing} onPress={() => void loadDashboard()}><Text style={styles.refreshText}>{refreshing ? 'Atualizando...' : 'Atualizar leituras'}</Text></Pressable>
        </ScrollView>
      </View>
    </SafeAreaView>
  );
}

function Metric({ label, value }: { label: string; value: number }) {
  return <View style={styles.metric}><Text style={styles.metricValue}>{value}</Text><Text style={styles.metricLabel}>{label}</Text></View>;
}

function NavItem({ active, label, detail, onPress, compact }: { active: boolean; label: string; detail: string; onPress: () => void; compact: boolean }) {
  return <Pressable accessibilityRole="tab" accessibilityState={{ selected: active }} onPress={onPress} style={[styles.navItem, active && styles.navItemActive, compact && styles.navItemCompact]}>
    <Text style={[styles.navLabel, active && styles.navLabelActive]}>{label}</Text>
    {!compact && <Text style={styles.navDetail}>{detail}</Text>}
  </Pressable>;
}

function ServiceStatus({ item }: { item: ServiceCheck }) {
  const tone = item.status === 'healthy' ? colors.primary : item.status === 'warning' ? colors.warning : item.status === 'critical' ? colors.danger : colors.textMuted;
  const label = ({ website: 'Site público', supabase_metrics: 'Supabase', brevo: 'Brevo' } as Record<string, string>)[item.service] ?? item.service;
  return <View style={[styles.serviceItem, { borderColor: tone }]}><Text style={[styles.serviceStatus, { color: tone }]}>{item.status === 'healthy' ? 'operando' : item.status === 'warning' ? 'acompanhar' : item.status === 'critical' ? 'falha' : 'configurar'}</Text><Text style={styles.rowTitle}>{label}</Text><Text style={styles.serviceDetail}>{item.detail}</Text><Text style={styles.updated}>{item.response_ms === null ? `Verificado: ${formatRelativeDate(item.checked_at)}` : `${item.response_ms} ms · ${formatRelativeDate(item.checked_at)}`}</Text></View>;
}

function translateStatus(status: string) {
  return ({ active: 'ativa', trialing: 'em teste', past_due: 'em atraso', canceled: 'cancelada' } as Record<string, string>)[status] ?? status;
}

function formatMoney(cents: number, currency: string) {
  return new Intl.NumberFormat('pt-BR', { style: 'currency', currency: currency.toUpperCase() }).format(cents / 100);
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: colors.bg, paddingHorizontal: spacing.lg }, loading: { flex: 1, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.bg },
  header: { flexDirection: 'row', alignItems: 'flex-start', justifyContent: 'space-between', paddingTop: spacing.md, paddingBottom: spacing.lg }, title: { color: colors.textPrimary, fontSize: fontSizes.title, fontWeight: '900' }, subtitle: { color: colors.textSecondary, fontSize: fontSizes.label, marginTop: 3 },
  workspace: { flex: 1, flexDirection: 'row', gap: spacing.md, minHeight: 0 }, workspaceCompact: { flexDirection: 'column' }, navigation: { width: 196, alignSelf: 'flex-start', backgroundColor: colors.surface, borderColor: colors.border, borderWidth: 1, borderRadius: radii.md, padding: spacing.sm, gap: spacing.xs }, navigationCompact: { width: '100%', flexDirection: 'row', alignItems: 'center', gap: spacing.xs }, navigationTitle: { color: colors.textMuted, fontSize: fontSizes.caption, fontWeight: '900', letterSpacing: .8, marginHorizontal: spacing.xs, marginBottom: spacing.xs }, navigationTitleCompact: { display: 'none' }, navItem: { borderRadius: radii.sm, padding: spacing.sm }, navItemCompact: { flex: 1, alignItems: 'center' }, navItemActive: { backgroundColor: colors.primaryMuted }, navLabel: { color: colors.textSecondary, fontSize: fontSizes.label, fontWeight: '800' }, navLabelActive: { color: colors.primary }, navDetail: { color: colors.textMuted, fontSize: fontSizes.caption, marginTop: 2 }, mainScroll: { flex: 1, minWidth: 0 }, content: { gap: spacing.md, paddingBottom: spacing.xl }, card: { backgroundColor: colors.surface, borderColor: colors.border, borderWidth: 1, borderRadius: radii.md, padding: spacing.md }, sectionTitle: { color: colors.primary, fontSize: 12, fontWeight: '900', letterSpacing: .6, marginBottom: spacing.md, textTransform: 'uppercase' },
  metrics: { flexDirection: 'row', gap: spacing.sm }, metric: { flex: 1, minWidth: 0, backgroundColor: colors.surfaceRaised, borderRadius: radii.sm, padding: spacing.sm }, metricValue: { color: colors.textPrimary, fontSize: 25, fontWeight: '900' }, metricLabel: { color: colors.textSecondary, fontSize: fontSizes.caption, lineHeight: 14, marginTop: 2 },
  health: { backgroundColor: colors.surfaceRaised, borderRadius: radii.sm, borderWidth: 1, marginBottom: spacing.sm, padding: spacing.sm }, curveRow: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingVertical: 3 }, curveTime: { color: colors.textMuted, fontSize: fontSizes.caption, width: 42 }, curveTrack: { flex: 1, height: 6, borderRadius: 3, backgroundColor: colors.surfaceRaised, overflow: 'hidden' }, curveFill: { height: 6, borderRadius: 3, backgroundColor: colors.primary }, curveValue: { color: colors.textSecondary, fontSize: fontSizes.caption, width: 132, textAlign: 'right' }, healthTitle: { fontSize: fontSizes.label, fontWeight: '900', textTransform: 'uppercase' }, healthText: { color: colors.textSecondary, fontSize: 12, lineHeight: 17, marginTop: 3 }, capacityItem: { borderTopWidth: 1, borderTopColor: colors.border, paddingVertical: spacing.md }, capacityHeader: { flexDirection: 'row', justifyContent: 'space-between', gap: spacing.sm }, percent: { fontSize: 20, fontWeight: '900' }, track: { height: 8, backgroundColor: colors.surfaceRaised, borderRadius: radii.pill, marginTop: spacing.sm, overflow: 'hidden' }, fill: { height: '100%', borderRadius: radii.pill }, capacityValue: { color: colors.textPrimary, fontSize: fontSizes.label, fontWeight: '800', marginTop: spacing.sm }, updated: { color: colors.textMuted, fontSize: fontSizes.caption, marginTop: 2 }, unavailable: { borderTopWidth: 1, borderTopColor: colors.border, paddingVertical: spacing.md }, note: { backgroundColor: colors.primaryMuted, borderRadius: radii.sm, marginTop: spacing.sm, padding: spacing.sm }, noteText: { color: colors.textSecondary, fontSize: 12, lineHeight: 17 },
  row: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, borderTopWidth: 1, borderTopColor: colors.border, paddingVertical: spacing.sm }, rowMain: { flex: 1, minWidth: 0 }, rowTitle: { color: colors.textPrimary, fontSize: 14, fontWeight: '700' }, rowMeta: { color: colors.textMuted, fontSize: 12, marginTop: 2 }, count: { color: colors.primary, fontSize: 16, fontWeight: '900' }, empty: { color: colors.textMuted, fontSize: fontSizes.label }, error: { color: colors.danger, fontSize: fontSizes.label },
  serviceGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm }, serviceItem: { flexGrow: 1, flexBasis: 160, backgroundColor: colors.surfaceRaised, borderRadius: radii.sm, borderWidth: 1, padding: spacing.sm }, serviceStatus: { fontSize: fontSizes.overline, fontWeight: '900', letterSpacing: .5, marginBottom: 5, textTransform: 'uppercase' }, serviceDetail: { color: colors.textMuted, fontSize: fontSizes.caption, lineHeight: 15, marginTop: 3 }, alertSeverity: { color: colors.warning, fontSize: fontSizes.overline, fontWeight: '900', textTransform: 'uppercase' }, alertCritical: { color: colors.danger },
  financialPeriod: { color: colors.textSecondary, fontSize: fontSizes.label, marginBottom: spacing.sm, textTransform: 'capitalize' }, financialMetrics: { flexDirection: 'row', gap: spacing.sm, marginBottom: spacing.sm }, financialMetric: { flex: 1, minWidth: 0, backgroundColor: colors.surfaceRaised, borderRadius: radii.sm, padding: spacing.sm }, financialLabel: { color: colors.textMuted, fontSize: fontSizes.overline, fontWeight: '800', textTransform: 'uppercase' }, financialValue: { color: colors.textPrimary, fontSize: fontSizes.body, fontWeight: '900', marginTop: 4 }, financialDisclaimer: { color: colors.textMuted, fontSize: fontSizes.caption, lineHeight: 16, marginTop: spacing.sm },
  refresh: { alignItems: 'center', backgroundColor: colors.primaryMuted, borderColor: colors.primary, borderRadius: radii.sm, borderWidth: 1, padding: spacing.md }, refreshDisabled: { opacity: .6 }, refreshText: { color: colors.primary, fontSize: 14, fontWeight: '900' },
  compBadge: { color: colors.warning, fontSize: fontSizes.caption, fontWeight: '900', letterSpacing: .5, backgroundColor: colors.surfaceRaised, borderWidth: 1, borderColor: colors.warning, borderRadius: radii.sm, paddingHorizontal: 6, paddingVertical: 3 },
  legacyAlert: { color: colors.warning, fontSize: fontSizes.label, lineHeight: 19, backgroundColor: colors.surfaceRaised, borderWidth: 1, borderColor: colors.warning, borderRadius: radii.sm, padding: spacing.sm, marginBottom: spacing.sm },
  refundBtn: { borderWidth: 1, borderColor: colors.danger, borderRadius: radii.sm, paddingHorizontal: 10, paddingVertical: 6 },
  markBtn: { borderWidth: 1, borderColor: colors.primary, borderRadius: radii.sm, paddingHorizontal: 10, paddingVertical: 6 },
  markBtnDone: { borderColor: colors.border },
  markBtnText: { color: colors.primary, fontSize: fontSizes.caption, fontWeight: '800' },
  markBtnTextDone: { color: colors.textMuted },
  refundBtnText: { color: colors.danger, fontSize: fontSizes.caption, fontWeight: '800' },
  feedbackPositive: { color: colors.primary, fontSize: fontSizes.label, fontWeight: '900' },
  feedbackNegative: { color: colors.warning, fontSize: fontSizes.label, fontWeight: '900' },
});

function FinancialMetric({ label, value, muted, highlight }: { label: string; value: string; muted?: boolean; highlight?: boolean }) {
  return <View style={styles.financialMetric}><Text style={styles.financialLabel}>{label}</Text><Text style={[styles.financialValue, muted && { color: colors.warning }, highlight && { color: colors.primary }]} numberOfLines={1}>{value}</Text></View>;
}
