import { RefreshControl, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useState } from 'react';
import { Redirect, router } from 'expo-router';
import { SafeAreaView } from 'react-native-safe-area-context';
import Ionicons from '@expo/vector-icons/Ionicons';

import { AnimatedButton } from '@/src/components/AnimatedButton';
import { IconButton } from '@/src/components/IconButton';
import { NextTeamsQueue, type SlotRef } from '@/src/components/matchday/NextTeamsQueue';
import { effectiveSorteioOptions } from '@/src/state/proEntitlement';
import { priorityOrder } from '@/src/lib/drawOrder';
import { useAppState } from '@/src/state/AppStateContext';
import { useAuth } from '@/src/state/AuthContext';
import { useGoalkeeperMemberIds } from '@/src/state/useGoalkeeperMemberIds';
import { buildNextTeams, completeNextTeam, indicesTrancados, placeInNextTeams, toOverride } from '@/src/lib/nextTeams';
import { colors, radii, spacing } from '@/src/theme/colors';
import { fontSizes, typography } from '@/src/theme/typography';

/**
 * A fila dos próximos times, em tela própria (PTE-01).
 *
 * Nasceu embutida na tela do dia de jogo e o dono recusou na hora: aquela tela
 * já carrega check-in, times em quadra, cronômetro e estatística, e mais um
 * bloco expansível ali virava ruído. Aqui a fila tem a tela inteira — os times
 * cabem sem espremer e as vagas vazias viram alvo de dedo de verdade.
 *
 * O dia de jogo guarda só um atalho com o resumo.
 */
export default function ProximosTimesScreenContent() {
  const { session, loaded: authLoaded } = useAuth();
  const {
    state,
    activePelada,
    activeEvent,
    loaded,
    roleFor,
    isPeladaPro,
    setProximosTimes,
    alternarTrancaProximoTime,
    assignTeamManual,
    refreshFromRemote,
  } = useAppState();
  const [atualizando, setAtualizando] = useState(false);
  const [goalkeeperMemberIds] = useGoalkeeperMemberIds(activePelada, state.members);

  if (authLoaded && !session) return <Redirect href="/login" />;
  if (!loaded) return null;
  if (!activePelada) return <Redirect href="/peladas" />;

  const role = roleFor(activePelada.id);
  const canManage = role === 'dono' || role === 'diretoria';
  const teamSize = activeEvent?.teamSize ?? 0;
  const nameById = new Map(
    state.members.filter((m) => m.peladaId === activePelada.id).map((m) => [m.id, m.name])
  );
  const fotoById = new Map(
    state.members.filter((m) => m.peladaId === activePelada.id).map((m) => [m.id, m.fotoUrl])
  );

  const esperando =
    activeEvent?.participants.filter((p) => p.presente && p.teamId == null && !p.foraDaRotacao) ?? [];
  // Mesmo critério de desempate que o sorteio aplica — o previsor não pode
  // prometer uma ordem que o motor não vai seguir.
  const useChegada = effectiveSorteioOptions(activePelada, isPeladaPro(activePelada.id)).ordemChegada;
  const teams = buildNextTeams({
    waiting: esperando,
    teamSize,
    override: activeEvent?.proximosTimes ?? null,
    useChegada,
    goalkeeperMemberIds,
  });

  // Há edição manual em vigor — é só o que habilita o "voltar pra sugestão".
  const filaSalva = (activeEvent?.proximosTimes?.length ?? 0) > 0;
  // PTE-07 — quais times exibidos estão trancados. A tranca é guardada pelo
  // elenco do bloco, não pelo índice: a fila reordena a cada apito.
  const trancados = indicesTrancados(teams, activeEvent?.proximosTimesTrancados ?? null);

  function salvar(next: string[][]) {
    setProximosTimes(next.length > 0 ? next : null);
  }

  // Vaga aberta AGORA — um time saiu e ninguém entrou ainda. Nesse estado a
  // entrada automática não serve: ela roda no fim da partida, e o fim da
  // partida já passou. Sem este botão o organizador montaria o time aqui e
  // nada aconteceria, que é pior do que não ter a tela.
  const emQuadraA = activeEvent?.participants.filter((p) => p.teamId === 'A').length ?? 0;
  const emQuadraB = activeEvent?.participants.filter((p) => p.teamId === 'B').length ?? 0;
  const ladoVago: 'A' | 'B' | null =
    teamSize > 0 && emQuadraA < teamSize ? 'A' : teamSize > 0 && emQuadraB < teamSize ? 'B' : null;
  // Mesma regra do card do dia de jogo: a vaga guardada se fecha na hora de
  // pôr em quadra, com quem está livre agora.
  const primeiroBloco = teams[0] ?? [];
  const primeiroTime = completeNextTeam(
    primeiroBloco,
    priorityOrder(
      esperando.filter((p) => !primeiroBloco.includes(p.memberId)),
      undefined,
      useChegada
    ),
    goalkeeperMemberIds
  );
  const [escalando, setEscalando] = useState(false);
  const podeEscalarAgora = canManage && ladoVago != null && primeiroTime.length > 0 && !activeEvent?.match;

  async function escalarAgora() {
    if (!ladoVago || escalando) return;
    const goleiro = primeiroTime.find((id) => goalkeeperMemberIds.has(id));
    setEscalando(true);
    // Duas escritas independentes: se a primeira for recusada e o rollback
    // desfizer a entrada, a segunda ainda APAGAVA a fila montada à mão, sem
    // ninguém ter entrado em quadra. E, sem trava, dois toques repetiam as
    // duas.
    const erro = await assignTeamManual(ladoVago, primeiroTime, undefined, goleiro);
    setEscalando(false);
    if (erro) return;
    // A entrada consome a primeira posição, igual ao que RECORD_RESULT faz.
    const resto = teams.slice(1).map((t) => t.filter((id): id is string => id != null)).filter((t) => t.length > 0);
    setProximosTimes(resto.length > 0 ? resto : null);
  }

  // Vaga do gol em aberto no time que entra a seguir — sem isto o dono vê um
  // buraco na fila e não tem como saber que ele é deliberado.
  const golGuardado = (teams[0]?.[0] ?? null) == null && teams.length > 0;

  const voltar = () => (router.canGoBack() ? router.back() : router.push('/matchday'));

  return (
    <SafeAreaView style={styles.container}>
      <View style={styles.headerRow}>
        <View style={{ flex: 1 }}>
          <Text accessibilityRole="header" style={styles.title}>Próximos times</Text>
          <Text style={styles.subtitle} numberOfLines={1}>
            {activePelada.name}
          </Text>
        </View>
        <IconButton name="arrow-back-outline" onPress={voltar} />
      </View>

      {teamSize === 0 ? (
        <Vazio texto="Defina quantos jogadores por time antes de montar a fila." />
      ) : teams.length === 0 ? (
        <Vazio texto="Ninguém esperando na fila ainda." />
      ) : (
        <ScrollView
          contentContainerStyle={styles.body}
          // Puxar pra baixo pra atualizar. O canal realtime desta tela pode
          // estar fechado (app em segundo plano, rede que caiu), e sem este
          // gesto a única saída era recarregar a página inteira.
          refreshControl={
            <RefreshControl
              refreshing={atualizando}
              tintColor={colors.primary}
              onRefresh={async () => {
                if (atualizando) return;
                setAtualizando(true);
                await refreshFromRemote();
                setAtualizando(false);
              }}
            />
          }
        >
          {/* A fila é PROPOSTA, não escalação: nada entra em quadra sozinho.
              O dono decidiu assim depois de ver a entrada automática rodando —
              ele quer dar uma revisada no time antes de pôr pra dentro. */}
          <Text style={styles.hint}>
            {canManage
              ? 'Esta é a ordem que o sorteio propõe — rodízio, quem esperou mais, e a vaga do gol é do goleiro. Toque em dois nomes para trocar, ou numa vaga vazia para escalar alguém. Montou o time do jeito que quer? Toque no cadeado: time trancado não muda mais, nem por engano nem pelo "voltar pra sugestão". Quando a partida acabar, você confere e põe o time em quadra.'
              : 'A ordem em que os times devem entrar, pelo critério do sorteio.'}
          </Text>
          {golGuardado && (
            <Text style={styles.hint}>
              A vaga do gol fica guardada porque não há goleiro livre agora — quem sair no fim da
              partida assume ela.
            </Text>
          )}
          <NextTeamsQueue
            bare
            teams={teams}
            teamSize={teamSize}
            canManage={canManage}
            nameOf={(id) => nameById.get(id) ?? '(sem nome)'}
            fotoOf={(id) => fotoById.get(id) ?? undefined}
            waiting={esperando}
            goalkeeperMemberIds={goalkeeperMemberIds}
            edited={filaSalva}
            trancados={trancados}
            onPlace={(memberId: string, at: SlotRef) => salvar(placeInNextTeams(teams, memberId, at))}
            onAplicarLote={(proximos) => salvar(proximos)}
            onAlternarTranca={(indiceTime) => {
              const membros = (teams[indiceTime] ?? []).filter((id): id is string => id != null);
              if (membros.length === 0) return;
              // Só se tranca o que está SALVO (o reducer recusa o resto), e o
              // dono trancando um bloco sugerido é o caso comum: ele olhou,
              // gostou e quer congelar. Gravar a fila antes transforma a
              // sugestão em intenção — as duas escritas são serializadas pela
              // fila do commitConfirmed, nesta ordem.
              if (!filaSalva) setProximosTimes(toOverride(teams));
              alternarTrancaProximoTime(membros);
            }}
            onReset={() => setProximosTimes(null)}
          />
          {podeEscalarAgora && (
            <View style={styles.acao}>
              <AnimatedButton
                label={escalando ? 'Colocando em quadra...' : `Pôr este time em quadra (Time ${ladoVago})`}
                onPress={escalarAgora}
                disabled={escalando}
              />
              <Text style={styles.acaoSub}>Entram os nomes do primeiro time, do jeito que estão aí.</Text>
            </View>
          )}
        </ScrollView>
      )}
    </SafeAreaView>
  );
}

function Vazio({ texto }: { texto: string }) {
  return (
    <View style={styles.emptyWrap}>
      <Ionicons name="people-outline" size={32} color={colors.textMuted} />
      <Text style={styles.emptyText}>{texto}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { backgroundColor: colors.bg, flex: 1, paddingHorizontal: spacing.md },
  headerRow: { alignItems: 'center', flexDirection: 'row', gap: spacing.sm, paddingVertical: spacing.md },
  title: { color: colors.textPrimary, fontFamily: typography.display, fontSize: fontSizes.title },
  subtitle: { color: colors.textSecondary, fontSize: fontSizes.label, marginTop: 2 },
  body: { gap: spacing.md, paddingBottom: spacing.xl },
  acao: { gap: 6 },
  acaoSub: { color: colors.textMuted, fontSize: fontSizes.caption, textAlign: 'center' },
  hint: { backgroundColor: colors.surface, borderRadius: radii.sm, color: colors.textMuted, fontSize: 12, lineHeight: 17, padding: spacing.sm },
  emptyWrap: { alignItems: 'center', flex: 1, gap: spacing.sm, justifyContent: 'center', padding: spacing.lg },
  emptyText: { color: colors.textMuted, fontSize: 14, textAlign: 'center' },
});
