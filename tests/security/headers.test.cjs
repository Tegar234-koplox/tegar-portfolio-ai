const { test } = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { pathToFileURL } = require('node:url');

test('production browser policy prevents framing, MIME sniffing and sensitive caching', async () => {
  const original = process.env.NODE_ENV;
  process.env.NODE_ENV = 'production';
  try {
    const { default: config } = await import(pathToFileURL(path.resolve('next.config.mjs')).href + '?security-production');
    const rules = await config.headers();
    const headers = Object.fromEntries(rules.find(rule => rule.source === '/:path*').headers.map(item => [item.key, item.value]));
    assert.equal(headers['X-Frame-Options'], 'DENY');
    assert.equal(headers['X-Content-Type-Options'], 'nosniff');
    assert.match(headers['Content-Security-Policy'], /frame-ancestors 'none'/);
    assert.doesNotMatch(headers['Content-Security-Policy'], /unsafe-eval/);
    assert.ok(headers['Strict-Transport-Security']);
    assert.equal(config.poweredByHeader, false);
    assert.match(rules.find(rule => rule.source === '/admin/:path*').headers[0].value, /no-store/);
    assert.ok(config.images.remotePatterns.every(pattern => !pattern.hostname.includes('*') && pattern.pathname.includes('/portfolio-assets/')));
  } finally { if (original === undefined) delete process.env.NODE_ENV; else process.env.NODE_ENV = original; }
});
