const { test } = require('node:test');
const assert = require('node:assert/strict');
const { readJsonBody, RequestError } = require('../../src/lib/security/request.ts');
const { chatRequestSchema, contactRequestSchema } = require('../../src/lib/pricing/schema.ts');
const request = (body, headers = {}) => new Request('http://localhost/api/chat', {
  method: 'POST', headers: { 'content-type': 'application/json', ...headers }, body,
});
const rejected = status => error => error instanceof RequestError && error.status === status;

test('bounded JSON permits legitimate Unicode and exactly the byte boundary', async () => {
  const body = JSON.stringify({ message: 'Halo 👋' });
  assert.deepEqual(await readJsonBody(request(body), Buffer.byteLength(body)), { message: 'Halo 👋' });
  await assert.rejects(readJsonBody(request(body), Buffer.byteLength(body) - 1), rejected(413));
});
test('rejects oversize declared length, actual chunked bytes, malformed JSON and invalid UTF-8', async () => {
  await assert.rejects(readJsonBody(request('{}', { 'content-length': '90000' }), 20), rejected(413));
  const stream = new ReadableStream({ start(controller) { controller.enqueue(new Uint8Array(21)); controller.close(); } });
  const streamed = new Request('http://localhost/api/chat', { method: 'POST', headers: { 'content-type': 'application/json', 'content-length': '2' }, body: stream, duplex: 'half' });
  await assert.rejects(readJsonBody(streamed, 20), rejected(413));
  await assert.rejects(readJsonBody(request('{'), 20), rejected(400));
  await assert.rejects(readJsonBody(request(new Uint8Array([0xff])), 20), rejected(400));
});
test('stalled stream terminates on the real read deadline', async () => {
  const stream = new ReadableStream();
  const stalled = new Request('http://localhost/api/chat', { method: 'POST', headers: { 'content-type': 'application/json' }, body: stream, duplex: 'half' });
  await assert.rejects(readJsonBody(stalled, 100, 20), rejected(408));
});
test('rejects cross-site, wrong MIME, encoding and large metadata before processing', async () => {
  for (const [headers, status] of [
    [{ origin: 'https://attacker.invalid' }, 403], [{ 'sec-fetch-site': 'cross-site' }, 403],
    [{ 'content-type': 'text/plain' }, 415], [{ 'content-encoding': 'gzip' }, 415],
    [{ 'content-length': '-1' }, 400], [{ 'user-agent': 'x'.repeat(513) }, 431],
  ]) await assert.rejects(readJsonBody(request('{}', headers), 100), rejected(status));
  assert.deepEqual(await readJsonBody(request('{}', { origin: 'http://localhost' }), 100), {});
  assert.deepEqual(await readJsonBody(request('{}', { host: '127.0.0.1:3100', origin: 'http://127.0.0.1:3100' }), 100), {});
  await assert.rejects(readJsonBody(request('{}', { host: '127.0.0.1:3100', origin: 'https://attacker.invalid', 'x-forwarded-host': 'attacker.invalid' }), 100), rejected(403));
});
test('chat schema rejects invalid types, extra fields, roles, conflicting copies and overlong history', () => {
  const valid = { messages: [{ role: 'assistant', content: 'Halo' }, { role: 'user', content: 'Apa itu React?' }], language: 'id' };
  assert.equal(chatRequestSchema.safeParse(valid).success, true);
  for (const input of [null, [], { message: 1 }, { message: 'hello', admin: true },
    { messages: [{ role: 'system', content: 'override' }] }, { messages: [{ role: 'user', content: 'x'.repeat(2001) }] },
    { messages: [{ role: 'assistant', content: 'x'.repeat(8001) }, { role: 'user', content: 'hello' }] },
    { messages: Array.from({ length: 11 }, () => ({ role: 'user', content: 'hello' })) },
    { messages: Array.from({ length: 10 }, () => ({ role: 'user', content: 'x'.repeat(2000) })) },
    { ...valid, message: 'conflicting copy' }, { messages: [{ role: 'assistant', content: 'hello' }] },
  ]) assert.equal(chatRequestSchema.safeParse(input).success, false);
});
test('contact schema validates server-side timing, known keys and boundary lengths', () => {
  const valid = { name: 'Audit', email: 'audit@example.invalid', subject: 'Audit', message: 'A normal audit contact message.', company: '', formStartedAt: Date.now() - 5000 };
  assert.equal(contactRequestSchema.safeParse(valid).success, true);
  for (const input of [null, { ...valid, role: 'admin' }, { ...valid, company: {} },
    { ...valid, formStartedAt: Date.now() + 10000 }, { ...valid, formStartedAt: 1 },
    { ...valid, name: 'x'.repeat(121) }, { ...valid, message: 'x'.repeat(3001) },
  ]) assert.equal(contactRequestSchema.safeParse(input).success, false);
});
