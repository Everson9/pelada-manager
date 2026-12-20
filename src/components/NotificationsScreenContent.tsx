import { useEffect, useState } from 'react';
import { Platform, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { Redirect, router, useLocalSearchParams } from 'expo-router';
import { SafeAreaView } from 'react-native-safe-area-context';
import Ionicons from '@expo/vector-icons/Ionicons';

import { useAuth } from '@/src/state/AuthContext';
import { useAppState } from '@/src/state/AppStateContext';
import { useNotifications } from '@/src/state/notifications';
import { getActiveEventForPelada } from '@/src/state/reducer';
import { IconButton } from '@/src/components/IconButton';
import { colors, radii, spacing } from '@/src/theme/colors';
import { isPushSupported, subscribeToPush } from '@/src/lib/push';
import { getNativePushPermissionStatus } from '@/src/lib/pushNative';
import { supabase } from '@/src/lib/supabase';
import { confirmAction } from '@/src/lib/confirm';
import type { NotificationEntry, NotificationType } from '@/src/state/types';
import { usePullRefresh } from '@/src/components/usePullRefresh';
import { fontSizes } from '@/src/theme/typography';

const ICON_BY_TYPE: Record<NotificationType, keyof typeof Ionicons.glyphMap> = {
  confirmation: 'checkmark-circle-outline',
  round_opened: 'calendar-outline',
  round_cancelled: 'close-circle-outline',
  payment_reminder: 'cash-outline',
  monthly_payment_open: 'wallet-outline',
  monthly_due_reminder: 'alarm-outline',
  monthly_payment_overdue: 'lock-closed-outline',
  round_finished: 'megaphone-outline',
  round_postponed: 'calendar-outline',
  round_local_changed: 'location-outline',
  confirmation_deadline_reminder: 'alarm-outline',
  arrival: 'walk-outline',
  payment_confirmed: 'checkmark-done-outline',
  round_started: 'play-outline',
  mural_post: 'megaphone-outline',
  birthday: 'gift-outline',
  /** Tipo antigo: até 07/09/2026 um aviso só carregava os dois resultados.
   *  Continua aqui porque as linhas dele seguem no feed de quem recebeu. */
  mercado_results: 'trophy-outline',
  mercado_results_votacao: 'star-outline',
  mercado_results_estatisticas: 'stats-chart-outline',
  stat_contestation: 'create-outline',
};

function formatWhen(iso: string): string {
  const date = new Date(iso);
  return date.toLocaleDateString('pt-BR') + ' · ' + date.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });
}

export default function NotificationsScreenContent() {
  const pullRefresh = usePullRefresh();
  const { session, loaded: authLoaded } = useAuth();
  const { state, selectPelada } = useAppState();
  const { peladaId } = useLocalSearchParams<{ peladaId?: string }>();
  const { notifications, unreadCount, markRead, markAllRead, clearAll, loading } = useNotifications(peladaId);
  const [pushBusy, setPushBusy] = useState(false);
  const [pushTestBusy, setPushTestBusy] = useState(false);
  const [pushEnabled, setPushEnabled] = useState(false);
  const [markAllBusy, setMarkAllBusy] = useState(false);
  const [clearBusy, setClearBusy] = useState(false);
  const peladaName = peladaId ? state.peladas.find((p) => p.id === peladaId)?.name : undefined;

  // Reflects an already-granted permission from a previous visit — the
  // actual silent re-subscribe now happens globally (see PushAutoRefresh in
  // app/_layout.tsx), this just keeps the button/label in sync if the user
  // does open this screen.
  useEffect(() => {
    if (Platform.OS === 'web') {
      if (typeof Notification !== 'undefined' && Notification.permission === 'granted') setPushEnabled(true);
      return;
    }
    getNativePushPermissionStatus().then((status) => {
      if (status === 'granted') setPushEnabled(true);
    });
  }, []);

  if (authLoaded && !session) return <Redirect href="/login" />;

  async function handleEnablePush() {
    if (!session) return;
    setPushBusy(true);
    const error = await subscribeToPush(session.user.id);
    setPushBusy(false);
    if (error) {
      confirmAction('Não deu', error, 'OK', () => {});
      return;
    }
    setPushEnabled(true);
  }

  async function handleTestPush() {
    if (!session) return;
    setPushTestBusy(true);
    // Re-register first: permission can still be granted after a browser or
    // token reset, while the server no longer has this device.
    const registrationError = await subscribeToPush(session.user.id);
    if (registrationError) {
      setPushTestBusy(false);
      confirmAction('Não deu', registrationError, 'OK', () => {});
      return;
    }
    const { error } = await supabase.rpc('send_my_test_push');
    setPushTestBusy(false);
    if (error) {
      confirmAction('Não deu', error.message, 'OK', () => {});
      return;
    }
    confirmAction('Teste enviado', 'A notificação deve chegar em alguns segundos, mesmo com o app fechado.', 'OK', () => {});
  }

  function handlePress(entry: NotificationEntry) {
    void markRead(entry.id);
    if (!state.peladas.some((p) => p.id === entry.peladaId)) return;
    selectPelada(entry.peladaId);
    if (entry.type === 'round_finished') {
      router.push('/mercado' as never);
      return;
    }
    // Resultado da rodada — os dois avisos novos (votação e estatísticas) e o
    // tipo antigo, que ainda vive no feed de quem recebeu. Todos abrem o
    // Tribunal: até 07/09 caíam no fallback e levavam pro Roster, que não tem
    // nada a ver com o que o aviso acabou de anunciar.
    if (
      entry.type === 'mercado_results' ||
      entry.type === 'mercado_results_votacao' ||
      entry.type === 'mercado_results_estatisticas'
    ) {
      router.push('/mercado' as never);
      return;
    }
    if (entry.type === 'mural_post') {
      router.push('/mural' as never);
      return;
    }
    if (entry.type === 'birthday') {
      router.push('/birthdays' as never);
      return;
    }
    if (entry.type === 'stat_contestation') {
      // A notificação carrega o event_id da rodada arquivada, não o
      // historyId direto (a tabela de notificações já tinha essa coluna pra
      // outros tipos). Traduz aqui pra abrir direto na rodada certa em vez
      // de cair numa tela genérica que a diretoria teria que sair navegando
      // pra achar a contestação pendente.
      const historyId = entry.eventId ? state.history.find((h) => h.eventId === entry.eventId)?.id : undefined;
      router.push(historyId ? ({ pathname: '/mercado/contestar', params: { historyId } } as never) : ('/mercado' as never));
      return;
    }
    const event = getActiveEventForPelada(state, entry.peladaId);
    router.push(event?.started ? '/matchday' : '/roster');
  }

  async function handleMarkAllRead() {
    setMarkAllBusy(true);
    await markAllRead();
    setMarkAllBusy(false);
  }

  function handleClearAll() {
    confirmAction(
      'Limpar notificações',
      peladaName
        ? `Isso apaga as notificações de "${peladaName}" pra você. Continuar?`
        : 'Isso apaga todas as suas notificações. Continuar?',
      'Limpar',
      async () => {
        setClearBusy(true);
        await clearAll();
        setClearBusy(false);
      },
      true
    );
  }

  return (
    <SafeAreaView style={styles.container}>
      <View style={styles.headerRow}>
        <View style={{ flex: 1 }}>
          <Text accessibilityRole="header" style={styles.title}>{peladaName ? `Notificações · ${peladaName}` : 'Notificações'}</Text>
        </View>
        <IconButton name="arrow-back-outline" onPress={() => (router.canGoBack() ? router.back() : router.push('/peladas'))} />
      </View>

      {notifications.length > 0 && (
        <View style={styles.actionsRow}>
          {unreadCount > 0 && (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Marcar todas as notificações como lidas"
              style={[styles.markAllButton, markAllBusy && styles.markAllButtonDisabled]}
              onPress={handleMarkAllRead}
              disabled={markAllBusy}
            >
              <Ionicons name="checkmark-done-outline" size={16} color={colors.primary} />
              <Text style={styles.markAllText}>{markAllBusy ? 'Marcando...' : 'Ler todas'}</Text>
            </Pressable>
          )}
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Limpar notificações"
            style={[styles.markAllButton, clearBusy && styles.markAllButtonDisabled]}
            onPress={handleClearAll}
            disabled={clearBusy}
          >
            <Ionicons name="trash-outline" size={16} color={colors.danger} />
            <Text style={[styles.markAllText, { color: colors.danger }]}>
              {clearBusy ? 'Limpando...' : 'Limpar'}
            </Text>
          </Pressable>
        </View>
      )}

      {isPushSupported() && !pushEnabled && (
        <Pressable accessibilityRole="button"
          style={styles.pushBanner}
          onPress={handleEnablePush}
          disabled={pushBusy}
        >
          <Ionicons name="notifications-outline" size={18} color={colors.primary} />
          <Text style={styles.pushBannerText}>
            {pushBusy ? 'Ativando...' : 'Ativar notificações push neste dispositivo'}
          </Text>
        </Pressable>
      )}

      {isPushSupported() && pushEnabled && (
        <View style={styles.pushReadyBanner}>
          <Ionicons name="notifications" size={18} color={colors.primary} />
          <View style={{ flex: 1 }}>
            <Text style={styles.pushReadyTitle}>Notificações ativas neste dispositivo</Text>
            <Text style={styles.pushReadyText}>Receba avisos mesmo com o app fechado.</Text>
          </View>
          <Pressable
            accessibilityRole="button"
            style={[styles.pushTestButton, pushTestBusy && styles.markAllButtonDisabled]}
            onPress={handleTestPush}
            disabled={pushTestBusy}
          >
            <Text style={styles.pushTestText}>{pushTestBusy ? 'Enviando...' : 'Testar'}</Text>
          </Pressable>
        </View>
      )}

      <ScrollView refreshControl={pullRefresh} contentContainerStyle={styles.scroll}>
        {!loading && notifications.length === 0 ? (
          <View style={styles.emptyWrap}>
            <Ionicons name="notifications-outline" size={40} color={colors.textMuted} />
            <Text style={styles.emptyText}>
              Nenhuma notificação ainda. Confirmações, aberturas de pelada e lembretes de
              pagamento aparecem aqui.
            </Text>
          </View>
        ) : (
          notifications.map((entry) => (
            <Pressable accessibilityRole="button"
              key={entry.id}
              style={[styles.card, !entry.readAt && styles.cardUnread]}
              onPress={() => handlePress(entry)}
            >
              <Ionicons
                // Tipo que o SERVIDOR já manda e este cliente ainda não conhece
                // (o banco anda na frente de quem não atualizou o app): sem o
                // padrão, o ícone vinha `undefined` e o aviso aparecia torto.
                name={ICON_BY_TYPE[entry.type] ?? 'notifications-outline'}
                size={20}
                color={entry.readAt ? colors.textSecondary : colors.primary}
              />
              <View style={{ flex: 1 }}>
                <Text style={styles.cardTitle}>{entry.title}</Text>
                <Text style={styles.cardBody}>{entry.body}</Text>
                <Text style={styles.cardWhen}>{formatWhen(entry.createdAt)}</Text>
              </View>
              {!entry.readAt && <View style={styles.unreadDot} />}
            </Pressable>
          ))
        )}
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
  actionsRow: { flexDirection: 'row', gap: 8, marginBottom: spacing.sm },
  markAllButton: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: spacing.sm,
    paddingVertical: 8,
    borderRadius: radii.md,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
  },
  markAllButtonDisabled: { opacity: 0.55 },
  markAllText: { fontSize: 12, fontWeight: '700', color: colors.primary },
  pushBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: colors.surface,
    borderRadius: radii.lg,
    borderWidth: 1,
    borderColor: colors.primary,
    padding: spacing.md,
    marginBottom: spacing.sm,
  },
  pushBannerText: { fontSize: fontSizes.label, fontWeight: '600', color: colors.textPrimary, flex: 1 },
  pushReadyBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: colors.primaryMuted,
    borderRadius: radii.lg,
    padding: spacing.md,
    marginBottom: spacing.sm,
  },
  pushReadyTitle: { fontSize: fontSizes.label, fontWeight: '700', color: colors.textPrimary },
  pushReadyText: { fontSize: fontSizes.caption, color: colors.textSecondary, marginTop: 2 },
  pushTestButton: { backgroundColor: colors.primary, borderRadius: radii.md, paddingHorizontal: 11, paddingVertical: 7 },
  pushTestText: { color: colors.bg, fontSize: 12, fontWeight: '800' },
  scroll: { paddingBottom: spacing.xl, gap: spacing.sm },
  emptyWrap: { alignItems: 'center', gap: spacing.sm, paddingTop: spacing.xl * 2 },
  emptyText: {
    color: colors.textSecondary,
    fontSize: 14,
    textAlign: 'center',
    paddingHorizontal: spacing.lg,
  },
  card: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 10,
    backgroundColor: colors.surface,
    borderRadius: radii.lg,
    borderWidth: 1,
    borderColor: colors.border,
    padding: spacing.md,
    marginBottom: spacing.sm,
  },
  cardUnread: { borderColor: colors.primary },
  cardTitle: { fontSize: 14, fontWeight: '700', color: colors.textPrimary },
  cardBody: { fontSize: fontSizes.label, color: colors.textSecondary, marginTop: 2 },
  cardWhen: { fontSize: fontSizes.caption, color: colors.textMuted, marginTop: 4 },
  unreadDot: { width: 8, height: 8, borderRadius: 4, backgroundColor: colors.primary, marginTop: 4 },
});
