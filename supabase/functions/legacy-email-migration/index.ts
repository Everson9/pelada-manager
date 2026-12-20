import { createClient } from 'jsr:@supabase/supabase-js@2';

const supabaseUrl = Deno.env.get('SUPABASE_URL')!;
const serviceRoleKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;
const anonKey = Deno.env.get('SUPABASE_ANON_KEY')!;
const brevoApiKey = Deno.env.get('BREVO_API_KEY')!;

const supabaseAdmin = createClient(supabaseUrl, serviceRoleKey, {
  auth: { autoRefreshToken: false, persistSession: false, detectSessionInUrl: false },
});

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};

const webRedirect = 'https://exemplo.com/login';
const nativeRedirect = 'peladascaffold://login';
// Expo Linking emits the triple-slash form for a standalone Android route.
// Both forms represent the same app route, but the callback must preserve the
// exact form supplied by the client so Android opens the installed app.
const nativeRedirectWithPath = 'peladascaffold:///login';
const emailPattern = /^\S+@\S+\.\S+$/;

function json(body: Record<string, unknown>, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, 'Content-Type': 'application/json' },
  });
}

// supabase.functions.invoke intentionally hides non-2xx response bodies.
// Expected request failures therefore use a successful transport response and
// an explicit `ok: false`, so the app can show the user a useful safe message.
function requestError(error: string) {
  // Expected request failures travel as a 200 so the mobile client can read
  // them. Log only the stable code (never the e-mail or token) for diagnosis.
  console.warn(`Legacy email migration request rejected: ${error}`);
  return json({ ok: false, error });
}

async function reportError(source: string, error: unknown, userId?: string) {
  const details = error instanceof Error
    ? { message: error.message || error.name, stack: error.stack }
    : { message: String(error), stack: undefined };
  try {
    await supabaseAdmin.from('app_errors').insert({
      platform: 'edge-function',
      source,
      message: details.message.slice(0, 4_000),
      stack: details.stack?.slice(0, 16_000) ?? null,
      user_id: userId ?? null,
    });
  } catch {
    // Diagnostics must never affect the request that was already failing.
  }
}

function isAllowedRedirect(value: unknown): value is string {
  return value === webRedirect || value === nativeRedirect || value === nativeRedirectWithPath;
}

function escapeHtml(value: string) {
  return value.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

function bytesToHex(bytes: Uint8Array) {
  return Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('');
}

async function hashToken(token: string) {
  const encoded = new TextEncoder().encode(token);
  return bytesToHex(new Uint8Array(await crypto.subtle.digest('SHA-256', encoded)));
}

function makeToken() {
  const bytes = new Uint8Array(32);
  crypto.getRandomValues(bytes);
  return bytesToHex(bytes);
}

function migrationEmailHtml(actionUrl: string) {
  const safeUrl = escapeHtml(actionUrl);
  return `<!doctype html><html lang="pt-BR"><body style="margin:0;background:#06172a;font-family:Arial,sans-serif;color:#eef7ff">
  <div style="max-width:560px;margin:0 auto;padding:44px 22px;text-align:center">
    <div style="background:#0c2946;border:1px solid #2b5c88;border-radius:22px;padding:38px 28px">
      <div style="color:#b8ff28;font-size:14px;font-weight:800;letter-spacing:1px">PELADA MANAGER</div>
      <h1 style="margin:20px 0 12px;font-size:28px;color:#fff">Confirme seu novo e-mail</h1>
      <p style="margin:0 0 26px;line-height:1.5;color:#c5d6e8">Use este e-mail para recuperar sua senha e receber avisos da sua pelada.</p>
      <a href="${safeUrl}" style="display:inline-block;background:#b8ff28;color:#082039;text-decoration:none;font-weight:800;padding:15px 26px;border-radius:10px">Confirmar novo e-mail</a>
      <p style="margin:26px 0 0;font-size:12px;line-height:1.5;color:#9bb2c8">Este link expira em 1 hora. Se não foi você, ignore este e-mail.</p>
    </div>
  </div></body></html>`;
}

async function sendConfirmationEmail(to: string, actionUrl: string) {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 12_000);
  const response = await fetch('https://api.brevo.com/v3/smtp/email', {
    method: 'POST',
    signal: controller.signal,
    headers: { accept: 'application/json', 'content-type': 'application/json', 'api-key': brevoApiKey },
    body: JSON.stringify({
      sender: { name: 'Pelada Manager', email: 'contato@exemplo.com' },
      to: [{ email: to }],
      subject: 'Confirme seu novo e-mail — Pelada Manager',
      htmlContent: migrationEmailHtml(actionUrl),
    }),
  });
  clearTimeout(timeout);
  if (!response.ok) {
    // Brevo's response identifies configuration errors (for example an invalid
    // API key) without ever containing our credentials. Keep it short so Edge
    // Function logs stay useful and do not retain the recipient's payload.
    const detail = (await response.text()).slice(0, 500);
    const error = new Error(`Brevo rejected legacy-email confirmation: HTTP ${response.status}; ${detail}`);
    console.error(error.message);
    await reportError('legacy-email-migration.brevo', error);
    throw new Error(`brevo_send_failed_${response.status}`);
  }
}

/** Página de confirmação. O clique no link NÃO troca o e-mail: a troca é feita
 *  pelo POST deste formulário.
 *
 *  Motivo: antivírus corporativo, prefetch do cliente de e-mail e scanner de
 *  link "clicam" sozinhos no link do e-mail. Concluindo a migração no GET, uma
 *  varredura automática trocava o endereço da conta sem o titular ver tela
 *  nenhuma — e queimava o token, então uma troca indevida (ou induzida por
 *  phishing para o endereço errado) não tinha mais como ser abortada.
 *  Robô não aperta botão; pessoa aperta. */
function paginaDeConfirmacao(token: string, emailNovo: string): Response {
  const tokenSeguro = token.replace(/[^a-f0-9]/gi, '');
  const emailSeguro = emailNovo.replace(/[<>&"']/g, '');
  const html = `<!doctype html>
<html lang="pt-BR"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex, nofollow">
<title>Confirmar novo e-mail</title>
<style>
  body { margin:0; min-height:100vh; display:flex; align-items:center; justify-content:center;
         background:#0f1115; color:#f2f4f8; font-family:system-ui, -apple-system, sans-serif; padding:24px; }
  .card { max-width:420px; width:100%; background:#171a21; border:1px solid #262b36; border-radius:16px; padding:28px; }
  h1 { font-size:20px; margin:0 0 12px; }
  p { font-size:14px; line-height:1.5; color:#b9c0cc; margin:0 0 20px; }
  strong { color:#f2f4f8; }
  button { width:100%; border:0; border-radius:12px; padding:14px 16px; font-size:15px; font-weight:700;
           background:#39d353; color:#0f1115; cursor:pointer; }
</style></head>
<body><div class="card">
  <h1>Confirmar seu novo e-mail</h1>
  <p>Você pediu para passar a entrar no Pelada Manager com <strong>${emailSeguro}</strong>.
     A troca só acontece quando você tocar no botão abaixo.</p>
  <form method="post">
    <input type="hidden" name="token" value="${tokenSeguro}">
    <button type="submit">Confirmar meu e-mail</button>
  </form>
</div></body></html>`;
  return new Response(html, { status: 200, headers: { 'Content-Type': 'text/html; charset=utf-8' } });
}

/** Lê a migração pendente do token, se ela ainda valer. */
async function migracaoDoToken(token: string) {
  const tokenHash = await hashToken(token);
  const { data } = await supabaseAdmin
    .from('legacy_email_migrations')
    .select('user_id,pending_email,confirmation_expires_at,redirect_to,status')
    .eq('confirmation_token_hash', tokenHash)
    .neq('status', 'completed')
    .maybeSingle();
  if (!data?.pending_email || !data.confirmation_expires_at || new Date(data.confirmation_expires_at) <= new Date()) {
    return null;
  }
  return data;
}

/** GET: só MOSTRA a página. Nada é alterado aqui. */
async function handleCallback(url: URL) {
  const token = url.searchParams.get('token');
  if (!token || !/^[a-f0-9]{64}$/i.test(token)) return new Response('Link inválido.', { status: 400 });

  const migracao = await migracaoDoToken(token);
  if (!migracao) {
    return new Response('Este link expirou. Abra o app e solicite um novo.', { status: 410 });
  }
  return paginaDeConfirmacao(token, migracao.pending_email);
}

/** POST do formulário: é AQUI que a troca acontece. */
async function handleConfirmacao(token: string) {
  if (!/^[a-f0-9]{64}$/i.test(token)) return new Response('Link inválido.', { status: 400 });

  const migration = await migracaoDoToken(token);
  if (!migration) {
    return new Response('Este link expirou. Abra o app e solicite um novo.', { status: 410 });
  }

  const { error: updateUserError } = await supabaseAdmin.auth.admin.updateUserById(migration.user_id, {
    email: migration.pending_email,
    email_confirm: true,
  });
  if (updateUserError) return new Response('Não foi possível confirmar este e-mail. Tente novamente pelo app.', { status: 500 });

  await supabaseAdmin.from('legacy_email_migrations').update({
    status: 'completed',
    completed_at: new Date().toISOString(),
    confirmation_token_hash: null,
    confirmation_expires_at: null,
    updated_at: new Date().toISOString(),
  }).eq('user_id', migration.user_id);

  const redirectTo = migration.redirect_to === nativeRedirect || migration.redirect_to === nativeRedirectWithPath
    ? migration.redirect_to
    : webRedirect;
  const separator = redirectTo.includes('?') ? '&' : '?';
  return Response.redirect(`${redirectTo}${separator}email_migrated=1`, 302);
}

async function handleRequest(req: Request) {
  const authHeader = req.headers.get('Authorization') ?? '';
  const supabaseUser = createClient(supabaseUrl, anonKey, {
    global: { headers: { Authorization: authHeader } },
    auth: { autoRefreshToken: false, persistSession: false, detectSessionInUrl: false },
  });
  const { data: { user }, error: userError } = await supabaseUser.auth.getUser();
  if (userError || !user?.email) return requestError('unauthorized');

  let body: { email?: unknown; redirectTo?: unknown };
  try {
    body = await req.json();
  } catch {
    return requestError('invalid_body');
  }
  const newEmail = typeof body.email === 'string' ? body.email.trim().toLowerCase() : '';
  const redirectTo = body.redirectTo;
  if (!emailPattern.test(newEmail) || !isAllowedRedirect(redirectTo)) return requestError('invalid_request');
  // A legacy account's original email can be real (just never confirmed,
  // since confirmation wasn't required yet when it was created) — typing
  // that same address back is a legitimate "confirm what I already have",
  // not a no-op to reject. Only the taken-by-someone-else check below still
  // applies, now excluding this user's own row.
  const { data: emailTaken, error: emailCheckError } = await supabaseAdmin.rpc('email_already_registered', {
    p_email: newEmail,
    p_exclude_user_id: user.id,
  });
  if (emailCheckError) return requestError('email_check_failed');
  if (emailTaken) return requestError('email_taken');

  const { data: migration } = await supabaseAdmin
    .from('legacy_email_migrations')
    .select('status,last_requested_at,request_window_started_at,request_count_in_window')
    .eq('user_id', user.id)
    .maybeSingle();
  if (!migration) return requestError('not_legacy');
  if (migration.status === 'completed') return requestError('already_completed');

  const now = new Date();
  if (migration.last_requested_at && now.getTime() - new Date(migration.last_requested_at).getTime() < 60_000) {
    return requestError('rate_limited');
  }
  const withinDay = migration.request_window_started_at && now.getTime() - new Date(migration.request_window_started_at).getTime() < 86_400_000;
  const requestCount = withinDay ? migration.request_count_in_window : 0;
  if (requestCount >= 5) return requestError('daily_limit');

  const token = makeToken();
  const tokenHash = await hashToken(token);
  const confirmationExpiresAt = new Date(now.getTime() + 60 * 60 * 1000).toISOString();
  const callbackUrl = `${supabaseUrl}/functions/v1/legacy-email-migration?token=${token}`;

  try {
    await sendConfirmationEmail(newEmail, callbackUrl);
  } catch (error) {
    return requestError(error instanceof Error ? error.message : 'email_unavailable');
  }

  const { error: saveError } = await supabaseAdmin.from('legacy_email_migrations').update({
    status: 'confirmation_sent',
    pending_email: newEmail,
    confirmation_token_hash: tokenHash,
    confirmation_expires_at: confirmationExpiresAt,
    redirect_to: redirectTo,
    last_requested_at: now.toISOString(),
    request_window_started_at: withinDay ? migration.request_window_started_at : now.toISOString(),
    request_count_in_window: requestCount + 1,
    updated_at: now.toISOString(),
  }).eq('user_id', user.id);
  if (saveError) {
    console.error(`Legacy email migration state update failed: ${saveError.code ?? 'unknown'}`);
    await reportError('legacy-email-migration.save-state', saveError, user.id);
    return requestError('state_unavailable');
  }

  console.log('Legacy email migration confirmation sent');
  return json({ ok: true });
}

Deno.serve(async (req) => {
  try {
    if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders });
    if (req.method === 'GET') return handleCallback(new URL(req.url));
    if (req.method === 'POST') {
      // Duas coisas diferentes chegam por POST: o formulário da página de
      // confirmação (form-urlencoded, sem sessão) e o pedido de migração vindo
      // do app (JSON, autenticado).
      const tipo = req.headers.get('content-type') ?? '';
      if (tipo.includes('application/x-www-form-urlencoded')) {
        const form = await req.formData();
        return handleConfirmacao(String(form.get('token') ?? ''));
      }
      return handleRequest(req);
    }
    return new Response('Method not allowed', { status: 405, headers: corsHeaders });
  } catch (error) {
    console.error('Unexpected legacy email migration error:', error);
    await reportError('legacy-email-migration.unexpected', error);
    return requestError('internal_error');
  }
});
