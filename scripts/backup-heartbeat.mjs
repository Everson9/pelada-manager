// Carimba `system_heartbeats.backup-db` — a linha que o `check_backup_atrasado()`
// lê de hora em hora pra saber se o backup ainda acontece.
//
// Passo SEPARADO do dump de propósito. O carimbo tem que acontecer depois de o
// dump inteiro passar E depois de o artefato subir: se ele morasse no fim do
// backup-db.mjs, uma falha só de telemetria derrubaria o passo do dump e levaria
// junto o upload do artefato — o backup do dia se perderia por causa da linha
// que existe pra vigiar o backup.
//
// Falhar aqui é vermelho de propósito: sem o carimbo o alarme dispara em ~40h
// dizendo que não há backup, quando na verdade há. Vermelho aqui aponta o
// problema certo em vez de deixar o painel mentir dois dias depois.
//
// Rodou o backup à mão? Rode este script na sequência, senão o alarme vai
// acusar um backup que existe:
//
//   SUPABASE_SERVICE_ROLE_KEY=... node scripts/backup-db.mjs
//   SUPABASE_SERVICE_ROLE_KEY=... node scripts/backup-heartbeat.mjs
import { createClient } from '@supabase/supabase-js';
import { existsSync, readFileSync, readdirSync } from 'node:fs';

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

const arquivo = envDoArquivo();
const SUPABASE_URL =
  process.env.SUPABASE_URL || process.env.EXPO_PUBLIC_SUPABASE_URL || arquivo.EXPO_PUBLIC_SUPABASE_URL;
const SERVICE_ROLE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY;

if (!SUPABASE_URL || !SERVICE_ROLE_KEY) {
  console.error('Faltou SUPABASE_URL ou SUPABASE_SERVICE_ROLE_KEY no ambiente.');
  process.exit(1);
}

// O manifesto é a prova de que o dump terminou: quem o escreve é a última
// linha do backup-db.mjs antes da checagem de falhas. Carimbar sem ele seria
// carimbar "começou" como se fosse "guardou" — a mentira que este alarme
// existe pra impedir.
const dirs = existsSync('backups')
  ? readdirSync('backups', { withFileTypes: true }).filter((d) => d.isDirectory()).map((d) => d.name).sort()
  : [];
const ultimo = dirs[dirs.length - 1];
if (!ultimo || !existsSync(`backups/${ultimo}/_manifesto.json`)) {
  console.error('Nenhum backup completo em backups/ — nada a carimbar.');
  process.exit(1);
}
const manifesto = JSON.parse(readFileSync(`backups/${ultimo}/_manifesto.json`, 'utf8'));
if (manifesto.falhas?.length) {
  console.error(`O manifesto lista ${manifesto.falhas.length} falha(s) — backup incompleto não carimba.`);
  process.exit(1);
}

const supabase = createClient(SUPABASE_URL, SERVICE_ROLE_KEY, {
  auth: { autoRefreshToken: false, persistSession: false },
});

const { error } = await supabase.from('system_heartbeats').upsert(
  {
    nome: 'backup-db',
    ultima_vez: new Date().toISOString(),
    detalhe: {
      linhas: manifesto.linhas,
      tabelas: manifesto.tabelas?.length ?? null,
      pasta: ultimo,
      run_id: process.env.GITHUB_RUN_ID ?? null,
    },
  },
  { onConflict: 'nome' }
);
if (error) {
  console.error(`O dump está salvo, mas o batimento não foi gravado: ${error.message}`);
  process.exit(1);
}
console.log(`Batimento "backup-db" gravado (${manifesto.linhas} linhas, pasta ${ultimo}).`);
