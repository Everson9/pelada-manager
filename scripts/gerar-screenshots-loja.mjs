// GERAR-SCREENSHOTS-LOJA — tira as capturas de tela que a ficha da Play exige,
// em public/play/screenshots/.
//
// Por que existe um script e não "tira print no celular": a Play pede no mínimo
// 2 capturas por formato, e elas precisam ser refeitas a cada mudança de tela.
// Print de celular sai com barra de status, hora e bateria de quem tirou, em
// tamanho aleatório — e a Play recusa fora da faixa. Aqui sai sempre igual.
//
// Uso:
//   node scripts/gerar-screenshots-loja.mjs --base https://exemplo.com
//   node scripts/gerar-screenshots-loja.mjs --base http://localhost:8099 --rotas "inicio,/login"
//   node scripts/gerar-screenshots-loja.mjs --sessao <access_token> --refresh <refresh_token>
//
// A LIÇÃO QUE ESTE SCRIPT EXISTE PARA NÃO REPETIR (medida em 14/09/2026):
// `page.screenshot({ fullPage: true })` NÃO funciona neste app. As telas rolam
// num ScrollView interno do React Native Web, não no documento — o `fullPage`
// mede a altura do body, que é a da janela, e devolve só a primeira dobra. Foi
// exatamente o que aconteceu ao conferir /terms e /privacy: os dois PNGs saíram
// com o mesmo tamanho em bytes, que era a pista.
//
// Para a loja isso nem é problema: a Play quer a tela como o usuário a vê, do
// tamanho de um celular — ou seja, a captura de viewport é a CERTA aqui, e o
// `fullPage` é que seria errado. O script fixa 1080x1920 (9:16, dentro da faixa
// de 320 a 3840 px que a Play aceita) usando 540x960 com deviceScaleFactor 2,
// para o texto sair nítido em vez de esticado.
//
// Sessão: as telas que valem a pena mostrar são logadas, e o Turnstile recusa
// login digitado por automação — em navegador automatizado o widget nem chega a
// renderizar, então não há token e o GoTrue responde "captcha protection".
//
// A saída é a mesma registrada em 27/08 e reusada aqui: **link mágico gerado
// pela admin API**, que não passa pelo captcha. O `verify` do GoTrue redireciona
// para o site com os tokens no fragmento e o supabase-js do app grava a sessão
// sozinho (`detectSessionInUrl`). Passe `--email` e o script faz esse caminho
// inteiro; desativar o Turnstile em produção não é, e nunca foi, a saída.

import { chromium } from 'playwright';
import { mkdirSync, writeFileSync } from 'node:fs';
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
const PASTA = join(RAIZ, 'loja', 'screenshots');

function flag(nome, padrao) {
  const i = process.argv.indexOf(`--${nome}`);
  return i > -1 && process.argv[i + 1] ? process.argv[i + 1] : padrao;
}

const BASE = flag('base', 'http://localhost:8099').replace(/\/$/, '');

// ARMADILHA DO GIT BASH, paga na primeira execução (14/09/2026): passar `--rotas
// "/,/terms"` fez o MSYS converter a rota "/" em "C:/Program Files/Git/" ANTES
// do node receber o argumento, e o script foi capturar uma URL inexistente. A
// conversão acontece no shell, então não há como desligá-la daqui — o que dá
// para fazer é aceitar um apelido que não começa com barra e recusar, alto, o
// que chegar deformado. Alternativa no shell: MSYS_NO_PATHCONV=1.
const ROTAS = flag('rotas', 'inicio')
  .split(',')
  .map((r) => r.trim())
  .filter(Boolean)
  .map((r) => (r === 'inicio' || r === 'home' ? '/' : r));

for (const r of ROTAS) {
  if (/^[A-Za-z]:[\/]/.test(r) || r.includes('Program Files')) {
    console.error(`Rota deformada pelo shell: "${r}"`);
    console.error('O Git Bash converte "/" em caminho do Windows. Use `inicio` para a raiz,');
    console.error('ou rode com MSYS_NO_PATHCONV=1. Ex: --rotas "inicio,/terms"');
    process.exit(1);
  }
}
const TOKEN = flag('sessao', null);
const REFRESH = flag('refresh', null);
const EMAIL = flag('email', null);

// Uma rota pode pedir um toque antes da foto: as telas boas deste app vivem
// atrás de abas (Check-in / Times / Partida), e a captura crua pega sempre a
// primeira. Sintaxe: `rota>Rótulo do botão`, por exemplo `/matchday>Times`.
// O rótulo é o texto visível, casado sem diferenciar maiúscula.

// 540x960 @2x = 1080x1920. A Play aceita de 320 a 3840 px no lado maior e pede
// proporção entre 16:9 e 9:16 — 9:16 é o retrato comum de celular.
const LARGURA = 540;
const ALTURA = 960;

// Com --email, o link mágico é gerado aqui e "gasto" na primeira navegação: o
// GoTrue invalida o token depois do verify, então ele não fica valendo por aí.
let linkMagico = null;
if (EMAIL) {
  const { createClient } = await import('@supabase/supabase-js');
  const { execSync } = await import('node:child_process');
  const { readFileSync } = await import('node:fs');
  const env = Object.fromEntries(
    readFileSync(join(RAIZ, '.env'), 'utf8')
      .split('\n')
      .filter((l) => l.includes('=') && !l.trim().startsWith('#'))
      .map((l) => [l.slice(0, l.indexOf('=')).trim(), l.slice(l.indexOf('=') + 1).trim()])
  );
  // A chave de serviço mora no vault do banco, nunca no repo nem no .env.
  const saida = execSync(
    `npx supabase db query --linked "select decrypted_secret from vault.decrypted_secrets where name='service_role_key'"`,
    { cwd: RAIZ, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }
  );
  const chave = JSON.parse(saida.slice(saida.indexOf('{'), saida.lastIndexOf('}') + 1)).rows[0]
    .decrypted_secret;
  const admin = createClient(env.EXPO_PUBLIC_SUPABASE_URL, chave, {
    auth: { autoRefreshToken: false, persistSession: false },
  });
  const { data, error } = await admin.auth.admin.generateLink({
    type: 'magiclink',
    email: EMAIL,
    options: { redirectTo: BASE },
  });
  if (error) {
    console.error(`Não consegui gerar o link mágico para ${EMAIL}: ${error.message}`);
    process.exit(1);
  }
  linkMagico = data.properties.action_link;
  console.log(`sessão via link mágico para ${EMAIL}`);
}

const navegador = await chromium.launch();
const contexto = await navegador.newContext({
  viewport: { width: LARGURA, height: ALTURA },
  deviceScaleFactor: 2,
  locale: 'pt-BR',
  timezoneId: 'America/Sao_Paulo',
});

if (TOKEN) {
  // O supabase-js guarda a sessão no localStorage com uma chave derivada do ref
  // do projeto. Injetar antes do primeiro `goto` evita a tela de login e o
  // Turnstile, que recusa navegador automatizado.
  const ref = (process.env.EXPO_PUBLIC_SUPABASE_URL || '').match(/https:\/\/([^.]+)\./)?.[1];
  if (!ref) {
    console.error('Para --sessao é preciso EXPO_PUBLIC_SUPABASE_URL no ambiente (para achar a chave do storage).');
    process.exit(1);
  }
  await contexto.addInitScript(
    ([chave, access, refresh]) => {
      window.localStorage.setItem(
        chave,
        JSON.stringify({ access_token: access, refresh_token: refresh, token_type: 'bearer', expires_in: 3600 })
      );
    },
    [`sb-${ref}-auth-token`, TOKEN, REFRESH ?? '']
  );
}

mkdirSync(PASTA, { recursive: true });
const feitas = [];

if (linkMagico) {
  // Gastar o link numa aba própria antes de capturar: o redirect do GoTrue
  // deixa os tokens no fragmento da URL, e é o app que os transforma em sessão.
  const login = await contexto.newPage();
  await login.goto(linkMagico, { waitUntil: 'domcontentloaded', timeout: 90000 });
  await login.waitForTimeout(9000);
  const entrou = await login.evaluate(() =>
    Object.keys(window.localStorage).some((k) => k.startsWith('sb-') && k.endsWith('-auth-token'))
  );
  if (!entrou) {
    console.error('O link mágico não virou sessão — nada a capturar logado.');
    console.error(`Última URL: ${login.url()}`);
    await navegador.close();
    process.exit(1);
  }
  console.log('sessão gravada no navegador');
  await login.close();
}

for (const rota of ROTAS) {
  const pagina = await contexto.newPage();
  const [caminho, aba] = rota.split('>');
  const url = `${BASE}${caminho.startsWith('/') ? caminho : `/${caminho}`}`;
  await pagina.goto(url, { waitUntil: 'networkidle', timeout: 90000 });
  // A fonte e as imagens entram depois do networkidle em algumas telas; sem a
  // espera, a captura sai com a fonte de fallback — o mesmo defeito que o
  // gerar-og-image.mjs já tinha pago.
  await pagina.evaluate(() => document.fonts.ready);
  await pagina.waitForTimeout(2500);

  if (aba) {
    // `getByText` em vez de `getByRole('button')`: no React Native Web a aba é
    // um Pressable que vira <div>, sem papel de botão para o acessível.
    // O rótulo é escapado antes de virar RegExp: uma aba com parêntese ou "+"
    // no nome faria o construtor lançar, e o erro apareceria como "captura
    // falhou" em vez de "o nome da aba tem caractere especial".
    const escapado = aba.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    await pagina.getByText(new RegExp(`^${escapado}$`, 'i')).first().click({ timeout: 20000 });
    await pagina.waitForTimeout(3000);
  }

  const base = caminho === '/' ? 'inicio' : caminho.replace(/^\//, '').replace(/\//g, '-');
  const nome = (aba ? `${base}-${aba.toLowerCase()}` : base) + '.png';
  const destino = join(PASTA, nome);
  // Viewport, NUNCA fullPage — ver o comentário no topo.
  const png = await pagina.screenshot({ type: 'png' });
  writeFileSync(destino, png);

  const dims = await pagina.evaluate(() => ({ w: window.innerWidth, h: window.innerHeight }));
  feitas.push({ nome, url, kb: (png.length / 1024).toFixed(0), dims });
  await pagina.close();
}

await navegador.close();

console.log(`\n${feitas.length} captura(s) em ${PASTA}\n`);
for (const f of feitas) console.log(`  ${f.nome.padEnd(28)} ${String(f.kb).padStart(5)} KB   ${f.url}`);
// Duas capturas do mesmo tamanho em bytes é o sintoma de página que não
// carregou (ou de fullPage capturando só a dobra). Avisar é melhor que o dono
// descobrir na hora de subir na Console.
const tamanhos = feitas.map((f) => f.kb);
if (new Set(tamanhos).size < tamanhos.length) {
  console.log('\nATENÇÃO: duas ou mais capturas têm o mesmo tamanho em bytes.');
  console.log('Confira se as telas carregaram de verdade — é o sintoma clássico aqui.');
}
console.log(`\nA Play exige no mínimo 2 capturas de celular. Saída em ${LARGURA * 2}x${ALTURA * 2}.`);
