import { Modal, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import Ionicons from '@expo/vector-icons/Ionicons';

import { colors, radii, spacing } from '@/src/theme/colors';
import { insetBarraInferior } from '@/src/theme/insets';

/** Folha modal genérica pra listas e formulários que não podem crescer dentro
 *  da tela que os abriu — pódio de temporadas passadas, calendário futuro,
 *  edição de uma temporada. Empilhar isso inline foi o que ficou ruim: uma
 *  lista que cresce pra sempre (uma pelada de anos acumula temporada
 *  encerrada atrás de temporada encerrada) empurrando o rodapé de "Salvar"
 *  pra baixo do teclado/da tela. Aqui o conteúdo rola DENTRO da folha, o resto
 *  da tela por trás fica parado. */
export function BottomSheetModal({
  visible,
  title,
  onClose,
  scroll = true,
  children,
}: {
  visible: boolean;
  title: string;
  onClose: () => void;
  /** false quando o conteúdo já é um formulário curto que não precisa rolar
   *  por dentro (evita ScrollView-dentro-de-ScrollView com TextInput). */
  scroll?: boolean;
  children: React.ReactNode;
}) {
  const Body = scroll ? ScrollView : View;
  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose}>
      <Pressable accessibilityRole="button" style={styles.backdrop} onPress={onClose}>
        <Pressable accessibilityRole="button" style={styles.sheet} onPress={(e) => e.stopPropagation()}>
          <View style={styles.header}>
            <Text accessibilityRole="header" style={styles.title} numberOfLines={1}>
              {title}
            </Text>
            <Pressable accessibilityRole="button" accessibilityLabel="Fechar" onPress={onClose} hitSlop={10}>
              <Ionicons name="close" size={22} color={colors.textPrimary} />
            </Pressable>
          </View>
          <Body style={scroll ? styles.scroll : styles.staticBody} contentContainerStyle={scroll ? styles.scrollContent : undefined}>
            {children}
          </Body>
        </Pressable>
      </Pressable>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: { flex: 1, backgroundColor: colors.overlay, justifyContent: 'flex-end' },
  sheet: {
    backgroundColor: colors.surface,
    borderTopLeftRadius: radii.lg,
    borderTopRightRadius: radii.lg,
    borderTopWidth: 1,
    borderColor: colors.border,
    maxHeight: '85%',
    paddingBottom: spacing.lg + insetBarraInferior,
  },
  header: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    padding: spacing.md,
    borderBottomWidth: 1,
    borderBottomColor: colors.border,
  },
  title: { flex: 1, color: colors.textPrimary, fontSize: 16, fontWeight: '900' },
  scroll: { paddingHorizontal: spacing.md },
  scrollContent: { paddingBottom: spacing.sm },
  staticBody: { paddingHorizontal: spacing.md, paddingTop: spacing.sm },
});
