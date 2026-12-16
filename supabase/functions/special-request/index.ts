// Saves a customer's special request, then emails the venue about it.
// Self-contained (no shared imports) so it can also be deployed from the Supabase dashboard editor.
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';

const VENUE = 'bookings@nigamsturf.com'; // alerts are sent from, and to, this mailbox
const headers = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type', 'Content-Type': 'application/json' };
const reply = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers });
const safe = (value: unknown) => String(value ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]!));
const oneLine = (value: string) => value.replace(/\s+/g, ' ').trim();

async function alertVenue(r: { name: string; mobile: string; date: string; message: string; email: string }) {
  const key = Deno.env.get('BREVO_API_KEY');
  if (!key) throw Error('BREVO_API_KEY is not set');
  const row = (label: string, value: string) => `<tr><td style="padding:6px 16px 6px 0;color:#6a7667">${label}</td><td style="padding:6px 0"><strong>${value}</strong></td></tr>`;
  const html = `<div style="font-family:Arial,sans-serif;color:#173e2b;max-width:620px;margin:auto"><h1 style="font-size:22px">New special request</h1><p style="background:#edf2e5;border-radius:8px;padding:16px;white-space:pre-wrap;line-height:1.6">${safe(r.message)}</p><table style="border-collapse:collapse">${row('Name', safe(r.name))}${row('Mobile', `<a href="tel:+91${safe(r.mobile)}">+91 ${safe(r.mobile)}</a>`)}${r.email ? row('Email', safe(r.email)) : ''}${row('Preferred date', safe(r.date || 'Not given'))}</table><p>The slot is not booked. Call the customer, then create the booking in the <a href="https://nigamsturf.com/login">owner dashboard</a> if you agree.</p></div>`;
  const response = await fetch('https://api.brevo.com/v3/smtp/email', {
    method: 'POST',
    headers: { 'api-key': key, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      sender: { name: "Nigam's Turf", email: VENUE },
      to: [{ email: VENUE }],
      ...(r.email ? { replyTo: { email: r.email, name: oneLine(r.name) } } : {}),
      subject: `Special request from ${oneLine(r.name)}${r.date ? ` for ${r.date}` : ''}`,
      htmlContent: html,
    }),
  });
  if (!response.ok) throw Error(`Email provider error: ${response.status} ${await response.text()}`);
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return reply({});
  try {
    if (req.method !== 'POST') return reply({ error: 'Method not allowed' }, 405);
    const authorization = req.headers.get('Authorization') || '';
    // Acts as the customer, so the database applies its own rules (sign-in, valid details, 5 a day).
    const db = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_ANON_KEY')!, { global: { headers: { Authorization: authorization } } });
    const { data } = await db.auth.getUser(authorization.replace(/^Bearer /, ''));
    if (!data.user) return reply({ error: 'Sign in required' }, 401);
    const b = await req.json();
    const r = {
      name: String(b.name ?? '').trim().slice(0, 100),
      mobile: String(b.mobile ?? ''),
      date: b.date ? String(b.date) : '',
      message: String(b.message ?? '').trim(),
      email: data.user.email || data.user.user_metadata?.email_contact || '',
    };
    const { error } = await db.rpc('submit_booking_request', { p_name: r.name, p_mobile: r.mobile, p_date: r.date || null, p_message: r.message });
    if (error) return reply({ error: error.message }, 400);
    // The request is saved and in the dashboard by now, so a failed email must not look like a failed request.
    let emailed = true;
    try {
      await alertVenue(r);
    } catch (e) {
      emailed = false;
      console.error('Special request email failed', e);
    }
    return reply({ ok: true, emailed });
  } catch (e) {
    return reply({ error: (e as Error).message }, 400);
  }
});
