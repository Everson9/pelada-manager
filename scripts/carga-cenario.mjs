#!/usr/bin/env node
/**
 * Monta (e desmonta) o cenário de carga que `carga-realtime.mjs` consome.
 *
 * O cenário da medição de 27/08 foi apagado junto com o seed de teste, e sem
 * ele não há o que medir. Este script recria em um comando — e apaga em
 * outro, que é a condição para poder criá-lo dentro da produção sem deixar
 * lixo distorcendo métrica de plataforma (foi exatamente o que aconteceu com
 * o seed antigo: 28 contas de teste faziam o alcance de push parecer 1 em 66
 * quando o número honesto era 1 em 38).
 *
 * As contas moram num domínio próprio (`@peladacarga.com`) e cada uma
 * pertence a UMA pelada de carga e a mais nenhuma. Isso é deliberado: na
 * medição anterior as contas de teste também eram membros da Pelada Teste, e
 * qualquer escrita ali avisaria gente de verdade.
 *
 * Uso:
 *   SUPABASE_SERVICE_KEY=... node scripts/carga-cenario.mjs --peladas 4 --por-pelada 7
 *   SUPABASE_SERVICE_KEY=... node scripts/carga-cenario.mjs --apagar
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
  console.error('Faltou SUPABASE_SERVICE_KEY no ambiente. Veja o cabecalho deste arquivo.');
  process.exit(1);
}

const DOMINIO = 'peladacarga.com';
const PREFIXO_PELADA = 'Carga';
const APAGAR = process.argv.includes('--apagar');
const PELADAS = Number(arg('--peladas', 4));
const POR_PELADA = Number(arg('--por-pelada', 7));

const admin = createClient(env.EXPO_PUBLIC_SUPABASE_URL, SERVICE_KEY, {
  auth: { persistSession: false, autoRefreshToken: false },
});

async function apaga() {
  const { data: peladas } = await admin.from('peladas').select('id, name').like('name', `${PREFIXO_PELADA} %`);
  for (const p of peladas ?? []) {
    const { error } = await admin.from('peladas').delete().eq('id', p.id);
    console.log(`pelada ${p.name}: ${error ? error.message : 'apagada'}`);
  }

  // Sempre a página 1, até uma passada não achar mais ninguém: apagar
  // enquanto pagina desloca as páginas seguintes e pula contas — na primeira
  // desmontagem real ficaram 100 de 300 para trás por isso.
  let apagadas = 0;
  for (let passada = 1; passada <= 30; passada += 1) {
    const { data } = await admin.auth.admin.listUsers({ page: 1, perPage: 200 });
    const alvos = (data?.users ?? []).filter((u) => (u.email ?? '').endsWith(`@${DOMINIO}`));
    if (alvos.length === 0 && (data?.users?.length ?? 0) < 200) break;
    for (const u of alvos) {
      const { error } = await admin.auth.admin.deleteUser(u.id);
      if (!error) apagadas += 1;
    }
    if (alvos.length === 0) break; // página cheia mas sem alvo: o resto é gente real
  }
  console.log(`contas apagadas: ${apagadas}`);
}

async function monta() {
  const senha = crypto.randomBytes(12).toString('base64url');
  const hoje = new Date();
  const dataRodada = `${String(hoje.getDate()).padStart(2, '0')}/${String(hoje.getMonth() + 1).padStart(2, '0')}/${hoje.getFullYear()}`;

  let n = 0;
  for (let p = 1; p <= PELADAS; p += 1) {
    const contas = [];
    for (let i = 1; i <= POR_PELADA; i += 1) {
      n += 1;
      const email = `carga${String(n).padStart(3, '0')}@${DOMINIO}`;
      const { data, error } = await admin.auth.admin.createUser({
        email,
        password: senha,
        email_confirm: true,
        user_metadata: { username: `Carga ${n}` },
      });
      if (error) { console.error(`${email}: ${error.message}`); continue; }
      contas.push({ id: data.user.id, nome: `Carga ${String(n).padStart(3, '0')}` });
    }
    if (!contas.length) continue;

    const { data: pelada, error: erroPelada } = await admin
      .from('peladas')
      .insert({
        name: `${PREFIXO_PELADA} ${p}`,
        owner_id: contas[0].id,
        default_capacidade: 20,
        default_hora: '20:00',
        default_local: 'Quadra de carga',
      })
      .select('id')
      .single();
    if (erroPelada) { console.error(`pelada ${p}:`, erroPelada.message); continue; }

    const { data: evento, error: erroEvento } = await admin
      .from('events')
      .insert({
        pelada_id: pelada.id, date: dataRodada, hora: '20:00', local: 'Quadra de carga',
        status: 'aberta', capacidade: 20, aberta_em: new Date().toISOString(),
      })
      .select('id')
      .single();
    if (erroEvento) { console.error(`rodada ${p}:`, erroEvento.message); continue; }

    const { data: membros, error: erroMembros } = await admin
      .from('members')
      .insert(contas.map((c) => ({ pelada_id: pelada.id, name: c.nome, user_id: c.id, tier: 'mensalista' })))
      .select('id');
    if (erroMembros) { console.error(`membros ${p}:`, erroMembros.message); continue; }

    const { error: erroParticipantes } = await admin
      .from('event_participants')
      .insert(membros.map((m) => ({ event_id: evento.id, member_id: m.id, status: 'confirmou', pelada_id: pelada.id })));
    if (erroParticipantes) console.error(`participantes ${p}:`, erroParticipantes.message);

    console.log(`${PREFIXO_PELADA} ${p}: pelada=${pelada.id} rodada=${evento.id} membros=${membros.length}`);
  }

  console.log(`\ncontas: ${n} em ${PELADAS} peladas`);
  console.log(`senha de todas: ${senha}`);
  console.log('Para desmontar: node scripts/carga-cenario.mjs --apagar');
}

if (APAGAR) await apaga();
else await monta();
