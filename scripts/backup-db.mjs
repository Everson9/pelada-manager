// Backup do banco inteiro em JSON, uma tabela por arquivo, via service_role
// (ignora RLS — a chave só pode viver em variável de ambiente: localmente no
// shell, na nuvem em GitHub Actions secret. Nunca no repositório).
//
// O plano Free do Supabase não tem backup nenhum nem point-in-time recovery,
// então este script é a única cópia que existe. Ele roda sozinho todo dia pelo
// workflow .github/workflows/backup-db.yml; rodar à mão continua valendo:
//
//   SUPABASE_SERVICE_ROLE_KEY=... node scripts/backup-db.mjs
//
// Rodou à mão? Rode scripts/backup-heartbeat.mjs na sequência — é ele que
// carimba o batimento que o alarme de backup vencido lê.
//
// A lista de tabelas NÃO é escrita à mão. Ela vem do próprio PostgREST, que
// publica em GET /rest/v1/ o esquema do que expõe. Lista escrita à mão envelhece
// calada: a versão anterior deste script cobria 19 tabelas de 44, e as duas que
// faltavam com dinheiro dentro eram subscriptions e subscription_payments.
import { createClient } from '@supabase/supabase-js';
import { existsSync, readFileSync, mkdirSync, writeFileSync } from 'node:fs';

function envDoArquivo() {
  if (!existsSync('.env')) return {};
  return Object.fromEntries(
    readFileSync('.env', 'utf8')
      .split('\n')
      .filter((l) => l.includes('='))
      .map((l) => {
        const i = l.indexOf('=');
        return [l.slice(0, i).trim(), l.slice(i + 1).trim()];
      })
  );
}

// No CI não existe .env: o ambiente manda, o arquivo é só a conveniência local.
const arquivo = envDoArquivo();
const SUPABASE_URL =
  process.env.SUPABASE_URL || process.env.EXPO_PUBLIC_SUPABASE_URL || arquivo.EXPO_PUBLIC_SUPABASE_URL;
const SERVICE_ROLE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY;

if (!SUPABASE_URL) {
  console.error('Faltou SUPABASE_URL (ou EXPO_PUBLIC_SUPABASE_URL) no ambiente ou no .env.');
  process.exit(1);
}
if (!SERVICE_ROLE_KEY) {
  console.error('Faltou SUPABASE_SERVICE_ROLE_KEY no ambiente. Uso: SUPABASE_SERVICE_ROLE_KEY=... node scripts/backup-db.mjs');
  process.exit(1);
}

// Views não guardam dado próprio — são recalculadas a partir das tabelas.
// Copiá-las infla o backup e ainda dá a impressão de que a linha existe em dois
// lugares. Se uma view nova aparecer, ela entra no backup e o log a nomeia:
// errar por copiar demais é reversível, errar por copiar de menos não é.
const VIEWS = new Set([
  'pelada_pending_contestations',
  'pelada_veto_counts',
  'pelada_vote_averages',
  'pelada_vote_completion_status',
  'pelada_vote_progress',
]);

async function listarTabelas() {
  const resposta = await fetch(`${SUPABASE_URL}/rest/v1/`, {
    headers: { apikey: SERVICE_ROLE_KEY, Authorization: `Bearer ${SERVICE_ROLE_KEY}` },
  });
  if (!resposta.ok) throw new Error(`PostgREST devolveu ${resposta.status} ao listar o esquema`);
  const esquema = await resposta.json();
  const nomes = Object.keys(esquema.definitions ?? {});
  if (nomes.length === 0) throw new Error('PostgREST não devolveu nenhuma tabela — backup abortado');
  return nomes.filter((n) => !VIEWS.has(n)).sort();
}

const supabase = createClient(SUPABASE_URL, SERVICE_ROLE_KEY, {
  auth: { autoRefreshToken: false, persistSession: false },
});

const PAGE_SIZE = 1000; // teto padrão do PostgREST (max_rows) — passar dele exige paginar.

async function fetchAllRows(table) {
  const rows = [];
  let from = 0;
  while (true) {
    const { data, error } = await supabase.from(table).select('*').range(from, from + PAGE_SIZE - 1);
    if (error) throw error;
    rows.push(...data);
    if (data.length < PAGE_SIZE) break;
    from += PAGE_SIZE;
  }
  return rows;
}

const TABLES = await listarTabelas();
console.log(`${TABLES.length} tabelas expostas pelo PostgREST.\n`);

const stamp = new Date().toISOString().replace(/[:.]/g, '-');
const dir = `backups/${stamp}`;
mkdirSync(dir, { recursive: true });

let totalRows = 0;
const falhas = [];
for (const table of TABLES) {
  let data;
  try {
    data = await fetchAllRows(table);
  } catch (error) {
    console.error(`${table}: ERRO — ${error.message}`);
    falhas.push(table);
    continue;
  }
  writeFileSync(`${dir}/${table}.json`, JSON.stringify(data, null, 2));
  totalRows += data.length;
  console.log(`${table}: ${data.length} linhas`);
}

const { data: usersPage, error: usersError } = await supabase.auth.admin.listUsers({ perPage: 1000 });
if (usersError) {
  console.error('auth.users: ERRO —', usersError.message);
  falhas.push('auth.users');
} else {
  writeFileSync(
    `${dir}/auth_users.json`,
    JSON.stringify(usersPage.users.map((u) => ({ id: u.id, email: u.email, created_at: u.created_at })), null, 2)
  );
  console.log(`auth_users: ${usersPage.users.length} linhas`);
}

writeFileSync(
  `${dir}/_manifesto.json`,
  JSON.stringify({ gerado_em: new Date().toISOString(), tabelas: TABLES, falhas, linhas: totalRows }, null, 2)
);

console.log(`\nBackup salvo em ${dir}/ — ${totalRows} linhas em ${TABLES.length - falhas.length} tabelas.`);

// Backup pela metade que termina em verde é pior que backup que não roda: ele
// deixa a lista de pendências dizendo que o dado está guardado.
if (falhas.length > 0) {
  console.error(`\nFALHOU em ${falhas.length}: ${falhas.join(', ')}`);
  process.exit(1);
}
