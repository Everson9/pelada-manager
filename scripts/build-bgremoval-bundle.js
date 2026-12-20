// @imgly/background-removal (via onnxruntime-web) ships webpack-oriented
// dynamic imports Metro's static analyzer hard-rejects — see
// patch-onnxruntime-web.js. Rather than fight Metro, this whole dependency is
// bundled standalone with esbuild (which handles it fine) into a plain
// <script> file the app loads at runtime via DOM injection — completely
// outside Metro's module graph, so Metro never parses it at all.
const esbuild = require('esbuild');
const path = require('path');

esbuild
  .build({
    entryPoints: [path.join(__dirname, 'bgremoval-entry.js')],
    bundle: true,
    minify: true,
    format: 'iife',
    platform: 'browser',
    outfile: path.join(__dirname, '..', 'public', 'bgremoval', 'lib.js'),
    logLevel: 'info',
  })
  .catch(() => process.exit(1));
