// Conta as escritas de uma RODADA REAL — a última premissa inventada do plano
// de escala (`.specs/MEDICAO-TETO-2026-08-27.md` chutou 400 escritas/rodada e
// dimensionou tudo em cima disso).
//
// Roda DEPOIS do jogo, não durante: não precisa instrumentar nada nem pedir
// para ninguém deixar o app aberto. Toda tabela do dia de jogo carrega
// `updated_at`, então a contagem é uma leitura retroativa da janela da rodada.
//
// O que ele NÃO consegue ver, e é honesto dizer: uma linha escrita dez vezes
// aparece uma vez só em `updated_at` (o carimbo é sobrescrito). Então este
// número é o PISO de escritas, não o total — o total real é maior. Para o
// dimensionamento isso é a direção segura de errar: se o piso já apertar, o
// teto aperta mais.
//
//   SUPABASE_SERVICE_KEY=... node scripts/medir-rodada-real.mjs [--evento <uuid>]
//
// Sem `--evento`, mede a rodada mais recente que já teve início de jogo.
//
// RODE LOGO DEPOIS DO JOGO. `updated_at` guarda só o ÚLTIMO toque: qualquer
// escrita posterior (correção da diretoria, contestação resolvida dias depois)
// move o carimbo da linha para fora da janela e ela some da contagem. Medir uma
// rodada de semanas atrás subconta — foi o que aconteceu ao testar contra a
// rodada de 22/08.
import { createClient } from '@supabase/supabase-js';
import fs from 'node:fs';

const env = Object.fromEntries(
  fs.readFileSync('.env', 'utf8').split(/\r?\n/).filter(Boolean).map((l) => {
    const i = l.indexOf('=');
    return [l.slice(0, i), l.slice(i + 1)];
  })
);
const SRK = process.env.SUPABASE_SERVICE_KEY;
if (!SRK) {
  console.error('Faltou SUPABASE_SERVICE_KEY. Pegue com:');
  console.error("  supabase db query --linked \"select decrypted_secret from vault.decrypted_secrets where name='service_role_key'\"");
  process.exit(1);
}
const db = createClient(env.EXPO_PUBLIC_SUPABASE_URL, SRK, { auth: { persistSession: false } });

const arg = (n) => { const i = process.argv.indexOf(n); return i > 0 ? process.argv[i + 1] : null; };

let eventoId = arg('--evento');
if (!eventoId) {
  const { data } = await db
    .from('events')
    .select('id, pelada_id, date, status, match_day_started_at')
    .not('match_day_started_at', 'is', null)
    .order('match_day_started_at', { ascending: false })
    .limit(1);
  if (!data?.length) { console.error('Nenhuma rodada com dia de jogo iniciado.'); process.exit(1); }
  eventoId = data[0].id;
}

const { data: ev } = await db
  .from('events')
  .select('id, pelada_id, date, hora, status, match_day_started_at, matches_played, updated_at, gerente_trocas')
  .eq('id', eventoId)
  .single();
const { data: pelada } = await db.from('peladas').select('name').eq('id', ev.pelada_id).single();

// A janela: do início do dia de jogo até o ARQUIVAMENTO da rodada.
// `events.updated_at` NÃO serve de fim — ele é tocado por qualquer escrita
// posterior (uma correção manual dias depois esticava a janela para 9 mil
// minutos e contava movimento que não é da rodada). O fim honesto é o
// `finished_at` do histórico; enquanto a rodada não fechou, é agora.
if (!ev.match_day_started_at) { console.error('Essa rodada não teve início de jogo.'); process.exit(1); }
const inicio = new Date(ev.match_day_started_at);
const { data: arquivo } = await db
  .from('pelada_history')
  .select('id, finished_at')
  .eq('event_id', eventoId)
  .order('finished_at', { ascending: false })
  .limit(1);
const historyId = arquivo?.[0]?.id ?? null;
const fim = arquivo?.[0]?.finished_at ? new Date(arquivo[0].finished_at) : new Date();

console.log(`\nRODADA: ${pelada.name} · ${ev.date} ${ev.hora ?? ''} · status ${ev.status}`);
console.log(`Janela: ${inicio.toISOString()} → ${fim.toISOString()}  (${((fim - inicio) / 60000).toFixed(0)} min)`);
console.log(`Partidas registradas: ${ev.matches_played ?? 0} · trocas de bastão: ${ev.gerente_trocas ?? 0}\n`);

const { count: presentes } = await db
  .from('event_participants')
  .select('member_id', { count: 'exact', head: true })
  .eq('event_id', eventoId)
  .eq('presente', true);

// Uma consulta por tabela, contando linhas TOCADAS na janela.
// Cada tabela com a coluna de tempo que ela DE FATO tem — conferido no
// information_schema, não suposto: `notifications`, `pelada_votes` e
// `stat_contestations` só têm `created_at`, e filtrar por `updated_at` nelas
// devolvia erro vazio que passava por "zero escritas".
// O 4º campo diz se a janela tem TETO. Tabela já filtrada pela rodada (por
// event_id/history_id) não precisa: toda linha dela é daquele jogo, e pôr teto
// faz sumir a linha que alguém tocou depois — foi assim que `events` e
// `event_participants` deram zero na primeira versão. Tabela do escopo da
// PELADA precisa do teto, senão conta o movimento das outras rodadas.
const alvos = [
  ['event_participants', 'updated_at', { event_id: eventoId }, false],
  ['events', 'updated_at', { id: eventoId }, false],
  ['pelada_history', 'created_at', { pelada_id: ev.pelada_id }, true],
  ['pelada_history_participants', 'updated_at', historyId ? { history_id: historyId } : null, false],
  ['pelada_votes', 'created_at', historyId ? { history_id: historyId } : null, false],
  ['notifications', 'created_at', { pelada_id: ev.pelada_id }, true],
  ['mural_posts', 'created_at', { pelada_id: ev.pelada_id }, true],
  ['stat_contestations', 'created_at', historyId ? { history_id: historyId } : null, false],
];

let total = 0;
console.log('LINHAS TOCADAS NA JANELA (piso de escritas)');
for (const [tabela, coluna, filtro, comTeto] of alvos) {
  let q = db.from(tabela).select('*', { count: 'exact', head: true }).gte(coluna, inicio.toISOString());
  if (comTeto) q = q.lte(coluna, fim.toISOString());
  if (filtro) for (const [k, v] of Object.entries(filtro)) q = q.eq(k, v);
  const { count, error } = await q;
  if (error) { console.log(`  ${tabela.padEnd(30)}    ?  FALHOU: ${error.message.slice(0, 60)}`); continue; }
  total += count ?? 0;
  console.log(`  ${tabela.padEnd(30)} ${String(count ?? 0).padStart(5)}  (${coluna})`);
}

console.log(`\n  ${'TOTAL (piso)'.padEnd(30)} ${String(total).padStart(5)}`);
console.log(`  ${'por jogador presente'.padEnd(30)} ${presentes ? (total / presentes).toFixed(1).padStart(5) : '  —'}   (${presentes ?? 0} presentes)`);
console.log(`\nA premissa do plano de escala era 400 escritas/rodada.`);
console.log(total > 400
  ? `  MEDIDO MAIOR (${total} ≥ 400) — o dimensionamento estava OTIMISTA, refazer as contas.`
  : `  Medido abaixo da premissa (${total} < 400) — o dimensionamento tinha folga.`);
console.log('\nLembre: `updated_at` guarda só o ÚLTIMO toque de cada linha, então isto é piso, não total.\n');
process.exit(0);
