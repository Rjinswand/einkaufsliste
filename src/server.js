import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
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
  rateLimitMax = Number.parseInt(process.env.RATE_LIMIT_MAX || '180', 10),
  rateLimitWindowMs = Number.parseInt(process.env.RATE_LIMIT_WINDOW_MS || '60000', 10),
  retentionDays = Number.parseInt(process.env.RETENTION_DAYS || '0', 10),
  trustProxy = process.env.TRUST_PROXY === '1',
  heartbeatMs = 25_000,
} = {}) {
  const store = createListStore(dbPath);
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

  return { server, store, closeAll };
}

const isDirectRun =
  process.argv[1] && path.resolve(process.argv[1]) === path.resolve(__filename);

if (isDirectRun) {
  const port = Number.parseInt(process.env.PORT || '3000', 10);
  const host = process.env.HOST || '127.0.0.1';
  const { server, closeAll } = createAppServer();

  server.listen(port, host, () => {
    console.log(`Einkaufsliste E2EE-Server läuft auf http://${host}:${port}`);
  });

  const shutdown = () => {
    closeAll().finally(() => process.exit(0));
  };
  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
}
