import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import {
  createHash,
  randomBytes,
  scrypt,
  scryptSync,
  timingSafeEqual,
} from 'node:crypto';
import { promisify } from 'node:util';
import { fileURLToPath } from 'node:url';
import { createListStore } from './db.js';
import {
  MAX_JSON_BODY_BYTES,
  extractBearerToken,
  hashAuthToken,
  isValidListId,
  isValidVersion,
  validateEncryptedBlob,
  verifyAuthToken,
} from './validation.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const DEFAULT_PUBLIC_DIR = path.resolve(__dirname, '..', 'public');

// --- Admin (single user, see /admin.html) -----------------------------------
const ADMIN_USERNAME = 'admin';
const ADMIN_SESSION_TTL_MS = 7 * 24 * 60 * 60 * 1000;
const ADMIN_SETUP_TTL_MS = 10 * 60 * 1000;
const ADMIN_MIN_PASSWORD_LENGTH = 12;
const ADMIN_LOGIN_MAX_FAILURES = 10;
const ADMIN_LOGIN_WINDOW_MS = 15 * 60 * 1000;
const SCRYPT_PARAMS = { N: 16384, r: 8, p: 1, keylen: 64, saltBytes: 16 };
const scryptAsync = promisify(scrypt);

function formatPasswordHash(salt, derivedKey) {
  const { N, r, p } = SCRYPT_PARAMS;
  return ['scrypt', N, r, p, salt.toString('base64'), derivedKey.toString('base64')].join('$');
}

async function hashAdminPassword(password) {
  const salt = randomBytes(SCRYPT_PARAMS.saltBytes);
  const derivedKey = await scryptAsync(password, salt, SCRYPT_PARAMS.keylen, {
    N: SCRYPT_PARAMS.N,
    r: SCRYPT_PARAMS.r,
    p: SCRYPT_PARAMS.p,
  });
  return formatPasswordHash(salt, derivedKey);
}

async function verifyAdminPassword(password, storedHash) {
  try {
    const parts = String(storedHash || '').split('$');
    if (parts.length !== 6 || parts[0] !== 'scrypt') return false;
    const N = Number.parseInt(parts[1], 10);
    const r = Number.parseInt(parts[2], 10);
    const p = Number.parseInt(parts[3], 10);
    // Bound parameters from the stored string to avoid abuse via crafted rows.
    if (!Number.isInteger(N) || N < 2 || N > 2 ** 20 || (N & (N - 1)) !== 0) return false;
    if (!Number.isInteger(r) || r < 1 || r > 32) return false;
    if (!Number.isInteger(p) || p < 1 || p > 8) return false;
    const salt = Buffer.from(parts[4], 'base64');
    const expected = Buffer.from(parts[5], 'base64');
    if (salt.length === 0 || expected.length === 0 || expected.length > 128) return false;
    const derivedKey = await scryptAsync(password, salt, expected.length, { N, r, p });
    return derivedKey.length === expected.length && timingSafeEqual(derivedKey, expected);
  } catch {
    return false;
  }
}

// Verified against for unknown usernames so response timing does not leak
// whether an account exists.
const DUMMY_PASSWORD_HASH = formatPasswordHash(
  randomBytes(SCRYPT_PARAMS.saltBytes),
  scryptSync('dummy-password-for-timing', randomBytes(SCRYPT_PARAMS.saltBytes), SCRYPT_PARAMS.keylen, {
    N: SCRYPT_PARAMS.N,
    r: SCRYPT_PARAMS.r,
    p: SCRYPT_PARAMS.p,
  })
);

function sha256Hex(value) {
  return createHash('sha256').update(String(value)).digest('hex');
}

// Constant-time comparison that also works for different-length inputs.
function timingSafeStringEqual(a, b) {
  return timingSafeEqual(
    createHash('sha256').update(String(a)).digest(),
    createHash('sha256').update(String(b)).digest()
  );
}

const MIME_TYPES = new Map([
  ['.html', 'text/html; charset=utf-8'],
  ['.css', 'text/css; charset=utf-8'],
  ['.js', 'text/javascript; charset=utf-8'],
  ['.mjs', 'text/javascript; charset=utf-8'],
  ['.json', 'application/json; charset=utf-8'],
  ['.webmanifest', 'application/manifest+json; charset=utf-8'],
  ['.svg', 'image/svg+xml'],
  ['.png', 'image/png'],
  ['.ico', 'image/x-icon'],
  ['.txt', 'text/plain; charset=utf-8'],
]);

const BASE_SECURITY_HEADERS = {
  'Referrer-Policy': 'no-referrer',
  'X-Content-Type-Options': 'nosniff',
  'X-Frame-Options': 'DENY',
  'Permissions-Policy': 'camera=(), microphone=(), geolocation=(), payment=(), interest-cohort=()',
  'Cross-Origin-Opener-Policy': 'same-origin',
  'Cross-Origin-Resource-Policy': 'same-origin',
  'Content-Security-Policy': [
    "default-src 'self'",
    "script-src 'self'",
    "style-src 'self'",
    "img-src 'self' data:",
    "connect-src 'self'",
    "font-src 'self'",
    "manifest-src 'self'",
    "worker-src 'self'",
    "base-uri 'none'",
    "form-action 'self'",
    "frame-ancestors 'none'",
  ].join('; '),
};

function applySecurityHeaders(res, extraHeaders = {}) {
  for (const [key, value] of Object.entries(BASE_SECURITY_HEADERS)) {
    res.setHeader(key, value);
  }
  for (const [key, value] of Object.entries(extraHeaders)) {
    res.setHeader(key, value);
  }
}

function sendJson(res, statusCode, payload, extraHeaders = {}) {
  const body = JSON.stringify(payload);
  applySecurityHeaders(res, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    ...extraHeaders,
  });
  res.writeHead(statusCode);
  res.end(body);
}

function sendNoContent(res, statusCode = 204, extraHeaders = {}) {
  applySecurityHeaders(res, {
    'Cache-Control': 'no-store',
    ...extraHeaders,
  });
  res.writeHead(statusCode);
  res.end();
}

function readJsonBody(req, maxBytes = MAX_JSON_BODY_BYTES) {
  return new Promise((resolve, reject) => {
    const contentType = String(req.headers['content-type'] || '').toLowerCase();
    if (!contentType.includes('application/json')) {
      reject(Object.assign(new Error('Content-Type muss application/json sein.'), { statusCode: 415 }));
      return;
    }

    const chunks = [];
    let totalBytes = 0;
    let aborted = false;

    req.on('data', (chunk) => {
      if (aborted) return;
      totalBytes += chunk.length;
      if (totalBytes > maxBytes) {
        aborted = true;
        reject(Object.assign(new Error('Anfrage ist zu groß.'), { statusCode: 413 }));
        req.resume();
        return;
      }
      chunks.push(chunk);
    });

    req.on('end', () => {
      if (aborted) return;
      if (totalBytes === 0) {
        reject(Object.assign(new Error('Leerer Anfrage-Body.'), { statusCode: 400 }));
        return;
      }
      try {
        const parsed = JSON.parse(Buffer.concat(chunks).toString('utf8'));
        if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
          reject(Object.assign(new Error('Ungültiges JSON-Objekt.'), { statusCode: 400 }));
          return;
        }
        resolve(parsed);
      } catch {
        reject(Object.assign(new Error('JSON konnte nicht gelesen werden.'), { statusCode: 400 }));
      }
    });

    req.on('error', () => {
      if (!aborted) {
        aborted = true;
        reject(Object.assign(new Error('Fehler beim Lesen der Anfrage.'), { statusCode: 400 }));
      }
    });
  });
}

function createRateLimiter({ maxRequests = 180, windowMs = 60_000 } = {}) {
  const buckets = new Map();

  const cleanupTimer = setInterval(() => {
    const cutoff = Date.now() - windowMs;
    for (const [ip, timestamps] of buckets) {
      const fresh = timestamps.filter((t) => t > cutoff);
      if (fresh.length === 0) {
        buckets.delete(ip);
      } else {
        buckets.set(ip, fresh);
      }
    }
  }, Math.max(windowMs, 30_000));
  cleanupTimer.unref();

  return {
    check(ip) {
      if (maxRequests <= 0) return { allowed: true };
      const now = Date.now();
      const cutoff = now - windowMs;
      const list = (buckets.get(ip) || []).filter((t) => t > cutoff);
      if (list.length >= maxRequests) {
        const retryAfterSec = Math.max(1, Math.ceil((list[0] + windowMs - now) / 1000));
        buckets.set(ip, list);
        return { allowed: false, retryAfterSec };
      }
      list.push(now);
      buckets.set(ip, list);
      return { allowed: true };
    },
    stop() {
      clearInterval(cleanupTimer);
      buckets.clear();
    },
  };
}

function getClientIp(req, trustProxy = false) {
  if (trustProxy) {
    const forwarded = req.headers['x-forwarded-for'];
    if (typeof forwarded === 'string' && forwarded.length > 0) {
      return forwarded.split(',')[0].trim();
    }
  }
  return req.socket?.remoteAddress || 'unknown';
}

function serveStaticFile(req, res, publicDir, pathname) {
  if (req.method !== 'GET' && req.method !== 'HEAD') {
    sendJson(res, 405, { error: 'Methode nicht erlaubt.' });
    return;
  }

  let decodedPath;
  try {
    decodedPath = decodeURIComponent(pathname);
  } catch {
    sendJson(res, 400, { error: 'Ungültiger Pfad.' });
    return;
  }

  if (decodedPath.includes('\0')) {
    sendJson(res, 400, { error: 'Ungültiger Pfad.' });
    return;
  }

  const relativePath = decodedPath === '/' ? 'index.html' : decodedPath.replace(/^\/+/, '');
  const resolvedRoot = path.resolve(publicDir);
  let targetPath = path.resolve(resolvedRoot, relativePath);

  if (targetPath !== resolvedRoot && !targetPath.startsWith(resolvedRoot + path.sep)) {
    sendJson(res, 403, { error: 'Zugriff verweigert.' });
    return;
  }

  if (!fs.existsSync(targetPath) || fs.statSync(targetPath).isDirectory()) {
    // SPA fallback for extension-less routes only
    if (!path.extname(relativePath)) {
      targetPath = path.join(resolvedRoot, 'index.html');
    } else {
      sendJson(res, 404, { error: 'Datei nicht gefunden.' });
      return;
    }
  }

  if (!fs.existsSync(targetPath)) {
    sendJson(res, 404, { error: 'Nicht gefunden.' });
    return;
  }

  const ext = path.extname(targetPath).toLowerCase();
  const contentType = MIME_TYPES.get(ext) || 'application/octet-stream';
  const fileName = path.basename(targetPath);

  const cacheControl =
    fileName === 'sw.js' || fileName === 'index.html' || fileName === 'manifest.webmanifest'
      ? 'no-cache'
      : 'public, max-age=3600';

  applySecurityHeaders(res, {
    'Content-Type': contentType,
    'Cache-Control': cacheControl,
  });

  if (req.method === 'HEAD') {
    res.writeHead(200);
    res.end();
    return;
  }

  const stream = fs.createReadStream(targetPath);
  res.writeHead(200);
  stream.on('error', () => {
    if (!res.headersSent) {
      sendJson(res, 500, { error: 'Fehler beim Lesen der Datei.' });
    } else {
      res.end();
    }
  });
  stream.pipe(res);
}

export function createAppServer({
  dbPath = process.env.DB_PATH || './data/einkaufsliste.sqlite',
  publicDir = DEFAULT_PUBLIC_DIR,
  initialAdminPassword = null,
  rateLimitMax = Number.parseInt(process.env.RATE_LIMIT_MAX || '180', 10),
  rateLimitWindowMs = Number.parseInt(process.env.RATE_LIMIT_WINDOW_MS || '60000', 10),
  retentionDays = Number.parseInt(process.env.RETENTION_DAYS || '0', 10),
  trustProxy = process.env.TRUST_PROXY === '1',
  heartbeatMs = 25_000,
} = {}) {
  const store = createListStore(dbPath);
  store.pruneExpiredAdminSessions();

  // While no admin user exists in the DB, a one-time password is held in
  // memory only (printed to the console on process start). It is used for
  // the very first login, where the user sets their own password – only
  // then is the DB entry created. Restarting before that just generates a
  // fresh one-time password.
  let initialAdmin = null;
  if (!store.getAdminUser()) {
    initialAdmin = {
      username: ADMIN_USERNAME,
      password:
        initialAdminPassword ||
        process.env.ADMIN_INITIAL_PASSWORD ||
        randomBytes(18).toString('base64url'),
    };
  }
  const getInitialAdminCredentials = () => (store.getAdminUser() ? null : initialAdmin);

  const rateLimiter = createRateLimiter({ maxRequests: rateLimitMax, windowMs: rateLimitWindowMs });
  const subscribers = new Map(); // Map<listId, Set<ServerResponse>>

  if (retentionDays > 0) {
    store.pruneInactiveLists(retentionDays);
    const pruneTimer = setInterval(() => {
      store.pruneInactiveLists(retentionDays);
    }, 6 * 3600_000);
    pruneTimer.unref();
  }

  function broadcast(listId, eventName, data) {
    const set = subscribers.get(listId);
    if (!set || set.size === 0) return;
    const message = `event: ${eventName}\ndata: ${JSON.stringify(data)}\n\n`;
    for (const clientRes of set) {
      try {
        clientRes.write(message);
      } catch {
        set.delete(clientRes);
      }
    }
    if (eventName === 'deleted') {
      for (const clientRes of set) {
        try {
          clientRes.end();
        } catch {
          // ignore
        }
      }
      subscribers.delete(listId);
    }
  }

  function authenticateExistingList(req, res, listId) {
    const token = extractBearerToken(req.headers.authorization);
    if (!token) {
      sendJson(res, 401, { error: 'Fehlender oder ungültiger Authentifizierungs-Token.' });
      return null;
    }
    const row = store.getListRaw(listId);
    if (!row) {
      sendJson(res, 404, { error: 'Liste nicht gefunden.' });
      return null;
    }
    if (!verifyAuthToken(token, row.auth_hash)) {
      sendJson(res, 403, { error: 'Ungültiger Schlüssel für diese Liste.' });
      return null;
    }
    return row;
  }

  // --- Admin API (cookie sessions, see handleAdminApi below) -------------
  const adminLoginAttempts = new Map(); // ip -> { count, resetAt }

  function adminLoginRetryAfterSec(ip) {
    const entry = adminLoginAttempts.get(ip);
    if (!entry) return 0;
    if (Date.now() > entry.resetAt) {
      adminLoginAttempts.delete(ip);
      return 0;
    }
    return entry.count >= ADMIN_LOGIN_MAX_FAILURES
      ? Math.max(1, Math.ceil((entry.resetAt - Date.now()) / 1000))
      : 0;
  }

  function recordFailedAdminLogin(ip) {
    const now = Date.now();
    const entry = adminLoginAttempts.get(ip);
    if (!entry || now > entry.resetAt) {
      adminLoginAttempts.set(ip, { count: 1, resetAt: now + ADMIN_LOGIN_WINDOW_MS });
    } else {
      entry.count += 1;
    }
  }

  function parseCookies(req) {
    const cookies = new Map();
    const header = String(req.headers.cookie || '');
    for (const part of header.split(';')) {
      const eq = part.indexOf('=');
      if (eq === -1) continue;
      const name = part.slice(0, eq).trim();
      if (name) cookies.set(name, part.slice(eq + 1).trim());
    }
    return cookies;
  }

  function isSecureAdminRequest(req) {
    return (
      trustProxy &&
      String(req.headers['x-forwarded-proto'] || '').split(',')[0].trim().toLowerCase() === 'https'
    );
  }

  function setAdminSessionCookie(req, res, token, ttlMs) {
    // Path=/ (not /api/admin) so the cookie is also sent when the app is
    // served under a subpath behind a reverse proxy (e.g. /listen/api/...).
    const parts = [
      `admin_session=${token}`,
      'HttpOnly',
      'Path=/',
      'SameSite=Strict',
      `Max-Age=${Math.floor(ttlMs / 1000)}`,
    ];
    if (isSecureAdminRequest(req)) parts.push('Secure');
    res.setHeader('Set-Cookie', parts.join('; '));
  }

  function clearAdminSessionCookie(res) {
    res.setHeader(
      'Set-Cookie',
      'admin_session=; HttpOnly; Path=/; SameSite=Strict; Max-Age=0'
    );
  }

  function startAdminSession(req, res, { userId, username, scope, ttlMs }) {
    const token = randomBytes(32).toString('base64url');
    store.createAdminSession({
      tokenHash: sha256Hex(token),
      userId,
      username,
      scope,
      expiresAt: Date.now() + ttlMs,
    });
    setAdminSessionCookie(req, res, token, ttlMs);
  }

  function getAdminSession(req, requiredScope = null) {
    const token = parseCookies(req).get('admin_session');
    if (!token) return null;
    const row = store.getAdminSession(sha256Hex(token));
    if (!row) return null;
    if (row.expiresAt <= Date.now()) {
      store.deleteAdminSession(row.tokenHash);
      return null;
    }
    if (requiredScope && row.scope !== requiredScope) return null;
    return { ...row, token };
  }

  function requireFullAdminSession(req, res) {
    const session = getAdminSession(req, 'full');
    if (!session) {
      sendJson(res, 401, { error: 'Nicht angemeldet.' });
      return null;
    }
    return session;
  }

  function hasAdminRequestHeader(req) {
    return req.headers['x-admin-request'] === '1';
  }

  async function handleAdminApi(req, res, pathname, url) {
    if (pathname === '/api/admin/status' && req.method === 'GET') {
      const anySession = getAdminSession(req);
      const fullSession = getAdminSession(req, 'full');
      sendJson(res, 200, {
        needsSetup: !store.getAdminUser(),
        authenticated: Boolean(fullSession),
        setupPending: Boolean(anySession && anySession.scope === 'setup'),
        setupUsername: anySession?.scope === 'setup' ? anySession.username : null,
        username: fullSession?.username ?? null,
      });
      return;
    }

    if (pathname === '/api/admin/login' && req.method === 'POST') {
      const ip = getClientIp(req, trustProxy);
      const retryAfterSec = adminLoginRetryAfterSec(ip);
      if (retryAfterSec > 0) {
        sendJson(
          res,
          429,
          { error: 'Zu viele fehlgeschlagene Login-Versuche. Bitte später erneut versuchen.' },
          { 'Retry-After': String(retryAfterSec) }
        );
        return;
      }

      let body;
      try {
        body = await readJsonBody(req);
      } catch (err) {
        sendJson(res, err.statusCode || 400, { error: err.message });
        return;
      }
      const username = typeof body.username === 'string' ? body.username.trim() : '';
      const password = typeof body.password === 'string' ? body.password : '';
      if (!username || !password || username.length > 100 || password.length > 500) {
        sendJson(res, 400, { error: 'Benutzername und Passwort erforderlich.' });
        return;
      }

      const user = store.getAdminUserByUsername(username);
      if (!user) {
        // First-ever login with the one-time credentials from the console:
        // issue a short-lived setup session; the DB user is only created
        // when the password is set in the next step.
        if (
          initialAdmin &&
          !store.getAdminUser() &&
          username === initialAdmin.username &&
          timingSafeStringEqual(password, initialAdmin.password)
        ) {
          adminLoginAttempts.delete(ip);
          startAdminSession(req, res, {
            userId: null,
            username: initialAdmin.username,
            scope: 'setup',
            ttlMs: ADMIN_SETUP_TTL_MS,
          });
          sendJson(res, 200, { needsPasswordSetup: true, username: initialAdmin.username });
          return;
        }
        await verifyAdminPassword(password, DUMMY_PASSWORD_HASH);
        recordFailedAdminLogin(ip);
        sendJson(res, 401, { error: 'Ungültige Zugangsdaten.' });
        return;
      }

      const passwordOk = await verifyAdminPassword(password, user.passwordHash);
      if (!passwordOk) {
        recordFailedAdminLogin(ip);
        sendJson(res, 401, { error: 'Ungültige Zugangsdaten.' });
        return;
      }

      adminLoginAttempts.delete(ip);
      startAdminSession(req, res, {
        userId: user.id,
        username: user.username,
        scope: 'full',
        ttlMs: ADMIN_SESSION_TTL_MS,
      });
      sendJson(res, 200, { authenticated: true, username: user.username });
      return;
    }

    if (pathname === '/api/admin/set-password' && req.method === 'POST') {
      if (!hasAdminRequestHeader(req)) {
        sendJson(res, 403, { error: 'Ungültige Anfrage.' });
        return;
      }
      const session = getAdminSession(req, 'setup');
      if (!session) {
        sendJson(
          res,
          401,
          { error: 'Setup-Sitzung fehlt oder ist abgelaufen. Bitte erneut mit den initialen Zugangsdaten anmelden.' }
        );
        return;
      }

      let body;
      try {
        body = await readJsonBody(req);
      } catch (err) {
        sendJson(res, err.statusCode || 400, { error: err.message });
        return;
      }
      const password = typeof body.password === 'string' ? body.password : '';
      if (password.length < ADMIN_MIN_PASSWORD_LENGTH) {
        sendJson(res, 400, {
          error: `Das Passwort muss mindestens ${ADMIN_MIN_PASSWORD_LENGTH} Zeichen lang sein.`,
        });
        return;
      }
      if (store.getAdminUser()) {
        sendJson(res, 409, { error: 'Admin-Benutzer existiert bereits.' });
        return;
      }

      const passwordHash = await hashAdminPassword(password);
      const created = store.createAdminUser({
        username: session.username || ADMIN_USERNAME,
        passwordHash,
      });
      if (!created) {
        sendJson(res, 409, { error: 'Admin-Benutzer existiert bereits.' });
        return;
      }

      // DB entry now exists: the one-time credentials are void. Replace the
      // setup session with a full session.
      initialAdmin = null;
      store.deleteAdminSession(session.tokenHash);
      startAdminSession(req, res, {
        userId: created.id,
        username: created.username,
        scope: 'full',
        ttlMs: ADMIN_SESSION_TTL_MS,
      });
      sendJson(res, 200, { authenticated: true, username: created.username });
      return;
    }

    if (pathname === '/api/admin/logout' && req.method === 'POST') {
      if (!hasAdminRequestHeader(req)) {
        sendJson(res, 403, { error: 'Ungültige Anfrage.' });
        return;
      }
      const session = getAdminSession(req);
      if (session) store.deleteAdminSession(session.tokenHash);
      clearAdminSessionCookie(res);
      sendNoContent(res, 204);
      return;
    }

    if (pathname === '/api/admin/change-password' && req.method === 'POST') {
      if (!hasAdminRequestHeader(req)) {
        sendJson(res, 403, { error: 'Ungültige Anfrage.' });
        return;
      }
      const session = requireFullAdminSession(req, res);
      if (!session) return;

      let body;
      try {
        body = await readJsonBody(req);
      } catch (err) {
        sendJson(res, err.statusCode || 400, { error: err.message });
        return;
      }
      const currentPassword = typeof body.currentPassword === 'string' ? body.currentPassword : '';
      const newPassword = typeof body.newPassword === 'string' ? body.newPassword : '';
      if (!currentPassword) {
        sendJson(res, 400, { error: 'Aktuelles Passwort erforderlich.' });
        return;
      }
      if (newPassword.length < ADMIN_MIN_PASSWORD_LENGTH) {
        sendJson(res, 400, {
          error: `Das neue Passwort muss mindestens ${ADMIN_MIN_PASSWORD_LENGTH} Zeichen lang sein.`,
        });
        return;
      }

      const user = store.getAdminUser();
      if (!user || user.id !== session.userId) {
        sendJson(res, 401, { error: 'Nicht angemeldet.' });
        return;
      }
      if (!(await verifyAdminPassword(currentPassword, user.passwordHash))) {
        sendJson(res, 401, { error: 'Aktuelles Passwort ist falsch.' });
        return;
      }
      if (newPassword === currentPassword) {
        sendJson(res, 400, {
          error: 'Das neue Passwort muss sich vom aktuellen Passwort unterscheiden.',
        });
        return;
      }

      const passwordHash = await hashAdminPassword(newPassword);
      store.updateAdminPassword(user.id, passwordHash);
      // Keep only the current session; all other sessions are invalidated.
      store.deleteOtherAdminSessions(user.id, session.tokenHash);
      sendJson(res, 200, { ok: true });
      return;
    }

    if (pathname === '/api/admin/me' && req.method === 'GET') {
      const session = requireFullAdminSession(req, res);
      if (!session) return;
      sendJson(res, 200, { username: session.username });
      return;
    }

    if (pathname === '/api/admin/stats' && req.method === 'GET') {
      const session = requireFullAdminSession(req, res);
      if (!session) return;
      sendJson(res, 200, store.getAdminStats());
      return;
    }

    if (pathname === '/api/admin/lists' && req.method === 'GET') {
      const session = requireFullAdminSession(req, res);
      if (!session) return;
      const limit = Number.parseInt(url.searchParams.get('limit') || '100', 10);
      const offset = Number.parseInt(url.searchParams.get('offset') || '0', 10);
      const sort = url.searchParams.get('sort') || 'updatedAt';
      const order = url.searchParams.get('order') || 'desc';
      sendJson(res, 200, store.listListsForAdmin({ limit, offset, sort, order }));
      return;
    }

    if (pathname === '/api/admin/lists/delete' && req.method === 'POST') {
      if (!hasAdminRequestHeader(req)) {
        sendJson(res, 403, { error: 'Ungültige Anfrage.' });
        return;
      }
      const session = requireFullAdminSession(req, res);
      if (!session) return;

      let body;
      try {
        body = await readJsonBody(req);
      } catch (err) {
        sendJson(res, err.statusCode || 400, { error: err.message });
        return;
      }
      const ids = body.ids;
      if (
        !Array.isArray(ids) ||
        ids.length < 1 ||
        ids.length > 500 ||
        ids.some((id) => typeof id !== 'string' || !/^[A-Za-z0-9_-]{16,64}$/.test(id))
      ) {
        sendJson(res, 400, { error: 'ids muss eine Liste von 1 bis 500 gültigen Listen-IDs sein.' });
        return;
      }

      const deleted = [];
      const missing = [];
      for (const id of [...new Set(ids)]) {
        if (store.deleteList(id)) {
          deleted.push(id);
          broadcast(id, 'deleted', { deleted: true });
        } else {
          missing.push(id);
        }
      }
      sendJson(res, 200, { deleted, missing, deletedCount: deleted.length });
      return;
    }

    const adminListMetaMatch = /^\/api\/admin\/lists\/([^/]+)$/.exec(pathname);
    if (adminListMetaMatch && req.method === 'GET') {
      const session = requireFullAdminSession(req, res);
      if (!session) return;
      const listId = adminListMetaMatch[1];
      if (!/^[A-Za-z0-9_-]{16,64}$/.test(listId)) {
        sendJson(res, 404, { error: 'Liste nicht gefunden.' });
        return;
      }
      const meta = store.getListMetaForAdmin(listId);
      if (!meta) {
        sendJson(res, 404, { error: 'Liste nicht gefunden.' });
        return;
      }
      sendJson(res, 200, meta);
      return;
    }

    sendJson(res, 404, { error: 'Admin-Endpunkt nicht gefunden.' });
  }

  async function handleApi(req, res, pathname) {
    const ip = getClientIp(req, trustProxy);
    const limit = rateLimiter.check(ip);
    if (!limit.allowed) {
      sendJson(
        res,
        429,
        { error: 'Zu viele Anfragen. Bitte kurz warten.' },
        { 'Retry-After': String(limit.retryAfterSec) }
      );
      return;
    }

    if (pathname === '/api/health' && req.method === 'GET') {
      sendJson(res, 200, { ok: true });
      return;
    }

    // POST /api/lists -> create new encrypted list
    if (pathname === '/api/lists' && req.method === 'POST') {
      const token = extractBearerToken(req.headers.authorization);
      if (!token) {
        sendJson(res, 401, { error: 'Fehlender oder ungültiger Authentifizierungs-Token.' });
        return;
      }

      let body;
      try {
        body = await readJsonBody(req);
      } catch (err) {
        sendJson(res, err.statusCode || 400, { error: err.message });
        return;
      }

      const { id, iv, ciphertext } = body;
      if (!isValidListId(id)) {
        sendJson(res, 400, { error: 'Ungültige Listen-ID.' });
        return;
      }

      const blobCheck = validateEncryptedBlob(iv, ciphertext);
      if (!blobCheck.ok) {
        sendJson(res, 400, { error: blobCheck.error });
        return;
      }

      const result = store.createList({
        id,
        authHash: hashAuthToken(token),
        iv,
        ciphertext,
        sizeBytes: blobCheck.sizeBytes,
      });

      if (!result.created) {
        sendJson(res, 409, { error: 'Diese Listen-ID existiert bereits.' });
        return;
      }

      sendJson(
        res,
        201,
        {
          id: result.list.id,
          version: result.list.version,
          updatedAt: result.list.updatedAt,
        },
        { ETag: `"v${result.list.version}"` }
      );
      return;
    }

    // GET /api/lists/:id/events -> SSE notifications (zero-content)
    const eventsMatch = /^\/api\/lists\/([^/]+)\/events$/.exec(pathname);
    if (eventsMatch && req.method === 'GET') {
      const listId = eventsMatch[1];
      if (!isValidListId(listId)) {
        sendJson(res, 400, { error: 'Ungültige Listen-ID.' });
        return;
      }
      const row = authenticateExistingList(req, res, listId);
      if (!row) return;

      applySecurityHeaders(res, {
        'Content-Type': 'text/event-stream; charset=utf-8',
        'Cache-Control': 'no-cache, no-transform',
        Connection: 'keep-alive',
        'X-Accel-Buffering': 'no',
      });
      res.writeHead(200);
      res.flushHeaders?.();
      res.write(`event: ready\ndata: ${JSON.stringify({ version: row.version, updatedAt: row.updated_at })}\n\n`);

      let set = subscribers.get(listId);
      if (!set) {
        set = new Set();
        subscribers.set(listId, set);
      }
      set.add(res);

      const hb = setInterval(() => {
        try {
          res.write(': heartbeat\n\n');
        } catch {
          clearInterval(hb);
        }
      }, heartbeatMs);
      hb.unref();

      const cleanup = () => {
        clearInterval(hb);
        const currentSet = subscribers.get(listId);
        if (currentSet) {
          currentSet.delete(res);
          if (currentSet.size === 0) {
            subscribers.delete(listId);
          }
        }
      };

      req.on('close', cleanup);
      res.on('error', cleanup);
      return;
    }

    // /api/lists/:id -> GET, PUT, DELETE
    const listMatch = /^\/api\/lists\/([^/]+)$/.exec(pathname);
    if (listMatch) {
      const listId = listMatch[1];
      if (!isValidListId(listId)) {
        sendJson(res, 400, { error: 'Ungültige Listen-ID.' });
        return;
      }

      if (req.method === 'GET') {
        const row = authenticateExistingList(req, res, listId);
        if (!row) return;

        const etag = `"v${row.version}"`;
        if (req.headers['if-none-match'] === etag) {
          sendNoContent(res, 304, { ETag: etag });
          return;
        }

        sendJson(
          res,
          200,
          {
            id: row.id,
            version: row.version,
            iv: row.iv,
            ciphertext: row.ciphertext,
            updatedAt: row.updated_at,
          },
          { ETag: etag }
        );
        return;
      }

      if (req.method === 'PUT') {
        const row = authenticateExistingList(req, res, listId);
        if (!row) return;

        let body;
        try {
          body = await readJsonBody(req);
        } catch (err) {
          sendJson(res, err.statusCode || 400, { error: err.message });
          return;
        }

        const { expectedVersion, iv, ciphertext } = body;
        if (!isValidVersion(expectedVersion)) {
          sendJson(res, 400, { error: 'Ungültige erwartete Versionsnummer.' });
          return;
        }

        const blobCheck = validateEncryptedBlob(iv, ciphertext);
        if (!blobCheck.ok) {
          sendJson(res, 400, { error: blobCheck.error });
          return;
        }

        const result = store.updateList({
          id: listId,
          expectedVersion,
          iv,
          ciphertext,
          sizeBytes: blobCheck.sizeBytes,
        });

        if (!result.updated) {
          if (!result.list) {
            sendJson(res, 404, { error: 'Liste nicht gefunden.' });
            return;
          }
          sendJson(
            res,
            409,
            {
              error: 'Versionskonflikt – Liste wurde inzwischen geändert.',
              current: result.list,
            },
            { ETag: `"v${result.list.version}"` }
          );
          return;
        }

        broadcast(listId, 'update', {
          version: result.list.version,
          updatedAt: result.list.updatedAt,
        });

        sendJson(
          res,
          200,
          {
            id: result.list.id,
            version: result.list.version,
            updatedAt: result.list.updatedAt,
          },
          { ETag: `"v${result.list.version}"` }
        );
        return;
      }

      if (req.method === 'DELETE') {
        const row = authenticateExistingList(req, res, listId);
        if (!row) return;

        store.deleteList(listId);
        broadcast(listId, 'deleted', { deleted: true });
        sendNoContent(res, 204);
        return;
      }

      sendJson(res, 405, { error: 'Methode nicht erlaubt.' });
      return;
    }

    sendJson(res, 404, { error: 'API-Endpunkt nicht gefunden.' });
  }

  const server = http.createServer((req, res) => {
    let url;
    try {
      url = new URL(req.url || '/', 'http://localhost');
    } catch {
      sendJson(res, 400, { error: 'Ungültige URL.' });
      return;
    }

    if (url.pathname.startsWith('/api/admin/')) {
      handleAdminApi(req, res, url.pathname, url).catch(() => {
        if (!res.headersSent) {
          sendJson(res, 500, { error: 'Interner Serverfehler.' });
        } else {
          res.end();
        }
      });
      return;
    }

    if (url.pathname.startsWith('/api/')) {
      handleApi(req, res, url.pathname).catch(() => {
        if (!res.headersSent) {
          sendJson(res, 500, { error: 'Interner Serverfehler.' });
        } else {
          res.end();
        }
      });
      return;
    }

    serveStaticFile(req, res, publicDir, url.pathname);
  });

  function closeAll() {
    for (const [, set] of subscribers) {
      for (const clientRes of set) {
        try {
          clientRes.end();
        } catch {
          // ignore
        }
      }
    }
    subscribers.clear();
    rateLimiter.stop();
    return new Promise((resolve) => {
      server.close(() => {
        store.close();
        resolve();
      });
    });
  }

  return { server, store, closeAll, getInitialAdminCredentials };
}

const isDirectRun =
  process.argv[1] && path.resolve(process.argv[1]) === path.resolve(__filename);

if (isDirectRun) {
  const port = Number.parseInt(process.env.PORT || '3000', 10);
  const host = process.env.HOST || '127.0.0.1';
  const { server, closeAll, getInitialAdminCredentials } = createAppServer();

  server.listen(port, host, () => {
    console.log(`Einkaufsliste E2EE-Server läuft auf http://${host}:${port}`);
    const initial = getInitialAdminCredentials();
    if (initial) {
      console.log('Kein Admin-Benutzer in der Datenbank vorhanden. Erster Login:');
      console.log(`  Benutzername: ${initial.username}`);
      console.log(`  Einmal-Passwort: ${initial.password}`);
      console.log('  Beim ersten Login wirst du aufgefordert, ein eigenes Passwort zu vergeben.');
      console.log('  (Admin-Oberfläche: admin.html im selben Unterpfad wie die App)');
    }
  });

  const shutdown = () => {
    closeAll().finally(() => process.exit(0));
  };
  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
}
