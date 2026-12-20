import { Alert, Platform } from 'react-native';

export interface ConfirmationRequest {
  title: string;
  message: string;
  confirmLabel: string;
  /** Rótulo do botão de recusa. Ausente = "Cancelar". Existe para as perguntas
   *  em que recusar é um caminho de verdade, e não desistir da ação: ali
   *  "Cancelar" faz parecer que a ação anterior vai ser desfeita. */
  cancelLabel?: string;
  onConfirm: () => void;
  destructive: boolean;
}

let presentConfirmation: ((request: ConfirmationRequest) => void) | null = null;

/** Installed by the root dialog so every platform gets the same confirmation UI. */
export function registerConfirmationPresenter(
  presenter: (request: ConfirmationRequest) => void
): () => void {
  presentConfirmation = presenter;
  return () => {
    if (presentConfirmation === presenter) presentConfirmation = null;
  };
}

export function confirmAction(
  title: string,
  message: string,
  confirmLabel: string,
  onConfirm: () => void,
  destructive = false,
  cancelLabel?: string
): void {
  const request = { title, message, confirmLabel, cancelLabel, onConfirm, destructive };
  if (presentConfirmation) {
    presentConfirmation(request);
    return;
  }
  if (Platform.OS === 'web') {
    if (window.confirm(`${title}\n\n${message}`)) onConfirm();
    return;
  }
  Alert.alert(title, message, [
    { text: cancelLabel ?? 'Cancelar', style: 'cancel' },
    { text: confirmLabel, style: destructive ? 'destructive' : 'default', onPress: onConfirm },
  ]);
}
