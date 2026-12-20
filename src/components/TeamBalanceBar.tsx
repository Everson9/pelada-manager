import { StyleSheet, Text, View } from 'react-native';

import { teamBalance, type BalanceLevel } from '@/src/lib/teamBalance';
import { colors, radii, spacing } from '@/src/theme/colors';
import { fontSizes } from '@/src/theme/typography';

/**
 * Uma linha dizendo quão parelhos estão os dois times.
 *
 * **"Não poluir visualmente" é requisito, não preferência** — pedido explícito do
 * dono. Por isso é uma linha só, sem card próprio, sem borda e sem título: ela
 * mora dentro do card que já existe, logo abaixo de quem ela descreve.
 *
 * Não renderiza nada quando não há nota nenhuma. Ver
 * `.specs/features/equilibrio-visivel/spec.md` (EQV-02): dizer "Equilibrado"
 * sobre um time de desconhecidos seria inventar um dado.
 */

const ROTULO: Record<BalanceLevel, string> = {
  equilibrado: 'Equilibrado',
  leve: 'Leve vantagem',
  desbalanceado: 'Desbalanceado',
};

const COR: Record<BalanceLevel, string> = {
  equilibrado: colors.primary,
  leve: colors.warning,
  desbalanceado: colors.danger,
};

const umaCasa = (valor: number) => valor.toFixed(1).replace('.', ',');

export function TeamBalanceBar({
  teamAMemberIds,
  teamBMemberIds,
  ratings,
  labelA = 'Time A',
  labelB = 'Time B',
}: {
  teamAMemberIds: string[];
  teamBMemberIds: string[];
  ratings: Map<string, number>;
  labelA?: string;
  labelB?: string;
}) {
  const balance = teamBalance(teamAMemberIds, teamBMemberIds, ratings);
  if (!balance) return null;

  const cor = balance.level ? COR[balance.level] : colors.textMuted;
  const favorito = balance.favors === 'A' ? labelA : balance.favors === 'B' ? labelB : null;

  return (
    <View style={styles.row}>
      <View style={[styles.dot, { backgroundColor: cor }]} />
      <Text style={styles.medias}>
        <Text style={{ color: colors.teamA }}>{umaCasa(balance.averageA)}</Text>
        <Text style={styles.vs}> ★ vs </Text>
        <Text style={{ color: colors.teamB }}>{umaCasa(balance.averageB)}</Text>
        <Text style={styles.vs}> ★</Text>
      </Text>
      {balance.level && (
        <Text style={[styles.veredito, { color: cor }]} numberOfLines={1}>
          {ROTULO[balance.level]}
          {favorito ? ` · ${favorito}` : ''}
        </Text>
      )}
      {balance.unrated > 0 && (
        <Text style={styles.semNota} numberOfLines={1}>
          {balance.unrated} sem nota
        </Text>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: spacing.sm,
    paddingVertical: spacing.xs,
  },
  dot: {
    width: 8,
    height: 8,
    borderRadius: radii.pill,
  },
  medias: {
    fontSize: fontSizes.label,
    fontWeight: '700',
  },
  vs: {
    color: colors.textMuted,
    fontWeight: '600',
  },
  veredito: {
    fontSize: 12,
    fontWeight: '700',
    letterSpacing: 0.3,
  },
  semNota: {
    fontSize: fontSizes.caption,
    color: colors.textMuted,
  },
});
