// Vercel silently drops any deployed path containing a "node_modules" segment,
// including dist/assets/node_modules (Expo's asset output dir for vendored
// icon fonts/images), so every Ionicons glyph 404'd in production. Rename the
// folder and rewrite the matching string in the built JS bundle before deploy.
//
// 2026-08-28: o Cloudflare Pages tem a MESMA alergia (wrangler não sobe
// caminho com node_modules), então o fix continua obrigatório pós-migração.
// E a mina nova: `eas update` roda um `expo export` próprio e REESCREVE o
// dist/ sem este fix — foi assim que fonte e ícone quebraram no site na noite
// da virada (deploy manual cru de um dist clobberado). Por isso deploy web é
// SEMPRE `npm run deploy`, nunca `wrangler pages deploy dist` direto.
const fs = require('fs');
const path = require('path');

const distDir = path.join(__dirname, '..', 'dist');
const from = path.join(distDir, 'assets', 'node_modules');
const to = path.join(distDir, 'assets', 'vendor');

if (!fs.existsSync(from)) {
  console.log('fix-vercel-assets: no dist/assets/node_modules found, skipping');
  process.exit(0);
}

fs.renameSync(from, to);

function walk(dir, files = []) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) walk(full, files);
    else if (/\.(js|html|json)$/.test(entry.name)) files.push(full);
  }
  return files;
}

let rewritten = 0;
for (const file of walk(distDir)) {
  const content = fs.readFileSync(file, 'utf8');
  if (!content.includes('assets/node_modules')) continue;
  fs.writeFileSync(file, content.split('assets/node_modules').join('assets/vendor'));
  rewritten++;
}

console.log(`fix-vercel-assets: renamed assets/node_modules -> assets/vendor, rewrote ${rewritten} file(s)`);
