import webpush from 'npm:web-push@3.6.7';
import { createClient } from 'jsr:@supabase/supabase-js@2';

const VAPID_PUBLIC_KEY = Deno.env.get('VAPID_PUBLIC_KEY')!;
const VAPID_PRIVATE_KEY = Deno.env.get('VAPID_PRIVATE_KEY')!;
const VAPID_SUBJECT = Deno.env.get('VAPID_SUBJECT') ?? 'mailto:contato@exemplo.com';

webpush.setVapidDetails(VAPID_SUBJECT, VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY);

const supabase = createClient(
  Deno.env.get('SUPABASE_URL')!,
  Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!
);

const SERVICE_ROLE_KEY = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;

// Plain `!==` short-circuits on the first mismatched byte, leaking a timing
// signal proportional to how many leading characters an attacker guessed
// right. Constant-time compare removes that signal (defense in depth — the
// key is a 200+ char JWT, not practically guessable byte-by-byte over a
// network, but the fix is free).
function timingSafeEqual(a: string, b: string): boolean {
  const aBytes = new TextEncoder().encode(a);
  const bBytes = new TextEncoder().encode(b);
  if (aBytes.length !== bBytes.length) return false;
  let diff = 0;
  for (let i = 0; i < aBytes.length; i++) diff |= aBytes[i] ^ bBytes[i];
  return diff === 0;
}

Deno.serve(async (req) => {
  try {
    // Supabase's default JWT verification only checks that the token is
    // validly signed — a normal end-user's auth token passes it just like
    // the service-role key does. This function is only ever meant to be
    // called server-side (notif_fire_push()'s pg_net.http_post, using the
    // service-role key from Vault), so require an exact match on that key
    // instead of trusting any authenticated caller with an arbitrary
    // user_id/title/body to push-spam or phish another user.
    const authHeader = req.headers.get('Authorization') ?? '';
    const token = authHeader.replace(/^Bearer\s+/i, '');
    if (!timingSafeEqual(token, SERVICE_ROLE_KEY)) {
      return new Response(JSON.stringify({ error: 'unauthorized' }), { status: 401 });
    }

    const { user_id, title, body } = await req.json();
    if (!user_id || !title) {
      return new Response(JSON.stringify({ error: 'user_id and title are required' }), { status: 400 });
    }

    const [{ data: subscriptions, error }, { data: expoTokens, error: expoError }] = await Promise.all([
      supabase.from('push_subscriptions').select('id, endpoint, p256dh, auth_key').eq('user_id', user_id),
      supabase.from('expo_push_tokens').select('id, token, channel_id').eq('user_id', user_id),
    ]);

    if (error) {
      return new Response(JSON.stringify({ error: error.message }), { status: 500 });
    }
    if (expoError) {
      return new Response(JSON.stringify({ error: expoError.message }), { status: 500 });
    }

    const payload = JSON.stringify({ title, body: body ?? '' });

    const webResults = await Promise.allSettled(
      (subscriptions ?? []).map((sub) =>
        webpush.sendNotification(
          { endpoint: sub.endpoint, keys: { p256dh: sub.p256dh, auth: sub.auth_key } },
          payload
        ).catch(async (err: { statusCode?: number }) => {
          if (err?.statusCode === 404 || err?.statusCode === 410) {
            await supabase.from('push_subscriptions').delete().eq('id', sub.id);
          }
          throw err;
        })
      )
    );

    // Native (Android/iOS standalone build) devices register an Expo push
    // token instead of a Web Push subscription — sent through Expo's push
    // service, which fans it out to FCM/APNs on our behalf.
    let expoSent = 0;
    if (expoTokens && expoTokens.length > 0) {
      const expoResponse = await fetch('https://exp.host/--/api/v2/push/send', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
        body: JSON.stringify(
          expoTokens.map((t) => ({
            to: t.token,
            title,
            body: body ?? '',
            // All pelada updates are time-sensitive to participants. Android
            // receives them immediately even while idle; the channel controls
            // the user's vibration preference.
            priority: 'high',
            ...(t.channel_id ? { channelId: t.channel_id } : {}),
          }))
        ),
      });
      const expoResult = await expoResponse.json().catch(() => null);
      const tickets: Array<{ status: string; details?: { error?: string } }> = expoResult?.data ?? [];
      const deadTokenIds = expoTokens
        .filter((_, i) => tickets[i]?.status === 'error' && tickets[i]?.details?.error === 'DeviceNotRegistered')
        .map((t) => t.id);
      if (deadTokenIds.length > 0) {
        await supabase.from('expo_push_tokens').delete().in('id', deadTokenIds);
      }
      expoSent = expoTokens.length;
    }

    return new Response(JSON.stringify({ sent: webResults.length + expoSent }), {
      headers: { 'Content-Type': 'application/json' },
    });
  } catch (e) {
    return new Response(JSON.stringify({ error: e instanceof Error ? e.message : 'unknown error' }), {
      status: 500,
    });
  }
});
