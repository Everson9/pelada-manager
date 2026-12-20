// Som da roleta do /sorteio-livre — tique a cada passo, tada na revelação.
//
// O `require` é guardado de propósito, e isso não é estilo: o runtime dos APKs
// publicados é `1.0.0` (política appVersion) e o OTA continua chegando neles.
// Um APK antigo NÃO tem o módulo nativo do expo-audio; um import estático
// derrubaria o app inteiro na atualização — exatamente o crash que o
// `UnhandledRejectionReporter` já nos deu uma vez. Aqui, o require falha,
// vira null, e o sorteio segue mudo no aparelho antigo. Som é do APK novo
// em diante (e do web, onde o expo-audio usa o áudio do navegador).
//
// Nada de RECORD_AUDIO: tocar não pede permissão nenhuma, e o app.json
// bloqueia a permissão no manifest (`android.blockedPermissions`) para
// nenhuma biblioteca reinjetá-la no merge.

type ModuloAudio = typeof import('expo-audio');

let modulo: ModuloAudio | null | undefined;

function carregar(): ModuloAudio | null {
  if (modulo === undefined) {
    try {
      // eslint-disable-next-line @typescript-eslint/no-require-imports
      modulo = require('expo-audio') as ModuloAudio;
    } catch {
      modulo = null; // binário sem o módulo nativo (APK anterior ao som)
    }
  }
  return modulo;
}

export interface SomSorteio {
  tique: () => void;
  tada: () => void;
  liberar: () => void;
}

/** Cria os dois tocadores. Chamar dentro do gesto do usuário (o toque em
 *  "Sortear") — é o que deixa o navegador tocar sem bloqueio de autoplay. */
export function criarSomSorteio(): SomSorteio {
  const audio = carregar();
  if (!audio) return { tique: () => {}, tada: () => {}, liberar: () => {} };

  try {
    const tocadorTique = audio.createAudioPlayer(require('@/assets/sounds/roleta-tique.wav'));
    const tocadorTada = audio.createAudioPlayer(require('@/assets/sounds/roleta-tada.wav'));
    tocadorTique.volume = 0.6;
    tocadorTada.volume = 0.9;

    const tocar = (tocador: ReturnType<ModuloAudio['createAudioPlayer']>) => {
      try {
        // Volta ao início em vez de criar tocador novo: a roleta dispara
        // dezenas de tiques em sequência e criar/destruir a cada passo
        // engasga o áudio no Android.
        tocador.seekTo(0);
        tocador.play();
      } catch {
        // aparelho sem saída de áudio, autoplay negado — sorteio segue mudo
      }
    };

    return {
      tique: () => tocar(tocadorTique),
      tada: () => tocar(tocadorTada),
      liberar: () => {
        try {
          tocadorTique.release();
          tocadorTada.release();
        } catch {
          /* já liberado */
        }
      },
    };
  } catch {
    return { tique: () => {}, tada: () => {}, liberar: () => {} };
  }
}
