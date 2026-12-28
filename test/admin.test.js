import { after, before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createAppServer } from '../src/server.js';
import {
  deriveSecrets,
  encryptListPayload,
  generateListCredentials,
} from '../public/js/crypto.js';

const TEMP_PASSWORD = 'einmalpasswort-test';
const ADMIN_PASSWORD = 'mein-admin-passwort-1';
const NEW_PASSWORD = 'mein-admin-passwort-2';

let app;
let server;
let store;
let closeAll;
let baseUrl;
let dbPath;
let tmpDir;
let firstClosed = false;
let setupCookie = '';
let fullCookie = '';

function cookieFrom(res) {
  const setCookies = res.headers.getSetCookie?.() || [];
  return (setCookies[0] || res.headers.get('set-cookie') || '').split(';')[0];
}

async function adminReq(pathname, { method = 'GET', body, cookie, omitAdminHeader = false } = {}) {
  const res = await fetch(`${baseUrl}${pathname}`, {
    method,
    headers: {
      'Content-Type': 'application/json',
      ...(omitAdminHeader ? {} : { 'X-Admin-Request': '1' }),
      ...(cookie ? { Cookie: cookie } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  let data = null;
  try {
    data = await res.json();
  } catch {
    // empty body
  }
  return { status: res.status, data, res };
}

before(async () => {
  tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'einkaufsliste-admin-'));
  dbPath = path.join(tmpDir, 'admin.sqlite');
  app = createAppServer({
    dbPath,
    rateLimitMax: 1000,
    initialAdminPassword: TEMP_PASSWORD,
  });
  server = app.server;
  store = app.store;
  closeAll = app.closeAll;
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  baseUrl = `http://127.0.0.1:${server.address().port}`;
});

after(async () => {
  if (!firstClosed) await closeAll();
  fs.rmSync(tmpDir, { recursive: true, force: true });
});

describe('admin area (initial credentials, setup, sessions, stats)', () => {
  it('exposes initial credentials only while no admin user exists in the DB', async () => {
    const initial = app.getInitialAdminCredentials();
    assert.ok(initial);
    assert.equal(initial.username, 'admin');
    assert.equal(initial.password, TEMP_PASSWORD);
    assert.equal(store.getAdminUser(), null);

    const status = await adminReq('/api/admin/status');
    assert.equal(status.status, 200);
    assert.equal(status.data.needsSetup, true);
    assert.equal(status.data.authenticated, false);
  });

  it('rejects unauthenticated access to stats, list overview and profile', async () => {
    assert.equal((await adminReq('/api/admin/stats')).status, 401);
    assert.equal((await adminReq('/api/admin/lists')).status, 401);
    assert.equal((await adminReq('/api/admin/me')).status, 401);
  });

  it('first login with the one-time password only yields a setup session', async () => {
    const wrong = await adminReq('/api/admin/login', {
      method: 'POST',
      body: { username: 'admin', password: 'falsch' },
    });
    assert.equal(wrong.status, 401);

    const login = await adminReq('/api/admin/login', {
      method: 'POST',
      body: { username: 'admin', password: TEMP_PASSWORD },
    });
    assert.equal(login.status, 200);
    assert.equal(login.data.needsPasswordSetup, true);
    setupCookie = cookieFrom(login.res);
    assert.ok(setupCookie.startsWith('admin_session='));

    // Setup session is not enough for real admin endpoints.
    assert.equal((await adminReq('/api/admin/stats', { cookie: setupCookie })).status, 401);

    // Mutating endpoints require the X-Admin-Request header.
    const noHeader = await adminReq('/api/admin/set-password', {
      method: 'POST',
      body: { password: ADMIN_PASSWORD },
      cookie: setupCookie,
      omitAdminHeader: true,
    });
    assert.equal(noHeader.status, 403);

    // Too-short passwords are rejected and must not create the DB entry.
    const short = await adminReq('/api/admin/set-password', {
      method: 'POST',
      body: { password: 'kurz' },
      cookie: setupCookie,
    });
    assert.equal(short.status, 400);
    assert.equal(store.getAdminUser(), null);
  });

  it('creates the DB user only when the password is set (scrypt hash, no plaintext)', async () => {
    const res = await adminReq('/api/admin/set-password', {
      method: 'POST',
      body: { password: ADMIN_PASSWORD },
      cookie: setupCookie,
    });
    assert.equal(res.status, 200);
    assert.equal(res.data.authenticated, true);
    assert.equal(res.data.username, 'admin');
    fullCookie = cookieFrom(res.res);
    assert.ok(fullCookie.startsWith('admin_session='));

    const user = store.getAdminUser();
    assert.ok(user);
    assert.equal(user.username, 'admin');
    assert.ok(user.passwordHash.startsWith('scrypt$16384$8$1$'));
    assert.ok(!user.passwordHash.includes(ADMIN_PASSWORD));
    assert.equal(app.getInitialAdminCredentials(), null);

    // The setup session was replaced by the full session.
    assert.equal((await adminReq('/api/admin/stats', { cookie: setupCookie })).status, 401);
  });

  it('stats and list overview expose metadata only (no ciphertext or auth hashes)', async () => {
    const { listId, masterKey } = generateListCredentials();
    const { encKey, authToken } = await deriveSecrets(masterKey);
    const doc = {
      schema: 2,
      kind: 'shopping',
      title: 'Admin-Stats-Test',
      customCategories: [],
      items: [{ id: 'i1', name: 'Milch', qty: '2 L', category: 'supermarkt', note: '', checked: false, priority: null, sortOrder: 1, createdAt: 1, updatedAt: 1, deletedAt: null }],
    };
    const blob = await encryptListPayload(encKey, listId, doc);
    const createRes = await fetch(`${baseUrl}/api/lists`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${authToken}` },
      body: JSON.stringify({ id: listId, ...blob }),
    });
    assert.equal(createRes.status, 201);

    const stats = await adminReq('/api/admin/stats', { cookie: fullCookie });
    assert.equal(stats.status, 200);
    assert.ok(stats.data.lists.total >= 1);
    assert.ok(stats.data.lists.totalBytes > 0);
    assert.equal(typeof stats.data.activity.updated24h, 'number');
    assert.ok(stats.data.databaseBytes > 0);

    const lists = await adminReq('/api/admin/lists?limit=10&offset=0', { cookie: fullCookie });
    assert.equal(lists.status, 200);
    assert.ok(lists.data.total >= 1);
    const row = lists.data.lists.find((l) => l.id === listId);
    assert.ok(row);
    assert.equal(row.version, 1);
    assert.ok(row.sizeBytes > 0);
    assert.ok(!('ciphertext' in row));
    assert.ok(!('authHash' in row));
    assert.ok(!('iv' in row));
  });

  it('login with the chosen password works; wrong passwords are rejected', async () => {
    const wrong = await adminReq('/api/admin/login', {
      method: 'POST',
      body: { username: 'admin', password: 'nicht-das-passwort' },
    });
    assert.equal(wrong.status, 401);

    const login = await adminReq('/api/admin/login', {
      method: 'POST',
      body: { username: 'admin', password: ADMIN_PASSWORD },
    });
    assert.equal(login.status, 200);
    assert.equal(login.data.authenticated, true);
    fullCookie = cookieFrom(login.res);
  });

  it('password change validates the current password and invalidates other sessions', async () => {
    // Second concurrent session that must be invalidated by the change.
    const secondLogin = await adminReq('/api/admin/login', {
      method: 'POST',
      body: { username: 'admin', password: ADMIN_PASSWORD },
    });
    assert.equal(secondLogin.status, 200);
    const otherCookie = cookieFrom(secondLogin.res);

    const wrongCurrent = await adminReq('/api/admin/change-password', {
      method: 'POST',
      body: { currentPassword: 'falsch', newPassword: NEW_PASSWORD },
      cookie: fullCookie,
    });
    assert.equal(wrongCurrent.status, 401);

    const samePassword = await adminReq('/api/admin/change-password', {
      method: 'POST',
      body: { currentPassword: ADMIN_PASSWORD, newPassword: ADMIN_PASSWORD },
      cookie: fullCookie,
    });
    assert.equal(samePassword.status, 400);

    const changed = await adminReq('/api/admin/change-password', {
      method: 'POST',
      body: { currentPassword: ADMIN_PASSWORD, newPassword: NEW_PASSWORD },
      cookie: fullCookie,
    });
    assert.equal(changed.status, 200);

    // Other session invalidated, current session kept.
    assert.equal((await adminReq('/api/admin/stats', { cookie: otherCookie })).status, 401);
    assert.equal((await adminReq('/api/admin/stats', { cookie: fullCookie })).status, 200);

    // Old password no longer works, the new one does.
    const oldLogin = await adminReq('/api/admin/login', {
      method: 'POST',
      body: { username: 'admin', password: ADMIN_PASSWORD },
    });
    assert.equal(oldLogin.status, 401);
    const newLogin = await adminReq('/api/admin/login', {
      method: 'POST',
      body: { username: 'admin', password: NEW_PASSWORD },
    });
    assert.equal(newLogin.status, 200);
  });

  it('sorts the list overview by every field, serves metadata by id, and bulk-deletes lists', async () => {
    async function createTestList(title, filler) {
      const creds = generateListCredentials();
      const secrets = await deriveSecrets(creds.masterKey);
      const doc = {
        schema: 2,
        kind: 'shopping',
        title,
        customCategories: [],
        items: [{ id: 'i1', name: filler, qty: '', category: 'other', note: '', checked: false, priority: null, sortOrder: 1, createdAt: 1, updatedAt: 1, deletedAt: null }],
      };
      const blob = await encryptListPayload(secrets.encKey, creds.listId, doc);
      const res = await fetch(`${baseUrl}/api/lists`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${secrets.authToken}` },
        body: JSON.stringify({ id: creds.listId, ...blob }),
      });
      assert.equal(res.status, 201);
      return { ...creds, ...secrets, doc };
    }

    const a = await createTestList('SortA', 'x');
    const b = await createTestList('SortB', 'y'.repeat(400));

    // Bump B to version 2 so version sorting is deterministic.
    const bDocV2 = { ...b.doc, items: b.doc.items.map((i) => ({ ...i, name: `${i.name}!` })) };
    const bBlob2 = await encryptListPayload(b.encKey, b.listId, bDocV2);
    const putRes = await fetch(`${baseUrl}/api/lists/${b.listId}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${b.authToken}` },
      body: JSON.stringify({ expectedVersion: 1, ...bBlob2 }),
    });
    assert.equal(putRes.status, 200);

    async function adminListIds(query) {
      const res = await adminReq(`/api/admin/lists?${query}`, { cookie: fullCookie });
      assert.equal(res.status, 200);
      return res.data.lists.map((l) => l.id);
    }
    const pairOrder = (ids) => ids.filter((id) => id === a.listId || id === b.listId);

    // sizeBytes: B (400-char filler + update) is larger than A.
    assert.deepEqual(pairOrder(await adminListIds('sort=sizeBytes&order=asc')), [a.listId, b.listId]);
    assert.deepEqual(pairOrder(await adminListIds('sort=sizeBytes&order=desc')), [b.listId, a.listId]);
    // version: B is v2, A is v1.
    assert.deepEqual(pairOrder(await adminListIds('sort=version&order=asc')), [a.listId, b.listId]);
    assert.deepEqual(pairOrder(await adminListIds('sort=version&order=desc')), [b.listId, a.listId]);
    // id: lexicographic.
    assert.deepEqual(
      pairOrder(await adminListIds('sort=id&order=asc')),
      [a.listId, b.listId].sort()
    );
    // createdAt: A was created before B.
    assert.deepEqual(pairOrder(await adminListIds('sort=createdAt&order=asc')), [a.listId, b.listId]);
    // Unknown sort/order fall back to the default (updatedAt desc) with HTTP 200.
    const fallback = await adminReq('/api/admin/lists?sort=evil&order=sideways', { cookie: fullCookie });
    assert.equal(fallback.status, 200);
    assert.equal(fallback.data.sortBy, 'updatedAt');
    assert.equal(fallback.data.order, 'desc');

    // Metadata endpoint.
    const meta = await adminReq(`/api/admin/lists/${a.listId}`, { cookie: fullCookie });
    assert.equal(meta.status, 200);
    assert.equal(meta.data.id, a.listId);
    assert.equal(meta.data.version, 1);
    assert.ok(!('ciphertext' in meta.data));
    assert.ok(!('authHash' in meta.data));
    assert.equal((await adminReq(`/api/admin/lists/${'unknownlistid00000'}`, { cookie: fullCookie })).status, 404);
    assert.equal((await adminReq(`/api/admin/lists/${b.listId}`)).status, 401);

    // Bulk delete: validation first.
    assert.equal(
      (await adminReq('/api/admin/lists/delete', { method: 'POST', body: { ids: 'nope' }, cookie: fullCookie })).status,
      400
    );
    assert.equal(
      (await adminReq('/api/admin/lists/delete', { method: 'POST', body: { ids: ['short'] }, cookie: fullCookie })).status,
      400
    );
    assert.equal(
      (await adminReq('/api/admin/lists/delete', { method: 'POST', body: { ids: [a.listId] }, cookie: fullCookie, omitAdminHeader: true })).status,
      403
    );
    assert.equal((await adminReq(`/api/admin/lists/${a.listId}`, { cookie: fullCookie })).status, 200);

    const unknownId = 'unknownlistid00000';
    const del = await adminReq('/api/admin/lists/delete', {
      method: 'POST',
      body: { ids: [a.listId, unknownId, a.listId] },
      cookie: fullCookie,
    });
    assert.equal(del.status, 200);
    assert.deepEqual(del.data.deleted, [a.listId]);
    assert.deepEqual(del.data.missing, [unknownId]);
    assert.equal((await adminReq(`/api/admin/lists/${a.listId}`, { cookie: fullCookie })).status, 404);

    const delB = await adminReq('/api/admin/lists/delete', {
      method: 'POST',
      body: { ids: [b.listId] },
      cookie: fullCookie,
    });
    assert.equal(delB.status, 200);
    assert.deepEqual(delB.data.deleted, [b.listId]);
  });

  it('logout ends the session', async () => {
    const res = await adminReq('/api/admin/logout', { method: 'POST', cookie: fullCookie });
    assert.equal(res.status, 204);
    assert.equal((await adminReq('/api/admin/stats', { cookie: fullCookie })).status, 401);
  });

  it('no initial credentials are exposed after a restart once the user exists', async () => {
    await closeAll();
    firstClosed = true;

    const app2 = createAppServer({ dbPath, rateLimitMax: 1000 });
    try {
      assert.equal(app2.getInitialAdminCredentials(), null);
      assert.equal(app2.store.getAdminUser()?.username, 'admin');
    } finally {
      await app2.closeAll();
    }
  });
});
