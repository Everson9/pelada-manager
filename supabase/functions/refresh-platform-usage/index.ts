import { createClient } from 'jsr:@supabase/supabase-js@2';

const supabaseUrl = Deno.env.get('SUPABASE_URL')!;
const serviceRoleKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;
const anonKey = Deno.env.get('SUPABASE_ANON_KEY')!;
const brevoApiKey = Deno.env.get('BREVO_API_KEY');

const supabaseAdmin = createClient(supabaseUrl, serviceRoleKey, {
  auth: { autoRefreshToken: false, persistSession: false },
});

const headers = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
  'Content-Type': 'application/json',
};

function response(body: Record<string, unknown>, status = 200) {
  return new Response(JSON.stringify(body), { status, headers });
}

async function isPlatformAdmin(authHeader: string) {
  const caller = createClient(supabaseUrl, anonKey, {
    global: { headers: { Authorization: authHeader } },
    auth: { autoRefreshToken: false, persistSession: false },
  });
  const { data: { user }, error: userError } = await caller.auth.getUser();
  if (userError || !user) return false;
  const { data, error } = await caller.rpc('is_platform_admin');
  return !error && data === true;
}

async function collectBrevoUsage() {
  if (!brevoApiKey) return { available: false, reason: 'BREVO_API_KEY ausente' };

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 12_000);
  try {
    const result = await fetch('https://api.brevo.com/v3/smtp/statistics/aggregatedReport?days=1', {
      signal: controller.signal,
      headers: { accept: 'application/json', 'api-key': brevoApiKey },
    });
    if (!result.ok) return { available: false, reason: `Brevo respondeu HTTP ${result.status}` };
    const body = await result.json() as { requests?: unknown };
    const requests = Number(body.requests);
    if (!Number.isFinite(requests) || requests < 0) return { available: false, reason: 'Brevo retornou uso inválido' };

    const measuredOn = new Date().toISOString().slice(0, 10);
    const { error } = await supabaseAdmin.from('platform_usage_snapshots').upsert({
      provider: 'brevo',
      metric: 'transactional_emails_daily',
      measured_on: measuredOn,
      used_value: requests,
      limit_value: 300,
      unit: 'emails',
      collected_at: new Date().toISOString(),
    }, { onConflict: 'provider,metric,measured_on' });
    if (error) return { available: false, reason: 'Não foi possível salvar o uso do Brevo' };
    return { available: true };
  } catch {
    return { available: false, reason: 'Não foi possível consultar o Brevo' };
  } finally {
    clearTimeout(timeout);
  }
}

Deno.serve(async (request) => {
  if (request.method === 'OPTIONS') return new Response('ok', { headers });
  if (request.method !== 'POST') return response({ error: 'method_not_allowed' }, 405);

  const authorized = await isPlatformAdmin(request.headers.get('Authorization') ?? '');
  if (!authorized) return response({ error: 'forbidden' }, 403);

  const { error } = await supabaseAdmin.rpc('collect_platform_usage');
  if (error) {
    console.error('Could not collect internal platform usage', error.message);
    return response({ error: 'supabase_usage_unavailable' }, 500);
  }

  const brevo = await collectBrevoUsage();
  return response({ ok: true, brevo });
});
