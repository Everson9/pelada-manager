import { useEffect, useState } from 'react';
import { KeyboardAvoidingView, Modal, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';

import { AnimatedButton } from '@/src/components/AnimatedButton';
import { Avatar } from '@/src/components/Avatar';
import { shuffled } from '@/src/lib/drawOrder';
import { colors, radii, spacing } from '@/src/theme/colors';
import { TECLADO_EM_MODAL } from '@/src/lib/tecladoEmModal';
import { insetBarraInferior } from '@/src/theme/insets';
import { fontSizes, typography } from '@/src/theme/typography';

export type DrawCandidate = { memberId: string; name: string; fotoUrl?: string | null; hint?: string };

/**
 * Sorteia `count` nomes entre os selecionados.
 *
 * Existe porque hoje eles **saem do app no meio da pelada** para usar o
 * `sorteio.com`: *"quando é para fazer o sorteio, geralmente a gente utiliza
 * aplicativo de terceiro (...) só joga o nome e aí sorteia"* — testador,
 * `.specs/features/times-fechados/transcricoes/audio-17.40.06.txt`.
 *
 * O caso comum vem resolvido: quando falta gente no time da vez, os membros do
 * próximo time da fila já chegam **pré-marcados** (TF-04) e um toque resolve.
 * Mas dá pra desmarcar e marcar quem quiser — é a pelada dele.
 *
 * O que a escolha livre NÃO faz é escapar da contabilidade: quem for escolhido
 * sai do time dele e o buraco passa a ser de lá (TF-07). A regra não é *quem
 * deve ser puxado*, é *a conta segue quem foi puxado*.
 */
export function SubsetDrawModal({ visible, title, subtitle, candidates, preselectedIds, count, onConfirm, onClose }: {
  visible: boolean;
  title: string;
  subtitle?: string;
  candidates: DrawCandidate[];
  preselectedIds: string[];
  count: number;
  onConfirm: (memberIds: string[]) => void;
  onClose: () => void;
}) {
  const [selected, setSelected] = useState<string[]>(preselectedIds);
  const [drawn, setDrawn] = useState<string[] | null>(null);

  // Reabrir o modal com outro contexto (outro time da vez) tem que recomeçar
  // do zero, senão a seleção anterior vaza para a decisão seguinte.
  useEffect(() => {
    if (visible) {
      setSelected(preselectedIds);
      setDrawn(null);
    }
  }, [visible, preselectedIds]);

  const nameById = new Map(candidates.map((c) => [c.memberId, c.name]));
  const canDraw = selected.length >= count && count > 0;

  function toggle(memberId: string) {
    setDrawn(null);
    setSelected((current) =>
      current.includes(memberId) ? current.filter((id) => id !== memberId) : [...current, memberId]
    );
  }

  function draw() {
    if (!canDraw) return;
    setDrawn(shuffled(selected).slice(0, count));
  }

  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose}>
      <KeyboardAvoidingView style={styles.scrim} behavior={TECLADO_EM_MODAL}>
        <View style={styles.card}>
          <Text accessibilityRole="header" style={styles.title}>{title}</Text>
          {subtitle && <Text style={styles.subtitle}>{subtitle}</Text>}

          <ScrollView style={styles.list} contentContainerStyle={styles.listContent}>
            {candidates.map((candidate) => {
              const active = selected.includes(candidate.memberId);
              return (
                <Pressable accessibilityRole="button" key={candidate.memberId} onPress={() => toggle(candidate.memberId)} style={[styles.row, active && styles.rowActive]}>
                  <View style={[styles.check, active && styles.checkActive]}>
                    {active && <Text style={styles.checkMark}>✓</Text>}
                  </View>
                  <Avatar name={candidate.name} size={28} uri={candidate.fotoUrl ?? undefined} />
                  <View style={styles.rowMain}>
                    <Text style={styles.rowName} numberOfLines={1}>{candidate.name}</Text>
                    {candidate.hint && <Text style={styles.rowHint}>{candidate.hint}</Text>}
                  </View>
                </Pressable>
              );
            })}
          </ScrollView>

          {drawn && (
            <View style={styles.result}>
              <Text style={styles.resultTitle}>Sorteados</Text>
              <Text style={styles.resultNames}>{drawn.map((id) => nameById.get(id) ?? id).join(' · ')}</Text>
            </View>
          )}

          <Text style={styles.counter}>
            {selected.length} selecionado{selected.length === 1 ? '' : 's'} · sortear {count}
          </Text>

          {drawn ? (
            <>
              <AnimatedButton label="Confirmar" onPress={() => onConfirm(drawn)} />
              <Pressable accessibilityRole="button" onPress={draw} style={styles.secondary}>
                <Text style={styles.secondaryText}>Sortear de novo</Text>
              </Pressable>
            </>
          ) : (
            <AnimatedButton label={`Sortear ${count}`} disabled={!canDraw} onPress={draw} />
          )}

          <Pressable accessibilityRole="button" onPress={onClose} style={styles.secondary}>
            <Text style={styles.secondaryText}>Cancelar</Text>
          </Pressable>
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  scrim: { flex: 1, justifyContent: 'flex-end', backgroundColor: 'rgba(0, 10, 23, 0.82)' },
  card: { backgroundColor: colors.surface, borderColor: colors.borderStrong, borderTopWidth: 1, borderTopLeftRadius: radii.lg, borderTopRightRadius: radii.lg, maxHeight: '88%', padding: spacing.lg, paddingBottom: spacing.lg + insetBarraInferior },
  title: { color: colors.textPrimary, fontFamily: typography.displayBold, fontSize: 21 },
  subtitle: { color: colors.textSecondary, fontSize: fontSizes.label, lineHeight: 18, marginTop: 4 },
  list: { marginTop: spacing.md, maxHeight: 320 },
  listContent: { gap: 6, paddingBottom: spacing.sm },
  row: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, backgroundColor: colors.surfaceRaised, borderColor: colors.border, borderWidth: 1, borderRadius: radii.md, paddingHorizontal: spacing.sm, paddingVertical: 8 },
  rowActive: { borderColor: colors.primary, backgroundColor: colors.primaryMuted },
  rowMain: { flex: 1, minWidth: 0 },
  rowName: { color: colors.textPrimary, fontSize: 14, fontWeight: '700' },
  rowHint: { color: colors.textMuted, fontSize: fontSizes.caption, marginTop: 1 },
  check: { alignItems: 'center', justifyContent: 'center', borderColor: colors.border, borderWidth: 1, borderRadius: 6, height: 20, width: 20 },
  checkActive: { backgroundColor: colors.primary, borderColor: colors.primary },
  checkMark: { color: colors.bg, fontSize: 12, fontWeight: '900', lineHeight: 14 },
  result: { backgroundColor: colors.primaryMuted, borderColor: colors.primary, borderWidth: 1, borderRadius: radii.md, marginTop: spacing.sm, padding: spacing.sm },
  resultTitle: { color: colors.primary, fontSize: fontSizes.overline, fontWeight: '900', letterSpacing: .6, textTransform: 'uppercase' },
  resultNames: { color: colors.textPrimary, fontSize: 14, fontWeight: '800', lineHeight: 19, marginTop: 3 },
  counter: { color: colors.textMuted, fontSize: 12, marginTop: spacing.sm, marginBottom: spacing.sm, textAlign: 'center' },
  secondary: { alignItems: 'center', paddingTop: spacing.md },
  secondaryText: { color: colors.textSecondary, fontSize: fontSizes.label, fontWeight: '800' },
});
