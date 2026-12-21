import { after, before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { createAppServer } from '../src/server.js';
import {
  decryptListPayload,
  deriveSecrets,
  encryptListPayload,
  generateListCredentials,
} from '../public/js/crypto.js';

let server;
let store;
let closeAll;
let baseUrl;

before(async () => {
  const app = createAppServer({
    dbPath: ':memory:',
    rateLimitMax: 500,
    heartbeatMs: 5000,
  });
  server = app.server;
  store = app.store;
  closeAll = app.closeAll;
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const addr = server.address();
  baseUrl = `http://127.0.0.1:${addr.port}`;
});

after(async () => {
  await closeAll();
});

describe('zero-knowledge API server', () => {
  it('serves static app with strict security headers and blocks path traversal', async () => {
    const res = await fetch(`${baseUrl}/`);
    assert.equal(res.status, 200);
    assert.equal(res.headers.get('referrer-policy'), 'no-referrer');
    assert.equal(res.headers.get('x-content-type-options'), 'nosniff');
    assert.equal(res.headers.get('x-frame-options'), 'DENY');
    assert.ok(res.headers.get('content-security-policy')?.includes("default-src 'self'"));

    const traversal = await fetch(`${baseUrl}/..%2Fpackage.json`);
    assert.ok(traversal.status === 403 || traversal.status === 404);
  });

  it('stores only ciphertext (zero-knowledge), enforces auth, handles 409 conflicts and deletion', async () => {
    const { listId, masterKey } = generateListCredentials();
    const { encKey, authToken } = await deriveSecrets(masterKey);
    const wrongCreds = await deriveSecrets(generateListCredentials().masterKey);

    const secretTitle = 'GEHEIMER_EINTRAG_XYZ_987';
    const docV1 = { schema: 1, title: secretTitle, items: [{ id: '1', name: 'Geheimkäse' }] };
    const blobV1 = await encryptListPayload(encKey, listId, docV1);

    // 1. Missing token rejected
    const unauthRes = await fetch(`${baseUrl}/api/lists`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ id: listId, ...blobV1 }),
    });
    assert.equal(unauthRes.status, 401);

    // 2. Create list
    const createRes = await fetch(`${baseUrl}/api/lists`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${authToken}`,
      },
      body: JSON.stringify({ id: listId, ...blobV1 }),
    });
    assert.equal(createRes.status, 201);
    const created = await createRes.json();
    assert.equal(created.version, 1);

    // 3. Verify raw SQLite row contains ZERO plaintext and ZERO raw authToken
    const rawRow = store.getListRaw(listId);
    assert.ok(rawRow);
    const rawSerialized = JSON.stringify(rawRow);
    assert.ok(!rawSerialized.includes(secretTitle));
    assert.ok(!rawSerialized.includes('Geheimkäse'));
    assert.ok(!rawSerialized.includes(masterKey));
    assert.ok(!rawSerialized.includes(authToken));

    // 4. Duplicate create rejected with 409
    const dupRes = await fetch(`${baseUrl}/api/lists`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${authToken}`,
      },
      body: JSON.stringify({ id: listId, ...blobV1 }),
    });
    assert.equal(dupRes.status, 409);

    // 5. Wrong auth token rejected on GET, PUT, DELETE
    assert.equal(
      (
        await fetch(`${baseUrl}/api/lists/${listId}`, {
          headers: { Authorization: `Bearer ${wrongCreds.authToken}` },
        })
      ).status,
      403
    );
    assert.equal(
      (
        await fetch(`${baseUrl}/api/lists/${listId}`, {
          method: 'PUT',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${wrongCreds.authToken}`,
          },
          body: JSON.stringify({ expectedVersion: 1, ...blobV1 }),
        })
      ).status,
      403
    );
    assert.equal(
      (
        await fetch(`${baseUrl}/api/lists/${listId}`, {
          method: 'DELETE',
          headers: { Authorization: `Bearer ${wrongCreds.authToken}` },
        })
      ).status,
      403
    );

    // 6. Valid GET + ETag 304
    const getRes = await fetch(`${baseUrl}/api/lists/${listId}`, {
      headers: { Authorization: `Bearer ${authToken}` },
    });
    assert.equal(getRes.status, 200);
    assert.equal(getRes.headers.get('etag'), '"v1"');
    const fetched = await getRes.json();
    assert.deepEqual(await decryptListPayload(encKey, listId, fetched), docV1);

    const notMod = await fetch(`${baseUrl}/api/lists/${listId}`, {
      headers: {
        Authorization: `Bearer ${authToken}`,
        'If-None-Match': '"v1"',
      },
    });
    assert.equal(notMod.status, 304);

    // 7. Update succeeds v1 -> v2
    const docV2 = { schema: 1, title: secretTitle, items: [{ id: '1', name: 'Geheimkäse', checked: true }] };
    const blobV2 = await encryptListPayload(encKey, listId, docV2);
    const putRes = await fetch(`${baseUrl}/api/lists/${listId}`, {
      method: 'PUT',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${authToken}`,
      },
      body: JSON.stringify({ expectedVersion: 1, ...blobV2 }),
    });
    assert.equal(putRes.status, 200);
    assert.equal((await putRes.json()).version, 2);

    // 8. Stale expectedVersion returns 409 with latest encrypted blob
    const conflictRes = await fetch(`${baseUrl}/api/lists/${listId}`, {
      method: 'PUT',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${authToken}`,
      },
      body: JSON.stringify({ expectedVersion: 1, ...blobV1 }),
    });
    assert.equal(conflictRes.status, 409);
    const conflictBody = await conflictRes.json();
    assert.equal(conflictBody.current.version, 2);
    assert.deepEqual(await decryptListPayload(encKey, listId, conflictBody.current), docV2);

    // 9. DELETE removes list
    const delRes = await fetch(`${baseUrl}/api/lists/${listId}`, {
      method: 'DELETE',
      headers: { Authorization: `Bearer ${authToken}` },
    });
    assert.equal(delRes.status, 204);

    const afterDel = await fetch(`${baseUrl}/api/lists/${listId}`, {
      headers: { Authorization: `Bearer ${authToken}` },
    });
    assert.equal(afterDel.status, 404);
  });

  it('sends zero-content SSE update and deleted events', async () => {
    const { listId, masterKey } = generateListCredentials();
    const { encKey, authToken } = await deriveSecrets(masterKey);
    const blob1 = await encryptListPayload(encKey, listId, { schema: 1, title: 'Live', items: [] });

    await fetch(`${baseUrl}/api/lists`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${authToken}` },
      body: JSON.stringify({ id: listId, ...blob1 }),
    });

    const controller = new AbortController();
    const sseRes = await fetch(`${baseUrl}/api/lists/${listId}/events`, {
      headers: { Authorization: `Bearer ${authToken}`, Accept: 'text/event-stream' },
      signal: controller.signal,
    });
    assert.equal(sseRes.status, 200);
    const reader = sseRes.body.getReader();
    const decoder = new TextDecoder();

    const first = decoder.decode((await reader.read()).value);
    assert.ok(first.includes('event: ready'));
    assert.ok(first.includes('"version":1'));

    const blob2 = await encryptListPayload(encKey, listId, {
      schema: 1,
      title: 'LiveUpdated',
      items: [{ id: '1', name: 'Tomaten' }],
    });
    await fetch(`${baseUrl}/api/lists/${listId}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${authToken}` },
      body: JSON.stringify({ expectedVersion: 1, ...blob2 }),
    });

    const second = decoder.decode((await reader.read()).value);
    assert.ok(second.includes('event: update'));
    assert.ok(second.includes('"version":2'));
    assert.ok(!second.includes('Tomaten'));
    assert.ok(!second.includes('LiveUpdated'));

    await fetch(`${baseUrl}/api/lists/${listId}`, {
      method: 'DELETE',
      headers: { Authorization: `Bearer ${authToken}` },
    });

    const third = decoder.decode((await reader.read()).value);
    assert.ok(third.includes('event: deleted'));
    controller.abort();
  });

  it('validates malformed payloads strictly', async () => {
    const { listId, masterKey } = generateListCredentials();
    const { authToken } = await deriveSecrets(masterKey);

    const badId = await fetch(`${baseUrl}/api/lists`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${authToken}` },
      body: JSON.stringify({ id: 'short', iv: 'AAAAAAAAAAAAAAAA', ciphertext: 'AAAAAAAAAAAAAAAAAAAAAA' }),
    });
    assert.equal(badId.status, 400);

    const badIv = await fetch(`${baseUrl}/api/lists`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${authToken}` },
      body: JSON.stringify({ id: listId, iv: 'AAAA', ciphertext: 'AAAAAAAAAAAAAAAAAAAAAA' }),
    });
    assert.equal(badIv.status, 400);
  });
});
