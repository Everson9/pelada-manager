import { useEffect, useMemo, useState } from 'react';
import Ionicons from '@expo/vector-icons/Ionicons';
import { Modal, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { colors, radii, spacing } from '@/src/theme/colors';
import { fontSizes, typography } from '@/src/theme/typography';
import { Avatar } from '@/src/components/Avatar';
import { confirmAction } from '@/src/lib/confirm';

interface SwapTarget {
  memberId: string;
  name: string;
  location: string; // e.g. "Time A", "Time B", "Fila"
  fotoUrl?: string;
  /** Só para quem está na fila: "próximo", "3º da fila · nunca entrou". É a
   *  informação que decide a escolha, e ela não existia na lista. */
  note?: string;
  isGoalkeeper?: boolean;
}

/** A partir de quantos nomes a busca aparece. Abaixo disso ela só rouba espaço
 *  — a lista inteira já cabe na tela. */
const BUSCA_A_PARTIR_DE = 10;
const ORDEM_SECOES = ['Fila', 'Time A', 'Time B'];

interface SwapModalProps {
  visible: boolean;
  playerName: string;
  playerPhoto?: string;
  targets: SwapTarget[];
  onSwap: (targetMemberId: string) => void;
  /** Tira do time e congela para os sorteios de hoje, sem por ninguem no
   *  lugar. Ausente quando nao faz sentido (a pessoa nao esta em quadra). */
  onLeaveForGood?: () => void;
  onClose: () => void;
}

function locationColor(location: string) {
  if (location === 'Time A') return colors.teamA;
  if (location === 'Time B') return colors.teamB;
  return colors.gold;
}

export function SwapModal({ visible, playerName, playerPhoto, targets, onSwap, onLeaveForGood, onClose }: SwapModalProps) {
  const [busca, setBusca] = useState('');

  // Fechar por Cancelar/backdrop mantinha o filtro digitado: na abertura
  // seguinte, para OUTRO jogador, a lista vinha filtrada e o atalho "próximo
  // da fila" (que só aparece sem busca) ficava escondido.
  useEffect(() => {
    if (!visible) setBusca('');
  }, [visible]);

  const filtrados = useMemo(() => {
    const termo = busca.trim().toLowerCase();
    if (!termo) return targets;
    return targets.filter((t) => t.name.toLowerCase().includes(termo));
  }, [busca, targets]);

  // Agrupado por onde a pessoa esta, na ordem em que interessa: a fila
  // primeiro (o caso comum e' fazer entrar quem espera), os times depois (o
  // caso de mover alguem de um lado pro outro).
  const secoes = useMemo(() => {
    const mapa = new Map<string, SwapTarget[]>();
    for (const t of filtrados) {
      const atual = mapa.get(t.location) ?? [];
      atual.push(t);
      mapa.set(t.location, atual);
    }
    return [...mapa.entries()].sort(
      (a, b) => ORDEM_SECOES.indexOf(a[0]) - ORDEM_SECOES.indexOf(b[0])
    );
  }, [filtrados]);

  // O caso dominante em quadra: sai um, entra o primeiro da fila. Um toque,
  // sem ler lista nenhuma.
  const proximo = targets.find((t) => t.location === 'Fila');

  function trocar(t: SwapTarget) {
    confirmAction('Confirmar troca?', `Trocar ${playerName} por ${t.name}?`, 'Trocar', () => {
      onSwap(t.memberId);
      setBusca('');
      onClose();
    });
  }

  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onClose}>
      <Pressable accessibilityRole="button" style={styles.backdrop} onPress={onClose}>
        <Pressable accessibilityRole="button" style={styles.card} onPress={(e) => e.stopPropagation()}>
          <View pointerEvents="none" style={styles.accent} />
          <View style={styles.header}>
            <View style={styles.headerCopy}>
              <Text style={styles.eyebrow}>AJUSTAR TIMES</Text>
              <Text accessibilityRole="header" style={styles.title}>Trocar jogador</Text>
            </View>
            <Pressable accessibilityRole="button" accessibilityLabel="Fechar" hitSlop={10} onPress={onClose} style={styles.closeButton}>
              <Ionicons name="close" size={20} color={colors.textSecondary} />
            </Pressable>
          </View>
          <View style={styles.selectedPlayer}>
            <Avatar name={playerName} uri={playerPhoto} size={42} />
            <View style={styles.selectedPlayerCopy}>
              <Text style={styles.selectedLabel}>JOGADOR SELECIONADO</Text>
              <Text style={styles.selectedName} numberOfLines={1}>{playerName}</Text>
            </View>
            <Ionicons name="swap-horizontal" size={22} color={colors.primary} />
          </View>
          <Text style={styles.instruction}>Escolha quem entra no lugar dele.</Text>
          {proximo && !busca && (
            <Pressable accessibilityRole="button" style={styles.atalho} onPress={() => trocar(proximo)}>
              <Avatar name={proximo.name} uri={proximo.fotoUrl} size={34} />
              <View style={{ flex: 1, minWidth: 0 }}>
                <Text style={styles.atalhoLabel}>PRÓXIMO DA FILA</Text>
                <Text style={styles.atalhoNome} numberOfLines={1}>{proximo.name}</Text>
              </View>
              <Ionicons name="flash" size={18} color={colors.primary} />
            </Pressable>
          )}
          {targets.length >= BUSCA_A_PARTIR_DE && (
            <TextInput
              style={styles.busca}
              value={busca}
              onChangeText={setBusca}
              placeholder="Buscar por nome"
              placeholderTextColor={colors.textMuted}
              autoCorrect={false}
            />
          )}
          <ScrollView style={styles.list}>
            {filtrados.length === 0 ? (
              <Text style={styles.emptyText}>
                {busca ? 'Nenhum nome bate com a busca.' : 'Ninguém disponível pra trocar.'}
              </Text>
            ) : (
              secoes.map(([secao, gente]) => (
                <View key={secao}>
                  <Text style={styles.secao}>
                    {secao === 'Fila' ? 'NA FILA' : secao.toUpperCase()} · {gente.length}
                  </Text>
                  {gente.map((t) => (
                    <Pressable accessibilityRole="button" key={t.memberId} style={styles.targetRow} onPress={() => trocar(t)}>
                      <Avatar name={t.name} uri={t.fotoUrl} size={36} />
                      <View style={{ flex: 1, minWidth: 0 }}>
                        <Text style={styles.targetName} numberOfLines={1}>{t.name}</Text>
                        {!!t.note && <Text style={styles.targetNote} numberOfLines={1}>{t.note}</Text>}
                      </View>
                      {t.isGoalkeeper && <Text style={styles.gk}>GOL</Text>}
                      <View style={[styles.targetLocation, { borderColor: locationColor(t.location), backgroundColor: `${locationColor(t.location)}1C` }]}>
                        <Text style={[styles.targetLocationText, { color: locationColor(t.location) }]}>{t.location}</Text>
                      </View>
                      <Ionicons name="chevron-forward" size={18} color={colors.textMuted} />
                    </Pressable>
                  ))}
                </View>
              ))
            )}
          </ScrollView>
          {/* Entre partidas, tocar num jogador so' abria a troca. Quem ia
              embora no meio da pelada tinha que ser trocado por alguem e
              DEPOIS marcado fora la' no check-in — dois passos em duas telas.
              Aqui e' um. */}
          {onLeaveForGood && (
            <Pressable accessibilityRole="button"
              style={styles.leaveButton}
              onPress={() =>
                confirmAction(
                  'Acabou por hoje?',
                  `${playerName} sai do time e para de entrar nos sorteios — machucou ou foi embora. Continua presente e continua na votação do Tribunal.`,
                  'Tirar',
                  () => {
                    onLeaveForGood();
                    onClose();
                  }
                )
              }
            >
              <Ionicons name="exit-outline" size={17} color={colors.warning} />
              <Text style={styles.leaveButtonText}>Acabou por hoje · sai e não volta</Text>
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
    maxHeight: '78%',
    overflow: 'hidden',
  },
  accent: { position: 'absolute', top: 0, left: 0, right: 0, height: 4, backgroundColor: colors.primary },
  header: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-start', gap: spacing.md, marginTop: 4 },
  headerCopy: { flex: 1, gap: 1 },
  eyebrow: { color: colors.primary, fontSize: fontSizes.caption, fontWeight: '900', letterSpacing: 1 },
  title: { color: colors.textPrimary, fontFamily: typography.display, fontSize: 28, letterSpacing: 0.15 },
  closeButton: { width: 34, height: 34, borderRadius: radii.pill, backgroundColor: colors.surfaceRaised, alignItems: 'center', justifyContent: 'center' },
  selectedPlayer: { flexDirection: 'row', alignItems: 'center', gap: 10, backgroundColor: colors.primaryMuted, borderRadius: radii.md, borderWidth: 1, borderColor: `${colors.primary}75`, padding: 10 },
  selectedPlayerCopy: { flex: 1, minWidth: 0, gap: 1 },
  selectedLabel: { color: colors.primary, fontSize: fontSizes.caption, fontWeight: '900', letterSpacing: 0.65 },
  selectedName: { color: colors.textPrimary, fontSize: 17, fontWeight: '800' },
  instruction: { color: colors.textSecondary, fontSize: fontSizes.label, marginTop: 1 },
  list: { flexGrow: 0 },
  targetRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 9,
    backgroundColor: colors.bg,
    borderRadius: radii.md,
    paddingHorizontal: 11,
    paddingVertical: 10,
    borderWidth: 1,
    borderColor: colors.border,
    marginBottom: 6,
  },
  targetName: { color: colors.textPrimary, fontSize: fontSizes.body, fontWeight: '700' },
  targetNote: { color: colors.textMuted, fontSize: fontSizes.caption, marginTop: 1 },
  gk: { color: colors.gold, fontSize: fontSizes.caption, fontWeight: '900' },
  secao: { color: colors.textMuted, fontSize: fontSizes.caption, fontWeight: '900', letterSpacing: .8, marginBottom: 5, marginTop: 6 },
  atalho: { alignItems: 'center', backgroundColor: colors.primaryMuted, borderColor: colors.primary, borderRadius: radii.md, borderWidth: 1, flexDirection: 'row', gap: 10, padding: 10 },
  atalhoLabel: { color: colors.primary, fontSize: fontSizes.caption, fontWeight: '900', letterSpacing: .65 },
  atalhoNome: { color: colors.textPrimary, fontSize: 16, fontWeight: '800' },
  busca: { backgroundColor: colors.bg, borderColor: colors.border, borderRadius: radii.md, borderWidth: 1, color: colors.textPrimary, fontSize: 14, paddingHorizontal: 12, paddingVertical: 9 },
  targetLocation: { borderWidth: 1, borderRadius: radii.pill, paddingHorizontal: 8, paddingVertical: 4, flexShrink: 0 },
  targetLocationText: { fontSize: fontSizes.caption, fontWeight: '800' },
  emptyText: { color: colors.textMuted, fontSize: fontSizes.label, textAlign: 'center', paddingVertical: 8 },
  leaveButton: { alignItems: 'center', backgroundColor: `${colors.warning}14`, borderColor: `${colors.warning}66`, borderRadius: radii.md, borderWidth: 1, flexDirection: 'row', gap: 8, justifyContent: 'center', paddingVertical: 11 },
  leaveButtonText: { color: colors.warning, fontSize: fontSizes.label, fontWeight: '800' },
  cancelButton: { paddingVertical: 11, alignItems: 'center', borderRadius: radii.md, backgroundColor: colors.surfaceRaised },
  cancelButtonText: { color: colors.textPrimary, fontWeight: '800', fontSize: fontSizes.label },
});
