import { useEffect, useState } from 'react';
import { Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import { router } from 'expo-router';
import Ionicons from '@expo/vector-icons/Ionicons';

import { supabase } from '@/src/lib/supabase';
import { confirmAction } from '@/src/lib/confirm';
import { bumpAutoTeamsCounter, markFeedbackTrigger } from '@/src/lib/feedbackTriggers';
import { teamSizeOptions } from '@/src/lib/teamQueue';
import { TeamSizeHint } from '@/src/components/matchday/TeamQueueCard';
import { useAppState } from '@/src/state/AppStateContext';
import { useAuth } from '@/src/state/AuthContext';
import { ProLock } from '@/src/components/pro/ProLock';
import { effectiveSorteioOptions } from '@/src/state/proEntitlement';
import { TeamsRoster, type RosterPlayer } from '@/src/components/TeamsRoster';
import { TeamBalanceBar } from '@/src/components/TeamBalanceBar';
import { AnimatedButton } from '@/src/components/AnimatedButton';
import { Avatar } from '@/src/components/Avatar';
import { colors, radii, spacing } from '@/src/theme/colors';
import { fontSizes, typography } from '@/src/theme/typography';
import type { Member, Pelada, PeladaEvent, Participant } from '@/src/state/types';

interface PreOrganizeTeamsTabProps {
  pelada: Pelada;
  event: PeladaEvent;
  members: Member[];
  canManage: boolean;
  goalkeeperMemberIds: Set<string>;
  undoDraw: (teamId: 'A' | 'B') => void;
  setParticipantGroup: (memberId: string, groupLabel: number | null) => void;
  setPreOrganizedTeamCount: (count: number) => void;
  setTeamSize: (teamSize: number) => void;
}

/** Organize N times fixos ahead of match day, from whoever's already
 *  confirmado — not gated on presença (nobody's checked in yet, that only
 *  happens on match day). Groups 1..N are a purely additive tag
 *  (Participant.groupLabel) that the live sorteio/queue/RECORD_RESULT never
 *  reads — a pelada that doesn't use this feature is 100% unaffected.
 *  This screen only PLANS: nothing here puts anyone on the pitch. The groups
 *  stay tagged until match day, where "Começar Pelada" is what turns them
 *  into the live Time A/B (and later groups into the next challengers). */
export function PreOrganizeTeamsTab({
  pelada,
  event,
  members,
  canManage,
  goalkeeperMemberIds,
  undoDraw,
  setParticipantGroup,
  setPreOrganizedTeamCount,
  setTeamSize,
}: PreOrganizeTeamsTabProps) {
  const { isPeladaPro: isPeladaProFn, roleFor } = useAppState();
  const { session } = useAuth();
  const userId = session?.user.id ?? null;
  const isPeladaPro = isPeladaProFn(pelada.id);
  // Mesma porta do sorteio: sem Pro (ou com classificação desligada) não há
  // nota que valha, então nem a média nem a estrela individual aparecem. Esta
  // aba é lida também por membro comum — o ramo `!canManage` mais abaixo —,
  // então a porta precisa estar aqui em cima, não só no lado da diretoria.
  const podeVerEstrelas =
    effectiveSorteioOptions(pelada, isPeladaPro).classificacao &&
    (canManage || (pelada.estrelasVisiveisParaTodos ?? true));
  const isOwner = roleFor(pelada.id) === 'dono';
  // Holds LINE players (what the field is labelled), while event.teamSize is
  // the full team including the keeper slot — so seed it already discounted,
  // and add the keeper back on save. Without this the field showed the full
  // size but every count below discounted it again ("5/4" for a 5-a-side).
  const [teamSizeInput, setTeamSizeInput] = useState(() => {
    const stored = event.teamSize ?? pelada.defaultTeamSize;
    if (!stored) return '';
    return String(Math.max(1, stored - (pelada.goleiroMode ? 1 : 0)));
  });
  // Persisted on the round (event.preOrganizedTeamCount). It used to be local
  // state only, so switching tabs / reloading / opening on another device
  // reset it to 2 and the empty groups the organizer had just created simply
  // vanished — read as "os dados somem". Seeded from the saved value, then
  // from whatever's already tagged, then 2.
  const [numTeamsInput, setNumTeamsInput] = useState(() =>
    String(
      Math.max(
        2,
        event.preOrganizedTeamCount ?? 0,
        Math.max(0, ...event.participants.map((p) => p.groupLabel ?? 0))
      )
    )
  );
  const [skillRatings, setSkillRatings] = useState<Map<string, number>>(new Map());

  useEffect(() => {
    supabase
      .from('member_skill_ratings')
      .select('member_id,stars')
      .eq('pelada_id', pelada.id)
      .then(({ data }) => setSkillRatings(new Map((data ?? []).map((row) => [row.member_id, row.stars]))));
  }, [pelada.id]);

  const nameById = new Map(members.filter((m) => m.peladaId === pelada.id).map((m) => [m.id, m.name]));
  const fotoById = new Map(members.filter((m) => m.peladaId === pelada.id).map((m) => [m.id, m.fotoUrl]));
  const nameOf = (p: Participant) => nameById.get(p.memberId) ?? '(sem nome)';
  const fotoOf = (p: Participant) => fotoById.get(p.memberId);

  const confirmed = event.participants.filter((p) => p.status === 'confirmado');
  const teamA = confirmed.filter((p) => p.teamId === 'A');
  const teamB = confirmed.filter((p) => p.teamId === 'B');
  const hasAnyOnPitch = teamA.length > 0 || teamB.length > 0;
  // Reserves 1 slot per team for the goleiro, decided live at match day (the
  // existing sorteio/check-in goleiro flow) — groups organized here are line
  // players only, never include a keeper pick. Peladas without goleiroMode
  // have no separate keeper slot to reserve, teamSize stays as-is.
  const lineSize = Math.max(0, (event.teamSize ?? 0) - (pelada.goleiroMode ? 1 : 0));
  // Never fewer groups than what's actually tagged in the data — the "quantos
  // times" field is just a local UI convenience to add MORE empty groups,
  // it must never hide groups 3+ that already exist just because this
  // device's input reset to its default (e.g. after a reload).
  const maxUsedGroupLabel = Math.max(0, ...confirmed.map((p) => p.groupLabel ?? 0));
  const numTeams = Math.max(2, parseInt(numTeamsInput, 10) || 2, maxUsedGroupLabel);

  // Every confirmado not yet on the pitch (A/B) and not tagged into a group.
  // Keepers are excluded outright: their slot is reserved (see lineSize) and
  // who keeps goal for which team is an order-of-arrival/rodízio decision made
  // live on match day, so listing them here as "sem time" only invited
  // escalating them into a line spot they were never meant to take.
  const ungrouped = confirmed.filter(
    (p) => p.teamId == null && p.groupLabel == null && !(pelada.goleiroMode && goalkeeperMemberIds.has(p.memberId))
  );
  const groupNumbers = Array.from({ length: numTeams }, (_, i) => i + 1);
  const groups = groupNumbers.map((g) => confirmed.filter((p) => p.teamId == null && p.groupLabel === g));

  const toRosterPlayers = (team: Participant[]): RosterPlayer[] =>
    team.map((p) => ({
      memberId: p.memberId,
      name: nameOf(p),
      isGoalkeeper: !!p.pinned,
      fotoUrl: fotoOf(p),
      stars: podeVerEstrelas ? skillRatings.get(p.memberId) : undefined,
    }));

  function handleSetTeamSize() {
    const n = parseInt(teamSizeInput, 10);
    if (Number.isNaN(n) || n <= 0) return;
    confirmAction(
      'Salvar tamanho do time',
      pelada.goleiroMode
        ? `Cada time vai ter ${n} jogador${n === 1 ? '' : 'es'} de linha (+ 1 goleiro, decidido ao vivo no dia do jogo). Isso muda quando um time conta como "completo" aqui na organização.`
        : `Cada time vai ter ${n} jogador${n === 1 ? '' : 'es'}. Isso muda quando um time conta como "completo" aqui na organização.`,
      'Salvar',
      // n is line players; event.teamSize is the whole team, keeper included.
      () => setTeamSize(n + (pelada.goleiroMode ? 1 : 0))
    );
  }

  // Snake-deal (1,2,3...N,N,...3,2,1,1,2,...) so consecutive picks alternate
  // direction — same fairness idea as the 2-team balanceOrder, generalized
  // to N groups. Sorted by classificação (stars) descending first so the
  // strongest players spread across groups instead of stacking one.
  function handleAutoDistribute() {
    if (lineSize <= 0) return;
    // Keepers are left out on purpose — groups here are line players only,
    // the goleiro of each team is picked live on match day by the existing
    // sorteio flow (which reserves the slot lineSize already accounts for).
    const distributable = pelada.goleiroMode ? ungrouped.filter((p) => !goalkeeperMemberIds.has(p.memberId)) : ungrouped;
    if (distributable.length === 0) return;
    confirmAction(
      'Distribuir automaticamente',
      `Não é sorteio aleatório: usa a classificação (estrelas) de cada um pra deixar os times parelhos. ` +
        `Ordena do melhor pro pior avaliado e vai distribuindo em zigue-zague entre os ${numTeams} times ` +
        `(1º pro Time 1, 2º pro Time 2... e na volta ao contrário), então a força fica dividida em vez de ` +
        `empilhar os melhores num time só. Quem não tem classificação conta como mediano.\n\n` +
        (pelada.goleiroMode
          ? `Vai distribuir ${distributable.length} jogador${distributable.length === 1 ? '' : 'es'} de linha. Goleiros ficam de fora — entram no dia do jogo por ordem de chegada.`
          : `Vai distribuir ${distributable.length} jogador${distributable.length === 1 ? '' : 'es'}.`),
      'Distribuir',
      () => {
        const pool = [...distributable].sort((a, b) => (skillRatings.get(b.memberId) ?? 3) - (skillRatings.get(a.memberId) ?? 3));
        const capacities = groups.map((g) => Math.max(0, lineSize - g.length));
        let dir = 1;
        let g = 0;
        for (const p of pool) {
          // Skip groups that are already full, same direction otherwise.
          let attempts = 0;
          while (capacities[g] <= 0 && attempts < numTeams) {
            g += dir;
            if (g >= numTeams) { g = numTeams - 1; dir = -1; }
            else if (g < 0) { g = 0; dir = 1; }
            attempts++;
          }
          if (capacities[g] <= 0) break; // every group full
          setParticipantGroup(p.memberId, g + 1);
          capacities[g]--;
          g += dir;
          if (g >= numTeams) { g = numTeams - 1; dir = -1; }
          else if (g < 0) { g = 0; dir = 1; }
        }
        // Na 3ª distribuição o usuário já tem opinião formada sobre o
        // equilíbrio dos times; na 1ª ainda está descobrindo o recurso. O
        // gatilho é consumido na próxima abertura do app.
        if (userId) {
          void bumpAutoTeamsCounter(userId).then((reached) => {
            if (reached) void markFeedbackTrigger(userId, 'times_automaticos');
          });
        }
      }
    );
  }

  if (!canManage) {
    return (
      <View style={{ gap: spacing.lg }}>
        <View style={styles.card}>
          <Text style={styles.cardTitle}>Times da próxima pelada</Text>
          <Text style={styles.cardSubtle}>
            {hasAnyOnPitch
              ? 'A organização já foi feita — o time só muda se a diretoria mexer.'
              : 'A diretoria ainda não organizou os times para esta rodada.'}
          </Text>
          <TeamsRoster teamA={toRosterPlayers(teamA)} teamB={toRosterPlayers(teamB)} colorA={colors.teamA} colorB={colors.teamB} />
          {podeVerEstrelas && (
            <TeamBalanceBar teamAMemberIds={teamA.map((p) => p.memberId)} teamBMemberIds={teamB.map((p) => p.memberId)} ratings={skillRatings} />
          )}
        </View>
        {groups.some((g) => g.length > 0) && (
          <View style={styles.card}>
            <Text style={styles.cardTitle}>Próximos times</Text>
            {groupNumbers.filter((g) => groups[g - 1].length > 0).map((g) => (
              <Text key={g} style={styles.cardSubtle}>
                Time {g}: {groups[g - 1].map((p) => nameOf(p)).join(', ')}
              </Text>
            ))}
          </View>
        )}
        {pelada.goleiroMode && <GoalkeeperLinkCard />}
      </View>
    );
  }

  return (
    <View style={{ gap: spacing.lg }}>
      <View style={styles.card}>
        <Text style={styles.cardTitle}>Organizar times antecipadamente</Text>
        <Text style={styles.cardSubtle}>
          Monta quantos times quiser com quem já confirmou. Toca no nome pra escalar num time — os 2 primeiros
          completos entram na quadra quando pedir; os outros ficam prontos pra entrar depois, no dia do jogo.
        </Text>
        <View style={styles.configRow}>
          <View style={styles.configField}>
            <Text style={styles.fieldLabel}>Quantos times</Text>
            <TextInput
              style={styles.smallInput}
              value={numTeamsInput}
              onChangeText={(text) => {
                setNumTeamsInput(text);
                // Persist as soon as it's a usable number — no "Salvar" for
                // this field, and losing it on a tab switch was the bug.
                const parsed = parseInt(text, 10);
                if (!Number.isNaN(parsed) && parsed >= 2) setPreOrganizedTeamCount(parsed);
              }}
              keyboardType="number-pad"
              placeholder="2"
              placeholderTextColor={colors.textMuted}
            />
          </View>
          <View style={styles.configField}>
            <Text style={styles.fieldLabel}>Jogadores de linha por time</Text>
            <TextInput
              style={styles.smallInput}
              value={teamSizeInput}
              onChangeText={setTeamSizeInput}
              keyboardType="number-pad"
              placeholder="Ex: 6"
              placeholderTextColor={colors.textMuted}
            />
          </View>
        </View>
        {/* TF-08 — resolve a conta antes, em vez de o dono descobrir na quadra
            que sobraram 3. A melhor sobra é a que não existe. */}
        <TeamSizeHint options={teamSizeOptions(confirmed.length)} current={lineSize} />
        {/* Full width, below both fields — squeezed next to the input it ran
            off the side of the card on a phone. */}
        <AnimatedButton
          label="Salvar tamanho do time"
          variant="secondary"
          onPress={handleSetTeamSize}
          disabled={!teamSizeInput || teamSizeInput === String(lineSize)}
        />
        {pelada.goleiroMode && (
          <Text style={styles.hint}>
            Sem contar o goleiro — isso continua no sorteio ao vivo do dia do jogo.
          </Text>
        )}
        <Text style={styles.hint}>
          {confirmed.length} confirmado{confirmed.length === 1 ? '' : 's'} · {ungrouped.length} sem time ainda
        </Text>
        {/* A distribuição automática é o único ponto desta aba que usa a
            Classificação técnica (estrelas), que é Pelada Pro. Montar os
            times na mão continua livre. */}
        <ProLock feature="timesDistribuicaoAutomatica" isPro={isPeladaPro} scopeId={pelada.id} canPurchase={isOwner}>
          <AnimatedButton
            label="Distribuir automaticamente"
            variant="secondary"
            onPress={handleAutoDistribute}
            disabled={lineSize <= 0 || ungrouped.length === 0}
          />
        </ProLock>
      </View>

      {hasAnyOnPitch && (
        <View style={styles.card}>
          <Text style={styles.cardTitle}>Times na quadra</Text>
          <TeamsRoster teamA={toRosterPlayers(teamA)} teamB={toRosterPlayers(teamB)} colorA={colors.teamA} colorB={colors.teamB} />
          {podeVerEstrelas && (
            <TeamBalanceBar teamAMemberIds={teamA.map((p) => p.memberId)} teamBMemberIds={teamB.map((p) => p.memberId)} ratings={skillRatings} />
          )}
          <View style={styles.actionsRow}>
            <AnimatedButton
              label="Desfazer A"
              variant="secondary"
              style={{ flex: 1 }}
              onPress={() =>
                confirmAction(
                  'Desfazer Time A?',
                  'Tira todo mundo do Time A da quadra e volta pra "sem time ainda". Não apaga ninguém, só desmonta essa escalação.',
                  'Desfazer',
                  () => undoDraw('A')
                )
              }
              disabled={teamA.length === 0}
            />
            <AnimatedButton
              label="Desfazer B"
              variant="secondary"
              style={{ flex: 1 }}
              onPress={() =>
                confirmAction(
                  'Desfazer Time B?',
                  'Tira todo mundo do Time B da quadra e volta pra "sem time ainda". Não apaga ninguém, só desmonta essa escalação.',
                  'Desfazer',
                  () => undoDraw('B')
                )
              }
              disabled={teamB.length === 0}
            />
          </View>
        </View>
      )}

      {groupNumbers.map((g) => {
        const groupMembers = groups[g - 1];
        if (groupMembers.length === 0) return null;
        const full = lineSize > 0 && groupMembers.length >= lineSize;
        return (
          <View key={g} style={styles.card}>
            <View style={styles.groupHeader}>
              <Text style={styles.cardTitle}>Time {g} ({groupMembers.length}{lineSize > 0 ? `/${lineSize}` : ''})</Text>
              {full && <Text style={styles.readyTag}>PRONTO</Text>}
            </View>
            <View style={{ gap: 8 }}>
              {groupMembers.map((p) => (
                <View key={p.memberId} style={styles.waitingRow}>
                  <Avatar name={nameOf(p)} size={28} uri={fotoOf(p)} />
                  <View style={{ flex: 1, minWidth: 0 }}>
                    <Text style={styles.waitingName} numberOfLines={1}>{nameOf(p)}</Text>
                    {goalkeeperMemberIds.has(p.memberId) && <Text style={styles.gkTag}>GOLEIRO</Text>}
                  </View>
                  <Pressable accessibilityRole="button" accessibilityLabel={`Tirar ${nameOf(p)} do time`} hitSlop={8} onPress={() => setParticipantGroup(p.memberId, null)}>
                    <Ionicons name="close-circle-outline" size={18} color={colors.textMuted} />
                  </Pressable>
                </View>
              ))}
            </View>
          </View>
        );
      })}

      {ungrouped.length > 0 && (
        <View style={styles.card}>
          <Text style={styles.cardTitle}>Sem time ainda ({ungrouped.length})</Text>
          <Text style={styles.hint}>Toca no time pra escalar. Time cheio fica desabilitado — tira alguém dele primeiro.</Text>
          <View style={{ gap: 8 }}>
            {ungrouped.map((p) => {
              const isGoalkeeper = goalkeeperMemberIds.has(p.memberId);
              return (
                // Name row on top, team pills wrapping on their own row below —
                // side-by-side squeezed the name down to a single letter once
                // there were more than ~3 teams on a phone.
                <View key={p.memberId} style={styles.assignRow}>
                  <View style={styles.assignNameRow}>
                    <Avatar name={nameOf(p)} size={28} uri={fotoOf(p)} />
                    <View style={{ flex: 1, minWidth: 0 }}>
                      <Text style={styles.waitingName} numberOfLines={1}>{nameOf(p)}</Text>
                      {isGoalkeeper && <Text style={styles.gkTag}>GOLEIRO</Text>}
                    </View>
                  </View>
                  <View style={styles.pillWrap}>
                    {groupNumbers.map((g) => {
                      const groupFull = lineSize > 0 && groups[g - 1].length >= lineSize;
                      return (
                        <Pressable accessibilityRole="button"
                          key={g}
                          style={[styles.quickAssignPill, groupFull && styles.quickAssignPillDisabled]}
                          disabled={groupFull}
                          onPress={() => setParticipantGroup(p.memberId, g)}
                        >
                          <Text style={[styles.quickAssignText, groupFull && styles.quickAssignTextDisabled]}>
                            Time {g}{groupFull ? ' · cheio' : ''}
                          </Text>
                        </Pressable>
                      );
                    })}
                  </View>
                </View>
              );
            })}
          </View>
        </View>
      )}

      {pelada.goleiroMode && <GoalkeeperLinkCard />}
    </View>
  );
}

function GoalkeeperLinkCard() {
  return (
    <Pressable accessibilityRole="button" style={[styles.card, styles.linkCard]} onPress={() => router.push('/goleiros' as never)}>
      <View style={{ flex: 1 }}>
        <Text style={styles.cardTitle}>Goleiros</Text>
        <Text style={styles.cardSubtle}>Ver quem está confirmado como goleiro nesta rodada.</Text>
      </View>
      <Ionicons name="chevron-forward" size={18} color={colors.textMuted} />
    </Pressable>
  );
}

const styles = StyleSheet.create({
  card: { backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.borderStrong, borderRadius: radii.lg, padding: spacing.lg, gap: spacing.md },
  linkCard: { flexDirection: 'row', alignItems: 'center', gap: spacing.md },
  cardTitle: { color: colors.textPrimary, fontFamily: typography.displayBold, fontSize: 17 },
  cardSubtle: { color: colors.textSecondary, fontSize: fontSizes.label, lineHeight: 18 },
  hint: { color: colors.textMuted, fontSize: 12 },
  fieldLabel: { color: colors.textMuted, fontSize: fontSizes.caption, fontWeight: '700' },
  // Wraps to one field per line on narrow screens instead of squeezing both.
  configRow: { flexDirection: 'row', gap: spacing.md, flexWrap: 'wrap' },
  configField: { flexGrow: 1, flexBasis: 150, gap: spacing.sm },
  smallInput: {
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radii.md,
    paddingHorizontal: spacing.md,
    paddingVertical: 10,
    color: colors.textPrimary,
    fontSize: 14,
  },
  actionsRow: { flexDirection: 'row', gap: spacing.sm },
  groupHeader: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: spacing.sm },
  readyTag: { color: colors.primary, fontSize: fontSizes.caption, fontWeight: '900', letterSpacing: 0.6 },
  waitingRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    paddingVertical: 6,
    paddingHorizontal: 8,
    borderRadius: radii.md,
    borderWidth: 1,
    borderColor: colors.border,
  },
  waitingName: { color: colors.textPrimary, fontSize: 13.5, fontWeight: '600' },
  assignRow: {
    gap: spacing.sm,
    paddingVertical: 8,
    paddingHorizontal: 8,
    borderRadius: radii.md,
    borderWidth: 1,
    borderColor: colors.border,
  },
  assignNameRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  pillWrap: { flexDirection: 'row', gap: 6, flexWrap: 'wrap' },
  quickAssignPill: { borderWidth: 1, borderColor: colors.border, borderRadius: radii.pill, paddingHorizontal: 9, paddingVertical: 5 },
  quickAssignPillDisabled: { opacity: 0.35 },
  quickAssignText: { color: colors.textSecondary, fontSize: fontSizes.caption, fontWeight: '800' },
  quickAssignTextDisabled: { color: colors.textMuted },
  gkTag: { color: colors.primary, fontSize: fontSizes.caption, fontWeight: '900', letterSpacing: 0.4, marginTop: 1 },
});
