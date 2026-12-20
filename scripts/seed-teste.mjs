#!/usr/bin/env node
/**
 * Recria o ambiente de teste do zero: contas @peladateste.com, uma pelada e
 * uma rodada aberta com todo mundo dentro.
 *
 * Por que existe: o seed de teste ficou meses na base de PRODUÇÃO porque
 * apagá-lo custava perder o único ambiente de teste que havia — e, enquanto
 * ficava, distorcia toda métrica de plataforma (em 27/08 eram 28 das 66
 * contas, e o alcance de push aparecia como 1 em 66 quando o número honesto
 * era 1 em 38). Com este script, apagar deixa de ser uma perda: dá para
 * refazer em um comando.
 *
 * Uso:
 *   SUPABASE_SERVICE_KEY=... node scripts/seed-teste.mjs [--contas 14] [--senha ...] [--pro] [--pro-jogador] [--free]
 *   SUPABASE_SERVICE_KEY=... node scripts/seed-teste.mjs --limpar
 *
 * Criar exige a base limpa: com resto de execução anterior o script recusa
 * ANTES de escrever qualquer coisa e manda rodar `--limpar`.
 *
 * A chave de serviço fica na vault do banco (`service_role_key`) e NUNCA no
 * repositório. Para pegá-la:
 *   supabase db query --linked "select decrypted_secret from vault.decrypted_secrets where name='service_role_key'"
 */
import { createClient } from '@supabase/supabase-js';
import fs from 'node:fs';
import crypto from 'node:crypto';

const env = Object.fromEntries(
  fs.readFileSync('.env', 'utf8').split(/\r?\n/).filter(Boolean).map((linha) => {
    const corte = linha.indexOf('=');
    return [linha.slice(0, corte), linha.slice(corte + 1)];
  })
);

const arg = (nome, padrao) => {
  const i = process.argv.indexOf(nome);
  return i > 0 ? process.argv[i + 1] : padrao;
};

const SERVICE_KEY = process.env.SUPABASE_SERVICE_KEY;
if (!SERVICE_KEY) {
  console.error('Faltou SUPABASE_SERVICE_KEY no ambiente. Veja o cabeçalho deste arquivo.');
  process.exit(1);
}

const CONTAS = Number(arg('--contas', 14));
// Os DOIS últimos da lista viram goleiros (ver o insert de `members`), então
// abaixo de 3 não sobra jogador de linha nenhum e o seed monta uma pelada que
// não dá pra jogar. `--contas 0` chegava a passar direto e estourar num
// `undefined` lá na frente, sem dizer que o problema era o argumento.
if (!Number.isInteger(CONTAS) || CONTAS < 3) {
  console.error(`--contas precisa ser um inteiro >= 3 (recebi "${arg('--contas', 14)}").`);
  console.error('Os dois últimos viram goleiros; abaixo de 3 não sobra ninguém de linha.');
  process.exit(1);
}
const SENHA = arg('--senha', crypto.randomBytes(12).toString('base64url'));
const PELADA = arg('--pelada', 'Pelada Teste');

const admin = createClient(env.EXPO_PUBLIC_SUPABASE_URL, SERVICE_KEY, {
  auth: { persistSession: false, autoRefreshToken: false },
});

/** O que sobrou de uma execução anterior: peladas de teste (TESTE1/TESTEFREE) e contas. */
async function residuos() {
  const { data: comCodigo, error: erroCodigo } = await admin
    .from('peladas')
    .select('id, name')
    .in('invite_code', ['TESTE1', 'TESTEFREE']);
  if (erroCodigo) {
    console.error('não deu pra conferir quem segura o invite_code TESTE1:', erroCodigo.message);
    process.exit(1);
  }
  const contas = [];
  for (let page = 1; ; page += 1) {
    const { data, error } = await admin.auth.admin.listUsers({ page, perPage: 200 });
    if (error) {
      console.error('não deu pra listar as contas de teste:', error.message);
      process.exit(1);
    }
    for (const u of data.users) if (u.email?.endsWith('@peladateste.com')) contas.push(u);
    if (data.users.length < 200) break;
  }
  return { peladas: comCodigo ?? [], contas };
}

// `--limpar` apaga o ambiente de teste e sai. Existe porque a limpeza era um
// par de comandos soltos que cada sessão redescobria — e a versão curta
// ("apague a pelada TESTE1") deixava as contas para trás, que é justamente o
// que impede a execução seguinte.
if (process.argv.includes('--limpar')) {
  const { peladas, contas } = await residuos();
  const falhas = [];

  for (const p of peladas) {
    const { error } = await admin.from('peladas').delete().eq('id', p.id);
    if (error) falhas.push(`pelada ${p.id}: ${error.message}`);
    else console.log(`pelada ${p.id} ("${p.name}") apagada`);
  }
  // Desde a migration 20260903020000 um gatilho no delete de `peladas` já leva
  // a cortesia junto, então isto normalmente não acha nada. Fica como rede: se
  // o gatilho sumir num rollback, é aqui que a sujeira aparece — e o veredito
  // final relê o banco de qualquer jeito.
  const { error: erroComp } = await admin.from('subscriptions').delete().like('stripe_subscription_id', 'comp_seed_%');
  if (erroComp) falhas.push(`cortesias comp_seed: ${erroComp.message}`);
  else console.log('cortesias comp_seed apagadas');

  let apagadas = 0;
  for (const u of contas) {
    const { error } = await admin.auth.admin.deleteUser(u.id);
    if (error) falhas.push(`conta ${u.email}: ${error.message}`);
    else apagadas += 1;
  }
  console.log(`contas @peladateste.com apagadas: ${apagadas} de ${contas.length}`);

  // Conferir DEPOIS de apagar, não confiar no que cada chamada respondeu.
  //
  // Sair 0 sem ter apagado é a pior saída possível: quem limpou acredita, roda
  // o seed, e o preflight recusa por um resto que a limpeza jurou ter tirado.
  // Uma exclusão pode ainda falhar em silêncio (RLS, FK, cota) — então o
  // veredito vem de reler o banco.
  const sobrou = await residuos();
  if (sobrou.peladas.length > 0 || sobrou.contas.length > 0) {
    for (const p of sobrou.peladas) falhas.push(`pelada ${p.id} ("${p.name}") ainda segura TESTE1`);
    if (sobrou.contas.length > 0) falhas.push(`${sobrou.contas.length} conta(s) @peladateste.com ainda de pé`);
  }

  if (falhas.length > 0) {
    console.error('LIMPEZA INCOMPLETA — o ambiente de teste NÃO está limpo:');
    for (const f of falhas) console.error(`  ${f}`);
    process.exit(1);
  }
  console.log('ambiente de teste limpo.');
  process.exit(0);
}

// PREFLIGHT — conferir ANTES de escrever, não depois.
//
// A guarda do `invite_code` existia só depois da criação, e abortar ali deixava
// 14 contas, uma pelada, uma rodada e os membros para trás: lixo que a limpeza
// sugerida (apagar TESTE1) nem tocava, e que travava a execução seguinte pelo
// e-mail já registrado. Um seed que falha tem que falhar sem sujar.
const antes = await residuos();
if (antes.peladas.length > 0 || antes.contas.length > 0) {
  console.error('ambiente de teste anterior ainda de pé — nada foi criado. O que sobrou:');
  for (const p of antes.peladas) console.error(`  pelada ${p.id} ("${p.name}") segurando um invite_code de teste`);
  if (antes.contas.length > 0) console.error(`  ${antes.contas.length} conta(s) @peladateste.com`);
  console.error('Limpe com:');
  console.error('  node scripts/seed-teste.mjs --limpar');
  process.exit(1);
}

const ids = [];
for (let i = 1; i <= CONTAS; i += 1) {
  const email = `teste${String(i).padStart(2, '0')}@peladateste.com`;
  const { data, error } = await admin.auth.admin.createUser({
    email,
    password: SENHA,
    email_confirm: true,
    user_metadata: { username: `Teste ${i}` },
  });
  if (error) {
    console.error(`${email}: ${error.message}`);
    continue;
  }
  ids.push({ id: data.user.id, email, nome: `Teste ${i}` });
}
console.log(`contas criadas: ${ids.length}`);
// Elenco PARCIAL é pior que elenco nenhum, e por isso a exigência é exata.
//
// O preflight barra o caso comum (ambiente anterior de pé); aqui sobra a falha
// no meio da criação — cota do GoTrue, rede. Seguir com 10 de 14 monta uma
// pelada de tamanho errado: os dois últimos da lista viram goleiros, então o
// número de jogadores de linha muda, o `default_team_size` deixa de fechar e o
// UAT audita, verde, um elenco que não é o combinado. Nada nesse relatório
// avisaria — é o mesmo desfecho do falso verde que o preflight existe pra
// evitar.
//
// E desfaz o que criou, pelo mesmo motivo do preflight: um seed que falha tem
// que falhar sem sujar. Aqui só existem contas — nenhuma pelada, rodada ou
// membro foi escrito ainda.
if (ids.length !== CONTAS) {
  console.error(`criação incompleta: ${ids.length} de ${CONTAS} contas — veja os erros acima.`);
  const naoDesfeitas = [];
  for (const conta of ids) {
    const { error } = await admin.auth.admin.deleteUser(conta.id);
    if (error) naoDesfeitas.push(`${conta.email}: ${error.message}`);
  }
  if (naoDesfeitas.length > 0) {
    console.error('e estas contas parciais NÃO saíram — rode `--limpar` antes de tentar de novo:');
    for (const linha of naoDesfeitas) console.error(`  ${linha}`);
  } else {
    console.error(`as ${ids.length} conta(s) criada(s) foram desfeitas; nada ficou para trás.`);
  }
  process.exit(1);
}

const dono = ids[0];
const { data: pelada, error: erroPelada } = await admin
  .from('peladas')
  .insert({ name: PELADA, owner_id: dono.id, default_capacidade: 20, default_hora: '20:00', default_local: 'Quadra de teste' })
  .select('id')
  .single();
if (erroPelada) {
  console.error('pelada:', erroPelada.message);
  process.exit(1);
}

const hoje = new Date();
const data = `${String(hoje.getDate()).padStart(2, '0')}/${String(hoje.getMonth() + 1).padStart(2, '0')}/${hoje.getFullYear()}`;
const { data: evento, error: erroEvento } = await admin
  .from('events')
  .insert({ pelada_id: pelada.id, date: data, hora: '20:00', local: 'Quadra de teste', status: 'aberta', capacidade: 20, aberta_em: new Date().toISOString() })
  .select('id')
  .single();
if (erroEvento) {
  console.error('rodada:', erroEvento.message);
  process.exit(1);
}

// Os DOIS últimos viram goleiros: a fila de times (TF-11), a cota de gol e o
// sorteio com goleiro `pinned` não existem sem isso — o UAT de 28/08 rodou
// horas contra um elenco sem goleiro até perceber que a lacuna era do seed.
const { data: membros, error: erroMembros } = await admin
  .from('members')
  .insert(ids.map((conta, i) => ({
    pelada_id: pelada.id,
    name: conta.nome,
    user_id: conta.id,
    tier: 'mensalista',
    posicao_override: i >= ids.length - 2 ? 'goleiro' : null,
  })))
  .select('id');
if (erroMembros) {
  console.error('membros:', erroMembros.message);
  process.exit(1);
}

// Goleiro no sorteio ligado (contado no tamanho do time), como a pelada real.
//
// `invite_code` fixo em TESTE1 porque a suíte INTEIRA acha a pelada por esse
// código (`contexto()`, em tests/uat/lib/pelada.mjs). Sem isto o primeiro caso
// morria com "pelada TESTE1 não visível para esta conta" e alguém tinha que
// rodar um UPDATE à mão antes de cada auditoria — passo que só se descobre
// falhando.
//
// E o erro deste update ABORTA, em vez de virar aviso: `invite_code` é único,
// então uma pelada de teste que sobrou de uma execução anterior segura o código
// e o update falha. Seguir em frente seria o pior desfecho — o seed novo fica
// sem código, `contexto()` acha a pelada VELHA por TESTE1, e a suíte passa
// verde tendo auditado o ambiente errado.
const { data: peladaPronta, error: erroCodigo } = await admin
  .from('peladas')
  .update({ goleiro_mode: true, goleiro_fixo: false, default_team_size: 6, invite_code: 'TESTE1' })
  .eq('id', pelada.id)
  .select('id, invite_code')
  .single();
if (erroCodigo || peladaPronta?.invite_code !== 'TESTE1') {
  console.error(
    `não deu pra fixar invite_code=TESTE1 na pelada ${pelada.id}: ${erroCodigo?.message ?? 'update não pegou'}`
  );
  console.error('provável pelada de teste antiga segurando o código. Apague-a e rode de novo:');
  console.error("  supabase db query --linked \"delete from peladas where invite_code = 'TESTE1'\"");
  process.exit(1);
}

// `--pro` dá cortesia de Pelada Pro — sem assinatura o "Distribuir
// automaticamente" e o resto do catálogo de gestão (Financeiro, Mural) ficam
// atrás do paywall.
//
// CORREÇÃO (03/09): o veto do Tribunal NÃO é gatilhado por Pelada Pro — é
// `isMemberPro()`, uma assinatura PESSOAL e diferente (Jogador Pro,
// `scope='member'`). Sem ela, a tela mostra a MESMA lista, pixel a pixel
// idêntica, dentro de um bloco `pointerEvents="none"` (prévia de paywall) — o
// que fez uma sessão inteira de investigação achar que o app não reagia a
// clique nenhum, quando na verdade nenhum clique tem como funcionar ali por
// desenho. `--pro` sozinho NUNCA destrava o veto; é preciso também
// `--pro-jogador`.
// As duas cortesias abortam em erro, em vez de só logar e seguir — achado do
// Codex em 03/09: engolir o erro e sair com sucesso é o pior desfecho aqui
// especificamente, porque produz um FALSO VERDE. Um seed que "funciona" sem a
// cortesia Pro reproduz exatamente o diagnóstico errado que essa mesma sessão
// pagou: testar o veto contra conta sem Jogador Pro e concluir "app não reage
// a clique nenhum", quando é a prévia de paywall (`pointerEvents="none"`)
// funcionando como desenhado. A pelada, a rodada e as contas já existem neste
// ponto — `--limpar` sabe desfazer tudo isso, então a saída aponta pra ele em
// vez de tentar desfazer na mão um caso a mais de rollback pra acertar.
if (process.argv.includes('--pro')) {
  const { error: erroPro } = await admin.from('subscriptions').insert({
    scope: 'pelada',
    scope_id: pelada.id,
    status: 'active',
    is_comp: true,
    stripe_customer_id: 'comp_manual',
    stripe_subscription_id: `comp_seed_${pelada.id.slice(0, 8)}`,
  });
  if (erroPro) {
    console.error('cortesia pro:', erroPro.message);
    console.error('sem Pelada Pro o resto do catálogo de gestão fica atrás do paywall — não dá pra seguir calado.');
    console.error('Limpe e rode de novo: node scripts/seed-teste.mjs --limpar');
    process.exit(1);
  }
  console.log('cortesia Pelada Pro criada (is_comp)');
}

// `--pro-jogador` dá Jogador Pro (pessoal) à CONTA dona — a que loga na porta
// 9222. É o que destrava o veto, "Notas recebidas" com detalhe e o resto do
// catálogo pessoal. Escopo `member`, então não tem `pelada_id` nenhum — é a
// conta que fica Pro, em qualquer pelada que ela participe.
if (process.argv.includes('--pro-jogador')) {
  const { error: erroProJogador } = await admin.from('subscriptions').insert({
    scope: 'member',
    scope_id: dono.id,
    status: 'active',
    is_comp: true,
    stripe_customer_id: 'comp_manual_jogador',
    stripe_subscription_id: `comp_jogador_${dono.id.slice(0, 8)}`,
  });
  if (erroProJogador) {
    console.error('cortesia jogador pro:', erroProJogador.message);
    console.error('sem Jogador Pro o veto do Tribunal fica preso na prévia de paywall — não dá pra seguir calado.');
    console.error('Limpe e rode de novo: node scripts/seed-teste.mjs --limpar');
    process.exit(1);
  }
  console.log('cortesia Jogador Pro criada pro dono (is_comp)');
}

// NÃO criamos aqui a pelada free (`TESTEFREE`) que o F1 compara no TF-02.
// Tentamos em 29/08 e o remédio foi pior: com duas peladas na conta, a ativa
// do app passou a ser a errada, o toque por texto casava o card trocado, e
// casos que nada tinham a ver começaram a falar da tela certa com os dados da
// outra pelada. Uma asserção a menos vale menos que a suíte inteira instável.
// Quem precisar do TF-02 cria a segunda pelada à mão, numa OUTRA conta.

const { error: erroParticipantes } = await admin
  .from('event_participants')
  .insert(membros.map((m) => ({ event_id: evento.id, member_id: m.id, status: 'confirmado', pelada_id: pelada.id })));
if (erroParticipantes) console.error('participantes:', erroParticipantes.message);

// `--free`: a SEGUNDA pelada, gratuita e em modo sorteio, que a série G
// (g2/g3/g4/g4b) procura por `TESTEFREE` e o TF-02 do F1 compara.
//
// Opcional, e não por indecisão: em 29/08 tentou-se criar sempre, e com duas
// peladas na conta a ativa do app passou a ser a errada — o toque por texto
// casava o card trocado e casos que nada tinham a ver falavam da tela certa com
// os dados da outra. A decisão foi não criar. O que mudou desde então é que
// `abrirPelada` deixou de confiar no toque: ela CONFERE que abriu e tenta outros
// índices. Então a segunda pelada volta a ser possível — como opção, para quem
// vai rodar a série G, e sem mexer no que o resto da suíte já usa.
if (process.argv.includes('--free')) {
  // O nome NÃO pode conter o da outra pelada. "Pelada Teste Free" contém
  // "Pelada Teste": o toque por texto casava os dois cards e a conferência do
  // `abrirPelada` (`includes`) aprovava o errado — em 03/09 isso fez o F1 mudar
  // o modo da pelada FREE e deixar a Pro intacta, que é exatamente o sintoma
  // registrado em 29/08 e atribuído, na época, à simples existência da segunda
  // pelada.
  const NOME_FREE = 'Racha Free';
  const { data: peladaFree, error: erroFree } = await admin
    .from('peladas')
    .insert({
      name: NOME_FREE,
      owner_id: dono.id,
      default_capacidade: 20,
      default_hora: '20:00',
      default_local: 'Quadra free',
      invite_code: 'TESTEFREE',
    })
    .select('id')
    .single();
  if (erroFree || !peladaFree) {
    console.error('pelada free:', erroFree?.message ?? 'insert não devolveu linha');
    process.exit(1);
  }
  // Sem cortesia Pro de propósito: é a pelada FREE, e metade do que a série G
  // observa é justamente o comportamento sem o catálogo Pro.
  const { data: membrosFree, error: erroMembrosFree } = await admin
    .from('members')
    .insert(ids.map((conta, i) => ({
      pelada_id: peladaFree.id,
      name: conta.nome,
      user_id: conta.id,
      tier: 'mensalista',
      posicao_override: i >= ids.length - 2 ? 'goleiro' : null,
    })))
    .select('id');
  if (erroMembrosFree) {
    console.error('membros da free:', erroMembrosFree.message);
    process.exit(1);
  }
  const { data: eventoFree, error: erroEventoFree } = await admin
    .from('events')
    .insert({
      pelada_id: peladaFree.id,
      date: data,
      hora: '20:00',
      local: 'Quadra free',
      status: 'aberta',
      capacidade: 20,
      aberta_em: new Date().toISOString(),
    })
    .select('id')
    .single();
  if (erroEventoFree || !eventoFree) {
    console.error('rodada da free:', erroEventoFree?.message ?? 'insert não devolveu linha');
    process.exit(1);
  }
  // Confirmados sim, PRESENTES não: o G2 zera `presente` e mede a chegada em
  // conta-gotas, mas precisa das linhas de participante já existirem. Criar a
  // rodada vazia (primeira tentativa, 03/09) deixava o caso sem ninguém para
  // fazer check-in e ele reprovava com "0 presentes".
  const { error: erroPartFree } = await admin
    .from('event_participants')
    .insert(membrosFree.map((m) => ({
      event_id: eventoFree.id,
      member_id: m.id,
      status: 'confirmado',
      pelada_id: peladaFree.id,
    })));
  if (erroPartFree) {
    console.error('participantes da free:', erroPartFree.message);
    process.exit(1);
  }
  console.log(`pelada free: ${NOME_FREE} (${peladaFree.id}) · rodada ${eventoFree.id} · ${membrosFree.length} confirmados`);
}

console.log(`pelada: ${PELADA} (${pelada.id})`);
console.log(`rodada aberta: ${evento.id}`);
console.log(`senha de todas as contas: ${SENHA}`);
console.log('Guarde a senha agora — ela não é gravada em lugar nenhum.');
console.log('Para apagar tudo depois: node scripts/seed-teste.mjs --limpar');
