const { test } = require('node:test');
const assert = require('node:assert/strict');
const { getClientIp, rateLimit } = require('../../src/lib/security/rate-limit.ts');

test('untrusted forwarding headers cannot select an unlimited number of client identities', () => {
  const first = new Request('http://localhost/api/chat', { headers: { 'x-forwarded-for': '198.51.100.1' } });
  const second = new Request('http://localhost/api/chat', { headers: { 'x-forwarded-for': '198.51.100.2' } });
  assert.equal(getClientIp(first), getClientIp(second));
});

test('limiter returns HTTP retry metadata and denies request 3 after limit 2', () => {
  const { getRateLimitHeaders } = require('../../src/lib/security/rate-limit.ts');
  const options = { key: `test-${crypto.randomUUID()}`, limit: 2, windowMs: 60_000 };
  assert.equal(rateLimit(options).allowed, true);
  assert.equal(rateLimit(options).allowed, true);
  const denied = rateLimit(options);
  assert.equal(denied.allowed, false);
  assert.ok(Number(getRateLimitHeaders(denied)['Retry-After']) > 0);
});
