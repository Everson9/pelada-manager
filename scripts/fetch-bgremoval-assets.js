// One-off mirror of the @imgly/background-removal CDN assets we actually use
// (model: 'small' = isnet_quint8, device: 'cpu' — no WebGPU/jsep variant) into
// public/bgremoval/, so the client never fetches from an external origin at
// runtime (this site's CSP only allows 'self' for connect-src/script-src).
// Re-run this whenever the @imgly/background-removal package version bumps.
const fs = require('fs');
const path = require('path');

const pkgVersion = require('../node_modules/@imgly/background-removal/package.json').version;
const CDN_BASE = `https://staticimgly.com/@imgly/background-removal-data/${pkgVersion}/dist/`;
const OUT_DIR = path.join(__dirname, '..', 'public', 'bgremoval');

// Only what device:'cpu', model:'isnet' actually requests at runtime.
const NEEDED_KEYS = [
  '/models/isnet',
  '/onnxruntime-web/ort-wasm-simd-threaded.wasm',
  '/onnxruntime-web/ort-wasm-simd-threaded.mjs',
];

async function main() {
  const manifest = await (await fetch(CDN_BASE + 'resources.json')).json();
  const trimmed = {};
  const chunkNames = new Set();

  for (const key of NEEDED_KEYS) {
    const entry = manifest[key];
    if (!entry) throw new Error(`resources.json has no entry for ${key}`);
    trimmed[key] = entry;
    for (const chunk of entry.chunks) chunkNames.add(chunk.name);
  }

  fs.mkdirSync(OUT_DIR, { recursive: true });
  fs.writeFileSync(path.join(OUT_DIR, 'resources.json'), JSON.stringify(trimmed));
  console.log(`wrote resources.json (${Object.keys(trimmed).length} entries, ${chunkNames.size} chunk files)`);

  let i = 0;
  for (const name of chunkNames) {
    i++;
    const destPath = path.join(OUT_DIR, name);
    if (fs.existsSync(destPath)) {
      console.log(`[${i}/${chunkNames.size}] ${name} (cached, skip)`);
      continue;
    }
    console.log(`[${i}/${chunkNames.size}] downloading ${name}...`);
    const res = await fetch(CDN_BASE + name);
    if (!res.ok) throw new Error(`fetch ${name} failed: ${res.status}`);
    const buf = Buffer.from(await res.arrayBuffer());
    fs.writeFileSync(destPath, buf);
  }
  console.log('done.');
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
