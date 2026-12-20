import { createClient } from 'jsr:@supabase/supabase-js@2';

const supabaseUrl = Deno.env.get('SUPABASE_URL')!;
const serviceRoleKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;
const anonKey = Deno.env.get('SUPABASE_ANON_KEY')!;
const brevoApiKey = Deno.env.get('BREVO_API_KEY');
const cronSecret = Deno.env.get('PLATFORM_MONITOR_CRON_SECRET');

const admin = createClient(supabaseUrl, serviceRoleKey, { auth: { autoRefreshToken: false, persistSession: false } });
const headers = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type', 'Access-Control-Allow-Methods': 'POST, OPTIONS', 'Content-Type': 'application/json' };
const now = () => new Date().toISOString();

function response(body: Record<string, unknown>, status = 200) { return new Response(JSON.stringify(body), { status, headers }); }

async function isPlatformAdmin(authHeader: string) {
  const caller = createClient(supabaseUrl, anonKey, { global: { headers: { Authorization: authHeader } }, auth: { autoRefreshToken: false, persistSession: false } });
  const { data: { user }, error: userError } = await caller.auth.getUser();
  if (userError || !user) return false;
  const { data, error } = await caller.rpc('is_platform_admin');
  return !error && data === true;
}

function sample(text: string, name: string) {
  const values = text.split('\n').filter((line) => line.startsWith(name + '{') || line.startsWith(name + ' '))
    .map((line) => Number(line.trim().split(/\s+/).at(-1))).filter(Number.isFinite);
  return values;
}

async function saveCheck(service: 'website' | 'supabase_metrics' | 'brevo', status: 'healthy' | 'warning' | 'critical' | 'unavailable', detail: string, responseMs: number | null = null) {
  await admin.from('platform_service_checks').upsert({ service, status, detail, response_ms: responseMs, checked_at: now() });
}

async function collectSupabaseMetrics() {
  const projectHost = new URL(supabaseUrl).host;
  const started = performance.now();
  try {
    const result = await fetch(`https://${projectHost}/customer/v1/privileged/metrics`, { headers: { Authorization: `Basic ${btoa(`service_role:${serviceRoleKey}`)}` } });
    const elapsed = Math.round(performance.now() - started);
    if (!result.ok) throw new Error(`Metrics API HTTP ${result.status}`);
    const text = await result.text();
    const totalMemory = sample(text, 'node_memory_MemTotal_bytes')[0];
    const availableMemory = sample(text, 'node_memory_MemAvailable_bytes')[0];
    const totalCpu = sample(text, 'node_cpu_seconds_total').reduce((sum, value) => sum + value, 0);
    const idleCpu = text.split('\n').filter((line) => line.startsWith('node_cpu_seconds_total') && line.includes('mode="idle"'))
      .map((line) => Number(line.trim().split(/\s+/).at(-1))).filter(Number.isFinite).reduce((sum, value) => sum + value, 0);
    if (!Number.isFinite(totalMemory) || !Number.isFinite(availableMemory) || totalMemory <= 0 || !Number.isFinite(totalCpu) || !Number.isFinite(idleCpu)) throw new Error('Metrics API retornou formato inesperado');

    const memoryPercent = Math.max(0, Math.min(100, ((totalMemory - availableMemory) / totalMemory) * 100));
    const { data: previous } = await admin.from('platform_runtime_samples').select('total_seconds,idle_seconds').eq('provider', 'supabase').eq('metric', 'database_cpu_counters').order('collected_at', { ascending: false }).limit(1).maybeSingle();
    // A RAM vai junto dos contadores de CPU porque esta tabela é a única que
    // guarda UMA LINHA POR COLETA. `platform_usage_snapshots`, logo abaixo,
    // tem chave por dia e faz upsert: serve para "quanto está agora" no
    // /admin, e apaga a leitura anterior. Sem esta linha não existe curva, e
    // sem curva não dá para responder se a CPU sobe durante uma pelada.
    await admin.from('platform_runtime_samples').insert({ provider: 'supabase', metric: 'database_cpu_counters', total_seconds: totalCpu, idle_seconds: idleCpu, memory_percent: memoryPercent, memory_total_bytes: totalMemory, memory_available_bytes: availableMemory, collected_at: now() });
    const metrics = [{ provider: 'supabase', metric: 'database_memory_percent', measured_on: new Date().toISOString().slice(0, 10), used_value: memoryPercent, limit_value: 100, unit: 'percent', collected_at: now() }];
    if (previous) {
      const totalDelta = totalCpu - Number(previous.total_seconds);
      const idleDelta = idleCpu - Number(previous.idle_seconds);
      if (totalDelta > 0 && idleDelta >= 0) metrics.push({ provider: 'supabase', metric: 'database_cpu_percent', measured_on: new Date().toISOString().slice(0, 10), used_value: Math.max(0, Math.min(100, (1 - idleDelta / totalDelta) * 100)), limit_value: 100, unit: 'percent', collected_at: now() });
    }
    await admin.from('platform_usage_snapshots').upsert(metrics, { onConflict: 'provider,metric,measured_on' });
    // Esta checagem responde UMA pergunta: consegui ler as métricas? Se cheguei
    // aqui, consegui — então é `healthy`, e a RAM entra só como contexto no
    // texto. Antes, RAM alta marcava a checagem como `critical`, e a varredura
    // de alertas transforma toda checagem crítica em "<serviço> com falha":
    // saía um alerta CRÍTICO dizendo "supabase_metrics com falha" com o detalhe
    // "Metrics do banco disponíveis" logo abaixo — o título mentindo sobre o
    // próprio detalhe. Pior, ele usava o mesmo fingerprint do caso em que a
    // coleta REALMENTE falha (o catch abaixo), então "RAM alta" e "não consigo
    // ler o banco" viravam o mesmo alerta e ninguém distinguia os dois.
    // A RAM já tem alerta próprio e correto, vindo de `database_memory_percent`
    // na varredura de capacidade ("RAM do banco em 81%").
    // Visto na noite de 27/08: a carga sintética levou a RAM a 81% e o dono
    // recebeu um crítico dizendo que o monitoramento tinha quebrado, quando ele
    // estava funcionando exatamente como devia.
    await saveCheck('supabase_metrics', 'healthy', `Metrics do banco disponíveis · RAM ${memoryPercent.toFixed(0)}%`, elapsed);
  } catch (error) {
    // Every other collector below (website/brevo) already caught its own
    // failures and recorded them via saveCheck — this one didn't, so when it
    // started failing (silently, ~2026-08-13) nothing showed it: no alert (the
    // reconcileAlerts sweep below only escalates a row that already has
    // status='critical' in platform_service_checks), no "indisponível" state in
    // /admin, RAM/CPU just stopped updating with zero signal. Same net as the
    // other three now: always leaves a row so a real failure is visible/alertable.
    const message = error instanceof Error ? error.message : String(error);
    await saveCheck('supabase_metrics', 'critical', `Falha ao coletar métricas do banco: ${message}`, Math.round(performance.now() - started));
  }
}

async function collectWebsite() {
  const started = performance.now();
  try {
    const result = await fetch('https://exemplo.com', { signal: AbortSignal.timeout(12_000) });
    const elapsed = Math.round(performance.now() - started);
    await saveCheck('website', result.ok ? 'healthy' : 'critical', result.ok ? `Site público respondendo HTTP ${result.status}` : `Site respondeu HTTP ${result.status}`, elapsed);
  } catch { await saveCheck('website', 'critical', 'Não foi possível alcançar o site público', null); }
}

async function collectBrevo() {
  if (!brevoApiKey) return saveCheck('brevo', 'unavailable', 'BREVO_API_KEY não configurada');
  const started = performance.now();
  try {
    const result = await fetch('https://api.brevo.com/v3/account', { headers: { 'api-key': brevoApiKey }, signal: AbortSignal.timeout(12_000) });
    if (!result.ok) throw new Error(`HTTP ${result.status}`);
    const body = await result.json() as { plan?: { credits?: number; type?: string }[] };
    const credits = (body.plan ?? []).filter((plan) => plan.type === 'free' || plan.type === 'payAsYouGo').reduce((sum, plan) => sum + (Number(plan.credits) || 0), 0);
    await saveCheck('brevo', 'healthy', credits > 0 ? `Brevo acessível · ${credits} créditos informados no plano` : 'Brevo acessível · créditos não informados pela API', Math.round(performance.now() - started));
  } catch { await saveCheck('brevo', 'warning', 'Não foi possível consultar a conta Brevo', null); }
}

// O coletor da Vercel morreu junto com ela (migração pro Cloudflare Pages
// concluída em 28/08). Não entra um coletor do Pages no lugar: o check
// `website` já responde a única pergunta que importa — o site está no ar? —
// e um check de "último deploy" exigiria guardar mais um token pra repetir
// essa resposta.

type AlertCandidate = { fingerprint: string; severity: 'warning' | 'critical'; title: string; detail: string };

// Defesa em profundidade: hoje title/detail só vêm de rótulo fixo e mensagem
// gerada pelo próprio servidor, mas se um dia `detail` passar a carregar
// corpo de resposta de API externa sem tratamento, o e-mail não vira XSS.
function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

async function notifyPlatformAdmins(candidates: AlertCandidate[]) {
  if (!brevoApiKey || candidates.length === 0) return;
  const { data: admins } = await admin.from('platform_admins').select('user_id');
  const recipients = (await Promise.all((admins ?? []).map(async ({ user_id }) => {
    const { data } = await admin.auth.admin.getUserById(user_id);
    return data.user?.email;
  }))).filter((email): email is string => Boolean(email));
  if (recipients.length === 0) return;
  const list = candidates.map((item) => `<li><strong>${escapeHtml(item.title)}</strong>: ${escapeHtml(item.detail)}</li>`).join('');
  const result = await fetch('https://api.brevo.com/v3/smtp/email', {
    method: 'POST', headers: { accept: 'application/json', 'content-type': 'application/json', 'api-key': brevoApiKey },
    body: JSON.stringify({ sender: { name: 'Pelada Manager', email: 'contato@exemplo.com' }, to: recipients.map((email) => ({ email })), subject: `[Pelada Manager] ${candidates.length} alerta${candidates.length === 1 ? '' : 's'} de operação`, htmlContent: `<h2>Alerta operacional</h2><ul>${list}</ul><p>Abra o painel /admin para acompanhar.</p>` }),
  });
  if (!result.ok) console.error('Could not send platform alert email', result.status);
}

async function reconcileAlerts() {
  const [{ data: usage }, { data: checks }, { data: activeAlerts }] = await Promise.all([
    admin.from('platform_usage_snapshots').select('metric,used_value,limit_value').order('collected_at', { ascending: false }),
    admin.from('platform_service_checks').select('service,status,detail'),
    admin.from('platform_alerts').select('fingerprint').is('resolved_at', null),
  ]);
  const seenMetrics = new Set<string>();
  const candidates: AlertCandidate[] = [];
  for (const item of usage ?? []) {
    if (seenMetrics.has(item.metric) || !item.limit_value || Number(item.limit_value) <= 0) continue;
    seenMetrics.add(item.metric);
    const percent = Number(item.used_value) / Number(item.limit_value) * 100;
    if (percent < 80) continue;
    const severity = percent >= 90 ? 'critical' as const : 'warning' as const;
    const label = ({ database_bytes: 'Banco de dados', storage_bytes: 'Armazenamento', database_connections: 'Conexões do banco', database_memory_percent: 'RAM do banco', database_cpu_percent: 'CPU do banco', transactional_emails_daily: 'E-mails diários' } as Record<string, string>)[item.metric] ?? item.metric;
    candidates.push({ fingerprint: `capacity:${item.metric}`, severity, title: `${label} em ${percent.toFixed(0)}%`, detail: `O uso passou do limite de alerta de 80%.` });
  }
  for (const check of checks ?? []) if (check.status === 'critical') candidates.push({ fingerprint: `service:${check.service}`, severity: 'critical', title: `${check.service} com falha`, detail: check.detail });
  const active = new Set((activeAlerts ?? []).map((item) => item.fingerprint));
  const fingerprints = new Set(candidates.map((item) => item.fingerprint));
  await Promise.all(candidates.map((item) => admin.from('platform_alerts').upsert({ ...item, last_detected_at: now(), resolved_at: null }, { onConflict: 'fingerprint' })));
  const resolved = [...active].filter((fingerprint) => !fingerprints.has(fingerprint));
  if (resolved.length) await admin.from('platform_alerts').update({ resolved_at: now() }).in('fingerprint', resolved);
  await notifyPlatformAdmins(candidates.filter((item) => !active.has(item.fingerprint)));
}

Deno.serve(async (request) => {
  if (request.method === 'OPTIONS') return new Response('ok', { headers });
  if (request.method !== 'POST') return response({ error: 'method_not_allowed' }, 405);
  const cronAuthorized = Boolean(cronSecret) && request.headers.get('x-platform-monitoring-cron') === cronSecret;
  if (!cronAuthorized && !(await isPlatformAdmin(request.headers.get('Authorization') ?? ''))) return response({ error: 'forbidden' }, 403);
  const results = await Promise.allSettled([collectSupabaseMetrics(), collectWebsite(), collectBrevo()]);
  await reconcileAlerts();
  const failed = results.filter((result) => result.status === 'rejected').length;
  if (failed) console.error('Some monitoring sources failed', failed);
  return response({ ok: true, failed });
});
