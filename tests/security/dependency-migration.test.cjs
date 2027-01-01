const { test } = require('node:test');
const assert = require('node:assert/strict');
const { projectAnalysisSchema, contactRequestSchema, contactSchema } = require('../../src/lib/pricing/schema.ts');
const { createOpenAIClient } = require('../../src/lib/openai/client.ts');

test('pricing validation preserves defaults and rejects out-of-bounds collections and unknown fields', () => {
  const valid = { project_type: 'web_app', complexity: 'simple', summary: 'A simple inventory app' };
  assert.deepEqual(projectAnalysisSchema.parse(valid), { ...valid, features: [], detected_feature_keys: [], questions: [] });
  assert.equal(projectAnalysisSchema.safeParse({ ...valid, features: Array.from({length: 33}, () => 'feature') }).success, false);
  assert.equal(projectAnalysisSchema.safeParse({ ...valid, detected_feature_keys: ['not_a_feature'] }).success, false);
  assert.equal(projectAnalysisSchema.safeParse({ ...valid, questions: Array.from({length: 7}, () => 'question') }).success, false);
  assert.equal(projectAnalysisSchema.safeParse({ ...valid, admin: true }).success, false);
});

test('contact migration preserves normalized payload and public field-error shape', () => {
  const contact = { name: '  Audit  ', email: 'audit@example.com', subject: 'Audit', message: 'A normal audit contact message.', company: '', formStartedAt: Date.now() - 5000 };
  const result = contactRequestSchema.parse(contact);
  assert.deepEqual(contactSchema.parse(result), { name: 'Audit', email: contact.email, subject: contact.subject, message: contact.message });
  const bad = contactRequestSchema.safeParse({ ...contact, email: 'not-an-email' });
  assert.equal(bad.success, false);
  assert.deepEqual(bad.error.flatten().fieldErrors.email, ['Email tidak valid.']);
});

test('upgraded OpenAI SDK supports Responses API request and output_text without a network call', async () => {
  const previousKey = process.env.OPENAI_API_KEY;
  const previousFetch = globalThis.fetch;
  const previousBaseURL = process.env.OPENAI_BASE_URL;
  process.env.OPENAI_API_KEY = 'synthetic-test-key';
  delete process.env.OPENAI_BASE_URL;
  const output = JSON.stringify({ project_type: 'web_app', complexity: 'simple', summary: 'Inventory' });
  let observed;
  globalThis.fetch = async (input, init) => {
    const request = new Request(input, init);
    observed = { path: new URL(request.url).pathname, body: await request.json() };
    return new Response(JSON.stringify({ id: 'resp_test', object: 'response', status: 'completed', output: [{ type: 'message', id: 'msg_test', role: 'assistant', status: 'completed', content: [{ type: 'output_text', text: output, annotations: [] }] }] }), { status: 200, headers: {'content-type': 'application/json'} });
  };
  try {
    const client = createOpenAIClient();
    const response = await client.responses.create({ model: 'synthetic-test-model', input: 'inventory', store: false, max_output_tokens: 128, text: { format: { type: 'json_schema', name: 'project_estimate_analysis', strict: true, schema: { type: 'object' } } } });
    assert.equal(observed.path, '/v1/responses');
    assert.equal(observed.body.store, false);
    assert.equal(observed.body.text.format.type, 'json_schema');
    assert.equal(response.output_text, output);
    assert.equal(projectAnalysisSchema.safeParse(JSON.parse(response.output_text)).success, true);
  } finally {
    globalThis.fetch = previousFetch;
    if (previousKey === undefined) delete process.env.OPENAI_API_KEY; else process.env.OPENAI_API_KEY = previousKey;
    if (previousBaseURL === undefined) delete process.env.OPENAI_BASE_URL; else process.env.OPENAI_BASE_URL = previousBaseURL;
  }
});
