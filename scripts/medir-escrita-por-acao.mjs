#!/usr/bin/env node
/**
 * Conta ESCRITAS DE VERDADE por fase de uma rodada — inclusive a linha
 * reescrita dez vezes, que é exatamente o que o `medir-rodada-real.mjs` não
 * consegue ver.
 *
 * Por que existe: `updated_at` guarda só o ÚLTIMO toque de cada linha, então
 * a contagem retroativa é um PISO (343 escritas na rodada de 22/08, contra a
 * premissa de 400 do plano de escala). O total real é maior, e ninguém sabia
 * quanto. `pg_stat_user_tables` conta tupla escrita, não linha distinta: é a
 * métrica que transforma o piso em número fechado.
 *
 * O que ele NÃO faz, e é honesto dizer: ele não inventa comportamento. Quem
 * gera as escritas é o app de verdade, dirigido pela suíte de UAT no
 * navegador. Este script só marca o antes e o depois de cada fase. O número
 * de gols, de partidas e de presentes continua vindo de uma rodada real.
 *
 * Cuidado com o barulho: o contador é do banco INTEIRO, não da pelada. Cron
 * (heartbeat, snapshot de plataforma, alarme de backup) escreve sozinho. Por
 * isso a primeira marcação deve ser um `--ocioso`: uma janela sem ninguém
 * mexendo, que vira o piso de barulho e é descontada no relatório.
 *
 * Uso:
 *   node scripts/medir-escrita-por-acao.mjs marco "ocioso-inicio"
 *   node scripts/medir-escrita-por-acao.mjs marco "checkin de 26 pessoas"
 *   node scripts/medir-escrita-por-acao.mjs relatorio [--presentes 26]
 *   node scripts/medir-escrita-por-acao.mjs zerar
 *
 * O caderno das marcações fica em `.medicao-escritas.json` (não versionado).
 */
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

const CADERNO = path.resolve('.medicao-escritas.json');

const SQL = `select relname, n_tup_ins, n_tup_upd, n_tup_del
             from pg_stat_user_tables where schemaname='public'`;

/** Lê o contador de tuplas do Postgres pela CLI linkada (sem senha, sem Docker). */
function fotografa() {
  // No Windows a CLI é um `.cmd` (shim do npm) e só roda por shell — e com
  // shell o argumento precisa vir com aspas na mão, senão o SQL é fatiado nos
  // espaços e a CLI responde uma linha vazia que parecia "zero escritas".
  const umaLinha = SQL.replace(/\s+/g, ' ');
  const janela = process.platform === 'win32';
  const saida = execFileSync(
    'supabase',
    ['db', 'query', '--linked', janela ? `"${umaLinha}"` : umaLinha],
    { encoding: 'utf8', maxBuffer: 32 * 1024 * 1024, shell: janela }
  );
  // A CLI imprime ruído antes do JSON ("Initialising login role...").
  const inicio = saida.indexOf('{');
  if (inicio < 0) throw new Error(`resposta sem JSON:\n${saida.slice(0, 400)}`);
  const { rows } = JSON.parse(saida.slice(inicio));
  const mapa = {};
  for (const r of rows) {
    mapa[r.relname] = {
      ins: Number(r.n_tup_ins),
      upd: Number(r.n_tup_upd),
      del: Number(r.n_tup_del),
    };
  }
  return mapa;
}

function leCaderno() {
  if (!fs.existsSync(CADERNO)) return [];
  return JSON.parse(fs.readFileSync(CADERNO, 'utf8'));
}

function gravaCaderno(marcos) {
  fs.writeFileSync(CADERNO, JSON.stringify(marcos, null, 2));
}

/** Diferença entre duas fotos, só o que mudou, já somado ins+upd+del. */
function delta(antes, depois) {
  const linhas = [];
  let total = 0;
  for (const tabela of Object.keys(depois)) {
    const a = antes[tabela] ?? { ins: 0, upd: 0, del: 0 };
    const d = depois[tabela];
    const ins = d.ins - a.ins;
    const upd = d.upd - a.upd;
    const del = d.del - a.del;
    const soma = ins + upd + del;
    if (soma === 0) continue;
    linhas.push({ tabela, ins, upd, del, soma });
    total += soma;
  }
  linhas.sort((x, y) => y.soma - x.soma);
  return { linhas, total };
}

const comando = process.argv[2];
const arg = (nome, padrao) => {
  const i = process.argv.indexOf(nome);
  return i > 0 ? process.argv[i + 1] : padrao;
};

if (comando === 'zerar') {
  if (fs.existsSync(CADERNO)) fs.unlinkSync(CADERNO);
  console.log('caderno apagado.');
  process.exit(0);
}

if (comando === 'marco') {
  const rotulo = process.argv[3];
  if (!rotulo) {
    console.error('falta o rótulo: medir-escrita-por-acao.mjs marco "<o que acabou de acontecer>"');
    process.exit(1);
  }
  const marcos = leCaderno();
  marcos.push({ rotulo, em: new Date().toISOString(), contadores: fotografa() });
  gravaCaderno(marcos);
  const n = marcos.length;
  if (n === 1) {
    console.log(`marco 1 registrado: ${rotulo} (linha de base — nada a comparar ainda)`);
  } else {
    const { total } = delta(marcos[n - 2].contadores, marcos[n - 1].contadores);
    console.log(`marco ${n} registrado: ${rotulo} — ${total} escritas desde "${marcos[n - 2].rotulo}"`);
  }
  process.exit(0);
}

if (comando === 'relatorio') {
  const marcos = leCaderno();
  if (marcos.length < 2) {
    console.error('preciso de pelo menos 2 marcos. Rode `marco "<rótulo>"` antes e depois de cada fase.');
    process.exit(1);
  }
  const presentes = Number(arg('--presentes', 0));

  // O primeiro intervalo é a janela ociosa: vira o piso de barulho por minuto.
  const ocioso = delta(marcos[0].contadores, marcos[1].contadores);
  const minutosOciosos =
    (new Date(marcos[1].em) - new Date(marcos[0].em)) / 60000;
  const barulhoPorMinuto = minutosOciosos > 0 ? ocioso.total / minutosOciosos : 0;

  console.log(`\nBARULHO DE FUNDO (janela ociosa "${marcos[1].rotulo}")`);
  console.log(`  ${ocioso.total} escritas em ${minutosOciosos.toFixed(1)} min = ${barulhoPorMinuto.toFixed(1)}/min`);
  for (const l of ocioso.linhas) {
    console.log(`    ${l.tabela.padEnd(30)} ${String(l.soma).padStart(6)}`);
  }

  console.log(`\nESCRITAS POR FASE (já descontado o barulho estimado)`);
  let somaRodada = 0;
  for (let i = 2; i < marcos.length; i++) {
    const d = delta(marcos[i - 1].contadores, marcos[i].contadores);
    const minutos = (new Date(marcos[i].em) - new Date(marcos[i - 1].em)) / 60000;
    const barulho = Math.round(barulhoPorMinuto * minutos);
    const liquido = d.total - barulho;
    somaRodada += liquido;
    console.log(`\n  ${marcos[i].rotulo}`);
    console.log(`    bruto ${d.total} · barulho estimado ${barulho} (${minutos.toFixed(1)} min) · LÍQUIDO ${liquido}`);
    for (const l of d.linhas) {
      console.log(`      ${l.tabela.padEnd(30)} ${String(l.soma).padStart(6)}   (ins ${l.ins} / upd ${l.upd} / del ${l.del})`);
    }
  }

  console.log(`\n  ${'TOTAL DA RODADA (líquido)'.padEnd(30)} ${String(somaRodada).padStart(6)}`);
  if (presentes > 0) {
    console.log(`  ${'por jogador presente'.padEnd(30)} ${(somaRodada / presentes).toFixed(1).padStart(6)}   (${presentes} presentes)`);
  }
  console.log(`\n  A premissa do plano de escala era 400 escritas/rodada.`);
  console.log(
    somaRodada > 400
      ? `  MEDIDO MAIOR (${somaRodada} > 400) — o dimensionamento estava otimista.`
      : `  Medido abaixo da premissa (${somaRodada} ≤ 400).`
  );
  console.log('');
  process.exit(0);
}

console.error('comandos: marco "<rótulo>" | relatorio [--presentes N] | zerar');
process.exit(1);
