import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  sanitizeText, sanitizeValue, UnsafeInputError
} from '../middleware/sanitize.js';
import { securityHeaders } from '../middleware/security.js';

test('security headers preserve OAuth popup communication', () => {
  const headers = new Map();
  const response = {
    removeHeader() {},
    setHeader(name, value) {
      headers.set(name, value);
    }
  };
  let nextCalled = false;

  securityHeaders({ path: '/' }, response, () => {
    nextCalled = true;
  });

  assert.equal(headers.get('Cross-Origin-Opener-Policy'), 'same-origin-allow-popups');
  assert.equal(nextCalled, true);
});

test('sanitizeText strips markup, control characters and spoofing characters', () => {
  assert.equal(sanitizeText('<script>alert(1)</script>Juan'), 'alert(1)Juan');
  assert.equal(sanitizeText('<img src=x onerror=alert(1)>Maria'), 'Maria');
  assert.equal(sanitizeText('Ana\u0000 Cruz‮'), 'Ana Cruz');
  assert.equal(sanitizeText('click javascript:alert(1)'), 'click alert(1)');
  assert.equal(sanitizeText('a < b > c'), 'a  b  c');
});

test('sanitizeValue cleans nested data', () => {
  const clean = sanitizeValue({
    name: ' <b>Pedro</b> ',
    nested: { list: ['<i>x</i>'] }
  });
  assert.equal(clean.name, 'Pedro');
  assert.deepEqual(clean.nested.list, ['x']);
});

test('sanitizeValue rejects prototype pollution, deep nesting and huge strings', () => {
  assert.throws(() => sanitizeValue(JSON.parse('{"__proto__":{"admin":true}}')), UnsafeInputError);
  assert.throws(() => sanitizeValue(JSON.parse('{"a":{"constructor":1}}')), UnsafeInputError);
  assert.throws(() => sanitizeValue({ a: { b: { c: { d: { e: { f: { g: 1 } } } } } } }), UnsafeInputError);
  assert.throws(() => sanitizeValue({ a: 'x'.repeat(5001) }), UnsafeInputError);
  assert.throws(() => sanitizeValue({ a: new Array(201).fill(1) }), UnsafeInputError);
});
