// Supabase Edge Function: Inbound Email-to-Save Webhook
// Supports Resend, Postmark, Mailgun, or generic JSON webhook payloads.
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';

Deno.serve(async (req) => {
  if (req.method !== 'POST') {
    return new Response('Method Not Allowed', { status: 405 });
  }

  const webhookSecret = Deno.env.get('QUICKSAVE_EMAIL_WEBHOOK_SECRET');
  if (webhookSecret) {
    const provided = req.headers.get('x-quicksave-webhook-secret');
    if (provided !== webhookSecret) {
      return new Response('Unauthorized', { status: 401 });
    }
  }

  const supabase = createClient(
    Deno.env.get('SUPABASE_URL')!,
    Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!,
  );

  const payload = await req.json();
  const toAddress = String(payload.to || payload.recipient || '').trim().toLowerCase();
  const fromEmail = String(payload.from || payload.sender || 'unknown@sender').trim();
  const subject = String(payload.subject || 'Email Clip').trim();
  const body = String(payload.text || payload.html || '').trim();

  if (!toAddress || !body) {
    return new Response(JSON.stringify({ error: 'Missing recipient or body' }), { status: 400 });
  }

  const { data: profile } = await supabase
    .from('profiles')
    .select('id')
    .ilike('email_alias', toAddress)
    .single();

  if (!profile) {
    return new Response(JSON.stringify({ error: 'Recipient inbox not found' }), { status: 404 });
  }

  const urlMatch = body.match(/https?:\/\/[^\s<>"]+/i);
  const url = urlMatch ? urlMatch[0] : null;
  let domain: string | null = null;
  if (url) {
    try {
      domain = new URL(url).hostname.replace(/^www\./, '');
    } catch {
      domain = null;
    }
  }
  const id = crypto.randomUUID();
  const now = new Date().toISOString();

  await supabase.from('saved_items').insert({
    id,
    user_id: profile.id,
    title: subject,
    content: body,
    url,
    domain,
    type: url ? 'link' : 'note',
    language: null,
    tags: ['email'],
    content_hash: id,
    source: 'email',
    created_at: now,
    updated_at: now,
  });

  await supabase.from('email_logs').insert({
    id: crypto.randomUUID(),
    user_id: profile.id,
    from_email: fromEmail,
    subject,
    item_id: id,
    received_at: now,
  });

  return new Response(JSON.stringify({ saved: true, itemId: id }), {
    headers: { 'Content-Type': 'application/json' },
  });
});
