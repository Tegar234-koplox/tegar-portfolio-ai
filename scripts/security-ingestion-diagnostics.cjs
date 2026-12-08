// Read-only by default. --write adds one marked contact diagnostic without sending email.
// Only provider error codes/messages are shown, with secrets redacted.
require('@next/env').loadEnvConfig(process.cwd(), true, { info() {}, error() {} });
const { createClient } = require('@supabase/supabase-js');
const marker = process.argv[2];
if (!/^security-audit-[a-f0-9-]{36}$/.test(marker || '')) throw new Error('An exact audit marker is required.');
const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
if (!key || key === process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY) throw new Error('A distinct server key is required.');
function redact(value) {
  let text = String(value || '');
  for (const [name, secret] of Object.entries(process.env)) if (/KEY|TOKEN|PASSWORD|SALT/.test(name) && secret && secret.length > 8) text = text.split(secret).join('[redacted]');
  return text.slice(0, 400);
}
const client = createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false }, global: { fetch: (input, init) => fetch(input, { ...init, signal: AbortSignal.timeout(10000) }) } });
(async () => {
  for (const [table, columns, field] of [
    ['contacts', 'id,name,email,subject,message,spam_score,spam_reasons,user_agent,ip_hash', 'subject'],
    ['chat_logs', 'id,user_message,ai_response,estimated_price_min,estimated_price_max,complexity_level,project_type,detected_features,multiplier_total,user_agent,ip_hash', 'user_message'],
    ['page_views', 'id,path,referrer,session_id,screen,user_agent,ip_hash', 'session_id'],
  ]) {
    const query = client.from(table).select(columns);
    const { data, error, status } = await (table === 'chat_logs' ? query.like(field, `${marker}:%`) : query.eq(field, marker)).limit(1);
    console.log(JSON.stringify({ table, status, matchedRows: data?.length ?? null, errorCode: error?.code ?? null, error: error ? redact(error.message) : null }));
  }
  if (process.argv.includes('--write')) {
    const { error, status } = await client.from('contacts').insert({
      name: 'Security Audit', email: 'security-audit@example.invalid', subject: `${marker}-diagnostic`,
      message: 'Authorized bounded diagnostic of the real ingestion path.', spam_score: 0, spam_reasons: [], user_agent: 'node', ip_hash: null,
    });
    console.log(JSON.stringify({ check: 'server-ingestion-write-diagnostic', status, errorCode: error?.code ?? null, error: error ? redact(error.message) : null }));
  }
})().catch(error => { console.error(JSON.stringify({ error: redact(error.message), causeCode: error.cause?.code })); process.exitCode = 1; });
