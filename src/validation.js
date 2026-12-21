import crypto from 'node:crypto';

export const LIST_ID_PATTERN = /^[A-Za-z0-9_-]{16,64}$/;
export const AUTH_TOKEN_PATTERN = /^[A-Za-z0-9_-]{32,128}$/;
export const BASE64URL_PATTERN = /^[A-Za-z0-9_-]+$/;

export const IV_BYTE_LENGTH = 12;
export const MIN_CIPHERTEXT_BYTES = 16;
export const MAX_CIPHERTEXT_BYTES = 512 * 1024;
export const MAX_JSON_BODY_BYTES = 720 * 1024;

export function isValidListId(id) {
  return typeof id === 'string' && LIST_ID_PATTERN.test(id);
}

export function isValidAuthToken(token) {
  return typeof token === 'string' && AUTH_TOKEN_PATTERN.test(token);
}

export function decodeBase64Url(value) {
  if (typeof value !== 'string' || value.length === 0 || !BASE64URL_PATTERN.test(value)) {
    return null;
  }
  try {
    const buf = Buffer.from(value, 'base64url');
    if (buf.length === 0 || buf.toString('base64url') !== value) {
      return null;
    }
    return buf;
  } catch {
    return null;
  }
}

export function validateEncryptedBlob(iv, ciphertext) {
  const ivBuf = decodeBase64Url(iv);
  if (!ivBuf || ivBuf.length !== IV_BYTE_LENGTH) {
    return { ok: false, error: 'Ungültiger Initialisierungsvektor (IV).' };
  }

  const ctBuf = decodeBase64Url(ciphertext);
  if (!ctBuf || ctBuf.length < MIN_CIPHERTEXT_BYTES || ctBuf.length > MAX_CIPHERTEXT_BYTES) {
    return { ok: false, error: 'Ungültiger oder zu großer verschlüsselter Inhalt.' };
  }

  return { ok: true, sizeBytes: ctBuf.length };
}

export function isValidVersion(version) {
  return typeof version === 'number' && Number.isSafeInteger(version) && version >= 1;
}

export function extractBearerToken(authorizationHeader) {
  if (typeof authorizationHeader !== 'string') {
    return null;
  }
  const match = /^Bearer\s+([A-Za-z0-9_-]{32,128})$/.exec(authorizationHeader.trim());
  return match ? match[1] : null;
}

export function hashAuthToken(token) {
  return crypto.createHash('sha256').update(token, 'utf8').digest('hex');
}

export function verifyAuthToken(presentedToken, storedHashHex) {
  if (!isValidAuthToken(presentedToken) || typeof storedHashHex !== 'string') {
    return false;
  }
  const actual = crypto.createHash('sha256').update(presentedToken, 'utf8').digest();
  const expected = Buffer.from(storedHashHex, 'hex');
  if (actual.length !== expected.length) {
    return false;
  }
  return crypto.timingSafeEqual(actual, expected);
}
