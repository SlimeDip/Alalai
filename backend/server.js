import './loadEnv.js';
import express from 'express';
import cors from 'cors';
import multer from 'multer';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { initDatabase } from './database.js';
import authRouter, { requireAuthenticatedUser } from './routes/auth.js';
import assessmentsRouter from './routes/assessments.js';
import applicationsRouter from './routes/applications.js';
import aidRouter from './routes/aid.js';
import subsidiesRouter from './routes/subsidies.js';
import { isGeminiConfigured } from './services/aiService.js';
import {
  apiLimiter, requireSafeContentType, sanitizeRequestBody, securityHeaders
} from './middleware/security.js';

// Initialize SQLite database and import only verified subsidies if configured
initDatabase();

const app = express();
const PORT = process.env.PORT || 5000;
const frontendOrigin = process.env.FRONTEND_ORIGIN || 'http://localhost:3000';
const frontendDist = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  '../frontend/dist'
);

// Behind a reverse proxy, set TRUST_PROXY (e.g. "1") so rate limits see the real client IP.
if (process.env.TRUST_PROXY) {
  const hops = Number(process.env.TRUST_PROXY);
  app.set('trust proxy', Number.isInteger(hops) ? hops : process.env.TRUST_PROXY);
}
app.disable('x-powered-by');

// Middleware
app.use(securityHeaders);
app.use(cors({
  origin: (origin, callback) => callback(null, !origin || origin === frontendOrigin),
  credentials: true,
  methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS']
}));
app.use('/api', apiLimiter);
app.use(requireSafeContentType);
app.use(express.json({ limit: '100kb' }));
app.use(sanitizeRequestBody);

// API Routes
app.use('/api/auth', authRouter);
app.use('/api/assessments', assessmentsRouter);
app.use('/api/subsidies', subsidiesRouter);
app.use('/api/applications', requireAuthenticatedUser, applicationsRouter);
app.use('/api/aid', requireAuthenticatedUser, aidRouter);

app.use((error, req, res, next) => {
  if (error instanceof SyntaxError && error.status === 400 && Object.hasOwn(error, 'body')) {
    return res.status(400).json({
      success: false,
      error: 'Request body must contain valid JSON.'
    });
  }
  next(error);
});

// Health check endpoint
app.get('/api/health', (req, res) => {
  res.json({
    status: 'ok',
    system: 'Philippine Disaster Damage Assessment & Subsidy Assistance API',
    timestamp: new Date().toISOString(),
    aiEngineConfigured: isGeminiConfigured()
  });
});

if (process.env.NODE_ENV === 'production') {
  app.use(express.static(frontendDist));
  app.get(/.*/, (req, res, next) => {
    if (req.path === '/api' || req.path.startsWith('/api/')) return next();
    if (req.method !== 'GET' && req.method !== 'HEAD') return next();
    return res.sendFile(path.join(frontendDist, 'index.html'));
  });
} else {
  app.get('/', (req, res) => {
    res.send('Philippine Disaster Assistance & Damage Assessment API is running.');
  });
}

// Return upload and other middleware errors as JSON for the frontend.
app.use((error, req, res, next) => {
  if (error instanceof multer.MulterError) {
    return res.status(400).json({ success: false, error: 'File upload failed: ' + error.message });
  }
  if (error) {
    console.error('Unhandled API error:', error);
    return res.status(500).json({ success: false, error: 'Internal server error.' });
  }
  next();
});

// Start listening
export const server = app.listen(PORT, '0.0.0.0', () => {
  console.log(`Disaster Relief Backend running on http://localhost:${PORT}`);
  console.log(`AI Module Status: ${isGeminiConfigured() ? 'Gemini client configured (connection not verified)' : 'Gemini API key is not configured'}`);
});
