const HKDF_SALT = new TextEncoder().encode('einkaufsliste-e2ee-v1');
const ENC_INFO = new TextEncoder().encode('enc-aes-256-gcm');
const AUTH_INFO = new TextEncoder().encode('auth-token');
const FINGERPRINT_INFO = new TextEncoder().encode('key-fingerprint');

const PADDING_BLOCK_BYTES = 256;
const LENGTH_PREFIX_BYTES = 4;
const IV_BYTES = 12;
const LIST_ID_BYTES = 16;
const MASTER_KEY_BYTES = 32;

const LIST_ID_RE = /^[A-Za-z0-9_-]{16,64}$/;
const MASTER_KEY_RE = /^[A-Za-z0-9_-]{43}$/;

const textEncoder = new TextEncoder();
const textDecoder = new TextDecoder('utf-8', { fatal: true });

export function isWebCryptoAvailable() {
  return Boolean(globalThis.crypto && globalThis.crypto.subtle && globalThis.crypto.getRandomValues);
}

function assertWebCrypto() {
  if (!isWebCryptoAvailable()) {
    throw new Error(
      'Web Crypto API nicht verfügbar. Bitte öffne die App über HTTPS oder http://localhost.'
    );
  }
}

export function bytesToBase64Url(bytes) {
  let binary = '';
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    const slice = bytes.subarray(i, i + chunkSize);
    binary += String.fromCharCode(...slice);
  }
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}

export function base64UrlToBytes(str) {
  if (typeof str !== 'string' || str.length === 0 || !/^[A-Za-z0-9_-]+$/.test(str)) {
    throw new Error('Ungültiges Base64URL-Format.');
  }
  const padded = str.replace(/-/g, '+').replace(/_/g, '/').padEnd(Math.ceil(str.length / 4) * 4, '=');
  const binary = atob(padded);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

export function generateListCredentials() {
  assertWebCrypto();
  const idBytes = globalThis.crypto.getRandomValues(new Uint8Array(LIST_ID_BYTES));
  const keyBytes = globalThis.crypto.getRandomValues(new Uint8Array(MASTER_KEY_BYTES));
  return {
    listId: bytesToBase64Url(idBytes),
    masterKey: bytesToBase64Url(keyBytes),
  };
}

export async function deriveSecrets(masterKeyB64) {
  assertWebCrypto();
  const keyBytes = base64UrlToBytes(masterKeyB64);
  if (keyBytes.length !== MASTER_KEY_BYTES) {
    throw new Error('Ungültige Schlüssellänge.');
  }

  const baseKey = await globalThis.crypto.subtle.importKey('raw', keyBytes, 'HKDF', false, [
    'deriveKey',
    'deriveBits',
  ]);

  const [encKey, authBits, fpBits] = await Promise.all([
    globalThis.crypto.subtle.deriveKey(
      { name: 'HKDF', hash: 'SHA-256', salt: HKDF_SALT, info: ENC_INFO },
      baseKey,
      { name: 'AES-GCM', length: 256 },
      false,
      ['encrypt', 'decrypt']
    ),
    globalThis.crypto.subtle.deriveBits(
      { name: 'HKDF', hash: 'SHA-256', salt: HKDF_SALT, info: AUTH_INFO },
      baseKey,
      256
    ),
    globalThis.crypto.subtle.deriveBits(
      { name: 'HKDF', hash: 'SHA-256', salt: HKDF_SALT, info: FINGERPRINT_INFO },
      baseKey,
      32
    ),
  ]);

  const authToken = bytesToBase64Url(new Uint8Array(authBits));
  const fpHex = Array.from(new Uint8Array(fpBits))
    .map((b) => b.toString(16).padStart(2, '0').toUpperCase())
    .join('');
  const fingerprint = `${fpHex.slice(0, 4)}-${fpHex.slice(4, 8)}`;

  return { encKey, authToken, fingerprint };
}

function padPlaintext(plainBytes) {
  const minTotal = LENGTH_PREFIX_BYTES + plainBytes.length;
  const paddedTotal = Math.max(
    PADDING_BLOCK_BYTES,
    Math.ceil(minTotal / PADDING_BLOCK_BYTES) * PADDING_BLOCK_BYTES
  );
  const out = new Uint8Array(paddedTotal);
  const view = new DataView(out.buffer);
  view.setUint32(0, plainBytes.length, false);
  out.set(plainBytes, LENGTH_PREFIX_BYTES);
  return out;
}

function unpadPlaintext(paddedBytes) {
  if (paddedBytes.length < LENGTH_PREFIX_BYTES) {
    throw new Error('Entschlüsselte Daten sind zu kurz.');
  }
  const view = new DataView(paddedBytes.buffer, paddedBytes.byteOffset, paddedBytes.byteLength);
  const plainLength = view.getUint32(0, false);
  if (plainLength > paddedBytes.length - LENGTH_PREFIX_BYTES) {
    throw new Error('Ungültige Längenangabe in den entschlüsselten Daten.');
  }
  return paddedBytes.subarray(LENGTH_PREFIX_BYTES, LENGTH_PREFIX_BYTES + plainLength);
}

export async function encryptListPayload(encKey, listId, payload) {
  assertWebCrypto();
  const plainBytes = textEncoder.encode(JSON.stringify(payload));
  const paddedBytes = padPlaintext(plainBytes);
  const iv = globalThis.crypto.getRandomValues(new Uint8Array(IV_BYTES));
  const additionalData = textEncoder.encode(listId);

  const cipherBuffer = await globalThis.crypto.subtle.encrypt(
    { name: 'AES-GCM', iv, additionalData, tagLength: 128 },
    encKey,
    paddedBytes
  );

  return {
    iv: bytesToBase64Url(iv),
    ciphertext: bytesToBase64Url(new Uint8Array(cipherBuffer)),
  };
}

export async function decryptListPayload(encKey, listId, { iv, ciphertext }) {
  assertWebCrypto();
  const ivBytes = base64UrlToBytes(iv);
  if (ivBytes.length !== IV_BYTES) {
    throw new Error('Ungültiger Initialisierungsvektor (IV).');
  }
  const cipherBytes = base64UrlToBytes(ciphertext);
  const additionalData = textEncoder.encode(listId);

  const plainBuffer = await globalThis.crypto.subtle.decrypt(
    { name: 'AES-GCM', iv: ivBytes, additionalData, tagLength: 128 },
    encKey,
    cipherBytes
  );

  const unpadded = unpadPlaintext(new Uint8Array(plainBuffer));
  return JSON.parse(textDecoder.decode(unpadded));
}

export function buildShareUrl(baseUrl, listId, masterKey) {
  const cleanBase = String(baseUrl || '').replace(/\/+$/, '');
  return `${cleanBase}/#${listId}.${masterKey}`;
}

export function buildBundleShareUrl(baseUrl, credentials) {
  if (!Array.isArray(credentials) || credentials.length === 0) {
    throw new Error('Mindestens eine Liste zum Teilen erforderlich.');
  }
  const unique = [];
  const seen = new Set();
  for (const entry of credentials) {
    if (!entry || !LIST_ID_RE.test(entry.listId) || !MASTER_KEY_RE.test(entry.masterKey)) {
      continue;
    }
    if (seen.has(entry.listId)) continue;
    seen.add(entry.listId);
    unique.push(entry);
  }
  if (unique.length === 0) {
    throw new Error('Keine gültigen Listen-Schlüssel zum Teilen gefunden.');
  }
  if (unique.length === 1) {
    return buildShareUrl(baseUrl, unique[0].listId, unique[0].masterKey);
  }
  const cleanBase = String(baseUrl || '').replace(/\/+$/, '');
  const joined = unique.map((c) => `${c.listId}.${c.masterKey}`).join(',');
  return `${cleanBase}/#bundle=${joined}`;
}

function parseSinglePair(token) {
  if (typeof token !== 'string') return null;
  const candidate = token.trim();
  if (!candidate) return null;

  const match = /^([A-Za-z0-9_-]{16,64})[.:]([A-Za-z0-9_-]{43})$/.exec(candidate);
  if (!match) return null;

  const [, listId, masterKey] = match;
  if (!LIST_ID_RE.test(listId) || !MASTER_KEY_RE.test(masterKey)) {
    return null;
  }

  try {
    const keyBytes = base64UrlToBytes(masterKey);
    if (keyBytes.length !== MASTER_KEY_BYTES) return null;
  } catch {
    return null;
  }

  return { listId, masterKey };
}

export function parseShareInput(rawInput) {
  if (typeof rawInput !== 'string') return null;
  let candidate = rawInput.trim();
  if (!candidate) return null;

  const hashIdx = candidate.indexOf('#');
  if (hashIdx !== -1) {
    candidate = candidate.slice(hashIdx + 1).trim();
  }
  if (candidate.startsWith('bundle=')) {
    return null;
  }
  return parseSinglePair(candidate);
}

export function parseShareBundleInput(rawInput, maxCount = 50) {
  if (typeof rawInput !== 'string') return [];
  const trimmed = rawInput.trim();
  if (!trimmed) return [];

  const results = [];
  const seen = new Set();

  const pushPair = (pair) => {
    if (!pair || seen.has(pair.listId) || results.length >= maxCount) return;
    seen.add(pair.listId);
    results.push(pair);
  };

  // Support #bundle=id1.key1,id2.key2,... or multiple lines / whitespace-separated links
  const lines = trimmed.split(/[\r\n]+/).map((l) => l.trim()).filter(Boolean);
  for (const line of lines) {
    let fragment = line;
    const hashIdx = line.indexOf('#');
    if (hashIdx !== -1) {
      fragment = line.slice(hashIdx + 1).trim();
    }

    if (fragment.startsWith('bundle=')) {
      const payload = fragment.slice('bundle='.length);
      for (const part of payload.split(',')) {
        pushPair(parseSinglePair(part));
      }
      continue;
    }

    const direct = parseSinglePair(fragment);
    if (direct) {
      pushPair(direct);
      continue;
    }

    // Fallback: extract embedded links from pasted messenger text
    const embeddedMatches = line.match(/#bundle=[A-Za-z0-9_.,:-]+|#[A-Za-z0-9_-]{16,64}[.:][A-Za-z0-9_-]{43}/g);
    if (embeddedMatches) {
      for (const m of embeddedMatches) {
        const inner = m.slice(1);
        if (inner.startsWith('bundle=')) {
          for (const part of inner.slice('bundle='.length).split(',')) {
            pushPair(parseSinglePair(part));
          }
        } else {
          pushPair(parseSinglePair(inner));
        }
      }
    }
  }

  return results;
}
