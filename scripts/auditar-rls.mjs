// AUDITAR-RLS — confere, sem gastar token, se alguma tabela ficou exposta ou trancada
// por engano depois de mexer nas migrations.
//
// Por que existe: RLS falha dos dois lados, e os dois são silenciosos.
//  - Tabela SEM RLS: qualquer um com a chave anon lê e escreve. O app funciona
//    perfeitamente, então nada denuncia o buraco.
//  - Tabela COM RLS e SEM policy: ninguém lê, nem o app. A query não dá erro — devolve
//    vazio. A tela só fica em branco, e isso se confunde com "não tem dado ainda".
//
// A armadilha que este script procura:
//
//    alter table public.<tabela> enable row level security;
//    grant select on public.<tabela> to authenticated;    -- e nenhuma policy
//
// GRANT e RLS são camadas DIFERENTES. O grant dá permissão na tabela; a RLS depois filtra
// as linhas, e com zero policies o padrão do Postgres é negar tudo. Quem lê o SQL acha que
// o grant bastou, o app recebe sempre zero linhas, e a tela em branco se confunde com
// "ainda não tem dado".
//
// FALSO POSITIVO QUE ESTE SCRIPT JÁ DEU (2026-08-31, legacy_email_migrations): a primeira
// versão lia a migration linha a linha, e `create policy "<nome>"` com o `on <tabela>` na
// linha SEGUINTE não casava — são 7 das 129 policies deste repo. A tabela aparecia como
// "RLS sem policy" e o auditor acusou de crítico um portão que estava correto e aplicado.
// Por isso a varredura de policy é feita no arquivo INTEIRO, nunca linha a linha.
//
// O que evita falso positivo aqui: RLS ligada sem policy é o jeito CERTO de trancar tabela
// que só Edge Function escreve (service_role ignora RLS). São 16 tabelas nessa situação, e
// as 16 são propositais. O que separa uma tranca errada das certas não é o SQL — é cruzar
// com o código do app: se o cliente consulta a tabela, a tranca é bug.
// Por isso o passo 2 existe, e por isso este script mora aqui e não no vault.
//
// Uso:
//   node scripts/auditar-rls.mjs              relatório
//   node scripts/auditar-rls.mjs --json       saída pra outro script consumir
//   node scripts/auditar-rls.mjs --ci         só sai 1 se houver achado CRÍTICO
//
// Sai com código 1 quando acha problema real — dá pra pendurar em pre-commit ou CI.

import { readFileSync, readdirSync, existsSync } from 'node:fs'
import { join, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'

const RAIZ = join(dirname(fileURLToPath(import.meta.url)), '..')
const MIGRATIONS = join(RAIZ, 'supabase', 'migrations')
const PASTAS_APP = ['src', 'app'].map((p) => join(RAIZ, p)).filter(existsSync)

// storage/auth/realtime são schemas do próprio Supabase: ele cuida da RLS deles.
const SCHEMAS_ALHEIOS = ['storage.', 'auth.', 'realtime.', 'vault.', 'extensions.']

const soJson = process.argv.includes('--json')
const modoCi = process.argv.includes('--ci')

// ---------- 1. estado final das migrations (mecânico) ----------
// `public.` some do nome: as migrations escrevem `public.x`, o app chama `.from('x')`,
// e sem isso o cruzamento do passo 2 nunca casa.
const norm = (t) => t.replace(/"/g, '').trim().toLowerCase().replace(/^public\./, '')
const tabelas = new Map()

// Só CREATE TABLE cria entrada. GRANT e CREATE POLICY apenas ANOTAM uma que já existe.
// Motivo: a primeira versão deste script deixava o GRANT criar, e aí toda VIEW com
// `grant select on <view> to authenticated` entrava na lista como tabela sem RLS — 21
// falsos críticos de uma vez. View não tem RLS própria; ela lê as tabelas de baixo, e são
// elas que precisam estar protegidas.
function criaTabela(nome, arq, linha) {
  if (!tabelas.has(nome)) {
    tabelas.set(nome, { criadaEm: arq, linha, rls: false, rlsEm: null, policies: new Set(), grants: [] })
  }
  return tabelas.get(nome)
}
const anota = (nome) => tabelas.get(nome) ?? null

// Comentário vira espaço do MESMO tamanho: o número da linha continua valendo, e uma linha
// como `-- create policy ...` deixa de ser lida como policy de verdade.
const semComentarios = (sql) => sql
  .replace(/--[^\n]*/g, (c) => ' '.repeat(c.length))
  .replace(/\/\*[\s\S]*?\*\//g, (c) => c.replace(/[^\n]/g, ' '))

// CREATE POLICY quebra em várias linhas em 7 das 129 policies deste repo: o nome numa linha,
// o `on <tabela>` na seguinte. Por isso a varredura é do arquivo INTEIRO. O resultado volta
// indexado pela linha ONDE O COMANDO COMEÇA, para ser aplicado na mesma ordem em que aparece
// no arquivo — um drop escrito depois de um create tem que continuar apagando.
const RE_POLICY = /(create|drop)\s+policy\s+(?:if\s+(?:not\s+)?exists\s+)?("[^"]+"|[\w$]+)\s+on\s+([\w".]+)/gi

function policiesPorLinha(sql) {
  const porLinha = new Map()
  for (const m of sql.matchAll(RE_POLICY)) {
    const n = sql.slice(0, m.index).split('\n').length
    if (!porLinha.has(n)) porLinha.set(n, [])
    porLinha.get(n).push({
      acao: m[1].toLowerCase(),
      nome: m[2].replace(/^"|"$/g, '').trim(),
      tabela: norm(m[3]),
    })
  }
  return porLinha
}

const arquivos = readdirSync(MIGRATIONS).filter((f) => f.endsWith('.sql')).sort()

for (const arq of arquivos) {
  const sql = semComentarios(readFileSync(join(MIGRATIONS, arq), 'utf-8'))
  const policiesDoArquivo = policiesPorLinha(sql)
  sql.split('\n').forEach((L, i) => {
    const n = i + 1
    let m
    if ((m = L.match(/create\s+table\s+(?:if\s+not\s+exists\s+)?([\w".]+)/i))) criaTabela(norm(m[1]), arq, n)
    if ((m = L.match(/drop\s+table\s+(?:if\s+exists\s+)?([\w".]+)/i))) tabelas.delete(norm(m[1]))
    // View entra aqui de propósito, pra ser EXCLUÍDA da lista se um dia um create table
    // e um create view dividirem o mesmo nome ao longo das migrations.
    if ((m = L.match(/create\s+(?:or\s+replace\s+)?(?:materialized\s+)?view\s+([\w".]+)/i))) {
      tabelas.delete(norm(m[1]))
    }
    if ((m = L.match(/alter\s+table\s+(?:if\s+exists\s+)?([\w".]+).*?enable\s+row\s+level\s+security/i))) {
      const t = criaTabela(norm(m[1]), arq, n); t.rls = true; t.rlsEm = `${arq}:${n}`
    }
    if ((m = L.match(/alter\s+table\s+(?:if\s+exists\s+)?([\w".]+).*?disable\s+row\s+level\s+security/i))) {
      const t = criaTabela(norm(m[1]), arq, n); t.rls = false; t.rlsEm = null
    }
    for (const p of policiesDoArquivo.get(n) ?? []) {
      if (p.acao === 'create') anota(p.tabela)?.policies.add(p.nome)
      else anota(p.tabela)?.policies.delete(p.nome)
    }
    // GRANT é anotado porque é a pegadinha: dá falsa sensação de acesso liberado. Mas NÃO
    // cria entrada — grant em view é comum e não diz nada sobre RLS.
    if ((m = L.match(/grant\s+([\w,\s]+?)\s+on\s+(?:table\s+)?([\w".]+)\s+to\s+([\w,\s]+)/i))) {
      anota(norm(m[2]))?.grants.push({ o_que: m[1].trim(), para: m[3].trim(), onde: `${arq}:${n}` })
    }
  })
}

// ---------- 2. quem o app CLIENTE consulta (o passo que separa bug de tranca) ----------
function arquivosDe(dir, acc = []) {
  for (const e of readdirSync(dir, { withFileTypes: true })) {
    const p = join(dir, e.name)
    if (e.isDirectory()) { if (e.name !== 'node_modules') arquivosDe(p, acc) }
    else if (/\.(ts|tsx|js|jsx)$/.test(e.name)) acc.push(p)
  }
  return acc
}

const usosNoApp = new Map()
for (const arq of PASTAS_APP.flatMap((d) => arquivosDe(d))) {
  const src = readFileSync(arq, 'utf-8')
  for (const m of src.matchAll(/\.from\(\s*['"`]([\w.]+)['"`]\s*\)/g)) {
    const rel = arq.slice(RAIZ.length + 1).replace(/\\/g, '/')
    const linha = src.slice(0, m.index).split('\n').length
    const k = norm(m[1])
    if (!usosNoApp.has(k)) usosNoApp.set(k, [])
    usosNoApp.get(k).push(`${rel}:${linha}`)
  }
}

// ---------- 3. classificação ----------
const alheia = (n) => SCHEMAS_ALHEIOS.some((s) => n.startsWith(s))
const achados = { critico: [], alerta: [], ok_trancada: [], ignorada: [] }

for (const [nome, t] of tabelas) {
  const usos = usosNoApp.get(nome) || usosNoApp.get(nome.replace(/^public\./, '')) || []
  const base = { nome, usos, criadaEm: `${t.criadaEm}:${t.linha}` }

  if (alheia(nome)) { achados.ignorada.push({ ...base, motivo: 'schema do próprio Supabase' }); continue }

  if (!t.rls) {
    // Sem RLS o dado está aberto pra chave anon, consultada pelo app ou não.
    achados[usos.length ? 'critico' : 'alerta'].push({ ...base, tipo: 'sem_rls',
      motivo: 'RLS nunca foi ligada — chave anon lê e escreve' })
    continue
  }

  if (t.policies.size === 0) {
    if (usos.length) {
      achados.critico.push({ ...base, tipo: 'trancada_mas_usada', rlsEm: t.rlsEm, grants: t.grants,
        motivo: t.grants.length
          ? 'RLS ligada, ZERO policy, e existe GRANT — o GRANT não vence a RLS: o app recebe vazio'
          : 'RLS ligada e ZERO policy: o app recebe vazio, sem erro' })
    } else {
      achados.ok_trancada.push({ ...base, motivo: 'tranca proposital: só service_role (Edge Function) acessa' })
    }
    continue
  }
}

// ---------- saída ----------
if (soJson) {
  console.log(JSON.stringify({ migrations: arquivos.length, tabelas: tabelas.size, ...achados }, null, 1))
  process.exit(achados.critico.length ? 1 : 0)
}

console.log(`${arquivos.length} migrations · ${tabelas.size} tabelas\n`)

if (achados.critico.length) {
  console.log(`CRÍTICO (${achados.critico.length}) — o app depende disso e está quebrado ou exposto:\n`)
  for (const a of achados.critico) {
    console.log(`  ${a.nome}`)
    console.log(`    ${a.motivo}`)
    console.log(`    criada:  ${a.criadaEm}${a.rlsEm ? `   rls: ${a.rlsEm}` : ''}`)
    for (const g of a.grants || []) console.log(`    grant:   ${g.o_que} to ${g.para}   (${g.onde})  <- não basta`)
    for (const u of a.usos) console.log(`    usada:   ${u}`)
    console.log(`    conserto: create policy "<nome>" on ${a.nome} for select to authenticated using (<condição>);\n`)
  }
}

if (achados.alerta.length) {
  console.log(`ALERTA (${achados.alerta.length}) — sem RLS, mas o app cliente não consulta:`)
  for (const a of achados.alerta) console.log(`  ${a.nome.padEnd(38)} ${a.criadaEm}`)
  console.log()
}

if (achados.ok_trancada.length) {
  console.log(`OK (${achados.ok_trancada.length}) — RLS sem policy, e nenhum uso no app: tranca proposital de service_role.`)
  console.log(`  ${achados.ok_trancada.map((a) => a.nome).join(', ')}\n`)
}

if (!achados.critico.length) {
  console.log('Nenhum achado crítico.')
} else if (!modoCi) {
  console.log('Registre o que for consertar:')
  console.log('  node ~/Vault/scripts/pend.js add "<o que está errado e onde>" --projeto projeto-pelada')
}

process.exit(achados.critico.length ? 1 : 0)
