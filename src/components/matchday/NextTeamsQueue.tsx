import { useState } from 'react';
import { Modal, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';

import { Avatar } from '@/src/components/Avatar';
import {
  moveManyToTeam,
  quantosSaemDoTime,
  removeFromNextTeams,
  swapManyBetweenTeams,
  toOverride,
  type NextTeamSlot,
} from '@/src/lib/nextTeams';
import { colors, radii, spacing } from '@/src/theme/colors';
import type { Participant } from '@/src/state/types';
import { fontSizes } from '@/src/theme/typography';

export type SlotRef = { team: number; slot: number };

/**
 * A fila dos próximos times (PTE-01 a PTE-05).
 *
 * Substitui o card de previsão somente-leitura, que mostrava UM time e só
 * ficava editável quando já havia vaga aberta — ou seja, no intervalo, com a
 * pelada inteira esperando o organizador decidir. Aqui a fila inteira aparece,
 * e é editável **com a bola rolando**.
 *
 * **A montagem é em lote** (29/08). Marcar é só marcar: tocar num nome
 * acende, tocar de novo apaga, e nada acontece até o segundo gesto. E cada
 * segundo gesto tem um significado só, nunca inferido:
 *
 * - **tocar no cabeçalho de um time = mover os marcados pra lá**, venham eles
 *   de outro time ou da lista de baixo;
 * - **apertar "Trocar N ↔ N" = trocar em par**, e esse botão só existe quando
 *   os marcados formam exatamente dois grupos do mesmo tamanho.
 *
 * A barra de baixo diz a frase inteira ANTES — inclusive quantos voltam pra
 * lista — e, depois de agir, vira "Desfazer". Um gesto que mexe em cinco
 * pessoas de uma vez precisa de volta em um toque; é isso que tira o medo, mais
 * do que qualquer aviso prévio.
 *
 * O motivo de existir: montar de um em um custava minutos em quadra. O dono
 * relatou tocar na vaga, procurar o nome, trocar, voltar e repetir, cinco vezes
 * para arrumar um time que ele já sabia de cabeça.
 */
export function NextTeamsQueue({
  teams,
  teamSize,
  canManage,
  bare = false,
  nameOf,
  fotoOf,
  waiting,
  goalkeeperMemberIds,
  edited,
  trancados,
  onPlace,
  onAplicarLote,
  onAlternarTranca,
  onReset,
}: {
  teams: NextTeamSlot[][];
  teamSize: number;
  canManage: boolean;
  /** Tela dedicada: sem moldura de card e sem recolher — a fila inteira é o
   *  conteúdo da tela, não um bloco espremido dentro do dia de jogo. */
  bare?: boolean;
  nameOf: (memberId: string) => string;
  fotoOf: (memberId: string) => string | undefined;
  /** Quem está livre pra ser escalado — alimenta o seletor da vaga vazia. */
  waiting: Participant[];
  goalkeeperMemberIds?: Set<string>;
  /** Há uma fila SALVA (`proximosTimes`) em vigor. Faz duas coisas: habilita o
   *  "voltar ao sorteio" (PTE-05) e, principalmente, decide se o primeiro
   *  bloco pode se chamar "Entra agora". Sem fila salva isto aqui é só uma
   *  prévia do que o sorteio proporia, e `RECORD_RESULT` não põe ninguém em
   *  quadra sozinho — prometer entrada automática seria mentira de tela. */
  edited: boolean;
  /** PTE-07 — índices dos times TRANCADOS: nada entra nem sai deles enquanto a
   *  tranca estiver de pé, e o "voltar pra sugestão" os preserva. */
  trancados?: Set<number>;
  onPlace: (memberId: string, at: SlotRef) => void;
  /** Grava a fila inteira de uma vez — é o que as ações em lote e o desfazer
   *  precisam: mover cinco pessoas em cinco chamadas deixaria estados
   *  intermediários visíveis e um desfazer que só volta um passo. */
  onAplicarLote: (proximos: string[][]) => void;
  /** Liga/desliga a tranca do time do índice dado. Ausente = tela sem tranca. */
  onAlternarTranca?: (indiceTime: number) => void;
  onReset: () => void;
}) {
  const [aberto, setAberto] = useState(bare);
  /** Quem está marcado, na ORDEM em que foi tocado — é essa ordem que forma os
   *  pares da troca. */
  const [marcados, setMarcados] = useState<string[]>([]);
  /** O que a fila era antes do último lote — e se ela era SUGESTÃO do sorteio,
   *  porque nesse caso desfazer tem que voltar a ser sugestão, não virar uma
   *  edição manual idêntica. */
  const [desfazer, setDesfazer] = useState<{ anterior: string[][]; eraSugestao: boolean; texto: string } | null>(null);
  const [escolhendo, setEscolhendo] = useState<SlotRef | null>(null);
  /** Quem está sendo redirecionado — o organizador aponta o time de destino na
   *  mão, e time trancado aparece apagado dizendo por quê. */
  const [redirecionando, setRedirecionando] = useState<string | null>(null);

  if (teams.length === 0) return null;

  const estaTrancadoOTime = (indice: number) => trancados?.has(indice) ?? false;

  const visiveis = aberto ? teams : teams.slice(0, 1);
  const naFila = new Set(teams.flat().filter((id): id is string => id != null));
  const disponiveis = waiting.filter((p) => !naFila.has(p.memberId));
  // Em que time da fila cada um está — o rótulo da lista de baixo sai daqui.
  const timeDe = new Map<string, number>();
  teams.forEach((time, i) => time.forEach((id) => id != null && timeDe.set(id, i)));

  const estaMarcado = (memberId: string) => marcados.includes(memberId);

  /** Marcar é SÓ marcar. Nada acontece até o segundo gesto. */
  function alternarMarca(memberId: string) {
    if (!canManage) return;
    // Ninguém sai de um time trancado por marcação — se pudesse ser marcado,
    // o próximo "mover pra cá" o arrancaria de lá sem aviso.
    const time = timeDe.get(memberId);
    if (time != null && estaTrancadoOTime(time)) return;
    setDesfazer(null);
    setMarcados((atual) =>
      atual.includes(memberId) ? atual.filter((id) => id !== memberId) : [...atual, memberId]
    );
  }

  /** Onde cada marcado está — é o que separa os grupos da troca em par. */
  const grupoDe = (memberId: string) => {
    const time = timeDe.get(memberId);
    return time == null ? 'lista' : `time-${time}`;
  };
  const gruposMarcados = new Map<string, string[]>();
  for (const id of marcados) {
    const chave = grupoDe(id);
    gruposMarcados.set(chave, [...(gruposMarcados.get(chave) ?? []), id]);
  }
  const ladosDaTroca = [...gruposMarcados.values()];
  // Trocar em par exige exatamente dois lados do mesmo tamanho. Fora disso o
  // botão continua na tela, apagado, dizendo o que falta — sumir sem explicar
  // é o que fazia o gesto parecer aleatório.
  const podeTrocarEmPar = ladosDaTroca.length === 2 && ladosDaTroca[0].length === ladosDaTroca[1].length;

  function moverMarcadosPara(indiceTime: number) {
    if (!canManage || marcados.length === 0 || estaTrancadoOTime(indiceTime)) return;
    const anterior = toOverride(teams);
    const saem = quantosSaemDoTime(teams, marcados, indiceTime, teamSize);
    onAplicarLote(moveManyToTeam(teams, marcados, indiceTime, teamSize));
    setDesfazer({
      anterior,
      eraSugestao: !edited,
      texto: `${marcados.length} ${marcados.length === 1 ? 'movido' : 'movidos'} pro ${rotuloDoTime(indiceTime)}${saem > 0 ? ` · ${saem} ${saem === 1 ? 'voltou' : 'voltaram'} pra lista` : ''}`,
    });
    setMarcados([]);
  }

  function trocarMarcadosEmPar() {
    if (!canManage || !podeTrocarEmPar) return;
    const anterior = toOverride(teams);
    onAplicarLote(swapManyBetweenTeams(teams, ladosDaTroca[0], ladosDaTroca[1]));
    setDesfazer({ anterior, eraSugestao: !edited, texto: `${ladosDaTroca[0].length} trocados de lugar` });
    setMarcados([]);
  }

  function tocar(ref: SlotRef, ocupada: boolean, memberId?: string) {
    if (!canManage || estaTrancadoOTime(ref.team)) return;
    // Vaga vazia com gente marcada: o destino é o time dessa vaga, igual a
    // tocar no cabeçalho dele.
    if (!ocupada && marcados.length > 0) {
      moverMarcadosPara(ref.team);
      return;
    }
    if (!ocupada) {
      setEscolhendo(ref);
      return;
    }
    if (memberId) alternarMarca(memberId);
  }

  /** Manda UMA pessoa para o time escolhido — o botão do lado do nome. Existe
   *  porque marcar-e-tocar-no-time é ótimo para lote e caro para um nome só:
   *  em quadra, o organizador quer "esse aí vai pro 3º" em dois toques, e a
   *  lista diz na cara qual time não aceita e por quê. */
  function redirecionarPara(memberId: string, indiceTime: number) {
    if (!canManage || estaTrancadoOTime(indiceTime)) return;
    const anterior = toOverride(teams);
    const saem = quantosSaemDoTime(teams, [memberId], indiceTime, teamSize);
    onAplicarLote(moveManyToTeam(teams, [memberId], indiceTime, teamSize));
    setDesfazer({
      anterior,
      eraSugestao: !edited,
      texto: `${nameOf(memberId)} foi pro ${rotuloDoTime(indiceTime)}${saem > 0 ? ` · ${saem} ${saem === 1 ? 'voltou' : 'voltaram'} pra lista` : ''}`,
    });
    setMarcados([]);
    setRedirecionando(null);
  }

  function tirarDaFila(memberId: string) {
    if (!canManage) return;
    const time = timeDe.get(memberId);
    if (time != null && estaTrancadoOTime(time)) return;
    const anterior = toOverride(teams);
    onAplicarLote(removeFromNextTeams(teams, memberId));
    setDesfazer({ anterior, eraSugestao: !edited, texto: `${nameOf(memberId)} saiu da fila` });
    setRedirecionando(null);
  }

  function rotuloDoTime(indice: number) {
    return indice === 0 ? 'time que entra a seguir' : `${indice + 1}º time`;
  }

  return (
    <View style={bare ? styles.bare : styles.card}>
      {!bare && (
        <Pressable accessibilityRole="button" style={styles.head} onPress={() => setAberto((v) => !v)}>
          <View style={{ flex: 1 }}>
            <Text style={styles.cardTitle}>Próximos times</Text>
            <Text style={styles.hint}>
              {aberto
                ? `${teams.length} time${teams.length === 1 ? '' : 's'} na fila`
                : `Toque para ver os ${teams.length} times`}
              {canManage ? ' · toque em dois nomes para trocar' : ''}
            </Text>
          </View>
          <Ionicons name={aberto ? 'chevron-up' : 'chevron-down'} size={18} color={colors.textSecondary} />
        </Pressable>
      )}

      {visiveis.map((time, indiceTime) => {
        const trancado = estaTrancadoOTime(indiceTime);
        return (
        <View key={indiceTime} style={[styles.team, indiceTime === 0 && styles.teamNext, trancado && styles.teamTrancado]}>
          <View style={styles.headRow}>
          {/* O cabeçalho é o DESTINO: com gente marcada, tocar aqui move todo
              mundo pra este time. É o gesto que substitui cinco trocas.
              Trancado, ele deixa de ser alvo e diz por quê — sumir sem
              explicar faria o toque parecer quebrado. */}
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={
              trancado
                ? `${rotuloDoTime(indiceTime)} está trancado`
                : `Mover os marcados para o ${rotuloDoTime(indiceTime)}`
            }
            disabled={!canManage || marcados.length === 0 || trancado}
            style={[styles.teamHead, canManage && marcados.length > 0 && !trancado && styles.teamHeadAlvo]}
            onPress={() => moverMarcadosPara(indiceTime)}
          >
            <Text style={[styles.teamName, indiceTime === 0 && styles.teamNameNext]}>
              {indiceTime === 0 ? 'Entra a seguir' : `Depois · ${indiceTime + 1}º`}
            </Text>
            {trancado ? (
              <Text style={styles.trancadoTag}>TRANCADO</Text>
            ) : canManage && marcados.length > 0 ? (
              <Text style={styles.mover}>MOVER {marcados.length} PRA CÁ</Text>
            ) : (
              <Text style={styles.count}>
                {time.filter((id) => id != null).length}/{teamSize}
              </Text>
            )}
          </Pressable>
          {/* Trancar vale também sobre bloco que ainda é SUGESTÃO: o caller
              grava a fila antes de trancar. Sem isso, o dono que olha um time
              sugerido e gosta dele teria que mexer em alguém só pra ganhar o
              cadeado — e mexer é exatamente o que ele não quer fazer. */}
          {canManage && onAlternarTranca && (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={trancado ? `Destrancar o ${rotuloDoTime(indiceTime)}` : `Trancar o ${rotuloDoTime(indiceTime)}`}
              style={[styles.cadeado, trancado && styles.cadeadoAtivo]}
              onPress={() => onAlternarTranca(indiceTime)}
            >
              <Ionicons
                name={trancado ? 'lock-closed' : 'lock-open-outline'}
                size={16}
                color={trancado ? colors.bg : colors.textMuted}
              />
            </Pressable>
          )}
          </View>
          <View style={styles.slots}>
            {/* Time sem goleiro nenhum: a primeira vaga aberta dele É a vaga
                do gol. Dizer isso na vaga era o que faltava — "Adicionar" fazia
                parecer que qualquer um servia ali, quando o que a fila está
                fazendo é guardar o lugar para o goleiro que ainda joga. */}
            {time.map((memberId, indiceSlot) => {
              const ref = { team: indiceTime, slot: indiceSlot };
              const timeTemGoleiro = time.some((id) => id != null && goalkeeperMemberIds?.has(id));
              const ehVagaDoGol =
                goalkeeperMemberIds != null &&
                !timeTemGoleiro &&
                indiceSlot === time.findIndex((id) => id == null);
              const marcadoAqui = memberId != null && estaMarcado(memberId);
              if (memberId == null) {
                // Quem não é dono/diretoria só LÊ esta tela. Antes a vaga vinha
                // com "+ Adicionar" e cara de botão para todo mundo, e o toque
                // não fazia nada — oferecer um toque morto é pior que não
                // oferecer, e já custou uma conversa inteira nesta tela.
                // Time trancado tem vaga aberta de propósito: quem trancou
                // decidiu que aquele lugar fica guardado. Oferecer "Adicionar"
                // aqui seria oferecer um toque que a guarda recusa.
                if (!canManage || trancado) {
                  return (
                    <View key={`vazia-${indiceSlot}`} style={[styles.slot, styles.slotEmptyReadonly]}>
                      <Text style={styles.slotEmptyTextReadonly} numberOfLines={1}>
                        {trancado ? 'Vaga guardada · time trancado' : ehVagaDoGol ? 'Vaga do goleiro' : 'Vaga aberta'}
                      </Text>
                      {ehVagaDoGol && !trancado && <Text style={styles.gk}>GOL</Text>}
                    </View>
                  );
                }
                return (
                  <Pressable accessibilityRole="button"
                    key={`vazia-${indiceSlot}`}
                    style={[styles.slot, styles.slotEmpty]}
                    onPress={() => tocar(ref, false)}
                  >
                    <Ionicons
                      name={ehVagaDoGol ? 'hand-left-outline' : 'person-add-outline'}
                      size={20}
                      color={colors.primary}
                    />
                    <Text style={styles.slotEmptyText} numberOfLines={1}>
                      {marcados.length > 0
                        ? `Mover ${marcados.length} pra cá`
                        : ehVagaDoGol
                          ? 'Vaga do goleiro'
                          : 'Adicionar'}
                    </Text>
                    {ehVagaDoGol && marcados.length === 0 && <Text style={styles.gk}>GOL</Text>}
                  </Pressable>
                );
              }
              return (
                <View key={memberId} style={styles.slotRow}>
                  <Pressable accessibilityRole="button"
                    style={[styles.slot, { flex: 1 }, marcadoAqui && styles.slotMarked, trancado && styles.slotTrancado]}
                    disabled={!canManage || trancado}
                    onPress={() => tocar(ref, true, memberId)}
                  >
                    <Avatar name={nameOf(memberId)} size={34} uri={fotoOf(memberId)} />
                    <Text style={styles.slotName} numberOfLines={1}>
                      {nameOf(memberId)}
                    </Text>
                    {goalkeeperMemberIds?.has(memberId) && <Text style={styles.gk}>GOL</Text>}
                    {trancado && <Ionicons name="lock-closed" size={13} color={colors.textMuted} />}
                  </Pressable>
                  {/* Redirecionar um nome só: marcar-e-tocar-no-time serve pro
                      lote, mas cobra três gestos pra mandar UMA pessoa pro 3º
                      time. Aqui o destino é escolhido na mão, e time trancado
                      aparece apagado com o motivo. */}
                  {canManage && !trancado && (
                    <Pressable
                      accessibilityRole="button"
                      accessibilityLabel={`Mandar ${nameOf(memberId)} para outro time`}
                      style={styles.redirect}
                      onPress={() => setRedirecionando(memberId)}
                    >
                      <Ionicons name="swap-horizontal-outline" size={18} color={colors.primary} />
                    </Pressable>
                  )}
                </View>
              );
            })}
          </View>
        </View>
        );
      })}

      {/* PTE-02 — quem fez check-in e ainda não entrou, listado aqui embaixo.
          Antes só dava pra escalar tocando numa vaga vazia; sem vaga vazia não
          havia caminho nenhum. Agora o pool é o outro lado da mesma conversa
          de dois toques: toca aqui, toca na vaga. */}
      {bare && waiting.length > 0 && (
        <View style={styles.pool}>
          <Text style={styles.poolTitle}>Quem está disponível</Text>
          <Text style={styles.hint}>
            {canManage
              ? 'Toque para marcar quantos quiser, depois toque no time onde eles entram.'
              : 'Presentes que ainda não entraram em quadra.'}
          </Text>
          {waiting.map((p) => {
            const time = timeDe.get(p.memberId);
            const marcadoAqui = estaMarcado(p.memberId);
            const presoEmTrancado = time != null && estaTrancadoOTime(time);
            return (
              <View key={p.memberId} style={styles.slotRow}>
                <Pressable accessibilityRole="button"
                  style={[styles.slot, { flex: 1 }, marcadoAqui && styles.slotMarked, presoEmTrancado && styles.slotTrancado]}
                  disabled={!canManage || presoEmTrancado}
                  onPress={() => alternarMarca(p.memberId)}
                >
                  <Avatar name={nameOf(p.memberId)} size={34} uri={fotoOf(p.memberId)} />
                  <Text style={styles.slotName} numberOfLines={1}>
                    {nameOf(p.memberId)}
                  </Text>
                  {goalkeeperMemberIds?.has(p.memberId) && <Text style={styles.gk}>GOL</Text>}
                  <Text style={time == null ? styles.poolFree : styles.poolTag}>
                    {time == null
                      ? 'fora da fila'
                      : `${time === 0 ? 'entra a seguir' : `${time + 1}º time`}${presoEmTrancado ? ' · trancado' : ''}`}
                  </Text>
                </Pressable>
                {canManage && !presoEmTrancado && (
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel={`Mandar ${nameOf(p.memberId)} para um time`}
                    style={styles.redirect}
                    onPress={() => setRedirecionando(p.memberId)}
                  >
                    <Ionicons name="swap-horizontal-outline" size={18} color={colors.primary} />
                  </Pressable>
                )}
              </View>
            );
          })}
        </View>
      )}

      {/* A barra diz a frase INTEIRA antes de agir, e vira "Desfazer" depois.
          Nada aqui é inferido: mover é tocar no time, trocar é apertar o botão
          — e o botão só acende quando a troca em par faz sentido. */}
      {canManage && marcados.length > 0 && (
        <View style={styles.barra}>
          <Text style={styles.barraTexto}>
            {marcados.length} {marcados.length === 1 ? 'marcado' : 'marcados'}
            {ladosDaTroca.length === 2 ? ` (${gruposMarcados.size} lados)` : ''} · toque num time pra mover
          </Text>
          <View style={styles.barraBotoes}>
            <Pressable
              accessibilityRole="button"
              disabled={!podeTrocarEmPar}
              style={[styles.barraAcao, !podeTrocarEmPar && styles.barraAcaoApagada]}
              onPress={trocarMarcadosEmPar}
            >
              <Text style={[styles.barraAcaoTexto, !podeTrocarEmPar && styles.barraAcaoTextoApagado]}>
                {podeTrocarEmPar
                  ? `Trocar ${ladosDaTroca[0].length} ↔ ${ladosDaTroca[1].length}`
                  : ladosDaTroca.length === 2
                    ? `Trocar ${ladosDaTroca[0].length} ↔ ${ladosDaTroca[1].length} — precisa do mesmo número`
                    : 'Trocar em par — marque nos dois lados'}
              </Text>
            </Pressable>
            <Pressable accessibilityRole="button" style={styles.barraLimpar} onPress={() => setMarcados([])}>
              <Text style={styles.barraLimparTexto}>Limpar</Text>
            </Pressable>
          </View>
        </View>
      )}
      {canManage && marcados.length === 0 && desfazer && (
        <Pressable
          accessibilityRole="button"
          style={styles.barra}
          onPress={() => {
            // Voltar a ser sugestão do sorteio é diferente de gravar a mesma
            // fila à mão: a segunda opção deixaria a pelada "montada à mão"
            // para sempre por causa de um lote que o dono desfez.
            if (desfazer.eraSugestao) onReset();
            else onAplicarLote(desfazer.anterior);
            setDesfazer(null);
          }}
        >
          <Text style={styles.barraTexto}>{desfazer.texto}</Text>
          <Text style={styles.barraDesfazer}>DESFAZER</Text>
        </Pressable>
      )}
      {canManage && edited && marcados.length === 0 && !desfazer && (
        <Pressable accessibilityRole="button" style={styles.cancel} onPress={onReset}>
          {/* O rótulo antigo ("Montado à mão · voltar para a sugestão do
              sorteio") descrevia o estado e escondia a ação: o dono não
              entendia que aquilo era um botão nem o que ele apagava. */}
          <Text style={styles.cancelText}>Voltar pra sugestão do sorteio</Text>
          <Text style={styles.cancelSub}>
            {trancados && trancados.size > 0
              ? `Apaga as suas edições e refaz a fila pelo sorteio — os ${trancados.size} time${trancados.size === 1 ? '' : 's'} trancado${trancados.size === 1 ? '' : 's'} ficam de pé`
              : 'Apaga as suas edições e refaz a fila pelo critério do sorteio'}
          </Text>
        </Pressable>
      )}

      <Modal visible={escolhendo != null} transparent animationType="fade" onRequestClose={() => setEscolhendo(null)}>
        <Pressable accessibilityRole="button" style={styles.backdrop} onPress={() => setEscolhendo(null)}>
          <Pressable accessibilityRole="button" style={styles.sheet} onPress={(e) => e.stopPropagation()}>
            <Text style={styles.sheetTitle}>Quem entra nessa vaga</Text>
            {disponiveis.length === 0 ? (
              <Text style={styles.hint}>Ninguém livre no momento — todo mundo já está num time da fila.</Text>
            ) : (
              <ScrollView style={{ maxHeight: 320 }}>
                {disponiveis.map((p) => (
                  <Pressable accessibilityRole="button"
                    key={p.memberId}
                    style={styles.pick}
                    onPress={() => {
                      if (escolhendo) onPlace(p.memberId, escolhendo);
                      setEscolhendo(null);
                    }}
                  >
                    <Avatar name={nameOf(p.memberId)} size={38} uri={fotoOf(p.memberId)} />
                    <Text style={styles.pickName} numberOfLines={1}>
                      {nameOf(p.memberId)}
                    </Text>
                    {goalkeeperMemberIds?.has(p.memberId) && <Text style={styles.gk}>GOL</Text>}
                  </Pressable>
                ))}
              </ScrollView>
            )}
          </Pressable>
        </Pressable>
      </Modal>

      {/* Escolher o destino na mão (decisão do dono, 05/09): nada de "cai no
          próximo automaticamente" — time trancado aparece na lista, apagado,
          dizendo que está trancado. Lista que esconde a opção ensina o
          organizador a desconfiar da tela. */}
      <Modal
        visible={redirecionando != null}
        transparent
        animationType="fade"
        onRequestClose={() => setRedirecionando(null)}
      >
        <Pressable accessibilityRole="button" style={styles.backdrop} onPress={() => setRedirecionando(null)}>
          <Pressable accessibilityRole="button" style={styles.sheet} onPress={(e) => e.stopPropagation()}>
            <Text style={styles.sheetTitle}>
              {redirecionando ? `Mandar ${nameOf(redirecionando)} pra qual time?` : 'Mandar pra qual time?'}
            </Text>
            <ScrollView style={{ maxHeight: 340 }}>
              {teams.map((time, indice) => {
                const trancadoAqui = estaTrancadoOTime(indice);
                const ocupados = time.filter((id) => id != null).length;
                const jaEstaAqui = redirecionando != null && time.includes(redirecionando);
                const saem =
                  redirecionando == null ? 0 : quantosSaemDoTime(teams, [redirecionando], indice, teamSize);
                return (
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel={
                      trancadoAqui
                        ? `${rotuloDoTime(indice)} está trancado`
                        : jaEstaAqui
                          ? `${rotuloDoTime(indice)} é onde ele já está`
                          : `Mandar para o ${rotuloDoTime(indice)}`
                    }
                    key={indice}
                    disabled={trancadoAqui || jaEstaAqui}
                    style={[styles.pick, (trancadoAqui || jaEstaAqui) && styles.pickApagado]}
                    onPress={() => redirecionando && redirecionarPara(redirecionando, indice)}
                  >
                    <Ionicons
                      name={trancadoAqui ? 'lock-closed' : 'people-outline'}
                      size={18}
                      color={trancadoAqui ? colors.textMuted : colors.primary}
                    />
                    <View style={{ flex: 1 }}>
                      <Text style={styles.pickName} numberOfLines={1}>
                        {rotuloDoTime(indice)}
                      </Text>
                      <Text style={styles.pickSub} numberOfLines={1}>
                        {trancadoAqui
                          ? 'Trancado — destranque antes de mexer nele'
                          : jaEstaAqui
                            ? 'Ele já está neste time'
                            : `${ocupados}/${teamSize}${saem > 0 ? ` · ${saem} ${saem === 1 ? 'volta' : 'voltam'} pra lista` : ''}`}
                      </Text>
                    </View>
                  </Pressable>
                );
              })}
              <Pressable
                accessibilityRole="button"
                style={styles.pick}
                onPress={() => redirecionando && tirarDaFila(redirecionando)}
              >
                <Ionicons name="exit-outline" size={18} color={colors.warning} />
                <View style={{ flex: 1 }}>
                  <Text style={styles.pickName}>Tirar da fila</Text>
                  <Text style={styles.pickSub}>Volta a esperar, sem perder o tempo de espera dele</Text>
                </View>
              </Pressable>
            </ScrollView>
          </Pressable>
        </Pressable>
      </Modal>
    </View>
  );
}

const styles = StyleSheet.create({
  bare: { gap: spacing.sm },
  pool: { borderTopColor: colors.border, borderTopWidth: 1, gap: 8, marginTop: 4, paddingTop: spacing.md },
  poolTitle: { color: colors.primary, fontSize: 12, fontWeight: '900', letterSpacing: .6, textTransform: 'uppercase' },
  poolTag: { color: colors.textMuted, fontSize: fontSizes.caption, fontWeight: '800' },
  poolFree: { color: colors.warning, fontSize: fontSizes.caption, fontWeight: '800' },
  card: { backgroundColor: colors.surface, borderColor: colors.border, borderWidth: 1, borderRadius: radii.md, padding: spacing.md, gap: spacing.sm },
  head: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  cardTitle: { color: colors.primary, fontSize: 12, fontWeight: '900', letterSpacing: .6, textTransform: 'uppercase' },
  hint: { color: colors.textMuted, fontSize: fontSizes.caption, lineHeight: 15 },
  team: { backgroundColor: colors.surfaceRaised, borderColor: colors.border, borderWidth: 1, borderRadius: radii.sm, padding: spacing.md, gap: 8 },
  teamNext: { borderColor: colors.primary },
  teamHead: { flex: 1, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  teamName: { color: colors.textSecondary, fontSize: fontSizes.body, fontWeight: '900' },
  teamNameNext: { color: colors.primary },
  count: { color: colors.textMuted, fontSize: fontSizes.caption, fontWeight: '800' },
  slots: { gap: 8 },
  slot: { alignItems: 'center', backgroundColor: colors.surface, borderColor: colors.border, borderWidth: 1, borderRadius: radii.sm, flexDirection: 'row', gap: spacing.sm, minHeight: 58, paddingHorizontal: spacing.md, paddingVertical: 10 },
  slotEmpty: { borderStyle: 'dashed', borderColor: colors.primary, justifyContent: 'center' },
  slotEmptyReadonly: { backgroundColor: 'transparent', borderColor: colors.border, borderStyle: 'dashed', borderWidth: 1, justifyContent: 'center' },
  slotEmptyTextReadonly: { color: colors.textMuted, fontSize: fontSizes.label },
  slotEmptyText: { color: colors.primary, fontSize: 14, fontWeight: '800' },
  slotMarked: { backgroundColor: colors.primaryMuted, borderColor: colors.primary },
  slotName: { color: colors.textSecondary, flex: 1, fontSize: fontSizes.body, fontWeight: '700' },
  gk: { color: colors.warning, fontSize: fontSizes.caption, fontWeight: '900' },
  teamHeadAlvo: {
    borderWidth: 1,
    borderStyle: 'dashed',
    borderColor: colors.primary,
    borderRadius: radii.sm,
    paddingHorizontal: 8,
    paddingVertical: 4,
  },
  mover: { color: colors.primary, fontSize: fontSizes.caption, fontWeight: '900', letterSpacing: 0.5 },
  barra: {
    backgroundColor: colors.primaryMuted,
    borderRadius: radii.sm,
    paddingVertical: 10,
    paddingHorizontal: 12,
    gap: 8,
  },
  barraTexto: { color: colors.primary, fontSize: 12.5, fontWeight: '800' },
  barraBotoes: { flexDirection: 'row', gap: 8, alignItems: 'center' },
  barraAcao: {
    flex: 1,
    alignItems: 'center',
    backgroundColor: colors.primary,
    borderRadius: radii.sm,
    paddingVertical: 10,
    paddingHorizontal: 10,
  },
  barraAcaoApagada: { backgroundColor: colors.surfaceRaised },
  barraAcaoTexto: { color: colors.bg, fontSize: 12.5, fontWeight: '900', textAlign: 'center' },
  barraAcaoTextoApagado: { color: colors.textMuted, fontWeight: '700' },
  barraLimpar: { paddingVertical: 10, paddingHorizontal: 12 },
  barraLimparTexto: { color: colors.textSecondary, fontSize: 12.5, fontWeight: '800' },
  barraDesfazer: { color: colors.primary, fontSize: 12, fontWeight: '900', letterSpacing: 0.6 },
  cancel: { alignItems: 'center', backgroundColor: colors.primaryMuted, borderRadius: radii.sm, paddingVertical: 12 },
  cancelText: { color: colors.primary, fontSize: fontSizes.label, fontWeight: '800' },
  cancelSub: { color: colors.textMuted, fontSize: fontSizes.caption, marginTop: 2, textAlign: 'center' },
  backdrop: { backgroundColor: 'rgba(0,0,0,.6)', flex: 1, justifyContent: 'center', padding: spacing.lg },
  sheet: { backgroundColor: colors.surface, borderColor: colors.border, borderWidth: 1, borderRadius: radii.md, gap: spacing.sm, padding: spacing.md },
  sheetTitle: { color: colors.primary, fontSize: fontSizes.label, fontWeight: '900', letterSpacing: .6, textTransform: 'uppercase' },
  pick: { alignItems: 'center', borderBottomColor: colors.border, borderBottomWidth: 1, flexDirection: 'row', gap: spacing.md, minHeight: 60, paddingVertical: 14 },
  pickName: { color: colors.textSecondary, flex: 1, fontSize: 16, fontWeight: '700' },
  pickSub: { color: colors.textMuted, fontSize: 11.5, marginTop: 2 },
  pickApagado: { opacity: .45 },
  headRow: { alignItems: 'center', flexDirection: 'row', gap: 8 },
  slotRow: { alignItems: 'center', flexDirection: 'row', gap: 8 },
  slotTrancado: { opacity: .65 },
  teamTrancado: { borderColor: colors.warning },
  trancadoTag: { color: colors.warning, fontSize: fontSizes.caption, fontWeight: '900', letterSpacing: .5 },
  cadeado: { alignItems: 'center', backgroundColor: colors.surface, borderColor: colors.border, borderWidth: 1, borderRadius: radii.sm, height: 34, justifyContent: 'center', width: 34 },
  cadeadoAtivo: { backgroundColor: colors.warning, borderColor: colors.warning },
  redirect: { alignItems: 'center', backgroundColor: colors.surface, borderColor: colors.border, borderWidth: 1, borderRadius: radii.sm, height: 44, justifyContent: 'center', width: 44 },
});
