/**
 * Self-contained ISO/IEC 18004 QR Code Generator (Byte mode, ECC Level M, Versions 1–10).
 * Generates a crisp PNG Data URL on an HTML5 Canvas for UPI payment QR codes in PDFs.
 */

// GF(256) log/exp tables with primitive polynomial 0x11d
const GF_EXP = new Uint8Array(512);
const GF_LOG = new Uint8Array(256);
(() => {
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
})();

const gfMul = (a, b) => (a === 0 || b === 0 ? 0 : GF_EXP[GF_LOG[a] + GF_LOG[b]]);

const rsGeneratorPoly = (ecCount) => {
  let poly = [1];
  for (let i = 0; i < ecCount; i += 1) {
    const next = new Array(poly.length + 1).fill(0);
    const factor = GF_EXP[i];
    for (let j = 0; j < poly.length; j += 1) {
      next[j] ^= poly[j];
      next[j + 1] ^= gfMul(poly[j], factor);
    }
    poly = next;
  }
  return poly;
};

const rsEncode = (data, ecCount) => {
  const gen = rsGeneratorPoly(ecCount);
  const res = new Uint8Array(data.length + ecCount);
  res.set(data);
  for (let i = 0; i < data.length; i += 1) {
    const coef = res[i];
    if (coef !== 0) {
      for (let j = 0; j < gen.length; j += 1) {
        res[i + j] ^= gfMul(gen[j], coef);
      }
    }
  }
  return res.slice(data.length);
};

// Version specs for ECC Level M: [totalDataCodewords, ecPerBlock, [blockCountsAndDataLen...]]
// Format: { totalData, ecPerBlock, blocks: [[count, dataCodewords], ...] }
const VERSION_M_SPECS = {
  1: { totalData: 16, ecPerBlock: 10, blocks: [[1, 16]] },
  2: { totalData: 28, ecPerBlock: 16, blocks: [[1, 28]] },
  3: { totalData: 44, ecPerBlock: 26, blocks: [[1, 44]] },
  4: { totalData: 64, ecPerBlock: 18, blocks: [[2, 32]] },
  5: { totalData: 86, ecPerBlock: 24, blocks: [[2, 43]] },
  6: { totalData: 108, ecPerBlock: 16, blocks: [[4, 27]] },
  7: { totalData: 124, ecPerBlock: 18, blocks: [[4, 31]] },
  8: { totalData: 154, ecPerBlock: 22, blocks: [[2, 38], [2, 39]] },
  9: { totalData: 182, ecPerBlock: 22, blocks: [[3, 36], [2, 37]] },
  10: { totalData: 216, ecPerBlock: 26, blocks: [[4, 43], [1, 44]] },
};

const ALIGNMENT_POSITIONS = {
  1: [],
  2: [6, 18],
  3: [6, 22],
  4: [6, 26],
  5: [6, 30],
  6: [6, 34],
  7: [6, 22, 38],
  8: [6, 24, 42],
  9: [6, 26, 46],
  10: [6, 28, 50],
};

const utf8Bytes = (str) => {
  if (typeof TextEncoder !== 'undefined') {
    return Array.from(new TextEncoder().encode(str));
  }
  const bytes = [];
  for (let i = 0; i < str.length; i += 1) {
    const c = str.charCodeAt(i);
    if (c < 0x80) bytes.push(c);
    else if (c < 0x800) bytes.push(0xc0 | (c >> 6), 0x80 | (c & 0x3f));
    else bytes.push(0xe0 | (c >> 12), 0x80 | ((c >> 6) & 0x3f), 0x80 | (c & 0x3f));
  }
  return bytes;
};

const chooseVersion = (byteLen) => {
  for (let v = 1; v <= 10; v += 1) {
    const countBits = v <= 9 ? 8 : 16;
    const bitCapacity = VERSION_M_SPECS[v].totalData * 8;
    if (4 + countBits + byteLen * 8 <= bitCapacity) {
      return v;
    }
  }
  return 10;
};

const buildCodewords = (bytes, version) => {
  const spec = VERSION_M_SPECS[version];
  const countBits = version <= 9 ? 8 : 16;
  const maxBytes = Math.floor((spec.totalData * 8 - 4 - countBits) / 8);
  const payload = bytes.slice(0, maxBytes);

  const bits = [];
  const pushBits = (val, len) => {
    for (let i = len - 1; i >= 0; i -= 1) {
      bits.push((val >> i) & 1);
    }
  };

  pushBits(0b0100, 4); // Byte mode
  pushBits(payload.length, countBits);
  payload.forEach((b) => pushBits(b, 8));

  const totalBits = spec.totalData * 8;
  const termLen = Math.min(4, totalBits - bits.length);
  pushBits(0, termLen);
  while (bits.length % 8 !== 0) bits.push(0);

  const dataBytes = [];
  for (let i = 0; i < bits.length; i += 8) {
    let val = 0;
    for (let j = 0; j < 8; j += 1) val = (val << 1) | bits[i + j];
    dataBytes.push(val);
  }
  const pads = [0xec, 0x11];
  let padIdx = 0;
  while (dataBytes.length < spec.totalData) {
    dataBytes.push(pads[padIdx % 2]);
    padIdx += 1;
  }

  // Split into RS blocks
  const dataBlocks = [];
  const ecBlocks = [];
  let offset = 0;
  spec.blocks.forEach(([count, len]) => {
    for (let c = 0; c < count; c += 1) {
      const slice = new Uint8Array(dataBytes.slice(offset, offset + len));
      offset += len;
      dataBlocks.push(slice);
      ecBlocks.push(rsEncode(slice, spec.ecPerBlock));
    }
  });

  // Interleave data codewords, then EC codewords
  const interleaved = [];
  const maxDataLen = Math.max(...dataBlocks.map((b) => b.length));
  for (let i = 0; i < maxDataLen; i += 1) {
    dataBlocks.forEach((b) => {
      if (i < b.length) interleaved.push(b[i]);
    });
  }
  for (let i = 0; i < spec.ecPerBlock; i += 1) {
    ecBlocks.forEach((b) => {
      if (i < b.length) interleaved.push(b[i]);
    });
  }
  return interleaved;
};

const bchFormatInfo = (eccLevelBits, maskPattern) => {
  const data = (eccLevelBits << 3) | maskPattern;
  let d = data << 10;
  const poly = 0x537;
  for (let i = 14; i >= 10; i -= 1) {
    if ((d >> i) & 1) d ^= poly << (i - 10);
  }
  return ((data << 10) | d) ^ 0x5412;
};

const bchVersionInfo = (version) => {
  let d = version << 12;
  const poly = 0x1f25;
  for (let i = 17; i >= 12; i -= 1) {
    if ((d >> i) & 1) d ^= poly << (i - 12);
  }
  return (version << 12) | d;
};

const createEmptyMatrix = (version) => {
  const size = version * 4 + 17;
  const modules = Array.from({ length: size }, () => new Int8Array(size));
  const isFunc = Array.from({ length: size }, () => new Uint8Array(size));

  const setFunc = (r, c, dark) => {
    if (r >= 0 && r < size && c >= 0 && c < size) {
      modules[r][c] = dark ? 1 : 0;
      isFunc[r][c] = 1;
    }
  };

  const drawFinder = (top, left) => {
    for (let r = -1; r <= 7; r += 1) {
      for (let c = -1; c <= 7; c += 1) {
        const rr = top + r;
        const cc = left + c;
        if (rr < 0 || rr >= size || cc < 0 || cc >= size) continue;
        const inOuter = r >= 0 && r <= 6 && c >= 0 && c <= 6;
        const onBorder = r === 0 || r === 6 || c === 0 || c === 6;
        const inInner = r >= 2 && r <= 4 && c >= 2 && c <= 4;
        setFunc(rr, cc, inOuter && (onBorder || inInner));
      }
    }
  };

  drawFinder(0, 0);
  drawFinder(0, size - 7);
  drawFinder(size - 7, 0);

  // Alignment patterns
  const pos = ALIGNMENT_POSITIONS[version] || [];
  for (let i = 0; i < pos.length; i += 1) {
    for (let j = 0; j < pos.length; j += 1) {
      const rCenter = pos[i];
      const cCenter = pos[j];
      const overlapsFinder =
        (rCenter <= 8 && cCenter <= 8) ||
        (rCenter <= 8 && cCenter >= size - 9) ||
        (rCenter >= size - 9 && cCenter <= 8);
      if (overlapsFinder) continue;
      for (let dr = -2; dr <= 2; dr += 1) {
        for (let dc = -2; dc <= 2; dc += 1) {
          const dark = Math.abs(dr) === 2 || Math.abs(dc) === 2 || (dr === 0 && dc === 0);
          setFunc(rCenter + dr, cCenter + dc, dark);
        }
      }
    }
  }

  // Timing patterns
  for (let i = 8; i < size - 8; i += 1) {
    if (!isFunc[6][i]) setFunc(6, i, i % 2 === 0);
    if (!isFunc[i][6]) setFunc(i, 6, i % 2 === 0);
  }

  // Dark module
  setFunc(size - 8, 8, true);

  // Reserve format info cells
  for (let i = 0; i < 9; i += 1) {
    if (!isFunc[8][i]) setFunc(8, i, false);
    if (!isFunc[i][8]) setFunc(i, 8, false);
  }
  for (let i = 0; i < 8; i += 1) {
    setFunc(8, size - 1 - i, false);
    if (i < 7) setFunc(size - 1 - i, 8, false);
  }

  // Reserve & write version info for v >= 7
  if (version >= 7) {
    const vBits = bchVersionInfo(version);
    for (let i = 0; i < 18; i += 1) {
      const dark = ((vBits >> i) & 1) === 1;
      const a = Math.floor(i / 3);
      const b = (i % 3) + size - 11;
      setFunc(a, b, dark);
      setFunc(b, a, dark);
    }
  }

  return { size, modules, isFunc };
};

const placeDataBits = (size, modules, isFunc, codewords) => {
  const bits = [];
  codewords.forEach((byte) => {
    for (let i = 7; i >= 0; i -= 1) bits.push((byte >> i) & 1);
  });

  let bitIdx = 0;
  let upward = true;
  for (let right = size - 1; right >= 1; right -= 2) {
    if (right === 6) right = 5;
    for (let vert = 0; vert < size; vert += 1) {
      const r = upward ? size - 1 - vert : vert;
      for (let lr = 0; lr < 2; lr += 1) {
        const c = right - lr;
        if (!isFunc[r][c]) {
          modules[r][c] = bitIdx < bits.length ? bits[bitIdx] : 0;
          bitIdx += 1;
        }
      }
    }
    upward = !upward;
  }
};

const MASK_FNS = [
  (r, c) => (r + c) % 2 === 0,
  (r) => r % 2 === 0,
  (_r, c) => c % 3 === 0,
  (r, c) => (r + c) % 3 === 0,
  (r, c) => (Math.floor(r / 2) + Math.floor(c / 3)) % 2 === 0,
  (r, c) => ((r * c) % 2) + ((r * c) % 3) === 0,
  (r, c) => (((r * c) % 2) + ((r * c) % 3)) % 2 === 0,
  (r, c) => (((r + c) % 2) + ((r * c) % 3)) % 2 === 0,
];

const writeFormatInfo = (size, modules, maskId) => {
  // ECC level M = 00
  const fmt = bchFormatInfo(0b00, maskId);
  for (let i = 0; i < 15; i += 1) {
    const dark = ((fmt >> i) & 1) === 1 ? 1 : 0;
    // Vertical
    if (i < 6) modules[i][8] = dark;
    else if (i < 8) modules[i + 1][8] = dark;
    else modules[size - 15 + i][8] = dark;
    // Horizontal
    if (i < 8) modules[8][size - 1 - i] = dark;
    else if (i < 9) modules[8][15 - i] = dark;
    else modules[8][14 - i] = dark;
  }
};

const evaluatePenalty = (size, m) => {
  let score = 0;
  // Rule 1: 5+ consecutive same-color modules
  for (let r = 0; r < size; r += 1) {
    let runLen = 1;
    for (let c = 1; c < size; c += 1) {
      if (m[r][c] === m[r][c - 1]) runLen += 1;
      else {
        if (runLen >= 5) score += 3 + (runLen - 5);
        runLen = 1;
      }
    }
    if (runLen >= 5) score += 3 + (runLen - 5);
  }
  for (let c = 0; c < size; c += 1) {
    let runLen = 1;
    for (let r = 1; r < size; r += 1) {
      if (m[r][c] === m[r - 1][c]) runLen += 1;
      else {
        if (runLen >= 5) score += 3 + (runLen - 5);
        runLen = 1;
      }
    }
    if (runLen >= 5) score += 3 + (runLen - 5);
  }
  // Rule 2: 2x2 blocks
  for (let r = 0; r < size - 1; r += 1) {
    for (let c = 0; c < size - 1; c += 1) {
      const v = m[r][c];
      if (m[r][c + 1] === v && m[r + 1][c] === v && m[r + 1][c + 1] === v) score += 3;
    }
  }
  // Rule 3: finder-like patterns 1011101 + 0000
  const p1 = [1, 0, 1, 1, 1, 0, 1, 0, 0, 0, 0];
  const p2 = [0, 0, 0, 0, 1, 0, 1, 1, 1, 0, 1];
  for (let r = 0; r < size; r += 1) {
    for (let c = 0; c <= size - 11; c += 1) {
      let m1 = true;
      let m2 = true;
      for (let k = 0; k < 11; k += 1) {
        if (m[r][c + k] !== p1[k]) m1 = false;
        if (m[r][c + k] !== p2[k]) m2 = false;
      }
      if (m1 || m2) score += 40;
    }
  }
  for (let c = 0; c < size; c += 1) {
    for (let r = 0; r <= size - 11; r += 1) {
      let m1 = true;
      let m2 = true;
      for (let k = 0; k < 11; k += 1) {
        if (m[r + k][c] !== p1[k]) m1 = false;
        if (m[r + k][c] !== p2[k]) m2 = false;
      }
      if (m1 || m2) score += 40;
    }
  }
  // Rule 4: dark ratio
  let darkCount = 0;
  for (let r = 0; r < size; r += 1) {
    for (let c = 0; c < size; c += 1) if (m[r][c]) darkCount += 1;
  }
  const pct = (darkCount * 100) / (size * size);
  const k = Math.min(Math.abs(Math.floor(pct / 5) * 5 - 50), Math.abs(Math.ceil(pct / 5) * 5 - 50)) / 5;
  score += k * 10;
  return score;
};

export const generateQRMatrix = (text) => {
  const bytes = utf8Bytes(String(text || ''));
  const version = chooseVersion(bytes.length);
  const codewords = buildCodewords(bytes, version);
  const { size, modules, isFunc } = createEmptyMatrix(version);
  placeDataBits(size, modules, isFunc, codewords);

  let bestMask = 0;
  let bestScore = Infinity;
  let bestMatrix = null;

  for (let maskId = 0; maskId < 8; maskId += 1) {
    const candidate = modules.map((row) => new Int8Array(row));
    const fn = MASK_FNS[maskId];
    for (let r = 0; r < size; r += 1) {
      for (let c = 0; c < size; c += 1) {
        if (!isFunc[r][c] && fn(r, c)) {
          candidate[r][c] ^= 1;
        }
      }
    }
    writeFormatInfo(size, candidate, maskId);
    const score = evaluatePenalty(size, candidate);
    if (score < bestScore) {
      bestScore = score;
      bestMask = maskId;
      bestMatrix = candidate;
    }
  }

  return { size, matrix: bestMatrix, version, mask: bestMask };
};

export const generateQRDataUrl = (text, pixelSize = 220) => {
  if (!text || typeof document === 'undefined') return null;
  try {
    const { size, matrix } = generateQRMatrix(text);
    const quiet = 2;
    const totalModules = size + quiet * 2;
    const scale = Math.max(4, Math.floor(pixelSize / totalModules));
    const canvasSize = totalModules * scale;

    const canvas = document.createElement('canvas');
    canvas.width = canvasSize;
    canvas.height = canvasSize;
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(0, 0, canvasSize, canvasSize);

    ctx.fillStyle = '#000000';
    for (let r = 0; r < size; r += 1) {
      for (let c = 0; c < size; c += 1) {
        if (matrix[r][c]) {
          ctx.fillRect((c + quiet) * scale, (r + quiet) * scale, scale, scale);
        }
      }
    }
    return canvas.toDataURL('image/png');
  } catch {
    return null;
  }
};
