import { useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import Ionicons from '@expo/vector-icons/Ionicons';
import { LinearGradient } from 'expo-linear-gradient';

import { useAppState } from '@/src/state/AppStateContext';
import { confirmAction } from '@/src/lib/confirm';
import { colors, radii, spacing } from '@/src/theme/colors';
import { AnimatedButton } from './AnimatedButton';
import { ProBadge } from './ProBadge';
import { ARREPENDIMENTO_DIAS, PRO_PRICE_LABEL, PRO_SCOPE_LABEL, TRIAL_DIAS } from './pro/proCatalog';
import { fontSizes } from '@/src/theme/typography';

interface PaywallCardProps {
  scope: 'pelada' | 'member';
  scopeId: string;
  /** O que especificamente fica destravado — aparece na lista de benefícios. */
  unlocks: string[];
  /** Em Pelada Pro, somente o dono pode iniciar a assinatura. */
  canPurchase?: boolean;
}

/** Entrada visual única para recursos fechados do Pro. O fluxo de checkout
 * continua centralizado no AppState; este componente só apresenta a oferta. */
export function PaywallCard({ scope, scopeId, unlocks, canPurchase = true }: PaywallCardProps) {
  const { startCheckout, state } = useAppState();
  const [loading, setLoading] = useState(false);

  // Teste grátis (`TRIAL_DIAS`): UMA VEZ POR CONTA, por função (decisão do dono,
  // 2026-08-28). `trialsUsados` vem de `pro_trials`, que é por conta e
  // sobrevive à pelada; a checagem por `scopeId` continua junto porque a linha
  // de `subscriptions` daquela pelada também queima a oferta, e o servidor
  // olha as duas. Antes só existia a segunda, e criar uma pelada nova rendia
  // outro período grátis, para sempre.
  const hadTrialBefore =
    (state.trialsUsados ?? []).includes(scope) ||
    state.subscriptions.some((s) => s.scope === scope && s.scopeId === scopeId);

  async function handleSubscribe() {
    if (loading) return;
    setLoading(true);
    const error = await startCheckout(scope, scopeId);
    setLoading(false);
    if (error) confirmAction('Não deu', error, 'OK', () => {});
  }

  const isPeladaPlan = scope === 'pelada';

  return (
    <View style={styles.card}>
      <LinearGradient colors={['rgba(200, 255, 61, 0.16)', 'rgba(200, 255, 61, 0)']} style={styles.hero}>
        <View style={styles.eyebrowRow}>
          <View style={styles.eyebrow}>
            <Ionicons name="sparkles" size={13} color={colors.primary} />
            <Text style={styles.eyebrowText}>ACESSO PREMIUM</Text>
          </View>
          <ProBadge size="standard" label={PRO_SCOPE_LABEL[scope]} />
        </View>
        <Text accessibilityRole="header" style={styles.title}>{isPeladaPlan ? 'Sua pelada, em outro nível.' : 'Seu jogo, com mais vantagem.'}</Text>
        <Text style={styles.subtitle}>
          {isPeladaPlan
            ? 'Organize tudo com menos trabalho e mais controle.'
            : 'Desbloqueie recursos exclusivos para acompanhar sua evolução.'}
        </Text>
      </LinearGradient>

      <View style={styles.priceCard}>
        <View>
          <Text style={styles.priceLabel}>COMECE HOJE</Text>
          <Text style={styles.price}>{PRO_PRICE_LABEL[scope]}</Text>
        </View>
        {!hadTrialBefore && (
          <View style={styles.trialPill}>
            <Ionicons name="gift-outline" size={16} color={colors.bg} />
            <Text style={styles.trialPillText}>{TRIAL_DIAS} dias grátis</Text>
          </View>
        )}
      </View>

      <View style={styles.benefits}>
        <Text style={styles.benefitsTitle}>O que você libera agora</Text>
        <View style={styles.list}>
          {unlocks.map((item) => (
            <View key={item} style={styles.listRow}>
              <View style={styles.checkWrap}>
                <Ionicons name="checkmark" size={13} color={colors.bg} />
              </View>
              <Text style={styles.listText}>{item}</Text>
            </View>
          ))}
        </View>
      </View>

      {canPurchase ? (
        <View style={styles.ctaWrap}>
          <AnimatedButton
            label={loading ? 'Abrindo...' : hadTrialBefore ? 'Assinar agora' : `Testar grátis por ${TRIAL_DIAS} dias`}
            loading={loading}
            disabled={loading}
            onPress={handleSubscribe}
          />
          <Text style={styles.ctaHint}>
            {hadTrialBefore
              ? `${PRO_PRICE_LABEL[scope]}, cobrado agora. Cancele quando quiser — e nos primeiros ${ARREPENDIMENTO_DIAS} dias o valor volta pro seu cartão.`
              : `Depois, ${PRO_PRICE_LABEL[scope]}. Cancele quando quiser.`}
          </Text>
        </View>
      ) : (
        <View style={styles.ownerOnlyNotice}>
          <Ionicons name="information-circle-outline" size={16} color={colors.gold} />
          <Text style={styles.ownerOnlyText}>Só o dono da pelada pode assinar. Peça pra ele ativar o Pro.</Text>
        </View>
      )}

      <View style={styles.reassurance}>
        <Ionicons name="shield-checkmark-outline" size={14} color={colors.textMuted} />
        <Text style={styles.reassuranceText}>Cobrança mensal recorrente, sem fidelidade.</Text>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    backgroundColor: colors.surface,
    borderRadius: radii.lg,
    borderWidth: 1,
    borderColor: 'rgba(200, 255, 61, 0.48)',
    overflow: 'hidden',
    shadowColor: colors.primary,
    shadowOpacity: 0.12,
    shadowRadius: 18,
    elevation: 4,
  },
  hero: { paddingHorizontal: spacing.lg, paddingTop: spacing.lg, paddingBottom: spacing.md, gap: spacing.sm },
  eyebrowRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: spacing.sm },
  eyebrow: { flexDirection: 'row', alignItems: 'center', gap: 5 },
  eyebrowText: { color: colors.primary, fontSize: fontSizes.caption, fontWeight: '900', letterSpacing: 1.1 },
  title: { color: colors.textPrimary, fontSize: 23, lineHeight: 27, fontWeight: '900', letterSpacing: 0 },
  subtitle: { color: colors.textSecondary, fontSize: fontSizes.label, lineHeight: 19, maxWidth: 360 },
  priceCard: {
    marginHorizontal: spacing.lg,
    backgroundColor: colors.surfaceRaised,
    borderRadius: radii.md,
    borderWidth: 1,
    borderColor: colors.borderStrong,
    padding: spacing.md,
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  priceLabel: { color: colors.textMuted, fontSize: fontSizes.caption, fontWeight: '900', letterSpacing: 0.8 },
  price: { color: colors.textPrimary, fontSize: 22, fontWeight: '900', marginTop: 1 },
  trialPill: { flexDirection: 'row', alignItems: 'center', gap: 5, backgroundColor: colors.primary, borderRadius: radii.pill, paddingHorizontal: 9, paddingVertical: 7 },
  trialPillText: { color: colors.bg, fontSize: fontSizes.caption, fontWeight: '900' },
  benefits: { paddingHorizontal: spacing.lg, paddingTop: spacing.lg, gap: spacing.sm },
  benefitsTitle: { color: colors.textPrimary, fontSize: fontSizes.label, fontWeight: '800' },
  list: { gap: spacing.sm },
  listRow: { flexDirection: 'row', alignItems: 'flex-start', gap: spacing.sm },
  checkWrap: { width: 18, height: 18, borderRadius: radii.pill, backgroundColor: colors.primary, justifyContent: 'center', alignItems: 'center', marginTop: 1 },
  listText: { color: colors.textSecondary, fontSize: fontSizes.label, lineHeight: 19, flex: 1 },
  ctaWrap: { paddingHorizontal: spacing.lg, paddingTop: spacing.lg, gap: 7 },
  ctaHint: { color: colors.textMuted, fontSize: fontSizes.caption, textAlign: 'center' },
  ownerOnlyNotice: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: colors.goldMuted,
    borderRadius: radii.md,
    padding: spacing.sm,
    marginHorizontal: spacing.lg,
    marginTop: spacing.lg,
  },
  ownerOnlyText: { color: colors.textSecondary, fontSize: 12, flex: 1 },
  reassurance: { flexDirection: 'row', justifyContent: 'center', alignItems: 'center', gap: 5, paddingHorizontal: spacing.lg, paddingTop: spacing.md, paddingBottom: spacing.lg },
  reassuranceText: { color: colors.textMuted, fontSize: fontSizes.caption },
});
