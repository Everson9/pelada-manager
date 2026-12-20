import { initialWindowMetrics } from 'react-native-safe-area-context';

/** Altura da barra de navegação do sistema no pé da tela — 0 na web e em
 *  aparelho que navega por gesto sem barra.
 *
 *  Por que isto existe: o app desenha de ponta a ponta (`edgeToEdgeEnabled`, e
 *  no SDK 57 isso deixou de ser opcional — a chave saiu do app.json porque o
 *  Android 15 passou a impor). Nesse modo a barra do sistema fica POR CIMA do
 *  conteúdo, não ao lado dele. Toda folha modal deste app é ancorada embaixo
 *  (`justifyContent: 'flex-end'`), então sem somar esta folga no rodapé o
 *  último botão da folha — quase sempre "Fechar" — nasce debaixo dos três
 *  botões do Android e não dá pra tocar.
 *
 *  Por que uma constante e não o hook `useSafeAreaInsets`: o valor entra em
 *  `StyleSheet.create`, que roda uma vez por módulo. O app é travado em
 *  retrato (`orientation: 'portrait'`), então este número não muda depois do
 *  primeiro frame, e `initialWindowMetrics` é a medida que o safe-area-context
 *  entrega de forma síncrona, sem hook e sem re-render. Usar o hook obrigaria
 *  a mover 14 folhas para estilo em linha. */
export const insetBarraInferior = initialWindowMetrics?.insets.bottom ?? 0;
