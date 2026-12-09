import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
const source = await readFile(new URL('../js/multiplayer/chat.js', import.meta.url), 'utf8');
const { cleanText, validateChat, createRateLimiter, loadName, saveName, MAX_TEXT_LENGTH } = await import(
  'data:text/javascript;base64,' + Buffer.from(source).toString('base64')
);

test('chat text is trimmed, stripped of control characters and length-limited', () => {
  assert.equal(cleanText('  こんにちは\n', 10), 'こんにちは');
  assert.equal(cleanText('a\u0000b', 10), 'a b');
  assert.equal(cleanText('   ', 10), null);
  assert.equal(cleanText(42, 10), null);
  assert.equal(cleanText('x'.repeat(500), MAX_TEXT_LENGTH).length, MAX_TEXT_LENGTH);
});

test('only well-formed chat messages are accepted', () => {
  assert.deepEqual(validateChat({ type: 'chat', name: ' 部員A ', text: ' やあ ' }), { text: 'やあ', name: '部員A' });
  assert.deepEqual(validateChat({ type: 'chat', text: 'hi' }), { text: 'hi', name: null });
  assert.equal(validateChat({ type: 'chat', name: 'a', text: '' }), null);
  assert.equal(validateChat({ type: 'state', text: 'hi' }), null);
  assert.equal(validateChat(null), null);
});

test('rate limiter allows one message per interval and sender', () => {
  let now = 0;
  const limiter = createRateLimiter(500, () => now);
  assert.equal(limiter.allow('a'), true);
  assert.equal(limiter.allow('a'), false);
  assert.equal(limiter.allow('b'), true);
  now = 600;
  assert.equal(limiter.allow('a'), true);
  limiter.forget('a');
  assert.equal(limiter.allow('a'), true);
});

test('display name is saved and cleared through storage', () => {
  const data = new Map();
  const storage = {
    getItem: (k) => data.get(k) ?? null,
    setItem: (k, v) => data.set(k, v),
    removeItem: (k) => data.delete(k)
  };
  saveName(storage, '  部員B ');
  assert.equal(loadName(storage), '部員B');
  saveName(storage, '');
  assert.equal(loadName(storage), '');
});
