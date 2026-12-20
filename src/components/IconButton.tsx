import { useCallback } from 'react';
import { Pressable, StyleSheet, type PressableProps } from 'react-native';
import Animated, { useAnimatedStyle, useSharedValue, withTiming } from 'react-native-reanimated';
import Ionicons from '@expo/vector-icons/Ionicons';
import { colors, radii } from '@/src/theme/colors';
import { motion } from '@/src/theme/motion';

const AnimatedPressable = Animated.createAnimatedComponent(Pressable);

interface IconButtonProps extends Omit<PressableProps, 'style'> {
  name: keyof typeof Ionicons.glyphMap;
  color?: string;
  size?: number;
}

/** Nome padrão para leitor de tela.
 *
 *  Este botão é só ícone: sem `accessibilityLabel` ele é anunciado como
 *  "botão", sem dizer qual. Eram 29 usos assim, e 20 deles a mesma seta de
 *  voltar no cabeçalho de cada tela — exigir o rótulo em cada chamada
 *  garantiria que o próximo uso esquecesse de novo.
 *
 *  O mapa cobre os ícones que se repetem; quem passar `accessibilityLabel`
 *  vence o padrão, e ícone fora do mapa continua exigindo rótulo de quem
 *  chama. */
const ROTULO_PADRAO: Partial<Record<keyof typeof Ionicons.glyphMap, string>> = {
  'arrow-back-outline': 'Voltar',
  'arrow-back': 'Voltar',
  'menu-outline': 'Abrir menu',
  'menu': 'Abrir menu',
  'close-outline': 'Fechar',
  'close': 'Fechar',
  'log-out-outline': 'Sair da conta',
  'notifications-outline': 'Notificações',
  'settings-outline': 'Configurações',
  'add-outline': 'Adicionar',
  'add': 'Adicionar',
  'trash-outline': 'Excluir',
  'create-outline': 'Editar',
  'share-outline': 'Compartilhar',
  'refresh-outline': 'Atualizar',
  'search-outline': 'Buscar',
};

/** Small circular icon-only button (header actions) with the same press/hover feel as AnimatedButton. */
export function IconButton({ name, color = colors.textSecondary, size = 20, ...rest }: IconButtonProps) {
  const scale = useSharedValue(1);
  const bg = useSharedValue(0);

  const animatedStyle = useAnimatedStyle(() => ({
    transform: [{ scale: scale.value }],
    backgroundColor: bg.value > 0.5 ? colors.surfaceRaised : 'transparent',
  }));

  const handlePressIn = useCallback(() => {
    scale.value = withTiming(0.9, { duration: motion.instant });
  }, [scale]);
  const handlePressOut = useCallback(() => {
    scale.value = withTiming(1, { duration: motion.instant });
  }, [scale]);
  const handleHoverIn = useCallback(() => {
    bg.value = withTiming(1, { duration: motion.instant });
  }, [bg]);
  const handleHoverOut = useCallback(() => {
    bg.value = withTiming(0, { duration: motion.instant });
  }, [bg]);

  return (
    <AnimatedPressable
      accessibilityRole="button"
      accessibilityLabel={ROTULO_PADRAO[name]}
      {...rest}
      onPressIn={handlePressIn}
      onPressOut={handlePressOut}
      onHoverIn={handleHoverIn}
      onHoverOut={handleHoverOut}
      style={[styles.base, animatedStyle]}
      // O hitSlop NÃO cresce na horizontal, e isso é o conserto do bug de
      // 14/09: estes botões vivem lado a lado no cabeçalho com `gap: 2`
      // (PeladaHero), e um hitSlop de 8 em cada um criava 14px de área de
      // toque COMPARTILHADA entre vizinhos. Onde duas áreas se sobrepõem quem
      // recebe o toque é o irmão renderizado por último — por isso tocar no
      // sino abria o menu. A folga que sobrou é vertical, onde não há vizinho.
      hitSlop={{ top: 6, bottom: 6, left: 0, right: 0 }}
    >
      <Ionicons name={name} size={size} color={color} />
    </AnimatedPressable>
  );
}

const styles = StyleSheet.create({
  base: {
    // 44 e não 38: com o hitSlop horizontal zerado, o alvo real passou a ser
    // o próprio botão, e 44 é o mínimo de área de toque que Android e iOS
    // recomendam. O ícone continua com 20 — o que cresceu é só a folga.
    width: 44,
    height: 44,
    borderRadius: radii.pill,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
