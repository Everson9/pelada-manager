import { useEffect, useState } from 'react';
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { router, useLocalSearchParams } from 'expo-router';
import Ionicons from '@expo/vector-icons/Ionicons';

import { supabase } from '@/src/lib/supabase';
import { confirmAction } from '@/src/lib/confirm';
import { AnimatedButton } from '@/src/components/AnimatedButton';
import { TribunalScreenHeader } from '@/src/components/TribunalScreenHeader';
import { useTribunalRound } from '@/src/state/useTribunalRound';
import { colors, radii, spacing } from '@/src/theme/colors';

import { CONTESTABLE_FIELDS as FIELDS } from '@/src/lib/contestableFields';
import { usePullRefresh } from '@/src/components/usePullRefresh';
import { fontSizes } from '@/src/theme/typography';

interface PendingContestation {
  id: string;
  member_id: string;
  changes: Record<string, number>;
  status: string;
  member_name?: string;
}

export default function MercadoContestarScreenContent() {
  const pullRefresh = usePullRefresh();
  const { historyId } = useLocalSearchParams<{ historyId?: string }>();
  const { redirect, data } = useTribunalRound(historyId);
  const [values, setValues] = useState<Record<string, number>>({});
  const [myPending, setMyPending] = useState<PendingContestation | null>(null);
  const [orgPending, setOrgPending] = useState<PendingContestation[]>([]);
  const [loaded, setLoaded] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [resolvingId, setResolvingId] = useState<string | null>(null);

  const entryId = data?.entry.id;
  const myMemberId = data?.myMember?.id;
  const canManage = data?.canManage ?? false;

  const myRow = data?.entry.participants.find((p) => p.memberId === myMemberId);

  useEffect(() => {
    if (!myRow) return;
    setValues({
      gols_dia: myRow.golsDia,
      assistencias_dia: myRow.assistenciasDia,
      faltas_dia: myRow.faltasDia,
      desarmes_dia: myRow.desarmesDia,
      defesas_dificeis_dia: myRow.defesasDificeisDia,
      defesas_dia: myRow.defesasDia ?? 0,
      dribles_dia: myRow.driblesDia ?? 0,
    });
  }, [
    myRow?.memberId,
    myRow?.golsDia,
    myRow?.assistenciasDia,
    myRow?.faltasDia,
    myRow?.desarmesDia,
    myRow?.defesasDificeisDia,
    myRow?.defesasDia,
    myRow?.driblesDia,
  ]);

  // Puxa o histórico ao abrir a tela.
  //
  // Os números aqui saem da cópia local; quando a diretoria aprova uma
  // contestação, quem muda é o servidor. Sem este pull, o jogador abria a tela
  // depois da aprovação e continuava vendo o número velho — foi exatamente o
  // que apareceu no teste do dono ("aprovei e no celular continuou 0").
  const puxar = data?.refreshFromRemote;
  useEffect(() => {
    void puxar?.();
    // Só na montagem: `refreshFromRemote` reescreve o estado global, e segui-lo
    // como dependência viraria laço de sincronia.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (!entryId) return;
    let cancelled = false;
    (async () => {
      const queries = [
        myMemberId
          ? supabase
              .from('stat_contestations')
              .select('id, member_id, changes, status')
              .eq('history_id', entryId)
              .eq('member_id', myMemberId)
              .eq('status', 'pending')
              .maybeSingle()
          : Promise.resolve({ data: null }),
        canManage
          ? supabase
              .from('stat_contestations')
              .select('id, member_id, changes, status')
              .eq('history_id', entryId)
              .eq('status', 'pending')
          : Promise.resolve({ data: [] }),
      ] as const;
      const [{ data: mine }, { data: pending }] = await Promise.all(queries);
      if (cancelled) return;
      setMyPending((mine as PendingContestation | null) ?? null);
      const withNames = ((pending as PendingContestation[] | null) ?? []).map((c) => ({
        ...c,
        member_name: data?.entry.participants.find((p) => p.memberId === c.member_id)?.name ?? 'Jogador',
      }));
      setOrgPending(withNames);
      setLoaded(true);
    })();
    return () => {
      cancelled = true;
    };
  }, [entryId, myMemberId, canManage]);

  if (redirect) return redirect;
  if (!data) return null;
  const { entry, activePelada, activeEvent, iPlayed } = data;

  function adjust(key: string, delta: number) {
    setValues((prev) => ({ ...prev, [key]: Math.max(0, (prev[key] ?? 0) + delta) }));
  }

  async function submit() {
    if (!myRow || submitting) return;
    const changes: Record<string, number> = {};
    for (const f of FIELDS) {
      // `?? 0` nos dois lados: dado em cache local de antes de defesas_dia/
      // dribles_dia existirem não tem essas chaves (undefined), enquanto
      // `values` já nasce normalizado pra 0 no efeito de carga — sem
      // normalizar aqui também, `0 !== undefined` marcava "mudou" mesmo sem
      // o usuário ter tocado em nada.
      const current = (myRow as unknown as Record<string, number | undefined>)[toCamel(f.key)] ?? 0;
      if ((values[f.key] ?? 0) !== current) {
        changes[f.key] = values[f.key] ?? 0;
      }
    }
    if (Object.keys(changes).length === 0) {
      confirmAction('Nada mudou', 'Ajusta pelo menos um número antes de enviar.', 'OK', () => {});
      return;
    }
    confirmAction(
      'Enviar contestação?',
      'A diretoria vai revisar e aprovar ou recusar. Uma contestação pendente sua é substituída por essa.',
      'Enviar',
      async () => {
        setSubmitting(true);
        const { error } = await supabase.rpc('submit_stat_contestation', {
          p_history_id: entry.id,
          p_changes: changes,
        });
        setSubmitting(false);
        if (error) {
          confirmAction('Não deu', error.message ?? 'Não foi possível enviar agora.', 'OK', () => {});
          return;
        }
        setMyPending({ id: 'pending', member_id: myMemberId!, changes, status: 'pending' });
      }
    );
  }

  async function resolve(id: string, approve: boolean) {
    if (resolvingId) return;
    setResolvingId(id);
    const { error } = await supabase.rpc('resolve_stat_contestation', { p_id: id, p_approve: approve });
    setResolvingId(null);
    if (error) {
      confirmAction('Não deu', error.message ?? 'Não foi possível resolver agora.', 'OK', () => {});
      return;
    }
    setOrgPending((prev) => prev.filter((c) => c.id !== id));
  }

  const contestarEnabled = activePelada.contestarStatsEnabled ?? true;

  return (
    <SafeAreaView style={styles.container}>
      <TribunalScreenHeader title="Contestar meus dados" peladaId={activePelada.id} canManage={canManage} activeEvent={activeEvent} historyId={historyId} votingClosed={data.closed} />
      <ScrollView refreshControl={pullRefresh} contentContainerStyle={styles.scroll}>
        {!contestarEnabled ? (
          <Text style={styles.hint}>A diretoria desativou as contestações de estatística nessa pelada.</Text>
        ) : !iPlayed ? (
          <Text style={styles.hint}>Só quem jogou esta rodada tem dados pra contestar.</Text>
        ) : data.closed ? (
          // Mesma janela do Tribunal (voting_closes_at) — o servidor já
          // recusa depois desse prazo (20260817005000); travar aqui evita
          // preencher tudo pra levar erro só na hora de enviar. Uma
          // contestação já enviada antes do fechamento continua visível pra
          // diretoria resolver — só o envio de NOVA contestação é bloqueado.
          <Text style={styles.hint}>
            A janela do Tribunal desta rodada já fechou — não dá mais pra contestar.
            {myPending ? ' Sua contestação enviada antes do fechamento continua pendente de aprovação.' : ''}
          </Text>
        ) : !loaded ? (
          <ActivityIndicator color={colors.primary} style={{ marginTop: spacing.lg }} />
        ) : (
          <View style={styles.card}>
            <Text style={styles.sectionKicker}>MINHAS ESTATÍSTICAS</Text>
            <Text style={styles.cardHint}>
              Achou algum número errado? Ajusta aqui e manda pra diretoria aprovar.
            </Text>
            {myPending ? (
              <View style={styles.pendingBanner}>
                <Ionicons name="time-outline" size={16} color={colors.warning} />
                <Text style={styles.pendingText}>
                  Você já tem uma contestação pendente — enviar de novo substitui ela.
                </Text>
              </View>
            ) : null}
            {FIELDS.map((f) => (
              <View key={f.key} style={styles.statRow}>
                <Ionicons name={f.icon} size={16} color={colors.textSecondary} />
                <Text style={styles.statLabel}>{f.label}</Text>
                <Pressable accessibilityRole="button" accessibilityLabel={`Diminuir ${f.label}`} style={styles.stepButton} onPress={() => adjust(f.key, -1)} hitSlop={6}>
                  <Ionicons name="remove" size={16} color={colors.textPrimary} />
                </Pressable>
                <Text style={styles.statValue}>{values[f.key] ?? 0}</Text>
                <Pressable accessibilityRole="button" accessibilityLabel={`Aumentar ${f.label}`} style={styles.stepButton} onPress={() => adjust(f.key, 1)} hitSlop={6}>
                  <Ionicons name="add" size={16} color={colors.textPrimary} />
                </Pressable>
              </View>
            ))}
            <AnimatedButton
              label="Enviar contestação"
              loading={submitting}
              onPress={submit}
              style={{ marginTop: spacing.sm }}
            />
          </View>
        )}

        {/* A fila de aprovação saiu daqui pra tela própria: enterrada no rodapé
            de uma tela chamada "Contestar MEUS dados", ninguém da diretoria
            adivinhava que era ali que se resolvia o dos outros. O que fica é o
            aviso de que há gente esperando, com o caminho. */}
        {canManage && orgPending.length > 0 && (
          <Pressable accessibilityRole="button" style={styles.orgLink} onPress={() => router.push('/mercado/aprovar-contestacoes' as never)}>
            <Ionicons name="clipboard-outline" size={18} color={colors.warning} />
            <View style={{ flex: 1, minWidth: 0 }}>
              <Text style={styles.orgLinkTitle}>
                {orgPending.length} contestação{orgPending.length === 1 ? '' : 'ões'} esperando sua decisão
              </Text>
              <Text style={styles.orgLinkHint}>Abrir a fila de aprovação da diretoria</Text>
            </View>
            <Ionicons name="chevron-forward" size={18} color={colors.textMuted} />
          </Pressable>
        )}
      </ScrollView>
    </SafeAreaView>
  );
}

function toCamel(snake: string): string {
  return snake.replace(/_([a-z])/g, (_, c) => c.toUpperCase());
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: colors.bg, paddingHorizontal: spacing.lg },
  scroll: { paddingBottom: spacing.xl, gap: spacing.sm },
  hint: { color: colors.textSecondary, fontSize: fontSizes.label, lineHeight: 19, textAlign: 'center', backgroundColor: colors.surface, borderRadius: radii.md, borderWidth: 1, borderColor: colors.border, padding: spacing.md },
  card: {
    backgroundColor: colors.surfaceRaised,
    borderRadius: radii.lg,
    borderWidth: 1,
    borderColor: colors.border,
    padding: spacing.lg,
    gap: spacing.sm,
  },
  sectionKicker: { color: colors.primary, fontSize: fontSizes.caption, fontWeight: '900', letterSpacing: 1.1 },
  orgLink: { alignItems: 'center', backgroundColor: `${colors.warning}14`, borderColor: `${colors.warning}55`, borderWidth: 1, borderRadius: radii.md, flexDirection: 'row', gap: spacing.sm, padding: spacing.md },
  orgLinkTitle: { color: colors.textPrimary, fontSize: 14, fontWeight: '800' },
  orgLinkHint: { color: colors.textSecondary, fontSize: 12, marginTop: 1 },
  cardHint: { fontSize: fontSizes.label, lineHeight: 18, color: colors.textSecondary, marginBottom: spacing.xs },
  pendingBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: `${colors.warning}1A`,
    borderWidth: 1,
    borderColor: `${colors.warning}55`,
    borderRadius: radii.md,
    padding: spacing.sm,
  },
  pendingText: { flex: 1, color: colors.warning, fontSize: 12, fontWeight: '700' },
  statRow: { flexDirection: 'row', alignItems: 'center', gap: 8, backgroundColor: colors.bg, borderRadius: radii.md, borderWidth: 1, borderColor: colors.border, padding: spacing.sm },
  statLabel: { flex: 1, fontSize: 14, fontWeight: '700', color: colors.textPrimary },
  stepButton: {
    width: 28,
    height: 28,
    borderRadius: radii.pill,
    backgroundColor: colors.surfaceRaised,
    borderWidth: 1,
    borderColor: colors.border,
    alignItems: 'center',
    justifyContent: 'center',
  },
  statValue: { width: 24, textAlign: 'center', fontSize: fontSizes.body, fontWeight: '800', color: colors.textPrimary },
  pendingCard: {
    backgroundColor: colors.bg,
    borderRadius: radii.md,
    borderWidth: 1,
    borderColor: colors.border,
    padding: spacing.sm,
    gap: 8,
  },
  pendingName: { fontSize: 14, fontWeight: '800', color: colors.textPrimary },
  changesList: { gap: 2 },
  changeItem: { fontSize: 12, color: colors.textSecondary },
  changeValue: { color: colors.textPrimary, fontWeight: '800' },
  resolveRow: { flexDirection: 'row', gap: 8 },
});
