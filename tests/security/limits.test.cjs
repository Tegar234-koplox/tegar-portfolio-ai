const { test } = require('node:test');
const assert = require('node:assert/strict');
const { rateLimit, getClientIp } = require('../../src/lib/security/rate-limit.ts');
const { acquireChatSlot } = require('../../src/lib/security/concurrency.ts');
const { hashClientIp } = require('../../src/lib/security/metadata.ts');

test('limiter fails closed for new keys at capacity and preserves active counters', () => {
  let allowed = 0;
  for (let i = 0; i < 5001; i++) if (rateLimit({ key: `capacity:${i}`, limit: 2, windowMs: 60000 }).allowed) allowed++;
  assert.equal(allowed, 5000);
  assert.equal(rateLimit({ key: 'capacity:0', limit: 2, windowMs: 60000 }).allowed, true);
  assert.equal(rateLimit({ key: 'capacity:0', limit: 2, windowMs: 60000 }).allowed, false);
  assert.equal(rateLimit({ key: 'overflow', limit: 2, windowMs: 60000 }).allowed, false);
});
test('trusted proxy IP validates syntax and canonicalizes IPv6; unconfigured headers are ignored', () => {
  const original = process.env.TRUSTED_PROXY_IP_HEADER;
  const vercel = process.env.VERCEL;
  delete process.env.VERCEL;
  try {
    process.env.TRUSTED_PROXY_IP_HEADER = 'x-audit-client-ip';
    const ip = value => getClientIp(new Request('http://localhost', { headers: { 'x-audit-client-ip': value } }));
    assert.equal(ip('::1'), ip('0:0:0:0:0:0:0:1'));
    assert.equal(ip('198.51.100.1'), '198.51.100.1');
    assert.equal(ip('198.51.100.1, 198.51.100.2'), 'unknown');
    assert.equal(ip('not-an-ip'), 'unknown');
    assert.equal(ip('fe80::1%eth0'), 'unknown');
    delete process.env.TRUSTED_PROXY_IP_HEADER;
    assert.equal(getClientIp(new Request('http://localhost', { headers: { 'x-real-ip': '198.51.100.9' } })), 'unknown');
  } finally {
    if (original === undefined) delete process.env.TRUSTED_PROXY_IP_HEADER; else process.env.TRUSTED_PROXY_IP_HEADER = original;
    if (vercel === undefined) delete process.env.VERCEL; else process.env.VERCEL = vercel;
  }
});
test('four active chat requests exhaust slots, release is idempotent and ordinary work resumes', () => {
  const releases = Array.from({ length: 4 }, () => acquireChatSlot());
  assert.ok(releases.every(Boolean));
  assert.equal(acquireChatSlot(), null);
  releases[0](); releases[0]();
  const next = acquireChatSlot(); assert.ok(next);
  assert.equal(acquireChatSlot(), null);
  next(); releases.slice(1).forEach(release => release());
});
test('optional IP hash has no predictable fallback and uses a secret HMAC', () => {
  const original = process.env.ANALYTICS_SALT;
  try {
    delete process.env.ANALYTICS_SALT;
    assert.equal(hashClientIp('198.51.100.1'), null);
    process.env.ANALYTICS_SALT = 'security-test-only-'.repeat(3);
    assert.match(hashClientIp('198.51.100.1'), /^[a-f0-9]{64}$/);
    assert.notEqual(hashClientIp('198.51.100.1'), hashClientIp('198.51.100.2'));
    assert.equal(hashClientIp('unknown'), null);
  } finally { if (original === undefined) delete process.env.ANALYTICS_SALT; else process.env.ANALYTICS_SALT = original; }
});
