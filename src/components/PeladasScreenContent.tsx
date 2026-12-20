import { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, FlatList, Modal, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import * as Linking from 'expo-linking';
import { Redirect, router, useLocalSearchParams } from 'expo-router';
import { SafeAreaView } from 'react-native-safe-area-context';
import Ionicons from '@expo/vector-icons/Ionicons';
import { Image } from 'expo-image';

import { useAuth } from '@/src/state/AuthContext';
import { useProfile } from '@/src/state/ProfileContext';
import { useFeedback } from '@/src/state/FeedbackContext';
import { useAppState } from '@/src/state/AppStateContext';
import { getActiveEventForPelada } from '@/src/state/reducer';
import { JoinByCodeModal } from '@/src/components/JoinByCodeModal';
import { ProfileModal } from '@/src/components/ProfileModal';
import { PaywallCard } from '@/src/components/PaywallCard';
import { SubscriptionManageModal } from '@/src/components/SubscriptionManageModal';
import { SubscriptionsHubModal } from '@/src/components/SubscriptionsHubModal';
import { confirmAction } from '@/src/lib/confirm';
import { playStoreSubscriptionUrl, resolveManageAction } from '@/src/lib/subscriptionManage';
import { Avatar } from '@/src/components/Avatar';
import { AnimatedButton } from '@/src/components/AnimatedButton';
import { AnimatedCard } from '@/src/components/AnimatedCard';
import { IconButton } from '@/src/components/IconButton';
import { NotificationBellButton } from '@/src/components/NotificationBellButton';
import { NavMenuDrawer } from '@/src/components/NavMenuDrawer';
import { PeladaHero } from '@/src/components/PeladaHero';
import { ProBadge } from '@/src/components/ProBadge';
import { colors, radii, spacing } from '@/src/theme/colors';
import { fontSizes, typography } from '@/src/theme/typography';
import { supabase } from '@/src/lib/supabase';

const JOGADOR_PRO_UNLOCKS = [
  'Métricas exclusivas (evolução de nota, comparação com outros jogadores)',
  'Cosmético exclusivo na sua carta evolutiva',
];

export default function PeladasScreenContent() {
  const { session, loaded: authLoaded, email, signOut, updateEmail, requestLegacyEmailMigration, updatePassword, deleteAccount } = useAuth();
  const { legacyEmail } = useLocalSearchParams<{ legacyEmail?: string }>();
  const { profile, needsSetup } = useProfile();
  const { state, selectPelada, refreshFromRemote, roleFor, isPeladaPro, isMemberPro } = useAppState();
  const { openSpontaneous, optedOut: feedbackOptedOut, setOptedOut: setFeedbackOptedOut } = useFeedback();
  const [joinModalOpen, setJoinModalOpen] = useState(false);
  const [profileOpen, setProfileOpen] = useState(false);
  const [navMenuOpen, setNavMenuOpen] = useState(false);
  const [proModalOpen, setProModalOpen] = useState(false);
  const [managingPro, setManagingPro] = useState(false);
  const [manageModalOpen, setManageModalOpen] = useState(false);
  const [subscriptionsHubOpen, setSubscriptionsHubOpen] = useState(false);
  const [accountModalOpen, setAccountModalOpen] = useState(false);
  const [accountView, setAccountView] = useState<'overview' | 'email' | 'password' | 'legacy'>('overview');
  const [newEmail, setNewEmail] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [passwordConfirmation, setPasswordConfirmation] = useState('');
  const [accountSaving, setAccountSaving] = useState(false);
  const [accountError, setAccountError] = useState<string | null>(null);
  const [legacyMigration, setLegacyMigration] = useState<{ status: 'pending' | 'confirmation_sent' | 'completed'; grace_ends_at: string } | null>(null);
  const currentUserId = session?.user.id;
  const alreadyJogadorPro = isMemberPro();

  function handleManageJogadorPro() {
    if (!session) return;
    // Assinatura Asaas tem extrato + cancelar dentro do próprio app; o que
    // não é Asaas é liberação manual, sem cobrança pra gerenciar (a Stripe
    // saiu em 2026-08-21, ver subscriptionManage.ts).
    const subscription = state.subscriptions.find((s) => s.scope === 'member' && s.scopeId === session.user.id);
    const acao = resolveManageAction(subscription);
    if (acao === 'open-modal') {
      setManageModalOpen(true);
      return;
    }
    if (acao === 'play-store') {
      confirmAction(
        'Jogador Pro pela Play Store',
        'Quem cobra essa assinatura é o Google. O extrato e o cancelamento ficam na sua conta da Play Store.',
        'Abrir Play Store',
        () => void Linking.openURL(playStoreSubscriptionUrl('member')),
      );
      return;
    }
    confirmAction('Jogador Pro liberado', 'Seu acesso foi liberado manualmente, não é uma assinatura paga — não tem portal de cobrança pra gerenciar.', 'OK', () => {});
  }

  async function handlePasswordChange() {
    if (accountSaving) return;
    if (newPassword !== passwordConfirmation) {
      setAccountError('As senhas não conferem.');
      return;
    }
    setAccountSaving(true);
    setAccountError(null);
    const error = await updatePassword(newPassword);
    setAccountSaving(false);
    if (error) return setAccountError(error);
    setNewPassword('');
    setPasswordConfirmation('');
    setAccountModalOpen(false);
    confirmAction('Senha atualizada', 'Sua nova senha já está valendo.', 'OK', () => {});
  }

  async function handleEmailChange() {
    if (accountSaving) return;
    setAccountSaving(true);
    setAccountError(null);
    const error = await updateEmail(newEmail);
    setAccountSaving(false);
    if (error) return setAccountError(error);
    setNewEmail('');
    setAccountView('overview');
    confirmAction('Confira seus emails', 'Enviamos confirmações para concluir a troca do seu email.', 'OK', () => {});
  }

  async function handleLegacyEmailMigration() {
    if (accountSaving) return;
    setAccountSaving(true);
    setAccountError(null);
    const error = await requestLegacyEmailMigration(newEmail);
    setAccountSaving(false);
    if (error) return setAccountError(error);
    setNewEmail('');
    setLegacyMigration((current) => current ? { ...current, status: 'confirmation_sent' } : current);
    setAccountView('overview');
    confirmAction('Confira seu novo email', 'Enviamos um link de confirmação. Ele expira em 1 hora.', 'OK', () => {});
  }

  function openAccountSecurity() {
    setNavMenuOpen(false);
    setAccountError(null);
    setNewEmail('');
    setNewPassword('');
    setPasswordConfirmation('');
    setAccountView('overview');
    setAccountModalOpen(true);
  }

  useEffect(() => {
    if (!currentUserId) return;
    let active = true;
    void supabase
      .from('legacy_email_migrations')
      .select('status,grace_ends_at')
      .eq('user_id', currentUserId)
      .maybeSingle()
      .then(({ data }) => {
        if (active && data && data.status !== 'completed') setLegacyMigration(data as typeof legacyMigration);
      });
    return () => { active = false; };
  }, [currentUserId]);

  useEffect(() => {
    if (legacyEmail === '1' && legacyMigration) {
      openAccountSecurity();
      setAccountView('legacy');
    }
  }, [legacyEmail, legacyMigration]);

  function handleDeleteAccount() {
    confirmAction(
      'Excluir minha conta?',
      // O texto anterior prometia o oposto do que o servidor faz: `delete_my_account`
      // RECUSA a exclusão enquanto você for dono de uma pelada com outras pessoas
      // dentro (a pelada é história delas também). Só a pelada em que você está
      // sozinho vai embora junto. Informação ao titular, LGPD Art. 9º.
      'Essa ação é permanente e seus dados serão apagados. Pelada em que você está sozinho é excluída junto. Se você for dono de uma pelada com outras pessoas, a exclusão é recusada até você excluir essa pelada ou passá-la para outra pessoa.',
      'Excluir conta',
      async () => {
        setAccountSaving(true);
        const error = await deleteAccount();
        setAccountSaving(false);
        if (error) setAccountError(error);
      },
      true
    );
  }

  // First login (or any account without a display name yet) → nudge profile setup.
  // Also auto-closes if `needsSetup` flips back to false on its own (profile
  // load resolving a beat after `loaded` briefly read as true/apelido-less —
  // without this, that transient false-positive left the mandatory modal
  // stuck open forever on an account that already has a profile, only a
  // manual reload cleared it).
  const wasNeedsSetup = useRef(needsSetup);
  useEffect(() => {
    if (needsSetup) setProfileOpen(true);
    else if (wasNeedsSetup.current) setProfileOpen(false);
    wasNeedsSetup.current = needsSetup;
  }, [needsSetup]);

  if (authLoaded && !session) {
    return <Redirect href="/login" />;
  }

  const displayName = profile?.apelido ?? email ?? '';
  const daysLeftForLegacyEmail = legacyMigration
    ? Math.max(0, Math.ceil((new Date(legacyMigration.grace_ends_at).getTime() - Date.now()) / 86_400_000))
    : null;
  const legacyEmailUrgent = daysLeftForLegacyEmail !== null && daysLeftForLegacyEmail <= 7;

  async function handleSelect(peladaId: string) {
    selectPelada(peladaId);
    const event = getActiveEventForPelada(state, peladaId);
    // Between a round finishing and the next one being marked, the pelada
    // "lives" in the Tribunal da Pelada hub — that's where there's still
    // something to do (vote/veto/see results), not the roster's empty
    // "abrir pelada" prompt. Once a new round is marked, activeEvent is
    // truthy again and this naturally goes back to normal.
    //
    // Deliberately NOT a one-time nudge anymore — while that round's voting
    // window is still open, EVERY entry into the pelada lands back in
    // Tribunal (roster.tsx enforces this too, so deep-linking straight to
    // /roster can't bypass it either). Only once voting_closes_at passes
    // does /roster become reachable again. This is intentional friction to
    // push people to actually vote, not a bug.
    const peladaHistory = state.history.filter((h) => h.peladaId === peladaId);
    const latest = peladaHistory.reduce<(typeof peladaHistory)[number] | null>(
      (acc, entry) => (!acc || entry.finishedAt > acc.finishedAt ? entry : acc),
      null
    );
    let target: '/matchday' | '/roster' | '/mercado' = '/roster';
    if (event?.started) {
      target = '/matchday';
    } else if (event) {
      target = '/roster';
    } else if (latest && new Date() < new Date(latest.votingClosesAt)) {
      target = '/mercado';
    }
    router.replace(target as never);
  }

  return (
    <SafeAreaView style={styles.container}>
      <PeladaHero
        eyebrow="SEU CAMPO"
        title="Minhas Peladas"
        subtitle={state.peladas.length === 1 ? '1 pelada no seu painel' : `${state.peladas.length} peladas no seu painel`}
      >
        <Pressable accessibilityRole="button" onPress={() => setProfileOpen(true)}>
          <Avatar name={displayName || '?'} size={40} uri={profile?.fotoUrl} />
        </Pressable>
        <NotificationBellButton />
        {/* Sair da conta saiu daqui em 14/09/2026, no primeiro uso real do app
            nativo: eram QUATRO alvos de toque lado a lado no cabeçalho (avatar,
            sino, menu e sair), e no dedo eles se encostavam — o dono relatou
            tocar no sino e cair no menu.

            Sair continua existindo, no próprio menu ao lado (item `logout`,
            com a mesma confirmação). Não é remoção de função, é remoção de
            atalho: ação destrutiva a um toque da tela principal, colada no
            menu, é acidente esperando acontecer. */}
        <IconButton name="menu-outline" onPress={() => setNavMenuOpen(true)} />
      </PeladaHero>

      <FlatList
        style={styles.list}
        contentContainerStyle={styles.listContent}
        data={state.peladas}
        ListHeaderComponent={legacyMigration ? (
          <Pressable accessibilityRole="button" style={[styles.legacyNotice, legacyEmailUrgent && styles.legacyNoticeUrgent]} onPress={() => { openAccountSecurity(); setAccountView('legacy'); }}>
            <Ionicons name="mail-unread-outline" size={22} color={legacyEmailUrgent ? colors.danger : colors.primary} />
            <View style={styles.legacyNoticeCopy}>
              <Text style={[styles.legacyNoticeTitle, legacyEmailUrgent && styles.legacyNoticeTitleUrgent]}>{legacyEmailUrgent ? 'Prazo final para atualizar seu email' : 'Atualize seu email'}</Text>
              {/* O aviso dizia o benefício ("recuperar sua senha") e calava a
                  consequência. A partir do vencimento o app fica bloqueado até
                  a confirmação — quem só descobre isso na hora em que o modal
                  acende não teve chance de resolver antes. Nos últimos 7 dias,
                  então, o texto diz o que vai acontecer. */}
              <Text style={styles.legacyNoticeText}>{daysLeftForLegacyEmail === 0
                ? 'Seu prazo terminou. Confirme agora para voltar a usar o app.'
                : legacyEmailUrgent
                  ? `Faltam ${daysLeftForLegacyEmail} dias. Depois disso o app fica bloqueado até você confirmar um email real.`
                  : `Confirme um email real em até ${daysLeftForLegacyEmail} dias para recuperar sua senha e receber avisos.`}</Text>
            </View>
            <Ionicons name="chevron-forward" size={19} color={colors.textMuted} />
          </Pressable>
        ) : null}
        keyExtractor={(p) => p.id}
        ItemSeparatorComponent={() => <View style={{ height: spacing.sm }} />}
        ListEmptyComponent={
          <View style={styles.emptyState}>
            <View style={styles.emptyIcon}><Ionicons name="football-outline" size={34} color={colors.primary} /></View>
            <Text style={styles.emptyTitle}>Seu campo começa aqui</Text>
            <Text style={styles.empty}>Crie a primeira pelada e reúna a turma em um só lugar.</Text>
          </View>
        }
        renderItem={({ item }) => {
          const event = getActiveEventForPelada(state, item.id);
          const memberCount = state.members.filter((m) => m.peladaId === item.id).length;
          const role = roleFor(item.id);
          const isPlaying = !!event?.started;
          const isScheduled = !!event && event.status !== 'rascunho';
          const roundLabel = isPlaying ? 'DIA DE JOGO' : isScheduled ? 'PELADA MARCADA' : 'SEM RODADA';
          const roundColor = isPlaying ? colors.gold : isScheduled ? colors.primary : colors.textMuted;
          return (
            <AnimatedCard onPress={() => handleSelect(item.id)}>
              <View style={styles.cardRow}>
                {item.crestUrl ? (
                  <View style={styles.crestMark}>
                    <Image source={{ uri: item.crestUrl }} contentFit="contain" cachePolicy="memory-disk" style={styles.crestImage} />
                  </View>
                ) : (
                  <View style={styles.ballMark}>
                    <Ionicons name={isPlaying ? 'flash' : 'football'} size={20} color={roundColor} />
                  </View>
                )}
                <View style={styles.cardCopy}>
                  <View style={styles.cardTitleRow}>
                    <Text style={styles.cardTitle} numberOfLines={1}>
                      {item.name}
                    </Text>
                    {isPeladaPro(item.id) && <ProBadge />}
                    {role === 'diretoria' && (
                      <View style={styles.diretoriaBadge}>
                        <Text style={styles.diretoriaBadgeText}>diretoria</Text>
                      </View>
                    )}
                  </View>
                  <Text style={styles.cardSubtitle} numberOfLines={1}>
                    {event && event.status !== 'rascunho' && event.date
                      ? `${event.local} · ${event.date}`
                      : 'Organize a próxima rodada'}
                  </Text>
                </View>
                <Ionicons name="chevron-forward" size={20} color={colors.textMuted} />
              </View>
              <View style={styles.cardFooter}>
                <View style={styles.membersChip}>
                  <Ionicons name="people-outline" size={14} color={colors.textSecondary} />
                  <Text style={styles.membersText}>{memberCount} {memberCount === 1 ? 'membro' : 'membros'}</Text>
                </View>
                <View style={[styles.roundChip, { backgroundColor: `${roundColor}20` }]}>
                  <View style={[styles.roundDot, { backgroundColor: roundColor }]} />
                  <Text style={[styles.roundText, { color: roundColor }]}>{roundLabel}</Text>
                </View>
              </View>
            </AnimatedCard>
          );
        }}
      />

      <AnimatedButton
        label="Entrar com código"
        variant="secondary"
        onPress={() => setJoinModalOpen(true)}
        style={{ marginTop: spacing.md }}
      />

      <AnimatedButton
        label="+ Nova Pelada"
        onPress={() => router.push('/create-event')}
        style={{ marginVertical: spacing.md }}
      />

      <JoinByCodeModal
        visible={joinModalOpen}
        onClose={() => setJoinModalOpen(false)}
        onJoined={refreshFromRemote}
      />

      <ProfileModal
        visible={profileOpen}
        mandatory={needsSetup}
        onClose={() => setProfileOpen(false)}
      />

      <NavMenuDrawer
        visible={navMenuOpen}
        items={[
          {
            key: 'profile',
            icon: 'person-outline',
            label: 'Perfil',
            onPress: () => {
              setNavMenuOpen(false);
              setProfileOpen(true);
            },
          },
          {
            key: 'account',
            icon: 'shield-checkmark-outline',
            label: 'Segurança da conta',
            onPress: openAccountSecurity,
          },
          {
            key: 'logout',
            icon: 'log-out-outline',
            label: 'Sair da conta',
            onPress: () => {
              setNavMenuOpen(false);
              confirmAction('Sair da conta?', 'Você precisará informar sua senha para entrar novamente.', 'Sair', () => void signOut(), true);
            },
          },
          {
            key: 'jogador-pro',
            icon: 'star-outline',
            label: alreadyJogadorPro ? 'Jogador Pro ✓' : 'Virar Jogador Pro',
            onPress: () => {
              setNavMenuOpen(false);
              setProModalOpen(true);
            },
          },
          {
            key: 'subscriptions',
            icon: 'card-outline',
            label: 'Gerenciar assinaturas',
            onPress: () => {
              setNavMenuOpen(false);
              setSubscriptionsHubOpen(true);
            },
          },
        ]}
        onClose={() => setNavMenuOpen(false)}
      />

      <Modal visible={proModalOpen} transparent animationType="fade" onRequestClose={() => setProModalOpen(false)}>
        <View style={styles.proScrim}>
          <View style={styles.proModalWrap}>
            {session && (
              alreadyJogadorPro ? (
                <View style={styles.proActiveCard}>
                  <Ionicons name="checkmark-circle" size={28} color={colors.primary} />
                  <Text style={styles.proActiveTitle}>Você já é Jogador Pro!</Text>
                  <AnimatedButton
                    label={managingPro ? 'Abrindo...' : 'Gerenciar assinatura'}
                    variant="secondary"
                    loading={managingPro}
                    disabled={managingPro}
                    onPress={handleManageJogadorPro}
                    style={{ marginTop: spacing.md, alignSelf: 'stretch' }}
                  />
                </View>
              ) : (
                <PaywallCard scope="member" scopeId={session.user.id} unlocks={JOGADOR_PRO_UNLOCKS} />
              )
            )}
            <Pressable accessibilityRole="button" style={styles.proClose} onPress={() => setProModalOpen(false)}>
              <Text style={styles.proCloseText}>Fechar</Text>
            </Pressable>
          </View>
        </View>
      </Modal>

      {session && (
        <SubscriptionManageModal
          visible={manageModalOpen}
          onClose={() => setManageModalOpen(false)}
          scope="member"
          scopeId={session.user.id}
          planLabel="Jogador Pro"
        />
      )}

      <SubscriptionsHubModal visible={subscriptionsHubOpen} onClose={() => setSubscriptionsHubOpen(false)} />

      <Modal visible={accountModalOpen} transparent animationType="fade" onRequestClose={() => !accountSaving && setAccountModalOpen(false)}>
        <View style={styles.proScrim}>
          <View style={styles.accountCard}>
            {accountView === 'overview' ? (
              <>
                <Text style={styles.accountTitle}>Segurança da conta</Text>
                <Text style={styles.accountSubtitle}>Gerencie o acesso e os dados da sua conta.</Text>
                <View style={styles.accountEmailRow}>
                  <Ionicons name="mail-outline" size={19} color={colors.primary} />
                  <Text style={styles.accountEmail} numberOfLines={1}>{email ?? 'Email não disponível'}</Text>
                </View>
                <Pressable accessibilityRole="button" style={styles.accountAction} onPress={() => { setAccountError(null); setAccountView(legacyMigration ? 'legacy' : 'email'); }}>
                  <Ionicons name="mail-outline" size={21} color={colors.primary} />
                  <View style={styles.accountActionCopy}>
                    <Text style={styles.accountActionTitle}>{legacyMigration ? 'Atualizar email' : 'Trocar email'}</Text>
                    <Text style={styles.accountActionHint}>{legacyMigration ? 'Confirme somente no seu novo email.' : 'Confirme a troca pelos seus emails.'}</Text>
                  </View>
                  <Ionicons name="chevron-forward" size={19} color={colors.textMuted} />
                </Pressable>
                <Pressable accessibilityRole="button" style={styles.accountAction} onPress={() => { setAccountError(null); setAccountView('password'); }}>
                  <Ionicons name="key-outline" size={21} color={colors.primary} />
                  <View style={styles.accountActionCopy}>
                    <Text style={styles.accountActionTitle}>Trocar senha</Text>
                    <Text style={styles.accountActionHint}>Use uma senha forte e exclusiva.</Text>
                  </View>
                  <Ionicons name="chevron-forward" size={19} color={colors.textMuted} />
                </Pressable>
                {/* Ponto de entrada permanente do FDBK-08: quem quer opinar por
                    conta própria não deve depender de um gatilho aparecer. */}
                <Pressable accessibilityRole="button" style={styles.accountAction} onPress={() => { setAccountModalOpen(false); openSpontaneous(); }}>
                  <Ionicons name="chatbubble-ellipses-outline" size={21} color={colors.primary} />
                  <View style={styles.accountActionCopy}>
                    <Text style={styles.accountActionTitle}>Enviar uma opinião</Text>
                    <Text style={styles.accountActionHint}>Conte o que está bom ou o que atrapalha.</Text>
                  </View>
                  <Ionicons name="chevron-forward" size={19} color={colors.textMuted} />
                </Pressable>
                {/* Quem calou pode voltar a falar sem precisar falar com
                    ninguém — inclusive quem foi silenciado automaticamente
                    depois de três dispensas seguidas. */}
                {feedbackOptedOut && (
                  <Pressable accessibilityRole="button" style={styles.accountAction} onPress={() => void setFeedbackOptedOut(false)}>
                    <Ionicons name="notifications-outline" size={21} color={colors.primary} />
                    <View style={styles.accountActionCopy}>
                      <Text style={styles.accountActionTitle}>Voltar a receber pedidos de opinião</Text>
                      <Text style={styles.accountActionHint}>Hoje você não recebe nenhum.</Text>
                    </View>
                    <Ionicons name="chevron-forward" size={19} color={colors.textMuted} />
                  </Pressable>
                )}
                {/* Os documentos legais eram alcançáveis SÓ pela tela de login: depois
                    de entrar, ninguém mais achava a política que fala dos próprios
                    dados. LGPD Art. 9º — informação clara e de fácil acesso. */}
                <View style={styles.accountLegalLinks}>
                  <Pressable accessibilityRole="button" onPress={() => { setAccountModalOpen(false); router.push('/privacy' as never); }} hitSlop={8}>
                    <Text style={styles.accountLegalLink}>Política de Privacidade</Text>
                  </Pressable>
                  <Text style={styles.accountLegalSeparator}>·</Text>
                  <Pressable accessibilityRole="button" onPress={() => { setAccountModalOpen(false); router.push('/terms' as never); }} hitSlop={8}>
                    <Text style={styles.accountLegalLink}>Termos de Uso</Text>
                  </Pressable>
                </View>
                <Pressable accessibilityRole="button" disabled={accountSaving} onPress={handleDeleteAccount} style={styles.deleteAccountButton}>
                  {accountSaving ? <ActivityIndicator color={colors.danger} /> : <Text style={styles.deleteAccountText}>Excluir minha conta</Text>}
                </Pressable>
              </>
            ) : accountView === 'email' ? (
              <>
                <Pressable accessibilityRole="button" disabled={accountSaving} onPress={() => { setAccountError(null); setAccountView('overview'); }} style={styles.accountBack}>
                  <Ionicons name="arrow-back" size={18} color={colors.textSecondary} /><Text style={styles.accountBackText}>Segurança da conta</Text>
                </Pressable>
                <Text style={styles.accountTitle}>Trocar email</Text>
                <Text style={styles.accountSubtitle}>Para sua segurança, a mudança precisa ser confirmada por email.</Text>
                <TextInput style={styles.accountInput} value={newEmail} onChangeText={setNewEmail} placeholder="contato@exemplo.com" placeholderTextColor={colors.textMuted} keyboardType="email-address" autoCapitalize="none" autoCorrect={false} textContentType="emailAddress" />
                {accountError && <Text style={styles.accountError}>{accountError}</Text>}
                <AnimatedButton label="Enviar confirmações" loading={accountSaving} disabled={accountSaving} onPress={handleEmailChange} style={{ marginTop: spacing.md }} />
              </>
            ) : accountView === 'legacy' ? (
              <>
                <Pressable accessibilityRole="button" disabled={accountSaving} onPress={() => { setAccountError(null); setAccountView('overview'); }} style={styles.accountBack}>
                  <Ionicons name="arrow-back" size={18} color={colors.textSecondary} /><Text style={styles.accountBackText}>Segurança da conta</Text>
                </Pressable>
                <Text style={styles.accountTitle}>Atualize seu email</Text>
                <Text style={styles.accountSubtitle}>Algumas contas antigas foram criadas sem confirmação. Escolha um email real e confirme por ele.</Text>
                <TextInput style={styles.accountInput} value={newEmail} onChangeText={setNewEmail} placeholder="contato@exemplo.com" placeholderTextColor={colors.textMuted} keyboardType="email-address" autoCapitalize="none" autoCorrect={false} textContentType="emailAddress" />
                {accountError && <Text style={styles.accountError}>{accountError}</Text>}
                <AnimatedButton label="Enviar confirmação" loading={accountSaving} disabled={accountSaving} onPress={handleLegacyEmailMigration} style={{ marginTop: spacing.md }} />
              </>
            ) : (
              <>
                <Pressable accessibilityRole="button" disabled={accountSaving} onPress={() => { setAccountError(null); setAccountView('overview'); }} style={styles.accountBack}>
                  <Ionicons name="arrow-back" size={18} color={colors.textSecondary} /><Text style={styles.accountBackText}>Segurança da conta</Text>
                </Pressable>
                <Text style={styles.accountTitle}>Trocar senha</Text>
                <Text style={styles.accountSubtitle}>Use 8+ caracteres, com maiúscula, minúscula, número e símbolo.</Text>
                <TextInput style={styles.accountInput} value={newPassword} onChangeText={setNewPassword} secureTextEntry autoCapitalize="none" autoCorrect={false} textContentType="newPassword" placeholder="Nova senha" placeholderTextColor={colors.textMuted} />
                <TextInput style={styles.accountInput} value={passwordConfirmation} onChangeText={setPasswordConfirmation} secureTextEntry autoCapitalize="none" autoCorrect={false} textContentType="newPassword" placeholder="Repita a nova senha" placeholderTextColor={colors.textMuted} />
                {accountError && <Text style={styles.accountError}>{accountError}</Text>}
                <AnimatedButton label="Atualizar senha" loading={accountSaving} disabled={accountSaving} onPress={handlePasswordChange} style={{ marginTop: spacing.md }} />
              </>
            )}
            <Pressable accessibilityRole="button" disabled={accountSaving} onPress={() => setAccountModalOpen(false)} style={styles.proClose}>
              <Text style={styles.proCloseText}>{accountView === 'overview' ? 'Fechar' : 'Cancelar'}</Text>
            </Pressable>
          </View>
        </View>
      </Modal>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: colors.bg, paddingHorizontal: 20, paddingTop: 12 },
  list: { flex: 1 },
  listContent: { paddingBottom: spacing.md },
  legacyNotice: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, backgroundColor: colors.primaryMuted, borderWidth: 1, borderColor: colors.borderStrong, padding: spacing.md, borderRadius: radii.md, marginBottom: spacing.md },
  legacyNoticeUrgent: { backgroundColor: `${colors.danger}16`, borderColor: `${colors.danger}70` },
  legacyNoticeCopy: { flex: 1 },
  legacyNoticeTitle: { color: colors.textPrimary, fontWeight: '800', marginBottom: 3 },
  legacyNoticeTitleUrgent: { color: colors.danger },
  legacyNoticeText: { color: colors.textSecondary, fontSize: 12, lineHeight: 17 },
  emptyState: { alignItems: 'center', marginTop: 58, gap: spacing.sm, paddingHorizontal: 36 },
  emptyIcon: { width: 76, height: 76, alignItems: 'center', justifyContent: 'center', borderRadius: radii.pill, backgroundColor: colors.primaryMuted, borderWidth: 1, borderColor: colors.borderStrong, marginBottom: spacing.sm },
  emptyTitle: { color: colors.textPrimary, fontFamily: typography.display, fontSize: 27, letterSpacing: 0.2 },
  empty: { color: colors.textSecondary, textAlign: 'center', lineHeight: 20 },
  cardRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  ballMark: { width: 44, height: 44, borderRadius: radii.md, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.surfaceRaised, borderWidth: 1, borderColor: colors.borderStrong },
  crestMark: { width: 58, height: 58, alignItems: 'center', justifyContent: 'center' },
  crestImage: { width: 58, height: 58 },
  cardCopy: { flex: 1, minWidth: 0 },
  cardTitleRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  cardTitle: { color: colors.textPrimary, fontFamily: typography.displayBold, fontSize: 23, letterSpacing: 0.15, flexShrink: 1 },
  diretoriaBadge: {
    backgroundColor: colors.goldMuted,
    borderRadius: radii.pill,
    paddingHorizontal: 8,
    paddingVertical: 2,
  },
  diretoriaBadgeText: { color: colors.gold, fontSize: fontSizes.overline, fontWeight: '800', textTransform: 'uppercase' },
  cardSubtitle: { color: colors.textSecondary, fontSize: 12, marginTop: 2 },
  cardFooter: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginTop: spacing.md, paddingTop: spacing.sm, borderTopWidth: 1, borderTopColor: colors.border },
  membersChip: { flexDirection: 'row', alignItems: 'center', gap: 5 },
  membersText: { color: colors.textSecondary, fontSize: 12, fontWeight: '600' },
  roundChip: { flexDirection: 'row', alignItems: 'center', gap: 6, borderRadius: radii.pill, paddingHorizontal: 8, paddingVertical: 5 },
  roundDot: { width: 6, height: 6, borderRadius: radii.pill },
  roundText: { fontFamily: typography.displayBold, fontSize: 12, letterSpacing: 0.45 },
  proScrim: { flex: 1, backgroundColor: colors.overlay, alignItems: 'center', justifyContent: 'center', padding: spacing.lg },
  proModalWrap: { width: '100%', maxWidth: 380, gap: spacing.sm },
  proActiveCard: {
    backgroundColor: colors.surface,
    borderRadius: radii.lg,
    borderWidth: 1,
    borderColor: colors.primary,
    padding: spacing.lg,
    alignItems: 'center',
    gap: spacing.xs,
  },
  proActiveTitle: { color: colors.textPrimary, fontSize: 16, fontWeight: '800' },
  proClose: { alignItems: 'center', paddingVertical: spacing.sm },
  proCloseText: { color: colors.textSecondary, fontWeight: '700' },
  accountCard: { width: '100%', maxWidth: 380, backgroundColor: colors.surface, borderRadius: radii.lg, padding: spacing.lg, borderWidth: 1, borderColor: colors.borderStrong },
  accountTitle: { color: colors.textPrimary, fontSize: fontSizes.heading, fontWeight: '800' },
  accountSubtitle: { color: colors.textSecondary, fontSize: fontSizes.label, lineHeight: 19, marginTop: spacing.xs },
  accountEmailRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, marginTop: spacing.lg, padding: spacing.md, backgroundColor: colors.bg, borderRadius: radii.md, borderWidth: 1, borderColor: colors.border },
  accountEmail: { color: colors.textPrimary, fontSize: 14, flex: 1 },
  accountAction: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, paddingVertical: spacing.md, borderBottomWidth: 1, borderBottomColor: colors.border },
  accountActionCopy: { flex: 1, gap: 2 },
  accountActionTitle: { color: colors.textPrimary, fontSize: fontSizes.body, fontWeight: '800' },
  accountActionHint: { color: colors.textSecondary, fontSize: 12 },
  accountBack: { flexDirection: 'row', alignItems: 'center', gap: 6, alignSelf: 'flex-start', marginBottom: spacing.md },
  accountBackText: { color: colors.textSecondary, fontSize: fontSizes.label, fontWeight: '700' },
  accountInput: { backgroundColor: colors.bg, borderRadius: radii.md, borderWidth: 1, borderColor: colors.border, color: colors.textPrimary, paddingHorizontal: 14, paddingVertical: 12, marginTop: spacing.lg },
  accountError: { color: colors.danger, fontSize: fontSizes.label, marginTop: spacing.sm },
  accountLegalLinks: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, marginTop: spacing.lg },
  accountLegalLink: { color: colors.textSecondary, fontSize: 12, fontWeight: '700', textDecorationLine: 'underline' },
  accountLegalSeparator: { color: colors.textMuted, fontSize: 12 },
  deleteAccountButton: { alignItems: 'center', paddingVertical: spacing.md, marginTop: spacing.md },
  deleteAccountText: { color: colors.danger, fontWeight: '800' },
});
