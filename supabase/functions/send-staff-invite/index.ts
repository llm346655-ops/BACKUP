/**
 * supabase/functions/send-staff-invite/index.ts
 *
 * Sends staff check-in invite email via Resend.
 * The magic link URL is ALWAYS derived from the staffAppBaseUrl field
 * supplied by the frontend (window.location.origin). This ensures the link
 * matches whatever domain the app is running on (localhost, staging, production).
 *
 * REQUIRED SECRETS (set via `supabase secrets set`):
 *   resend_api_key          — Resend API key
 *   STAFF_LINK_HMAC_SECRET  — HMAC signing secret for magic link tokens
 *
 * OPTIONAL SECRETS:
 *   resend_from_email       — Verified sender (default: onboarding@resend.dev)
 *   resend_to_override      — Redirect all emails to this address (testing)
 *
 * Deploy: supabase functions deploy send-staff-invite
 */

import { serve } from 'https://deno.land/std@0.168.0/http/server.ts';

const CORS_HEADERS: Record<string, string> = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type, Authorization, apikey',
};

function htmlEscape(str: string): string {
  return str.replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;').replace(/'/g,'&#39;');
}

async function signToken(token: string): Promise<string> {
  const secret = Deno.env.get('STAFF_LINK_HMAC_SECRET') ?? 'hash123';
  const enc = new TextEncoder();
  const key = await crypto.subtle.importKey('raw', enc.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const sig = await crypto.subtle.sign('HMAC', key, enc.encode(token));
  const hex = Array.from(new Uint8Array(sig)).map(b => b.toString(16).padStart(2, '0')).join('');
  return `${token}.${hex}`;
}

function buildEmailHtml(name: string, gate: string, magicLink: string): string {
  const n = htmlEscape(name), g = htmlEscape(gate);
  return `<!DOCTYPE html><html><head><meta charset="UTF-8"/></head><body style="margin:0;padding:0;background:#f4f4f7;font-family:-apple-system,sans-serif;"><table width="100%" cellspacing="0" cellpadding="0"><tr><td align="center" style="padding:40px 16px;"><table width="100%" style="max-width:520px;background:#fff;border-radius:12px;overflow:hidden;box-shadow:0 2px 12px rgba(0,0,0,.08);"><tr><td style="background:#7E57C2;padding:28px 32px;"><p style="margin:0;font-size:13px;font-weight:700;letter-spacing:.1em;text-transform:uppercase;color:rgba(255,255,255,.7);">ExplaraX Check-In</p><h1 style="margin:6px 0 0;font-size:22px;font-weight:800;color:#fff;">You're invited to staff an event</h1></td></tr><tr><td style="padding:32px;"><p style="margin:0 0 20px;font-size:15px;color:#3B3535;">Hi <strong>${n}</strong>,</p><p style="margin:0 0 20px;font-size:15px;color:#3B3535;">Your gate assignment is:</p><table cellspacing="0" cellpadding="0" style="margin:0 0 28px;"><tr><td style="background:#EDE9F8;border-radius:8px;padding:10px 20px;"><span style="font-size:16px;font-weight:700;color:#7E57C2;">${g}</span></td></tr></table><p style="margin:0 0 8px;font-size:15px;color:#3B3535;">Tap below to open the check-in scanner:</p><table cellspacing="0" cellpadding="0" style="margin:28px 0;"><tr><td style="border-radius:10px;background:#7E57C2;"><a href="${magicLink}" style="display:inline-block;padding:14px 32px;font-size:15px;font-weight:700;color:#fff;text-decoration:none;">Open Check-In Scanner &rarr;</a></td></tr></table><p style="font-size:12px;color:#888;">Or copy: <a href="${magicLink}" style="color:#7E57C2;word-break:break-all;">${magicLink}</a></p></td></tr><tr><td style="background:#f9f9fb;padding:16px 32px;border-top:1px solid #eee;"><p style="margin:0;font-size:11px;color:#bbb;text-align:center;">&copy; ExplaraX</p></td></tr></table></td></tr></table></body></html>`;
}

serve(async (req: Request): Promise<Response> => {
  if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: CORS_HEADERS });
  if (req.method !== 'POST') return new Response(JSON.stringify({ error: 'Method not allowed.' }), { status: 405, headers: { ...CORS_HEADERS, 'Content-Type': 'application/json' } });

  let body: { name?: unknown; email?: unknown; gate?: unknown; inviteToken?: unknown; staffAppBaseUrl?: unknown };
  try { body = await req.json(); }
  catch { return new Response(JSON.stringify({ error: 'Invalid JSON.' }), { status: 400, headers: { ...CORS_HEADERS, 'Content-Type': 'application/json' } }); }

  const { name, email, gate, inviteToken, staffAppBaseUrl } = body;
  if (typeof name !== 'string' || !name.trim() || typeof email !== 'string' || !email.trim() || typeof gate !== 'string' || !gate.trim() || typeof inviteToken !== 'string' || !inviteToken.trim()) {
    return new Response(JSON.stringify({ error: 'Missing required fields: name, email, gate, inviteToken' }), { status: 400, headers: { ...CORS_HEADERS, 'Content-Type': 'application/json' } });
  }

  // Read API key — supports both lowercase (Supabase convention) and uppercase
  const resendApiKey = Deno.env.get('resend_api_key') ?? Deno.env.get('RESEND_API_KEY');
  if (!resendApiKey) {
    return new Response(JSON.stringify({ error: 'Email not configured. Set resend_api_key secret.' }), { status: 500, headers: { ...CORS_HEADERS, 'Content-Type': 'application/json' } });
  }

  // ── Magic link URL: use the caller-supplied staffAppBaseUrl ──────────────
  // The frontend sends window.location.origin + '/staff'.
  // STAFF_APP_BASE_URL is the deployment fallback if frontend doesn't provide it.
  const baseUrl = (typeof staffAppBaseUrl === 'string' && /^https?:\/\//.test(staffAppBaseUrl))
    ? staffAppBaseUrl.replace(/\/$/, '')
    : Deno.env.get('STAFF_APP_BASE_URL');

  if (!baseUrl) {
    return new Response(JSON.stringify({ error: 'Missing staffAppBaseUrl and STAFF_APP_BASE_URL.' }), { status: 400, headers: { ...CORS_HEADERS, 'Content-Type': 'application/json' } });
  }

  // Sign the token with HMAC
  const signedToken = await signToken(inviteToken as string);
  const magicLink = `${baseUrl}?token=${encodeURIComponent(signedToken)}`;

  // Configurable recipient and sender
  const toOverride = Deno.env.get('resend_to_override');
  const toAddress = toOverride ? toOverride.trim() : (email as string).trim();
  const fromEmail = Deno.env.get('resend_from_email') ?? 'ExplaraX Check-In <onboarding@resend.dev>';

  let resendRes: Response;
  try {
    resendRes = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: { 'Authorization': `Bearer ${resendApiKey}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ from: fromEmail, to: [toAddress], subject: "You've been invited to staff an event!", html: buildEmailHtml((name as string).trim(), (gate as string).trim(), magicLink) }),
    });
  } catch (e) {
    return new Response(JSON.stringify({ error: `Email service unreachable: ${(e as Error).message}` }), { status: 502, headers: { ...CORS_HEADERS, 'Content-Type': 'application/json' } });
  }

  const resendData = await resendRes.json();
  if (!resendRes.ok) {
    const msg = resendData?.message ?? resendData?.error ?? JSON.stringify(resendData);
    console.error('send-staff-invite: Resend rejected —', resendRes.status, msg);
    return new Response(JSON.stringify({ error: msg, detail: resendData }), { status: 400, headers: { ...CORS_HEADERS, 'Content-Type': 'application/json' } });
  }

  return new Response(JSON.stringify(resendData), { status: 200, headers: { ...CORS_HEADERS, 'Content-Type': 'application/json' } });
});
