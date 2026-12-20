#!/usr/bin/env node
/**
 * Amostra CPU e RAM do banco direto no endpoint de metricas do Supabase.
 *
 * Mesma fonte que a edge function de monitoramento usa, so' que com a
 * granularidade que uma pelada pede — o cron horario responde "como esta a
 * plataforma", e nao "o que acontece enquanto trinta pessoas fazem check-in".
 *
 * Uso:
 *   SUPABASE_SERVICE_KEY=... node scripts/medir-metricas.mjs [saida.csv] [ms]
 *
 * Escreve uma linha por amostra. A coluna `fase` vem do arquivo `.fase`, se
 * existir: escrever nele durante a medicao rotula o trecho ("baseline",
 * "28 clientes") sem precisar parar o amostrador.
 */
import fs from 'node:fs';
const env = Object.fromEntries(fs.readFileSync('.env','utf8').split(/\r?\n/).filter(Boolean).map(l=>{const i=l.indexOf('=');return [l.slice(0,i), l.slice(i+1)];}));
const SRK = process.env.SUPABASE_SERVICE_KEY;
if (!SRK) {
  console.error('Faltou SUPABASE_SERVICE_KEY no ambiente. Veja o cabecalho deste arquivo.');
  process.exit(1);
}
const host = new URL(env.EXPO_PUBLIC_SUPABASE_URL).host;
const out = process.argv[2] || 'metricas.csv';
const everyMs = Number(process.argv[3] || 20000);

function soma(text, nome, filtro) {
  return text.split('\n')
    .filter((l) => l.startsWith(nome) && (!filtro || l.includes(filtro)))
    .map((l) => Number(l.trim().split(/\s+/).at(-1)))
    .filter(Number.isFinite)
    .reduce((a, b) => a + b, 0);
}

let anterior = null;
if (!fs.existsSync(out)) fs.writeFileSync(out, 'quando,fase,cpu_pct,ram_pct,conexoes\n');

async function amostra() {
  const r = await fetch(`https://${host}/customer/v1/privileged/metrics`, {
    headers: { Authorization: 'Basic ' + Buffer.from(`service_role:${SRK}`).toString('base64') },
  });
  if (!r.ok) { console.error('metrics HTTP', r.status); return; }
  const text = await r.text();
  const totalMem = soma(text, 'node_memory_MemTotal_bytes');
  const availMem = soma(text, 'node_memory_MemAvailable_bytes');
  const total = soma(text, 'node_cpu_seconds_total');
  const idle = soma(text, 'node_cpu_seconds_total', 'mode="idle"');
  const conexoes = soma(text, 'pg_stat_database_num_backends');
  const ram = ((totalMem - availMem) / totalMem) * 100;
  let cpu = null;
  if (anterior) {
    const dt = total - anterior.total, di = idle - anterior.idle;
    if (dt > 0) cpu = Math.max(0, Math.min(100, (1 - di / dt) * 100));
  }
  anterior = { total, idle };
  const fase = fs.existsSync('.fase') ? fs.readFileSync('.fase','utf8').trim() : '';
  const linha = `${new Date().toISOString()},${fase},${cpu === null ? '' : cpu.toFixed(2)},${ram.toFixed(2)},${conexoes}\n`;
  fs.appendFileSync(out, linha);
  process.stdout.write(linha);
}

// `amostra` e' async dentro de um setInterval: qualquer falha de rede vira
// rejeicao nao tratada, e o Node encerra o processo. Foi o que aconteceu duas
// vezes na noite de 27/08 — o amostrador morria calado no meio da medicao e so'
// dava pra perceber pelo CSV que parava de crescer. Uma amostra perdida e' um
// buraco; o processo morto e' a medicao inteira.
async function amostraSegura() {
  try { await amostra(); }
  catch (e) { console.error('amostra falhou (segue):', e?.message ?? e); }
}

await amostraSegura();
setInterval(amostraSegura, everyMs);
