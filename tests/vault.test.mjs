import test from 'node:test';
import assert from 'node:assert/strict';
import { open, seal } from '../src/vault.mjs';

const key = 'a made up test key that is long enough';
test('a sealed value opens again with the same key only', () => {
  const s = seal('made up secret', key);
  assert.equal(open(s, key), 'made up secret');
  assert.throws(() => open(s, key + '2'));
});
test('a short, long or missing integrity tag is refused', () => {
  const [iv, tag, body] = seal('made up secret', key).split('.');
  const full = Buffer.from(tag, 'base64url');
  for (const n of [0, 4, 8, 12, 13, 14, 15]) assert.throws(() => open([iv, full.subarray(0, n).toString('base64url'), body].join('.'), key), /damaged/);
  assert.throws(() => open([iv, Buffer.concat([full, full]).toString('base64url'), body].join('.'), key), /damaged/);
});
test('changed or cut values are refused', () => {
  const [iv, tag, body] = seal('made up secret', key).split('.');
  const flip = (s) => { const b = Buffer.from(s, 'base64url'); b[0] ^= 1; return b.toString('base64url'); };
  for (const bad of ['', iv, `${iv}.${tag}`, [flip(iv), tag, body].join('.'), [iv, flip(tag), body].join('.'), [iv, tag, flip(body)].join('.')]) assert.throws(() => open(bad, key));
});
