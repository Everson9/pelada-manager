// AUDITAR-PLAGIO — procura sinais mecânicos de cópia ou concorrência desleal antes que
// uma referência de pesquisa, um texto colado ou um arquivo de inspiração chegue ao produto.
//
// Por que existe: risco de plágio raramente aparece como uma linha quebrada no app. Ele pode
// entrar como nome de concorrente esquecido numa tela, frase de marketing copiada literalmente
// ou screenshot trazido como referência e depois publicado por engano. Quando isso só é visto
// na revisão final, já custa retrabalho e pode virar discussão jurídica desnecessária.
//
// Este auditor NÃO conclui que houve plágio. Ele só separa evidência objetiva para conferência:
//  - nome direto de concorrente em código, texto público ou documentação do repositório;
//  - um pequeno conjunto de clichês de marketing que costuma ser copiado literalmente;
//  - imagem cujo NOME indica que pode ter vindo de fora.
//
// A lista de clichês é de propósito curta e defensável: é um ponto de partida, não catálogo de
// frases proibidas nem veredito jurídico. Uma coincidência precisa de leitura humana, contexto,
// origem e, se necessário, orientação jurídica. Já nome de concorrente é CRÍTICO porque deve
// ser removido ou documentado antes de seguir.
//
// Uso:
//   node scripts/auditar-plagio.mjs              relatório
//   node scripts/auditar-plagio.mjs --json       saída para outro script consumir
//   node scripts/auditar-plagio.mjs --ci         próprio para CI (só falha por CRÍTICO)
//
// Sai com código 1 somente quando acha menção direta a concorrente. Clichê e ativo suspeito
// pedem conferência humana; não devem travar entrega sozinhos.

import { readFileSync, readdirSync, existsSync } from 'node:fs'
import { extname, join, relative } from 'node:path'
import { fileURLToPath } from 'node:url'

const RAIZ = join(fileURLToPath(new URL('..', import.meta.url)))
const ESTE_ARQUIVO = fileURLToPath(import.meta.url)
const soJson = process.argv.includes('--json')
const modoCi = process.argv.includes('--ci')

// Não varrer cópias geradas, dependências ou material que não faz parte do produto editável.
const IGNORAR_PASTAS = new Set(['node_modules', 'dist', '.expo', '.git', 'graphify-out', 'backups'])
const IGNORAR_ARQUIVOS = new Set(['package-lock.json'])
const EXTENSOES_TEXTO = new Set(['.js', '.jsx', '.mjs', '.cjs', '.ts', '.tsx', '.json', '.md', '.sql', '.html', '.css', '.txt'])
const EXTENSOES_IMAGEM = new Set(['.png', '.jpg', '.jpeg', '.webp', '.gif', '.svg', '.avif', '.heic'])

const normaliza = (texto) => texto
  .normalize('NFD')
  .replace(/[\u0300-\u036f]/g, '')
  .toLowerCase()
  .replace(/\s+/g, ' ')
  .trim()

const linhaDe = (texto, indice) => texto.slice(0, indice).split('\n').length
const rel = (arquivo) => relative(RAIZ, arquivo).replace(/\\/g, '/')
const escaparRegex = (texto) => texto.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

function arquivosDe(dir, acc = []) {
  if (!existsSync(dir)) return acc
  for (const entrada of readdirSync(dir, { withFileTypes: true })) {
    const arquivo = join(dir, entrada.name)
    if (entrada.isDirectory()) {
      if (IGNORAR_PASTAS.has(entrada.name)) continue
      // As imagens removidas de fundo são produto gerado, não material para investigação.
      if (rel(arquivo) === 'public/bgremoval') continue
      arquivosDe(arquivo, acc)
    } else if (!IGNORAR_ARQUIVOS.has(entrada.name)) {
      acc.push(arquivo)
    }
  }
  return acc
}

function ehBinario(arquivo) {
  const amostra = readFileSync(arquivo).subarray(0, 8192)
  return amostra.includes(0)
}

function leTexto(arquivo) {
  if (!EXTENSOES_TEXTO.has(extname(arquivo).toLowerCase()) || ehBinario(arquivo)) return null
  return readFileSync(arquivo, 'utf8')
}

const fontes = [
  ...['src', 'app', 'scripts', '.specs', 'supabase', 'public'].flatMap((p) => arquivosDe(join(RAIZ, p))),
  ...['README.md', 'app.json'].map((p) => join(RAIZ, p)).filter(existsSync),
  ...readdirSync(RAIZ, { withFileTypes: true })
    .filter((e) => e.isFile() && e.name.endsWith('.md'))
    .map((e) => join(RAIZ, e.name)),
]

// Evita analisar duas vezes README.md, que também pode entrar no conjunto de Markdown da raiz.
const fontesUnicas = [...new Set(fontes)].filter((arquivo) => !IGNORAR_ARQUIVOS.has(rel(arquivo)))

// Duas listas, e a diferença entre elas é a única coisa que separa este script de
// um alarme que ninguém escuta.
//
// INEQUÍVOCAS: só existem como nome de produto. Achou, é crítico.
const CONCORRENTES = ['Chega+', 'ChegaMais', 'Chega Mais', 'Fut7', 'FutManager', 'Ta na Pelada', 'Bola na Rede']

// PALAVRAS COMUNS: são português corrente antes de serem marca. 'Peladeiro' é como se
// chama quem joga pelada — e é o que está escrito no cabeçalho do menu deste app
// (`NavMenuDrawer.tsx:84`): a palavra é do produto, não de ninguém. 'Meu time' é a frase
// mais óbvia que um app de futebol pode escrever, e 'racha' é sinônimo de pelada em meio
// Brasil. Acusar isso de plágio é o jeito mais rápido de o dono desligar o auditor.
// Só viram achado quando a MESMA LINHA fala de aplicativo/loja/concorrente — é aí que a
// palavra deixa de ser substantivo e vira citação a um produto alheio.
const PALAVRAS_COMUNS = ['Peladeiro', 'Meu Time', 'Racha']
const RE_CONTEXTO_DE_APP = /\b(app|aplicativo|concorrente|play\s*store|app\s*store|baixe|instale)\b/i
const RE_CONCORRENTES = CONCORRENTES.map((nome) => ({
  nome,
  regex: new RegExp(`(?<![\\p{L}\\p{N}_])${escaparRegex(nome).replace(/ /g, '\\s+')}(?![\\p{L}\\p{N}_])`, 'giu'),
}))

const RE_PALAVRAS_COMUNS = PALAVRAS_COMUNS.map((nome) => ({
  nome,
  regex: new RegExp(`(?<![\\p{L}\\p{N}_])${escaparRegex(nome).replace(/ /g, '\\s+')}(?![\\p{L}\\p{N}_])`, 'giu'),
}))

/** A linha inteira onde a ocorrência caiu — é nela que se procura o contexto de app. */
function linhaInteira(texto, index) {
  const inicio = texto.lastIndexOf('\n', index) + 1
  const fim = texto.indexOf('\n', index)
  return texto.slice(inicio, fim === -1 ? undefined : fim)
}

const CLICHES = [
  'a melhor forma de organizar sua pelada',
  'tudo o que você precisa para organizar sua pelada',
  'o app que faltava para sua pelada',
  'jogue futebol sem preocupações',
  'conecte-se com sua pelada',
]
const CLICHES_NORMALIZADOS = new Map(CLICHES.map((frase) => [normaliza(frase), frase]))

function stringsPublicas(texto, arquivo) {
  const encontrados = []
  const adicionar = (valor, indice) => {
    const limpo = valor.replace(/\s+/g, ' ').trim()
    if (limpo.length >= 3) encontrados.push({ texto: limpo, linha: linhaDe(texto, indice) })
  }

  // Markdown jurídico é texto público completo. Os demais .md podem conter pesquisa interna.
  if (extname(arquivo).toLowerCase() === '.md' && /(?:politica|privacidade|privacy|termos|terms|legal)/i.test(rel(arquivo))) {
    let indice = 0
    for (const linha of texto.split('\n')) {
      adicionar(linha.replace(/^\s*[-#>*\d.)]+\s*/, ''), indice)
      indice += linha.length + 1
    }
  }

  // Texto entre tags JSX, sem tentar interpretar expressões: uma heurística rápida e auditável.
  for (const m of texto.matchAll(/>([^<{\n][^<{]*?)</g)) adicionar(m[1], m.index + 1)

  // Props usuais que aparecem para a pessoa usuária. Só aceita literal; expressão fica para revisão humana.
  const reProp = /\b(?:title|label|placeholder|message)\s*=\s*(?:"([^"]*)"|'([^']*)'|`([^`$]*)`)/g
  for (const m of texto.matchAll(reProp)) adicionar(m[1] ?? m[2] ?? m[3] ?? '', m.index)

  return encontrados
}

const achados = { critico: [], conferir: [], ok: [] }
let textosAnalisados = 0

for (const arquivo of fontesUnicas) {
  // O catálogo de concorrentes vive neste arquivo; varrê-lo seria acusar a própria regra.
  if (arquivo === ESTE_ARQUIVO) continue
  const texto = leTexto(arquivo)
  if (texto === null) continue
  textosAnalisados += 1
  const caminho = rel(arquivo)

  for (const { nome, regex } of RE_CONCORRENTES) {
    for (const m of texto.matchAll(regex)) achados.critico.push({ tipo: 'concorrente', nome, arquivo: caminho, linha: linhaDe(texto, m.index) })
  }
  for (const { nome, regex } of RE_PALAVRAS_COMUNS) {
    for (const m of texto.matchAll(regex)) {
      if (!RE_CONTEXTO_DE_APP.test(linhaInteira(texto, m.index))) continue
      achados.critico.push({ tipo: 'concorrente', nome, arquivo: caminho, linha: linhaDe(texto, m.index) })
    }
  }

  for (const publico of stringsPublicas(texto, arquivo)) {
    const cliche = CLICHES_NORMALIZADOS.get(normaliza(publico.texto))
    if (cliche) achados.conferir.push({ tipo: 'cliche', frase: cliche, arquivo: caminho, linha: publico.linha, texto: publico.texto })
  }
}

for (const pasta of ['assets', 'public']) {
  for (const arquivo of arquivosDe(join(RAIZ, pasta))) {
    const nome = rel(arquivo)
    if (!EXTENSOES_IMAGEM.has(extname(arquivo).toLowerCase())) continue
    if (/(?:chega|concorrente|ref|inspir|screenshot|print)/i.test(nome)) {
      achados.conferir.push({ tipo: 'ativo_suspeito', arquivo: nome })
    }
  }
}

if (!achados.critico.length) achados.ok.push('Nenhuma menção direta a concorrente nas fontes analisadas.')
if (!achados.conferir.length) achados.ok.push('Nenhum clichê de cópia ou ativo de origem externa para conferir.')

if (soJson) {
  console.log(JSON.stringify({ modoCi, arquivos_analisados: textosAnalisados, ...achados }, null, 1))
  process.exit(achados.critico.length ? 1 : 0)
}

console.log(`${textosAnalisados} arquivos de texto analisados\n`)

if (achados.critico.length) {
  console.log(`CRÍTICO (${achados.critico.length}) — menção direta a concorrente; remova ou documente antes de publicar:\n`)
  for (const a of achados.critico) console.log(`  ${a.nome.padEnd(16)} ${a.arquivo}:${a.linha}`)
  console.log()
}

if (achados.conferir.length) {
  console.log(`CONFERIR (${achados.conferir.length}) — evidência para leitura humana, não veredito de plágio:`)
  for (const a of achados.conferir) {
    if (a.tipo === 'cliche') console.log(`  clichê: ${a.arquivo}:${a.linha} — ${JSON.stringify(a.texto)}`)
    else console.log(`  ativo:  ${a.arquivo} — nome sugere referência externa`)
  }
  console.log()
}

console.log(`OK (${achados.ok.length})`)
for (const mensagem of achados.ok) console.log(`  ${mensagem}`)
console.log()
console.log('Registre o conserto: node ~/Vault/scripts/pend.js add "o que foi removido ou licenciado e onde" --projeto pelada')

process.exit(achados.critico.length ? 1 : 0)
