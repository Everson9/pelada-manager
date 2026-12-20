import { ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useLocalSearchParams } from 'expo-router';
import Ionicons from '@expo/vector-icons/Ionicons';
import { Image } from 'expo-image';

import { Avatar } from '@/src/components/Avatar';
import { TribunalScreenHeader } from '@/src/components/TribunalScreenHeader';
import { useTribunalRound } from '@/src/state/useTribunalRound';
import { computeStatTitles, computeTribunalScore, semEstatisticas } from '@/src/lib/history';
import { ofertaDeComandoEmDupla } from '@/src/lib/bastao';
import { PRO_FEATURES } from '@/src/components/pro/proCatalog';
import { colors, radii, spacing } from '@/src/theme/colors';
import { fontSizes, typography } from '@/src/theme/typography';
import { usePullRefresh } from '@/src/components/usePullRefresh';

function WinnerRow({
  icon,
  color,
  title,
  name,
  foto,
  count,
  countLabel,
  highlight,
  danger,
}: {
  icon: keyof typeof Ionicons.glyphMap;
  color: string;
  title: string;
  name: string;
  foto?: string;
  count?: number;
  countLabel?: string;
  highlight?: boolean;
  danger?: boolean;
}) {
  return (
    <View style={[styles.winnerRow, highlight && styles.winnerRowHighlight, danger && styles.winnerRowDanger]}>
      {/* Cara do jogador com o selo do título por cima: um destaque sem rosto
          vira lista de nomes, e é justamente a tela que o pessoal manda no
          grupo depois do jogo. */}
      <View style={styles.winnerFaceWrap}>
        <Avatar name={name} size={44} uri={foto} />
        <View style={[styles.winnerBadge, { backgroundColor: `${color}26`, borderColor: color }]}>
          <Ionicons name={icon} size={13} color={color} />
        </View>
      </View>
      <View style={{ flex: 1, minWidth: 0 }}>
        <Text style={[styles.winnerRowTitle, danger && styles.winnerRowTitleDanger]}>{title}</Text>
        <Text style={styles.winnerRowName} numberOfLines={1}>
          {name}
        </Text>
      </View>
      {count != null && (
        <View style={styles.winnerCountBadge}>
          <Text style={styles.winnerCountText}>{count}{countLabel ? ` ${countLabel}` : ''}</Text>
        </View>
      )}
    </View>
  );
}

export default function MercadoVencedoresScreenContent() {
  const pullRefresh = usePullRefresh();
  const { historyId } = useLocalSearchParams<{ historyId?: string }>();
  const { redirect, data } = useTribunalRound(historyId);
  if (redirect) return redirect;
  if (!data) return null;
  const { entry, event, activePelada, activeEvent, canManage, titles, fotoOf, isPeladaPro } = data;

  // Oferta nº 2 do Comando em dupla. O número vive na RODADA arquivada, não na
  // rodada de hoje: `event` é a linha de `events` de onde esta entrada do
  // histórico saiu, e é ela que carrega as trocas daquele dia. Usar
  // `activeEvent` mostraria o revezamento de outra rodada em cima do resumo
  // desta.
  const oferta = ofertaDeComandoEmDupla({
    trocas: event?.gerenteTrocas,
    podeGerenciar: canManage,
    peladaEhPro: isPeladaPro(activePelada.id),
    // Sem `historyId` esta tela é o resumo de encerramento; com ele é uma
    // rodada antiga aberta pelo Histórico, e ali a oferta não tem o que fazer.
    resumoDaUltimaRodada: !historyId,
  });

  // Os dois lados da rodada, calculados separado de propósito (07/09/2026):
  // `titles` é o que a VOTAÇÃO decidiu (nota da galera) e `stats` é o que foi
  // MARCADO em campo. Alguém lidera os pontos sem ser o mais votado, e o
  // contrário também — misturar os dois numa lista só era o que escondia isso.
  const stats = computeStatTitles(entry.participants);

  const ranked = [...entry.participants].sort((a, b) => {
    const scoreDiff = computeTribunalScore(b) - computeTribunalScore(a);
    if (scoreDiff !== 0) return scoreDiff;
    return a.name.localeCompare(b.name);
  });
  const championId = stats.campeao?.participant.memberId ?? null;
  const bolaMurchaId = stats.bolaMurcha?.participant.memberId ?? null;
  const semVotacao = !titles.melhorVotado && !titles.pereba;

  return (
    <SafeAreaView style={styles.container}>
      <TribunalScreenHeader title="Vencedores do Dia" peladaId={activePelada.id} canManage={canManage} activeEvent={activeEvent} historyId={historyId} roundNavKey="vencedores" votingClosed={data.closed} />
      <ScrollView refreshControl={pullRefresh} contentContainerStyle={styles.scroll}>
        <View style={styles.heroCard}>
          <View style={styles.heroIcon}><Image source={require('../../assets/round-nav/winners-hero.webp')} contentFit="contain" style={styles.heroImage} /></View>
          <View style={styles.heroCopy}>
            <Text style={styles.sectionKicker}>DESTAQUES DA RODADA</Text>
            <Text style={styles.heroTitle}>
              {data.closed ? 'Resumo de quem decidiu o jogo' : 'Os destaques saem quando a votação fechar'}
            </Text>
          </View>
        </View>
        <View style={styles.card}>
          <View style={styles.blocoCabecalho}>
            <Text style={styles.sectionLabel}>DESTAQUES DA VOTAÇÃO</Text>
            <Text style={styles.blocoFonte}>o que a galera achou</Text>
          </View>
          <View style={styles.winnersList}>
            {titles.melhorVotado && (
              <WinnerRow icon="star" color={colors.gold} title="MVP da rodada" name={titles.melhorVotado.name} foto={fotoOf(titles.melhorVotado.memberId)} highlight />
            )}
            {titles.pereba && (
              <WinnerRow icon="thumbs-down-outline" color={colors.danger} title="Pereba" name={titles.pereba.name} foto={fotoOf(titles.pereba.memberId)} danger />
            )}
            {titles.pereba && (
              <Text style={styles.blocoNota}>Pereba: a nota mais baixa da resenha, somada aos vetos que levou.</Text>
            )}
            {semVotacao && (
              <Text style={styles.cardHint}>
                {data.closed
                  ? 'A votação encerrou sem votos suficientes pra eleger alguém.'
                  : 'Os títulos da votação saem quando ela fechar.'}
              </Text>
            )}
          </View>
        </View>
        <View style={styles.card}>
          <View style={styles.blocoCabecalho}>
            <Text style={styles.sectionLabel}>DESTAQUES DAS ESTATÍSTICAS</Text>
            <Text style={styles.blocoFonte}>o que foi marcado no jogo</Text>
          </View>
          <View style={styles.winnersList}>
            {stats.campeao && (
              <WinnerRow icon="trophy" color={colors.gold} title="Campeão em pontos" name={stats.campeao.participant.name} foto={fotoOf(stats.campeao.participant.memberId)} count={stats.campeao.count} countLabel="pts" highlight />
            )}
            {stats.artilheiro && (
              <WinnerRow icon="football" color={colors.primary} title="Artilheiro" name={stats.artilheiro.participant.name} foto={fotoOf(stats.artilheiro.participant.memberId)} count={stats.artilheiro.count} countLabel={stats.artilheiro.count === 1 ? 'gol' : 'gols'} />
            )}
            {stats.garcom && (
              <WinnerRow icon="locate-outline" color={colors.primary} title="Assistências" name={stats.garcom.participant.name} foto={fotoOf(stats.garcom.participant.memberId)} count={stats.garcom.count} countLabel="assist." />
            )}
            {stats.xerife && (
              <WinnerRow icon="shield-outline" color={colors.primary} title="Xerife" name={stats.xerife.participant.name} foto={fotoOf(stats.xerife.participant.memberId)} count={stats.xerife.count} countLabel={stats.xerife.count === 1 ? 'desarme' : 'desarmes'} />
            )}
            {stats.paredao && (
              <WinnerRow icon="hand-left-outline" color={colors.primary} title="Paredão" name={stats.paredao.participant.name} foto={fotoOf(stats.paredao.participant.memberId)} count={stats.paredao.count} countLabel={stats.paredao.count === 1 ? 'defesa' : 'defesas'} />
            )}
            {stats.bruxo && (
              <WinnerRow icon="flash-outline" color={colors.primary} title="Bruxo" name={stats.bruxo.participant.name} foto={fotoOf(stats.bruxo.participant.memberId)} count={stats.bruxo.count} countLabel={stats.bruxo.count === 1 ? 'drible' : 'dribles'} />
            )}
            {stats.bolaMurcha && (
              <WinnerRow icon="tennisball-outline" color={colors.danger} title="Bola Murcha" name={stats.bolaMurcha.participant.name} foto={fotoOf(stats.bolaMurcha.participant.memberId)} count={stats.bolaMurcha.count} countLabel="pts" danger />
            )}
            {stats.bolaMurcha && (
              <Text style={styles.blocoNota}>Bola Murcha: a menor pontuação da rodada — só o que aconteceu em campo conta aqui.</Text>
            )}
            {semEstatisticas(stats) && (
              <Text style={styles.cardHint}>Ninguém marcou nada em campo nessa rodada.</Text>
            )}
          </View>
        </View>
        {oferta && (
          <View style={styles.ofertaCard}>
            <Ionicons name="people-circle-outline" size={20} color={colors.gold} />
            <View style={{ flex: 1, minWidth: 0 }}>
              <Text style={styles.ofertaTexto}>{oferta}</Text>
              <Text style={styles.ofertaSub}>{PRO_FEATURES.comandoEmDupla.oQueFaz}</Text>
            </View>
          </View>
        )}
        <View style={styles.card}>
          <View style={styles.classificacaoHeader}>
            <View><Text style={styles.sectionLabel}>CLASSIFICAÇÃO DA RODADA</Text><Text style={styles.classificacaoHint}>Vitórias, empates e ações no jogo</Text></View>
            <Text style={styles.scoreLegend}>PTS</Text>
          </View>
          <View style={styles.standingsList}>
            {ranked.map((p, index) => {
              const isChampion = championId === p.memberId;
              const isLanterna = bolaMurchaId === p.memberId;
              return (
                <View key={p.memberId || `${p.name}-${index}`} style={[styles.standingRow, isChampion && styles.standingRowHighlight, isLanterna && styles.standingRowLanterna]}>
                  <View style={[styles.standingRank, index === 0 && styles.standingRankFirst]}><Text style={[styles.standingRankText, index === 0 && styles.standingRankTextFirst]}>{index + 1}</Text></View>
                  <View style={styles.standingAvatarWrap}>
                    <Avatar name={p.name} size={36} uri={fotoOf(p.memberId)} />
                    {isChampion && (
                      <View style={styles.standingBadge}>
                        <Ionicons name="trophy" size={9} color={colors.bg} />
                      </View>
                    )}
                    {!isChampion && isLanterna && (
                      <View style={[styles.standingBadge, styles.standingBadgeLanterna]}>
                        <Ionicons name="fish" size={9} color={colors.bg} />
                      </View>
                    )}
                  </View>
                  <View style={styles.standingCopy}>
                    <Text style={styles.standingName} numberOfLines={1}>{p.name}</Text>
                    <View style={styles.standingStats}>
                      <Text style={styles.standingStat}><Text style={styles.standingStatValue}>{p.vitoriasDia}</Text> vitórias</Text>
                      <Text style={styles.standingStat}><Text style={styles.standingStatValue}>{p.empatesDia}</Text> empates</Text>
                      <Text style={styles.standingStat}><Text style={styles.standingStatValue}>{p.derrotasDia}</Text> derrotas</Text>
                      <Text style={styles.standingStat}><Text style={styles.standingStatValue}>{p.golsDia ?? 0}</Text> gols</Text>
                    </View>
                  </View>
                  <View style={styles.scoreBlock}><Text style={styles.standingScore}>{computeTribunalScore(p)}</Text><Text style={styles.scoreUnit}>PTS</Text></View>
                </View>
              );
            })}
            {ranked.length === 0 && <Text style={styles.cardHint}>Ninguém jogou essa rodada.</Text>}
          </View>
        </View>
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: colors.bg, paddingHorizontal: spacing.lg },
  scroll: { paddingBottom: spacing.xl, gap: spacing.sm },
  heroCard: { flexDirection: 'row', alignItems: 'center', gap: spacing.md, backgroundColor: colors.surface, borderRadius: radii.lg, borderWidth: 1, borderColor: `${colors.gold}70`, padding: spacing.lg },
  heroIcon: { width: 58, height: 58, alignItems: 'center', justifyContent: 'center' },
  // Nota, não banner: sem botão e sem bloco de cor. A oferta mora neste
  // resumo e morre com ele (spec `bastao-do-comando`).
  ofertaCard: { flexDirection: 'row', alignItems: 'flex-start', gap: spacing.sm, backgroundColor: colors.surface, borderRadius: radii.lg, borderWidth: 1, borderColor: `${colors.gold}40`, padding: spacing.md },
  ofertaTexto: { fontSize: fontSizes.label, lineHeight: 18, color: colors.textPrimary, fontWeight: '700' },
  ofertaSub: { fontSize: 12, lineHeight: 16, color: colors.textSecondary, marginTop: 3 },
  heroImage: { width: 58, height: 58 },
  heroCopy: { flex: 1, minWidth: 0, gap: 2 },
  heroTitle: { color: colors.textPrimary, fontSize: 16, fontWeight: '800' },
  card: {
    backgroundColor: colors.surface,
    borderRadius: radii.lg,
    borderWidth: 1,
    borderColor: colors.border,
    padding: spacing.lg,
    gap: spacing.sm,
  },
  sectionKicker: { color: colors.gold, fontSize: fontSizes.caption, fontWeight: '900', letterSpacing: 1.1 },
  sectionLabel: { color: colors.textMuted, fontSize: fontSizes.caption, fontWeight: '900', letterSpacing: 0.9 },
  cardHint: { fontSize: fontSizes.label, lineHeight: 18, color: colors.textSecondary, marginBottom: spacing.xs },
  classificacaoHeader: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  classificacaoHint: { color: colors.textSecondary, fontSize: fontSizes.caption, marginTop: 3 },
  scoreLegend: { color: colors.textMuted, fontSize: fontSizes.caption, fontWeight: '900' },
  standingsList: { gap: 8, marginTop: 4 },
  standingRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 7,
    padding: 10,
    borderRadius: radii.md,
    backgroundColor: colors.bg,
    borderWidth: 1,
    borderColor: colors.border,
  },
  standingRowHighlight: { borderColor: colors.gold, backgroundColor: `${colors.gold}14` },
  standingRowLanterna: { borderColor: 'rgba(255, 133, 133, 0.38)', backgroundColor: 'rgba(255, 133, 133, 0.06)' },
  standingRank: { width: 22, height: 22, borderRadius: 11, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.surfaceRaised, marginTop: 7 },
  standingRankFirst: { backgroundColor: colors.gold },
  standingRankText: { fontSize: fontSizes.caption, fontWeight: '900', color: colors.textMuted },
  standingRankTextFirst: { color: colors.bg },
  standingAvatarWrap: { position: 'relative' },
  standingBadge: {
    position: 'absolute',
    bottom: -2,
    right: -2,
    width: 14,
    height: 14,
    borderRadius: 7,
    backgroundColor: colors.gold,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1.5,
    borderColor: colors.surface,
  },
  standingBadgeLanterna: { backgroundColor: colors.textMuted },
  standingCopy: { flex: 1, minWidth: 0, gap: 2, paddingTop: 1 },
  standingName: { fontSize: fontSizes.body, fontWeight: '800', color: colors.textPrimary },
  standingStats: { gap: 2, marginTop: 5 },
  standingStat: { fontSize: fontSizes.caption, color: colors.textSecondary, fontWeight: '700' },
  standingStatValue: { color: colors.textPrimary, fontWeight: '900' },
  scoreBlock: { alignItems: 'center', paddingTop: 3, minWidth: 29 },
  standingScore: { fontSize: 20, lineHeight: 22, fontWeight: '900', color: colors.textPrimary, fontFamily: typography.displayBold },
  scoreUnit: { color: colors.textMuted, fontSize: fontSizes.caption, fontWeight: '900', letterSpacing: 0.5 },
  blocoCabecalho: { flexDirection: 'row', alignItems: 'baseline', justifyContent: 'space-between', gap: spacing.sm },
  blocoFonte: { color: colors.textMuted, fontSize: fontSizes.caption, fontWeight: '700' },
  blocoNota: { color: colors.textMuted, fontSize: fontSizes.caption, lineHeight: 15, marginTop: 2 },
  winnersList: { gap: 8, marginTop: 4 },
  winnerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    backgroundColor: colors.bg,
    borderRadius: radii.md,
    borderWidth: 1,
    borderColor: colors.border,
    paddingVertical: spacing.sm,
    paddingHorizontal: spacing.md,
  },
  winnerRowHighlight: { borderColor: colors.gold, backgroundColor: `${colors.gold}14`, paddingVertical: spacing.md },
  winnerRowDanger: { borderColor: 'rgba(255, 133, 133, 0.55)', backgroundColor: colors.dangerMuted },
  winnerFaceWrap: { flexShrink: 0 },
  // Selo pequeno, ancorado no canto da foto — o ícone deixou de ser o
  // protagonista da linha e virou a etiqueta do título.
  winnerBadge: {
    position: 'absolute',
    right: -3,
    bottom: -3,
    width: 22,
    height: 22,
    borderRadius: radii.pill,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  winnerRowTitle: { fontSize: fontSizes.overline, fontWeight: '900', color: colors.textMuted, textTransform: 'uppercase', letterSpacing: 0.55 },
  winnerRowTitleDanger: { color: colors.danger },
  winnerRowName: { fontSize: 16, fontWeight: '800', color: colors.textPrimary, marginTop: 1 },
  winnerCountBadge: {
    backgroundColor: colors.surfaceRaised,
    borderRadius: radii.pill,
    paddingHorizontal: 10,
    paddingVertical: 4,
    flexShrink: 0,
  },
  winnerCountText: { fontSize: fontSizes.label, fontWeight: '800', color: colors.textPrimary },
});
