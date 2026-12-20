import { Platform } from 'react-native';

/** ~180MB (model + onnxruntime wasm), self-hosted at public/bgremoval/ so it
 *  never needs an external CDN allowance in this site's CSP. Cached by the
 *  browser after the first download — see BackgroundRemovalConsentModal for
 *  the upfront size warning shown before this ever runs. The library builds
 *  `new URL('resources.json', publicPath)` internally, which throws "Invalid
 *  base URL" unless publicPath is a fully-qualified absolute URL — a bare
 *  root-relative path like '/bgremoval/' isn't enough. */
function bgRemovalPublicPath(): string {
  return `${window.location.origin}/bgremoval/`;
}

/** @imgly/background-removal pulls in onnxruntime-web, which ships
 *  webpack-only dynamic-import syntax that Metro (this app's web bundler)
 *  hard-rejects at build time — a real bundler incompatibility, not a typo.
 *  Rather than fight Metro, the whole dependency is pre-bundled standalone
 *  with esbuild (scripts/build-bgremoval-bundle.js) into this plain <script>
 *  file, loaded via DOM injection so Metro never parses it at all. */
const BG_REMOVAL_SCRIPT_SRC = '/bgremoval/lib.js';

declare global {
  interface Window {
    __peladaBgRemoval?: {
      removeBackground: (
        source: Blob | string,
        config: Record<string, unknown>
      ) => Promise<Blob>;
    };
  }
}

// onnxruntime-web always sets numThreads = navigator.hardwareConcurrency ?? 4
// (no config knob exposed for it) — multi-threaded WASM needs SharedArrayBuffer
// + cross-origin isolation headers we don't set, and its worker bootstrap
// needs 'unsafe-eval' (a much bigger CSP hole than 'wasm-unsafe-eval', which
// only covers WebAssembly.instantiate, not string-eval). Capping the CPU core
// count the library sees to 1 keeps it on the single-threaded path, which
// this app's actual usage (an occasional avatar photo) never needed extra
// cores for anyway.
let forcedSingleThread = false;
function forceSingleThreadedWasm(): void {
  if (forcedSingleThread) return;
  forcedSingleThread = true;
  try {
    Object.defineProperty(navigator, 'hardwareConcurrency', { value: 1, configurable: true });
  } catch {
    // Some browsers may not allow redefining this — worst case onnxruntime
    // stays multi-threaded and the CSP 'unsafe-eval' error resurfaces.
  }
}

let scriptLoadPromise: Promise<void> | null = null;

function loadScriptOnce(): Promise<void> {
  if (window.__peladaBgRemoval) return Promise.resolve();
  if (scriptLoadPromise) return scriptLoadPromise;
  scriptLoadPromise = new Promise((resolve, reject) => {
    const script = document.createElement('script');
    script.src = BG_REMOVAL_SCRIPT_SRC;
    script.onload = () => resolve();
    script.onerror = () => reject(new Error('Falha ao carregar o removedor de fundo.'));
    document.head.appendChild(script);
  });
  return scriptLoadPromise;
}

/** Web-only (WASM in the browser) — native builds don't have this dependency
 *  wired up, so callers should check `isBackgroundRemovalSupported()` first
 *  and just skip straight to the plain photo (same as today) otherwise. */
export function isBackgroundRemovalSupported(): boolean {
  return Platform.OS === 'web';
}

export interface BackgroundRemovalProgress {
  phase: 'downloading' | 'processing';
  /** 0-100. Jumps straight to ~100 on a cache hit (already downloaded before) —
   *  the browser serves the model/wasm from its HTTP cache near-instantly, no
   *  special-casing needed here for the "already downloaded" case. */
  percent: number;
}

/** Runs the image through @imgly/background-removal (full ISNet, no
 *  quantization — the CPU/WASM path, no WebGPU) and returns a webp Blob with
 *  the background stripped. Only call this after the user has explicitly
 *  accepted the one-time model download (see BackgroundRemovalConsentModal) —
 *  this function itself has no consent gate of its own. */
export async function removeBackgroundToWebp(
  source: Blob | string,
  onProgress?: (progress: BackgroundRemovalProgress) => void
): Promise<Blob> {
  await loadScriptOnce();
  forceSingleThreadedWasm();
  const removeBackground = window.__peladaBgRemoval?.removeBackground;
  if (!removeBackground) throw new Error('Removedor de fundo não carregou corretamente.');

  // Multiple resources (model + wasm) each report their own fetch:<key>
  // current/total independently — summed across every key seen so far for an
  // overall download percentage instead of one resource's progress alone.
  const fetchProgress = new Map<string, { current: number; total: number }>();

  return removeBackground(source, {
    publicPath: bgRemovalPublicPath(),
    model: 'isnet',
    device: 'cpu',
    output: { format: 'image/webp', quality: 0.85 },
    progress: (key: string, current: number, total: number) => {
      if (!onProgress) return;
      if (key.startsWith('fetch:')) {
        fetchProgress.set(key, { current, total });
        let sumCurrent = 0;
        let sumTotal = 0;
        for (const entry of fetchProgress.values()) {
          sumCurrent += entry.current;
          sumTotal += entry.total;
        }
        onProgress({ phase: 'downloading', percent: sumTotal > 0 ? (sumCurrent / sumTotal) * 100 : 0 });
      } else if (key.startsWith('compute:')) {
        onProgress({ phase: 'processing', percent: total > 0 ? (current / total) * 100 : 0 });
      }
    },
  });
}
