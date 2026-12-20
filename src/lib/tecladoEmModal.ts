/** `behavior` do `KeyboardAvoidingView` quando ele vive DENTRO de um `<Modal>`.
 *
 *  A recomendação da Expo para Android é `undefined` — basta ter o
 *  `KeyboardAvoidingView`, que o `adjustResize` da Activity encolhe a janela e
 *  o campo sobe sozinho. Isso vale para TELA. Não vale dentro de um `Modal`:
 *  no Android o `Modal` do React Native é um Dialog em JANELA PRÓPRIA, e o
 *  `adjustResize` da Activity não alcança essa janela. A tela atrás encolhe, a
 *  folha do modal não — e o teclado cobre os campos por inteiro, que foi
 *  exatamente o que aconteceu em "Marcar próxima pelada" (print do dono,
 *  02/09: dava pra digitar a data às cegas, sem ver o campo).
 *
 *  Com `'padding'` o próprio `KeyboardAvoidingView` escuta os eventos do
 *  teclado e reserva a altura dele no rodapé do container, que é o que faz a
 *  folha ancorada embaixo (`justifyContent: 'flex-end'`) subir.
 *
 *  Em tela normal continue usando `undefined` no Android: lá o `adjustResize`
 *  funciona, e somar os dois empurra o conteúdo duas vezes. */
export const TECLADO_EM_MODAL = 'padding' as const;
