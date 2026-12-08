// Redacted source/history/bundle checks. Never prints secret values or matching source lines.
const fs = require('node:fs');
const path = require('node:path');
const { execFileSync } = require('node:child_process');
require('@next/env').loadEnvConfig(process.cwd(), true, { info() {}, error() {} });
const credentialPatterns = [
  /sk-(?:proj-)?[a-zA-Z0-9_-]{24,}/g,
  /(?:ghp_|github_pat_)[a-zA-Z0-9_]{30,}/g,
  /-----BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY-----/g,
  /AKIA[A-Z0-9]{16}/g,
  /sb_secret_[a-zA-Z0-9_-]{24,}/g,
  /\bre_[a-zA-Z0-9_-]{24,}/g,
];
const privateNames = ['OPENAI_API_KEY', 'RESEND_API_KEY', 'SUPABASE_SERVICE_ROLE_KEY', 'ANALYTICS_SALT'];
const privateValues = privateNames.map(name => [name, process.env[name]]).filter(([, value]) => value && value.length >= 16);
const files = execFileSync('git', ['ls-files', '-z', '--cached', '--others', '--exclude-standard'], { encoding: 'utf8' }).split('\0').filter(Boolean);
const findings = [];
function hasPrivilegedJwt(text) {
  return [...text.matchAll(/eyJ[a-zA-Z0-9_-]{8,}\.[a-zA-Z0-9_-]{8,}\.[a-zA-Z0-9_-]{8,}/g)].some(([token]) => {
    try { return JSON.parse(Buffer.from(token.split('.')[1], 'base64url').toString()).role === 'service_role'; }
    catch { return false; }
  });
}
let reviewed = 0;
for (const file of files) {
  if (!/\.(?:[cm]?js|tsx?|json|sql|md|patch|env|example)$/.test(file)) continue;
  const text = fs.readFileSync(file, 'utf8'); reviewed++;
  if (hasPrivilegedJwt(text)) findings.push({ file, type: 'privileged-supabase-jwt' });
  for (let i = 0; i < credentialPatterns.length; i++) {
    credentialPatterns[i].lastIndex = 0;
    if (credentialPatterns[i].test(text)) findings.push({ file, type: `credential-pattern-${i}` });
  }
  for (const [name, value] of privateValues) if (text.includes(value)) findings.push({ file, type: `configured-private-value:${name}` });
}
const history = execFileSync('git', ['log', '--all', '-p', '--format=%H', '--', '*.ts', '*.tsx', '*.js', '*.mjs', '*.json', '*.sql', '*.md', '*.env*', '.env*'], { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
if (hasPrivilegedJwt(history)) findings.push({ file: 'reachable-git-history', type: 'privileged-supabase-jwt' });
for (let i = 0; i < credentialPatterns.length; i++) {
  credentialPatterns[i].lastIndex = 0;
  if (credentialPatterns[i].test(history)) findings.push({ file: 'reachable-git-history', type: `credential-pattern-${i}` });
}
for (const [name, value] of privateValues) if (history.includes(value)) findings.push({ file: 'reachable-git-history', type: `configured-private-value:${name}` });
let bundles = 0;
function scanBundles(folder) {
  if (!fs.existsSync(folder)) return;
  for (const file of fs.readdirSync(folder, { withFileTypes: true })) {
    const filename = path.join(folder, file.name);
    if (file.isDirectory()) scanBundles(filename);
    else if (file.name.endsWith('.js')) {
      bundles++;
      const text = fs.readFileSync(filename, 'utf8');
      for (const [name, value] of privateValues) if (text.includes(value)) findings.push({ file: filename, type: `browser-private-value:${name}` });
    }
  }
}
scanBundles('.next/static');
const lock = require('../package-lock.json');
const badIntegrity = Object.entries(lock.packages).filter(([name, pkg]) => name && (!pkg.integrity || !pkg.resolved?.startsWith('https://registry.npmjs.org/'))).map(([name]) => name);
console.log(JSON.stringify({ reviewedTextFiles: reviewed, reachableHistoryBytes: Buffer.byteLength(history), browserBundles: bundles, findings, lockEntriesWithoutRegistryIntegrity: badIntegrity }, null, 2));
if (findings.length || badIntegrity.length) process.exitCode = 1;
