import Ionicons from '@expo/vector-icons/Ionicons';
import { router, usePathname } from 'expo-router';
import { useEffect, useMemo, useRef, useState } from 'react';
import { Animated, Easing, Modal, Platform, Pressable, StyleSheet, Text, View } from 'react-native';

import { ColunaSobreposta } from '@/src/components/WebViewport';
import { GUIA_DESLIGADO, proximaDica, type ContextoDoGuia } from '@/src/lib/dicasDeUso';
import { useAppState } from '@/src/state/AppStateContext';
import { useAuth } from '@/src/state/AuthContext';
import { espiarConvitePendente } from '@/src/lib/conviteLink';
import { useEmailLegadoTrancado } from '@/src/lib/useEmailLegadoTrancado';
import { useProfile } from '@/src/state/ProfileContext';
import { colors, radii, spacing } from '@/src/theme/colors';
import { fontSizes, typography } from '@/src/theme/typography';
import { motion } from '@/src/theme/motion';

/**
 * O guia de primeiro uso: uma dica por vez, em modal, no meio da tela.
 *
 * **Por que interrompe.** O primeiro desenho era um cartão discreto no rodapé, que
 * não bloqueava nada. O dono derrubou com o argumento certo: aviso que não
 * interrompe é aviso que não é lido — a pessoa toca no que veio fazer, passa por
 * cima do cartão e o guia nunca existiu. Ensinar custa um instante da atenção de
 * alguém; fingir que não custa é só não ensinar.
 *
 * **O que paga a interrupção.** Cada dica tem UM botão que leva ao lugar da ação
 * (`acao` no catálogo). Sem isso, a dica manda a pessoa fechar o aviso, procurar o
 * menu e lembrar o nome da tela — e aí ela realmente vira pop-up.
 *
 * **O que segura o abuso:** uma dica por vez, na tela onde a ação mora; dispensada
 * é para sempre, no servidor; "Não mostrar dicas" desliga o guia inteiro, inclusive
 * as dicas que ainda não foram escritas; e nada aparece antes de os dados
 * carregarem nem por cima da configuração obrigatória do perfil.
 *
 * Mora no layout raiz: a rota é o gatilho (`usePathname`) e a decisão fica num
 * lugar só, junto do catálogo (`src/lib/dicasDeUso.ts`), em vez de cada tela
 * precisar lembrar de chamar o guia.
 */
export function GuiaDeUso() {
  const rota = usePathname();
  const { profile, loaded: perfilCarregado, needsSetup, marcarDicasVistas } = useProfile();
  const { session } = useAuth();
  const { state, activePelada, activeEvent, loaded: appCarregado, roleFor, isPeladaPro, pendingInvites } = useAppState();

  const [dispensando, setDispensando] = useState(false);
  // Um respiro depois de trocar de tela: sem isso o modal abre por cima do
  // esqueleto da lista, e a pessoa lê a dica antes de ver do que ela fala.
  const [podeMostrar, setPodeMostrar] = useState(false);
  const entrada = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    setPodeMostrar(false);
    const t = setTimeout(() => setPodeMostrar(true), 900);
    return () => clearTimeout(t);
  }, [rota]);

  const contexto = useMemo<ContextoDoGuia>(() => {
    const peladas = state.peladas ?? [];
    return {
      rota,
      papel: profile?.papelInicial ?? null,
      temPelada: peladas.length > 0,
      // Da pelada ATIVA, não de qualquer uma. Quem é dono da pelada A e simples
      // membro da pelada B, com a B selecionada, receberia "Abrir convites" para a
      // B — e a tela de convite devolveria a pessoa para trás, porque lá ela não
      // manda em nada. Papel é por pelada, e a dica fala da que está na tela.
      ehOrganizador:
        !!activePelada && ['dono', 'diretoria'].includes(roleFor(activePelada.id) ?? ''),
      temRodadaAberta: !!activeEvent,
      rodadaComecou: !!activeEvent?.started,
      peladaPro: !!activePelada && isPeladaPro(activePelada.id),
    };
  }, [rota, profile?.papelInicial, state.peladas, activeEvent, activePelada, roleFor, isPeladaPro]);

  // `papelInicial` nulo = a pergunta de primeiro uso ainda está na tela (ou a
  // dedução silenciosa ainda não voltou do servidor). Dois modais empilhados no
  // primeiro minuto é o jeito mais rápido de alguém fechar o app.
  // Convite pendente fala primeiro: a pessoa tocou num link para entrar numa
  // pelada, e o guia por cima do convite trancaria justamente o aceitar/recusar.
  const travaDoEmailLegado = useEmailLegadoTrancado(session?.user.id);
  const pronto =
    perfilCarregado &&
    appCarregado &&
    // A trava do e-mail legado é um modal sem saída, e a dica montava por cima
    // dele COM um botão que navega — um toque e a conta trancada estava dentro
    // do app. Mesma cessão do `ConviteLinkGate`, 'carregando' incluído.
    travaDoEmailLegado === 'livre' &&
    !needsSetup &&
    !!profile &&
    !!profile.papelInicial &&
    pendingInvites.length === 0 &&
    // O convite por LINK entra na mesma regra do convite por e-mail, e a razão
    // apareceu no navegador em 02/09: a dica ficava POR CIMA do modal de
    // convite e interceptava o toque, trancando o aceitar/recusar. A dica que
    // cobria o botão era, de todas, a que manda pedir um link de convite.
    !espiarConvitePendente(session?.user.id) &&
    podeMostrar;
  const dica = pronto ? proximaDica(contexto, profile.dicasVistas) : null;

  useEffect(() => {
    entrada.setValue(0);
    if (!dica) return;
    Animated.timing(entrada, {
      toValue: 1,
      duration: motion.smooth,
      easing: Easing.out(Easing.back(1.3)),
      // `useNativeDriver` não anima transform no web; no aparelho, anima fora da
      // thread de JS e é o que mantém a entrada lisa enquanto a lista renderiza.
      useNativeDriver: Platform.OS !== 'web',
    }).start();
  }, [dica?.chave, entrada]);

  if (!dica || !profile) return null;

  // Botão que aponta para a tela onde a dica já está aparecendo não é atalho, é
  // um toque que não faz nada. Nesse caso a dica vira só "Entendi".
  //
  // E o segundo caso: estas quatro telas se recusam a abrir sem uma pelada ATIVA
  // selecionada (`/invite` volta pra /peladas, `/matchday` manda pra /create-event).
  // Ter pelada e ter pelada ativa são coisas diferentes — quem tem duas e ainda não
  // escolheu está no primeiro caso e não no segundo. Botão que devolve a pessoa pra
  // onde ela estava é pior que dica sem botão.
  const exigePeladaAtiva = new Set(['/invite', '/financeiro', '/matchday', '/roster']);
  // Sem a query: `/roster?abrir=configuracoes` é a MESMA tela que `/roster`, e
  // precisa da mesma pelada ativa. Comparar a string inteira deixaria passar.
  const destino = dica.acao?.rota.split('?')[0] ?? '';
  const acaoValida =
    !!dica.acao && dica.acao.rota !== rota && (!exigePeladaAtiva.has(destino) || !!activePelada);
  const acao = acaoValida ? dica.acao : undefined;

  async function dispensar(chaves: string[], irPara?: string) {
    if (dispensando) return;
    setDispensando(true);
    // Navega ANTES de esperar a gravação: a rede é o passo lento, e segurar o
    // toque do usuário até o servidor responder faz o botão parecer quebrado.
    // A união com o que já está no servidor acontece dentro do provider, então
    // duas telas abertas em aparelhos diferentes não apagam o que a outra viu.
    if (irPara) router.push(irPara as never);
    await marcarDicasVistas(chaves);
    setDispensando(false);
  }

  const animado = {
    opacity: entrada,
    transform: [
      // Entra de cima: o olho segue o movimento até o meio da tela, que é onde a
      // decisão está. Vindo de baixo, o cartão disputa espaço com o teclado e com
      // as barras de ação das telas.
      { translateY: entrada.interpolate({ inputRange: [0, 1], outputRange: [-56, 0] }) },
      { scale: entrada.interpolate({ inputRange: [0, 1], outputRange: [0.94, 1] }) },
    ],
  };

  return (
    <Modal visible transparent animationType="fade" onRequestClose={() => dispensar([dica.chave])}>
      <ColunaSobreposta>
        <View style={styles.scrim}>
          <Animated.View style={[styles.cartao, animado]}>
            <View style={styles.selo}>
              <Ionicons name="bulb-outline" size={12} color={colors.bg} />
              <Text style={styles.seloTexto}>Dica</Text>
            </View>

            <View style={styles.icone}>
              <Ionicons name={dica.icone as never} size={30} color={colors.primary} />
            </View>

            <Text accessibilityRole="header" style={styles.titulo}>{dica.titulo}</Text>
            <Text style={styles.texto}>{dica.texto}</Text>

            {acao ? (
              <>
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={acao.rotulo}
                  disabled={dispensando}
                  onPress={() => dispensar([dica.chave], acao.rota)}
                  style={({ pressed }) => [styles.botaoPrimario, pressed && styles.pressionado]}
                >
                  <Text style={styles.botaoPrimarioTexto}>{acao.rotulo}</Text>
                  <Ionicons name="arrow-forward" size={16} color={colors.bg} />
                </Pressable>
                <Pressable
                  accessibilityRole="button"
                  disabled={dispensando}
                  onPress={() => dispensar([dica.chave])}
                  hitSlop={8}
                  style={styles.botaoFantasma}
                >
                  <Text style={styles.botaoFantasmaTexto}>Agora não</Text>
                </Pressable>
              </>
            ) : (
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Entendi"
                disabled={dispensando}
                onPress={() => dispensar([dica.chave])}
                style={({ pressed }) => [styles.botaoPrimario, pressed && styles.pressionado]}
              >
                <Text style={styles.botaoPrimarioTexto}>Entendi</Text>
              </Pressable>
            )}

            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Não mostrar dicas de novo"
              disabled={dispensando}
              onPress={() => dispensar([GUIA_DESLIGADO])}
              hitSlop={10}
            >
              <Text style={styles.desligar}>Não mostrar dicas</Text>
            </Pressable>
          </Animated.View>
        </View>
      </ColunaSobreposta>
    </Modal>
  );
}

const styles = StyleSheet.create({
  scrim: {
    flex: 1,
    // Mais escuro que o `colors.overlay` dos diálogos comuns: aqui o fundo é a
    // tela que a pessoa veio usar, e ela ganha a disputa de atenção se puder.
    backgroundColor: 'rgba(2, 8, 17, 0.9)',
    alignItems: 'center',
    justifyContent: 'center',
    padding: spacing.lg,
  },
  cartao: {
    width: '100%',
    maxWidth: 380,
    alignItems: 'center',
    gap: spacing.sm,
    paddingTop: spacing.xl,
    paddingBottom: spacing.lg,
    paddingHorizontal: spacing.lg,
    backgroundColor: colors.surfaceRaised,
    borderRadius: radii.lg,
    borderWidth: 1,
    // Borda com um fio da cor da marca: separa o cartão do fundo escuro sem
    // precisar de mais uma faixa de cor dentro dele.
    borderColor: 'rgba(200, 255, 61, 0.28)',
    shadowColor: colors.shadow,
    shadowOpacity: 0.55,
    shadowRadius: 24,
    shadowOffset: { width: 0, height: 12 },
    elevation: 12,
  },
  // Etiqueta no topo: diz em uma palavra que isto é ajuda, e não erro nem cobrança.
  selo: {
    position: 'absolute',
    top: -11,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: colors.primary,
    borderRadius: radii.pill,
    paddingVertical: 3,
    paddingHorizontal: 10,
  },
  seloTexto: { fontSize: fontSizes.overline, fontWeight: '900', color: colors.bg, letterSpacing: 0.8, textTransform: 'uppercase' },
  icone: {
    width: 62,
    height: 62,
    borderRadius: 31,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.primaryMuted,
    borderWidth: 1,
    borderColor: 'rgba(200, 255, 61, 0.32)',
    marginBottom: 2,
  },
  titulo: {
    fontFamily: typography.display,
    fontSize: 23,
    lineHeight: 25,
    color: colors.textPrimary,
    textAlign: 'center',
    textTransform: 'uppercase',
    letterSpacing: 0.4,
  },
  texto: { fontSize: 14, lineHeight: 20, color: colors.textSecondary, textAlign: 'center' },
  botaoPrimario: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    alignSelf: 'stretch',
    marginTop: spacing.sm,
    backgroundColor: colors.primary,
    borderRadius: radii.md,
    paddingVertical: 13,
    paddingHorizontal: 20,
  },
  pressionado: { backgroundColor: colors.primaryPressed },
  botaoPrimarioTexto: { fontSize: fontSizes.body, fontWeight: '800', color: colors.bg, letterSpacing: 0.3 },
  botaoFantasma: { alignSelf: 'stretch', alignItems: 'center', paddingVertical: 10 },
  botaoFantasmaTexto: { fontSize: 14, fontWeight: '700', color: colors.textSecondary },
  desligar: { fontSize: 12, fontWeight: '700', color: colors.textMuted, paddingTop: 2 },
});
