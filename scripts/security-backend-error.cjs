// Uses the real Supabase gateway with a deliberately invalid credential in one local child process.
// No service is mocked and no project credentials/files are modified.
const assert = require('node:assert/strict');
const { spawn } = require('node:child_process');
require('@next/env').loadEnvConfig(process.cwd(), true, { info() {}, error() {} });
const base = 'http://127.0.0.1:3101';
const child = spawn(process.execPath, [require.resolve('next/dist/bin/next'), 'start', '--hostname', '127.0.0.1', '--port', '3101'], {
  env: { ...process.env, SUPABASE_SERVICE_ROLE_KEY: 'security-audit-invalid-credential', NEXT_TELEMETRY_DISABLED: '1' },
  stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true,
});
(async () => {
  await new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('Local error-test server did not become ready.')), 30000);
    child.stdout.on('data', chunk => { if (chunk.toString().includes('Ready')) { clearTimeout(timer); resolve(); } });
    child.stderr.on('data', () => {});
    child.on('exit', code => { clearTimeout(timer); reject(new Error(`Local child exited: ${code}`)); });
  });
  const response = await fetch(`${base}/api/contact`, {
    method: 'POST', headers: { 'Content-Type': 'application/json', Origin: base },
    body: JSON.stringify({ name: 'Security Audit', email: 'audit@example.invalid', subject: 'Invalid credential negative test', message: 'Authorized negative test. Database gateway must reject this credential.', company: '', formStartedAt: Date.now() - 5000 }),
    signal: AbortSignal.timeout(15000),
  });
  const body = await response.json();
  console.log(JSON.stringify({ check: 'real-backend-rejection-is-redacted', status: response.status, publicMessage: body.error }));
  assert.equal(response.status, 503);
  assert.equal(body.error, 'Pesan belum dapat disimpan. Coba lagi nanti.');
})().catch(error => { console.error(error.name + ': ' + error.message); process.exitCode = 1; }).finally(() => child.kill());
