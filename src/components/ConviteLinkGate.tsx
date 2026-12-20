import { useEffect, useState } from 'react';
import { Modal, Platform, Pressable, StyleSheet, Text, View } from 'react-native';
import Ionicons from '@expo/vector-icons/Ionicons';

import { useAuth } from '@/src/state/AuthContext';
import { useAppState } from '@/src/state/AppStateContext';
import { useProfile } from '@/src/state/ProfileContext';
import { supabase } from '@/src/lib/supabase';
import {
  capturarConviteDaUrl,
  lerConvitePendente,
  limparConvitePendente,
  limparParamDaUrl,
} from '@/src/lib/conviteLink';
import { useEmailLegadoTrancado } from '@/src/lib/useEmailLegadoTrancado';
import { colors, radii, spacing } from '@/src/theme/colors';
import { typography } from '@/src/theme/typography';
import { AnimatedButton } from '@/src/components/AnimatedButton';

/**
 * Quem abriu um link de convite (`?convite=CODIGO`) entra na pelada — depois de
 * dizer que quer.
 *
 * Duas metades separadas de propósito, pela mesma razão que separam a captura de
 * aquisição: o código chega na barra de endereço ANTES de existir sessão, e é no
 * login que ele se perderia. Então a leitura acontece na abertura, guardada no
 * navegador, e a pergunta só aparece quando há sessão.
 *
 * **Link clicado não é aceite.** O convite por e-mail já exige aceite explícito
 * (achado de 2026-08-20: digitar o e-mail de alguém não pode botar a pessoa numa
 * pelada), e um link colado num grupo de WhatsApp é ainda mais fácil de tocar
 * sem querer. Entrar numa pelada expõe seu nome e sua presença a um grupo de
 * estranhos; isso se faz com um toque a mais, não com um a menos.
 *
 * Recusar APAGA o código guardado: um convite que reaparece a cada abertura
 * deixa de ser convite e vira cobrança.
 */
export function ConviteLinkGate() {
  const { session } = useAuth();
  const { refreshFromRemote, pendingInvites } = useAppState();
  // A resposta guarda de QUEM ela é, e não é preciosismo: no render em que a
  // sessão troca, o efeito abaixo ainda não rodou, e um `codigo` solto seria o
  // código do usuário ANTERIOR mostrado para o novo. Amarrar o dado no storage
  // não bastava — este estado é a segunda cópia dele. Mesma correção que
  // `useEmailLegadoTrancado` já tinha recebido, pelo mesmo motivo.
  const [pendente, setPendente] = useState<{ de: string | undefined; codigo: string | null }>({
    de: undefined,
    codigo: null,
  });
  const [busy, setBusy] = useState(false);
  const [erro, setErro] = useState<string | null>(null);
  const travaDoEmailLegado = useEmailLegadoTrancado(session?.user.id);
  const { needsSetup, loaded: perfilCarregado } = useProfile();

  // A URL só é lida uma vez, na abertura: depois disso o roteador já reescreveu a
  // barra de endereço e o parâmetro não está mais lá. Só CAPTURA — quem decide se
  // há pergunta a fazer é o efeito de baixo, que sabe de quem é a sessão.
  useEffect(() => {
    if (Platform.OS !== 'web' || typeof window === 'undefined') return;
    capturarConviteDaUrl();
  }, []);

  // Sessão nova (login recém-feito) reabre a pergunta: o código pode ter sido
  // guardado numa visita anterior, antes de a conta existir. O `userId` vai junto
  // porque o convite pertence a quem o viu primeiro — sem ele, a conta seguinte
  // no mesmo navegador herdaria o convite da anterior.
  const userId = session?.user.id;
  useEffect(() => {
    if (Platform.OS !== 'web' || typeof window === 'undefined') return;
    setPendente({ de: userId, codigo: userId ? lerConvitePendente(userId) : null });
  }, [userId]);

  // Enquanto a resposta for de outro usuário, não há pergunta a fazer.
  const codigo = pendente.de === userId ? pendente.codigo : null;

  if (!session || !codigo) return null;
  // Convite por e-mail é bloqueante e tem precedência; dois diálogos empilhados
  // não deixam nenhum dos dois legível. O código fica guardado e a pergunta volta.
  if (pendingInvites.length > 0) return null;
  // A trava do e-mail legado é de CLIENTE: quem prende é um modal sem botão de
  // fechar, e nada no servidor recusa a conta. Subir por cima dele não seria só
  // empilhamento — seria dar à conta trancada um botão que funciona, entrando
  // numa pelada pelo link. Achado da revisão do Codex em 02/09.
  //
  // 'carregando' também esconde, e essa metade foi o segundo achado da mesma
  // revisão: enquanto a resposta não chega não se sabe se a conta está presa, e
  // errar para o lado de mostrar abre exatamente a janela que a trava fecha. O
  // convite não é urgente; esperar meio segundo não custa nada a ninguém.
  if (travaDoEmailLegado !== 'livre') return null;
  // Mesma família de problema: o cadastro obrigatório de perfil é um modal
  // mandatório na tela de peladas. `EscolhaDePapelGate` e `GuiaDeUso` já cedem a
  // ele pelo mesmo motivo, e o convite entra na fila junto.
  if (!perfilCarregado || needsSetup) return null;

  async function entrar() {
    if (busy || !codigo) return;
    setBusy(true);
    setErro(null);
    const { error } = await supabase.rpc('join_pelada_by_code', { p_code: codigo });
    if (error) {
      setBusy(false);
      // O código guardado NÃO é apagado aqui: código inválido pode ser link
      // truncado pelo WhatsApp, e o limitador de tentativas pode ter batido por
      // motivo alheio. Quem apaga é a recusa explícita, logo abaixo.
      setErro(
        error.message?.includes('Muitas tentativas')
          ? 'Muitas tentativas seguidas. Espere alguns minutos e tente de novo.'
          : 'Esse convite não vale mais. Peça um link novo pra quem organiza.'
      );
      return;
    }
    // Espera o refresh terminar antes de fechar: fechar com a pelada ainda
    // ausente da lista é o mesmo defeito de "fecha em cima de dado velho"
    // corrigido no JoinByCodeModal.
    await refreshFromRemote();
    limparConvitePendente();
    limparParamDaUrl();
    setBusy(false);
    setPendente({ de: userId, codigo: null });
  }

  function recusar() {
    if (busy) return;
    limparConvitePendente();
    limparParamDaUrl();
    setPendente({ de: userId, codigo: null });
  }

  return (
    <Modal visible transparent animationType="fade" onRequestClose={recusar}>
      <View style={styles.scrim}>
        <View style={styles.card}>
          <Ionicons name="link" size={34} color={colors.primary} />
          <Text accessibilityRole="header" style={styles.title}>Convite de pelada</Text>
          <Text style={styles.subtitle}>
            Você abriu um link de convite com o código{' '}
            <Text style={styles.codigo}>{codigo}</Text>. Quer entrar nessa pelada?
          </Text>
          {erro && <Text style={styles.erro}>{erro}</Text>}
          <AnimatedButton
            label={busy ? 'Entrando...' : 'Entrar na pelada'}
            loading={busy}
            disabled={busy}
            onPress={entrar}
            style={{ marginTop: spacing.md }}
          />
          <Pressable accessibilityRole="button" disabled={busy} onPress={recusar} style={styles.recusar} hitSlop={8}>
            <Text style={styles.recusarText}>Agora não</Text>
          </Pressable>
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  scrim: { flex: 1, justifyContent: 'center', padding: 22, backgroundColor: 'rgba(0, 10, 23, 0.94)' },
  card: { maxWidth: 440, width: '100%', alignSelf: 'center', backgroundColor: colors.surface, borderColor: colors.borderStrong, borderWidth: 1, borderRadius: radii.lg, padding: spacing.lg, alignItems: 'center' },
  title: { color: colors.textPrimary, fontFamily: typography.displayBold, fontSize: 26, marginTop: spacing.sm, textAlign: 'center' },
  subtitle: { color: colors.textSecondary, lineHeight: 20, marginTop: spacing.sm, textAlign: 'center' },
  codigo: { color: colors.primary, fontWeight: '800', letterSpacing: 1 },
  erro: { color: colors.danger, lineHeight: 19, marginTop: spacing.md, textAlign: 'center' },
  recusar: { alignItems: 'center', paddingTop: spacing.md },
  recusarText: { color: colors.textMuted, fontWeight: '800' },
});
