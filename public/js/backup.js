import { normalizeListDoc } from './merge.js';
import { translate as t } from './i18n.js';


// Backup / Restore / plaintext export support.
//
// Backup format (contains the list secrets!):
//   {
//     "format": "einkaufsliste-backup",
//     "version": 1,
//     "exportedAt": "<ISO timestamp>",
//     "lists": [ { "listId": "...", "masterKey": "..." }, ... ]
//   }
//
// Plaintext export format (all list contents in the clear):
//   {
//     "format": "einkaufsliste-export",
//     "version": 1,
//     "exportedAt": "<ISO timestamp>",
//     "lists": [ { "listId": "...", "version": n, "doc": { ...list document... } }, ... ]
//   }

export const BACKUP_FORMAT = 'einkaufsliste-backup';
export const EXPORT_FORMAT = 'einkaufsliste-export';
export const BACKUP_VERSION = 1;

const LIST_ID_RE = /^[A-Za-z0-9_-]{16,64}$/;
const MASTER_KEY_RE = /^[A-Za-z0-9_-]{43}$/;

function isPlainObject(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

// entries: [{ listId, masterKey }, ...] -> backup object.
// Only valid credential pairs are included; duplicates by listId+masterKey
// collapse to the first occurrence.
export function buildBackup(entries, now = Date.now()) {
  const seen = new Set();
  const lists = [];
  for (const entry of Array.isArray(entries) ? entries : []) {
    const listId = typeof entry?.listId === 'string' ? entry.listId.trim() : '';
    const masterKey = typeof entry?.masterKey === 'string' ? entry.masterKey.trim() : '';
    if (!LIST_ID_RE.test(listId) || !MASTER_KEY_RE.test(masterKey)) continue;
    const key = `${listId}|${masterKey}`;
    if (seen.has(key)) continue;
    seen.add(key);
    lists.push({ listId, masterKey });
  }
  return {
    format: BACKUP_FORMAT,
    version: BACKUP_VERSION,
    exportedAt: new Date(now).toISOString(),
    lists,
  };
}

// Parses backup data (already JSON-parsed by the caller). Accepts the
// document format above as well as a plain array of credential objects
// ({ listId|id, masterKey|key }). Returns { credentials, errors } where
// credentials contains the valid, de-duplicated { listId, masterKey }
// pairs and errors describes every skipped entry. Throws on data that is
// neither a backup object nor an array.
export function parseBackup(data) {
  let rawEntries = null;
  if (Array.isArray(data)) {
    rawEntries = data;
  } else if (isPlainObject(data) && (Array.isArray(data.lists) || Array.isArray(data.entries))) {
    rawEntries = data.lists || data.entries;
  }
  if (!rawEntries) {
    throw new Error(t('backupErrInvalidFormat'));
  }

  const credentials = [];
  const errors = [];
  const byListId = new Map();
  rawEntries.forEach((raw, index) => {
    const label = `Eintrag ${index + 1}`;
    if (!isPlainObject(raw)) {
      errors.push(t('backupErrNotObject', { label }));
      return;
    }
    const listId = String(raw.listId ?? raw.id ?? '').trim();
    const masterKey = String(raw.masterKey ?? raw.key ?? '').trim();
    if (!LIST_ID_RE.test(listId)) {
      errors.push(t('backupErrInvalidListId', { label }));
      return;
    }
    if (!MASTER_KEY_RE.test(masterKey)) {
      errors.push(t('backupErrInvalidMasterKey', { label, listId }));
      return;
    }
    const existing = byListId.get(listId);
    if (existing) {
      if (existing.masterKey === masterKey) return; // exact duplicate: skip silently
      errors.push(t('backupErrConflictingKey', { label, listId }));
      return;
    }
    const credential = { listId, masterKey };
    byListId.set(listId, credential);
    credentials.push(credential);
  });

  return { credentials, errors };
}

// entries: [{ listId, version, doc }] with already-decrypted documents ->
// plaintext export object holding the full normalized document per list
// (exactly what the server stores encrypted, in the clear).
export function buildPlaintextExport(entries, now = Date.now()) {
  const lists = [];
  for (const entry of Array.isArray(entries) ? entries : []) {
    if (!entry || typeof entry.listId !== 'string' || !entry.listId) continue;
    lists.push({
      listId: entry.listId,
      version: Number.isFinite(entry.version) ? entry.version : 0,
      doc: normalizeListDoc(entry.doc),
    });
  }
  return {
    format: EXPORT_FORMAT,
    version: BACKUP_VERSION,
    exportedAt: new Date(now).toISOString(),
    lists,
  };
}
