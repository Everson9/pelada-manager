import { useEffect, useRef, useState } from 'react';
import {
  Animated,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  Vibration,
  View,
} from 'react-native';
import { Redirect, router } from 'expo-router';
import { SafeAreaView } from 'react-native-safe-area-context';
import Ionicons from '@expo/vector-icons/Ionicons';

import { AnimatedButton } from '@/src/components/AnimatedButton';
import { Avatar } from '@/src/components/Avatar';
import { IconButton } from '@/src/components/IconButton';
import {
  acrescentarNome,
  chaveDoNome,
  passosDaRoleta,
  removerPorIndice,
  removerVariosPorIndice,
  sortearIndice,
  sortearVarios,
} from '@/src/lib/sorteioLivre';
import { criarSomSorteio, type SomSorteio } from '@/src/lib/somSorteio';
import { useAppState } from '@/src/state/AppStateContext';
import { useAuth } from '@/src/state/AuthContext';
import { colors, radii, spacing } from '@/src/theme/colors';
import { fontSizes, typography } from '@/src/theme/typography';
import { DRIVER_NATIVO } from '@/src/lib/animacao';

/**
 * Sorteio na hora — aleatório de verdade, sem fila e sem critério.
 *
 * O app inteiro trabalha para que o sorteio NÃO seja aleatório: prioridade de
 * mensalista, ordem de chegada, tempo de espera, equilíbrio por estrela. Essa
 * tela é o oposto disso de propósito.
 *
 * O motivo é prático: por melhor que o motor seja, tem hora que a diretoria
 * quer decidir no cara ou coroa — quem paga a próxima, quem fica de fora, quem
 * escolhe primeiro. Sem isso aqui, o dono sai do app e abre um sorteador
 * qualquer no navegador. Nada do que acontece nesta tela toca no estado da
 * pelada: é uma ferramenta, não uma regra.
 */

/** Nomes de quem fez check-in na rodada ativa, na ordem em que aparecem. É a
 *  lista que a tela OFERECE para pôr na urna — pôr ou não é escolha de quem
 *  está sorteando. */
function nomesPresentesIniciais(
  state: ReturnType<typeof useAppState>['state'],
  activeEvent: ReturnType<typeof useAppState>['activeEvent']
): string[] {
  return (activeEvent?.participants ?? [])
    .filter((p) => p.presente)
    .map((p) => state.members.find((m) => m.id === p.memberId)?.name)
    .filter((n): n is string => !!n);
}

export default function SorteioLivreScreenContent() {
  const { session, loaded: authLoaded } = useAuth();
  const { state, activePelada, activeEvent, loaded } = useAppState();

  // A urna nasce VAZIA de proposito. Sortear "entre todos da rodada" quase
  // nunca e' o caso: o dono quer tirar no nome entre dois ou tres — quem paga a
  // proxima, quem fica de fora dessa. Encher sozinha obrigaria a tirar gente
  // toda vez, que e' mais trabalho do que por.
  const [nomes, setNomes] = useState<string[]>([]);
  const [digitando, setDigitando] = useState('');
  const [girando, setGirando] = useState(false);
  const [destaque, setDestaque] = useState<number | null>(null);
  // Quantos nomes o sorteio tira de uma vez. Guardado por si, e nao derivado
  // da urna, para sobreviver a por e tirar gente no meio do caminho.
  const [quantos, setQuantos] = useState(1);
  const [sorteados, setSorteados] = useState<number[] | null>(null);
  const escala = useRef(new Animated.Value(1)).current;
  // Guardados para poder cancelar ao sair no meio do giro — um timeout
  // sobrevivendo à tela desmontada chama setState em componente morto.
  const timers = useRef<ReturnType<typeof setTimeout>[]>([]);

  // Criado no primeiro "Sortear" (dentro do gesto — regra de autoplay do
  // navegador) e reaproveitado nos giros seguintes.
  const somRef = useRef<SomSorteio | null>(null);

  useEffect(() => {
    return () => {
      timers.current.forEach(clearTimeout);
      timers.current = [];
      somRef.current?.liberar();
      somRef.current = null;
    };
  }, []);

  if (authLoaded && !session) return <Redirect href="/login" />;
  if (!loaded) return null;
  if (!activePelada) return <Redirect href="/peladas" />;

  const nomesDaRodada = nomesPresentesIniciais(state, activeEvent);
  // Foto por NOME, não por id: a urna guarda texto, porque ela também aceita
  // quem não é membro. Quem for da pelada ganha o rosto; quem foi digitado
  // cai nas iniciais do próprio Avatar, sem caso especial na tela.
  const fotoPorNome = new Map(
    state.members
      .filter((m) => m.peladaId === activePelada.id)
      .map((m) => [chaveDoNome(m.name), m.fotoUrl])
  );
  const fotoDe = (nome: string) => fotoPorNome.get(chaveDoNome(nome)) ?? undefined;
  const jaNaLista = new Set(nomes.map(chaveDoNome));
  const podePuxar = nomesDaRodada.some((n) => !jaNaLista.has(chaveDoNome(n)));

  function alternarDaRodada(nome: string) {
    const chave = chaveDoNome(nome);
    setNomes((atual) => {
      const i = atual.findIndex((n) => chaveDoNome(n) === chave);
      return i === -1 ? acrescentarNome(atual, nome) : removerPorIndice(atual, i);
    });
    limparResultado();
  }

  function porTodosDaRodada() {
    setNomes((atual) => nomesDaRodada.reduce((acc, n) => acrescentarNome(acc, n), atual));
    limparResultado();
  }

  function adicionar() {
    const proxima = acrescentarNome(nomes, digitando);
    if (proxima === nomes) return; // vazio ou repetido — nada a fazer
    setNomes(proxima);
    setDigitando('');
    limparResultado();
  }

  function limparResultado() {
    setSorteados(null);
    setDestaque(null);
  }

  // Nunca deixa pedir mais nomes do que a urna tem — e nunca menos de um.
  const maximo = Math.max(1, nomes.length);
  const quantosValido = Math.min(quantos, maximo);
  const resultado = sorteados?.map((i) => nomes[i]).filter((n): n is string => !!n) ?? null;

  function sortear() {
    if (nomes.length < 2 || girando) return;
    limparResultado();
    setGirando(true);
    if (!somRef.current) somRef.current = criarSomSorteio();

    const escolhidos = sortearVarios(nomes.length, quantosValido);
    const passos = passosDaRoleta(nomes.length);
    let acumulado = 0;
    // A roleta passa por índices ao acaso e só no ÚLTIMO passo revela os
    // escolhidos. Os vencedores são decididos ANTES da animação começar: se
    // fosse a animação a decidir, o resultado dependeria de quando o timer
    // parasse, e aí "aleatório" viraria conversa.
    passos.forEach((intervalo, i) => {
      acumulado += intervalo;
      const ehUltimo = i === passos.length - 1;
      timers.current.push(
        setTimeout(() => {
          setDestaque(ehUltimo ? escolhidos[0] ?? null : sortearIndice(nomes.length));
          if (!ehUltimo) {
            // Um tique por casa: o som desacelera JUNTO com a roleta, porque
            // é o mesmo cronograma de passos que dispara os dois.
            somRef.current?.tique();
            return;
          }
          setGirando(false);
          setSorteados(escolhidos);
          comemorar();
        }, acumulado)
      );
    });
  }

  function comemorar() {
    somRef.current?.tada();
    try {
      // Padrão curto-curto-longo: lê como "acabou" em vez de notificação.
      Vibration.vibrate(Platform.OS === 'android' ? [0, 40, 60, 40, 60, 180] : 400);
    } catch {
      // vibração indisponível na plataforma/navegador — silencioso de propósito
    }
    escala.setValue(0.7);
    Animated.spring(escala, { toValue: 1, friction: 4, tension: 80, useNativeDriver: DRIVER_NATIVO }).start();
  }

  function sortearDeNovo(tirandoOsSorteados: boolean) {
    if (tirandoOsSorteados && sorteados != null) {
      setNomes((atual) => removerVariosPorIndice(atual, sorteados));
    }
    limparResultado();
  }

  /** Quais linhas da urna ficam acesas. Girando, é só a que a roleta está
   *  passando; terminado, são TODAS as sorteadas — antes acendia uma só, e num
   *  sorteio de dois ou três a lista contradizia o palco. */
  function linhaAcesa(i: number) {
    return sorteados != null ? sorteados.includes(i) : destaque === i;
  }

  const voltar = () => (router.canGoBack() ? router.back() : router.push('/matchday'));

  return (
    <SafeAreaView style={styles.container}>
      <View style={styles.headerRow}>
        <View style={{ flex: 1 }}>
          <Text accessibilityRole="header" style={styles.title}>Sorteio na hora</Text>
          <Text style={styles.subtitle} numberOfLines={1}>
            {activePelada.name}
          </Text>
        </View>
        <IconButton name="arrow-back-outline" onPress={voltar} />
      </View>

      <ScrollView contentContainerStyle={styles.body} keyboardShouldPersistTaps="handled">
        <Text style={styles.hint}>
          Sorteio puro, sem fila nem prioridade: todo nome tem a mesma chance. Nada aqui muda a
          pelada — é só pra decidir na hora.
        </Text>

        <View style={styles.palco}>
          {nomes.length === 0 ? (
            <Text style={styles.palcoVazio}>Ponha ao menos dois nomes</Text>
          ) : resultado != null ? (
            <Animated.View style={{ alignItems: 'center', gap: 4, transform: [{ scale: escala }] }}>
              {resultado.map((nome) => (
                <Text key={nome} style={[styles.palcoNome, styles.palcoNomeVencedor]} numberOfLines={2}>
                  {nome}
                </Text>
              ))}
            </Animated.View>
          ) : (
            <Text style={styles.palcoNome} numberOfLines={2}>
              {destaque != null ? nomes[destaque] ?? '—' : '—'}
            </Text>
          )}
          {resultado != null && (
            <Text style={styles.palcoLegenda}>
              {resultado.length === 1 ? 'É O SORTEADO' : `OS ${resultado.length} SORTEADOS`}
            </Text>
          )}
        </View>

        {nomes.length > 1 && (
          <View style={styles.quantosLinha}>
            <Text style={styles.quantosRotulo}>Quantos saem</Text>
            <View style={styles.chips}>
              {Array.from({ length: Math.min(maximo, 6) }, (_, i) => i + 1).map((n) => (
                <Pressable accessibilityRole="button"
                  key={n}
                  style={[styles.quantosChip, quantosValido === n && styles.chipDentro]}
                  disabled={girando}
                  onPress={() => {
                    setQuantos(n);
                    limparResultado();
                  }}
                >
                  <Text style={[styles.chipTexto, quantosValido === n && styles.chipTextoDentro]}>{n}</Text>
                </Pressable>
              ))}
            </View>
          </View>
        )}

        <AnimatedButton
          label={girando ? 'Sorteando...' : resultado != null ? 'Sortear de novo' : 'Sortear'}
          disabled={nomes.length < 2 || girando}
          onPress={resultado != null ? () => sortearDeNovo(false) : sortear}
        />
        {resultado != null && nomes.length > resultado.length + 1 && (
          <Pressable accessibilityRole="button" style={styles.tirar} onPress={() => sortearDeNovo(true)}>
            <Ionicons name="remove-circle-outline" size={16} color={colors.primary} />
            <Text style={styles.tirarTexto}>
              {resultado.length === 1
                ? `Tirar ${resultado[0]} da urna e sortear os outros`
                : 'Tirar os sorteados da urna e sortear os outros'}
            </Text>
          </Pressable>
        )}

        <View style={styles.adicionarLinha}>
          <TextInput
            style={styles.input}
            value={digitando}
            onChangeText={setDigitando}
            placeholder="Nome"
            placeholderTextColor={colors.textMuted}
            onSubmitEditing={adicionar}
            returnKeyType="done"
            autoCorrect={false}
          />
          <AnimatedButton label="Pôr" variant="secondary" onPress={adicionar} style={styles.inline} />
        </View>

        {nomesDaRodada.length > 0 && (
          <View style={styles.lista}>
            <View style={styles.listaCabeca}>
              <Text style={styles.listaTitulo}>NA RODADA · toque pra pôr na urna</Text>
              {podePuxar && (
                <Pressable accessibilityRole="button" onPress={porTodosDaRodada}>
                  <Text style={styles.limpar}>pôr todos</Text>
                </Pressable>
              )}
            </View>
            <View style={styles.chips}>
              {nomesDaRodada.map((nome) => {
                const dentro = jaNaLista.has(chaveDoNome(nome));
                return (
                  <Pressable accessibilityRole="button"
                    key={nome}
                    style={[styles.chip, dentro && styles.chipDentro]}
                    disabled={girando}
                    onPress={() => alternarDaRodada(nome)}
                  >
                    <Avatar name={nome} uri={fotoDe(nome)} size={22} />
                    <Text style={[styles.chipTexto, dentro && styles.chipTextoDentro]} numberOfLines={1}>
                      {nome}
                    </Text>
                    <Ionicons
                      name={dentro ? 'checkmark-circle' : 'add-circle-outline'}
                      size={16}
                      color={dentro ? colors.primary : colors.textMuted}
                    />
                  </Pressable>
                );
              })}
            </View>
          </View>
        )}

        {nomes.length > 0 && (
          <View style={styles.lista}>
            <View style={styles.listaCabeca}>
              <Text style={styles.listaTitulo}>NA URNA · {nomes.length}</Text>
              <Pressable accessibilityRole="button" onPress={() => { setNomes([]); limparResultado(); }}>
                <Text style={styles.limpar}>limpar</Text>
              </Pressable>
            </View>
            {nomes.map((nome, i) => (
              <View key={`${nome}-${i}`} style={[styles.linha, linhaAcesa(i) && styles.linhaAtiva]}>
                <Avatar name={nome} uri={fotoDe(nome)} size={34} />
                <Text style={styles.linhaNome} numberOfLines={1}>
                  {nome}
                </Text>
                <Pressable accessibilityRole="button" accessibilityLabel={`Remover ${nome} da urna`}
                  hitSlop={10}
                  disabled={girando}
                  onPress={() => {
                    setNomes((atual) => removerPorIndice(atual, i));
                    limparResultado();
                  }}
                >
                  <Ionicons name="close" size={18} color={colors.textMuted} />
                </Pressable>
              </View>
            ))}
          </View>
        )}
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: { backgroundColor: colors.bg, flex: 1, paddingHorizontal: spacing.md },
  headerRow: { alignItems: 'center', flexDirection: 'row', gap: spacing.sm, paddingVertical: spacing.md },
  title: { color: colors.textPrimary, fontFamily: typography.display, fontSize: fontSizes.title },
  subtitle: { color: colors.textSecondary, fontSize: fontSizes.label, marginTop: 2 },
  body: { gap: spacing.md, paddingBottom: spacing.xl },
  hint: { backgroundColor: colors.surface, borderRadius: radii.sm, color: colors.textMuted, fontSize: 12, lineHeight: 17, padding: spacing.sm },
  palco: { alignItems: 'center', backgroundColor: colors.surface, borderColor: colors.border, borderRadius: radii.md, borderWidth: 1, gap: 6, justifyContent: 'center', minHeight: 130, padding: spacing.md },
  palcoVazio: { color: colors.textMuted, fontSize: 14 },
  palcoNome: { color: colors.textSecondary, fontFamily: typography.display, fontSize: fontSizes.display, textAlign: 'center' },
  palcoNomeVencedor: { color: colors.primary },
  palcoLegenda: { color: colors.primary, fontSize: fontSizes.caption, fontWeight: '900', letterSpacing: 1.2 },
  tirar: { alignItems: 'center', alignSelf: 'center', flexDirection: 'row', gap: 6, paddingVertical: 4 },
  tirarTexto: { color: colors.primary, fontSize: 12, fontWeight: '800' },
  adicionarLinha: { flexDirection: 'row', gap: spacing.sm },
  input: { backgroundColor: colors.surface, borderColor: colors.border, borderRadius: radii.sm, borderWidth: 1, color: colors.textPrimary, flex: 1, fontSize: fontSizes.body, paddingHorizontal: spacing.md, paddingVertical: 11 },
  inline: { paddingHorizontal: 20 },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  quantosLinha: { alignItems: 'center', flexDirection: 'row', gap: spacing.sm, justifyContent: 'space-between' },
  quantosRotulo: { color: colors.textSecondary, fontSize: fontSizes.label, fontWeight: '700' },
  quantosChip: { alignItems: 'center', backgroundColor: colors.surface, borderColor: colors.border, borderRadius: radii.sm, borderWidth: 1, justifyContent: 'center', minWidth: 42, paddingVertical: 9 },
  chip: { alignItems: 'center', backgroundColor: colors.bg, borderColor: colors.border, borderRadius: radii.pill, borderWidth: 1, flexDirection: 'row', gap: 7, paddingHorizontal: 9, paddingVertical: 7 },
  chipDentro: { backgroundColor: colors.primaryMuted, borderColor: colors.primary },
  chipTexto: { color: colors.textSecondary, fontSize: fontSizes.label, fontWeight: '700' },
  chipTextoDentro: { color: colors.primary },
  lista: { backgroundColor: colors.surface, borderColor: colors.border, borderRadius: radii.md, borderWidth: 1, gap: 6, padding: spacing.md },
  listaCabeca: { alignItems: 'center', flexDirection: 'row', justifyContent: 'space-between' },
  listaTitulo: { color: colors.primary, fontSize: fontSizes.caption, fontWeight: '900', letterSpacing: .8 },
  limpar: { color: colors.textMuted, fontSize: 12, fontWeight: '700' },
  linha: { alignItems: 'center', backgroundColor: colors.bg, borderColor: colors.border, borderRadius: radii.sm, borderWidth: 1, flexDirection: 'row', gap: spacing.sm, minHeight: 58, paddingHorizontal: spacing.md, paddingVertical: 10 },
  linhaAtiva: { backgroundColor: colors.primaryMuted, borderColor: colors.primary },
  linhaNome: { color: colors.textPrimary, flex: 1, fontSize: 16, fontWeight: '700' },
});
