import { useState } from 'react';
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useLocalSearchParams } from 'expo-router';
import Ionicons from '@expo/vector-icons/Ionicons';

import { supabase } from '@/src/lib/supabase';
import { confirmAction } from '@/src/lib/confirm';
import { Avatar } from '@/src/components/Avatar';
import { AnimatedButton } from '@/src/components/AnimatedButton';
import { TribunalScreenHeader } from '@/src/components/TribunalScreenHeader';
import { useTribunalRound } from '@/src/state/useTribunalRound';
import { colors, radii, spacing } from '@/src/theme/colors';
import { usePullRefresh } from '@/src/components/usePullRefresh';
import { fontSizes } from '@/src/theme/typography';

const STARS = [1, 2, 3, 4, 5];

export default function MercadoDarNotasScreenContent() {
  const pullRefresh = usePullRefresh();
  const { historyId } = useLocalSearchParams<{ historyId?: string }>();
  const { redirect, data } = useTribunalRound(historyId);
  const [ratedBusy, setRatedBusy] = useState<string | null>(null);
  const [completingVoting, setCompletingVoting] = useState(false);
  /**
   * Mudou alguma nota DEPOIS de já ter concluído?
   *
   * Mudar de ideia continua permitido até a janela fechar — o voto novo
   * substitui o antigo na hora. O que faltava era o caminho de volta: o botão
   * ficava travado em "Você já terminou de votar ✓", então quem trocava uma
   * nota não tinha como reconfirmar. Chamar `complete_voting` de novo é
   * inofensivo (`on conflict do nothing`).
   */
  const [mudouDepoisDeConcluir, setMudouDepoisDeConcluir] = useState(false);

  if (redirect) return redirect;
  if (!data) return null;
  const {
    entry,
    activePelada,
    activeEvent,
    canManage,
    ratees,
    iPlayed,
    closed,
    iCompleted,
    ratedStars,
    setRatedStars,
    refreshFromRemote,
    fotoOf,
  } = data;

  async function rate(rateeMemberId: string, stars: number) {
    if (closed || ratedBusy) return;
    setRatedBusy(rateeMemberId);
    const { error } = await supabase.rpc('submit_vote', {
      p_history_id: entry.id,
      p_ratee_member_id: rateeMemberId,
      p_stars: stars,
    });
    setRatedBusy(null);
    if (error) {
      confirmAction('Não deu', error.message ?? 'Não foi possível registrar o voto.', 'OK', () => {});
      return;
    }
    setRatedStars((prev) => ({ ...prev, [rateeMemberId]: stars }));
    if (iCompleted) setMudouDepoisDeConcluir(true);
  }

  async function completeVoting() {
    if (closed || completingVoting) return;
    setCompletingVoting(true);
    const { error } = await supabase.rpc('complete_voting', { p_history_id: entry.id });
    if (error) {
      setCompletingVoting(false);
      confirmAction('Não deu', error.message ?? 'Não foi possível concluir agora.', 'OK', () => {});
      return;
    }
    await refreshFromRemote();
    setMudouDepoisDeConcluir(false);
    setCompletingVoting(false);
  }

  return (
    <SafeAreaView style={styles.container}>
      <TribunalScreenHeader title="Dar notas" peladaId={activePelada.id} canManage={canManage} activeEvent={activeEvent} historyId={historyId} votingClosed={closed} />
      <ScrollView refreshControl={pullRefresh} contentContainerStyle={styles.scroll}>
        {!iPlayed ? (
          <Text style={styles.hint}>Só quem jogou esta rodada pode avaliar.</Text>
        ) : (
          <View style={styles.card}>
            <Text style={styles.sectionKicker}>AVALIAÇÃO DA RODADA</Text>
            {/* A promessa antiga era "nunca quem votou" — e era falsa: o
                recurso Pro "Notas recebidas" mostra a quem foi avaliado quem
                deu cada nota (`get_received_votes`, migration 20260809070000,
                que quebra o anonimato DE PROPÓSITO nessa direção). Prometer
                sigilo e entregar o nome é pior que não prometer nada: muda
                quem se sente à vontade pra dar nota baixa. */}
            <Text style={styles.cardHint}>
              Ninguém mais vê sua nota — nem a diretoria. A única exceção é o próprio avaliado:
              com Jogador Pro, ele vê em "Notas recebidas" quem deu cada nota.
            </Text>
            {closed ? (
              <Text style={styles.closedText}>A janela de votação já encerrou.</Text>
            ) : (
              ratees.map((r, index) => (
                <View key={r.memberId || `${r.name}-${index}`} style={styles.row}>
                  <Avatar name={r.name} size={34} uri={fotoOf(r.memberId)} />
                  <Text style={styles.rowName} numberOfLines={1}>
                    {r.name}
                  </Text>
                  {/* O indicador fica FORA da fila de estrelas: dentro dele,
                      aparecer/sumir mudava a largura da fila no meio do
                      toque e empurrava a quinta estrela pra linha de baixo. */}
                  <View style={styles.busySlot}>
                    {ratedBusy === r.memberId && <ActivityIndicator size="small" color={colors.primary} />}
                  </View>
                  <View style={styles.starsRow}>
                    {STARS.map((n) => {
                      const active = (ratedStars[r.memberId] ?? 0) >= n;
                      return (
                        <Pressable accessibilityRole="button" accessibilityLabel={`Dar nota ${n} para ${r.name}`} key={n} onPress={() => rate(r.memberId, n)} hitSlop={4} disabled={!!ratedBusy}>
                          <Ionicons
                            name={active ? 'star' : 'star-outline'}
                            size={18}
                            color={active ? colors.primary : colors.textMuted}
                          />
                        </Pressable>
                      );
                    })}
                  </View>
                </View>
              ))
            )}
            {!closed && (
              <AnimatedButton
                label={
                  mudouDepoisDeConcluir
                    ? 'Confirmar mudança'
                    : iCompleted
                      ? 'Você já terminou de votar ✓'
                      : 'Terminei de votar'
                }
                variant={iCompleted && !mudouDepoisDeConcluir ? 'secondary' : 'primary'}
                disabled={iCompleted && !mudouDepoisDeConcluir}
                loading={completingVoting}
                onPress={() =>
                  confirmAction(
                    mudouDepoisDeConcluir ? 'Confirmar a mudança?' : 'Concluir votação?',
                    mudouDepoisDeConcluir
                      ? 'A nota nova substitui a anterior. Dá pra mudar de ideia enquanto a votação estiver aberta.'
                      : 'Confirme que terminou de avaliar a rodada. Suas notas ficam registradas para o resultado do Tribunal. Dá pra mudar uma nota depois, enquanto a votação estiver aberta.',
                    mudouDepoisDeConcluir ? 'Confirmar' : 'Concluir votação',
                    completeVoting
                  )
                }
                style={{ marginTop: spacing.sm }}
              />
            )}
          </View>
        )}
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: colors.bg, paddingHorizontal: spacing.lg },
  scroll: { paddingBottom: spacing.xl, gap: spacing.sm },
  hint: { color: colors.textSecondary, fontSize: fontSizes.label, lineHeight: 19, textAlign: 'center', backgroundColor: colors.surface, borderRadius: radii.md, borderWidth: 1, borderColor: colors.border, padding: spacing.md },
  card: {
    backgroundColor: colors.surfaceRaised,
    borderRadius: radii.lg,
    borderWidth: 1,
    borderColor: colors.border,
    padding: spacing.lg,
    gap: spacing.sm,
  },
  sectionKicker: { color: colors.primary, fontSize: fontSizes.caption, fontWeight: '900', letterSpacing: 1.1 },
  cardHint: { fontSize: fontSizes.label, lineHeight: 18, color: colors.textSecondary, marginBottom: spacing.xs },
  closedText: { fontSize: 14, color: colors.textSecondary, backgroundColor: colors.bg, borderRadius: radii.md, padding: spacing.md },
  row: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, backgroundColor: colors.bg, borderRadius: radii.md, borderWidth: 1, borderColor: colors.border, paddingHorizontal: spacing.sm, paddingVertical: 10 },
  // `minWidth: 0` é o que deixa o nome encolher de verdade — sem isso o
  // texto reserva a própria largura e empurra a fila de estrelas pra fora.
  rowName: { flex: 1, minWidth: 0, fontSize: fontSizes.body, fontWeight: '700', color: colors.textPrimary },
  busySlot: { width: 18, alignItems: 'center' },
  // Nunca quebra linha: as 5 estrelas são um controle só, e a quinta caindo
  // pra linha de baixo (relato de 2026-08-15) deixa a nota 5 parecendo outra
  // coisa. A fila tem largura fixa e quem cede espaço é o nome.
  starsRow: { flexDirection: 'row', flexWrap: 'nowrap', flexShrink: 0, gap: 4, justifyContent: 'flex-end', backgroundColor: colors.surface, borderRadius: radii.pill, paddingHorizontal: 6, paddingVertical: 4 },
});
