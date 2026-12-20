import { useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import Ionicons from '@expo/vector-icons/Ionicons';

import { useAppState } from '@/src/state/AppStateContext';
import { confirmAction } from '@/src/lib/confirm';
import { colors, radii, spacing } from '@/src/theme/colors';
import { AnimatedButton } from '../AnimatedButton';
import { ProBadge } from '../ProBadge';
import { PRO_FEATURES, PRO_PRICE_LABEL, type ProFeatureId } from './proCatalog';
import { fontSizes } from '@/src/theme/typography';

interface ProLockProps {
  feature: ProFeatureId;
  /** Assinatura ativa do escopo da feature. Verdadeiro renderiza o controle
   *  original, sem envelope nenhum. */
  isPro: boolean;
  /** `pelada.id` para features de escopo pelada, `user.id` para as de conta. */
  scopeId: string;
  /** scope='pelada': só o dono compra. Diretoria vê o aviso de pedir pro dono
   *  em vez do botão — mesmo comportamento do `PaywallCard`. */
  canPurchase?: boolean;
  children: React.ReactNode;
}

/** Envelope de um controle bloqueado pelo plano Pro.
 *
 *  O controle continua VISÍVEL, desabilitado, com o selo e uma linha do que a
 *  função faz. Esconder seria pior de duas formas: quem é free nunca descobre
 *  o que existe do outro lado, e quem tinha o recurso ligado antes (abertura
 *  automática, por exemplo) veria o toggle simplesmente sumir sem explicação
 *  de por que a pelada parou de abrir sozinha.
 *
 *  Para telas inteiras use `PaywallCard`; este componente é pra um controle
 *  dentro de uma tela que continua utilizável no resto. */
export function ProLock({ feature, isPro, scopeId, canPurchase = true, children }: ProLockProps) {
  const { startCheckout } = useAppState();
  const [loading, setLoading] = useState(false);
  const info = PRO_FEATURES[feature];

  if (isPro) return <>{children}</>;

  async function handleSubscribe() {
    if (loading) return;
    setLoading(true);
    const error = await startCheckout(info.escopo, scopeId);
    setLoading(false);
    if (error) confirmAction('Não deu', error, 'OK', () => {});
  }

  return (
    <View style={styles.wrap}>
      <View style={styles.header}>
        <Text style={styles.titulo}>{info.titulo}</Text>
        <ProBadge />
      </View>
      <Text style={styles.oQueFaz}>{info.oQueFaz}</Text>

      {/* O controle real, inerte. `pointerEvents="none"` cobre o toque em
          qualquer filho — inclusive TextInput e Pressable aninhados — sem
          precisar propagar uma prop `disabled` por toda a árvore. */}
      <View style={styles.inert} pointerEvents="none">
        {children}
      </View>

      {canPurchase ? (
        <AnimatedButton
          label={loading ? 'Abrindo...' : `Assinar Pro — ${PRO_PRICE_LABEL[info.escopo]}`}
          loading={loading}
          disabled={loading}
          onPress={handleSubscribe}
          style={{ marginTop: spacing.sm }}
        />
      ) : (
        <View style={styles.ownerOnly}>
          <Ionicons name="information-circle-outline" size={14} color={colors.gold} />
          <Text style={styles.ownerOnlyText}>Só o dono da pelada pode assinar. Peça pra ele ativar o Pro.</Text>
        </View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: {
    backgroundColor: colors.surface,
    borderRadius: radii.lg,
    borderWidth: 1,
    borderColor: colors.primary,
    padding: spacing.md,
    gap: 6,
    marginBottom: spacing.md,
  },
  header: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  titulo: { color: colors.textPrimary, fontSize: fontSizes.body, fontWeight: '900', flexShrink: 1 },
  oQueFaz: { color: colors.textSecondary, fontSize: 12, lineHeight: 17 },
  inert: { opacity: 0.35 },
  ownerOnly: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: colors.goldMuted,
    borderRadius: radii.md,
    padding: spacing.sm,
    marginTop: spacing.xs,
  },
  ownerOnlyText: { color: colors.textSecondary, fontSize: fontSizes.caption, flex: 1 },
});
