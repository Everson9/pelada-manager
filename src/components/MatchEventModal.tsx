import { useEffect, useState } from 'react';
import { Modal, Pressable, StyleSheet, Text, View } from 'react-native';
import Ionicons from '@expo/vector-icons/Ionicons';
import { AnimatedButton } from './AnimatedButton';
import { colors, radii, spacing } from '@/src/theme/colors';
import { fontSizes } from '@/src/theme/typography';

interface Teammate {
  memberId: string;
  name: string;
}

interface MatchEventModalProps {
  visible: boolean;
  playerName: string;
  teammates: Teammate[];
  onLogGoal: () => void;
  onLogFalta: () => void;
  onLogDesarme: () => void;
  onLogDefesaDificil: () => void;
  onLogDefesa: () => void;
  onLogDrible: () => void;
  onLogAssist: (memberId: string) => void;
  /** Closes this modal and hands off to the shared SubstituteModal. */
  onRequestSubstitute: () => void;
  onClose: () => void;
}

type Step = 'action' | 'ask-assist' | 'pick-assist';

export function MatchEventModal({
  visible,
  playerName,
  teammates,
  onLogGoal,
  onLogFalta,
  onLogDesarme,
  onLogDefesaDificil,
  onLogDefesa,
  onLogDrible,
  onLogAssist,
  onRequestSubstitute,
  onClose,
}: MatchEventModalProps) {
  const [step, setStep] = useState<Step>('action');

  useEffect(() => {
    if (visible) setStep('action');
  }, [visible, playerName]);

  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onClose}>
      <Pressable accessibilityRole="button" style={styles.backdrop} onPress={onClose}>
        <Pressable accessibilityRole="button" style={styles.card} onPress={(e) => e.stopPropagation()}>
          {step === 'action' && (
            <>
              <View style={styles.titleRow}>
                <Ionicons name="person-circle-outline" size={20} color={colors.primary} />
                <Text accessibilityRole="header" style={styles.title}>{playerName}</Text>
              </View>
              <AnimatedButton
                label="Marcou Gol"
                onPress={() => {
                  onLogGoal();
                  setStep('ask-assist');
                }}
              />
              <AnimatedButton
                label="Desarme"
                variant="secondary"
                onPress={() => {
                  onLogDesarme();
                  onClose();
                }}
              />
              <AnimatedButton
                label="Defesa difícil"
                variant="secondary"
                onPress={() => {
                  onLogDefesaDificil();
                  onClose();
                }}
              />
              <AnimatedButton
                label="Defesa"
                variant="secondary"
                onPress={() => {
                  onLogDefesa();
                  onClose();
                }}
              />
              <AnimatedButton
                label="Drible"
                variant="secondary"
                onPress={() => {
                  onLogDrible();
                  onClose();
                }}
              />
              <AnimatedButton
                label="Falta"
                variant="secondary"
                textStyle={{ color: colors.warning }}
                onPress={() => {
                  onLogFalta();
                  onClose();
                }}
              />
              <AnimatedButton
                label="Substituição"
                variant="secondary"
                textStyle={{ color: colors.textSecondary }}
                onPress={onRequestSubstitute}
              />
              <Pressable accessibilityRole="button" style={styles.cancelButton} onPress={onClose}>
                <Text style={styles.cancelButtonText}>Cancelar</Text>
              </Pressable>
            </>
          )}

          {step === 'ask-assist' && (
            <>
              <View style={styles.titleRow}>
                <Ionicons name="football" size={20} color={colors.primary} />
                <Text accessibilityRole="header" style={styles.title}>Gol de {playerName}! Teve assistência?</Text>
              </View>
              <View style={styles.row}>
                <AnimatedButton
                  label="Sim"
                  variant="secondary"
                  onPress={() => setStep('pick-assist')}
                  style={{ flex: 1 }}
                />
                <AnimatedButton label="Não" variant="secondary" onPress={onClose} style={{ flex: 1 }} />
              </View>
            </>
          )}

          {step === 'pick-assist' && (
            <>
              <View style={styles.titleRow}>
                <Ionicons name="locate-outline" size={20} color={colors.primary} />
                <Text accessibilityRole="header" style={styles.title}>Quem deu a assistência?</Text>
              </View>
              {teammates.length === 0 ? (
                <Text style={styles.emptyText}>Ninguém mais em quadra.</Text>
              ) : (
                teammates.map((t) => (
                  <AnimatedButton
                    key={t.memberId}
                    label={t.name}
                    variant="secondary"
                    onPress={() => {
                      onLogAssist(t.memberId);
                      onClose();
                    }}
                  />
                ))
              )}
              <Pressable accessibilityRole="button" style={styles.cancelButton} onPress={onClose}>
                <Text style={styles.cancelButtonText}>Fechar</Text>
              </Pressable>
            </>
          )}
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
    padding: spacing.xl,
    gap: spacing.sm,
    borderWidth: 1,
    borderColor: colors.border,
  },
  titleRow: { flexDirection: 'row', alignItems: 'center', gap: 8, marginBottom: 6 },
  title: { color: colors.textPrimary, fontSize: 17, fontWeight: '800', flexShrink: 1 },
  row: { flexDirection: 'row', gap: 8 },
  cancelButton: { paddingVertical: 10, alignItems: 'center' },
  cancelButtonText: { color: colors.textSecondary },
  emptyText: { color: colors.textMuted, fontSize: fontSizes.label, textAlign: 'center', paddingVertical: 8 },
});
