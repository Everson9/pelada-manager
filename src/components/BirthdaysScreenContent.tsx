import { useEffect, useState } from 'react';
import { ScrollView, StyleSheet, Text, View } from 'react-native';
import { Redirect, router } from 'expo-router';
import { SafeAreaView } from 'react-native-safe-area-context';
import Ionicons from '@expo/vector-icons/Ionicons';
import Animated, { useAnimatedStyle, useSharedValue, withRepeat, withSequence, withTiming } from 'react-native-reanimated';

import { useAuth } from '@/src/state/AuthContext';
import { useAppState } from '@/src/state/AppStateContext';
import { supabase } from '@/src/lib/supabase';
import { Avatar } from '@/src/components/Avatar';
import { IconButton } from '@/src/components/IconButton';
import { colors, radii, spacing } from '@/src/theme/colors';
import type { Member } from '@/src/state/types';
import { usePullRefresh } from '@/src/components/usePullRefresh';
import { motion } from '@/src/theme/motion';
import { fontSizes } from '@/src/theme/typography';

const MONTH_NAMES = [
  'Janeiro', 'Fevereiro', 'Março', 'Abril', 'Maio', 'Junho',
  'Julho', 'Agosto', 'Setembro', 'Outubro', 'Novembro', 'Dezembro',
];

interface Birthday {
  member: Member;
  month: number; // 1-12
  day: number;
  isToday: boolean;
}

export default function BirthdaysScreenContent() {
  const pullRefresh = usePullRefresh();
  const { session, loaded: authLoaded } = useAuth();
  const { state, activePelada } = useAppState();
  const [nascimentoByUserId, setNascimentoByUserId] = useState<Record<string, string>>({});
  const [loaded, setLoaded] = useState(false);

  const members = activePelada
    ? state.members.filter((m) => m.peladaId === activePelada.id && m.userId)
    : [];
  const userIds = members.map((m) => m.userId!).filter(Boolean);

  useEffect(() => {
    if (userIds.length === 0) {
      setNascimentoByUserId({});
      setLoaded(true);
      return;
    }
    let cancelled = false;
    setLoaded(false);
    supabase
      .from('profiles')
      .select('id, nascimento')
      .in('id', userIds)
      .then(({ data }) => {
        if (cancelled) return;
        const map: Record<string, string> = {};
        (data ?? []).forEach((row: { id: string; nascimento: string | null }) => {
          if (row.nascimento) map[row.id] = row.nascimento;
        });
        setNascimentoByUserId(map);
        setLoaded(true);
      });
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [userIds.join(',')]);

  if (authLoaded && !session) return <Redirect href="/login" />;
  if (!activePelada) return <Redirect href="/peladas" />;

  const today = new Date();
  const todayMonth = today.getMonth() + 1;
  const todayDay = today.getDate();

  const birthdays: Birthday[] = members
    .filter((m) => nascimentoByUserId[m.userId!])
    .map((m) => {
      const [, mo, d] = nascimentoByUserId[m.userId!].split('-').map(Number);
      return { member: m, month: mo, day: d, isToday: mo === todayMonth && d === todayDay };
    });

  const byMonth = new Map<number, Birthday[]>();
  birthdays.forEach((b) => {
    const list = byMonth.get(b.month) ?? [];
    list.push(b);
    byMonth.set(b.month, list);
  });
  byMonth.forEach((list) => list.sort((a, b) => a.day - b.day));
  const months = [...byMonth.keys()].sort((a, b) => a - b);

  return (
    <SafeAreaView style={styles.container}>
      <View style={styles.headerRow}>
        <View style={{ flex: 1 }}>
          <Text accessibilityRole="header" style={styles.title}>Aniversariantes</Text>
          <Text style={styles.subtitle} numberOfLines={1}>
            {activePelada.name}
          </Text>
        </View>
        <IconButton name="arrow-back-outline" onPress={() => (router.canGoBack() ? router.back() : router.push('/roster'))} />
      </View>

      {!loaded ? (
        <View style={styles.emptyWrap}>
          <Text style={styles.emptyText}>Carregando...</Text>
        </View>
      ) : months.length === 0 ? (
        <View style={styles.emptyWrap}>
          <Ionicons name="gift-outline" size={40} color={colors.textMuted} />
          <Text style={styles.emptyText}>
            Nenhum membro com data de nascimento cadastrada ainda.
          </Text>
        </View>
      ) : (
        <ScrollView refreshControl={pullRefresh} contentContainerStyle={{ paddingBottom: spacing.xl }} showsVerticalScrollIndicator={false}>
          {months.map((month) => (
            <View key={month} style={styles.monthBlock}>
              <Text style={styles.monthLabel}>{MONTH_NAMES[month - 1]}</Text>
              <View style={styles.card}>
                {byMonth.get(month)!.map(({ member, day, isToday }) => (
                  <BirthdayRow key={member.id} member={member} day={day} month={month} isToday={isToday} />
                ))}
              </View>
            </View>
          ))}
        </ScrollView>
      )}
    </SafeAreaView>
  );
}

function BirthdayRow({
  member,
  day,
  month,
  isToday,
}: {
  member: Member;
  day: number;
  month: number;
  isToday: boolean;
}) {
  const pulse = useSharedValue(0);

  useEffect(() => {
    if (!isToday) {
      pulse.value = 0;
      return;
    }
    pulse.value = withRepeat(withSequence(withTiming(1, { duration: motion.celebrate }), withTiming(0, { duration: motion.celebrate })), -1, false);
  }, [isToday, pulse]);

  const iconStyle = useAnimatedStyle(() => ({
    transform: [{ scale: 1 + pulse.value * 0.35 }],
  }));

  const dateLabel = `${String(day).padStart(2, '0')}/${String(month).padStart(2, '0')}`;

  return (
    <View style={styles.row}>
      <Avatar name={member.name} size={40} uri={member.fotoUrl} />
      <Text style={styles.name} numberOfLines={1}>
        {member.name}
      </Text>
      {isToday && (
        <Animated.View style={iconStyle}>
          <Ionicons name="gift" size={18} color={colors.gold} />
        </Animated.View>
      )}
      <Text style={[styles.dateLabel, isToday && styles.dateLabelToday]}>{dateLabel}</Text>
    </View>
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
  emptyWrap: { alignItems: 'center', gap: spacing.sm, paddingTop: spacing.xl * 2 },
  emptyText: {
    color: colors.textSecondary,
    fontSize: 14,
    textAlign: 'center',
    paddingHorizontal: spacing.lg,
  },
  monthBlock: { marginTop: spacing.md },
  monthLabel: {
    color: colors.textSecondary,
    fontSize: fontSizes.label,
    fontWeight: '700',
    marginBottom: spacing.xs,
    textTransform: 'uppercase',
  },
  card: {
    backgroundColor: colors.surface,
    borderRadius: radii.lg,
    borderWidth: 1,
    borderColor: colors.border,
    paddingHorizontal: spacing.md,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    paddingVertical: 10,
    borderBottomWidth: 1,
    borderBottomColor: colors.border,
  },
  name: { color: colors.textPrimary, fontSize: fontSizes.body, fontWeight: '600', flex: 1, minWidth: 0 },
  dateLabel: { color: colors.textSecondary, fontSize: fontSizes.label, fontWeight: '600' },
  dateLabelToday: { color: colors.gold, fontWeight: '800' },
});
