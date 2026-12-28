import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';

export function createListStore(dbPath = './data/einkaufsliste.sqlite') {
  if (dbPath !== ':memory:') {
    const dir = path.dirname(path.resolve(dbPath));
    fs.mkdirSync(dir, { recursive: true });
  }

  const db = new DatabaseSync(dbPath);
  if (dbPath !== ':memory:') {
    db.exec('PRAGMA journal_mode = WAL;');
  }
  db.exec('PRAGMA busy_timeout = 5000;');
  db.exec('PRAGMA foreign_keys = ON;');
  db.exec(`
    CREATE TABLE IF NOT EXISTS lists (
      id TEXT PRIMARY KEY,
      auth_hash TEXT NOT NULL,
      version INTEGER NOT NULL,
      iv TEXT NOT NULL,
      ciphertext TEXT NOT NULL,
      size_bytes INTEGER NOT NULL,
      created_at INTEGER NOT NULL,
      updated_at INTEGER NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_lists_updated_at ON lists (updated_at);
    CREATE TABLE IF NOT EXISTS admin_users (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      username TEXT NOT NULL UNIQUE,
      password_hash TEXT NOT NULL,
      created_at INTEGER NOT NULL,
      updated_at INTEGER NOT NULL
    );
    CREATE TABLE IF NOT EXISTS admin_sessions (
      token_hash TEXT PRIMARY KEY,
      user_id INTEGER REFERENCES admin_users(id) ON DELETE CASCADE,
      username TEXT,
      scope TEXT NOT NULL DEFAULT 'full',
      created_at INTEGER NOT NULL,
      expires_at INTEGER NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_admin_sessions_expires ON admin_sessions(expires_at);
    CREATE INDEX IF NOT EXISTS idx_admin_sessions_user ON admin_sessions(user_id);
  `);

  const stmtInsert = db.prepare(`
    INSERT INTO lists (id, auth_hash, version, iv, ciphertext, size_bytes, created_at, updated_at)
    VALUES (?, ?, 1, ?, ?, ?, ?, ?)
  `);

  const stmtGetById = db.prepare(`
    SELECT id, auth_hash, version, iv, ciphertext, size_bytes, created_at, updated_at
    FROM lists
    WHERE id = ?
  `);

  const stmtUpdateConditional = db.prepare(`
    UPDATE lists
    SET version = version + 1,
        iv = ?,
        ciphertext = ?,
        size_bytes = ?,
        updated_at = ?
    WHERE id = ? AND version = ?
  `);

  const stmtDelete = db.prepare('DELETE FROM lists WHERE id = ?');
  const stmtPrune = db.prepare('DELETE FROM lists WHERE updated_at < ?');

  const stmtGetAdminUser = db.prepare(`
    SELECT id, username, password_hash, created_at, updated_at
    FROM admin_users ORDER BY id ASC LIMIT 1
  `);
  const stmtGetAdminUserByUsername = db.prepare(`
    SELECT id, username, password_hash, created_at, updated_at
    FROM admin_users WHERE username = ?
  `);
  const stmtInsertAdminUser = db.prepare(`
    INSERT INTO admin_users (username, password_hash, created_at, updated_at)
    VALUES (?, ?, ?, ?)
  `);
  const stmtUpdateAdminPassword = db.prepare(`
    UPDATE admin_users SET password_hash = ?, updated_at = ? WHERE id = ?
  `);
  const stmtInsertAdminSession = db.prepare(`
    INSERT INTO admin_sessions (token_hash, user_id, username, scope, created_at, expires_at)
    VALUES (?, ?, ?, ?, ?, ?)
  `);
  const stmtGetAdminSession = db.prepare(`
    SELECT s.token_hash, s.user_id, s.username AS session_username, s.scope,
           s.created_at, s.expires_at, u.username AS user_username
    FROM admin_sessions s
    LEFT JOIN admin_users u ON u.id = s.user_id
    WHERE s.token_hash = ?
  `);
  const stmtDeleteAdminSession = db.prepare('DELETE FROM admin_sessions WHERE token_hash = ?');
  const stmtDeleteOtherAdminSessions = db.prepare(`
    DELETE FROM admin_sessions WHERE user_id = ? AND token_hash != ?
  `);
  const stmtPruneAdminSessions = db.prepare('DELETE FROM admin_sessions WHERE expires_at <= ?');
  const stmtAdminListStats = db.prepare(`
    SELECT COUNT(*) AS total,
           COALESCE(SUM(size_bytes), 0) AS total_bytes,
           MIN(size_bytes) AS min_bytes,
           MAX(size_bytes) AS max_bytes,
           AVG(size_bytes) AS avg_bytes,
           MIN(created_at) AS first_created_at,
           MAX(updated_at) AS last_updated_at
    FROM lists
  `);
  const stmtAdminActivityStats = db.prepare(`
    SELECT
      SUM(CASE WHEN created_at >= ? THEN 1 ELSE 0 END) AS created_24h,
      SUM(CASE WHEN created_at >= ? THEN 1 ELSE 0 END) AS created_7d,
      SUM(CASE WHEN updated_at >= ? THEN 1 ELSE 0 END) AS updated_24h,
      SUM(CASE WHEN updated_at >= ? THEN 1 ELSE 0 END) AS updated_7d,
      SUM(CASE WHEN updated_at < ? THEN 1 ELSE 0 END) AS inactive_30d
    FROM lists
  `);
  const stmtGetListMetaForAdmin = db.prepare(`
    SELECT id, version, size_bytes, created_at, updated_at
    FROM lists WHERE id = ?
  `);
  const stmtCountLists = db.prepare('SELECT COUNT(*) AS total FROM lists');
  const stmtPageCount = db.prepare('PRAGMA page_count');
  const stmtPageSize = db.prepare('PRAGMA page_size');

  function mapPublicRow(row) {
    if (!row) return null;
    return {
      id: row.id,
      version: row.version,
      iv: row.iv,
      ciphertext: row.ciphertext,
      updatedAt: row.updated_at,
    };
  }

  return {
    createList({ id, authHash, iv, ciphertext, sizeBytes, now = Date.now() }) {
      try {
        stmtInsert.run(id, authHash, iv, ciphertext, sizeBytes, now, now);
        return {
          created: true,
          list: {
            id,
            version: 1,
            iv,
            ciphertext,
            updatedAt: now,
          },
        };
      } catch (err) {
        if (String(err?.message || '').includes('UNIQUE constraint')) {
          return { created: false };
        }
        throw err;
      }
    },

    getListRaw(id) {
      return stmtGetById.get(id) ?? null;
    },

    getListPublic(id) {
      return mapPublicRow(stmtGetById.get(id));
    },

    updateList({ id, expectedVersion, iv, ciphertext, sizeBytes, now = Date.now() }) {
      const result = stmtUpdateConditional.run(iv, ciphertext, sizeBytes, now, id, expectedVersion);
      const current = stmtGetById.get(id);
      if (result.changes === 1) {
        return {
          updated: true,
          list: mapPublicRow(current),
        };
      }
      return {
        updated: false,
        list: mapPublicRow(current),
      };
    },

    deleteList(id) {
      const result = stmtDelete.run(id);
      return result.changes > 0;
    },

    pruneInactiveLists(retentionDays, now = Date.now()) {
      if (!Number.isFinite(retentionDays) || retentionDays <= 0) {
        return 0;
      }
      const cutoff = now - Math.floor(retentionDays * 86_400_000);
      const result = stmtPrune.run(cutoff);
      return Number(result.changes || 0);
    },

    // --- Admin (single user, cookie sessions) -----------------------------
    // Password hashes are produced by the server (scrypt, see server.js);
    // the store only persists the resulting string.

    getAdminUser() {
      const row = stmtGetAdminUser.get();
      if (!row) return null;
      return {
        id: row.id,
        username: row.username,
        passwordHash: row.password_hash,
        createdAt: row.created_at,
        updatedAt: row.updated_at,
      };
    },

    getAdminUserByUsername(username) {
      const row = stmtGetAdminUserByUsername.get(username);
      if (!row) return null;
      return {
        id: row.id,
        username: row.username,
        passwordHash: row.password_hash,
        createdAt: row.created_at,
        updatedAt: row.updated_at,
      };
    },

    createAdminUser({ username, passwordHash, now = Date.now() }) {
      try {
        stmtInsertAdminUser.run(username, passwordHash, now, now);
        return this.getAdminUserByUsername(username);
      } catch (err) {
        if (String(err?.message || '').includes('UNIQUE constraint')) {
          return null;
        }
        throw err;
      }
    },

    updateAdminPassword(userId, passwordHash, now = Date.now()) {
      const result = stmtUpdateAdminPassword.run(passwordHash, now, userId);
      return result.changes > 0;
    },

    createAdminSession({ tokenHash, userId = null, username = null, scope, expiresAt, now = Date.now() }) {
      stmtInsertAdminSession.run(tokenHash, userId, username, scope, now, expiresAt);
    },

    getAdminSession(tokenHash) {
      const row = stmtGetAdminSession.get(tokenHash);
      if (!row) return null;
      return {
        tokenHash: row.token_hash,
        userId: row.user_id,
        username: row.user_username ?? row.session_username ?? null,
        scope: row.scope,
        createdAt: row.created_at,
        expiresAt: row.expires_at,
      };
    },

    deleteAdminSession(tokenHash) {
      stmtDeleteAdminSession.run(tokenHash);
    },

    deleteOtherAdminSessions(userId, keepTokenHash) {
      if (userId === null || userId === undefined) return;
      stmtDeleteOtherAdminSessions.run(userId, keepTokenHash);
    },

    pruneExpiredAdminSessions(now = Date.now()) {
      const result = stmtPruneAdminSessions.run(now);
      return Number(result.changes || 0);
    },

    getAdminStats(now = Date.now()) {
      const agg = stmtAdminListStats.get();
      const act = stmtAdminActivityStats.get(
        now - 86_400_000,
        now - 7 * 86_400_000,
        now - 86_400_000,
        now - 7 * 86_400_000,
        now - 30 * 86_400_000
      );
      const pageCount = stmtPageCount.get()?.page_count ?? 0;
      const pageSize = stmtPageSize.get()?.page_size ?? 0;
      return {
        lists: {
          total: Number(agg?.total || 0),
          totalBytes: Number(agg?.total_bytes || 0),
          minBytes: agg?.min_bytes ?? null,
          maxBytes: agg?.max_bytes ?? null,
          avgBytes: agg?.avg_bytes === null || agg?.avg_bytes === undefined
            ? null
            : Math.round(Number(agg.avg_bytes)),
        },
        activity: {
          created24h: Number(act?.created_24h || 0),
          created7d: Number(act?.created_7d || 0),
          updated24h: Number(act?.updated_24h || 0),
          updated7d: Number(act?.updated_7d || 0),
          inactive30d: Number(act?.inactive_30d || 0),
        },
        period: {
          firstCreatedAt: agg?.first_created_at ?? null,
          lastUpdatedAt: agg?.last_updated_at ?? null,
        },
        databaseBytes: Number(pageCount) * Number(pageSize),
      };
    },

    listListsForAdmin({ limit = 100, offset = 0, sort = 'updatedAt', order = 'desc' } = {}) {
      const safeLimit = Math.max(1, Math.min(500, Math.floor(limit) || 100));
      const safeOffset = Math.max(0, Math.floor(offset) || 0);
      // Whitelisted column/direction only – safe to interpolate into ORDER BY.
      const sortColumns = {
        id: 'id',
        version: 'version',
        sizeBytes: 'size_bytes',
        createdAt: 'created_at',
        updatedAt: 'updated_at',
      };
      const column = sortColumns[sort] || sortColumns.updatedAt;
      const direction = order === 'asc' ? 'ASC' : 'DESC';
      const sortBy = Object.keys(sortColumns).find((k) => sortColumns[k] === column);
      const stmt = db.prepare(`
        SELECT id, version, size_bytes, created_at, updated_at
        FROM lists ORDER BY ${column} ${direction}, id ASC LIMIT ? OFFSET ?
      `);
      const rows = stmt.all(safeLimit, safeOffset);
      const total = stmtCountLists.get()?.total ?? 0;
      return {
        total: Number(total),
        limit: safeLimit,
        offset: safeOffset,
        sortBy,
        order: direction === 'ASC' ? 'asc' : 'desc',
        lists: rows.map((row) => ({
          id: row.id,
          version: row.version,
          sizeBytes: row.size_bytes,
          createdAt: row.created_at,
          updatedAt: row.updated_at,
        })),
      };
    },

    getListMetaForAdmin(id) {
      const row = stmtGetListMetaForAdmin.get(id);
      if (!row) return null;
      return {
        id: row.id,
        version: row.version,
        sizeBytes: row.size_bytes,
        createdAt: row.created_at,
        updatedAt: row.updated_at,
      };
    },

    close() {
      db.close();
    },
  };
}
