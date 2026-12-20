// GERAR-GRAFICO-DE-DESTAQUE — desenha o "feature graphic" da Google Play em
// public/play/grafico-de-destaque.png (1024x500).
//
// Por que existe: a Play exige essa peça para publicar, e ela é o banner que
// aparece no topo da ficha e nas coleções editoriais. Irmão do
// `gerar-og-image.mjs`, pelo mesmo motivo daquele: quando o nome, a cor ou a
// frase mudarem, ninguém vai lembrar de reabrir um editor de imagem — aqui se
// edita o HTML e roda de novo.
//
// Uso:
//   node scripts/gerar-grafico-de-destaque.mjs
//
// REGRAS DA PEÇA, que não são estéticas e sim de plataforma:
//   - 1024x500 exatos, PNG ou JPG, SEM transparência (a Play recusa alfa);
//   - a Play sobrepõe e recorta as bordas em várias superfícies, então nada
//     essencial nos ~12% de fora — por isso a margem larga e o texto ancorado
//     à esquerda, dentro da zona segura;
//   - nada de "print de tela dentro do banner", de emblema falso de prêmio nem
//     de frase de ranking ("o melhor app de..."): as duas últimas são recusa
//     por Misrepresentation.
//
// A cor e a fonte saem do `.specs/DESIGN.md` (lima #C8FF3D sobre midnight
// #06111F, Barlow Condensed 800). Peso 800 e contraste alto também satisfazem
// o piso de legibilidade da casa.
//
// Depende do Chromium do Playwright, igual ao og-image.

import { chromium } from 'playwright';
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

//
// ONDE A PEÇA É GRAVADA, e por que não é em `public/` (corrigido em 14/09/2026):
// `public/` inteiro é copiado para `dist/` no `expo export` e vai para o ar no
// deploy. A primeira versão deste script escrevia em `public/play/`, e o banner
// da loja ficou publicado em exemplo.com/play/grafico-de-destaque.png
// sem ninguém ter pedido — arte de lançamento servida no próprio domínio antes
// do lançamento, e peso a mais em todo deploy. `loja/` não é servido nem entra
// no bundle do app (`assets/` entraria).
const RAIZ = join(dirname(fileURLToPath(import.meta.url)), '..');
const PASTA = join(RAIZ, 'loja');
const SAIDA = join(PASTA, 'grafico-de-destaque.png');

const logo = readFileSync(join(RAIZ, 'public', 'logo512.png')).toString('base64');

const html = `<!doctype html>
<html lang="pt-BR">
<head>
<meta charset="utf-8">
<style>
  @import url('https://fonts.googleapis.com/css2?family=Barlow+Condensed:wght@700;800&display=swap');
  * { margin: 0; padding: 0; box-sizing: border-box; }
  body {
    width: 1024px; height: 500px; position: relative; overflow: hidden;
    background: radial-gradient(820px 520px at 74% 14%, #16375A 0%, #06111F 64%);
    font-family: 'Barlow Condensed', 'Arial Narrow', Arial, sans-serif;
    color: #F2F7FF;
  }
  /* Gramado sugerido, nunca desenhado: a peça é da marca, não do estádio. */
  .campo { position: absolute; inset: auto 0 0 0; height: 150px;
    background: linear-gradient(180deg, rgba(200,255,61,0) 0%, rgba(200,255,61,0.10) 100%); }
  .linha { position: absolute; left: 0; right: 0; bottom: 62px; height: 2px;
    background: rgba(200,255,61,0.26); }
  .circulo { position: absolute; left: 72%; bottom: -70px; width: 300px; height: 300px;
    border: 2px solid rgba(200,255,61,0.18); border-radius: 50%; }
  /* Zona segura: 84px de margem, ~8% de cada lado, com o texto todo à esquerda
     para sobreviver ao recorte que a Play aplica nas superfícies largas. */
  .conteudo { position: relative; height: 100%; padding: 0 84px;
    display: flex; flex-direction: column; justify-content: center; gap: 18px; max-width: 700px; }
  .marca { display: flex; align-items: center; gap: 16px; }
  .marca img { width: 60px; height: 60px; border-radius: 14px; }
  .marca span { font-size: 31px; font-weight: 800; letter-spacing: 1.4px; text-transform: uppercase; }
  h1 { font-size: 64px; line-height: 0.95; font-weight: 800; text-transform: uppercase; letter-spacing: -0.5px; }
  h1 em { color: #C8FF3D; font-style: normal; }
  .pills { display: flex; gap: 12px; margin-top: 4px; }
  .pill { border: 2px solid #295274; border-radius: 999px; padding: 7px 16px;
    font-size: 21px; font-weight: 700; color: #F2F7FF; background: rgba(18,42,69,0.6); }
</style>
</head>
<body>
  <div class="campo"></div><div class="linha"></div><div class="circulo"></div>
  <div class="conteudo">
    <div class="marca">
      <img src="data:image/png;base64,${logo}" alt="">
      <span>Pelada Manager</span>
    </div>
    <h1>Sua pelada<br>organizada <em>antes</em><br>da bola rolar</h1>
    <div class="pills">
      <div class="pill">Lista</div>
      <div class="pill">Times</div>
      <div class="pill">Caixinha</div>
      <div class="pill">Estatísticas</div>
    </div>
  </div>
</body>
</html>`;

const navegador = await chromium.launch();
const pagina = await navegador.newPage({ viewport: { width: 1024, height: 500 }, deviceScaleFactor: 1 });
await pagina.setContent(html, { waitUntil: 'load' });
// Sem esperar a fonte, a peça sai no fallback e ninguém percebe até já estar
// publicada na loja.
await pagina.evaluate(() => document.fonts.ready);
const png = await pagina.screenshot({ type: 'png' });
await navegador.close();

mkdirSync(PASTA, { recursive: true });
writeFileSync(SAIDA, png);
console.log(`grafico-de-destaque.png gerado: ${SAIDA} (${(png.length / 1024).toFixed(0)} KB)`);
