import { useCallback, useEffect, useState } from 'react';
import { Platform, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { Redirect, router } from 'expo-router';
import { SafeAreaView } from 'react-native-safe-area-context';
import Ionicons from '@expo/vector-icons/Ionicons';
import * as Clipboard from 'expo-clipboard';

import { useAuth } from '@/src/state/AuthContext';
import { useAppState } from '@/src/state/AppStateContext';
import { supabase } from '@/src/lib/supabase';
import { IconButton } from '@/src/components/IconButton';
import { isValidEmail } from '@/src/lib/validators';
import { baseDoLink, montarLinkDeConvite } from '@/src/lib/conviteLink';
import { colors, radii, spacing } from '@/src/theme/colors';
import { fontSizes } from '@/src/theme/typography';

type Tab = 'email' | 'codigo';

function randomCode(): string {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let code = '';
  for (let i = 0; i < 6; i++) code += chars[Math.floor(Math.random() * chars.length)];
  return code;
}

export default function InviteScreen() {
  const { session, loaded: authLoaded } = useAuth();
  const { activePelada, roleFor } = useAppState();
  const [tab, setTab] = useState<Tab>('email');
  const [email, setEmail] = useState('');
  const [emailMsg, setEmailMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [actionMsg, setActionMsg] = useState<string | null>(null);
  const [inviteCode, setInviteCode] = useState<string | null>(null);
  const [pending, setPending] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [cancelingEmail, setCancelingEmail] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [copiedLink, setCopiedLink] = useState(false);

  const refresh = useCallback(async () => {
    if (!activePelada) return;
    const { data: pel } = await supabase
      .from('peladas')
      .select('invite_code')
      .eq('id', activePelada.id)
      .maybeSingle();
    setInviteCode(pel?.invite_code ?? null);

    const { data: inv } = await supabase
      .from('pelada_invites')
      .select('email')
      .eq('pelada_id', activePelada.id);
    setPending((inv ?? []).map((i) => i.email));
  }, [activePelada]);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  if (authLoaded && !session) return <Redirect href="/login" />;
  if (!activePelada) return <Redirect href="/peladas" />;

  const role = roleFor(activePelada.id);
  const canManage = role === 'dono' || role === 'diretoria';
  if (!canManage) return <Redirect href="/roster" />;

  async function handleInviteEmail() {
    const value = email.trim().toLowerCase();
    if (!isValidEmail(value)) {
      setEmailMsg({ ok: false, text: 'Digite um email válido.' });
      return;
    }
    setBusy(true);
    const { error } = await supabase
      .from('pelada_invites')
      .insert({ pelada_id: activePelada!.id, email: value });
    if (error) {
      setBusy(false);
      setEmailMsg({
        ok: false,
        text: error.code === '23505' ? 'Esse email já foi convidado.' : 'Não foi possível convidar.',
      });
      return;
    }
    setEmail('');
    setEmailMsg({ ok: true, text: `Convite criado para ${value}. Ele entra ao criar/abrir a conta.` });
    // Wait for the reload before re-enabling — the field/button re-enabling
    // before the new pending invite shows up in the list is the same
    // "closes/re-enables onto stale data" bug fixed elsewhere this session.
    await refresh();
    setBusy(false);
  }

  async function handleCancelInvite(inviteEmail: string) {
    if (cancelingEmail) return;
    setCancelingEmail(inviteEmail);
    await supabase.from('pelada_invites').delete().eq('pelada_id', activePelada!.id).eq('email', inviteEmail);
    await refresh();
    setCancelingEmail(null);
  }

  async function handleGenerateCode() {
    setBusy(true);
    setActionMsg(null);
    // invite_code é UNIQUE no banco — o alfabeto tem 32 caracteres (sem os
    // ambíguos I, O, 0 e 1), então são ~1.07 bilhão de combinações (32^6) e a
    // chance de colisão é desprezível. Ainda assim tenta de novo, em vez de
    // mostrar erro cru do Postgres pro usuário, se acontecer.
    for (let attempt = 0; attempt < 3; attempt++) {
      const code = randomCode();
      const { error } = await supabase.from('peladas').update({ invite_code: code }).eq('id', activePelada!.id);
      if (!error) {
        setInviteCode(code);
        setCopied(false);
        setBusy(false);
        return;
      }
      if (error.code !== '23505') {
        setBusy(false);
        setActionMsg(`Não foi possível gerar o código: ${error.message}`);
        return;
      }
    }
    setBusy(false);
    setActionMsg('Não foi possível gerar um código único. Tente de novo.');
  }

  async function handleCopyCode() {
    if (!inviteCode) return;
    await Clipboard.setStringAsync(inviteCode);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  }

  async function handleCopyLink() {
    if (!linkDeConvite) return;
    await Clipboard.setStringAsync(linkDeConvite);
    setCopiedLink(true);
    setTimeout(() => setCopiedLink(false), 2000);
  }

  // O link tem que sair do endereço em que o app está rodando, e não do domínio
  // fixo: em preview e no local o domínio é outro, e um link de teste apontando
  // para produção não testa nada. No aparelho não existe `window` e sobra o
  // endereço público — que é o certo, porque quem recebe abre no navegador.
  const linkDeConvite = inviteCode
    ? montarLinkDeConvite(inviteCode, baseDoLink(Platform.OS === 'web'))
    : null;

  const tabs: { key: Tab; label: string; icon: keyof typeof Ionicons.glyphMap }[] = [
    { key: 'email', label: 'Email', icon: 'mail-outline' },
    { key: 'codigo', label: 'Código', icon: 'key-outline' },
  ];

  return (
    <SafeAreaView style={styles.container}>
      <View style={styles.headerRow}>
        <View style={{ flex: 1 }}>
          <Text accessibilityRole="header" style={styles.title}>Convidar jogadores</Text>
          <Text style={styles.subtitle} numberOfLines={1}>
            {activePelada.name}
          </Text>
        </View>
        <IconButton name="arrow-back-outline" onPress={() => (router.canGoBack() ? router.back() : router.push('/roster'))} />
      </View>

      <View style={styles.tabBar}>
        {tabs.map((t) => (
          <Pressable accessibilityRole="button"
            key={t.key}
            style={[styles.tabBtn, tab === t.key && styles.tabBtnActive]}
            onPress={() => setTab(t.key)}
          >
            <Ionicons name={t.icon} size={14} color={tab === t.key ? colors.bg : colors.textSecondary} />
            <Text style={[styles.tabText, tab === t.key && styles.tabTextActive]}>{t.label}</Text>
          </Pressable>
        ))}
      </View>

      <ScrollView keyboardShouldPersistTaps="handled">
        {tab === 'email' && (
          <View style={styles.pane}>
            <Text style={styles.hint}>
              Digite o email do jogador. Quando ele fizer login com esse email (conta nova ou já
              existente), vai ver um convite pra aceitar — só entra se aceitar. Nenhum email é enviado,
              o aviso é dentro do app.
            </Text>
            <TextInput
              style={styles.input}
              value={email}
              onChangeText={setEmail}
              placeholder="contato@exemplo.com"
              placeholderTextColor={colors.textMuted}
              autoCapitalize="none"
              keyboardType="email-address"
              onSubmitEditing={handleInviteEmail}
            />
            {emailMsg && (
              <Text style={[styles.msg, { color: emailMsg.ok ? colors.primary : colors.danger }]}>
                {emailMsg.text}
              </Text>
            )}
            <Pressable accessibilityRole="button" style={styles.primaryBtn} onPress={handleInviteEmail} disabled={busy}>
              <Text style={styles.primaryBtnText}>Convidar por email</Text>
            </Pressable>

            {pending.length > 0 && (
              <>
                <Text style={styles.sectionLabel}>Convites pendentes ({pending.length})</Text>
                {pending.map((e) => (
                  <View key={e} style={styles.rowBetween}>
                    <Text style={styles.rowText} numberOfLines={1}>
                      {e}
                    </Text>
                    <Pressable accessibilityRole="button" onPress={() => handleCancelInvite(e)} disabled={cancelingEmail === e} hitSlop={8}>
                      <Text style={styles.removeText}>{cancelingEmail === e ? 'cancelando...' : 'cancelar'}</Text>
                    </Pressable>
                  </View>
                ))}
              </>
            )}
          </View>
        )}

        {tab === 'codigo' && (
          <View style={styles.pane}>
            <Text style={styles.hint}>
              Mande o link no WhatsApp: quem tocar abre o app já com o código e só confirma.
              O código avulso continua valendo pra quem preferir digitar.
            </Text>
            {inviteCode ? (
              <>
                <Text style={styles.code}>{inviteCode}</Text>
                <Pressable accessibilityRole="button" style={styles.copyBtn} onPress={handleCopyCode} hitSlop={8}>
                  <Ionicons name={copied ? 'checkmark' : 'copy-outline'} size={16} color={colors.primary} />
                  <Text style={styles.copyBtnText}>{copied ? 'Copiado!' : 'Copiar código'}</Text>
                </Pressable>

                <Text style={styles.sectionLabel}>Link de convite</Text>
                <Text style={styles.link} numberOfLines={2} selectable>{linkDeConvite}</Text>
                <Pressable accessibilityRole="button" style={styles.primaryBtn} onPress={handleCopyLink}>
                  <Text style={styles.primaryBtnText}>{copiedLink ? 'Link copiado!' : 'Copiar link'}</Text>
                </Pressable>
                <Text style={styles.hint}>
                  Quem já tem conta entra na hora, depois de confirmar. Quem não tem cria a conta
                  primeiro e o convite espera por ele.
                </Text>
              </>
            ) : (
              <Text style={styles.subtitle}>Nenhum código ainda.</Text>
            )}
            <Pressable accessibilityRole="button" style={styles.secondaryBtn} onPress={handleGenerateCode} disabled={busy}>
              <Text style={styles.secondaryBtnText}>{inviteCode ? 'Gerar novo código' : 'Gerar código'}</Text>
            </Pressable>
            {actionMsg && <Text style={styles.errorMsg}>{actionMsg}</Text>}
          </View>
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
  subtitle: { fontSize: fontSizes.label, color: colors.textSecondary },
  tabBar: {
    flexDirection: 'row',
    backgroundColor: colors.surface,
    borderRadius: radii.md,
    padding: 4,
    gap: 4,
    marginBottom: spacing.md,
  },
  tabBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 5,
    paddingVertical: 9,
    borderRadius: radii.sm,
  },
  tabBtnActive: { backgroundColor: colors.primary },
  tabText: { color: colors.textSecondary, fontSize: fontSizes.label, fontWeight: '700' },
  tabTextActive: { color: colors.bg },
  pane: { gap: spacing.sm },
  hint: { color: colors.textSecondary, fontSize: fontSizes.label, lineHeight: 18 },
  input: {
    backgroundColor: colors.surface,
    borderRadius: radii.md,
    paddingHorizontal: 14,
    paddingVertical: 12,
    color: colors.textPrimary,
    borderWidth: 1,
    borderColor: colors.border,
  },
  msg: { fontSize: fontSizes.label },
  errorMsg: { color: colors.danger, fontSize: fontSizes.label, lineHeight: 18, marginTop: spacing.sm },
  primaryBtn: {
    backgroundColor: colors.primary,
    borderRadius: radii.md,
    paddingVertical: 12,
    alignItems: 'center',
  },
  primaryBtnText: { color: colors.bg, fontWeight: '800' },
  secondaryBtn: {
    backgroundColor: colors.surfaceRaised,
    borderRadius: radii.md,
    paddingVertical: 11,
    alignItems: 'center',
    marginTop: 4,
  },
  secondaryBtnText: { color: colors.primary, fontWeight: '700' },
  code: {
    color: colors.primary,
    fontSize: 30,
    fontWeight: '800',
    letterSpacing: 4,
    textAlign: 'center',
    paddingVertical: spacing.sm,
  },
  copyBtn: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, paddingBottom: spacing.sm },
  link: {
    color: colors.textSecondary,
    fontSize: 12,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radii.md,
    paddingHorizontal: 12,
    paddingVertical: 10,
  },
  copyBtnText: { color: colors.primary, fontSize: fontSizes.label, fontWeight: '700' },
  sectionLabel: {
    color: colors.textSecondary,
    fontSize: 12,
    fontWeight: '700',
    textTransform: 'uppercase',
    marginTop: spacing.md,
  },
  rowBetween: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: 8,
    borderBottomWidth: 1,
    borderBottomColor: colors.border,
    gap: spacing.sm,
  },
  rowText: { color: colors.textPrimary, fontSize: 14, flex: 1, minWidth: 0 },
  removeText: { color: colors.danger, fontSize: 12, fontWeight: '600' },
});
