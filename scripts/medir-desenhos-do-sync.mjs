#!/usr/bin/env node
/**
 * Roda as quatro fases que comparam os desenhos possiveis do sync, na mesma
 * noite e na mesma maquina — que e' a unica forma de os numeros serem
 * comparaveis entre si.
 *
 * A medicao de 27/08 respondeu "o caro e' a releitura, nao o fan-out". Ficou
 * em aberto o que fazer com isso, e as opcoes viraram discussao sem numero:
 * pull incremental? polling para quem nao paga? realtime so' no Pro? Este
 * roteiro mede as quatro, em vez de estimar.
 *
 * Entre fases ha uma pausa de proposito. O contador de CPU do host e'
 * cumulativo: uma amostra que atravessa a fronteira entre duas fases carrega
 * as duas, e foi assim que a leitura anterior ganhou uma amostra de 18,3%
 * que nao pertencia a fase nenhuma. A pausa joga essa amostra fora.
 *
 * Uso:
 *   SUPABASE_SERVICE_KEY=... node scripts/medir-desenhos-do-sync.mjs [--minutos 10]
 *
 * Pressupoe o cenario montado (`scripts/carga-cenario.mjs`) e o amostrador
 * rodando em paralelo (`scripts/medir-metricas.mjs`), que le o arquivo
 * `.fase` para rotular cada linha do CSV.
 */
import { spawn } from 'node:child_process';
import fs from 'node:fs';

const arg = (nome, padrao) => {
  const i = process.argv.indexOf(nome);
  return i > 0 ? process.argv[i + 1] : padrao;
};

const MINUTOS = Number(arg('--minutos', 10));
const ESCRITAS_MIN = Number(arg('--escritas-por-minuto', 30));
const CLIENTES = Number(arg('--clientes', 28));
const PAUSA_MIN = Number(arg('--pausa', 3));

if (!process.env.SUPABASE_SERVICE_KEY) {
  console.error('Faltou SUPABASE_SERVICE_KEY no ambiente.');
  process.exit(1);
}

const fases = [
  { nome: 'A-hoje', modo: 'hoje', extra: [] },
  { nome: 'B-incremental', modo: 'incremental', extra: [] },
  { nome: 'C-polling', modo: 'polling', extra: ['--polling-segundos', '10'] },
  { nome: 'D-misto-25pro', modo: 'misto', extra: ['--pro-por-cento', '25', '--polling-segundos', '10'] },
];

function marca(fase) {
  fs.writeFileSync('.fase', fase);
  console.log(`\n=== ${fase} — ${new Date().toISOString()} ===`);
}

function espera(minutos) {
  return new Promise((r) => setTimeout(r, minutos * 60000));
}

function roda(fase) {
  return new Promise((resolve) => {
    const p = spawn(process.execPath, [
      'scripts/carga-realtime.mjs',
      '--clientes', String(CLIENTES),
      '--minutos', String(MINUTOS),
      '--escritas-por-minuto', String(ESCRITAS_MIN),
      '--modo', fase.modo,
      ...fase.extra,
    ], { stdio: 'inherit', env: process.env });
    p.on('exit', (code) => resolve(code));
  });
}

marca('repouso');
await espera(PAUSA_MIN);

for (const fase of fases) {
  marca(fase.nome);
  const code = await roda(fase);
  console.log(`${fase.nome} terminou com codigo ${code}`);
  marca('transicao');
  await espera(PAUSA_MIN);
}

marca('repouso-final');
await espera(PAUSA_MIN);
fs.writeFileSync('.fase', 'fim');
console.log('\nTodas as fases concluidas.');
