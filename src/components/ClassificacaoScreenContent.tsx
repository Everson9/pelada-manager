import { useCallback, useEffect, useMemo, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { Redirect, router } from 'expo-router';
import { SafeAreaView } from 'react-native-safe-area-context';
import Ionicons from '@expo/vector-icons/Ionicons';
import { useAuth } from '@/src/state/AuthContext';
import { useAppState } from '@/src/state/AppStateContext';
import { supabase } from '@/src/lib/supabase';
import { confirmAction } from '@/src/lib/confirm';
import { Avatar } from '@/src/components/Avatar';
import { IconButton } from '@/src/components/IconButton';
import { PaywallCard } from '@/src/components/PaywallCard';
import { unlocksFor } from '@/src/components/pro/proCatalog';
import { isProDenied, proErrorMessage } from '@/src/lib/proError';
import { POSICAO_OPTIONS, type Posicao } from '@/src/state/ProfileContext';
import type { Member } from '@/src/state/types';
import { colors, radii, spacing } from '@/src/theme/colors';
import { usePullRefresh } from '@/src/components/usePullRefresh';
import { fontSizes } from '@/src/theme/typography';

export default function ClassificacaoScreenContent() {
  const pullRefresh = usePullRefresh(() => carregarNotas());
  const { session, loaded: authLoaded } = useAuth();
  const { activePelada, activeEvent, state, roleFor, refreshFromRemote, isPeladaPro, loaded: stateLoaded } = useAppState();
  const canManage = !!activePelada && ['dono', 'diretoria'].includes(roleFor(activePelada.id) ?? '');
  const [ratings, setRatings] = useState<Record<string, number>>({});
  const [savingIds, setSavingIds] = useState<Set<string>>(new Set());
  const [posicaoBusyId, setPosicaoBusyId] = useState<string | null>(null);
  // Guests included on purpose — they don't have an account, but they still
  // play and still need balancing in the sorteio like anyone else. BUT only
  // while they're actually part of the current round: a guest is meant to
  // be fully temporary (purged when their round finalizes/cancels), so if
  // one somehow lingers as an orphaned `members` row (finalize/cancel purge
  // failed, or a slow client never got the memo), don't resurface it here —
  // it has no round to be rated for anymore.
  const members = useMemo(() => {
    const currentParticipantIds = new Set(activeEvent?.participants.map((p) => p.memberId) ?? []);
    return state.members.filter(
      (m) => m.peladaId === activePelada?.id && (!m.isGuest || currentParticipantIds.has(m.id))
    );
  }, [state.members, activePelada?.id, activeEvent]);

  // Nomeado pra que o puxar-pra-baixo consiga rechamar: as notas vem de query
  // propria, chaveada por um id que nao muda num refresh.
  const peladaId = activePelada?.id;
  const carregarNotas = useCallback(async () => {
    if (!peladaId) return;
    const { data } = await supabase
      .from('member_skill_ratings')
      .select('member_id,stars')
      .eq('pelada_id', peladaId);
    setRatings(Object.fromEntries((data ?? []).map((r) => [r.member_id, r.stars])));
  }, [peladaId]);

  useEffect(() => {
    void carregarNotas();
  }, [carregarNotas]);

  if (authLoaded && !session) return <Redirect href="/login" />;
  // A hard reload/direct link starts with empty state — without waiting for
  // it, activePelada/canManage read as "missing" for a moment and this
  // bounced straight to /roster even for the dono/diretoria it's meant for.
  if (!stateLoaded) return null;
  if (!activePelada || !canManage) return <Redirect href="/roster" />;
  const isPro = isPeladaPro(activePelada.id);

  const average = Object.values(ratings).length
    ? Object.values(ratings).reduce((a, b) => a + b, 0) / Object.values(ratings).length
    : 0;

  async function setStars(memberId: string, memberName: string, stars: number) {
    if (savingIds.has(memberId)) return;
    confirmAction(
      'Confirmar nível',
      `Definir ${memberName} com ${stars} estrela${stars === 1 ? '' : 's'}?`,
      'Confirmar',
      async () => {
        const previous = ratings[memberId];
        setSavingIds((old) => new Set(old).add(memberId));
        setRatings((old) => ({ ...old, [memberId]: stars }));
        const { error } = await supabase
          .from('member_skill_ratings')
          .upsert({ pelada_id: activePelada!.id, member_id: memberId, stars, updated_by: session!.user.id }, { onConflict: 'pelada_id,member_id' });
        if (error) {
          // Quem ainda não tinha nota tem `previous === undefined`. Reinjetar a
          // chave com undefined fazia `Object.values(...).reduce(a+b)` virar
          // NaN e a "MÉDIA DO GRUPO" sumir da tela até recarregar — logo no
          // caminho de erro mais provável (RLS/Pro negado). Aqui a chave sai.
          setRatings((old) => {
            if (previous === undefined) {
              const { [memberId]: _removido, ...resto } = old;
              return resto;
            }
            return { ...old, [memberId]: previous };
          });
          confirmAction(
            'Não deu',
            isProDenied(error) ? proErrorMessage(error)! : `Não foi possível salvar o nível: ${error.message}`,
            'OK',
            () => {}
          );
        }
        setSavingIds((old) => {
          const next = new Set(old);
          next.delete(memberId);
          return next;
        });
      }
    );
  }

  // Only guests need this — members with an account already get their
  // posição from the account profile (posicao/posicao2), which a guest has
  // no account to hold. Per-pelada override lives directly on `members`;
  // only 'goleiro' actually affects the sorteio, the rest is cosmetic same
  // as it is for account members.
  async function setPosicao(memberId: string, posicao: Posicao | null) {
    if (posicaoBusyId) return;
    setPosicaoBusyId(memberId);
    const { error } = await supabase.rpc('set_member_posicao_override', { p_member_id: memberId, p_posicao: posicao });
    if (!error) await refreshFromRemote();
    setPosicaoBusyId(null);
  }

  return (
    <SafeAreaView style={styles.page}>
      <View style={styles.header}>
        <View>
          <Text style={styles.eyebrow}>DIRETORIA</Text>
          <Text accessibilityRole="header" style={styles.title}>Classificação</Text>
        </View>
        <IconButton name="arrow-back-outline" onPress={() => (router.canGoBack() ? router.back() : router.push('/roster'))} />
      </View>
      {!isPro ? (
        <PaywallCard
          scope="pelada"
          scopeId={activePelada.id}
          canPurchase={roleFor(activePelada.id) === 'dono'}
          unlocks={unlocksFor(['classificacao', 'sorteioClassificacao'])}
        />
      ) : (
        <>
          <Text style={styles.hint}>
            Defina o nível técnico de cada jogador. Essas estrelas só equilibram os times; não mudam a
            ordem da fila ou do check-in.
          </Text>
          <View style={styles.average}>
            <Text style={styles.avgLabel}>MÉDIA DO GRUPO</Text>
            <Text style={styles.avg}>{average ? average.toFixed(1) : '—'} ★</Text>
          </View>
          <ScrollView refreshControl={pullRefresh} contentContainerStyle={styles.list}>
            {members.map((m) => (
              <MemberRow
                key={m.id}
                member={m}
                stars={ratings[m.id] ?? 0}
                saving={savingIds.has(m.id)}
                onSetStars={(n) => setStars(m.id, m.name, n)}
                posicaoBusy={posicaoBusyId === m.id}
                onSetPosicao={(p) => setPosicao(m.id, p)}
              />
            ))}
          </ScrollView>
        </>
      )}
    </SafeAreaView>
  );
}

function MemberRow({
  member,
  stars,
  saving,
  onSetStars,
  posicaoBusy,
  onSetPosicao,
}: {
  member: Member;
  stars: number;
  saving: boolean;
  onSetStars: (n: number) => void;
  posicaoBusy: boolean;
  onSetPosicao: (p: Posicao | null) => void;
}) {
  return (
    <View style={styles.card}>
      <View style={styles.row}>
        <Avatar name={member.name} size={38} uri={member.fotoUrl} />
        <View style={styles.info}>
          <Text style={styles.name}>{member.name}{member.isGuest ? ' · Convidado' : ''}</Text>
          <Text style={styles.value}>{stars ? `${stars} / 5 estrelas` : 'Sem classificação'}</Text>
        </View>
        <View style={styles.stars}>
          {Array.from({ length: 5 }, (_, i) => (
            <Pressable accessibilityRole="button" accessibilityLabel={`Classificar ${member.name} com ${i + 1} de 5 estrelas`} key={i} disabled={saving} onPress={() => onSetStars(i + 1)} hitSlop={4}>
              <Ionicons name={i < stars ? 'star' : 'star-outline'} size={17} color={colors.gold} />
            </Pressable>
          ))}
        </View>
      </View>
      {member.isGuest && (
        <View style={styles.posicaoRow}>
          {POSICAO_OPTIONS.map((opt) => {
            const active = member.posicaoOverride === opt.key;
            return (
              <Pressable accessibilityRole="button"
                key={opt.key}
                disabled={posicaoBusy}
                onPress={() => onSetPosicao(active ? null : opt.key)}
                style={[styles.posicaoChip, active && styles.posicaoChipActive]}
              >
                <Text style={[styles.posicaoChipText, active && styles.posicaoChipTextActive]}>{opt.label}</Text>
              </Pressable>
            );
          })}
        </View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  page: { flex: 1, backgroundColor: colors.bg, paddingHorizontal: spacing.lg },
  header: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingVertical: spacing.md },
  eyebrow: { color: colors.primary, fontWeight: '900', fontSize: fontSizes.caption, letterSpacing: 1 },
  title: { color: colors.textPrimary, fontSize: 28, fontWeight: '900' },
  hint: { color: colors.textSecondary, fontSize: fontSizes.label, lineHeight: 19 },
  average: { marginVertical: spacing.md, backgroundColor: colors.surface, borderRadius: radii.md, padding: spacing.md, flexDirection: 'row', justifyContent: 'space-between' },
  avgLabel: { color: colors.textMuted, fontWeight: '900', fontSize: fontSizes.caption },
  avg: { color: colors.gold, fontWeight: '900', fontSize: fontSizes.heading },
  list: { gap: spacing.sm, paddingBottom: spacing.xl },
  card: { backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.border, borderRadius: radii.md, padding: spacing.sm, gap: 6 },
  row: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  info: { flex: 1 },
  name: { color: colors.textPrimary, fontWeight: '800' },
  value: { color: colors.textMuted, fontSize: fontSizes.caption, marginTop: 2 },
  stars: { width: 100, flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'flex-end' },
  posicaoRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 4 },
  posicaoChip: { paddingHorizontal: 8, paddingVertical: 4, borderRadius: radii.pill, borderWidth: 1, borderColor: colors.border },
  posicaoChipActive: { backgroundColor: colors.primary, borderColor: colors.primary },
  posicaoChipText: { color: colors.textMuted, fontSize: fontSizes.caption, fontWeight: '700' },
  posicaoChipTextActive: { color: colors.bg },
});
