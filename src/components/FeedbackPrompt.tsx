import { useState } from 'react';
import { KeyboardAvoidingView, Modal, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';

import { AnimatedButton } from '@/src/components/AnimatedButton';
import type { FeedbackFeatureKey } from '@/src/lib/feedbackPrompt';
import { colors, radii, spacing } from '@/src/theme/colors';
import { TECLADO_EM_MODAL } from '@/src/lib/tecladoEmModal';
import { insetBarraInferior } from '@/src/theme/insets';
import { fontSizes, typography } from '@/src/theme/typography';

/** O texto que ancora a pergunta num evento concreto. Pergunta genérica ("o
 *  que você achou do app?") produz resposta inútil — é o princípio de desenho
 *  da spec. */
const QUESTIONS: Record<FeedbackFeatureKey, string> = {
  rodada_encerrada: 'A última rodada correu bem no app?',
  times_automaticos: 'A distribuição automática montou times equilibrados?',
  primeira_pelada: 'Foi fácil criar sua pelada?',
  espontaneo: 'O que você acha do Pelada Manager?',
};

export type FeedbackAnswer = { sentiment: 'positivo' | 'negativo'; comment: string | null };

export function FeedbackPrompt({ featureKey, onAnswer, onDismiss, onOptOut }: {
  featureKey: FeedbackFeatureKey;
  onAnswer: (answer: FeedbackAnswer) => void;
  onDismiss: () => void;
  onOptOut: () => void;
}) {
  const [sentiment, setSentiment] = useState<'positivo' | 'negativo' | null>(null);
  const [comment, setComment] = useState('');

  function submit(chosen: 'positivo' | 'negativo') {
    onAnswer({ sentiment: chosen, comment: comment.trim() || null });
  }

  return (
    <Modal visible transparent animationType="slide" onRequestClose={onDismiss}>
      <KeyboardAvoidingView style={styles.scrim} behavior={TECLADO_EM_MODAL}>
        <ScrollView contentContainerStyle={styles.scrollContent} keyboardShouldPersistTaps="handled">
          <View style={styles.card}>
            <Text style={styles.eyebrow}>SUA OPINIÃO</Text>
            <Text accessibilityRole="header" style={styles.title}>{QUESTIONS[featureKey]}</Text>

            <View style={styles.choices}>
              <Choice label="👍  Foi bem" active={sentiment === 'positivo'} onPress={() => setSentiment('positivo')} />
              <Choice label="👎  Deu problema" active={sentiment === 'negativo'} onPress={() => setSentiment('negativo')} />
            </View>

            {/* O texto só aparece depois da escolha: um toque já é uma resposta
                completa (FDBK-01 pede resposta binária que caiba num toque), e
                mostrar um campo vazio de cara faz parecer que dá trabalho. */}
            {sentiment && (
              <>
                <TextInput
                  style={styles.input}
                  value={comment}
                  onChangeText={setComment}
                  placeholder="Quer contar mais? (opcional)"
                  placeholderTextColor={colors.textMuted}
                  multiline
                  maxLength={2000}
                />
                <AnimatedButton label="Enviar" onPress={() => submit(sentiment)} style={{ marginTop: spacing.sm }} />
              </>
            )}

            <Pressable accessibilityRole="button" onPress={onDismiss} style={styles.secondary}>
              <Text style={styles.secondaryText}>Agora não</Text>
            </Pressable>
            <Pressable accessibilityRole="button" onPress={onOptOut} style={styles.optOut}>
              <Text style={styles.optOutText}>Não quero receber esse tipo de pergunta</Text>
            </Pressable>
          </View>
        </ScrollView>
      </KeyboardAvoidingView>
    </Modal>
  );
}

function Choice({ label, active, onPress }: { label: string; active: boolean; onPress: () => void }) {
  return (
    <Pressable accessibilityRole="button" accessibilityState={{ selected: active }} onPress={onPress} style={[styles.choice, active && styles.choiceActive]}>
      <Text style={[styles.choiceText, active && styles.choiceTextActive]}>{label}</Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  scrim: { flex: 1, backgroundColor: 'rgba(0, 10, 23, 0.82)' },
  scrollContent: { flexGrow: 1, justifyContent: 'flex-end', padding: 18, paddingBottom: 18 + insetBarraInferior },
  card: { maxWidth: 470, width: '100%', alignSelf: 'center', backgroundColor: colors.surface, borderColor: colors.borderStrong, borderWidth: 1, borderRadius: radii.lg, padding: spacing.lg },
  eyebrow: { color: colors.primary, fontWeight: '900', fontSize: fontSizes.caption, letterSpacing: 1 },
  title: { color: colors.textPrimary, fontFamily: typography.displayBold, fontSize: 22, lineHeight: 27, marginTop: 6 },
  choices: { flexDirection: 'row', gap: spacing.sm, marginTop: spacing.md },
  choice: { flex: 1, alignItems: 'center', backgroundColor: colors.surfaceRaised, borderColor: colors.border, borderWidth: 1, borderRadius: radii.md, paddingVertical: spacing.md },
  choiceActive: { backgroundColor: colors.primaryMuted, borderColor: colors.primary },
  choiceText: { color: colors.textSecondary, fontSize: 14, fontWeight: '800' },
  choiceTextActive: { color: colors.primary },
  input: { color: colors.textPrimary, backgroundColor: colors.bg, borderColor: colors.borderStrong, borderWidth: 1, borderRadius: radii.md, marginTop: spacing.md, minHeight: 74, paddingHorizontal: spacing.md, paddingVertical: 11, textAlignVertical: 'top' },
  secondary: { alignItems: 'center', paddingTop: spacing.md },
  secondaryText: { color: colors.textSecondary, fontSize: fontSizes.label, fontWeight: '800' },
  optOut: { alignItems: 'center', paddingTop: spacing.sm },
  optOutText: { color: colors.textMuted, fontSize: fontSizes.caption, textAlign: 'center', textDecorationLine: 'underline' },
});
