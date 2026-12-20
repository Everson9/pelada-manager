import { useState } from 'react';
import { ActivityIndicator, Pressable, RefreshControl, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { Redirect, router } from 'expo-router';
import { SafeAreaView } from 'react-native-safe-area-context';
import Ionicons from '@expo/vector-icons/Ionicons';
import { LinearGradient } from 'expo-linear-gradient';

import { useAuth } from '@/src/state/AuthContext';
import { useAppState } from '@/src/state/AppStateContext';
import { useMural } from '@/src/state/mural';
import { IconButton } from '@/src/components/IconButton';
import { PaywallCard } from '@/src/components/PaywallCard';
import { unlocksFor } from '@/src/components/pro/proCatalog';
import { confirmAction } from '@/src/lib/confirm';
import { colors, gradients, radii, spacing } from '@/src/theme/colors';
import { fontSizes } from '@/src/theme/typography';

const MAX_ANNOUNCEMENT_LENGTH = 280;

function formatWhen(iso: string): string {
  const date = new Date(iso);
  return date.toLocaleDateString('pt-BR') + ' · ' + date.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });
}

export default function MuralScreenContent() {
  const { session, loaded: authLoaded } = useAuth();
  const { state, activePelada, roleFor, isPeladaPro, loaded: stateLoaded } = useAppState();
  const { posts, loading, postAnnouncement, deleteAnnouncement, refresh } = useMural(activePelada?.id ?? null);
  const [text, setText] = useState('');
  const [posting, setPosting] = useState(false);

  if (authLoaded && !session) return <Redirect href="/login" />;
  // A hard reload/direct link starts with empty state — without waiting for
  // it, activePelada reads as "missing" for a moment and this bounced
  // straight to /peladas even when the pelada was actually there.
  if (!stateLoaded) return null;
  if (!activePelada) return <Redirect href="/peladas" />;

  const role = roleFor(activePelada.id);
  const canManage = role === 'dono' || role === 'diretoria';
  const isPro = isPeladaPro(activePelada.id);
  const myMember = state.members.find((m) => m.peladaId === activePelada.id && m.userId === session?.user.id);
  const nameById = new Map(
    state.members.filter((m) => m.peladaId === activePelada.id).map((m) => [m.id, m.name])
  );

  async function handlePost() {
    if (!myMember || posting) return;
    setPosting(true);
    const error = await postAnnouncement(myMember.id, text);
    setPosting(false);
    if (error) {
      confirmAction('Não deu', error, 'OK', () => {});
      return;
    }
    setText('');
  }

  function handleDelete(id: string) {
    confirmAction(
      'Apagar aviso',
      'Isso remove o aviso pra todo mundo. Continuar?',
      'Apagar',
      () => deleteAnnouncement(id),
      true
    );
  }

  return (
    <SafeAreaView style={styles.container}>
      <LinearGradient colors={gradients.hero} style={styles.hero}>
        <View style={styles.headerRow}>
          <View style={styles.headerCopy}>
            <Text style={styles.kicker}>RECADO PARA O TIME</Text>
            <Text accessibilityRole="header" style={styles.title}>Mural</Text>
            <Text style={styles.subtitle} numberOfLines={1}>{activePelada.name}</Text>
          </View>
          <IconButton name="arrow-back-outline" onPress={() => (router.canGoBack() ? router.back() : router.push('/roster'))} />
        </View>
        <View style={styles.heroNote}><Ionicons name="flash-outline" size={16} color={colors.primary} /><Text style={styles.heroNoteText}>Os avisos chegam para todo mundo na hora.</Text></View>
      </LinearGradient>

      {!isPro ? (
        <View style={styles.scroll}>
          <PaywallCard
            scope="pelada"
            scopeId={activePelada.id}
            canPurchase={role === 'dono'}
            unlocks={unlocksFor(['mural'])}
          />
        </View>
      ) : (
        <>
          {canManage && (
            <View style={styles.composer}>
              <View style={styles.composerTitleRow}><View style={styles.composerBadge}><Ionicons name="create-outline" size={16} color={colors.bg} /></View><View><Text style={styles.composerTitle}>Novo aviso</Text><Text style={styles.composerSubtitle}>A diretoria será identificada no post.</Text></View></View>
              <TextInput
                style={styles.input}
                value={text}
                onChangeText={setText}
                placeholder="Escreva um aviso pro grupo..."
                placeholderTextColor={colors.textMuted}
                multiline
                maxLength={MAX_ANNOUNCEMENT_LENGTH}
              />
              <View style={styles.composerFooter}>
                <Text style={styles.composerHint}>{text.trim() ? 'Pronto para publicar' : 'Escreva um aviso para liberar o envio'}</Text>
                <Text style={styles.counter}>{text.length}/{MAX_ANNOUNCEMENT_LENGTH}</Text>
              </View>
              <Pressable accessibilityRole="button"
                style={[styles.postButton, (posting || !text.trim()) && styles.postButtonDisabled]}
                onPress={handlePost}
                disabled={posting || !text.trim()}
              >
                {posting ? (
                  <ActivityIndicator size="small" color={colors.bg} />
                ) : (
                  <Text style={styles.postButtonText}>Postar</Text>
                )}
              </Pressable>
            </View>
          )}

          <ScrollView
            contentContainerStyle={styles.scroll}
            refreshControl={<RefreshControl refreshing={loading} onRefresh={() => void refresh()} tintColor={colors.primary} />}
          >
            {loading && posts.length === 0 ? (
              <View style={styles.loadingWrap}>
                <View style={styles.loadingOrb}><ActivityIndicator size="large" color={colors.primary} /></View>
                <Text style={styles.loadingText}>Carregando avisos...</Text>
              </View>
            ) : posts.length === 0 ? (
              <View style={styles.emptyWrap}>
                <Ionicons name="megaphone-outline" size={40} color={colors.textMuted} />
                <Text style={styles.emptyText}>
                  {canManage
                    ? 'Nenhum aviso ainda. Escreva o primeiro acima.'
                    : 'Nenhum aviso da diretoria ainda.'}
                </Text>
              </View>
            ) : (
              posts.map((post, index) => (
                <View key={post.id}>
                  {index === 0 && <Text style={styles.listLabel}>AGORA NO MURAL</Text>}
                  {index === 3 && <Text style={styles.listLabel}>AVISOS ANTERIORES</Text>}
                  <View style={styles.card}>
                  <View style={styles.cardHeaderRow}>
                    <View style={[styles.announcementIcon, index === 0 && styles.announcementIconFresh]}>
                      <Ionicons name={index === 0 ? 'flash' : 'megaphone'} size={15} color={colors.primary} />
                    </View>
                    <Text style={styles.cardAuthor} numberOfLines={1}>
                      {nameById.get(post.authorMemberId) ?? '(sem nome)'}
                    </Text>
                    {canManage && (
                      <Pressable accessibilityRole="button" accessibilityLabel="Excluir aviso" style={styles.deleteButton} onPress={() => handleDelete(post.id)}>
                        <Ionicons name="trash-outline" size={16} color={colors.textMuted} />
                      </Pressable>
                    )}
                  </View>
                  <Text style={styles.cardWhen}>{formatWhen(post.createdAt)}</Text>
                  <Text style={styles.cardBody}>{post.texto}</Text>
                </View>
                </View>
              ))
            )}
          </ScrollView>
        </>
      )}
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: colors.bg, paddingHorizontal: spacing.lg },
  hero: { marginTop: spacing.sm, borderRadius: radii.lg, padding: spacing.lg, marginBottom: spacing.md, borderWidth: 1, borderColor: colors.borderStrong, gap: spacing.md },
  headerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  headerCopy: { flex: 1, gap: 1 },
  kicker: { color: colors.primary, fontSize: fontSizes.caption, fontWeight: '900', letterSpacing: 1.4 },
  heroNote: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, borderTopWidth: 1, borderTopColor: colors.border, paddingTop: spacing.sm },
  heroNoteText: { color: colors.textSecondary, fontSize: 12, fontWeight: '600', flex: 1 },
  title: { fontSize: 30, fontWeight: '900', color: colors.textPrimary, letterSpacing: -0.5 },
  subtitle: { fontSize: fontSizes.label, color: colors.textSecondary },
  composer: {
    backgroundColor: colors.surfaceRaised,
    borderRadius: radii.lg,
    borderWidth: 1,
    borderColor: colors.border,
    padding: spacing.md,
    gap: spacing.md,
    marginBottom: spacing.sm,
  },
  composerTitleRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  composerBadge: { width: 34, height: 34, borderRadius: radii.md, backgroundColor: colors.primary, alignItems: 'center', justifyContent: 'center' },
  composerTitle: { color: colors.textPrimary, fontSize: fontSizes.body, fontWeight: '900' },
  composerSubtitle: { color: colors.textMuted, fontSize: fontSizes.caption, marginTop: 1 },
  composerFooter: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  composerHint: { color: colors.textMuted, fontSize: 12, flex: 1 },
  counter: { color: colors.textSecondary, fontSize: 12, fontWeight: '700' },
  input: {
    backgroundColor: colors.surface,
    borderRadius: radii.md,
    borderWidth: 1,
    borderColor: colors.border,
    paddingHorizontal: 14,
    paddingVertical: 12,
    fontSize: fontSizes.body,
    color: colors.textPrimary,
    minHeight: 70,
    textAlignVertical: 'top',
  },
  postButton: {
    backgroundColor: colors.primary,
    borderRadius: radii.md,
    paddingVertical: 14,
    alignItems: 'center',
  },
  postButtonDisabled: { opacity: 0.5 },
  postButtonText: { color: colors.bg, fontWeight: '800', fontSize: 14 },
  scroll: { paddingBottom: spacing.xl, gap: spacing.sm },
  loadingWrap: { alignItems: 'center', gap: spacing.md, paddingTop: spacing.xl * 2 },
  loadingOrb: { width: 72, height: 72, borderRadius: radii.pill, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.primaryMuted, borderWidth: 1, borderColor: colors.borderStrong },
  loadingText: { color: colors.textSecondary, fontSize: 14 },
  emptyWrap: { alignItems: 'center', gap: spacing.sm, paddingTop: spacing.xl * 2 },
  emptyText: {
    color: colors.textSecondary,
    fontSize: 14,
    textAlign: 'center',
    paddingHorizontal: spacing.lg,
  },
  card: {
    backgroundColor: colors.surface,
    borderRadius: radii.lg,
    borderWidth: 1,
    borderColor: colors.border,
    padding: spacing.lg,
    marginBottom: spacing.sm,
    gap: spacing.xs,
  },
  listLabel: { color: colors.primary, fontSize: fontSizes.caption, fontWeight: '900', letterSpacing: 1.4, marginTop: spacing.md, marginBottom: spacing.xs },
  cardHeaderRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  announcementIcon: { width: 34, height: 34, borderRadius: radii.md, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.primaryMuted },
  announcementIconFresh: { borderWidth: 1, borderColor: colors.primary },
  cardAuthor: { fontSize: fontSizes.label, fontWeight: '700', color: colors.textPrimary, flex: 1 },
  cardWhen: { fontSize: fontSizes.caption, color: colors.textMuted, marginLeft: 42 },
  cardBody: { fontSize: 16, color: colors.textPrimary, lineHeight: 23, marginTop: spacing.sm },
  deleteButton: { width: 40, height: 40, alignItems: 'center', justifyContent: 'center', marginRight: -spacing.sm },
});
