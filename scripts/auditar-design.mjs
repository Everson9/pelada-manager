#!/usr/bin/env node
/**
 * auditar-design.mjs — confere o código contra o `.specs/DESIGN.md`.
 *
 * 1 segundo, 0 token. Existe porque design system que só vive em `.md` volta a
 * ser 27 tamanhos soltos em duas semanas: a regra que ninguém mede é decoração.
 *
 * Separa duas coisas que parecem iguais:
 *   CRÍTICO — fura o vocabulário fechado (hex solto, peso abaixo de 600, duração
 *             fora dos 4 degraus, tracking negativo abaixo do piso). Sai com 1.
 *   DÍVIDA  — os `fontSize` fora da escala herdados. Não derruba a auditoria,
 *             mas tem TETO: se a dívida crescer, vira crítico. Encolher o teto é
 *             o trabalho; deixá-lo subir é perder a escala de novo.
 *
 * Rodar: node scripts/auditar-design.mjs
 */
import fs from 'node:fs';
import path from 'node:path';

const RAIZ = process.cwd();
const PASTAS = ['src', 'app'];
const ESCALA = [34, 24, 18, 15, 13, 11];
const DURACOES = [120, 180, 260, 700];

/** Onde o hex literal é legítimo, e por quê. Isento arquivo por arquivo, com
 *  motivo escrito — isenção sem motivo é como a regra morre. */
const HEX_ISENTO = {
  'src/theme/colors.ts': 'é a fonte da verdade: é aqui que o hex mora',
  'app/+html.tsx': 'HTML estático do documento web, fora do runtime do React Native',
  'src/components/PlayerCard.tsx': 'paleta amostrada da arte das cartas (level-NN-panel.webp); muda com a arte, não com o tema',
};

/** Onde o `fontSize` fora da escala é legítimo, e por quê. Mesmo critério do hex:
 *  isenção é arquivo a arquivo, com motivo escrito. */
const ESCALA_ISENTA = {
  'src/components/PlayerCard.tsx': 'a carta é arte — o texto é desenhado sobre o .webp e escala junto com o cartão (`9 * scale`); número fora da arte desalinha o desenho',
};

function arquivos(dir, saida = []) {
  for (const nome of fs.readdirSync(dir)) {
    const alvo = path.join(dir, nome);
    const st = fs.statSync(alvo);
    if (st.isDirectory()) arquivos(alvo, saida);
    else if (/\.(ts|tsx)$/.test(nome) && !/\.test\.tsx?$/.test(nome)) saida.push(alvo);
  }
  return saida;
}

const criticos = [];
const divida = [];

for (const pasta of PASTAS) {
  const dir = path.join(RAIZ, pasta);
  if (!fs.existsSync(dir)) continue;
  for (const alvo of arquivos(dir)) {
    const rel = path.relative(RAIZ, alvo).split(path.sep).join('/');
    const linhas = fs.readFileSync(alvo, 'utf8').split('\n');

    linhas.forEach((linha, i) => {
      const onde = `${rel}:${i + 1}`;

      // Hex solto em arquivo de tela
      if (!HEX_ISENTO[rel]) {
        for (const m of linha.matchAll(/(['"])#[0-9a-fA-F]{3,8}\1/g)) {
          criticos.push([onde, `hex solto ${m[0]} — cor que não está em src/theme/colors.ts não existe`]);
        }
      }

      // Peso de fonte abaixo de 600
      for (const m of linha.matchAll(/fontWeight: *['"](\d{3}|normal|light)['"]/g)) {
        const peso = m[1] === 'normal' ? 400 : m[1] === 'light' ? 300 : Number(m[1]);
        if (peso < 600) criticos.push([onde, `peso ${m[1]} — abaixo de 600 não existe neste app`]);
      }

      // Duração fora dos 4 degraus (0 e 1 são reset, não animação)
      for (const m of linha.matchAll(/duration: *(\d+)\b/g)) {
        const ms = Number(m[1]);
        if (ms > 1 && !DURACOES.includes(ms)) {
          criticos.push([onde, `duração ${ms}ms fora dos degraus (${DURACOES.join('/')}) — use src/theme/motion.ts`]);
        }
      }

      // Tracking negativo: só a partir de 24px, e no máximo -0.5
      for (const m of linha.matchAll(/letterSpacing: *(-[\d.]+)/g)) {
        const ls = Number(m[1]);
        const tamanho = linha.match(/fontSize: *(?:fontSizes\.(\w+)|([\d.]+))/);
        const px = tamanho ? (tamanho[1] ? { display: 34, title: 24, heading: 18, body: 15, label: 13, caption: 11, overline: 11 }[tamanho[1]] : Number(tamanho[2])) : null;
        if (ls < -0.5) criticos.push([onde, `letterSpacing ${ls} — o piso da casa é -0.5`]);
        else if (px !== null && px < 24 && ls < 0) criticos.push([onde, `letterSpacing negativo em ${px}px — só a partir de 24px`]);
      }

      // fontSize fora da escala — dívida herdada, com teto
      if (!ESCALA_ISENTA[rel]) for (const m of linha.matchAll(/fontSize: *([\d.]+)/g)) {
        const px = Number(m[1]);
        if (!ESCALA.includes(px)) divida.push([onde, px]);
      }
    });
  }
}

/** Teto da dívida, medido em 2026-09-07 logo depois de migrar os 354 `fontSize`
 *  que JÁ eram degrau da escala. Os que sobraram (12, 14, 10, 9, 16, 17…) não se
 *  arredondam sem olhar a tela: é decisão do dono, não do arredondamento. */
const TETO_DIVIDA = 361;

const porArquivo = new Map();
for (const [onde, px] of divida) {
  const arq = onde.split(':')[0];
  if (!porArquivo.has(arq)) porArquivo.set(arq, []);
  porArquivo.get(arq).push(px);
}

console.log('— auditoria de design (.specs/DESIGN.md) —\n');

if (criticos.length === 0) {
  console.log('CRÍTICO: 0 — vocabulário fechado respeitado (cor, peso, duração, tracking).');
} else {
  console.log(`CRÍTICO: ${criticos.length}`);
  for (const [onde, motivo] of criticos) console.log(`  ${onde}  ${motivo}`);
}

const tamanhos = [...new Set(divida.map(([, px]) => px))].sort((a, b) => a - b);
const abaixoDoPiso = divida.filter(([, px]) => px < 11);
console.log(`\nDÍVIDA (fontSize fora da escala): ${divida.length} de teto ${TETO_DIVIDA}`);
console.log(`  tamanhos ainda soltos: ${tamanhos.join(', ')}`);
if (abaixoDoPiso.length) {
  console.log(`  ABAIXO DO PISO (menor que 11px, ilegível no celular): ${abaixoDoPiso.length}`);
}
const piores = [...porArquivo.entries()].sort((a, b) => b[1].length - a[1].length).slice(0, 8);
for (const [arq, lista] of piores) console.log(`  ${lista.length.toString().padStart(3)}  ${arq}`);

const estourou = divida.length > TETO_DIVIDA;
if (estourou) console.log(`\nA dívida CRESCEU (${divida.length} > ${TETO_DIVIDA}). Tela nova nasce na escala — use fontSizes de src/theme/typography.ts.`);

process.exit(criticos.length > 0 || estourou ? 1 : 0);
