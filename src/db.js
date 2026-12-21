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

    close() {
      db.close();
    },
  };
}
