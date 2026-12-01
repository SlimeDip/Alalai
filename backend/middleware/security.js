import rateLimit from 'express-rate-limit';

export { sanitizeRequestBody, sanitizeText, sanitizeValue, UnsafeInputError } from './sanitize.js';

export function securityHeaders(req, res, next) {
  res.removeHeader('X-Powered-By');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader('Referrer-Policy', 'no-referrer');
  res.setHeader('Cross-Origin-Opener-Policy', 'same-origin');
  res.setHeader('Cross-Origin-Resource-Policy', 'same-site');
  res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
  if (req.path.startsWith('/api')) {
    res.setHeader('Content-Security-Policy', "default-src 'none'; frame-ancestors 'none'");
  }
  if (process.env.NODE_ENV === 'production') {
    res.setHeader('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
  }
  res.setHeader('Cache-Control', 'no-store');
  next();
}

export function requireSafeContentType(req, res, next) {
  if (['GET', 'HEAD', 'OPTIONS', 'DELETE'].includes(req.method)) return next();
  const length = Number(req.headers['content-length'] || 0);
  const hasBody = length > 0 || req.headers['transfer-encoding'];
  if (!hasBody) return next();
  const type = String(req.headers['content-type'] || '').toLowerCase();
  if (type.startsWith('application/json') || type.startsWith('multipart/form-data')) return next();
  return res.status(415).json({
    success: false,
    error: 'Unsupported content type.'
  });
}

export const apiLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 600,
  message: { success: false, error: 'Too many requests. Please slow down and try again shortly.' },
  standardHeaders: true,
  legacyHeaders: false
});