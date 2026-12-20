// GERAR-OG-IMAGE — desenha o cartão que aparece quando alguém cola o link do app
// no WhatsApp, e salva em public/og.png (1200x630).
//
// Por que existe: o convite deste app é um link colado num grupo de WhatsApp. Sem
// `og:image` o link aparece como uma linha de texto azul e mais nada — a mesma
// aparência de link suspeito. Com o cartão, aparece a marca, o que o app faz e o
// nome de quem convidou lendo do lado. O canal de crescimento inteiro passa por
// aí, e custava zero.
//
// Por que é um script e não um PNG solto no repo: quando o nome, a cor ou a
// frase mudarem, ninguém vai lembrar de reabrir um editor de imagem. Aqui se
// edita o HTML abaixo e roda de novo.
//
// Uso:
//   node scripts/gerar-og-image.mjs
//
// Depende do Chromium do Playwright, que já está instalado nesta máquina para o
// harness de UAT. Se faltar: npx playwright install chromium

import { chromium } from 'playwright';
import { readFileSync, writeFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const RAIZ = join(dirname(fileURLToPath(import.meta.url)), '..');
const SAIDA = join(RAIZ, 'public', 'og.png');

// A logo entra embutida em base64: o Chromium abre o HTML sem servidor, e um
// caminho relativo não resolveria.
const logo = readFileSync(join(RAIZ, 'public', 'logo512.png')).toString('base64');

const html = `<!doctype html>
<html lang="pt-BR">
<head>
<meta charset="utf-8">
<style>
  @import url('https://fonts.googleapis.com/css2?family=Barlow+Condensed:wght@700;800&display=swap');
  * { margin: 0; padding: 0; box-sizing: border-box; }
  body {
    width: 1200px; height: 630px; display: flex; overflow: hidden;
    background: radial-gradient(1000px 600px at 78% 18%, #16375A 0%, #06111F 62%);
    font-family: 'Barlow Condensed', 'Arial Narrow', Arial, sans-serif;
    color: #F2F7FF;
  }
  /* Faixa de campo: sugere o gramado sem virar desenho de estádio. */
  .campo { position: absolute; inset: auto 0 0 0; height: 190px;
    background: linear-gradient(180deg, rgba(200,255,61,0) 0%, rgba(200,255,61,0.10) 100%); }
  .linha { position: absolute; left: 0; right: 0; bottom: 78px; height: 2px;
    background: rgba(200,255,61,0.28); }
  .circulo { position: absolute; left: 76%; bottom: -30px; width: 260px; height: 260px;
    border: 2px solid rgba(200,255,61,0.20); border-radius: 50%; }
  .conteudo { position: relative; padding: 56px 76px; display: flex; flex-direction: column;
    justify-content: center; gap: 20px; max-width: 800px; }
  .marca { display: flex; align-items: center; gap: 20px; }
  .marca img { width: 74px; height: 74px; border-radius: 18px; }
  .marca span { font-size: 38px; font-weight: 800; letter-spacing: 1.5px; text-transform: uppercase; }
  h1 { font-size: 74px; line-height: 0.96; font-weight: 800; text-transform: uppercase; letter-spacing: -0.5px; }
  h1 em { color: #C8FF3D; font-style: normal; }
  p { font-size: 30px; line-height: 1.25; color: #A8B9CE; font-weight: 700; }
  .pills { display: flex; gap: 14px; margin-top: 6px; }
  .pill { border: 2px solid #295274; border-radius: 999px; padding: 8px 18px;
    font-size: 23px; font-weight: 700; color: #F2F7FF; background: rgba(18,42,69,0.6); }
  .dominio { position: absolute; right: 60px; bottom: 44px; font-size: 27px; font-weight: 700;
    color: #C8FF3D; letter-spacing: 1px; }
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
    <p>Lista de confirmados, sorteio de times, caixinha e placar ao vivo.</p>
    <div class="pills">
      <div class="pill">Confirmação</div>
      <div class="pill">Times</div>
      <div class="pill">Financeiro</div>
      <div class="pill">Estatísticas</div>
    </div>
  </div>
  <div class="dominio">exemplo.com</div>
</body>
</html>`;

const navegador = await chromium.launch();
const pagina = await navegador.newPage({ viewport: { width: 1200, height: 630 }, deviceScaleFactor: 1 });
await pagina.setContent(html, { waitUntil: 'load' });
// A fonte vem da rede: sem esperar, o cartão sai renderizado na fonte de
// fallback e ninguém percebe até o link já estar circulando.
await pagina.evaluate(() => document.fonts.ready);
const png = await pagina.screenshot({ type: 'png' });
await navegador.close();

writeFileSync(SAIDA, png);
console.log(`og.png gerado: ${SAIDA} (${(png.length / 1024).toFixed(0)} KB)`);
