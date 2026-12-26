import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { buildQrSvgPath, generateQrMatrix } from '../public/js/qrcode.js';
import { buildBundleShareUrl, buildShareUrl, generateListCredentials } from '../public/js/crypto.js';

function hasQrencode() {
  try {
    execFileSync('qrencode', ['--version'], { stdio: 'ignore' });
    return true;
  } catch {
    return false;
  }
}

function assertExactMatchWithQrencode(text, ecLevel) {
  const qr = generateQrMatrix(text, { forceEcLevel: ecLevel });
  const ascii = execFileSync('qrencode', ['-l', ecLevel, '-t', 'ASCII', '-m', '0', '-8', text], {
    encoding: 'utf8',
  });
  const lines = ascii.trim().split('\n');
  assert.equal(qr.size, lines.length, `size mismatch for v${qr.version}`);
  for (let y = 0; y < qr.size; y += 1) {
    for (let x = 0; x < qr.size; x += 1) {
      const expected = lines[y][x * 2] === '#' ? 1 : 0;
      assert.equal(qr.modules[y][x], expected, `module mismatch at (${x},${y})`);
    }
  }
}

describe('offline QR code generator (ISO/IEC 18004)', () => {
  it('generates valid matrices and SVG paths for single-list and multi-list share URLs', () => {
    const c1 = generateListCredentials();
    const singleUrl = buildShareUrl('https://myhost.example/einkaufsliste/', c1.listId, c1.masterKey);
    const singleQr = generateQrMatrix(singleUrl);

    assert.equal(singleQr.ecLevel, 'M');
    assert.equal(singleQr.size, 17 + 4 * singleQr.version);

    // Dark module at (8, size - 8)
    assert.equal(singleQr.modules[singleQr.size - 8][8], 1);

    // SVG path uses quiet zone offset
    const path = buildQrSvgPath(singleQr, 4);
    assert.ok(path.startsWith('M4,4h7v1h-7z'));

    // 10-list bundle switches automatically to EC L for lower density
    const bundleCreds = Array.from({ length: 10 }, () => generateListCredentials());
    const bundleUrl = buildBundleShareUrl('https://myhost.example/einkaufsliste/', bundleCreds);
    const bundleQr = generateQrMatrix(bundleUrl);
    assert.equal(bundleQr.ecLevel, 'L');
    assert.ok(bundleQr.version >= 15 && bundleQr.version <= 22);
  });

  it('rejects payloads exceeding QR Version 40 capacity', () => {
    assert.throws(() => generateQrMatrix('x'.repeat(3000)), /zu lang/i);
  });

  it('matches libqrencode bit-for-bit across V1, single link, and multi-list bundles', () => {
    if (!hasQrencode()) return;

    assertExactMatchWithQrencode('HELLO', 'M');
    assertExactMatchWithQrencode(
      'https://myhost.example/einkaufsliste/#AbCdEfGhIjKlMnOpQrStUv.0123456789abcdefghijklmnopqrstuvwxyzABCDEFG',
      'M'
    );
    const bundle3 =
      'https://myhost.example/einkaufsliste/#bundle=' +
      Array.from({ length: 3 }, (_, i) => `${String(i).padStart(22, 'a')}.${String(i).padStart(43, 'b')}`).join(',');
    assertExactMatchWithQrencode(bundle3, 'M');

    const bundle10 =
      'https://myhost.example/einkaufsliste/#bundle=' +
      Array.from({ length: 10 }, (_, i) => `${String(i).padStart(22, 'x')}.${String(i).padStart(43, 'y')}`).join(',');
    assertExactMatchWithQrencode(bundle10, 'L');
  });
});
