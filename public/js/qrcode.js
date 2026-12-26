// Offline, zero-dependency QR Code generator (ISO/IEC 18004, Byte mode, Versions 1–40, EC L/M)
// Keeps secret share link fragments 100% local in the browser.

// Format info ECC level bits: L = 01 (1), M = 00 (0)
const EC_LEVEL_L = { name: 'L', formatBits: 1 };
const EC_LEVEL_M = { name: 'M', formatBits: 0 };

// Index 1..40: [totalECPerBlock, numBlocks]
const EC_TABLE_L = [
  null,
  [7, 1], [10, 1], [15, 1], [20, 1], [26, 1],
  [18, 2], [20, 2], [24, 2], [30, 2], [18, 4],
  [20, 4], [24, 4], [26, 4], [30, 4], [22, 6],
  [24, 6], [28, 6], [30, 6], [28, 7], [28, 8],
  [28, 8], [28, 9], [30, 9], [30, 10], [26, 12],
  [28, 12], [30, 12], [30, 13], [30, 14], [30, 15],
  [30, 16], [30, 17], [30, 18], [30, 19], [30, 19],
  [30, 20], [30, 21], [30, 22], [30, 24], [30, 25],
];

const EC_TABLE_M = [
  null,
  [10, 1], [16, 1], [26, 1], [18, 2], [24, 2],
  [16, 4], [18, 4], [22, 4], [22, 5], [26, 5],
  [30, 5], [22, 8], [22, 9], [24, 9], [24, 10],
  [28, 10], [28, 11], [26, 13], [26, 14], [26, 16],
  [26, 17], [28, 17], [28, 18], [28, 20], [28, 21],
  [28, 23], [28, 25], [28, 26], [28, 28], [28, 29],
  [28, 31], [28, 33], [28, 35], [28, 37], [28, 38],
  [28, 40], [28, 43], [28, 45], [28, 47], [28, 49],
];

const ALIGNMENT_POSITIONS = [
  null,
  [],
  [6, 18],
  [6, 22],
  [6, 26],
  [6, 30],
  [6, 34],
  [6, 22, 38],
  [6, 24, 42],
  [6, 26, 46],
  [6, 28, 50],
  [6, 30, 54],
  [6, 32, 58],
  [6, 34, 62],
  [6, 26, 46, 66],
  [6, 26, 48, 70],
  [6, 26, 50, 74],
  [6, 30, 54, 78],
  [6, 30, 56, 82],
  [6, 30, 58, 86],
  [6, 34, 62, 90],
  [6, 28, 50, 72, 94],
  [6, 26, 50, 74, 98],
  [6, 30, 54, 78, 102],
  [6, 28, 54, 80, 106],
  [6, 32, 58, 84, 110],
  [6, 30, 58, 86, 114],
  [6, 34, 62, 90, 118],
  [6, 26, 50, 74, 98, 122],
  [6, 30, 54, 78, 102, 126],
  [6, 26, 52, 78, 104, 130],
  [6, 30, 56, 82, 108, 134],
  [6, 34, 60, 86, 112, 138],
  [6, 30, 58, 86, 114, 142],
  [6, 34, 62, 90, 118, 146],
  [6, 30, 54, 78, 102, 126, 150],
  [6, 24, 50, 76, 102, 128, 154],
  [6, 28, 54, 80, 106, 132, 158],
  [6, 32, 58, 84, 110, 136, 162],
  [6, 26, 54, 82, 110, 138, 166],
  [6, 30, 58, 86, 114, 142, 170],
];

// GF(256) with primitive polynomial x^8 + x^4 + x^3 + x^2 + 1 (0x11d)
const GF_EXP = new Uint8Array(512);
const GF_LOG = new Uint8Array(256);
{
  let x = 1;
  for (let i = 0; i < 255; i += 1) {
    GF_EXP[i] = x;
    GF_LOG[x] = i;
    x <<= 1;
    if (x & 0x100) x ^= 0x11d;
  }
  for (let i = 255; i < 512; i += 1) {
    GF_EXP[i] = GF_EXP[i - 255];
  }
}

function gfMul(a, b) {
  if (a === 0 || b === 0) return 0;
  return GF_EXP[GF_LOG[a] + GF_LOG[b]];
}

function rsGeneratorPoly(degree) {
  let poly = [1];
  for (let i = 0; i < degree; i += 1) {
    const next = new Array(poly.length + 1).fill(0);
    const root = GF_EXP[i];
    for (let j = 0; j < poly.length; j += 1) {
      next[j] ^= poly[j];
      next[j + 1] ^= gfMul(poly[j], root);
    }
    poly = next;
  }
  return poly;
}

function rsComputeEc(dataBytes, ecLength) {
  const gen = rsGeneratorPoly(ecLength);
  const rem = new Uint8Array(ecLength);
  for (let i = 0; i < dataBytes.length; i += 1) {
    const factor = dataBytes[i] ^ rem[0];
    rem.copyWithin(0, 1);
    rem[ecLength - 1] = 0;
    for (let j = 0; j < ecLength; j += 1) {
      rem[j] ^= gfMul(gen[j + 1], factor);
    }
  }
  return rem;
}

function getTotalRawDataModules(version) {
  let result = (16 * version + 128) * version + 64;
  if (version >= 2) {
    const numAlign = Math.floor(version / 7) + 2;
    result -= (25 * numAlign - 10) * numAlign - 55;
    if (version >= 7) {
      result -= 36;
    }
  }
  return result;
}

function getTotalCodewords(version) {
  return Math.floor(getTotalRawDataModules(version) / 8);
}

function getDataCapacityBytes(version, ecTable) {
  const totalCw = getTotalCodewords(version);
  const [ecPerBlock, numBlocks] = ecTable[version];
  const dataCw = totalCw - ecPerBlock * numBlocks;
  const countBits = version <= 9 ? 8 : 16;
  // 4-bit mode indicator + countBits + payload
  return Math.floor((dataCw * 8 - 4 - countBits) / 8);
}

function chooseVersionAndEc(byteLength) {
  // Prefer EC Level M for smaller payloads (e.g. single share links) for better scan reliability,
  // and fall back to EC Level L for large multi-list bundles so modules stay larger and easier to scan.
  if (byteLength <= 380) {
    for (let v = 1; v <= 40; v += 1) {
      if (byteLength <= getDataCapacityBytes(v, EC_TABLE_M)) {
        return { version: v, ecLevel: EC_LEVEL_M, ecTable: EC_TABLE_M };
      }
    }
  }
  for (let v = 1; v <= 40; v += 1) {
    if (byteLength <= getDataCapacityBytes(v, EC_TABLE_L)) {
      return { version: v, ecLevel: EC_LEVEL_L, ecTable: EC_TABLE_L };
    }
  }
  throw new Error('Link ist zu lang für einen QR-Code.');
}

function encodeDataCodewords(bytes, version, dataCodewordCount) {
  const bits = [];
  const pushBits = (val, len) => {
    for (let i = len - 1; i >= 0; i -= 1) {
      bits.push((val >>> i) & 1);
    }
  };

  // Mode: Byte (0100)
  pushBits(0b0100, 4);
  // Character count indicator
  pushBits(bytes.length, version <= 9 ? 8 : 16);
  // Payload bytes
  for (let i = 0; i < bytes.length; i += 1) {
    pushBits(bytes[i], 8);
  }
  // Terminator (up to 4 zero bits)
  const capacityBits = dataCodewordCount * 8;
  const terminatorLen = Math.min(4, capacityBits - bits.length);
  pushBits(0, terminatorLen);
  // Byte alignment
  while (bits.length % 8 !== 0) bits.push(0);

  const codewords = new Uint8Array(dataCodewordCount);
  let idx = 0;
  for (let i = 0; i < bits.length; i += 8) {
    let b = 0;
    for (let j = 0; j < 8; j += 1) {
      b = (b << 1) | bits[i + j];
    }
    codewords[idx] = b;
    idx += 1;
  }

  let padToggle = 0;
  while (idx < dataCodewordCount) {
    codewords[idx] = padToggle === 0 ? 0xec : 0x11;
    padToggle ^= 1;
    idx += 1;
  }
  return codewords;
}

function buildFinalCodewords(dataBytes, version, ecTable) {
  const totalCw = getTotalCodewords(version);
  const [ecPerBlock, numBlocks] = ecTable[version];
  const rawDataCw = totalCw - ecPerBlock * numBlocks;
  const numShortBlocks = numBlocks - (totalCw % numBlocks);
  const shortBlockLen = Math.floor(totalCw / numBlocks);
  const shortDataLen = shortBlockLen - ecPerBlock;

  const dataStream = encodeDataCodewords(dataBytes, version, rawDataCw);
  const dataBlocks = [];
  const ecBlocks = [];
  let offset = 0;
  for (let b = 0; b < numBlocks; b += 1) {
    const dataLen = shortDataLen + (b < numShortBlocks ? 0 : 1);
    const block = dataStream.subarray(offset, offset + dataLen);
    offset += dataLen;
    dataBlocks.push(block);
    ecBlocks.push(rsComputeEc(block, ecPerBlock));
  }

  const out = [];
  const maxDataLen = shortDataLen + (numShortBlocks === numBlocks ? 0 : 1);
  for (let i = 0; i < maxDataLen; i += 1) {
    for (let b = 0; b < numBlocks; b += 1) {
      if (i < dataBlocks[b].length) out.push(dataBlocks[b][i]);
    }
  }
  for (let i = 0; i < ecPerBlock; i += 1) {
    for (let b = 0; b < numBlocks; b += 1) {
      out.push(ecBlocks[b][i]);
    }
  }
  return out;
}

function getFormatBits(ecFormatBits, mask) {
  const data = (ecFormatBits << 3) | mask;
  let rem = data;
  for (let i = 0; i < 10; i += 1) {
    rem = (rem << 1) ^ ((rem >>> 9) * 0x537);
  }
  return ((data << 10) | rem) ^ 0x5412;
}

function getVersionBits(version) {
  let rem = version;
  for (let i = 0; i < 12; i += 1) {
    rem = (rem << 1) ^ ((rem >>> 11) * 0x1f25);
  }
  return (version << 12) | rem;
}

function createEmptyMatrix(size) {
  const modules = Array.from({ length: size }, () => new Uint8Array(size));
  const isFunction = Array.from({ length: size }, () => new Uint8Array(size));
  return { size, modules, isFunction };
}

function setFunctionModule(mat, x, y, dark) {
  if (x < 0 || y < 0 || x >= mat.size || y >= mat.size) return;
  mat.modules[y][x] = dark ? 1 : 0;
  mat.isFunction[y][x] = 1;
}

function drawFinderPattern(mat, cx, cy) {
  for (let dy = -4; dy <= 4; dy += 1) {
    for (let dx = -4; dx <= 4; dx += 1) {
      const dist = Math.max(Math.abs(dx), Math.abs(dy));
      const dark = dist !== 2 && dist !== 4;
      setFunctionModule(mat, cx + dx, cy + dy, dark);
    }
  }
}

function drawAlignmentPattern(mat, cx, cy) {
  for (let dy = -2; dy <= 2; dy += 1) {
    for (let dx = -2; dx <= 2; dx += 1) {
      const dark = Math.max(Math.abs(dx), Math.abs(dy)) !== 1;
      setFunctionModule(mat, cx + dx, cy + dy, dark);
    }
  }
}

function drawFunctionPatterns(mat, version, ecFormatBits) {
  const { size } = mat;

  // Timing patterns
  for (let i = 0; i < size; i += 1) {
    setFunctionModule(mat, 6, i, i % 2 === 0);
    setFunctionModule(mat, i, 6, i % 2 === 0);
  }

  // Finder patterns (3 corners)
  drawFinderPattern(mat, 3, 3);
  drawFinderPattern(mat, size - 4, 3);
  drawFinderPattern(mat, 3, size - 4);

  // Alignment patterns
  const align = ALIGNMENT_POSITIONS[version];
  const lastIdx = align.length - 1;
  for (let i = 0; i < align.length; i += 1) {
    for (let j = 0; j < align.length; j += 1) {
      if ((i === 0 && j === 0) || (i === 0 && j === lastIdx) || (i === lastIdx && j === 0)) {
        continue;
      }
      drawAlignmentPattern(mat, align[j], align[i]);
    }
  }

  // Dark module
  setFunctionModule(mat, 8, size - 8, true);

  // Reserve format info bits (temporary value with mask 0)
  drawFormatBits(mat, ecFormatBits, 0);

  // Version info bits (V7+)
  if (version >= 7) {
    const bits = getVersionBits(version);
    for (let i = 0; i < 18; i += 1) {
      const dark = ((bits >>> i) & 1) === 1;
      const a = size - 11 + (i % 3);
      const b = Math.floor(i / 3);
      setFunctionModule(mat, a, b, dark);
      setFunctionModule(mat, b, a, dark);
    }
  }
}

function drawFormatBits(mat, ecFormatBits, mask) {
  const { size } = mat;
  const bits = getFormatBits(ecFormatBits, mask);

  // First copy (around top-left finder)
  for (let i = 0; i <= 5; i += 1) setFunctionModule(mat, 8, i, ((bits >>> i) & 1) === 1);
  setFunctionModule(mat, 8, 7, ((bits >>> 6) & 1) === 1);
  setFunctionModule(mat, 8, 8, ((bits >>> 7) & 1) === 1);
  setFunctionModule(mat, 7, 8, ((bits >>> 8) & 1) === 1);
  for (let i = 9; i < 15; i += 1) setFunctionModule(mat, 14 - i, 8, ((bits >>> i) & 1) === 1);

  // Second copy (top-right & bottom-left)
  for (let i = 0; i < 8; i += 1) setFunctionModule(mat, size - 1 - i, 8, ((bits >>> i) & 1) === 1);
  for (let i = 8; i < 15; i += 1) setFunctionModule(mat, 8, size - 15 + i, ((bits >>> i) & 1) === 1);
}

function placeDataCodewords(mat, codewords) {
  const { size } = mat;
  let bitIdx = 0;
  const totalBits = codewords.length * 8;

  for (let right = size - 1; right >= 1; right -= 2) {
    if (right === 6) right = 5;
    for (let vert = 0; vert < size; vert += 1) {
      for (let j = 0; j < 2; j += 1) {
        const x = right - j;
        const upward = ((right + 1) & 2) === 0;
        const y = upward ? size - 1 - vert : vert;
        if (!mat.isFunction[y][x] && bitIdx < totalBits) {
          const byte = codewords[bitIdx >>> 3];
          const bit = (byte >>> (7 - (bitIdx & 7))) & 1;
          mat.modules[y][x] = bit;
          bitIdx += 1;
        }
      }
    }
  }
}

function isMasked(mask, x, y) {
  switch (mask) {
    case 0: return (x + y) % 2 === 0;
    case 1: return y % 2 === 0;
    case 2: return x % 3 === 0;
    case 3: return (x + y) % 3 === 0;
    case 4: return (Math.floor(x / 3) + Math.floor(y / 2)) % 2 === 0;
    case 5: return ((x * y) % 2) + ((x * y) % 3) === 0;
    case 6: return (((x * y) % 2) + ((x * y) % 3)) % 2 === 0;
    case 7: return (((x + y) % 2) + ((x * y) % 3)) % 2 === 0;
    default: return false;
  }
}

function applyMask(mat, mask) {
  const { size, modules, isFunction } = mat;
  for (let y = 0; y < size; y += 1) {
    for (let x = 0; x < size; x += 1) {
      if (!isFunction[y][x] && isMasked(mask, x, y)) {
        modules[y][x] ^= 1;
      }
    }
  }
}

function finderPenaltyCount(runHistory, size) {
  const n = runHistory[1];
  const core =
    n > 0 &&
    runHistory[2] === n &&
    runHistory[3] === n * 3 &&
    runHistory[4] === n &&
    runHistory[5] === n;
  return (
    (core && runHistory[0] >= n * 4 && runHistory[6] >= n ? 1 : 0) +
    (core && runHistory[6] >= n * 4 && runHistory[0] >= n ? 1 : 0)
  ) * 40 + (size < 0 ? 0 : 0);
}

function computePenalty(mat) {
  const { size, modules } = mat;
  let penalty = 0;

  // Rule 1 & Rule 3 (horizontal)
  for (let y = 0; y < size; y += 1) {
    let runColor = 0;
    let runLen = 0;
    const hist = [0, 0, 0, 0, 0, 0, 0];
    const pushHist = (len) => {
      hist.pop();
      hist.unshift(len);
    };

    for (let x = 0; x < size; x += 1) {
      const c = modules[y][x];
      if (c === runColor) {
        runLen += 1;
        if (runLen === 5) penalty += 3;
        else if (runLen > 5) penalty += 1;
      } else {
        if (runLen > 0) pushHist(runLen);
        if (c === 1) penalty += finderPenaltyCount(hist, size);
        runColor = c;
        runLen = 1;
      }
    }
    pushHist(runLen);
    if (runColor === 0) penalty += finderPenaltyCount(hist, size);
  }

  // Rule 1 & Rule 3 (vertical)
  for (let x = 0; x < size; x += 1) {
    let runColor = 0;
    let runLen = 0;
    const hist = [0, 0, 0, 0, 0, 0, 0];
    const pushHist = (len) => {
      hist.pop();
      hist.unshift(len);
    };

    for (let y = 0; y < size; y += 1) {
      const c = modules[y][x];
      if (c === runColor) {
        runLen += 1;
        if (runLen === 5) penalty += 3;
        else if (runLen > 5) penalty += 1;
      } else {
        if (runLen > 0) pushHist(runLen);
        if (c === 1) penalty += finderPenaltyCount(hist, size);
        runColor = c;
        runLen = 1;
      }
    }
    pushHist(runLen);
    if (runColor === 0) penalty += finderPenaltyCount(hist, size);
  }

  // Rule 2: 2x2 blocks
  for (let y = 0; y < size - 1; y += 1) {
    for (let x = 0; x < size - 1; x += 1) {
      const c = modules[y][x];
      if (
        c === modules[y][x + 1] &&
        c === modules[y + 1][x] &&
        c === modules[y + 1][x + 1]
      ) {
        penalty += 3;
      }
    }
  }

  // Rule 4: dark/light balance
  let dark = 0;
  for (let y = 0; y < size; y += 1) {
    for (let x = 0; x < size; x += 1) {
      dark += modules[y][x];
    }
  }
  const total = size * size;
  const k = Math.ceil(Math.abs(dark * 20 - total * 10) / total) - 1;
  penalty += Math.max(0, k) * 10;

  return penalty;
}

export function generateQrMatrix(text, { forceEcLevel = null } = {}) {
  const bytes = new TextEncoder().encode(String(text || ''));
  let chosen;
  if (forceEcLevel === 'L') {
    for (let v = 1; v <= 40; v += 1) {
      if (bytes.length <= getDataCapacityBytes(v, EC_TABLE_L)) {
        chosen = { version: v, ecLevel: EC_LEVEL_L, ecTable: EC_TABLE_L };
        break;
      }
    }
  } else if (forceEcLevel === 'M') {
    for (let v = 1; v <= 40; v += 1) {
      if (bytes.length <= getDataCapacityBytes(v, EC_TABLE_M)) {
        chosen = { version: v, ecLevel: EC_LEVEL_M, ecTable: EC_TABLE_M };
        break;
      }
    }
  } else {
    chosen = chooseVersionAndEc(bytes.length);
  }

  if (!chosen) {
    throw new Error('Link ist zu lang für einen QR-Code.');
  }

  const { version, ecLevel, ecTable } = chosen;
  const size = 17 + 4 * version;
  const codewords = buildFinalCodewords(bytes, version, ecTable);

  const mat = createEmptyMatrix(size);
  drawFunctionPatterns(mat, version, ecLevel.formatBits);
  placeDataCodewords(mat, codewords);

  let bestMask = 0;
  let bestPenalty = Infinity;
  for (let mask = 0; mask < 8; mask += 1) {
    applyMask(mat, mask);
    drawFormatBits(mat, ecLevel.formatBits, mask);
    const penalty = computePenalty(mat);
    if (penalty < bestPenalty) {
      bestPenalty = penalty;
      bestMask = mask;
    }
    applyMask(mat, mask); // undo
  }

  applyMask(mat, bestMask);
  drawFormatBits(mat, ecLevel.formatBits, bestMask);

  return {
    version,
    size,
    mask: bestMask,
    ecLevel: ecLevel.name,
    modules: mat.modules,
  };
}

export function buildQrSvgPath(matrix, quietZone = 4) {
  const { size, modules } = matrix;
  const parts = [];
  for (let y = 0; y < size; y += 1) {
    let x = 0;
    while (x < size) {
      if (modules[y][x] === 1) {
        const startX = x;
        while (x < size && modules[y][x] === 1) x += 1;
        parts.push(`M${startX + quietZone},${y + quietZone}h${x - startX}v1h-${x - startX}z`);
      } else {
        x += 1;
      }
    }
  }
  return parts.join('');
}

export function renderQrSvgElement(svgEl, text, { quietZone = 4 } = {}) {
  const qr = generateQrMatrix(text);
  const viewSize = qr.size + quietZone * 2;
  svgEl.setAttribute('viewBox', `0 0 ${viewSize} ${viewSize}`);
  svgEl.setAttribute('shape-rendering', 'crispEdges');
  svgEl.textContent = '';

  const ns = 'http://www.w3.org/2000/svg';
  const bg = document.createElementNS(ns, 'rect');
  bg.setAttribute('width', String(viewSize));
  bg.setAttribute('height', String(viewSize));
  bg.setAttribute('fill', '#ffffff');

  const path = document.createElementNS(ns, 'path');
  path.setAttribute('d', buildQrSvgPath(qr, quietZone));
  path.setAttribute('fill', '#000000');

  svgEl.append(bg, path);
  return qr;
}
