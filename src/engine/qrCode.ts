/**
 * Compact, zero-dependency QR Code Matrix Generator (Byte mode, Version 1..10, EC Level L)
 * for generating crisp offline SVG QR codes from shareable jam URLs.
 */

// Galois Field GF(256) with primitive polynomial 0x11d
const GF_EXP = new Uint8Array(512);
const GF_LOG = new Uint8Array(256);
(() => {
  let x = 1;
  for (let i = 0; i < 255; i++) {
    GF_EXP[i] = x;
    GF_LOG[x] = i;
    x <<= 1;
    if (x & 0x100) x ^= 0x11d;
  }
  for (let i = 255; i < 512; i++) GF_EXP[i] = GF_EXP[i - 255];
})();

function gfMul(a: number, b: number): number {
  if (a === 0 || b === 0) return 0;
  return GF_EXP[GF_LOG[a] + GF_LOG[b]];
}

function rsGeneratorPoly(ecLen: number): number[] {
  let poly = [1];
  for (let i = 0; i < ecLen; i++) {
    const next = new Array<number>(poly.length + 1).fill(0);
    const factor = GF_EXP[i];
    for (let j = 0; j < poly.length; j++) {
      next[j] ^= poly[j];
      next[j + 1] ^= gfMul(poly[j], factor);
    }
    poly = next;
  }
  return poly;
}

function rsEncode(data: number[], ecLen: number): number[] {
  const gen = rsGeneratorPoly(ecLen);
  const res = [...data, ...new Array<number>(ecLen).fill(0)];
  for (let i = 0; i < data.length; i++) {
    const coef = res[i];
    if (coef !== 0) {
      for (let j = 0; j < gen.length; j++) {
        res[i + j] ^= gfMul(gen[j], coef);
      }
    }
  }
  return res.slice(data.length);
}

// EC Level L capacities for Versions 1..13 (up to 425 UTF-8 bytes)
const VERSION_SPECS: {
  ver: number;
  size: number;
  dataCodewords: number;
  dataCap: number;
  ecPerBlock: number;
  blocks: number;
  align: number[];
}[] = [
  { ver: 1, size: 21, dataCodewords: 19, dataCap: 17, ecPerBlock: 7, blocks: 1, align: [] },
  { ver: 2, size: 25, dataCodewords: 34, dataCap: 32, ecPerBlock: 10, blocks: 1, align: [6, 18] },
  { ver: 3, size: 29, dataCodewords: 55, dataCap: 53, ecPerBlock: 15, blocks: 1, align: [6, 22] },
  { ver: 4, size: 33, dataCodewords: 80, dataCap: 78, ecPerBlock: 20, blocks: 1, align: [6, 26] },
  { ver: 5, size: 37, dataCodewords: 108, dataCap: 106, ecPerBlock: 26, blocks: 1, align: [6, 30] },
  { ver: 6, size: 41, dataCodewords: 136, dataCap: 134, ecPerBlock: 18, blocks: 2, align: [6, 34] },
  { ver: 7, size: 45, dataCodewords: 156, dataCap: 154, ecPerBlock: 20, blocks: 2, align: [6, 22, 38] },
  { ver: 8, size: 49, dataCodewords: 194, dataCap: 192, ecPerBlock: 24, blocks: 2, align: [6, 24, 42] },
  { ver: 9, size: 53, dataCodewords: 232, dataCap: 230, ecPerBlock: 30, blocks: 2, align: [6, 26, 46] },
  { ver: 10, size: 57, dataCodewords: 274, dataCap: 271, ecPerBlock: 18, blocks: 4, align: [6, 28, 50] },
  { ver: 11, size: 61, dataCodewords: 324, dataCap: 321, ecPerBlock: 20, blocks: 4, align: [6, 30, 54] },
  { ver: 12, size: 65, dataCodewords: 370, dataCap: 367, ecPerBlock: 24, blocks: 4, align: [6, 32, 58] },
  { ver: 13, size: 69, dataCodewords: 428, dataCap: 425, ecPerBlock: 26, blocks: 4, align: [6, 34, 62] },
];

function computeVersionInfoBch(ver: number): number {
  let d = ver << 12;
  for (let i = 17; i >= 12; i--) {
    if ((d >> i) & 1) d ^= 0x1f25 << (i - 12);
  }
  return (ver << 12) | d;
}

export function generateQrMatrix(text: string): boolean[][] {
  const utf8 = Array.from(new TextEncoder().encode(text));
  const spec =
    VERSION_SPECS.find((v) => utf8.length <= v.dataCap) ??
    VERSION_SPECS[VERSION_SPECS.length - 1];
  const payload = utf8.slice(0, spec.dataCap);

  // Encode Byte mode bit stream
  const bits: number[] = [];
  const pushBits = (val: number, len: number) => {
    for (let i = len - 1; i >= 0; i--) bits.push((val >> i) & 1);
  };

  pushBits(0b0100, 4); // Byte mode
  pushBits(payload.length, spec.ver >= 10 ? 16 : 8);
  payload.forEach((b) => pushBits(b, 8));

  const targetBytes = spec.dataCodewords;
  const targetBits = targetBytes * 8;

  for (let i = 0; i < 4 && bits.length < targetBits; i++) bits.push(0);
  while (bits.length % 8 !== 0) bits.push(0);

  const codewords: number[] = [];
  for (let i = 0; i < bits.length; i += 8) {
    let b = 0;
    for (let j = 0; j < 8; j++) b = (b << 1) | bits[i + j];
    codewords.push(b);
  }
  const padBytes = [0xec, 0x11];
  let padIdx = 0;
  while (codewords.length < targetBytes) {
    codewords.push(padBytes[padIdx % 2]);
    padIdx++;
  }

  // Split into blocks & compute Reed-Solomon EC
  const blocks: number[][] = [];
  const ecBlocks: number[][] = [];
  const baseBlockLen = Math.floor(codewords.length / spec.blocks);
  const extraBlocks = codewords.length % spec.blocks;
  let offset = 0;
  for (let b = 0; b < spec.blocks; b++) {
    const len = baseBlockLen + (b >= spec.blocks - extraBlocks ? 1 : 0);
    const slice = codewords.slice(offset, offset + len);
    offset += len;
    blocks.push(slice);
    ecBlocks.push(rsEncode(slice, spec.ecPerBlock));
  }

  // Interleave data + EC codewords
  const finalBytes: number[] = [];
  const maxBlockLen = Math.max(...blocks.map((b) => b.length));
  for (let i = 0; i < maxBlockLen; i++) {
    for (const blk of blocks) if (i < blk.length) finalBytes.push(blk[i]);
  }
  for (let i = 0; i < spec.ecPerBlock; i++) {
    for (const ec of ecBlocks) if (i < ec.length) finalBytes.push(ec[i]);
  }

  // Build QR Matrix
  const n = spec.size;
  const mat: (boolean | null)[][] = Array.from({ length: n }, () => new Array<boolean | null>(n).fill(null));
  const reserved: boolean[][] = Array.from({ length: n }, () => new Array<boolean>(n).fill(false));

  const setMod = (r: number, c: number, val: boolean, lock = true) => {
    if (r < 0 || r >= n || c < 0 || c >= n) return;
    mat[r][c] = val;
    if (lock) reserved[r][c] = true;
  };

  const placeFinder = (r0: number, c0: number) => {
    for (let dr = -1; dr <= 7; dr++) {
      for (let dc = -1; dc <= 7; dc++) {
        const r = r0 + dr;
        const c = c0 + dc;
        if (r < 0 || r >= n || c < 0 || c >= n) continue;
        const inOuter = dr >= 0 && dr <= 6 && dc >= 0 && dc <= 6;
        const isDark =
          inOuter &&
          (dr === 0 || dr === 6 || dc === 0 || dc === 6 || (dr >= 2 && dr <= 4 && dc >= 2 && dc <= 4));
        setMod(r, c, isDark, true);
      }
    }
  };

  placeFinder(0, 0);
  placeFinder(0, n - 7);
  placeFinder(n - 7, 0);

  // Timing patterns
  for (let i = 8; i < n - 8; i++) {
    setMod(6, i, i % 2 === 0, true);
    setMod(i, 6, i % 2 === 0, true);
  }

  // Alignment patterns
  for (const r of spec.align) {
    for (const c of spec.align) {
      if (reserved[r][c]) continue;
      for (let dr = -2; dr <= 2; dr++) {
        for (let dc = -2; dc <= 2; dc++) {
          const isDark = Math.abs(dr) === 2 || Math.abs(dc) === 2 || (dr === 0 && dc === 0);
          setMod(r + dr, c + dc, isDark, true);
        }
      }
    }
  }

  // Reserve format info + dark module
  setMod(n - 8, 8, true, true);
  for (let i = 0; i < 9; i++) {
    if (i !== 6) {
      reserved[8][i] = true;
      reserved[i][8] = true;
    }
  }
  for (let i = 0; i < 8; i++) {
    reserved[8][n - 1 - i] = true;
    reserved[n - 1 - i][8] = true;
  }

  // Reserve version info if ver >= 7
  if (spec.ver >= 7) {
    for (let i = 0; i < 6; i++) {
      for (let j = 0; j < 3; j++) {
        reserved[i][n - 11 + j] = true;
        reserved[n - 11 + j][i] = true;
      }
    }
  }

  // Place data bits (mask 0: (r + c) % 2 === 0)
  const bitStream: number[] = [];
  for (const byte of finalBytes) {
    for (let i = 7; i >= 0; i--) bitStream.push((byte >> i) & 1);
  }

  let bitIdx = 0;
  let up = true;
  for (let col = n - 1; col >= 1; col -= 2) {
    if (col === 6) col--;
    for (let step = 0; step < n; step++) {
      const r = up ? n - 1 - step : step;
      for (const c of [col, col - 1]) {
        if (!reserved[r][c]) {
          const bit = bitIdx < bitStream.length ? bitStream[bitIdx++] : 0;
          const masked = (r + c) % 2 === 0 ? bit ^ 1 : bit;
          mat[r][c] = masked === 1;
        }
      }
    }
    up = !up;
  }

  // Write Format Info for EC Level L (01) + Mask 0 (000) -> 15-bit BCH: 111011111000100
  const fmt = 0b111011111000100;
  const fmtBits = Array.from({ length: 15 }, (_, i) => ((fmt >> (14 - i)) & 1) === 1);
  // Top-left reads MSB (bit 14) from (8, 0) inward to (8, 8) then up to (0, 8)
  const topLeftR = [8, 8, 8, 8, 8, 8, 8, 8, 7, 5, 4, 3, 2, 1, 0];
  const topLeftC = [0, 1, 2, 3, 4, 5, 7, 8, 8, 8, 8, 8, 8, 8, 8];
  for (let i = 0; i < 15; i++) {
    mat[topLeftR[i]][topLeftC[i]] = fmtBits[i];
    if (i < 7) mat[n - 1 - i][8] = fmtBits[i];
    else mat[8][n - 15 + i] = fmtBits[i];
  }

  if (spec.ver >= 7) {
    const vInfo = computeVersionInfoBch(spec.ver);
    for (let i = 0; i < 18; i++) {
      const dark = ((vInfo >> i) & 1) === 1;
      const r = Math.floor(i / 3);
      const c = n - 11 + (i % 3);
      mat[r][c] = dark;
      mat[c][r] = dark;
    }
  }

  return mat.map((row) => row.map((v) => Boolean(v)));
}
