import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { router } from 'expo-router';
import { SafeAreaView } from 'react-native-safe-area-context';
import Ionicons from '@expo/vector-icons/Ionicons';
import { Image } from 'expo-image';
import { useEffect, useState } from 'react';

import { supabase } from '@/src/lib/supabase';
import { canalUnico } from '@/src/lib/realtime';
import { quemPodeReceberNota } from '@/src/lib/tribunalNotas';
import { IconButton } from '@/src/components/IconButton';
import { NotificationBellButton } from '@/src/components/NotificationBellButton';
import { NavMenuDrawer } from '@/src/components/NavMenuDrawer';
import { AnimatedButton } from '@/src/components/AnimatedButton';
import { ProBadge } from '@/src/components/ProBadge';
import { useTribunalRound, buildTribunalNavMenuItems } from '@/src/state/useTribunalRound';
import { colors, radii, spacing } from '@/src/theme/colors';
import { fontSizes, typography } from '@/src/theme/typography';
import { usePullRefresh } from '@/src/components/usePullRefresh';
import { nasceuFechada } from '@/src/lib/tribunalStatus';

const TRIBUNAL_EMBLEM = require('../../assets/tribunal/tribunal-emblem-v2.webp');

function formatRoundDate(iso: string): string {
  return new Date(iso).toLocaleDateString('pt-BR');
}

function formatCountdown(closesAt: string, now: number): string {
  const remaining = new Date(closesAt).getTime() - now;
  if (remaining <= 0) return 'Encerrada';
  const totalMinutes = Math.floor(remaining / 60000);
  const h = Math.floor(totalMinutes / 60);
  const m = totalMinutes % 60;
  return h > 0 ? `${h}h ${m.toString().padStart(2, '0')}min` : `${m}min`;
}

const MENU_ITEMS: {
  key: string;
  icon: keyof typeof Ionicons.glyphMap;
  label: string;
  description: string;
  route: string;
  pro?: boolean;
}[] = [
  { key: 'dar-notas', icon: 'star-outline' as const, label: 'Dar notas', description: 'Avalie quem jogou', route: '/mercado/dar-notas' },
  { key: 'contestar', icon: 'clipboard-outline' as const, label: 'Contestar dados', description: 'Corrija seus números', route: '/mercado/contestar' },
  { key: 'vetar', icon: 'thumbs-down-outline' as const, label: 'Vetar jogador', description: 'Escolha o pior da rodada', route: '/mercado/vetar' },
  { key: 'votacao', icon: 'eye-outline' as const, label: 'Acompanhar votação', description: 'Veja quem já concluiu', route: '/mercado/votacao' },
  { key: 'partidas', icon: 'list-outline' as const, label: 'Partidas', description: 'Confira os resultados', route: '/mercado/partidas' },
  { key: 'vencedores', icon: 'trophy-outline' as const, label: 'Destaques do dia', description: 'Títulos e estatísticas', route: '/mercado/vencedores' },
  { key: 'notas-recebidas', icon: 'sparkles-outline' as const, label: 'Notas recebidas', description: 'Veja quem te deu quantas estrelas', route: '/mercado/notas-recebidas', pro: true },
];

/** Tribunal da Pelada's landing screen — a vertical menu into each sub-screen,
 *  instead of the old horizontal-tab single-file hub. Each item is its own
 *  route now (app/mercado/*.tsx), sharing round data via useTribunalRound(). */
export default function MercadoScreenContent() {
  const pullRefresh = usePullRefresh();
  const { redirect, data } = useTribunalRound();
  const [now, setNow] = useState(Date.now());
  const [navMenuOpen, setNavMenuOpen] = useState(false);
  const [contestacoesPendentes, setContestacoesPendentes] = useState(0);

  useEffect(() => {
    const interval = setInterval(() => setNow(Date.now()), 30000);
    return () => clearInterval(interval);
  }, []);

  // Quantas contestações esperam decisão da diretoria. Sem este número na
  // porta, a fila de aprovação só era descoberta por quem já sabia que ela
  // existia — e uma correção podia ficar semanas parada sem ninguém notar.
  const entryId = data?.entry.id;
  const podeAprovar = data?.canManage ?? false;
  useEffect(() => {
    if (!entryId || !podeAprovar) return;
    let cancelado = false;
    const contar = async () => {
      const { count } = await supabase
        .from('stat_contestations')
        .select('id', { count: 'exact', head: true })
        .eq('history_id', entryId)
        .eq('status', 'pending');
      if (!cancelado) setContestacoesPendentes(count ?? 0);
    };
    void contar();
    const canal = canalUnico(`contestacoes-hub-${entryId}`)
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'stat_contestations', filter: `history_id=eq.${entryId}` },
        () => void contar()
      )
      .subscribe();
    return () => {
      cancelado = true;
      void supabase.removeChannel(canal);
    };
  }, [entryId, podeAprovar]);

  if (redirect) return redirect;
  if (!data) return null;
  const { entry, activePelada, activeEvent, canManage, iCompleted, closed, isMemberPro, status } = data;
  // TER-03: sem eleitorado, `archive_pelada_history` deixa `voting_closes_at`
  // igual a `finished_at` e o Tribunal nasce fechado. Dizer só "VOTAÇÃO
  // ENCERRADA" nesse caso é o que faz parecer que ela "fechou sozinha do nada"
  // — a tela precisa contar que ela nunca chegou a abrir, e por quê.
  const votacaoNaoAbriu = nasceuFechada({
    fechaEm: entry.votingClosesAt,
    terminouEm: entry.finishedAt,
  });

  const navMenuItems = buildTribunalNavMenuItems(canManage, activeEvent, () => setNavMenuOpen(false), !activeEvent && !closed);
  // Contestar é de quem ENTROU EM QUADRA (mesma régua de quem recebe nota, e a
  // mesma que o servidor passou a cobrar em 20260828100000). Sem o filtro, quem
  // só assistiu abria o formulário, preenchia e levava a recusa só no envio.
  const minhaLinha = data.entry.participants.find((p) => p.memberId === data.myMember?.id);
  const joguei = minhaLinha != null
    && quemPodeReceberNota(data.entry.participants).some((p) => p.memberId === data.myMember?.id);
  const menuItems = MENU_ITEMS.filter(
    (item) => item.key !== 'contestar' || ((activePelada.contestarStatsEnabled ?? true) && joguei)
  );
  // Porta da diretoria: só aparece pra quem decide, e diz quantos esperam.
  if (canManage && (activePelada.contestarStatsEnabled ?? true)) {
    // Diretoria que não jogou não tem a porta "Contestar" — ancorar então na
    // porta de dar notas, que existe sempre.
    const ancora = menuItems.findIndex((i) => i.key === 'contestar');
    const depoisDeContestar = ancora >= 0 ? ancora : menuItems.findIndex((i) => i.key === 'dar-notas');
    menuItems.splice(depoisDeContestar + 1, 0, {
      key: 'aprovar-contestacoes',
      icon: 'checkmark-circle-outline' as const,
      label: 'Aprovar contestações',
      description: contestacoesPendentes > 0
        ? `${contestacoesPendentes} esperando sua decisão`
        : 'Nada pendente agora',
      route: '/mercado/aprovar-contestacoes',
    });
  }

  return (
    <SafeAreaView style={styles.container}>
      <View style={styles.headerRow}>
        <IconButton name="arrow-back-outline" onPress={() => (router.canGoBack() ? router.back() : router.push('/peladas'))} />
        <View style={{ flex: 1 }} />
        <NotificationBellButton peladaId={activePelada.id} />
        <IconButton name="menu-outline" onPress={() => setNavMenuOpen(true)} />
      </View>

      <ScrollView refreshControl={pullRefresh} contentContainerStyle={styles.scroll} showsVerticalScrollIndicator={false}>
        <View style={styles.heroCard}>
          <Image source={TRIBUNAL_EMBLEM} contentFit="cover" style={styles.heroArtwork} />
          <View style={styles.heroCopy}>
            <Text style={styles.eyebrow}>PÓS-JOGO</Text>
            <Text accessibilityRole="header" style={styles.title}>Tribunal da Pelada</Text>
            <Text style={styles.subtitle} numberOfLines={1}>
              {activePelada.name} · {formatRoundDate(entry.finishedAt)}
            </Text>
          </View>
        </View>

        <View style={[styles.countdownCard, closed && styles.countdownCardClosed]}>
          <View style={[styles.countdownIcon, closed && styles.countdownIconClosed]}>
            <Ionicons name={closed ? 'lock-closed-outline' : 'time-outline'} size={18} color={closed ? colors.textMuted : colors.primary} />
          </View>
          <View style={styles.countdownCopy}>
            <Text style={[styles.countdownLabel, closed && { color: colors.textMuted }]}>
              {votacaoNaoAbriu ? 'VOTAÇÃO NÃO ABRIU' : closed ? 'VOTAÇÃO ENCERRADA' : 'VOTAÇÃO EM ANDAMENTO'}
            </Text>
            <Text style={styles.countdownText}>
              {votacaoNaoAbriu
                ? 'Esta rodada não teve jogadores com conta suficientes para votar — são necessários pelo menos 2. Os números da partida estão nos Vencedores do Dia.'
                : closed
                  ? 'Os resultados e destaques já estão disponíveis.'
                  : `Fecha em ${formatCountdown(entry.votingClosesAt, now)}`}
            </Text>
          </View>
          {!closed && iCompleted && <View style={styles.doneBadge}><Ionicons name="checkmark" size={13} color={colors.bg} /></View>}
        </View>

        {/* Enquanto a votação está aberta, `/roster` devolve pra cá de
            propósito (ver RosterScreenContent) — a trava existe pra empurrar o
            pessoal a votar em vez de pular pra semana seguinte. O botão levava
            exatamente pra lá: clique sem efeito e sem explicação, justamente
            na tela onde ele mais aparece. Agora ele diz por que está travado e
            quando destrava. */}
        {/* TR-04: com a votação encerrada e contestação pendente, a rodada não
            finaliza — e isso é dito pra TODO MUNDO, não só pra diretoria. Sem
            o aviso, o resto do grupo só veria a próxima pelada não aparecer e
            não teria como saber por quê. */}
        {status.fase === 'esperando_diretoria' && (
          <Pressable accessibilityRole="button"
            style={styles.pendingRound}
            disabled={!canManage}
            onPress={() => router.push('/mercado/aprovar-contestacoes' as never)}
          >
            <Ionicons name="hourglass-outline" size={18} color={colors.warning} />
            <View style={{ flex: 1, minWidth: 0 }}>
              <Text style={styles.pendingRoundTitle}>
                Esperando a diretoria resolver {status.pendentes} contestação
                {status.pendentes === 1 ? '' : 'ões'}
              </Text>
              <Text style={styles.pendingRoundHint}>
                {canManage
                  ? 'O Tribunal não fecha e a próxima pelada não pode ser marcada até você decidir. Toque pra abrir a fila.'
                  : 'A votação já encerrou. O Tribunal fecha quando a diretoria aprovar ou recusar os pedidos de correção.'}
              </Text>
            </View>
            {canManage && <Ionicons name="chevron-forward" size={18} color={colors.textMuted} />}
          </Pressable>
        )}

        {canManage && !activeEvent && (
          status.fase === 'finalizado' ? (
            <AnimatedButton
              label="Marcar próxima pelada"
              variant="secondary"
              onPress={() => router.push('/roster')}
            />
          ) : status.fase === 'votando' ? (
            <View style={styles.lockedRound}>
              <Ionicons name="lock-closed-outline" size={16} color={colors.textMuted} />
              <Text style={styles.lockedRoundText}>
                A próxima pelada pode ser marcada quando a votação fechar
                {` (${formatCountdown(entry.votingClosesAt, now)})`}
                {status.revisao ? ' — hora de revisão em andamento.' : '.'}
              </Text>
            </View>
          ) : null
        )}

        <View style={styles.sectionHeader}>
          <Text accessibilityRole="header" style={styles.sectionTitle}>PAINEL DA RODADA</Text>
          <Pressable accessibilityRole="button" onPress={() => router.push('/history')} hitSlop={8}>
            <Text style={styles.historyHint}>Ver histórico</Text>
          </Pressable>
        </View>
        <View style={styles.menu}>
          {menuItems.map((item) => (
            <Pressable accessibilityRole="button" key={item.key} style={styles.menuRow} onPress={() => router.push(item.route as never)}>
              <View style={styles.menuIcon}>
                <Ionicons name={item.icon} size={19} color={colors.primary} />
              </View>
              <View style={styles.menuCopy}>
                <Text style={styles.menuLabel}>{item.label}</Text>
                <Text style={styles.menuDescription}>{item.description}</Text>
              </View>
              {item.key === 'aprovar-contestacoes' && contestacoesPendentes > 0 && (
                <View style={styles.countBadge}>
                  <Text style={styles.countBadgeText}>{contestacoesPendentes}</Text>
                </View>
              )}
              {item.key === 'dar-notas' && iCompleted && (
                <View style={styles.doneBadge}>
                  <Ionicons name="checkmark" size={13} color={colors.bg} />
                </View>
              )}
              {item.pro && !isMemberPro() && <ProBadge />}
              <Ionicons name="chevron-forward" size={18} color={colors.textMuted} />
            </Pressable>
          ))}
        </View>
      </ScrollView>

      <NavMenuDrawer visible={navMenuOpen} items={navMenuItems} onClose={() => setNavMenuOpen(false)} />
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: colors.bg, paddingHorizontal: spacing.lg },
  headerRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 4,
    paddingTop: spacing.md,
    paddingBottom: 2,
  },
  scroll: { gap: spacing.md, paddingBottom: spacing.xl },
  heroCard: { flexDirection: 'row', alignItems: 'center', gap: spacing.md, backgroundColor: colors.surface, borderRadius: radii.lg, borderWidth: 1, borderColor: colors.borderStrong, padding: spacing.lg },
  heroArtwork: { width: 58, height: 58, borderRadius: radii.md, backgroundColor: colors.surfaceRaised },
  heroCopy: { flex: 1, minWidth: 0 },
  eyebrow: { color: colors.primary, fontSize: fontSizes.caption, fontWeight: '900', letterSpacing: 1 },
  title: { fontSize: fontSizes.title, fontWeight: '800', color: colors.textPrimary, fontFamily: typography.displayBold, letterSpacing: -0.4 },
  subtitle: { fontSize: fontSizes.label, color: colors.textSecondary, marginTop: 2 },
  countdownCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    backgroundColor: colors.surfaceRaised,
    borderRadius: radii.md,
    borderWidth: 1,
    borderColor: colors.border,
    padding: spacing.md,
  },
  countdownCardClosed: { backgroundColor: colors.surface },
  countBadge: { alignItems: 'center', backgroundColor: colors.warning, borderRadius: 999, justifyContent: 'center', minWidth: 22, paddingHorizontal: 6, paddingVertical: 2 },
  countBadgeText: { color: colors.bg, fontSize: 12, fontWeight: '900' },
  pendingRound: { alignItems: 'center', backgroundColor: `${colors.warning}14`, borderColor: `${colors.warning}55`, borderWidth: 1, borderRadius: radii.md, flexDirection: 'row', gap: spacing.sm, padding: spacing.md },
  pendingRoundTitle: { color: colors.textPrimary, fontSize: 14, fontWeight: '800' },
  pendingRoundHint: { color: colors.textSecondary, fontSize: 12, lineHeight: 17, marginTop: 2 },
  lockedRound: { alignItems: 'center', backgroundColor: colors.surface, borderColor: colors.border, borderWidth: 1, borderRadius: radii.md, flexDirection: 'row', gap: spacing.sm, padding: spacing.md },
  lockedRoundText: { color: colors.textMuted, flex: 1, fontSize: 12, lineHeight: 17 },
  countdownIcon: { width: 34, height: 34, borderRadius: radii.pill, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.primaryMuted },
  countdownIconClosed: { backgroundColor: colors.surfaceRaised },
  countdownCopy: { flex: 1, gap: 1 },
  countdownLabel: { color: colors.primary, fontSize: fontSizes.caption, fontWeight: '900', letterSpacing: 0.8 },
  countdownText: { color: colors.textPrimary, fontSize: fontSizes.label, fontWeight: '700' },
  sectionHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginTop: spacing.xs },
  sectionTitle: { color: colors.textMuted, fontSize: fontSizes.caption, fontWeight: '900', letterSpacing: 0.8 },
  historyHint: { color: colors.primary, fontSize: 12, fontWeight: '700' },
  menu: { gap: spacing.sm },
  menuRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    backgroundColor: colors.surfaceRaised,
    borderRadius: radii.lg,
    borderWidth: 1,
    borderColor: colors.border,
    paddingVertical: 11,
    paddingHorizontal: spacing.md,
  },
  menuIcon: {
    width: 34,
    height: 34,
    borderRadius: radii.pill,
    backgroundColor: `${colors.primary}1F`,
    alignItems: 'center',
    justifyContent: 'center',
  },
  menuCopy: { flex: 1, minWidth: 0, gap: 1 },
  menuLabel: { fontSize: fontSizes.body, fontWeight: '800', color: colors.textPrimary },
  menuDescription: { color: colors.textMuted, fontSize: fontSizes.caption },
  doneBadge: {
    width: 20,
    height: 20,
    borderRadius: radii.pill,
    backgroundColor: colors.primary,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
