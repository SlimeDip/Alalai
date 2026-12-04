/**
 * Input sanitizing: strips control characters and HTML tags from free text, rejects
 * prototype-pollution keys, and bounds string length / nesting depth.
 *
 * All SQL in this app is parameterized; sanitizing here is defence in depth against stored
 * markup/script injection that could later reach PDFs, print views or other consumers.
 */

const FORBIDDEN_KEYS = new Set(['__proto__', 'prototype', 'constructor']);
const MAX_DEPTH = 6;
const MAX_STRING_LENGTH = 5000;

export class UnsafeInputError extends Error {
  constructor(message) {
    super(message);
    this.code = 'UNSAFE_INPUT';
  }
}

export function sanitizeText(value) {
  return value
    .normalize('NFC')
    // NUL and other C0/C1 control characters, except tab and newline.
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F-\u009F]/g, '')
    // Bidi override / zero-width characters used for spoofing.
    .replace(/[​-‏‪-‮⁦-⁩﻿]/g, '')
    // HTML tags and comments.
    .replace(/<!--[\s\S]*?-->/g, '')
    .replace(/<\/?[a-zA-Z!?][^>]*>/g, '')
    // Any stray angle bracket that remains.
    .replace(/[<>]/g, '')
    .replace(/\bjavascript\s*:/gi, '')
    .trim();
}

export function sanitizeValue(value, depth = 0) {
  if (depth > MAX_DEPTH) throw new UnsafeInputError('Request data is nested too deeply.');
  if (typeof value === 'string') {
    if (value.length > MAX_STRING_LENGTH) throw new UnsafeInputError('A text field is too long.');
    return sanitizeText(value);
  }
  if (Array.isArray(value)) {
    if (value.length > 200) throw new UnsafeInputError('A list in the request is too long.');
    return value.map((entry) => sanitizeValue(entry, depth + 1));
  }
  if (value && typeof value === 'object') {
    const clean = {};
    for (const [entryKey, entryValue] of Object.entries(value)) {
      if (FORBIDDEN_KEYS.has(entryKey)) {
        throw new UnsafeInputError('Request contains a disallowed field name.');
      }
      clean[entryKey] = sanitizeValue(entryValue, depth + 1);
    }
    return clean;
  }
  return value;
}

export function sanitizeRequestBody(req, res, next) {
  try {
    if (req.body && typeof req.body === 'object') {
      req.body = sanitizeValue(req.body);
    }
    return next();
  } catch (error) {
    if (error instanceof UnsafeInputError) {
      return res.status(400).json({ success: false, code: error.code, error: error.message });
    }
    return next(error);
  }
}
