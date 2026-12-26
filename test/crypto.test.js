import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  base64UrlToBytes,
  buildBundleShareUrl,
  buildShareUrl,
  decryptListPayload,
  deriveSecrets,
  encryptListPayload,
  generateListCredentials,
  parseShareBundleInput,
  parseShareInput,
} from '../public/js/crypto.js';

describe('crypto module', () => {
  it('generates valid random listId and 256-bit masterKey', () => {
    const a = generateListCredentials();
    const b = generateListCredentials();
    assert.notEqual(a.listId, b.listId);
    assert.notEqual(a.masterKey, b.masterKey);
    assert.equal(base64UrlToBytes(a.listId).length, 16);
    assert.equal(base64UrlToBytes(a.masterKey).length, 32);
  });

  it('derives deterministic authToken and fingerprint separated from encKey', async () => {
    const { masterKey } = generateListCredentials();
    const s1 = await deriveSecrets(masterKey);
    const s2 = await deriveSecrets(masterKey);
    assert.equal(s1.authToken, s2.authToken);
    assert.equal(s1.fingerprint, s2.fingerprint);
    assert.match(s1.fingerprint, /^[0-9A-F]{4}-[0-9A-F]{4}$/);
    assert.notEqual(s1.authToken, masterKey);
  });

  it('encrypts and decrypts payloads with fresh IVs and 256-byte padding', async () => {
    const { listId, masterKey } = generateListCredentials();
    const { encKey } = await deriveSecrets(masterKey);
    const payload = {
      schema: 1,
      title: 'Wocheneinkauf 🛒',
      items: [{ id: '1', name: 'Hafermilch', qty: '2 L', checked: false }],
    };

    const blob1 = await encryptListPayload(encKey, listId, payload);
    const blob2 = await encryptListPayload(encKey, listId, payload);

    assert.notEqual(blob1.iv, blob2.iv);
    assert.notEqual(blob1.ciphertext, blob2.ciphertext);
    assert.equal(base64UrlToBytes(blob1.iv).length, 12);

    // Padded plaintext multiple of 256 + 16-byte GCM tag
    const ctBytes = base64UrlToBytes(blob1.ciphertext);
    assert.equal((ctBytes.length - 16) % 256, 0);
    assert.ok(!blob1.ciphertext.includes('Hafermilch'));

    const decrypted = await decryptListPayload(encKey, listId, blob1);
    assert.deepEqual(decrypted, payload);
  });

  it('hides small length differences via 256-byte block padding', async () => {
    const { listId, masterKey } = generateListCredentials();
    const { encKey } = await deriveSecrets(masterKey);

    const shortBlob = await encryptListPayload(encKey, listId, { a: 'Ei' });
    const longerBlob = await encryptListPayload(encKey, listId, { a: 'Bio-Hafermilch ungesüßt' });
    assert.equal(
      base64UrlToBytes(shortBlob.ciphertext).length,
      base64UrlToBytes(longerBlob.ciphertext).length
    );
  });

  it('rejects decryption with wrong listId (AAD check) or wrong key', async () => {
    const c1 = generateListCredentials();
    const c2 = generateListCredentials();
    const s1 = await deriveSecrets(c1.masterKey);
    const s2 = await deriveSecrets(c2.masterKey);
    const blob = await encryptListPayload(s1.encKey, c1.listId, { secret: 'Brot' });

    await assert.rejects(() => decryptListPayload(s1.encKey, c2.listId, blob));
    await assert.rejects(() => decryptListPayload(s2.encKey, c1.listId, blob));
  });

  it('builds and parses share links cleanly (root, subpath, fragment, colon legacy)', () => {
    const { listId, masterKey } = generateListCredentials();
    const url = buildShareUrl('https://shop.example.org/', listId, masterKey);
    assert.equal(url, `https://shop.example.org/#${listId}.${masterKey}`);

    const subUrl = buildShareUrl('https://shop.example.org/einkaufsliste/', listId, masterKey);
    assert.equal(subUrl, `https://shop.example.org/einkaufsliste/#${listId}.${masterKey}`);
    assert.deepEqual(parseShareInput(subUrl), { listId, masterKey });

    assert.deepEqual(parseShareInput(url), { listId, masterKey });
    assert.deepEqual(parseShareInput(`#${listId}.${masterKey}`), { listId, masterKey });
    assert.deepEqual(parseShareInput(`${listId}:${masterKey}`), { listId, masterKey });
    assert.equal(parseShareInput('https://shop.example.org/#invalid'), null);
    assert.equal(parseShareInput(''), null);
  });

  it('builds and parses multi-list #bundle= links and pasted multi-line links', () => {
    const c1 = generateListCredentials();
    const c2 = generateListCredentials();
    const c3 = generateListCredentials();

    // Single item falls back to normal single-list share URL
    assert.equal(
      buildBundleShareUrl('https://shop.example.org/einkaufsliste/', [c1]),
      `https://shop.example.org/einkaufsliste/#${c1.listId}.${c1.masterKey}`
    );

    // Multiple items (with duplicate filtered out) produce #bundle=...
    const bundleUrl = buildBundleShareUrl('https://shop.example.org/einkaufsliste/', [c1, c2, c1, c3]);
    assert.ok(bundleUrl.startsWith('https://shop.example.org/einkaufsliste/#bundle='));
    assert.deepEqual(parseShareBundleInput(bundleUrl), [c1, c2, c3]);
    assert.equal(parseShareInput(bundleUrl), null);

    // Multi-line pasted messenger text with embedded links
    const pasted = [
      `Supermarkt\nhttps://shop.example.org/einkaufsliste/#${c1.listId}.${c1.masterKey}`,
      `Drogerie: https://shop.example.org/einkaufsliste/#${c2.listId}.${c2.masterKey}`,
      'ignoriere mich',
      `Duplikat https://shop.example.org/einkaufsliste/#${c1.listId}.${c1.masterKey}`,
    ].join('\n');
    assert.deepEqual(parseShareBundleInput(pasted), [c1, c2]);

    // Invalid bundle entries return empty array
    assert.deepEqual(parseShareBundleInput('https://shop.example.org/#bundle=ungueltig'), []);
    assert.throws(() => buildBundleShareUrl('https://shop.example.org/', []));
  });
});
