import crypto from 'node:crypto';
import { config } from './config.js';

const digest = (value) => crypto.createHash('sha256').update(value).digest();

// HTTP Basic auth: the browser prompts once and then covers fetch, SSE and downloads.
export function requireAuth(req, res, next) {
  const { user, password } = config.auth;
  if (!password) return next();

  const [scheme, encoded = ''] = (req.headers.authorization || '').split(' ');
  const given = Buffer.from(encoded, 'base64').toString('utf8');
  if (scheme === 'Basic' && crypto.timingSafeEqual(digest(given), digest(`${user}:${password}`))) {
    return next();
  }
  res.set('WWW-Authenticate', 'Basic realm="API Sentinel"');
  return res.status(401).json({ error: 'Authentication required' });
}

// Browsers resend Basic credentials automatically, so refuse cross-site writes.
export function blockCrossSiteWrites(req, res, next) {
  if (['GET', 'HEAD', 'OPTIONS'].includes(req.method)) return next();
  const origin = req.headers.origin;
  if (req.headers['sec-fetch-site'] === 'cross-site' && !config.corsOrigins.includes(origin)) {
    return res.status(403).json({ error: 'Cross-site request refused' });
  }
  return next();
}
