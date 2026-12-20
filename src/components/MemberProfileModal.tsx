import { useEffect, useState } from 'react';
import { ActivityIndicator, Modal, Pressable, ScrollView, StyleSheet, Text, View, useWindowDimensions } from 'react-native';
import Ionicons from '@expo/vector-icons/Ionicons';

import { PlayerCard } from '@/src/components/PlayerCard';
import { buildPlayerProgress } from '@/src/lib/playerProgress';
import { supabase } from '@/src/lib/supabase';
import { useAppState } from '@/src/state/AppStateContext';
import { colors, radii, spacing } from '@/src/theme/colors';
import type { Member } from '@/src/state/types';
import { fontSizes } from '@/src/theme/typography';

const POSICAO_LABELS: Record<string, string> = {
  goleiro: 'Goleiro',
  lateral: 'Lateral',
  zagueiro: 'Zagueiro',
  meia: 'Meia',
  atacante: 'Atacante',
  gandula: 'Gandula',
};

interface ProfileDetail {
  fullName: string | null;
  posicao: string | null;
  posicao2: string | null;
  posicaoOutroLabel: string | null;
}

function posicaoLabel(key: string | null, outroLabel: string | null): string | null {
  if (!key) return null;
  if (key === 'outro') return outroLabel || 'Outro';
  return POSICAO_LABELS[key] ?? key;
}

interface MemberProfileModalProps {
  visible: boolean;
  member: Member | null;
  /** 'dono' / 'diretoria' / 'membro' — null when the member has no linked account. */
  role: string | null;
  onClose: () => void;
  /** Only passed for dono/diretoria — opens MemberActionsModal (status/tier). */
  onManage?: () => void;
  onRemove?: () => void;
}

/** Read-only profile detail — avatar, cargo, posições, stats de carreira.
 *  Opened by tapping a row in AllMembersModal; "Alterar status" (when
 *  canManage) hands off to the existing MemberActionsModal. */
export function MemberProfileModal({ visible, member, role, onClose, onManage, onRemove }: MemberProfileModalProps) {
  const { state } = useAppState();
  const [detail, setDetail] = useState<ProfileDetail | null>(null);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    if (!visible || !member?.userId) {
      setDetail(null);
      return;
    }
    let cancelled = false;
    setLoading(true);
    supabase
      .from('profiles')
      .select('full_name, posicao, posicao2, posicao_outro_label')
      .eq('id', member.userId)
      .maybeSingle()
      .then(({ data }) => {
        if (cancelled) return;
        setDetail({
          fullName: (data?.full_name as string) ?? null,
          posicao: (data?.posicao as string) ?? null,
          posicao2: (data?.posicao2 as string) ?? null,
          posicaoOutroLabel: (data?.posicao_outro_label as string) ?? null,
        });
        setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [visible, member?.userId]);

  const { height: windowHeight } = useWindowDimensions();

  if (!member) return null;

  // Real name is only shown to whoever can manage members (dono/diretoria —
  // same signal AllMembersModal already uses to decide whether to pass
  // onManageMember at all), and only when it actually differs from the
  // apelido shown as the title — otherwise it's a useless duplicate line.
  const showFullName = !!onManage && !!detail?.fullName && detail.fullName.trim() !== member.name.trim();
  const progress = buildPlayerProgress(member, state.history, state.voteAverages);
  const equippedPeladaCrest = member.cartaBrasaoPeladaId === member.peladaId
    ? state.peladas.find((pelada) => pelada.id === member.peladaId)?.crestUrl
    : null;
  // Card itself already shows the same numbers on its own panel — shrunk to
  // fit short screens below (see cardWidth), which keeps them readable
  // without a second, duplicate stats block eating extra scroll height.
  const cardWidth = Math.min(320, Math.max(220, windowHeight * 0.42));
  const posicoes = detail
    ? [posicaoLabel(detail.posicao, detail.posicaoOutroLabel), posicaoLabel(detail.posicao2, detail.posicaoOutroLabel)].filter(
        (p): p is string => !!p
      )
    : [];

  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onClose}>
      <Pressable accessibilityRole="button" style={styles.backdrop} onPress={onClose}>
        <Pressable accessibilityRole="button" style={[styles.card, { maxHeight: windowHeight * 0.9 }]} onPress={(e) => e.stopPropagation()}>
          <Pressable accessibilityRole="button" accessibilityLabel="Fechar" style={styles.closeBtn} onPress={onClose} hitSlop={10}>
            <Ionicons name="close" size={20} color={colors.textSecondary} />
          </Pressable>

          <ScrollView
            style={styles.scrollView}
            contentContainerStyle={styles.scrollContent}
            showsVerticalScrollIndicator={false}
          >
            <View style={styles.header}>
              <Text style={styles.name}>{member.name}</Text>
              {role && (
                <View style={[styles.roleBadge, role === 'dono' && styles.roleBadgeOwner]}>
                  <Text style={[styles.roleBadgeText, role === 'dono' && styles.roleBadgeTextOwner]}>{role}</Text>
                </View>
              )}
            </View>

            <View style={[styles.playerCardWrap, { maxWidth: cardWidth }]}>
              <PlayerCard
                name={member.name}
                progress={progress}
                photoCutoutUrl={member.fotoCartaUrl}
              cosmetic={member.cartaCosmetico}
              visualLevel={member.cartaVisualLevel}
              peladaCrestUrl={equippedPeladaCrest}
              />
            </View>

            {loading ? (
              <ActivityIndicator size="small" color={colors.primary} style={{ marginVertical: spacing.md }} />
            ) : (
              posicoes.length > 0 && (
                <View style={styles.posicaoRow}>
                  {posicoes.map((p) => (
                    <View key={p} style={styles.posicaoChip}>
                      <Text style={styles.posicaoChipText}>{p}</Text>
                    </View>
                  ))}
                </View>
              )
            )}

            {showFullName && <Text style={styles.fullName}>Nome real: {detail!.fullName}</Text>}
          </ScrollView>

          {(onManage || (onRemove && role !== 'dono')) && (
            <View style={styles.footer}>
              {onManage && (
                <Pressable accessibilityRole="button" style={styles.manageBtn} onPress={onManage}>
                  <Ionicons name="create-outline" size={16} color={colors.primary} />
                  <Text style={styles.manageBtnText}>Gerenciar status e tipo de vaga</Text>
                </Pressable>
              )}
              {onRemove && role !== 'dono' && (
                <Pressable accessibilityRole="button" style={styles.removeBtn} onPress={onRemove}>
                  <Ionicons name="person-remove-outline" size={16} color={colors.danger} />
                  <Text style={styles.removeBtnText}>Remover da pelada</Text>
                </Pressable>
              )}
            </View>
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
    borderWidth: 1,
    borderColor: colors.borderStrong,
    width: '100%',
    maxWidth: 540,
    alignSelf: 'center',
    overflow: 'hidden',
  },
  // ScrollView defaults to flexShrink: 0. Inside a max-height card that makes
  // its content overflow and be clipped on Android instead of becoming
  // scrollable when the player card is taller than the viewport.
  scrollView: { flexShrink: 1 },
  scrollContent: { padding: spacing.lg },
  // Fixed footer outside the ScrollView: on some Android devices the card can
  // exceed the viewport and the scroll gesture doesn't reliably reach the
  // bottom (conflicts with the OS's edge gesture nav), stranding these
  // buttons. Pinning them outside the scroll makes them always reachable.
  footer: {
    padding: spacing.lg,
    paddingTop: spacing.sm,
    borderTopWidth: 1,
    borderTopColor: colors.borderStrong,
  },
  closeBtn: { position: 'absolute', top: spacing.md, right: spacing.md, zIndex: 1 },
  header: { alignItems: 'center', gap: 6, marginBottom: spacing.sm },
  name: { color: colors.textPrimary, fontSize: 19, fontWeight: '800', marginTop: 4 },
  fullName: { color: colors.textSecondary, fontSize: 12, textAlign: 'center', marginTop: spacing.sm },
  roleBadge: {
    backgroundColor: colors.surfaceRaised,
    borderRadius: radii.pill,
    paddingHorizontal: 12,
    paddingVertical: 3,
  },
  roleBadgeOwner: { backgroundColor: colors.goldMuted },
  roleBadgeText: { color: colors.textSecondary, fontSize: fontSizes.overline, fontWeight: '800', textTransform: 'uppercase' },
  roleBadgeTextOwner: { color: colors.gold },
  playerCardWrap: { width: '100%', maxWidth: 320, alignSelf: 'center', marginBottom: spacing.md },
  posicaoRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 6, justifyContent: 'center', marginBottom: spacing.md },
  posicaoChip: {
    backgroundColor: colors.primaryMuted,
    borderRadius: radii.pill,
    paddingHorizontal: 12,
    paddingVertical: 4,
  },
  posicaoChipText: { color: colors.primary, fontSize: 12, fontWeight: '700' },
  manageBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingVertical: 10,
    borderRadius: radii.md,
    backgroundColor: colors.primaryMuted,
  },
  manageBtnText: { color: colors.primary, fontWeight: '700', fontSize: fontSizes.label },
  removeBtn: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, marginTop: spacing.sm, paddingVertical: 10, borderRadius: radii.md, borderWidth: 1, borderColor: colors.danger, backgroundColor: 'rgba(239, 68, 68, 0.08)' },
  removeBtnText: { color: colors.danger, fontWeight: '700', fontSize: fontSizes.label },
});
