import { useEffect, useState } from 'react';
import { Modal, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import Ionicons from '@expo/vector-icons/Ionicons';
import { colors, radii, spacing } from '@/src/theme/colors';
import { Avatar } from '@/src/components/Avatar';
import { confirmAction } from '@/src/lib/confirm';
import { fontSizes } from '@/src/theme/typography';

/** Onde a pessoa está agora — decide o que acontece se ela for escolhida.
 *
 *  Até 29/08 só existia `fila`: quem já estava em quadra ou escalado num
 *  próximo time simplesmente não aparecia, e o dono ficava sem entender por que
 *  metade do elenco sumia da lista. Agora aparece todo mundo, dito por grupo. */
export type LocalDoCandidato = 'fila' | 'proximo' | 'quadra';

interface Candidate {
  memberId: string;
  name: string;
  fotoUrl?: string;
  local: LocalDoCandidato;
  /** "Time B", "Time 2" — o lugar exato, pra frase da confirmação. */
  onde?: string;
}

interface SubstituteModalProps {
  visible: boolean;
  /** `substituir` = alguém sai e alguém entra. `vaga` = ninguém sai, só entra
   *  (a vaga do gol aberta, desde que o sorteio parou de fantasiar goleiro). */
  modo?: 'substituir' | 'vaga';
  playerName: string;
  playerPhoto?: string;
  /** Quem pode entrar. Vem de toda a rodada, agrupado por `local`. */
  substitutes: Candidate[];
  /** inMemberId null = leaves the team a player short, no one comes in. */
  onSubstitute: (inMemberId: string | null, markForaDaRotacao: boolean) => void;
  onClose: () => void;
}

const TITULO_DO_GRUPO: Record<LocalDoCandidato, string> = {
  fila: 'NA FILA',
  proximo: 'ESCALADOS NO PRÓXIMO TIME',
  quadra: 'JOGANDO AGORA',
};
const ORDEM_DOS_GRUPOS: LocalDoCandidato[] = ['fila', 'proximo', 'quadra'];

/** Pull a player out of their team — injury, no-show, tactical rest — with an
 *  optional replacement from the queue. Shared by the in-match event modal
 *  (tap a player while the clock is running) and the roster list in the
 *  Times tab (tap a player card any time, match running or not). */
export function SubstituteModal({ visible, modo = 'substituir', playerName, playerPhoto, substitutes, onSubstitute, onClose }: SubstituteModalProps) {
  const [markInjured, setMarkInjured] = useState(false);
  const preenchendoVaga = modo === 'vaga';

  useEffect(() => {
    if (visible) setMarkInjured(false);
  }, [visible, playerName]);

  // "Acabou por hoje" só faz sentido com alguém vindo de FORA da quadra: quem
  // está jogando troca de lugar, e numa troca ninguém vai embora. Em vez de
  // ignorar a marcação em silêncio, o grupo inteiro fica apagado com o motivo.
  const bloqueiaQuemEstaEmQuadra = markInjured && !preenchendoVaga;

  function requestSubstitution(candidate: Candidate | null) {
    if (preenchendoVaga) {
      if (!candidate) return;
      confirmAction(
        'Preencher a vaga do gol?',
        candidate.local === 'quadra'
          ? `${candidate.name} sai do ${candidate.onde ?? 'time atual'} e vai pro gol. Confirmar?`
          : `${candidate.name} entra no gol. Confirmar?`,
        'Confirmar',
        () => {
          onSubstitute(candidate.memberId, false);
          onClose();
        }
      );
      return;
    }
    const hasReplacement = candidate != null;
    const trocaDeLugar = candidate?.local === 'quadra';
    confirmAction(
      hasReplacement ? (trocaDeLugar ? 'Trocar de lugar?' : 'Confirmar substituição?') : 'Sair sem substituto?',
      hasReplacement
        ? trocaDeLugar
          ? `${playerName} e ${candidate.name} trocam de time. Ninguém sai da rodada. Confirmar?`
          : `${playerName} sai e ${candidate.name} entra no lugar. Confirmar?`
        : `${playerName} vai deixar o time sem substituto. Confirmar?`,
      hasReplacement ? 'Confirmar' : 'Sair do time',
      () => {
        onSubstitute(candidate?.memberId ?? null, markInjured);
        onClose();
      }
    );
  }

  function renderCandidato(t: Candidate) {
    const emQuadra = t.local === 'quadra';
    const bloqueado = emQuadra && bloqueiaQuemEstaEmQuadra;
    return (
      <Pressable
        accessibilityRole="button"
        key={t.memberId}
        disabled={bloqueado}
        style={[styles.candidateRow, bloqueado && styles.candidateRowBlocked]}
        onPress={() => requestSubstitution(t)}
      >
        <Avatar name={t.name} uri={t.fotoUrl} size={38} />
        <View style={{ flex: 1, minWidth: 0 }}>
          <Text style={styles.candidateName} numberOfLines={1}>{t.name}</Text>
          {t.onde && <Text style={styles.candidateWhere} numberOfLines={1}>{t.onde}</Text>}
        </View>
        <View style={[styles.enterPill, emQuadra && styles.swapPill]}>
          <Text style={[styles.enterPillText, emQuadra && styles.swapPillText]}>
            {emQuadra && !preenchendoVaga ? 'TROCA' : 'ENTRA'}
          </Text>
        </View>
        <Ionicons name="chevron-forward" size={18} color={colors.textMuted} />
      </Pressable>
    );
  }

  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onClose}>
      <Pressable accessibilityRole="button" style={styles.backdrop} onPress={onClose}>
        <Pressable accessibilityRole="button" style={styles.card} onPress={(e) => e.stopPropagation()}>
          <View pointerEvents="none" style={styles.accent} />
          <View style={styles.header}>
            <View style={styles.headerCopy}>
              <Text style={styles.eyebrow}>{preenchendoVaga ? 'VAGA DO GOL' : 'SUBSTITUIÇÃO'}</Text>
              <Text accessibilityRole="header" style={styles.title}>
                {preenchendoVaga ? 'Quem vai pro gol?' : 'Quem entra no jogo?'}
              </Text>
            </View>
            <Pressable accessibilityRole="button" accessibilityLabel="Fechar" hitSlop={10} onPress={onClose} style={styles.closeButton}>
              <Ionicons name="close" size={20} color={colors.textSecondary} />
            </Pressable>
          </View>
          {!preenchendoVaga && <View style={styles.outPlayer}>
            <Avatar name={playerName} uri={playerPhoto} size={42} />
            <View style={styles.outPlayerCopy}>
              <Text style={styles.outLabel}>SAI DO TIME</Text>
              <Text style={styles.outName} numberOfLines={1}>{playerName}</Text>
            </View>
            <Ionicons name="exit-outline" size={21} color={colors.warning} />
          </View>}
          {/* Dizia so' "Machucou?", e o dono perguntou o que fazer com quem
              simplesmente vai embora no meio da pelada — que e' o caso mais
              comum dos dois. A acao e' a mesma; o rotulo e' que escondia
              metade dela. */}
          {!preenchendoVaga && <Pressable accessibilityRole="button" style={styles.injuredRow} onPress={() => setMarkInjured((v) => !v)}>
            <Ionicons name="exit-outline" size={16} color={markInjured ? colors.warning : colors.textMuted} />
            <View style={styles.injuredCopy}>
              <Text style={[styles.injuredTitle, markInjured && styles.injuredTitleActive]}>
                Acabou por hoje pra ele?
              </Text>
              <Text style={styles.injuredDescription}>
                Machucou ou foi embora: sai dos sorteios de hoje e não volta pra fila. Continua
                presente, e continua na votação do Tribunal.
              </Text>
            </View>
            <View style={[styles.injuredState, markInjured && styles.injuredStateActive]}>
              <Text style={[styles.injuredStateText, markInjured && styles.injuredStateTextActive]}>
                {markInjured ? 'Marcado' : 'Marcar'}
              </Text>
            </View>
          </Pressable>}
          {substitutes.length === 0 ? (
            <Text style={styles.emptyText}>Ninguém presente disponível pra entrar.</Text>
          ) : (
            <ScrollView style={styles.list}>
              {ORDEM_DOS_GRUPOS.map((grupo) => {
                const doGrupo = substitutes.filter((t) => t.local === grupo);
                if (doGrupo.length === 0) return null;
                return (
                  <View key={grupo}>
                    <Text style={styles.sectionLabel}>{TITULO_DO_GRUPO[grupo]}</Text>
                    {grupo === 'quadra' && bloqueiaQuemEstaEmQuadra && (
                      <Text style={styles.groupBlockedNote}>
                        Com &quot;acabou por hoje&quot; marcado, quem entra tem que vir de fora da quadra —
                        numa troca de lugar ninguém sai da rodada.
                      </Text>
                    )}
                    {doGrupo.map(renderCandidato)}
                  </View>
                );
              })}
            </ScrollView>
          )}
          {!preenchendoVaga && (
            <Pressable accessibilityRole="button" style={styles.leaveWithoutButton} onPress={() => requestSubstitution(null)}>
              <Ionicons name="person-remove-outline" size={17} color={colors.warning} />
              <Text style={styles.leaveWithoutText}>Sair sem substituto</Text>
            </Pressable>
          )}
          <Pressable accessibilityRole="button" style={styles.cancelButton} onPress={onClose}>
            <Text style={styles.cancelButtonText}>Cancelar</Text>
          </Pressable>
        </Pressable>
      </Pressable>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    backgroundColor: colors.overlay,
    justifyContent: 'center',
    padding: spacing.xl,
  },
  card: {
    backgroundColor: colors.surface,
    borderRadius: radii.lg,
    padding: spacing.lg,
    gap: 12,
    borderWidth: 1,
    borderColor: colors.borderStrong,
    overflow: 'hidden',
  },
  accent: { position: 'absolute', top: 0, left: 0, right: 0, height: 4, backgroundColor: colors.primary },
  header: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-start', gap: spacing.md, marginTop: 4 },
  headerCopy: { flex: 1, gap: 1 },
  eyebrow: { color: colors.primary, fontSize: fontSizes.caption, fontWeight: '900', letterSpacing: 1 },
  title: { color: colors.textPrimary, fontSize: 23, fontWeight: '900', flexShrink: 1 },
  closeButton: { width: 34, height: 34, borderRadius: radii.pill, backgroundColor: colors.surfaceRaised, alignItems: 'center', justifyContent: 'center' },
  outPlayer: { flexDirection: 'row', alignItems: 'center', gap: 10, borderRadius: radii.md, padding: 10, backgroundColor: colors.goldMuted, borderWidth: 1, borderColor: `${colors.gold}70` },
  outPlayerCopy: { flex: 1, minWidth: 0, gap: 1 },
  outLabel: { color: colors.gold, fontSize: fontSizes.caption, fontWeight: '900', letterSpacing: 0.7 },
  outName: { color: colors.textPrimary, fontSize: 17, fontWeight: '800' },
  injuredRow: { flexDirection: 'row', alignItems: 'center', gap: 7, minHeight: 34 },
  injuredCopy: { flex: 1, minWidth: 0, gap: 1 },
  injuredTitle: { color: colors.textSecondary, fontSize: 12, fontWeight: '700' },
  injuredTitleActive: { color: colors.warning },
  injuredDescription: { color: colors.textMuted, fontSize: fontSizes.caption },
  injuredState: { borderRadius: radii.pill, paddingHorizontal: 9, paddingVertical: 5, backgroundColor: colors.surfaceRaised },
  injuredStateActive: { backgroundColor: colors.goldMuted, borderWidth: 1, borderColor: `${colors.warning}75` },
  injuredStateText: { color: colors.textSecondary, fontSize: fontSizes.caption, fontWeight: '800' },
  injuredStateTextActive: { color: colors.warning },
  sectionLabel: { color: colors.textMuted, fontSize: fontSizes.caption, fontWeight: '900', letterSpacing: 0.75, marginTop: 2 },
  list: { maxHeight: 220 },
  candidateRow: { flexDirection: 'row', alignItems: 'center', gap: 9, backgroundColor: colors.bg, borderRadius: radii.md, paddingHorizontal: 11, paddingVertical: 9, borderWidth: 1, borderColor: colors.border, marginBottom: 7 },
  candidateName: { color: colors.textPrimary, fontSize: fontSizes.body, fontWeight: '700' },
  candidateWhere: { color: colors.textMuted, fontSize: fontSizes.caption, fontWeight: '600' },
  candidateRowBlocked: { opacity: 0.35 },
  swapPill: { backgroundColor: colors.goldMuted },
  swapPillText: { color: colors.gold },
  groupBlockedNote: { color: colors.textMuted, fontSize: fontSizes.caption, marginBottom: 6 },
  enterPill: { backgroundColor: colors.primaryMuted, borderRadius: radii.pill, paddingHorizontal: 8, paddingVertical: 4 },
  enterPillText: { color: colors.primary, fontSize: fontSizes.caption, fontWeight: '900' },
  leaveWithoutButton: { flexDirection: 'row', gap: 7, justifyContent: 'center', alignItems: 'center', paddingVertical: 11, borderWidth: 1, borderColor: `${colors.warning}75`, borderRadius: radii.md },
  leaveWithoutText: { color: colors.warning, fontSize: fontSizes.label, fontWeight: '800' },
  cancelButton: { paddingVertical: 8, alignItems: 'center' },
  cancelButtonText: { color: colors.textSecondary, fontWeight: '700', fontSize: fontSizes.label },
  emptyText: { color: colors.textMuted, fontSize: fontSizes.label, textAlign: 'center', paddingVertical: 8 },
});
