const { test } = require('node:test');
const assert = require('node:assert/strict');
const { prepareChatHistory } = require('../../src/lib/chat/history.ts');
const { chatRequestSchema } = require('../../src/lib/pricing/schema.ts');

test('ordinary long conversations remain valid by dropping whole old messages, preserving the latest input', () => {
  const messages = Array.from({ length: 30 }, (_, index) => ({ role: index % 2 ? 'user' : 'assistant', content: 'x'.repeat(index % 2 ? 2000 : 8000) }));
  const snapshot = JSON.stringify(messages);
  const history = prepareChatHistory(messages);
  assert.ok(history.length <= 10);
  assert.ok(history.reduce((sum, item) => sum + item.content.length, 0) <= 16000);
  assert.equal(history.at(-1), messages.at(-1));
  assert.equal(chatRequestSchema.safeParse({ messages: history }).success, true);
  assert.equal(JSON.stringify(messages), snapshot);
});
