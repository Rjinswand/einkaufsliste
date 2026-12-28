# Cryptography

This document describes exactly which cryptography the app uses, how list
documents are encrypted, and how the individual keys are derived from the
master key – including ready-to-run OpenSSL commands to reproduce the
derivation outside the browser.

Reference implementation: [`../public/js/crypto.js`](../public/js/crypto.js)
(client-side), [`../src/validation.js`](../src/validation.js) (server-side
token hashing), [`../public/js/api.js`](../public/js/api.js) (transport).

## Principles

- **Zero knowledge:** The server only stores encrypted blobs.
  It never sees list contents, list titles, types, categories – or any key.
- **No accounts:** There is no password. Each list has a random master key
  that *is* the secret; sharing a list means sharing that key (via the
  `#<listId>.<masterKey>` URL fragment, which browsers never send to a
  server).
- **Everything cryptographic happens in the browser** with the Web Crypto
  API (`crypto.subtle`). The server performs no encryption/decryption.
- **No custom cryptography:** HKDF-SHA256 for key derivation,
  AES-256-GCM for document encryption, SHA-256 for storage of auth tokens.

## Credentials and encodings

All identifiers and keys are random bytes encoded as **base64url without
padding** (`A–Z a–z 0–9 - _`):

| Value | Random bytes | Encoded length | Purpose |
| :--- | :--- | :--- | :--- |
| `listId` | 16 | 22 chars | Public identifier of a list (128 bit). Used as GCM AAD. |
| `masterKey` | 32 | 43 chars | The list secret (256 bit). Never leaves the client except inside share-link fragments. |
| `iv` | 12 | 16 chars | Fresh random IV per encryption (96 bit). Stored next to the ciphertext. |
| `authToken` | derived, 32 | 43 chars | Bearer credential sent to the server (derived, see below). |
| `fingerprint` | derived, 4 | `XXXX-XXXX` | Short verification code (32 bit, hex) shown when sharing. Not a secret. |

Generation uses `crypto.getRandomValues` (browser) / `crypto.randomBytes`
(equivalent in the performance tester).

## Key derivation (HKDF-SHA256)

From the 32-byte master key, three independent values are derived with
HKDF (RFC 5869) using **SHA-256**, the fixed salt
`einkaufsliste-e2ee-v1` (ASCII/UTF-8 bytes) and distinct `info` strings
(domain separation):

| Derived value | Info string | Length | Used for |
| :--- | :--- | :--- | :--- |
| `encKey` | `enc-aes-256-gcm` | 32 bytes | AES-256-GCM key for document encryption. Exists only in the browser. |
| `authToken` | `auth-token` | 32 bytes (base64url) | `Authorization: Bearer …` for all list API calls — including reading, writing and deleting. |
| `fingerprint` | `key-fingerprint` | 4 bytes (32 bit) | Displayed verification code, formatted as uppercase hex `XXXX-XXXX`. |

Knowing the `authToken` does **not** allow deriving `encKey` or the master
key (one-way HKDF with different context strings).

### What the server stores

For each list the server stores `SHA-256(authToken)` (UTF-8 bytes of the
token string, hex-encoded) instead of the token itself. Verification
recomputes the hash of the presented token and compares it in constant
time (`crypto.timingSafeEqual`). Someone who only knows a `listId` can
neither read, overwrite, nor delete the list.

## Document encryption format

A list document (`schema: 2` JSON object with title, kind, categories and
items) is encrypted as follows (`encryptListPayload` in `crypto.js`):

```
plaintext  = UTF8(JSON.stringify(doc))
padded     = uint32be(len(plaintext)) || plaintext || 0x00…   (see below)
ciphertext = AES-256-GCM(
               key   = encKey,
               iv    = random(12 bytes),          // fresh per write
               data  = padded,
               aad   = UTF8(listId),              // the base64url string bytes
               tag   = 128 bit, appended           // GCM tag at the end
             )
stored     = { iv: b64u(iv), ciphertext: b64u(ciphertext) }
```

- **Padding:** The 4-byte big-endian length prefix is followed by the
  plaintext and zero padding up to a multiple of **256 bytes** (minimum
  256 bytes total). This coarsens the length leak: small content changes
  do not directly reveal themselves in the blob size (the padded length
  class is still visible, of course).
- **AAD:** Binding the ciphertext to the `listId` prevents transplanting
  blobs between lists.
- **Integrity:** AES-GCM authentication covers the padded plaintext and
  the AAD; any tampering (or a wrong key) makes decryption fail.
- **Per-write IVs:** A new random 12-byte IV is generated for every
  encryption, so the same key/IV pair is never reused intentionally
  (96-bit random IVs; birthday collisions become relevant only after
  ~2³² encryptions under one key, far beyond this app's usage).
- Server-side limits (defense in depth): IV must decode to 12 bytes,
  ciphertext to 16 bytes–512 KiB, JSON bodies to ≤ 720 KiB.

Decryption reverses the steps: base64url-decode, AES-GCM-decrypt with the
same AAD, read the length prefix, strip padding, UTF-8/JSON-decode
(fatal on invalid UTF-8).

### Synchronization notes (crypto-relevant part)

- Writes use optimistic concurrency: every list has a server-side
  `version`; a `PUT` carries `expectedVersion` and fails with HTTP 409 on
  mismatch. Clients then decrypt the current server document, merge
  (last-writer-wins per record, tombstones for deletions) and retry.
- The SSE live channel (`GET /api/lists/:id/events`) only sends
  `ready`/`update`/`deleted` **metadata** (version, timestamps) — never
  content — and uses `fetch` streaming so the auth token never appears in
  URLs or logs.

## Extracting the derived keys with OpenSSL

The derivation above can be reproduced with the OpenSSL 3 CLI (`openssl
kdf`, HKDF). This works offline and is handy for debugging, for the
[performance tester](../perftest/perf_test.py), or for checking a share
link by hand. *Treat the master key like the password it is* – the commands
below create a temporary `master.bin` containing the raw secret; delete it
afterwards (the script does).

```bash
#!/usr/bin/env bash
set -euo pipefail
MK='<paste the 43-character master key here>'

# 1) base64url -> raw bytes.
#    OpenSSL's decoder needs the standard alphabet, correct padding,
#    otherwise trailing bytes are silently dropped.
B64=$(printf %s "$MK" | tr '_-' '/+')
PAD=$(( (4 - ${#B64} % 4) % 4 ))
{ printf %s "$B64"; printf '=%.0s' $(seq 1 "$PAD"); } \
  | openssl base64 -d -A -out master.bin
HEXKEY=$(od -An -tx1 master.bin | tr -d ' \n')

# 2) Encryption key: HKDF-SHA256, 32 bytes, hex output (e.g. for openssl enc -K)
ENC_HEX=$(openssl kdf -keylen 32 -kdfopt digest:SHA2-256 \
  -kdfopt hexkey:"$HEXKEY" -kdfopt salt:einkaufsliste-e2ee-v1 \
  -kdfopt info:enc-aes-256-gcm HKDF | tr -d ':' | tr 'A-F' 'a-f')

# 3) Auth token: HKDF-SHA256, 32 bytes, base64url (as sent to the server)
AUTH_TOKEN=$(openssl kdf -binary -keylen 32 -kdfopt digest:SHA2-256 \
  -kdfopt hexkey:"$HEXKEY" -kdfopt salt:einkaufsliste-e2ee-v1 \
  -kdfopt info:auth-token HKDF | openssl base64 -A | tr '+/' '-_' | tr -d '=')

# 4) Fingerprint: HKDF-SHA256, 4 bytes, formatted as XXXX-XXXX
FP_HEX=$(openssl kdf -keylen 4 -kdfopt digest:SHA2-256 \
  -kdfopt hexkey:"$HEXKEY" -kdfopt salt:einkaufsliste-e2ee-v1 \
  -kdfopt info:key-fingerprint HKDF | tr -d ':')
FINGERPRINT="$(printf %s "$FP_HEX" | cut -c1-4 | tr 'a-f' 'A-F')-$(printf %s "$FP_HEX" | cut -c5-8 | tr 'a-f' 'A-F')"

printf 'enc key (hex) : %s\n' "$ENC_HEX"
printf 'auth token    : %s\n' "$AUTH_TOKEN"
printf 'fingerprint   : %s\n' "$FINGERPRINT"
rm -f master.bin   # contains the raw secret!
```

### Test vector (verify your pipeline)

Master key = bytes `00 01 02 … 1f` (base64url
`AAECAwQFBgcICQoLDA0ODxAREhMUFRYXGBkaGxwdHh8`) must yield:

```
enc key (hex) : 71b7166b64099990e641fbd9d8127cbef718d997c6909203a5f480e46c24b32d
auth token    : iddIo445QrO_HubiS3Mga-j7HkWPTe-Ff_HtLY2lTco
fingerprint   : B4C1-BCFC
```

### Remarks on the OpenSSL commands

- `openssl kdf` prints colon-separated uppercase hex by default;
  `-binary` emits the raw derived bytes (used above for the auth token so
  it can be base64url-encoded directly).
- `salt:`/`info:` take the literal UTF-8 strings shown — they must match
  `crypto.js` byte-for-byte, including the `-v1` suffix in the salt.
- The `openssl enc` command is **not** suitable for decrypting blobs: it
  does not support AEAD associated data. Use the encryption key with a
  library that supports AES-GCM + AAD (e.g. the Python snippet below).

## Decrypting a blob manually (Python example)

Given a list's `listId`, the master key, and an `{iv, ciphertext}` pair
(as returned by `GET /api/lists/:id`):

```python
import base64
import json
import struct

from cryptography.hazmat.primitives import hashes
from cryptography.hazmat.primitives.ciphers.aead import AESGCM
from cryptography.hazmat.primitives.kdf.hkdf import HKDF


def b64u_decode(text: str) -> bytes:
    return base64.urlsafe_b64decode(text + "=" * (-len(text) % 4))


def derive(master_key_b64: str, info: bytes, length: int) -> bytes:
    return HKDF(hashes.SHA256(), length, b"einkaufsliste-e2ee-v1", info).derive(
        b64u_decode(master_key_b64)
    )


MASTER_KEY = "..."        # 43 chars, from the share link fragment
LIST_ID = "..."           # 22 chars
IV_B64 = "..."
CIPHERTEXT_B64 = "..."

enc_key = derive(MASTER_KEY, b"enc-aes-256-gcm", 32)
padded = AESGCM(enc_key).decrypt(
    b64u_decode(IV_B64), b64u_decode(CIPHERTEXT_B64), LIST_ID.encode("utf-8")
)
(length,) = struct.unpack(">I", padded[:4])
doc = json.loads(padded[4:4 + length].decode("utf-8"))
print(json.dumps(doc, indent=2, ensure_ascii=False))
```

## Security boundaries (what cryptography does *not* hide)

- **The share link is the key.** Anyone holding it can read and modify the
  list; there is no account, no password reset, and no recovery if the
  link is lost on all devices (the server cannot help – by design).
- **Metadata remains visible to the server:** `listId`, timestamps,
  version counter, padded blob size class, and connection metadata
  (e.g. IP address at the network level, retention settings).
- **Endpoint security is out of scope:** Keys are stored in the browser's
  `localStorage` so the login-free UX works; whoever has access to the
  unlocked device/browser profile has access to the lists stored there.
- The fingerprint is a *verification aid* (comparing with a person you
  received the link from), not an authentication factor.

## Constants at a glance

| Constant | Value | Location |
| :--- | :--- | :--- |
| HKDF salt | `einkaufsliste-e2ee-v1` | `public/js/crypto.js` |
| HKDF info (enc) | `enc-aes-256-gcm` | `public/js/crypto.js` |
| HKDF info (auth) | `auth-token` | `public/js/crypto.js` |
| HKDF info (fingerprint) | `key-fingerprint` | `public/js/crypto.js` |
| Padding block | 256 bytes, 4-byte BE length prefix | `public/js/crypto.js` |
| GCM IV / tag | 12 bytes / 128 bit | `public/js/crypto.js` |
| AAD | UTF-8 bytes of the `listId` string | `public/js/crypto.js` |
| Server token storage | `SHA-256(authToken)` hex, constant-time compare | `src/validation.js` |
