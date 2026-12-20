import { usePathname } from 'expo-router';
import type { PropsWithChildren } from 'react';
import { Platform, StyleSheet, View } from 'react-native';

import { colors } from '@/src/theme/colors';

/**
 * Segura o app numa coluna no navegador.
 *
 * Todas as telas deste app foram desenhadas para a mão: lista de uma coluna,
 * botão de largura cheia, card que ocupa a tela. Num monitor de 1920 isso não
 * vira "versão desktop", vira a mesma tela de celular esticada — texto de 12px
 * atravessando um metro de vidro e um botão de confirmar com dois palmos de
 * comprimento. Estica sem ganhar nada.
 *
 * A coluna resolve sem redesenhar nada: o app continua recebendo a largura de
 * um celular grande, que é a largura para a qual cada tela já foi feita, e a
 * sobra vira moldura. É o mesmo caminho do Instagram e do WhatsApp na web.
 *
 * No app nativo isto não existe — devolve os filhos intactos, sem uma View a
 * mais na árvore, porque lá a tela JÁ é a coluna.
 */

/** Largura da coluna. Sai de `maxWidth: 460` dos modais mais largos do app
 *  (MemberProfileModal em 540 é a exceção, e ele centraliza sozinho): a coluna
 *  precisa caber o modal mais largo sem ficar mais estreita que ele. */
export const WEB_MAX_WIDTH = 480;

/**
 * As três telas que NÃO são o app e por isso não cabem na coluna: a landing
 * fala com quem ainda não é usuário e precisa da tela toda, e os dois
 * documentos legais são texto corrido — 480px de largura transformaria a
 * política de privacidade em vinte telas de rolagem justo para o revisor da
 * Play Store, que abre essas URLs no desktop.
 */
const LARGURA_CHEIA = ['/', '/privacy', '/terms'];

export function WebViewport({ children }: PropsWithChildren) {
  const rota = usePathname();

  if (Platform.OS !== 'web') return <>{children}</>;
  if (LARGURA_CHEIA.includes(rota)) return <>{children}</>;

  return (
    <View style={styles.moldura}>
      <View style={styles.coluna}>{children}</View>
    </View>
  );
}

/**
 * A mesma coluna, para o conteúdo de um `Modal`.
 *
 * `Modal` do react-native-web não é filho da árvore onde foi escrito: ele monta
 * num portal pendurado no `body`. Quer dizer que ele NÃO herda a coluna — e o que
 * for posicionado por `position: absolute` lá dentro se ancora na janela inteira.
 * O sintoma real: o menu radial do `QuickNavFab` abre com os itens em `left: 0` da
 * JANELA enquanto o botão que os chamou está na borda da COLUNA — no desktop, meia
 * tela de distância entre o botão e o menu dele.
 *
 * Diálogo que só centraliza (ConfirmationDialog, PendingInviteGate) não precisa
 * disto: centralizado na janela ou na coluna, o cartão cai no mesmo lugar.
 */
export function ColunaSobreposta({ children }: PropsWithChildren) {
  if (Platform.OS !== 'web') return <>{children}</>;

  return (
    <View pointerEvents="box-none" style={styles.sobreposicao}>
      <View pointerEvents="box-none" style={styles.colunaSobreposta}>{children}</View>
    </View>
  );
}

const styles = StyleSheet.create({
  // Mais escuro que `colors.bg` de propósito: sem contraste nenhum a coluna
  // some no fundo e a tela volta a parecer esticada.
  moldura: { flex: 1, alignItems: 'center', backgroundColor: colors.canvas },
  sobreposicao: { flex: 1, alignItems: 'center' },
  colunaSobreposta: { flex: 1, width: '100%', maxWidth: WEB_MAX_WIDTH },
  coluna: {
    flex: 1,
    width: '100%',
    maxWidth: WEB_MAX_WIDTH,
    backgroundColor: colors.bg,
    borderLeftWidth: StyleSheet.hairlineWidth,
    borderRightWidth: StyleSheet.hairlineWidth,
    borderColor: colors.border,
    overflow: 'hidden',
  },
});
