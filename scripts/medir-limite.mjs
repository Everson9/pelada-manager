#!/usr/bin/env node
/**
 * Ate onde a aplicacao aguenta — rampa ate quebrar.
 *
 * A medicao anterior comparou DESENHOS com carga fixa. Esta responde outra
 * pergunta, que e' a que decide plano e preco: **quantas peladas simultaneas
 * cabem antes de o app cair?** Por isso a carga sobe em degraus, e a
 * intensidade POR PELADA fica constante — o degrau de 300 clientes e' "30
 * peladas jogando ao mesmo tempo", nao "as mesmas 4 peladas mais nervosas".
 *
 * Cada degrau roda o desenho de hoje. No fim, um degrau de polling no MAIOR
 * tamanho, para ver se o desenho alternativo sobrevive onde o atual caiu.
 *
 * Uso:
 *   SUPABASE_SERVICE_KEY=... node scripts/medir-limite.mjs --senha <senha do cenario>
 */
import { spawn } from 'node:child_process';
import fs from 'node:fs';

const arg = (nome, padrao) => {
  const i = process.argv.indexOf(nome);
  return i > 0 ? process.argv[i + 1] : padrao;
};

const SENHA = arg('--senha', null);
const MINUTOS = Number(arg('--minutos', 4));
const PAUSA_MIN = Number(arg('--pausa', 1));
const POR_PELADA = Number(arg('--por-pelada', 10));
const ESCRITAS_POR_PELADA = Number(arg('--escritas-por-pelada', 30));
const DEGRAUS = (arg('--degraus', '50,100,150,200,250,300')).split(',').map(Number);

if (!process.env.SUPABASE_SERVICE_KEY) {
  console.error('Faltou SUPABASE_SERVICE_KEY no ambiente.');
  process.exit(1);
}
// Sem --senha de proposito: o Turnstile esta ligado no Auth e recusa
// `signInWithPassword` sem token de captcha. O caminho que funciona e' o
// magic link gerado pelo admin, que nao passa pelo captcha.

function marca(fase) {
  fs.writeFileSync('.fase', fase);
  console.log(`\n=== ${fase} — ${new Date().toISOString()} ===`);
}

const espera = (min) => new Promise((r) => setTimeout(r, min * 60000));

function roda(clientes, modo, fase, extra = []) {
  // A intensidade por pelada fica constante: cada degrau e' "mais peladas
  // jogando", nao "as mesmas peladas escrevendo mais".
  const peladas = Math.max(1, Math.round(clientes / POR_PELADA));
  const escritas = peladas * ESCRITAS_POR_PELADA;
  return new Promise((resolve) => {
    const p = spawn(process.execPath, [
      'scripts/carga-realtime.mjs',
      '--clientes', String(clientes),
      '--minutos', String(MINUTOS),
      '--escritas-por-minuto', String(escritas),
      '--modo', modo,
      '--fase', fase,
      ...extra,
    ], { stdio: 'inherit', env: process.env });
    p.on('exit', (code) => resolve(code));
  });
}

marca('repouso');
await espera(PAUSA_MIN);

for (const n of DEGRAUS) {
  marca(`montando-${n}`);
  await roda(n, 'hoje', `hoje-${n}`);
  marca('transicao');
  await espera(PAUSA_MIN);
}

const maior = DEGRAUS[DEGRAUS.length - 1];
marca(`montando-polling`);
await roda(maior, 'polling', `polling-${maior}`, ['--polling-segundos', '10']);
marca('transicao');
await espera(PAUSA_MIN);

marca(`montando-misto`);
await roda(maior, 'misto', `misto-${maior}`, ['--pro-por-cento', '25', '--polling-segundos', '10']);

marca('repouso-final');
await espera(PAUSA_MIN);
fs.writeFileSync('.fase', 'fim');
console.log('\nRampa concluida.');
