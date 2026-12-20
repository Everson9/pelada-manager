import { useCallback, useEffect, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { Redirect, router } from 'expo-router';
import { SafeAreaView } from 'react-native-safe-area-context';

import { useAuth } from '@/src/state/AuthContext';
import { useAppState } from '@/src/state/AppStateContext';
import { supabase } from '@/src/lib/supabase';
import { Avatar } from '@/src/components/Avatar';
import { IconButton } from '@/src/components/IconButton';
import { colors, radii, spacing } from '@/src/theme/colors';
import { usePullRefresh } from '@/src/components/usePullRefresh';
import { fontSizes } from '@/src/theme/typography';

export default function ManageScreenContent() {
  const pullRefresh = usePullRefresh();
  const { session, loaded: authLoaded } = useAuth();
  const { state, activePelada, roleFor } = useAppState();
  const [organizerIds, setOrganizerIds] = useState<string[]>([]);
  const [actionMsg, setActionMsg] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const refresh = useCallback(async () => {
    if (!activePelada) return;
    const { data: orgs } = await supabase
      .from('pelada_organizers')
      .select('user_id')
      .eq('pelada_id', activePelada.id);
    setOrganizerIds((orgs ?? []).map((o) => o.user_id));
  }, [activePelada]);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  if (authLoaded && !session) return <Redirect href="/login" />;
  if (!activePelada) return <Redirect href="/peladas" />;

  const role = roleFor(activePelada.id);
  const canManage = role === 'dono' || role === 'diretoria';
  if (!canManage) return <Redirect href="/roster" />;

  async function handlePromote(userId: string) {
    setBusy(true);
    setActionMsg(null);
    const { error } = await supabase
      .from('pelada_organizers')
      .insert({ pelada_id: activePelada!.id, user_id: userId });
    if (error) {
      setBusy(false);
      setActionMsg(`Não foi possível promover: ${error.message}`);
      return;
    }
    // Wait for the reload before re-enabling — re-enabling right after the
    // insert, before the list refreshes, let the promoted/demoted badge
    // flash back to the pre-change state for a beat.
    await refresh();
    setBusy(false);
  }

  async function handleDemote(userId: string) {
    setBusy(true);
    await supabase.from('pelada_organizers').delete().eq('pelada_id', activePelada!.id).eq('user_id', userId);
    await refresh();
    setBusy(false);
  }

  const memberAccounts = state.members
    .filter((m) => m.peladaId === activePelada.id && m.userId)
    .sort((a, b) => a.name.localeCompare(b.name, 'pt-BR'));

  const dono = memberAccounts.filter((m) => m.userId === activePelada.ownerId);
  const diretoria = memberAccounts.filter(
    (m) => m.userId !== activePelada.ownerId && organizerIds.includes(m.userId!)
  );
  const membros = memberAccounts.filter(
    (m) => m.userId !== activePelada.ownerId && !organizerIds.includes(m.userId!)
  );

  function renderRow(m: (typeof memberAccounts)[number], kind: 'dono' | 'diretoria' | 'membro') {
    return (
      <View key={m.id} style={styles.row}>
        <Avatar name={m.name} size={32} uri={m.fotoUrl} />
        <Text style={styles.rowText} numberOfLines={1}>
          {m.name}
        </Text>
        {kind === 'dono' && (
          <View style={styles.ownerBadge}>
            <Text style={styles.ownerBadgeText}>dono</Text>
          </View>
        )}
        {kind === 'diretoria' && (
          <Pressable accessibilityRole="button" style={styles.demoteBtn} onPress={() => handleDemote(m.userId!)} disabled={busy}>
            <Text style={styles.demoteText}>diretoria ✓</Text>
          </Pressable>
        )}
        {kind === 'membro' && (
          <Pressable accessibilityRole="button" style={styles.promoteBtn} onPress={() => handlePromote(m.userId!)} disabled={busy}>
            <Text style={styles.promoteText}>tornar diretoria</Text>
          </Pressable>
        )}
      </View>
    );
  }

  return (
    <SafeAreaView style={styles.container}>
      <View style={styles.headerRow}>
        <View style={{ flex: 1 }}>
          <Text accessibilityRole="header" style={styles.title}>Gerenciar</Text>
          <Text style={styles.subtitle} numberOfLines={1}>
            {activePelada.name}
          </Text>
        </View>
        <IconButton name="arrow-back-outline" onPress={() => (router.canGoBack() ? router.back() : router.push('/roster'))} />
      </View>

      <ScrollView refreshControl={pullRefresh}>
        <Text style={styles.sectionLabel}>Dono ({dono.length})</Text>
        {dono.map((m) => renderRow(m, 'dono'))}

        <Text style={styles.sectionLabel}>Diretoria ({diretoria.length})</Text>
        {diretoria.length === 0 ? (
          <Text style={styles.empty}>Ninguém promovido ainda.</Text>
        ) : (
          diretoria.map((m) => renderRow(m, 'diretoria'))
        )}

        <Text style={styles.sectionLabel}>Membros ({membros.length})</Text>
        {membros.length === 0 ? (
          <Text style={styles.empty}>Nenhum membro comum ainda.</Text>
        ) : (
          membros.map((m) => renderRow(m, 'membro'))
        )}

        {actionMsg && <Text style={styles.errorMsg}>{actionMsg}</Text>}
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: colors.bg, paddingHorizontal: spacing.lg },
  headerRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 4,
    paddingTop: spacing.md,
    paddingBottom: spacing.sm,
  },
  title: { fontSize: 20, fontWeight: '800', color: colors.textPrimary },
  subtitle: { fontSize: fontSizes.label, color: colors.textSecondary },
  sectionLabel: {
    color: colors.textSecondary,
    fontSize: 12,
    fontWeight: '700',
    textTransform: 'uppercase',
    marginTop: spacing.md,
    marginBottom: spacing.xs,
  },
  empty: { color: colors.textMuted, fontSize: fontSizes.label, paddingVertical: spacing.sm },
  errorMsg: { color: colors.danger, fontSize: fontSizes.label, lineHeight: 18, marginTop: spacing.sm },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    paddingVertical: 8,
    borderBottomWidth: 1,
    borderBottomColor: colors.border,
  },
  rowText: { color: colors.textPrimary, fontSize: 14, flex: 1, minWidth: 0 },
  promoteBtn: {
    backgroundColor: colors.primaryMuted,
    borderRadius: radii.sm,
    paddingHorizontal: 10,
    paddingVertical: 6,
  },
  promoteText: { color: colors.primary, fontSize: 12, fontWeight: '700' },
  demoteBtn: {
    backgroundColor: colors.surfaceRaised,
    borderRadius: radii.sm,
    paddingHorizontal: 10,
    paddingVertical: 6,
  },
  demoteText: { color: colors.textSecondary, fontSize: 12, fontWeight: '700' },
  ownerBadge: {
    backgroundColor: colors.goldMuted,
    borderRadius: radii.sm,
    paddingHorizontal: 10,
    paddingVertical: 6,
  },
  ownerBadgeText: { color: colors.gold, fontSize: 12, fontWeight: '800', textTransform: 'uppercase' },
});
