import { useCallback, useRef, useEffect, useState } from 'react';
import { ActivityIndicator, RefreshControl, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Redirect, useLocalSearchParams } from 'expo-router';
import Ionicons from '@expo/vector-icons/Ionicons';

import { supabase } from '@/src/lib/supabase';
import { canalUnico } from '@/src/lib/realtime';
import { confirmAction } from '@/src/lib/confirm';
import { AnimatedButton } from '@/src/components/AnimatedButton';
import { TribunalScreenHeader } from '@/src/components/TribunalScreenHeader';
import { useTribunalRound } from '@/src/state/useTribunalRound';
import { CONTESTABLE_FIELDS } from '@/src/lib/contestableFields';
import { colors, radii, spacing } from '@/src/theme/colors';
import { fontSizes } from '@/src/theme/typography';

interface PendingContestation {
  id: string;
  member_id: string;
  changes: Record<string, number>;
  status: string;
  created_at?: string;
  member_name?: string;
}

/**
 * Fila de contestações pra diretoria aprovar ou recusar.
 *
 * Nasceu separada de "Contestar meus dados" porque estava enterrada no rodapé
 * daquela tela: o nome dela é sobre os SEUS números, então ninguém adivinhava
 * que era ali que se resolvia o dos outros — e nada avisava que havia gente
 * esperando. Aqui a tela tem dono (só diretoria vê), o Tribunal mostra o
 * contador na porta, e a lista se atualiza sozinha quando chega contestação
 * nova, sem precisar sair e voltar.
 */
export default function MercadoAprovarContestacoesScreenContent() {
  const { historyId } = useLocalSearchParams<{ historyId?: string }>();
  const { redirect, data } = useTribunalRound(historyId);
  const [pendentes, setPendentes] = useState<PendingContestation[]>([]);
  const [loaded, setLoaded] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [resolvingId, setResolvingId] = useState<string | null>(null);

  const entryId = data?.entry.id;
  const canManage = data?.canManage ?? false;
  const participants = data?.entry.participants;
  // `participants` é array novo a cada HYDRATE (todo pull, todo evento de
  // realtime). Com ele nas dependências, `carregar` mudava de identidade a
  // cada hidratação, o efeito abaixo derrubava e recriava o canal, e cada
  // recriação queimava um slot de Realtime — o recurso mais escasso do plano
  // free. O nome do jogador é lido do ref no momento de montar a lista.
  const participantsRef = useRef(participants);
  participantsRef.current = participants;

  const carregar = useCallback(async () => {
    if (!entryId || !canManage) return;
    const { data: rows } = await supabase
      .from('stat_contestations')
      .select('id, member_id, changes, status, created_at')
      .eq('history_id', entryId)
      .eq('status', 'pending')
      .order('created_at', { ascending: true });
    setPendentes(
      (rows ?? []).map((c) => ({
        ...(c as PendingContestation),
        member_name: participantsRef.current?.find((p) => p.memberId === c.member_id)?.name ?? 'Jogador',
      }))
    );
    setLoaded(true);
  }, [entryId, canManage]);

  useEffect(() => {
    void carregar();
  }, [carregar]);

  // Chega contestação nova enquanto a tela está aberta? Ela aparece sozinha.
  // Sem isto, a diretoria só via o que existia no momento em que abriu — e o
  // aviso de "tem gente esperando" ficava mentindo até alguém recarregar.
  useEffect(() => {
    if (!entryId || !canManage) return;
    const canal = canalUnico(`contestacoes-${entryId}`)
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'stat_contestations', filter: `history_id=eq.${entryId}` },
        () => void carregar()
      )
      .subscribe();
    return () => {
      void supabase.removeChannel(canal);
    };
  }, [entryId, canManage, carregar]);

  if (redirect) return redirect;
  if (!data) return null;
  const { activePelada, activeEvent, refreshFromRemote } = data;

  // Tela de diretoria: quem não é não tem o que fazer aqui.
  if (!canManage) return <Redirect href="/mercado" />;

  async function resolver(id: string, aprovar: boolean) {
    if (resolvingId) return;
    setResolvingId(id);
    const { error } = await supabase.rpc('resolve_stat_contestation', { p_id: id, p_approve: aprovar });
    if (error) {
      setResolvingId(null);
      confirmAction('Não deu', error.message ?? 'Não foi possível resolver agora.', 'OK', () => {});
      return;
    }
    setPendentes((prev) => prev.filter((c) => c.id !== id));
    // Aprovar reescreve `pelada_history_participants` no SERVIDOR, mas as telas
    // do Tribunal desenham a cópia local do histórico. Sem puxar de novo, o
    // número aprovado continua o antigo na tela — foi o que apareceu no teste
    // do dono: aprovou e o celular seguiu mostrando zero.
    await refreshFromRemote();
    setResolvingId(null);
  }

  return (
    <SafeAreaView style={styles.container}>
      <TribunalScreenHeader
        title="Aprovar contestações"
        peladaId={activePelada.id}
        canManage
        activeEvent={activeEvent}
        historyId={historyId}
        votingClosed={data.closed}
      />
      <ScrollView
        contentContainerStyle={styles.scroll}
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            tintColor={colors.primary}
            onRefresh={async () => {
              setRefreshing(true);
              await carregar();
              setRefreshing(false);
            }}
          />
        }
      >
        <View style={styles.card}>
          <Text style={styles.kicker}>COMO FUNCIONA</Text>
          <Text style={styles.hint}>
            Quem jogou pode pedir correção dos próprios números em "Contestar dados". O pedido cai
            aqui e só vale depois que a diretoria decide.
            {'\n\n'}
            <Text style={styles.hintStrong}>Aprovar</Text> substitui os números no histórico da
            rodada — o que muda o Ranking e os destaques.{' '}
            <Text style={styles.hintStrong}>Recusar</Text> deixa tudo como está.
            {'\n\n'}
            Contestação nova aparece aqui sozinha, sem precisar sair e voltar.
          </Text>
        </View>

        {!loaded ? (
          <ActivityIndicator color={colors.primary} style={{ marginTop: spacing.lg }} />
        ) : pendentes.length === 0 ? (
          <View style={styles.vazio}>
            <Ionicons name="checkmark-done-outline" size={26} color={colors.primary} />
            <Text style={styles.vazioTitulo}>Nada pendente</Text>
            <Text style={styles.hint}>
              Ninguém contestou os números desta rodada. Se alguém contestar, aparece aqui e você
              recebe um aviso.
            </Text>
          </View>
        ) : (
          <View style={styles.card}>
            <Text style={[styles.kicker, { color: colors.warning }]}>
              {pendentes.length} ESPERANDO SUA DECISÃO
            </Text>
            {pendentes.map((c) => (
              <View key={c.id} style={styles.pedido}>
                <Text style={styles.nome}>{c.member_name}</Text>
                <Text style={styles.pedidoHint}>pediu estes números:</Text>
                <View style={styles.mudancas}>
                  {Object.entries(c.changes).map(([key, value]) => {
                    const campo = CONTESTABLE_FIELDS.find((f) => f.key === key);
                    return (
                      <Text key={key} style={styles.mudanca}>
                        {campo?.label ?? key}: <Text style={styles.valor}>{value}</Text>
                      </Text>
                    );
                  })}
                </View>
                <View style={styles.acoes}>
                  <AnimatedButton
                    label="Aprovar"
                    style={{ flex: 1 }}
                    disabled={resolvingId === c.id}
                    onPress={() =>
                      confirmAction(
                        `Aprovar contestação de ${c.member_name}?`,
                        'Os números vão substituir os dados dessa rodada no histórico.',
                        'Aprovar',
                        () => resolver(c.id, true)
                      )
                    }
                  />
                  <AnimatedButton
                    label="Recusar"
                    variant="secondary"
                    textStyle={{ color: colors.danger }}
                    style={{ flex: 1 }}
                    disabled={resolvingId === c.id}
                    onPress={() =>
                      confirmAction(
                        `Recusar contestação de ${c.member_name}?`,
                        'Os dados atuais ficam como estão.',
                        'Recusar',
                        () => resolver(c.id, false)
                      )
                    }
                  />
                </View>
              </View>
            ))}
          </View>
        )}
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: colors.bg, paddingHorizontal: spacing.lg },
  scroll: { paddingBottom: spacing.xl, gap: spacing.sm },
  card: { backgroundColor: colors.surfaceRaised, borderColor: colors.border, borderWidth: 1, borderRadius: radii.lg, gap: spacing.sm, padding: spacing.lg },
  kicker: { color: colors.primary, fontSize: fontSizes.caption, fontWeight: '900', letterSpacing: 1.1 },
  hint: { color: colors.textSecondary, fontSize: fontSizes.label, lineHeight: 19 },
  hintStrong: { color: colors.textPrimary, fontWeight: '800' },
  vazio: { alignItems: 'center', backgroundColor: colors.surface, borderColor: colors.border, borderWidth: 1, borderRadius: radii.lg, gap: 6, padding: spacing.lg },
  vazioTitulo: { color: colors.textPrimary, fontSize: fontSizes.body, fontWeight: '800' },
  pedido: { backgroundColor: colors.surface, borderColor: colors.border, borderWidth: 1, borderRadius: radii.md, gap: 6, padding: spacing.md },
  nome: { color: colors.textPrimary, fontSize: fontSizes.body, fontWeight: '800' },
  pedidoHint: { color: colors.textMuted, fontSize: 12 },
  mudancas: { gap: 2 },
  mudanca: { color: colors.textSecondary, fontSize: fontSizes.label },
  valor: { color: colors.primary, fontWeight: '900' },
  acoes: { flexDirection: 'row', gap: spacing.sm, marginTop: 4 },
});
