import { Pressable, StyleSheet, Text, View } from 'react-native';

import { Avatar } from '@/src/components/Avatar';
import { missingFor, teamQueueOrder, type TeamQueueEntry } from '@/src/lib/teamQueue';
import { colors, radii, spacing } from '@/src/theme/colors';
import type { Participant } from '@/src/state/types';
import { fontSizes } from '@/src/theme/typography';

/**
 * A fila de times, para a pelada de times fechados.
 *
 * Substitui o card "Próximos a entrar" (que é a fila de jogadores) quando a
 * pelada roda em `modoTimes = 'fechados'`. O que o dono precisa saber aqui é
 * uma coisa só: **de quem é a vez** — e, se aquele time não fecha, quem vai ser
 * puxado pra completar.
 */
export function TeamQueueCard({ participants, teamSize, canManage, nameOf, fotoOf, onEnter, onReorder, latecomers, onAddLatecomer }: {
  participants: Participant[];
  teamSize: number;
  canManage: boolean;
  nameOf: (p: Participant) => string;
  fotoOf: (p: Participant) => string | undefined;
  /** Chamado com o grupo e quantos faltam — a tela decide se abre o sorteador. */
  onEnter: (groupLabel: number, missing: number) => void;
  /** TF-13: nova ordem da fila, de cima pra baixo. */
  onReorder?: (orderedGroupLabels: number[]) => void;
  /** TF-10: quem chegou depois dos times montados e ainda não tem time. */
  latecomers?: { participant: Participant; groupLabel: number; isNewTeam: boolean }[];
  onAddLatecomer?: (memberId: string, groupLabel: number) => void;
}) {
  const queue = teamQueueOrder(participants);
  if (queue.length === 0) return null;

  const byId = new Map(participants.map((p) => [p.memberId, p]));
  const labels = queue.map((entry) => entry.groupLabel);
  const move = (index: number, delta: number) => {
    const next = [...labels];
    const [moved] = next.splice(index, 1);
    next.splice(index + delta, 0, moved);
    onReorder?.(next);
  };

  return (
    <View style={styles.card}>
      <Text style={styles.cardTitle}>Fila de times</Text>
      <Text style={styles.hint}>
        Quem vence fica. Quem perde vai pro fim. Time incompleto puxa do próximo da fila.
        {canManage && onReorder ? ' Use as setas pra mudar a ordem.' : ''}
      </Text>
      {queue.map((entry, index) => (
        <TeamRow
          key={entry.groupLabel}
          entry={entry}
          isNext={index === 0}
          missing={missingFor(participants, entry.groupLabel, teamSize)}
          canManage={canManage}
          byId={byId}
          nameOf={nameOf}
          fotoOf={fotoOf}
          onEnter={onEnter}
          onMoveUp={onReorder && index > 0 ? () => move(index, -1) : undefined}
          onMoveDown={onReorder && index < queue.length - 1 ? () => move(index, 1) : undefined}
        />
      ))}
      {canManage && latecomers && latecomers.length > 0 && (
        <View style={styles.late}>
          <Text style={styles.lateTitle}>Chegou depois</Text>
          <Text style={styles.hint}>
            Entra direto no time que ainda não fechou. Se todos fecharem, começa um time novo no fim da fila.
          </Text>
          {latecomers.map(({ participant, groupLabel, isNewTeam }) => (
            <Pressable accessibilityRole="button"
              key={participant.memberId}
              style={styles.lateRow}
              onPress={() => onAddLatecomer?.(participant.memberId, groupLabel)}
            >
              <Avatar name={nameOf(participant)} size={24} uri={fotoOf(participant)} />
              <Text style={styles.lateName} numberOfLines={1}>{nameOf(participant)}</Text>
              <Text style={styles.lateAction}>
                {isNewTeam ? `abrir Time ${groupLabel}` : `entrar no Time ${groupLabel}`}
              </Text>
            </Pressable>
          ))}
        </View>
      )}
    </View>
  );
}

function TeamRow({ entry, isNext, missing, canManage, byId, nameOf, fotoOf, onEnter, onMoveUp, onMoveDown }: {
  entry: TeamQueueEntry;
  isNext: boolean;
  missing: number;
  canManage: boolean;
  byId: Map<string, Participant>;
  nameOf: (p: Participant) => string;
  fotoOf: (p: Participant) => string | undefined;
  onEnter: (groupLabel: number, missing: number) => void;
  onMoveUp?: () => void;
  onMoveDown?: () => void;
}) {
  const members = entry.memberIds.map((id) => byId.get(id)).filter((p): p is Participant => !!p);
  return (
    <View style={[styles.team, isNext && styles.teamNext]}>
      <View style={styles.teamHead}>
        <Text style={[styles.teamName, isNext && styles.teamNameNext]}>
          {isNext ? '▶ ' : ''}Time {entry.groupLabel}
        </Text>
        {missing > 0 ? (
          <Text style={styles.missing}>faltam {missing}</Text>
        ) : (
          <Text style={styles.ready}>completo</Text>
        )}
        {canManage && (onMoveUp || onMoveDown) && (
          <View style={styles.moveRow}>
            <Pressable accessibilityRole="button" style={[styles.move, !onMoveUp && styles.moveOff]} disabled={!onMoveUp} onPress={onMoveUp}>
              <Text style={styles.moveText}>▲</Text>
            </Pressable>
            <Pressable accessibilityRole="button" style={[styles.move, !onMoveDown && styles.moveOff]} disabled={!onMoveDown} onPress={onMoveDown}>
              <Text style={styles.moveText}>▼</Text>
            </Pressable>
          </View>
        )}
      </View>
      <View style={styles.avatars}>
        {members.map((p) => (
          <View key={p.memberId} style={styles.avatarItem}>
            <Avatar name={nameOf(p)} size={24} uri={fotoOf(p)} />
            <Text style={styles.avatarName} numberOfLines={1}>{nameOf(p)}</Text>
          </View>
        ))}
      </View>
      {isNext && canManage && (
        <Pressable accessibilityRole="button" style={styles.enter} onPress={() => onEnter(entry.groupLabel, missing)}>
          <Text style={styles.enterText}>
            {missing > 0 ? `Completar e entrar (${missing})` : 'Entrar'}
          </Text>
        </Pressable>
      )}
    </View>
  );
}

/**
 * TF-08 — os tamanhos que fecham com quem está presente.
 *
 * A melhor sobra é a que não existe: resolver a conta antes evita o empréstimo
 * inteiro. Sem isto o dono descobre o problema na quadra.
 */
export function TeamSizeHint({ options, current }: {
  options: { size: number; teams: number; leftover: number }[];
  current?: number;
}) {
  if (options.length === 0) return null;
  return (
    <View style={styles.sizeHint}>
      <Text style={styles.sizeHintTitle}>Com quem está presente</Text>
      {options.map((option) => (
        <Text key={option.size} style={[styles.sizeHintRow, option.size === current && styles.sizeHintRowActive]}>
          {option.size} por time — {option.teams} time{option.teams === 1 ? '' : 's'}
          {option.leftover === 0 ? ' · fecha certinho' : ` · sobram ${option.leftover}`}
        </Text>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  card: { backgroundColor: colors.surface, borderColor: colors.border, borderWidth: 1, borderRadius: radii.md, padding: spacing.md, gap: spacing.sm },
  cardTitle: { color: colors.primary, fontSize: 12, fontWeight: '900', letterSpacing: .6, textTransform: 'uppercase' },
  hint: { color: colors.textMuted, fontSize: fontSizes.caption, lineHeight: 15 },
  team: { backgroundColor: colors.surfaceRaised, borderColor: colors.border, borderWidth: 1, borderRadius: radii.sm, padding: spacing.sm, gap: 6 },
  teamNext: { borderColor: colors.primary },
  teamHead: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: spacing.sm },
  teamName: { color: colors.textSecondary, fontSize: fontSizes.label, fontWeight: '900' },
  teamNameNext: { color: colors.primary },
  missing: { color: colors.warning, fontSize: fontSizes.caption, fontWeight: '800' },
  ready: { color: colors.primary, fontSize: fontSizes.caption, fontWeight: '800' },
  avatars: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm },
  avatarItem: { alignItems: 'center', maxWidth: 62 },
  avatarName: { color: colors.textMuted, fontSize: fontSizes.caption, marginTop: 2, textAlign: 'center' },
  moveRow: { flexDirection: 'row', gap: 4 },
  move: { alignItems: 'center', backgroundColor: colors.surface, borderColor: colors.border, borderWidth: 1, borderRadius: radii.sm, justifyContent: 'center', minWidth: 30, paddingVertical: 4 },
  moveOff: { opacity: .3 },
  moveText: { color: colors.textSecondary, fontSize: fontSizes.caption, fontWeight: '900' },
  late: { borderTopColor: colors.border, borderTopWidth: 1, gap: 6, marginTop: 4, paddingTop: spacing.sm },
  lateTitle: { color: colors.warning, fontSize: fontSizes.overline, fontWeight: '900', letterSpacing: .5, textTransform: 'uppercase' },
  lateRow: { alignItems: 'center', backgroundColor: colors.surfaceRaised, borderColor: colors.border, borderWidth: 1, borderRadius: radii.sm, flexDirection: 'row', gap: spacing.sm, padding: spacing.sm },
  lateName: { color: colors.textSecondary, flex: 1, fontSize: fontSizes.label, fontWeight: '700' },
  lateAction: { color: colors.primary, fontSize: fontSizes.caption, fontWeight: '900' },
  enter: { alignItems: 'center', backgroundColor: colors.primaryMuted, borderColor: colors.primary, borderWidth: 1, borderRadius: radii.sm, marginTop: 4, paddingVertical: 8 },
  enterText: { color: colors.primary, fontSize: fontSizes.label, fontWeight: '900' },
  sizeHint: { backgroundColor: colors.primaryMuted, borderRadius: radii.sm, padding: spacing.sm, gap: 2 },
  sizeHintTitle: { color: colors.textMuted, fontSize: fontSizes.overline, fontWeight: '900', letterSpacing: .5, textTransform: 'uppercase' },
  sizeHintRow: { color: colors.textSecondary, fontSize: 12, lineHeight: 17 },
  sizeHintRowActive: { color: colors.primary, fontWeight: '800' },
});
