import { useState } from 'react';
import { Modal, Pressable, StyleSheet, Text, View } from 'react-native';
import Ionicons from '@expo/vector-icons/Ionicons';

import { useAppState } from '@/src/state/AppStateContext';
import { colors, radii, spacing } from '@/src/theme/colors';
import { typography } from '@/src/theme/typography';
import { AnimatedButton } from '@/src/components/AnimatedButton';

/** Convite por email exige aceite explícito — dono/diretoria digitar seu
 *  email não te bota na pelada sozinho (achado 2026-08-20). Mostra um
 *  convite de cada vez; o próximo aparece assim que este for resolvido. */
export function PendingInviteGate() {
  const { pendingInvites, acceptInvite, declineInvite } = useAppState();
  const [busy, setBusy] = useState<'accept' | 'decline' | null>(null);
  const [error, setError] = useState<string | null>(null);

  const invite = pendingInvites[0];
  if (!invite) return null;

  async function handleAccept() {
    if (busy) return;
    setBusy('accept');
    setError(null);
    const err = await acceptInvite(invite.id);
    setBusy(null);
    if (err) setError(err);
  }

  async function handleDecline() {
    if (busy) return;
    setBusy('decline');
    setError(null);
    const err = await declineInvite(invite.id);
    setBusy(null);
    if (err) setError(err);
  }

  return (
    <Modal visible transparent animationType="fade" onRequestClose={() => {}}>
      <View style={styles.scrim}>
        <View style={styles.card}>
          <Ionicons name="football" size={34} color={colors.primary} />
          <Text accessibilityRole="header" style={styles.title}>Você foi convidado</Text>
          <Text style={styles.subtitle}>
            Te chamaram pra entrar na pelada <Text style={styles.peladaName}>{invite.peladaName}</Text>. Quer entrar?
          </Text>
          {error && <Text style={styles.error}>{error}</Text>}
          <AnimatedButton
            label={busy === 'accept' ? 'Entrando...' : 'Aceitar e entrar'}
            loading={busy === 'accept'}
            disabled={!!busy}
            onPress={handleAccept}
            style={{ marginTop: spacing.md }}
          />
          <Pressable accessibilityRole="button" disabled={!!busy} onPress={handleDecline} style={styles.decline} hitSlop={8}>
            <Text style={styles.declineText}>{busy === 'decline' ? 'Recusando...' : 'Recusar'}</Text>
          </Pressable>
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  scrim: { flex: 1, justifyContent: 'center', padding: 22, backgroundColor: 'rgba(0, 10, 23, 0.94)' },
  card: { maxWidth: 440, width: '100%', alignSelf: 'center', backgroundColor: colors.surface, borderColor: colors.borderStrong, borderWidth: 1, borderRadius: radii.lg, padding: spacing.lg, alignItems: 'center' },
  title: { color: colors.textPrimary, fontFamily: typography.displayBold, fontSize: 26, marginTop: spacing.sm, textAlign: 'center' },
  subtitle: { color: colors.textSecondary, lineHeight: 20, marginTop: spacing.sm, textAlign: 'center' },
  peladaName: { color: colors.textPrimary, fontWeight: '800' },
  error: { color: colors.danger, lineHeight: 19, marginTop: spacing.md, textAlign: 'center' },
  decline: { alignItems: 'center', paddingTop: spacing.md },
  declineText: { color: colors.textMuted, fontWeight: '800' },
});
