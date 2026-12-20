import { useEffect, useState } from 'react';
import { Modal, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import Ionicons from '@expo/vector-icons/Ionicons';

import { Avatar } from '@/src/components/Avatar';
import { MemberProfileModal } from '@/src/components/MemberProfileModal';
import { supabase } from '@/src/lib/supabase';
import { colors, radii, spacing } from '@/src/theme/colors';
import { insetBarraInferior } from '@/src/theme/insets';
import type { Member } from '@/src/state/types';
import { fontSizes } from '@/src/theme/typography';

interface AllMembersModalProps {
  visible: boolean;
  members: Member[];
  peladaId: string;
  ownerId?: string;
  onClose: () => void;
  /** Opens MemberActionsModal (status/tier) — only ever passed for canManage. */
  onManageMember?: (memberId: string) => void;
  onRemoveMember?: (member: Member) => void;
}

function roleLabel(m: Member, ownerId: string | undefined, organizerIds: string[]): string | null {
  if (!m.userId) return null;
  if (m.userId === ownerId) return 'dono';
  if (organizerIds.includes(m.userId)) return 'diretoria';
  return 'membro';
}

/** Full pelada roster in a scrollable sheet — avatar + name + cargo + career
 *  stats. Tapping a row opens a read-only profile detail (MemberProfileModal);
 *  managing status/tier from there is a secondary action inside it. */
export function AllMembersModal({ visible, members, peladaId, ownerId, onClose, onManageMember, onRemoveMember }: AllMembersModalProps) {
  const [organizerIds, setOrganizerIds] = useState<string[]>([]);
  const [profileMemberId, setProfileMemberId] = useState<string | null>(null);
  const sorted = [...members].sort((a, b) => a.name.localeCompare(b.name, 'pt-BR'));

  useEffect(() => {
    if (!visible) return;
    supabase
      .from('pelada_organizers')
      .select('user_id')
      .eq('pelada_id', peladaId)
      .then(({ data }) => setOrganizerIds((data ?? []).map((o) => o.user_id)));
  }, [visible, peladaId]);

  const profileMember = profileMemberId ? members.find((m) => m.id === profileMemberId) ?? null : null;

  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose}>
      <View style={styles.backdrop}>
        <View style={styles.sheet}>
          <View style={styles.handle} />
          <View style={styles.headerRow}>
            <Text accessibilityRole="header" style={styles.title}>Membros da pelada ({members.length})</Text>
            <Pressable accessibilityRole="button" accessibilityLabel="Fechar" onPress={onClose} hitSlop={10}>
              <Ionicons name="close" size={22} color={colors.textSecondary} />
            </Pressable>
          </View>

          <ScrollView
            style={styles.scroll}
            contentContainerStyle={{ paddingBottom: spacing.xl }}
            showsVerticalScrollIndicator={false}
          >
            {sorted.length === 0 ? (
              <Text style={styles.empty}>Nenhum membro ainda.</Text>
            ) : (
              sorted.map((m) => {
                const s = m.stats;
                const hasStats = s && (s.gols || s.assistencias || s.faltas || s.desarmes || s.defesasDificeis);
                const role = roleLabel(m, ownerId, organizerIds);
                return (
                  <Pressable accessibilityRole="button"
                    key={m.id}
                    style={({ pressed }) => [styles.row, pressed && styles.rowPressed]}
                    onPress={() => setProfileMemberId(m.id)}
                  >
                    <Avatar name={m.name} size={40} uri={m.fotoUrl} />
                    <View style={styles.nameCol}>
                      <Text style={styles.name} numberOfLines={1}>
                        {m.name}
                      </Text>
                      {role && (
                        <Text style={[styles.roleText, role === 'dono' && styles.roleTextOwner]}>
                          {role}
                        </Text>
                      )}
                    </View>
                    {hasStats && (
                      <View style={styles.statsRow}>
                        <Stat icon="football" value={s!.gols} />
                        <Stat icon="locate-outline" value={s!.assistencias} />
                        <Stat icon="shield-outline" value={s!.desarmes} />
                        <Stat icon="hand-left-outline" value={s!.defesasDificeis} />
                        <Stat icon="square" value={s!.faltas} color={colors.warning} />
                      </View>
                    )}
                  </Pressable>
                );
              })
            )}
          </ScrollView>
        </View>
      </View>

      <MemberProfileModal
        visible={!!profileMember}
        member={profileMember}
        role={profileMember ? roleLabel(profileMember, ownerId, organizerIds) : null}
        onClose={() => setProfileMemberId(null)}
        onManage={
          onManageMember
            ? () => {
                const id = profileMemberId;
                setProfileMemberId(null);
                if (id) onManageMember(id);
              }
            : undefined
        }
        onRemove={
          onRemoveMember && profileMember && profileMember.userId !== ownerId
            ? () => {
                setProfileMemberId(null);
                onRemoveMember(profileMember);
              }
            : undefined
        }
      />
    </Modal>
  );
}

function Stat({
  icon,
  value,
  color = colors.textSecondary,
}: {
  icon: keyof typeof Ionicons.glyphMap;
  value: number;
  color?: string;
}) {
  return (
    <View style={styles.stat}>
      <Ionicons name={icon} size={12} color={color} />
      <Text style={[styles.statText, { color }]}>{value}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  backdrop: { flex: 1, backgroundColor: colors.overlay, justifyContent: 'flex-end' },
  sheet: {
    backgroundColor: colors.surface,
    borderTopLeftRadius: radii.lg,
    borderTopRightRadius: radii.lg,
    paddingHorizontal: spacing.lg,
    paddingTop: spacing.sm,
    paddingBottom: spacing.md + insetBarraInferior,
    maxHeight: '82%',
    borderTopWidth: 1,
    borderColor: colors.border,
  },
  handle: {
    alignSelf: 'center',
    width: 40,
    height: 4,
    borderRadius: 2,
    backgroundColor: colors.border,
    marginBottom: spacing.md,
  },
  headerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: spacing.sm,
  },
  title: { color: colors.textPrimary, fontSize: 17, fontWeight: '800' },
  scroll: { flexGrow: 0 },
  empty: { color: colors.textMuted, fontSize: 14, paddingVertical: spacing.lg, textAlign: 'center' },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    paddingVertical: 10,
    borderBottomWidth: 1,
    borderBottomColor: colors.border,
  },
  rowPressed: { backgroundColor: colors.surfaceRaised },
  nameCol: { flex: 1, minWidth: 0 },
  name: { color: colors.textPrimary, fontSize: fontSizes.body, fontWeight: '600' },
  roleText: { color: colors.textSecondary, fontSize: fontSizes.overline, fontWeight: '700', textTransform: 'uppercase' },
  roleTextOwner: { color: colors.gold },
  statsRow: { flexDirection: 'row', gap: spacing.sm, flexShrink: 0 },
  stat: { flexDirection: 'row', alignItems: 'center', gap: 3 },
  statText: { fontSize: 12, fontWeight: '700' },
});
