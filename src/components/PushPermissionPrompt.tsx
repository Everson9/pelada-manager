import { useState } from 'react';
import { ActivityIndicator, Modal, Pressable, StyleSheet, Text, View } from 'react-native';
import Ionicons from '@expo/vector-icons/Ionicons';

import { colors, radii, spacing } from '@/src/theme/colors';
import { insetBarraInferior } from '@/src/theme/insets';
import { fontSizes } from '@/src/theme/typography';

interface PushPermissionPromptProps {
  onEnable: () => Promise<string | null>;
  onDismiss: () => void;
}

/**
 * O convite para ligar as notificações.
 *
 * Duas telas, não uma: este card é nosso e explica o que a pessoa ganha; só
 * depois de ela dizer sim é que o diálogo do sistema aparece. O diálogo do
 * sistema é uma pergunta só, e um "não" ali é definitivo — não dá para
 * mostrá-lo de novo. Por isso ele nunca é a primeira coisa que a pessoa vê.
 */
export function PushPermissionPrompt({ onEnable, onDismiss }: PushPermissionPromptProps) {
  const [busy, setBusy] = useState(false);
  const [erro, setErro] = useState<string | null>(null);

  async function ativar() {
    setBusy(true);
    setErro(null);
    const falha = await onEnable();
    setBusy(false);
    if (falha) setErro(falha);
  }

  return (
    <Modal visible transparent animationType="fade" onRequestClose={onDismiss}>
      <Pressable accessibilityRole="button" style={styles.backdrop} onPress={onDismiss}>
        <Pressable accessibilityRole="button" style={styles.card} onPress={(e) => e.stopPropagation()}>
          <View style={styles.header}>
            <Ionicons name="notifications-outline" size={22} color={colors.primary} />
            <Text accessibilityRole="header" style={styles.title}>Quer que a gente te avise?</Text>
          </View>

          <Text style={styles.body}>
            Você acabou de confirmar presença. Dá pra receber um toque quando a lista abrir, quando
            a diretoria confirmar sua vaga e quando a rodada mudar de horário ou for adiada.
          </Text>
          <Text style={styles.hint}>Só isso. Nada de propaganda, e dá pra desligar quando quiser.</Text>

          {erro && <Text style={styles.erro}>{erro}</Text>}

          <Pressable accessibilityRole="button" style={styles.primary} disabled={busy} onPress={() => void ativar()}>
            {busy ? (
              <ActivityIndicator size="small" color={colors.bg} />
            ) : (
              <Text style={styles.primaryText}>Quero ser avisado</Text>
            )}
          </Pressable>

          <Pressable accessibilityRole="button" style={styles.secondary} onPress={onDismiss}>
            <Text style={styles.secondaryText}>{erro ? 'Fechar' : 'Agora não'}</Text>
          </Pressable>
        </Pressable>
      </Pressable>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: { flex: 1, backgroundColor: colors.overlay, justifyContent: 'flex-end' },
  card: {
    backgroundColor: colors.surface,
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    padding: spacing.xl,
    paddingBottom: spacing.xl + insetBarraInferior,
    gap: 8,
    borderWidth: 1,
    borderColor: colors.border,
  },
  header: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  title: { color: colors.textPrimary, fontSize: fontSizes.heading, fontWeight: '800' },
  body: { color: colors.textSecondary, fontSize: 14, lineHeight: 20 },
  hint: { color: colors.textMuted, fontSize: 12 },
  erro: { color: colors.danger, fontSize: fontSizes.label, marginTop: spacing.sm },
  primary: {
    marginTop: spacing.md,
    backgroundColor: colors.primary,
    borderRadius: radii.md,
    paddingVertical: 14,
    alignItems: 'center',
  },
  primaryText: { color: colors.bg, fontSize: fontSizes.body, fontWeight: '800' },
  secondary: { alignItems: 'center', paddingVertical: spacing.md },
  secondaryText: { color: colors.textMuted, fontSize: 14 },
});
