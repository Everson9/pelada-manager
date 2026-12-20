import { useState } from 'react';
import { ActivityIndicator, Modal, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import Ionicons from '@expo/vector-icons/Ionicons';
import { POSICAO_OPTIONS, type Posicao } from '@/src/state/ProfileContext';
import { colors, radii, spacing } from '@/src/theme/colors';
import { fontSizes, typography } from '@/src/theme/typography';

interface AddGuestModalProps {
  visible: boolean;
  remaining: number;
  /** Only diretoria can rate/tag a player — a regular member adding a guest
   *  stops after the name step, same as before this wizard existed. */
  canManage: boolean;
  onClose: () => void;
  onConfirm: (name: string) => Promise<{ memberId: string | null; error: string | null }>;
  /** Ausente quando a pelada não é Pro: a Classificação técnica é do plano
   *  pago, então o passo das estrelas é pulado em vez de oferecer uma nota
   *  que o servidor vai recusar. */
  onSetStars?: (memberId: string, stars: number) => Promise<string | null>;
  onSetPosicao: (memberId: string, posicao: Posicao | null) => Promise<string | null>;
}

type Step = 'name' | 'stars' | 'posicao';

/** Lets any member bring a guest into the current round — just a name, no
 *  account. The guest joins the diarista queue exactly like anyone else.
 *  For diretoria, offers two optional follow-up steps (stars, posição) so
 *  the guest is ready for a balanced sorteio without a separate trip to
 *  /classificacao — a regular member can't do either (organizer-only), so
 *  they never see these steps. */
export function AddGuestModal({ visible, remaining, canManage, onClose, onConfirm, onSetStars, onSetPosicao }: AddGuestModalProps) {
  const [step, setStep] = useState<Step>('name');
  const [name, setName] = useState('');
  const [newMemberId, setNewMemberId] = useState<string | null>(null);
  const [newMemberName, setNewMemberName] = useState('');
  const [stars, setStars] = useState(0);
  const [posicao, setPosicao] = useState<Posicao | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  function reset() {
    setStep('name');
    setName('');
    setNewMemberId(null);
    setNewMemberName('');
    setStars(0);
    setPosicao(null);
    setSaving(false);
    setError(null);
  }

  function handleClose() {
    reset();
    onClose();
  }

  async function handleConfirmName() {
    const trimmed = name.trim();
    if (!trimmed) {
      setError('Diga o nome do convidado.');
      return;
    }
    setSaving(true);
    setError(null);
    const { memberId, error: err } = await onConfirm(trimmed);
    setSaving(false);
    if (err || !memberId) {
      setError(err ?? 'Não foi possível convidar agora.');
      return;
    }
    if (!canManage) {
      reset();
      onClose();
      return;
    }
    setNewMemberId(memberId);
    setNewMemberName(trimmed);
    setStep(onSetStars ? 'stars' : 'posicao');
  }

  async function handlePickStars(n: number) {
    if (!newMemberId || saving || !onSetStars) return;
    setSaving(true);
    // A marcação só entra na tela DEPOIS que a gravação passa. Marcando antes,
    // a recusa aparecia embaixo das estrelas já pintadas — a tela dizendo duas
    // coisas contrárias ao mesmo tempo.
    const err = await onSetStars(newMemberId, n);
    setSaving(false);
    if (err) {
      setError(err);
      return;
    }
    setStars(n);
  }

  async function handlePickPosicao(p: Posicao) {
    if (!newMemberId || saving) return;
    setSaving(true);
    const next = posicao === p ? null : p;
    const err = await onSetPosicao(newMemberId, next);
    setSaving(false);
    if (err) {
      setError(err);
      return;
    }
    setPosicao(next);
  }

  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={handleClose}>
      <Pressable accessibilityRole="button" style={styles.backdrop} onPress={handleClose}>
        <Pressable accessibilityRole="button" style={styles.card} onPress={(e) => e.stopPropagation()}>
          {step === 'name' && (
            <>
              <Text accessibilityRole="header" style={styles.title}>Convidar alguém</Text>
              <Text style={styles.subtitle}>
                Entra na fila como diarista comum. Você ainda pode trazer {remaining}{' '}
                {remaining === 1 ? 'convidado' : 'convidados'} nesta rodada.
              </Text>
              <TextInput
                style={styles.input}
                value={name}
                onChangeText={setName}
                placeholder="Nome do convidado"
                placeholderTextColor={colors.textMuted}
                autoFocus
              />
              {error && <Text style={styles.error}>{error}</Text>}
              <Pressable accessibilityRole="button" style={styles.confirmButton} onPress={handleConfirmName} disabled={saving}>
                {saving ? <ActivityIndicator size="small" color={colors.bg} /> : <Text style={styles.confirmButtonText}>Convidar</Text>}
              </Pressable>
              <Pressable accessibilityRole="button" style={styles.cancelButton} onPress={handleClose}>
                <Text style={styles.cancelButtonText}>Cancelar</Text>
              </Pressable>
            </>
          )}

          {step === 'stars' && (
            <>
              <Text accessibilityRole="header" style={styles.title}>{newMemberName} entrou</Text>
              <Text style={styles.subtitle}>
                Dá pra classificar agora (opcional) — só equilibra o sorteio, dá pra ajustar depois em Classificação.
              </Text>
              <View style={styles.starsRow}>
                {Array.from({ length: 5 }, (_, i) => (
                  <Pressable accessibilityRole="button" accessibilityLabel={`Classificar ${newMemberName} com ${i + 1} de 5 estrelas`} key={i} disabled={saving} onPress={() => handlePickStars(i + 1)} hitSlop={4}>
                    <Ionicons name={i < stars ? 'star' : 'star-outline'} size={22} color={colors.gold} />
                  </Pressable>
                ))}
              </View>
              {error && <Text style={styles.error}>{error}</Text>}
              <Pressable accessibilityRole="button" style={styles.confirmButton} onPress={() => setStep('posicao')} disabled={saving}>
                <Text style={styles.confirmButtonText}>Próximo</Text>
              </Pressable>
              <Pressable accessibilityRole="button" style={styles.cancelButton} onPress={handleClose}>
                <Text style={styles.cancelButtonText}>Pular e fechar</Text>
              </Pressable>
            </>
          )}

          {step === 'posicao' && (
            <>
              <Text accessibilityRole="header" style={styles.title}>Posição de {newMemberName}</Text>
              <Text style={styles.subtitle}>Opcional — só &quot;Goleiro&quot; muda o sorteio, o resto é só pra mostrar na lista.</Text>
              <View style={styles.posicaoRow}>
                {POSICAO_OPTIONS.map((opt) => {
                  const active = posicao === opt.key;
                  return (
                    <Pressable accessibilityRole="button"
                      key={opt.key}
                      disabled={saving}
                      onPress={() => handlePickPosicao(opt.key)}
                      style={[styles.posicaoChip, active && styles.posicaoChipActive]}
                    >
                      <Text style={[styles.posicaoChipText, active && styles.posicaoChipTextActive]}>{opt.label}</Text>
                    </Pressable>
                  );
                })}
              </View>
              {error && <Text style={styles.error}>{error}</Text>}
              <Pressable accessibilityRole="button" style={styles.confirmButton} onPress={handleClose} disabled={saving}>
                <Text style={styles.confirmButtonText}>Concluir</Text>
              </Pressable>
            </>
          )}
        </Pressable>
      </Pressable>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: { flex: 1, backgroundColor: colors.overlay, justifyContent: 'center', padding: spacing.xl },
  card: {
    backgroundColor: colors.surface,
    borderRadius: radii.lg,
    padding: spacing.lg,
    gap: 10,
    borderWidth: 1,
    borderColor: colors.borderStrong,
  },
  title: { color: colors.textPrimary, fontFamily: typography.display, fontSize: fontSizes.title, letterSpacing: 0.15 },
  subtitle: { color: colors.textSecondary, fontSize: fontSizes.label, lineHeight: 18 },
  input: {
    backgroundColor: colors.bg,
    borderRadius: radii.md,
    paddingHorizontal: 14,
    paddingVertical: 12,
    fontSize: fontSizes.body,
    color: colors.textPrimary,
    borderWidth: 1,
    borderColor: colors.border,
  },
  error: { color: colors.danger, fontSize: fontSizes.label },
  confirmButton: {
    backgroundColor: colors.primary,
    borderRadius: radii.md,
    paddingVertical: 13,
    alignItems: 'center',
    marginTop: spacing.sm,
  },
  confirmButtonText: { color: colors.bg, fontWeight: '800', fontSize: fontSizes.body },
  cancelButton: { paddingVertical: 10, alignItems: 'center' },
  cancelButtonText: { color: colors.textMuted, fontWeight: '700' },
  starsRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, justifyContent: 'center', marginVertical: spacing.sm },
  posicaoRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginVertical: spacing.sm },
  posicaoChip: { paddingHorizontal: 12, paddingVertical: 8, borderRadius: radii.pill, borderWidth: 1, borderColor: colors.border },
  posicaoChipActive: { backgroundColor: colors.primary, borderColor: colors.primary },
  posicaoChipText: { color: colors.textSecondary, fontSize: fontSizes.label, fontWeight: '700' },
  posicaoChipTextActive: { color: colors.bg },
});
