import Ionicons from '@expo/vector-icons/Ionicons';
import { useEffect, useRef, useState } from 'react';
import { Modal, Pressable, StyleSheet, Text, View } from 'react-native';

import { useAppState } from '@/src/state/AppStateContext';
import { useAuth } from '@/src/state/AuthContext';
import { espiarConvitePendente } from '@/src/lib/conviteLink';
import { useEmailLegadoTrancado } from '@/src/lib/useEmailLegadoTrancado';
import { useProfile, type PapelInicial } from '@/src/state/ProfileContext';
import { colors, radii, spacing } from '@/src/theme/colors';
import { fontSizes, typography } from '@/src/theme/typography';

/**
 * A única pergunta do primeiro uso: "você vem organizar ou vem jogar?".
 *
 * Ela existe porque as duas pessoas chegam com problemas opostos. Quem organiza
 * chega com uma pelada na cabeça e precisa criar, convidar e marcar o dia. Quem
 * foi convidado chega para confirmar presença e ver as próprias estatísticas —
 * e para essa pessoa "crie sua pelada" é a instrução errada, dita no primeiro
 * segundo de uso.
 *
 * Três cuidados, e cada um evita um jeito conhecido de irritar:
 *
 * 1. **Não trava nada.** A resposta só escolhe por qual dica o guia começa. As
 *    permissões continuam vindo do servidor (dono/diretoria/membro), e quem
 *    respondeu "só jogar" cria uma pelada no minuto seguinte se quiser — e
 *    recebe as dicas de organizador na hora, porque elas olham o que a conta
 *    virou, não o que ela respondeu.
 * 2. **Não pergunta a quem já respondeu com o uso.** Conta que já tem pelada
 *    não vê esta tela: o papel é deduzido em silêncio (é dono de alguma? então
 *    organizador) e gravado. Perguntar o óbvio para as 38 contas que já existem
 *    seria cobrar um pedágio de quem já está dentro.
 * 3. **Não atropela o convite.** Se há convite pendente, ele fala primeiro:
 *    a pessoa clicou num link para entrar numa pelada, e essa é a conversa.
 */
export function EscolhaDePapelGate() {
  const { profile, loaded: perfilCarregado, needsSetup, updateProfile } = useProfile();
  const { state, loaded: appCarregado, roleFor, pendingInvites } = useAppState();
  const { session } = useAuth();
  const [salvando, setSalvando] = useState<PapelInicial | null>(null);

  const peladas = state.peladas ?? [];
  const jaRespondeu = !!profile?.papelInicial;
  // A trava do e-mail legado é um modal SEM saída, e este gate monta depois
  // dela na árvore do `_layout` — subia por cima. A conta trancada via "Como
  // você vai usar?", respondia, e a resposta ainda destravava o `GuiaDeUso`,
  // que navega. Mesma cessão que o `ConviteLinkGate` já faz, inclusive no
  // 'carregando': enquanto não se sabe, não se mostra.
  const travaDoEmailLegado = useEmailLegadoTrancado(session?.user.id);
  const pronto = perfilCarregado && appCarregado && !!profile && travaDoEmailLegado === 'livre';

  // Uma tentativa por sessão, e é o ponto todo do ref: `updateProfile` nasce de
  // novo a cada render do provider, então o efeito reagenda a cada render — sem
  // esta trava, o intervalo entre pedir a gravação e ela voltar vira uma rajada
  // de updates na mesma linha do perfil. Escrita é o recurso que este app mede.
  const jaDeduziu = useRef(false);

  // Dedução silenciosa para quem já usa o app: nenhuma tela, nenhuma pergunta.
  useEffect(() => {
    if (!pronto || jaRespondeu || peladas.length === 0) return;
    if (jaDeduziu.current) return;
    jaDeduziu.current = true;
    const ehOrganizador = peladas.some((p) => {
      const papel = roleFor(p.id);
      return papel === 'dono' || papel === 'diretoria';
    });
    // Se a gravação falhar (offline no primeiro uso), o ref volta a `false`:
    // preso em `true`, nada mais tentava na sessão inteira e a pergunta de
    // primeiro uso podia reaparecer para quem já usa o app — o que a AD-019
    // proíbe.
    void updateProfile({ papelInicial: ehOrganizador ? 'organizador' : 'jogador' }).then(
      (erro) => {
        if (erro) jaDeduziu.current = false;
      },
      () => {
        jaDeduziu.current = false;
      }
    );
  }, [pronto, jaRespondeu, peladas, roleFor, updateProfile]);

  if (!pronto || jaRespondeu) return null;
  // Perfil sem apelido: o modal obrigatório de perfil está na frente, e duas
  // perguntas empilhadas no primeiro segundo é o que faz gente fechar o app.
  if (needsSetup) return null;
  if (peladas.length > 0) return null;
  if (pendingInvites.length > 0) return null;
  // A regra 3 acima valia só para o convite por e-mail, porque era o único que
  // existia. Com o link (`?convite=CODIGO`) ela passa a valer para ele também —
  // medido no navegador em 02/09: quem chegava pelo link via as duas perguntas
  // na mesma tela, e a de papel por cima. Só espia; carimbar o dono do convite é
  // trabalho do `ConviteLinkGate`, que é quem de fato pergunta.
  if (espiarConvitePendente(session?.user.id)) return null;

  async function escolher(papel: PapelInicial) {
    if (salvando) return;
    setSalvando(papel);
    await updateProfile({ papelInicial: papel });
    setSalvando(null);
  }

  return (
    <Modal visible transparent animationType="fade" onRequestClose={() => {}}>
      <View style={styles.scrim}>
        <View style={styles.card}>
          <Ionicons name="football" size={32} color={colors.primary} />
          <Text accessibilityRole="header" style={styles.titulo}>Como você vai usar?</Text>
          <Text style={styles.subtitulo}>
            Serve só pra eu te mostrar o caminho certo. Você pode fazer as duas coisas depois.
          </Text>

          <Opcao
            icone="clipboard-outline"
            titulo="Vou organizar minha pelada"
            texto="Criar a pelada, chamar a galera, marcar o dia e cuidar da caixinha."
            carregando={salvando === 'organizador'}
            desabilitado={!!salvando}
            onPress={() => escolher('organizador')}
          />
          <Opcao
            icone="person-outline"
            titulo="Só vou jogar"
            texto="Entrar na pelada de alguém, confirmar presença e acompanhar minhas estatísticas."
            carregando={salvando === 'jogador'}
            desabilitado={!!salvando}
            onPress={() => escolher('jogador')}
          />
        </View>
      </View>
    </Modal>
  );
}

function Opcao({
  icone, titulo, texto, onPress, carregando, desabilitado,
}: {
  icone: string;
  titulo: string;
  texto: string;
  onPress: () => void;
  carregando: boolean;
  desabilitado: boolean;
}) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={titulo}
      disabled={desabilitado}
      onPress={onPress}
      style={({ pressed }) => [styles.opcao, pressed && styles.opcaoPressionada, desabilitado && styles.opcaoDesabilitada]}
    >
      <View style={styles.opcaoIcone}>
        <Ionicons name={icone as never} size={20} color={colors.primary} />
      </View>
      <View style={styles.opcaoTextos}>
        <Text style={styles.opcaoTitulo}>{carregando ? 'Salvando...' : titulo}</Text>
        <Text style={styles.opcaoTexto}>{texto}</Text>
      </View>
      <Ionicons name="chevron-forward" size={18} color={colors.textMuted} />
    </Pressable>
  );
}

const styles = StyleSheet.create({
  scrim: { flex: 1, backgroundColor: 'rgba(2, 8, 17, 0.9)', alignItems: 'center', justifyContent: 'center', padding: spacing.lg },
  card: {
    width: '100%', maxWidth: 470, alignItems: 'center', gap: spacing.sm,
    backgroundColor: colors.surfaceRaised, borderRadius: radii.lg, borderWidth: 1,
    borderColor: 'rgba(200, 255, 61, 0.28)', padding: spacing.lg,
  },
  titulo: { fontFamily: typography.display, fontSize: 26, color: colors.textPrimary, textTransform: 'uppercase', letterSpacing: 0.6 },
  subtitulo: { fontSize: fontSizes.label, lineHeight: 18, color: colors.textSecondary, textAlign: 'center', marginBottom: spacing.sm },
  opcao: {
    width: '100%', flexDirection: 'row', alignItems: 'center', gap: spacing.sm,
    backgroundColor: colors.surface, borderRadius: radii.md, borderWidth: 1, borderColor: colors.borderStrong,
    padding: spacing.md,
  },
  opcaoPressionada: { borderColor: colors.primary, backgroundColor: colors.primaryMuted },
  opcaoDesabilitada: { opacity: 0.6 },
  opcaoIcone: { width: 38, height: 38, borderRadius: 19, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.primaryMuted },
  opcaoTextos: { flex: 1, gap: 2 },
  opcaoTitulo: { fontSize: fontSizes.body, fontWeight: '800', color: colors.textPrimary },
  opcaoTexto: { fontSize: 12, lineHeight: 17, color: colors.textSecondary },
});
