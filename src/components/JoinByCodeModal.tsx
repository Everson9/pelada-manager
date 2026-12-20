import { useState } from 'react';
import { Modal, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import { supabase } from '@/src/lib/supabase';
import { colors, radii, spacing } from '@/src/theme/colors';
import { fontSizes, typography } from '@/src/theme/typography';

interface JoinByCodeModalProps {
  visible: boolean;
  onClose: () => void;
  onJoined: () => Promise<void>;
}

export function JoinByCodeModal({ visible, onClose, onJoined }: JoinByCodeModalProps) {
  const [code, setCode] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  async function handleJoin() {
    if (!code.trim()) return;
    setSubmitting(true);
    setError(null);
    const { error: rpcError } = await supabase.rpc('join_pelada_by_code', {
      p_code: code.trim().toUpperCase(),
    });
    if (rpcError) {
      setSubmitting(false);
      // O limitador de tentativas dizia "Código inválido", e a pessoa ficava
      // trocando um código certo achando que digitou errado. Mesma distinção
      // que o `ConviteLinkGate` já faz.
      setError(
        rpcError.message?.includes('Muitas tentativas')
          ? 'Muitas tentativas seguidas. Espere alguns minutos e tente de novo.'
          : 'Código inválido.'
      );
      return;
    }
    // Wait for the pull that brings the newly-joined pelada in before
    // closing — closing right after the RPC, before the refresh lands, is
    // the same "closes onto stale data" bug fixed elsewhere this session.
    await onJoined();
    setSubmitting(false);
    setCode('');
    onClose();
  }

  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onClose}>
      <Pressable accessibilityRole="button" style={styles.backdrop} onPress={onClose}>
        <Pressable accessibilityRole="button" style={styles.card} onPress={(e) => e.stopPropagation()}>
          <View pointerEvents="none" style={styles.accent} />
          <Text accessibilityRole="header" style={styles.title}>Entrar com código</Text>
          <Text style={styles.subtitle}>
            Peça o código de convite pro organizador da pelada.
          </Text>
          <TextInput
            style={styles.input}
            value={code}
            onChangeText={setCode}
            placeholder="ex: PELADA1"
            placeholderTextColor={colors.textMuted}
            autoCapitalize="characters"
          />
          {error && <Text style={styles.error}>{error}</Text>}
          <Pressable accessibilityRole="button"
            style={[styles.button, submitting && styles.buttonDisabled]}
            onPress={handleJoin}
            disabled={submitting}
          >
            <Text style={styles.buttonText}>{submitting ? 'Entrando...' : 'Entrar'}</Text>
          </Pressable>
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
    gap: 8,
    borderWidth: 1,
    borderColor: colors.borderStrong,
    overflow: 'hidden',
  },
  accent: { position: 'absolute', top: 0, left: 0, right: 0, height: 4, backgroundColor: colors.primary },
  title: { color: colors.textPrimary, fontFamily: typography.display, fontSize: 27, letterSpacing: 0.15 },
  subtitle: { color: colors.textSecondary, fontSize: fontSizes.label, marginBottom: 6 },
  input: {
    backgroundColor: colors.bg,
    borderRadius: radii.md,
    paddingHorizontal: 14,
    paddingVertical: 10,
    color: colors.textPrimary,
    borderWidth: 1,
    borderColor: colors.border,
  },
  error: { color: colors.danger, fontSize: fontSizes.label },
  button: {
    backgroundColor: colors.primary,
    borderRadius: radii.md,
    paddingVertical: 12,
    alignItems: 'center',
    marginTop: 4,
  },
  buttonDisabled: { opacity: 0.6 },
  buttonText: { color: colors.bg, fontFamily: typography.displayBold, fontSize: 17, letterSpacing: 0.2 },
  cancelButton: { paddingVertical: 10, alignItems: 'center' },
  cancelButtonText: { color: colors.textSecondary, fontWeight: '700' },
});
