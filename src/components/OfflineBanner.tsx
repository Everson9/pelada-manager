import { StyleSheet, Text, View } from 'react-native';
import Ionicons from '@expo/vector-icons/Ionicons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { useAuth } from '@/src/state/AuthContext';
import { useAppState } from '@/src/state/AppStateContext';
import { colors, radii, spacing } from '@/src/theme/colors';

/** Faixa de "modo limitado" quando o app não consegue falar com o servidor.
 *
 *  Existe por causa do relato de campo de 2026-08-15: numa quadra sem sinal o
 *  app expulsava o usuário pra tela de login, sem volta. Agora a sessão é
 *  mantida (ver AuthContext) e o app continua utilizável para leitura — mas
 *  isso só não confunde se estiver dito na tela. Sem o aviso, o usuário faria
 *  uma ação, veria falhar e não saberia por quê.
 *
 *  Cobre dois casos distintos, porque um não implica o outro: `offline` vem do
 *  AuthContext (não conseguimos falar com o servidor de auth) e
 *  `hasUnsavedChanges` vem do push de estado ter falhado de verdade. Uma
 *  escrita pode falhar sem o app estar marcado offline — antes disso ser
 *  exposto aqui, esse caso não dava nenhum sinal na tela. */
export function OfflineBanner() {
  const { offline, session } = useAuth();
  const { hasUnsavedChanges } = useAppState();
  // A faixa é `position: absolute` colada no rodapé; sem o inset ela cai em
  // cima da barra de navegação do Android (relatado no UAT de 2026-08-22).
  const insets = useSafeAreaInsets();
  if (!session || (!offline && !hasUnsavedChanges)) return null;

  return (
    <View style={[styles.wrap, { bottom: spacing.md + insets.bottom }]} pointerEvents="none">
      <Ionicons
        name={hasUnsavedChanges ? 'alert-circle-outline' : 'cloud-offline-outline'}
        size={15}
        color={colors.gold}
      />
      <Text style={styles.text}>
        {hasUnsavedChanges
          ? 'Algo ainda não foi salvo no servidor e está só neste aparelho. Tentamos de novo sozinhos quando a conexão voltar — este aviso some quando subir.'
          : 'Sem conexão — você continua logado, mas o que for feito agora não é salvo até a internet voltar.'}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: {
    position: 'absolute',
    left: spacing.md,
    right: spacing.md,
    bottom: spacing.md,
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    backgroundColor: colors.goldMuted,
    borderColor: colors.gold,
    borderWidth: 1,
    borderRadius: radii.md,
    paddingVertical: spacing.sm,
    paddingHorizontal: spacing.md,
  },
  text: { color: colors.textPrimary, fontSize: 12, flex: 1, lineHeight: 16 },
});
