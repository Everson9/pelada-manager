#!/usr/bin/env node
/**
 * Carga sintetica de realtime, para medir quanto custa o sync ao vivo.
 *
 * A pergunta em aberto (pendencia de 27/08): a CPU do banco sobe durante uma
 * pelada, e quanto disso e' `postgres_changes`? Cada cliente aqui abre uma
 * sessao de verdade, assina exatamente os mesmos filtros que o app assina em
 * `AppStateContext`, e responde a cada notificacao com o mesmo leque de
 * selects que `sync.ts` dispara num pull. `--sem-pull` desliga so' a segunda
 * metade, e a diferenca entre as duas medicoes separa o custo do FANOUT do
 * custo da RELEITURA.
 *
 * `--modo` compara os desenhos possiveis do sync, que e' a decisao em aberto:
 *
 *   hoje         assina realtime e RELE A PELADA INTEIRA a cada aviso. E' o
 *                app publicado. Custou ~14% de CPU com 28 clientes.
 *   incremental  assina realtime e rele SO' o que mudou desde a ultima vez.
 *                Mesma entrega, uma fracao da leitura.
 *   polling      NAO assina nada. A cada `--polling-segundos` pergunta o que
 *                mudou (`updated_at >`), que normalmente volta zero linha.
 *                E' o que uma pelada free teria.
 *   misto        `--pro-por-cento` dos clientes em `incremental`, o resto em
 *                `polling` — a regua de plano, medida em vez de estimada.
 *
 * Uso:
 *   SUPABASE_SERVICE_KEY=... node scripts/carga-realtime.mjs  *     --clientes 28 --minutos 12 --escritas-por-minuto 30 [--sem-pull]
 *
 * Pressupoe um cenario de carga ja' montado (peladas com membros chamados
 * "Carga ..."), e escreve SO' nele: as contas de teste tambem pertencem a
 * outras peladas, e escrever la' avisaria gente de verdade.
 */
import { createClient } from '@supabase/supabase-js';
import fs from 'node:fs';

function marcaFase(nome) {
  try { fs.writeFileSync('.fase', nome); } catch { /* medicao sem rotulo, segue */ }
}

const env = Object.fromEntries(fs.readFileSync('.env','utf8').split(/\r?\n/).filter(Boolean).map(l=>{const i=l.indexOf('=');return [l.slice(0,i), l.slice(i+1)];}));
const URL_ = env.EXPO_PUBLIC_SUPABASE_URL, ANON = env.EXPO_PUBLIC_SUPABASE_ANON_KEY;
const SRK = process.env.SUPABASE_SERVICE_KEY;
if (!SRK) {
  console.error('Faltou SUPABASE_SERVICE_KEY no ambiente. Veja o cabecalho deste arquivo.');
  process.exit(1);
}

const arg = (nome, padrao) => { const i = process.argv.indexOf(nome); return i > 0 ? process.argv[i+1] : padrao; };
const CLIENTES = Number(arg('--clientes', 28));
const MINUTOS = Number(arg('--minutos', 10));
const ESCRITAS_MIN = Number(arg('--escritas-por-minuto', 6));
const COM_PULL = arg('--sem-pull', null) === null;
const MODO = arg('--modo', 'hoje');
const POLLING_MS = Number(arg('--polling-segundos', 10)) * 1000;
const PRO_PCT = Number(arg('--pro-por-cento', 25));
const SENHA = arg('--senha', null);
const FASE = arg('--fase', null);
const CONCORRENCIA = Number(arg('--concorrencia', 8));
// O Auth limita verificacao de token a 30 por 5 minutos por IP (auditado em
// 27/08), entao nao da' pra abrir 300 sessoes reais numa noite. `--fator`
// contorna medindo o que de fato pesa: cada sessao gera a leitura de N
// usuarios. Nao substitui o teto de CONEXOES de realtime, que e' conhecido
// (200 no Free, 500 no Pro) e nao precisa ser medido.
const FATOR = Number(arg('--fator', 1));
if (!['hoje', 'incremental', 'polling', 'misto'].includes(MODO)) {
  console.error('--modo invalido: ' + MODO);
  process.exit(1);
}

const admin = createClient(URL_, SRK, { auth: { persistSession: false, autoRefreshToken: false } });

const { data: contas } = await admin.from('members').select('user_id, pelada_id, id, name').like('name', 'Carga %');
const porUsuario = new Map();
for (const m of contas) porUsuario.set(m.user_id, m);
const usuarios = [...porUsuario.values()].slice(0, CLIENTES);
console.log(`clientes: ${usuarios.length}`);

// Paginado de proposito: `listUsers` devolve no maximo uma pagina, e com 300
// contas de carga mais as reais o mapa vinha pela metade — o cliente entao
// pedia magic link sem e-mail e falhava com "An email address is required".
const emailPorId = new Map();
for (let pagina = 1; pagina <= 20; pagina += 1) {
  const { data } = await admin.auth.admin.listUsers({ page: pagina, perPage: 200 });
  const lote = data?.users ?? [];
  for (const u of lote) emailPorId.set(u.id, u.email);
  if (lote.length < 200) break;
}

let notificacoes = 0, pulls = 0, escritas = 0, erros = 0;
let consultas = 0, sondagens = 0, sondagensComNovidade = 0;

function agora() { return new Date().toISOString(); }

async function montaCliente(membro, indice) {
  const email = emailPorId.get(membro.user_id);
  const c = createClient(URL_, ANON, { auth: { persistSession: false, autoRefreshToken: false } });
  if (SENHA) {
    // Caminho da carga grande: `generateLink` e' uma chamada de admin por
    // cliente, e trezentas delas demoram e esbarram no limite do proprio Auth.
    const { error } = await c.auth.signInWithPassword({ email, password: SENHA });
    if (error) throw new Error('signInWithPassword: ' + error.message);
  } else {
    const { data: link, error: e1 } = await admin.auth.admin.generateLink({ type: 'magiclink', email });
    if (e1) throw new Error('generateLink: ' + e1.message);
    const { error: e2 } = await c.auth.verifyOtp({ token_hash: link.properties.hashed_token, type: 'magiclink' });
    if (e2) throw new Error('verifyOtp: ' + e2.message);
  }

  // o que este usuario enxerga — mesma montagem de filtros do app
  const { data: peladas } = await c.from('peladas').select('id');
  const peladaIds = peladas.map((p) => p.id);
  const { data: eventos } = await c.from('events').select('id').in('pelada_id', peladaIds);
  const eventIds = eventos.map((e) => e.id);

  // Quem fala realtime e quem so' pergunta de tempos em tempos. No modo misto
  // a fatia Pro sai do indice, para a proporcao ser a mesma entre execucoes.
  const proAte = Math.round((usuarios.length * PRO_PCT) / 100);
  const ehPro = MODO === 'misto' ? indice < proAte : MODO !== 'polling';
  const releituraCompleta = MODO === 'hoje' && ehPro;

  /** O pull do app publicado: seis selects, a pelada inteira, toda vez. */
  async function releTudo() {
    consultas += 6;
    await Promise.all([
      c.from('peladas').select('*').order('created_at', { ascending: false }),
      c.from('members').select('*').in('pelada_id', peladaIds),
      c.from('events').select('*').in('pelada_id', peladaIds),
      c.from('pelada_history').select('*').in('pelada_id', peladaIds),
      eventIds.length ? c.from('event_participants').select('*').in('event_id', eventIds) : Promise.resolve({}),
      c.from('subscriptions').select('scope, scope_id, status, trial_end, current_period_end'),
    ]);
  }

  /** O desenho PUBLICADO em 28/08: resumo `sync_mudancas()` (~400 bytes)
   *  antes de qualquer leitura, busca parcial quando so' tabela quente mudou,
   *  releitura completa em qualquer duvida. Espelha src/state/sync.ts +
   *  syncIncremental.ts — o modo `incremental` mede o que esta' no ar, nao uma
   *  aproximacao. */
  let resumoAnterior = null;
  const QUENTES = ['peladas', 'members', 'events', 'event_participants'];
  async function releComResumo() {
    consultas += 1;
    const { data } = await c.rpc('sync_mudancas');
    if (!data || typeof data.agora !== 'string') { await releTudo(); return 1; }
    const anterior = resumoAnterior;
    resumoAnterior = data;
    if (!anterior) { await releTudo(); return 1; }
    const chaves = new Set([...Object.keys(anterior), ...Object.keys(data)]);
    chaves.delete('agora');
    const mudadas = [...chaves].filter((k) => JSON.stringify(anterior[k] ?? null) !== JSON.stringify(data[k] ?? null));
    if (mudadas.length === 0) return 0;
    if (mudadas.some((k) => !QUENTES.includes(k))) { await releTudo(); return mudadas.length; }
    const desde = anterior.agora;
    const buscas = [];
    if (mudadas.includes('peladas')) { consultas += 1; buscas.push(c.from('peladas').select('*')); }
    if (mudadas.includes('members')) { consultas += 1; buscas.push(c.from('members').select('*').in('pelada_id', peladaIds)); }
    if (mudadas.includes('events') || mudadas.includes('event_participants')) {
      consultas += 1;
      buscas.push(c.from('events').select('*').in('pelada_id', peladaIds));
    }
    if (mudadas.includes('event_participants')) {
      consultas += 2;
      buscas.push(
        c.from('event_participants').select('event_id').gt('updated_at', desde).then(async (r) => {
          const ids = [...new Set((r.data ?? []).map((x) => x.event_id))];
          if (ids.length) await c.from('event_participants').select('*').in('event_id', ids);
        })
      );
    }
    await Promise.all(buscas);
    return mudadas.length;
  }

  /** O que mudou desde a ultima vez. Duas tabelas porque sao as duas com
   *  `updated_at` e as duas que mexem durante uma rodada — pelada, membro e
   *  historico mudam em outra escala de tempo e nao estao no caminho quente.
   *  Normalmente volta zero linha, e e' esse o ponto. */
  let visto = agora();
  async function releOQueMudou() {
    consultas += 2;
    const marca = visto;
    visto = agora();
    const [ev, part] = await Promise.all([
      c.from('events').select('*').in('pelada_id', peladaIds).gt('updated_at', marca),
      eventIds.length
        ? c.from('event_participants').select('*').in('event_id', eventIds).gt('updated_at', marca)
        : Promise.resolve({ data: [] }),
    ]);
    return (ev.data?.length ?? 0) + (part.data?.length ?? 0);
  }

  let timer = null;
  const agendaPull = () => {
    notificacoes += 1;
    if (!COM_PULL) return;
    if (timer) clearTimeout(timer);
    timer = setTimeout(async () => {
      timer = null;
      pulls += 1;
      for (let i = 0; i < FATOR; i += 1) {
        if (releituraCompleta) await releTudo();
        else if (MODO === 'incremental' || MODO === 'misto') await releComResumo();
        else await releOQueMudou();
      }
    }, 350);
  };

  let canal = null;
  if (ehPro) {
    const filtroPelada = `pelada_id=in.(${peladaIds.join(',')})`;
    canal = c.channel(`carga-${membro.user_id}`)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'peladas', filter: `id=in.(${peladaIds.join(',')})` }, agendaPull)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'members', filter: filtroPelada }, agendaPull)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'events', filter: filtroPelada }, agendaPull)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'pelada_history', filter: filtroPelada }, agendaPull)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'event_participants', filter: `event_id=in.(${eventIds.join(',')})` }, agendaPull)
      .subscribe();
  }

  // O relogio do free: pergunta de tempos em tempos, sem conexao aberta. Tem
  // teto por construcao — no maximo uma pergunta por intervalo, aconteca o que
  // acontecer. E' por isso que ele nao tem pico, e o realtime tem.
  let relogio = null;
  if (!ehPro) {
    const passo = POLLING_MS + Math.floor(Math.random() * 2000);
    relogio = setInterval(async () => {
      sondagens += 1;
      const novidades = await releOQueMudou();
      if (novidades > 0) sondagensComNovidade += 1;
    }, passo);
  }

  // A escrita e' presa ao evento da pelada de Carga. As contas de teste
  // tambem sao membros da Pelada Teste, e escrever la avisaria a unica conta
  // com push do projeto — que e' a do dono, dormindo.
  const { data: eventoCarga } = await c.from('events').select('id').eq('pelada_id', membro.pelada_id).limit(1).maybeSingle();
  return { c, canal, relogio, membro, eventIds, eventoCarga: eventoCarga?.id ?? null };
}

const clientes = [];
for (let inicio = 0; inicio < usuarios.length; inicio += CONCORRENCIA) {
  const lote = usuarios.slice(inicio, inicio + CONCORRENCIA);
  const prontos = await Promise.all(lote.map(async (m, j) => {
    try { return await montaCliente(m, inicio + j); }
    catch (e) { erros += 1; if (erros < 4) console.error('cliente falhou:', e.message); return null; }
  }));
  clientes.push(...prontos.filter(Boolean));
}
const assinantes = clientes.filter((cl) => cl.canal).length;
console.log(`modo=${MODO} clientes=${clientes.length} assinando=${assinantes} sondando=${clientes.length - assinantes}`);

// Daqui pra frente e' regime permanente: e' o que a fase deve medir.
if (FASE) marcaFase(FASE);

const intervalo = Math.round(60000 / Math.max(1, ESCRITAS_MIN));
let vez = 0;
const escritor = setInterval(async () => {
  const alvo = clientes[vez % clientes.length];
  vez += 1;
  if (!alvo || !alvo.eventoCarga) return;
  const status = vez % 2 === 0 ? 'confirmou' : 'desistiu';
  const { error } = await alvo.c.rpc('set_my_status', { p_event_id: alvo.eventoCarga, p_status: status, p_motivo: null });
  if (error) { erros += 1; if (erros < 4) console.error('escrita:', error.message); } else escritas += 1;
}, intervalo);

const relatorio = setInterval(() => {
  console.log(`${new Date().toISOString()} escritas=${escritas} notificacoes=${notificacoes} pulls=${pulls} sondagens=${sondagens} consultas=${consultas} erros=${erros}`);
}, 30000);

setTimeout(async () => {
  clearInterval(escritor); clearInterval(relatorio);
  console.log(`FIM modo=${MODO} escritas=${escritas} notificacoes=${notificacoes} pulls=${pulls} sondagens=${sondagens} sondagens_com_novidade=${sondagensComNovidade} consultas=${consultas} erros=${erros}`);
  if (FASE) marcaFase('transicao');
  for (const cl of clientes) {
    if (cl.relogio) clearInterval(cl.relogio);
    if (cl.canal) await cl.c.removeChannel(cl.canal);
  }
  process.exit(0);
}, MINUTOS * 60000);
