import { Platform } from 'react-native';

/**
 * O web não tem o módulo nativo de animação. Passar `useNativeDriver: true`
 * ali não acelera nada — o React Native Web cai para animação em JS e ainda
 * imprime `Animated: useNativeDriver is not supported because the native
 * animated module is missing` em toda rota, porque componentes de moldura
 * (o FAB de navegação, o card de jogador) animam desde o primeiro render.
 *
 * O comportamento no navegador é o mesmo com a constante; o que muda é o
 * console deixar de ter um aviso permanente que esconde os avisos de verdade.
 */
export const DRIVER_NATIVO = Platform.OS !== 'web';
