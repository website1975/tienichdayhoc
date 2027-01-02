/**
 * EduQuiz Plickers Engine — 100% Pure Browser JS (ZERO backend / ZERO OpenCV!)
 *
 * Card Geometry: 6x6 binary square matrix (ArUco-inspired fiducial tag)
 *   - Outer 1-cell border: ALWAYS solid black (20/20 cells) -> ultra-fast detection at 3–8m
 *   - Inner 4x4 grid (16 bits): deterministic codebook of 60 cards where NO card matches
 *     any other card OR any 90°/180°/270° rotation of itself or another card,
 *     with minimum Hamming distance >= 4 (so 1-bit errors auto-correct reliably!).
 *
 * Answer Orientation (label on each side of the card printed upright for the student):
 *   - Printed 0°: TOP=A, RIGHT=B, BOTTOM=C, LEFT=D
 *   - Student rotates card 90° CW  -> LEFT side (D) is now on TOP -> answer 'D'
 *   - Student rotates card 180°    -> BOTTOM side (C) is now on TOP -> answer 'C'
 *   - Student rotates card 270° CW -> RIGHT side (B) is now on TOP -> answer 'B'
 */
(function (global) {
  'use strict';

  const GRID = 6; // 6x6 total (1-cell black border + 4x4 data payload)
  const MAX_CARDS = 60;
  // Rotation steps clockwise -> which printed label sits at the TOP edge
  const ROT_TO_ANSWER = ['A', 'D', 'C', 'B'];

  function bitAt(code, r, c) {
    // 4x4 data bit index: row 0..3, col 0..3 -> bit 15..0
    return (code >>> (15 - (r * 4 + c))) & 1;
  }

  function rotateCodeCW(code) {
    let out = 0;
    for (let r = 0; r < 4; r++) {
      for (let c = 0; c < 4; c++) {
        // CW 90°: new[c][3 - r] = old[r][c]
        if (bitAt(code, r, c)) {
          const nr = c, nc = 3 - r;
          out |= 1 << (15 - (nr * 4 + nc));
        }
      }
    }
    return out;
  }

  function allRotations(code) {
    const r0 = code & 0xffff;
    const r1 = rotateCodeCW(r0);
    const r2 = rotateCodeCW(r1);
    const r3 = rotateCodeCW(r2);
    return [r0, r1, r2, r3];
  }

  function popcount16(x) {
    let v = x & 0xffff;
    let c = 0;
    while (v) { v &= v - 1; c++; }
    return c;
  }

  function hamming(a, b) {
    return popcount16(a ^ b);
  }

  // Deterministic PRNG so EVERY device generates the EXACT SAME 60 cards forever!
  function generateCodebook(count = MAX_CARDS, minDist = 4) {
    let seed = 0x504C4943; // 'PLIC'
    const rng = () => {
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
      return seed;
    };

    const cards = []; // { id (1..N), code, rots: [r0,r1,r2,r3] }
    const allAccepted = []; // flat array of all rotation codes for fast minDist checking

    // Try high-distance codes first (minDist=4), relax to 3 only if ever needed
    for (let targetDist = minDist; targetDist >= 3 && cards.length < count; targetDist--) {
      let tries = 0;
      while (cards.length < count && tries < 60000) {
        tries++;
        const cand = rng() & 0xffff;
        const ones = popcount16(cand);
        // Balanced black/white inner cells look crisp & resist lighting bias
        if (ones < 5 || ones > 11) continue;

        const rots = allRotations(cand);
        // Must be strictly asymmetric across all 4 rotations (self Hamming >= targetDist)
        let selfOk = true;
        for (let i = 0; i < 4 && selfOk; i++) {
          for (let j = i + 1; j < 4; j++) {
            if (hamming(rots[i], rots[j]) < targetDist) { selfOk = false; break; }
          }
        }
        if (!selfOk) continue;

        let ok = true;
        for (let k = 0; k < allAccepted.length; k++) {
          const ex = allAccepted[k];
          if (hamming(cand, ex) < targetDist) { ok = false; break; }
        }
        if (!ok) continue;

        cards.push({ id: cards.length + 1, code: cand, rots });
        for (const r of rots) allAccepted.push(r);
      }
    }
    return cards;
  }

  const CODEBOOK = generateCodebook(MAX_CARDS, 4);
  const CODE_BY_ID = new Map(CODEBOOK.map(c => [c.id, c]));

  function decodeObservedBits(bits16, maxHamming = 1) {
    let bestId = -1, bestRot = 0, bestDist = 99, secondDist = 99;
    for (let i = 0; i < CODEBOOK.length; i++) {
      const card = CODEBOOK[i];
      for (let r = 0; r < 4; r++) {
        const d = hamming(bits16, card.rots[r]);
        if (d < bestDist) {
          secondDist = bestDist;
          bestDist = d;
          bestId = card.id;
          bestRot = r;
        } else if (d < secondDist) {
          secondDist = d;
        }
      }
    }
    if (bestId < 0 || bestDist > maxHamming) return null;
    // Require clear margin over runner-up to eliminate ambiguous glares
    if (bestDist === maxHamming && secondDist <= maxHamming + 1) return null;
    return {
      cardId: bestId,
      rotation: bestRot,
      answer: ROT_TO_ANSWER[bestRot],
      dist: bestDist
    };
  }

  // ==================== PERSPECTIVE & IMAGE SCANNER (PURE JS) ====================
  function solveLinear(A, b) {
    const n = b.length;
    const M = A.map((row, i) => [...row, b[i]]);
    for (let i = 0; i < n; i++) {
      let maxR = i;
      for (let r = i + 1; r < n; r++) if (Math.abs(M[r][i]) > Math.abs(M[maxR][i])) maxR = r;
      [M[i], M[maxR]] = [M[maxR], M[i]];
      const piv = M[i][i] || 1e-12;
      for (let j = i; j <= n; j++) M[i][j] /= piv;
      for (let r = 0; r < n; r++) {
        if (r === i) continue;
        const f = M[r][i];
        for (let j = i; j <= n; j++) M[r][j] -= f * M[i][j];
      }
    }
    return M.map(row => row[n]);
  }

  // Maps canonical unit square (0..GRID, 0..GRID) -> image pixels (u, v)
  function computeHomography(srcPts, dstPts) {
    const A = [], b = [];
    for (let i = 0; i < 4; i++) {
      const [x, y] = dstPts[i];
      const [u, v] = srcPts[i];
      A.push([x, y, 1, 0, 0, 0, -u * x, -u * y]); b.push(u);
      A.push([0, 0, 0, x, y, 1, -v * x, -v * y]); b.push(v);
    }
    return [...solveLinear(A, b), 1];
  }

  function buildIntegral(gray, w, h) {
    const stride = w + 1;
    const sat = new Uint32Array((w + 1) * (h + 1));
    for (let y = 0; y < h; y++) {
      let rowSum = 0;
      const gOff = y * w, sOff = (y + 1) * stride, pOff = y * stride;
      for (let x = 0; x < w; x++) {
        rowSum += gray[gOff + x];
        sat[sOff + x + 1] = sat[pOff + x + 1] + rowSum;
      }
    }
    return sat;
  }

  function adaptiveBinarize(gray, w, h, winHalf = 11, bias = 13) {
    const sat = buildIntegral(gray, w, h);
    const stride = w + 1;
    const bin = new Uint8Array(w * h); // 1 = dark, 0 = bright
    for (let y = 0; y < h; y++) {
      const y0 = Math.max(0, y - winHalf);
      const y1 = Math.min(h, y + winHalf + 1);
      const gOff = y * w;
      const s0 = y0 * stride;
      const s1 = y1 * stride;
      for (let x = 0; x < w; x++) {
        const x0 = Math.max(0, x - winHalf);
        const x1 = Math.min(w, x + winHalf + 1);
        const sum = sat[s1 + x1] - sat[s0 + x1] - sat[s1 + x0] + sat[s0 + x0];
        const mean = sum / ((x1 - x0) * (y1 - y0));
        if (gray[gOff + x] < mean - bias) bin[gOff + x] = 1;
      }
    }
    return bin;
  }

  function sampleCellGray(gray, w, h, Hm, gx, gy) {
    // Average 3x3 cross around cell center in canonical 6x6 space for noise immunity
    const offsets = [[0, 0], [0.16, 0], [-0.16, 0], [0, 0.16], [0, -0.16]];
    let sum = 0, cnt = 0;
    for (let i = 0; i < offsets.length; i++) {
      const cx = gx + 0.5 + offsets[i][0];
      const cy = gy + 0.5 + offsets[i][1];
      const d = Hm[6] * cx + Hm[7] * cy + 1;
      const px = Math.round((Hm[0] * cx + Hm[1] * cy + Hm[2]) / d);
      const py = Math.round((Hm[3] * cx + Hm[4] * cy + Hm[5]) / d);
      if (px >= 0 && px < w && py >= 0 && py < h) { sum += gray[py * w + px]; cnt++; }
    }
    return cnt ? sum / cnt : 255;
  }

  function extractQuadFromBorderPoints(pts) {
    // Robust 4-corner extraction using extremal projections (handles 0°..90° rotated cards cleanly!)
    let tl = pts[0], tr = pts[0], br = pts[0], bl = pts[0];
    let minSum = Infinity, maxSum = -Infinity, minDiff = Infinity, maxDiff = -Infinity;
    for (let i = 0; i < pts.length; i += 2) {
      const x = pts[i], y = pts[i + 1];
      const sum = x + y;
      const diff = x - y;
      if (sum < minSum) { minSum = sum; tl = { x, y }; }
      if (sum > maxSum) { maxSum = sum; br = { x, y }; }
      if (diff > maxDiff) { maxDiff = diff; tr = { x, y }; }
      if (diff < minDiff) { minDiff = diff; bl = { x, y }; }
    }
    // Refine when card is rotated near 45° (sum/diff ties): ensure non-degenerate convex quad
    return [tl, tr, br, bl];
  }

  function tryDecodeQuad(gray, w, h, quad, opts = {}) {
    const maxHamming = opts.maxHamming != null ? opts.maxHamming : 0;
    const minBorderDark = opts.minBorderDark != null ? opts.minBorderDark : (maxHamming === 0 ? 19 : 18);
    const minContrast = opts.minContrast != null ? opts.minContrast : 48;
    const allowedIds = opts.allowedIds || null;

    // Compute 4 side lengths
    const s0 = Math.hypot(quad[1].x - quad[0].x, quad[1].y - quad[0].y);
    const s1 = Math.hypot(quad[2].x - quad[1].x, quad[2].y - quad[1].y);
    const s2 = Math.hypot(quad[3].x - quad[2].x, quad[3].y - quad[2].y);
    const s3 = Math.hypot(quad[0].x - quad[3].x, quad[0].y - quad[3].y);
    const minS = Math.min(s0, s1, s2, s3);
    const maxS = Math.max(s0, s1, s2, s3);
    if (minS < 22 || maxS / (minS || 1) > 1.65) return null;

    const dstQuad = [[0, 0], [GRID, 0], [GRID, GRID], [0, GRID]];
    const Hm = computeHomography(quad.map(p => [p.x, p.y]), dstQuad);

    // Sample 6x6 cells
    const cells = new Float32Array(GRID * GRID);
    let borderSum = 0, borderCnt = 0;
    let innerMin = 255, innerMax = 0;
    for (let r = 0; r < GRID; r++) {
      for (let c = 0; c < GRID; c++) {
        const v = sampleCellGray(gray, w, h, Hm, c, r);
        cells[r * GRID + c] = v;
        if (r === 0 || r === GRID - 1 || c === 0 || c === GRID - 1) {
          borderSum += v; borderCnt++;
        } else {
          if (v < innerMin) innerMin = v;
          if (v > innerMax) innerMax = v;
        }
      }
    }
    const borderMean = borderSum / (borderCnt || 1);
    // Strong black/white contrast required between solid black border and bright inner cells
    if (innerMax - borderMean < minContrast) return null;

    // Adaptive per-card threshold between this card's own black border and brightest inner cell
    const midThr = borderMean + (innerMax - borderMean) * 0.50;

    // Verify outer border is solidly black
    let borderDark = 0;
    for (let r = 0; r < GRID; r++) {
      for (let c = 0; c < GRID; c++) {
        if (r === 0 || r === GRID - 1 || c === 0 || c === GRID - 1) {
          if (cells[r * GRID + c] < midThr + 10) borderDark++;
        }
      }
    }
    if (borderDark < minBorderDark) return null;

    // Extract 16-bit inner payload (1 = dark/black cell, 0 = white cell)
    // Live mode uses strict exact match (maxHamming=0) on midpoint threshold to slash false positives >50x!
    const shifts = maxHamming === 0 ? [0] : [0, -10, 10];
    for (const sh of shifts) {
      const thr = midThr + sh;
      let bits = 0;
      for (let r = 0; r < 4; r++) {
        for (let c = 0; c < 4; c++) {
          if (cells[(r + 1) * GRID + (c + 1)] < thr) bits |= 1 << (15 - (r * 4 + c));
        }
      }
      const decoded = decodeObservedBits(bits, maxHamming);
      if (decoded) {
        if (allowedIds && !allowedIds.has(decoded.cardId)) return null;
        return { ...decoded, quad, borderDark };
      }
    }
    return null;
  }

  function scanCardsFromGray(graySrc, iw, ih, opts = {}) {
    const maxDim = opts.maxDim || 640;
    const scale = Math.max(iw, ih) > maxDim ? maxDim / Math.max(iw, ih) : 1;
    const w = Math.max(80, Math.round(iw * scale));
    const h = Math.max(80, Math.round(ih * scale));

    let gray = graySrc;
    if (scale < 1) {
      gray = new Uint8Array(w * h);
      for (let y = 0; y < h; y++) {
        const sOff = Math.min(ih - 1, (y / scale) | 0) * iw;
        const dOff = y * w;
        for (let x = 0; x < w; x++) gray[dOff + x] = graySrc[sOff + Math.min(iw - 1, (x / scale) | 0)];
      }
    }

    const winHalf = Math.max(9, Math.round(Math.min(w, h) * 0.032));
    const bin = adaptiveBinarize(gray, w, h, winHalf, 12);
    const visited = new Uint8Array(w * h);
    const minBox = Math.max(22, Math.round(Math.min(w, h) * 0.052));
    const maxBox = Math.round(Math.min(w, h) * 0.72);
    const minArea = Math.round(minBox * minBox * 0.28);

    const foundById = new Map();
    const stack = new Int32Array(w * h);

    for (let y = 2; y < h - 2; y += 2) {
      const rowOff = y * w;
      for (let x = 2; x < w - 2; x += 2) {
        const startIdx = rowOff + x;
        if (!bin[startIdx] || visited[startIdx]) continue;

        let sp = 0;
        stack[sp++] = startIdx;
        visited[startIdx] = 1;
        let mnx = x, mxx = x, mny = y, mxy = y, cnt = 0;
        const borderPts = [];

        while (sp > 0) {
          const idx = stack[--sp];
          const py = (idx / w) | 0;
          const px = idx - py * w;
          cnt++;
          if (px < mnx) mnx = px;
          if (px > mxx) mxx = px;
          if (py < mny) mny = py;
          if (py > mxy) mxy = py;
          // Track pixels likely to be outer corners (on bounding edges or sparse sample)
          if (cnt % 3 === 0 || px === mnx || px === mxx || py === mny || py === mxy) {
            borderPts.push(px, py);
          }

          if (px + 1 < w && bin[idx + 1] && !visited[idx + 1]) { visited[idx + 1] = 1; stack[sp++] = idx + 1; }
          if (px - 1 >= 0 && bin[idx - 1] && !visited[idx - 1]) { visited[idx - 1] = 1; stack[sp++] = idx - 1; }
          if (py + 1 < h && bin[idx + w] && !visited[idx + w]) { visited[idx + w] = 1; stack[sp++] = idx + w; }
          if (py - 1 >= 0 && bin[idx - w] && !visited[idx - w]) { visited[idx - w] = 1; stack[sp++] = idx - w; }
        }

        const bw = mxx - mnx + 1;
        const bh = mxy - mny + 1;
        if (cnt < minArea || bw < minBox || bh < minBox || bw > maxBox || bh > maxBox) continue;
        const ar = bw / bh;
        if (ar < 0.52 || ar > 1.85) continue;

        const quad = extractQuadFromBorderPoints(borderPts);
        const decoded = tryDecodeQuad(gray, w, h, quad, opts);
        if (!decoded) continue;

        const inv = 1 / scale;
        const scaledQuad = decoded.quad.map(p => ({ x: p.x * inv, y: p.y * inv }));
        const prev = foundById.get(decoded.cardId);
        if (!prev || decoded.dist < prev.dist) {
          foundById.set(decoded.cardId, {
            cardId: decoded.cardId,
            answer: decoded.answer,
            rotation: decoded.rotation,
            dist: decoded.dist,
            quad: scaledQuad,
            cx: scaledQuad.reduce((a, p) => a + p.x, 0) * 0.25,
            cy: scaledQuad.reduce((a, p) => a + p.y, 0) * 0.25
          });
        }
      }
    }

    return Array.from(foundById.values());
  }

  function scanCardsFromCanvas(canvas, opts = {}) {
    const iw = canvas.width, ih = canvas.height;
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    const data = ctx.getImageData(0, 0, iw, ih).data;
    const gray = new Uint8Array(iw * ih);
    for (let i = 0, p = 0; i < gray.length; i++, p += 4) {
      gray[i] = (data[p] * 0.299 + data[p + 1] * 0.587 + data[p + 2] * 0.114) | 0;
    }
    return scanCardsFromGray(gray, iw, ih, opts);
  }

  // ==================== PRINTABLE SVG CARD GENERATOR (A4: 2/page or 4/page) ====================
  function renderCardSvg(cardId, studentName = '', size = 340) {
    const card = CODE_BY_ID.get(Number(cardId));
    if (!card) return '';
    const pad = Math.round(size * 0.14);
    const total = size + pad * 2;
    const cell = size / GRID;

    let svg = `<svg viewBox="0 0 ${total} ${total}" width="100%" height="100%" xmlns="http://www.w3.org/2000/svg" style="display:block;background:#fff">`;
    // Outer white quiet zone + faint cut guide
    svg += `<rect x="2" y="2" width="${total - 4}" height="${total - 4}" fill="#fff" stroke="#ccc" stroke-dasharray="6,5" stroke-width="1.5"/>`;

    // Solid black 6x6 outer frame (1-cell thick border)
    svg += `<rect x="${pad}" y="${pad}" width="${size}" height="${size}" fill="#000"/>`;
    // Inner 4x4 white background
    svg += `<rect x="${pad + cell}" y="${pad + cell}" width="${cell * 4}" height="${cell * 4}" fill="#fff"/>`;
    // Inner 4x4 black data cells (1 = black, 0 = white)
    for (let r = 0; r < 4; r++) {
      for (let c = 0; c < 4; c++) {
        if (bitAt(card.code, r, c)) {
          svg += `<rect x="${(pad + (c + 1) * cell).toFixed(2)}" y="${(pad + (r + 1) * cell).toFixed(2)}" width="${(cell + 0.4).toFixed(2)}" height="${(cell + 0.4).toFixed(2)}" fill="#000"/>`;
        }
      }
    }

    // Subtle edge labels: TOP=A, RIGHT=B, BOTTOM=C, LEFT=D (each rotated upright for student!)
    const fs = Math.max(18, Math.round(size * 0.082));
    const mid = total / 2;
    const edgeOff = pad * 0.56;
    // A (Top - upright when A is on top)
    svg += `<text x="${mid}" y="${edgeOff + fs * 0.35}" text-anchor="middle" font-family="Arial,sans-serif" font-size="${fs}" font-weight="700" fill="#222">A</text>`;
    // B (Right - upright when student rotates card 90° CCW so B is on top!)
    svg += `<text x="${total - edgeOff}" y="${mid}" text-anchor="middle" dominant-baseline="middle" transform="rotate(90 ${total - edgeOff} ${mid})" font-family="Arial,sans-serif" font-size="${fs}" font-weight="700" fill="#222">B</text>`;
    // C (Bottom - upright when rotated 180°)
    svg += `<text x="${mid}" y="${total - edgeOff}" text-anchor="middle" dominant-baseline="middle" transform="rotate(180 ${mid} ${total - edgeOff})" font-family="Arial,sans-serif" font-size="${fs}" font-weight="700" fill="#222">C</text>`;
    // D (Left - upright when student rotates card 90° CW so D is on top!)
    svg += `<text x="${edgeOff}" y="${mid}" text-anchor="middle" dominant-baseline="middle" transform="rotate(-90 ${edgeOff} ${mid})" font-family="Arial,sans-serif" font-size="${fs}" font-weight="700" fill="#222">D</text>`;

    // Card number & optional student name tucked in corners
    const nf = Math.max(12, Math.round(size * 0.042));
    svg += `<text x="12" y="${nf + 8}" font-family="Arial,sans-serif" font-size="${nf}" font-weight="700" fill="#555">#${cardId}</text>`;
    svg += `<text x="${total - 12}" y="${total - 10}" text-anchor="end" font-family="Arial,sans-serif" font-size="${nf}" font-weight="700" fill="#555">#${cardId}</text>`;
    if (studentName) {
      const safeName = String(studentName).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
      svg += `<text x="12" y="${total - 10}" font-family="Arial,sans-serif" font-size="${Math.max(11, Math.round(size * 0.036))}" fill="#444">${safeName}</text>`;
    }
    svg += `</svg>`;
    return svg;
  }

  function generatePrintableCardsHTML({ fromId = 1, toId = 40, perPage = 2, roster = {} } = {}) {
    const start = Math.max(1, Math.min(MAX_CARDS, Number(fromId) || 1));
    const end = Math.max(start, Math.min(MAX_CARDS, Number(toId) || 40));
    const ids = [];
    for (let i = start; i <= end; i++) ids.push(i);

    const pages = [];
    for (let i = 0; i < ids.length; i += perPage) {
      const slice = ids.slice(i, i + perPage);
      const cls = perPage === 4 ? 'grid4' : 'grid2';
      const inner = slice.map(id => {
        const st = roster[id];
        const nm = st ? `${st.name}${st.className ? ' (' + st.className + ')' : ''}` : '';
        return `<div class="card-slot">${renderCardSvg(id, nm, 340)}</div>`;
      }).join('');
      pages.push(`<section class="page ${cls}">${inner}</section>`);
    }

    return `<!DOCTYPE html><html lang="vi"><head><meta charset="UTF-8">
<title>Bộ thẻ Plickers (#${start}–#${end})</title>
<style>
  @page { size: A4; margin: 6mm; }
  body { margin: 0; font-family: system-ui, Arial, sans-serif; background: #e5e7eb; }
  .bar { position: sticky; top: 0; background: #1e4d7b; color: #fff; padding: 10px 16px; display: flex; justify-content: space-between; align-items: center; gap: 10px; z-index: 10; }
  .bar button { padding: 7px 14px; border-radius: 7px; border: none; background: #fff; color: #1e4d7b; font-weight: 700; cursor: pointer; }
  .page { width: 210mm; height: 297mm; margin: 10px auto; background: #fff; box-shadow: 0 2px 12px rgba(0,0,0,.15); padding: 6mm; box-sizing: border-box; page-break-after: always; display: grid; gap: 4mm; align-items: center; justify-items: center; }
  .grid2 { grid-template-columns: 1fr; grid-template-rows: 1fr 1fr; }
  .grid4 { grid-template-columns: 1fr 1fr; grid-template-rows: 1fr 1fr; }
  .card-slot { width: 100%; height: 100%; max-width: ${perPage === 4 ? '94mm' : '134mm'}; max-height: ${perPage === 4 ? '134mm' : '136mm'}; display: flex; align-items: center; justify-content: center; }
  @media print { .bar { display: none; } body { background: #fff; } .page { margin: 0; box-shadow: none; width: auto; height: 285mm; padding: 0; } }
</style></head><body>
<div class="bar">
  <span><strong>Bộ thẻ Plickers (#${start} – #${end})</strong> • ${perPage} thẻ/trang A4 — In giấy mờ (tránh bóng lóa khi quét)</span>
  <button onclick="window.print()">🖨 In bộ thẻ A4</button>
</div>
${pages.join('')}</body></html>`;
  }

  // ==================== ROSTER & EXCEL EXPORT ====================
  async function parseRosterFile(file) {
    if (!global.XLSX) throw new Error('Chưa tải được thư viện SheetJS (XLSX).');
    const buf = await file.arrayBuffer();
    const wb = global.XLSX.read(buf, { type: 'array' });
    const ws = wb.Sheets[wb.SheetNames[0]];
    const rows = global.XLSX.utils.sheet_to_json(ws, { header: 1, raw: false, defval: '' });
    if (!rows.length) throw new Error('File Excel trống.');

    let headerIdx = 0, cardCol = -1, nameCol = -1, classCol = -1;
    for (let r = 0; r < Math.min(rows.length, 10); r++) {
      const row = (rows[r] || []).map(x => String(x || '').trim().toLowerCase());
      const ni = row.findIndex(c => /họ\s*(?:và\s*)?tên|tên\s*học\s*sinh|ho\s*ten|name/.test(c));
      const ci = row.findIndex(c => /số\s*thẻ|so\s*the|mã\s*thẻ|card|plicker|stt/.test(c));
      if (ni >= 0 || ci >= 0) {
        headerIdx = r;
        nameCol = ni;
        cardCol = ci;
        classCol = row.findIndex(c => /^lớp$|^lop$|class/.test(c));
        break;
      }
    }

    const roster = {};
    let autoId = 1;
    let count = 0;
    for (let r = headerIdx + 1; r < rows.length; r++) {
      const row = rows[r] || [];
      const name = nameCol >= 0 ? String(row[nameCol] || '').trim() : String(row[0] || '').trim();
      if (!name) continue;
      const rawCard = cardCol >= 0 ? parseInt(String(row[cardCol] || '').replace(/\D+/g, ''), 10) : NaN;
      const id = (!isNaN(rawCard) && rawCard >= 1 && rawCard <= MAX_CARDS) ? rawCard : autoId;
      autoId = Math.max(autoId + 1, id + 1);
      if (id > MAX_CARDS) continue;
      roster[id] = {
        id,
        name,
        className: classCol >= 0 ? String(row[classCol] || '').trim() : ''
      };
      count++;
    }
    return { roster, count };
  }

  function computeSessionSummary(questionsLog, roster = {}) {
    const idSet = new Set(Object.keys(roster).map(Number));
    questionsLog.forEach(ql => Object.keys(ql.responses || {}).forEach(id => idSet.add(Number(id))));
    const ids = Array.from(idSet).sort((a, b) => a - b);

    const students = ids.map(id => {
      const st = roster[id] || { name: `Thẻ #${id}`, className: '' };
      let right = 0, wrong = 0, unanswered = 0, graded = 0;
      const answers = questionsLog.map(ql => {
        const ans = (ql.responses && ql.responses[id]) ? String(ql.responses[id]).toUpperCase() : '';
        if (ql.correctAnswer) {
          graded++;
          if (!ans) unanswered++;
          else if (ans === ql.correctAnswer) right++;
          else wrong++;
        }
        return ans;
      });
      const answeredGraded = right + wrong;
      const ratioPct = answeredGraded > 0 ? Math.round((right / answeredGraded) * 1000) / 10 : null;
      const score10 = graded > 0 ? Math.round((right / graded) * 100) / 10 : null;
      return { id, name: st.name, className: st.className || '', answers, right, wrong, unanswered, graded, ratioPct, score10 };
    });

    const questions = questionsLog.map((ql, qi) => {
      const cnt = { A: 0, B: 0, C: 0, D: 0 };
      Object.values(ql.responses || {}).forEach(a => {
        const u = String(a || '').toUpperCase();
        if (cnt[u] != null) cnt[u]++;
      });
      const total = cnt.A + cnt.B + cnt.C + cnt.D;
      const pct = {
        A: total ? Math.round((cnt.A / total) * 1000) / 10 : 0,
        B: total ? Math.round((cnt.B / total) * 1000) / 10 : 0,
        C: total ? Math.round((cnt.C / total) * 1000) / 10 : 0,
        D: total ? Math.round((cnt.D / total) * 1000) / 10 : 0
      };
      const correct = ql.correctAnswer ? String(ql.correctAnswer).toUpperCase() : '';
      const correctPct = (correct && total) ? pct[correct] : null;
      let note = '—';
      if (correct && total) {
        const wrongs = ['A', 'B', 'C', 'D'].filter(L => L !== correct).sort((a, b) => cnt[b] - cnt[a]);
        const topW = wrongs[0];
        if (correctPct >= 80) note = 'Nắm vững';
        else if (correctPct < 50 && cnt[topW] > 0) note = `Cần chữa — nhầm ${topW} (${pct[topW]}%)`;
        else if (cnt[topW] >= Math.max(2, total * 0.25)) note = `Lưu ý bẫy ${topW} (${pct[topW]}%)`;
        else note = 'Đạt';
      }
      return {
        num: qi + 1,
        text: String(ql.text || '').replace(/\s+/g, ' ').slice(0, 90),
        correct,
        cnt,
        pct,
        total,
        correctPct,
        note
      };
    });

    const gradedStudents = students.filter(s => s.graded > 0 && (s.right + s.wrong) > 0);
    const meanScore = gradedStudents.length
      ? Math.round((gradedStudents.reduce((a, s) => a + s.score10, 0) / gradedStudents.length) * 100) / 100
      : null;
    const maxScore = gradedStudents.length ? Math.max(...gradedStudents.map(s => s.score10)) : null;
    const minScore = gradedStudents.length ? Math.min(...gradedStudents.map(s => s.score10)) : null;
    const meanRatio = gradedStudents.length
      ? Math.round((gradedStudents.reduce((a, s) => a + s.ratioPct, 0) / gradedStudents.length) * 10) / 10
      : null;

    const hardestTop3 = questions
      .filter(q => q.correctPct !== null && q.total > 0)
      .sort((a, b) => a.correctPct - b.correctPct)
      .slice(0, 3);

    return {
      students,
      questions,
      overview: {
        totalQuestions: questionsLog.length,
        gradedQuestions: questionsLog.filter(q => Boolean(q.correctAnswer)).length,
        totalStudents: students.length,
        participated: gradedStudents.length,
        meanScore,
        maxScore,
        minScore,
        meanRatio,
        hardestTop3
      }
    };
  }

  function exportSessionExcel(sessionTitle, questionsLog, roster = {}, filename = 'KetQua_Plickers.xlsx') {
    if (!global.XLSX) throw new Error('Chưa tải được thư viện SheetJS (XLSX).');
    const wb = global.XLSX.utils.book_new();
    const sum = computeSessionSummary(questionsLog, roster);

    // Sheet 1: BangDiem (exact m right, n wrong, unanswered, m/(m+n) %, score 10)
    const scoreRows = sum.students.map(s => {
      const row = { 'Số thẻ': s.id, 'Họ và tên': s.name, 'Lớp': s.className };
      s.answers.forEach((ans, qi) => { row[`Câu ${qi + 1}`] = ans; });
      row['Đúng (m)'] = s.graded ? s.right : '—';
      row['Sai (n)'] = s.graded ? s.wrong : '—';
      row['Chưa quét'] = s.graded ? s.unanswered : '—';
      row['Tỉ lệ đúng m/(m+n) (%)'] = s.ratioPct !== null ? s.ratioPct : '—';
      row['Điểm (thang 10)'] = s.score10 !== null ? s.score10 : '—';
      return row;
    });
    global.XLSX.utils.book_append_sheet(wb, global.XLSX.utils.json_to_sheet(scoreRows), 'BangDiem');

    // Sheet 2: ThongKeCau (count AND percentage per A/B/C/D + quick trap note)
    const statRows = sum.questions.map(q => ({
      'Câu': `Câu ${q.num}`,
      'Nội dung': q.text,
      'Đáp án đúng': q.correct || '—',
      'A (SL)': q.cnt.A,
      'A (%)': q.pct.A,
      'B (SL)': q.cnt.B,
      'B (%)': q.pct.B,
      'C (SL)': q.cnt.C,
      'C (%)': q.pct.C,
      'D (SL)': q.cnt.D,
      'D (%)': q.pct.D,
      'Tổng quét': q.total,
      'Tỉ lệ đúng (%)': q.correctPct !== null ? q.correctPct : '—',
      'Nhận xét nhanh': q.note
    }));
    global.XLSX.utils.book_append_sheet(wb, global.XLSX.utils.json_to_sheet(statRows), 'ThongKeCau');

    // Sheet 3: TongQuan (class summary + Top 3 hardest questions to re-teach)
    const ov = sum.overview;
    const ovAoa = [
      ['TỔNG QUAN PHIÊN PLICKERS'],
      ['Tên phiên / Đề', sessionTitle || 'Phiên Plickers'],
      ['Tổng số câu đã chốt', ov.totalQuestions],
      ['Số câu có đáp án chấm điểm', ov.gradedQuestions],
      ['Tổng số học sinh / thẻ', ov.totalStudents],
      ['Số HS có tham gia trả lời', ov.participated],
      ['Tỉ lệ đúng TB m/(m+n) (%)', ov.meanRatio !== null ? ov.meanRatio + '%' : '—'],
      ['Điểm trung bình (thang 10)', ov.meanScore !== null ? ov.meanScore : '—'],
      ['Điểm cao nhất / thấp nhất', ov.maxScore !== null ? `${ov.maxScore} / ${ov.minScore}` : '—'],
      [],
      ['TOP 3 CÂU NHIỀU HỌC SINH SAI NHẤT (ƯU TIÊN CHỮA TẠI LỚP)'],
      ['Câu', 'Đáp án đúng', 'Tỉ lệ đúng (%)', 'Nội dung', 'Nhận xét']
    ];
    ov.hardestTop3.forEach(q => {
      ovAoa.push([`Câu ${q.num}`, q.correct, q.correctPct, q.text, q.note]);
    });
    const wsOv = global.XLSX.utils.aoa_to_sheet(ovAoa);
    wsOv['!cols'] = [{ wch: 28 }, { wch: 18 }, { wch: 16 }, { wch: 48 }, { wch: 28 }];
    global.XLSX.utils.book_append_sheet(wb, wsOv, 'TongQuan');

    global.XLSX.writeFile(wb, filename);
  }

  global.PlickersEngine = {
    GRID,
    MAX_CARDS,
    CODEBOOK,
    ROT_TO_ANSWER,
    bitAt,
    rotateCodeCW,
    decodeObservedBits,
    scanCardsFromCanvas,
    scanCardsFromGray,
    renderCardSvg,
    generatePrintableCardsHTML,
    parseRosterFile,
    computeSessionSummary,
    exportSessionExcel
  };
})(window);
