/**
 * OMR & Exam Variant Engine (GDPT 2018)
 * Pure Browser JS — ZERO OpenCV / server ML dependencies!
 * Features:
 *   1. Generate N (default 4) randomized exam variants (101, 102, 103, 104) with full original-question mapping
 *   2. Compact Answer-Key Pack (JSON ~3KB & Excel .xlsx) — grade WITHOUT carrying full exam text/images!
 *   3. Printable Exam Booklet HTML (all variants + master answer key table)
 *   4. Multi-template OMR Bubble Scanner (perspective-corrected homography + contrast-based corner detector):
 *        - 'auto'      : Auto-detect matching template from printed bubble grid
 *        - 'default'   : App-generated printable A4 sheet (6 SBD, 3 Mã đề — mauphieu.pdf/png)
 *        - 'azota_001' : Project sample sheet 001-A4-8SBD-4MD-40-8-6 (hinhmau/hinh4.jpg)
 *   5. Student Roster matching + GDPT 2018 scoring + Item Analysis (P & D, Kelley 27%) + Multi-sheet Excel export
 */
(function (global) {
  'use strict';

  const LETTERS = ['A', 'B', 'C', 'D'];
  const SUB_LETTERS = ['a', 'b', 'c', 'd'];
  const TF_SCALE = { 0: 0, 1: 0.1, 2: 0.25, 3: 0.5, 4: 1.0 };

  // Canonical A4 coordinate system (150 DPI equivalent)
  const W = 1240;
  const H = 1754;
  const MARKER_SIZE = 44;
  const MARKERS = {
    tl: { x: 56, y: 56 },
    tr: { x: W - 56, y: 56 },
    br: { x: W - 56, y: H - 56 },
    bl: { x: 56, y: H - 56 }
  };

  // ==================== MULTI-TEMPLATE REGISTRY ====================
  const TEMPLATES = {
    default: {
      id: 'default',
      name: 'Phiếu chuẩn của app (6 SBD, 3 Mã đề)',
      shortName: 'Chuẩn App (6 SBD)',
      description: 'Mẫu mauphieu.pdf / in trực tiếp từ app',
      w: W,
      h: H,
      bubbleR: 11.5,
      shortBubbleR: 9.5,
      markerFrac: 0.032,
      sbd: { x0: 710, y0: 215, dx: 33, dy: 28, cols: 6 },
      code: { x0: 990, y0: 215, dx: 33, dy: 28, cols: 3 },
      mcq: {
        blocks: [
          { x0: 138, y0: 590, dx: 42, dy: 31, start: 1, count: 10 },
          { x0: 416, y0: 590, dx: 42, dy: 31, start: 11, count: 10 },
          { x0: 694, y0: 590, dx: 42, dy: 31, start: 21, count: 10 },
          { x0: 972, y0: 590, dx: 42, dy: 31, start: 31, count: 10 }
        ]
      },
      tfMode: 'grid4x2',
      tf: {
        rowY: [975, 1140],
        colX: [160, 425, 690, 955],
        dxDS: 42,
        dySub: 29,
        yOffset: 16,
        maxQ: 8
      },
      shortMode: 'uniform',
      short: {
        symbols: ['-', ',', '0', '1', '2', '3', '4', '5', '6', '7', '8', '9'],
        colX: [110, 290, 470, 650, 830, 1010],
        y0: 1352,
        dx: 32,
        dy: 25.5,
        colsPerQ: 4,
        maxQ: 6
      },
      // Landmark empty/printed circle centers for auto-detection
      probePoints: [
        [710, 215, 11.5], [990, 215, 11.5], [138, 590, 11.5], [416, 590, 11.5],
        [694, 590, 11.5], [972, 590, 11.5], [160, 991, 11.5], [110, 1352, 9.5]
      ]
    },

    azota_001: {
      id: 'azota_001',
      name: 'Phiếu mẫu 001-A4-8SBD-4MD-40-8-6 (hinhmau/hinh4.jpg)',
      shortName: '001-A4 (8 SBD, 4 MD)',
      description: 'Phiếu chuẩn GDPT 2018 phổ biến (Azota / in sẵn), 8 cột SBD, 4 cột Mã đề',
      w: W,
      h: H,
      bubbleR: 11.2,
      shortBubbleR: 10.2,
      markerFrac: 0.021,
      sbd: { x0: 804, y0: 204, dx: 28.9, dy: 33.9, cols: 8 },
      code: { x0: 1072, y0: 202, dx: 29.3, dy: 34.0, cols: 4 },
      mcq: {
        blocks: [
          { x0: 150, y0: 629.5, dx: 46.8, dy: 29.6, start: 1, count: 10 },
          { x0: 431, y0: 629.5, dx: 46.8, dy: 29.6, start: 11, count: 10 },
          { x0: 711, y0: 629.5, dx: 46.8, dy: 29.6, start: 21, count: 10 },
          { x0: 991, y0: 629.5, dx: 46.8, dy: 29.6, start: 31, count: 10 }
        ]
      },
      // Paired layout: 4 blocks, each block has 2 questions side-by-side (Q1|Q2, Q3|Q4, Q5|Q6, Q7|Q8)
      tfMode: 'paired4',
      tf: {
        blockX: [151, 433, 712, 990],
        y0: 1042,
        dx: 46.8,
        dy: 29.6,
        maxQ: 8
      },
      // Staggered rows: '-' ONLY in col 0, ',' ONLY in col 1 & 2, '0'..'9' in all 4 cols
      shortMode: 'staggered',
      short: {
        colX: [146, 323, 500, 676, 853, 1029],
        yMinus: 1290,
        yComma: 1319,
        yZero: 1350,
        dx: 28.4,
        dy: 30.1,
        colsPerQ: 4,
        maxQ: 6
      },
      probePoints: [
        [804, 509, 10.5], [1072, 508, 10.5], [150, 629.5, 11.0], [431, 629.5, 11.0],
        [711, 629.5, 11.0], [991, 629.5, 11.0], [151, 1042, 10.5], [1029, 1350, 10.0]
      ]
    }
  };

  // Backwards-compatible default LAYOUT reference
  const LAYOUT = TEMPLATES.default;

  function getTemplateList() {
    return [
      { id: 'auto', name: '✨ Tự động nhận diện mẫu phiếu', shortName: 'Tự động' },
      ...Object.values(TEMPLATES).map(t => ({ id: t.id, name: t.name, shortName: t.shortName, description: t.description }))
    ];
  }

  function seededRng(seed) {
    let s = seed >>> 0;
    return () => {
      s = (s * 1664525 + 1013904223) >>> 0;
      return s / 4294967296;
    };
  }

  function shuffleArr(arr, rng) {
    const out = arr.slice();
    for (let i = out.length - 1; i > 0; i--) {
      const j = Math.floor(rng() * (i + 1));
      [out[i], out[j]] = [out[j], out[i]];
    }
    return out;
  }

  function getOriginalMcqIndex(q) {
    const ans = String(q.correctAnswer || '').trim();
    if (!ans) return -1;
    const opts = q.options || [];
    const idx = opts.findIndex(o => String(o || '').trim().toLowerCase() === ans.toLowerCase());
    if (idx >= 0) return idx;
    if (/^[A-D]$/i.test(ans)) return LETTERS.indexOf(ans.toUpperCase());
    return -1;
  }

  // ---------- 1. Generate 4 Randomized Exam Variants ----------
  function generateVariants(baseExam, { codes = ['101', '102', '103', '104'], shuffleOptions = true, shuffleTfSub = false } = {}) {
    const mcqSrc = (baseExam.questions || []).filter(q => q.type === 'mcq').map((q, i) => ({ q, origPartNum: i + 1 }));
    const tfSrc = (baseExam.questions || []).filter(q => q.type === 'group-tf').map((q, i) => ({ q, origPartNum: i + 1 }));
    const shSrc = (baseExam.questions || []).filter(q => q.type === 'short').map((q, i) => ({ q, origPartNum: i + 1 }));

    const variants = codes.map((code, ci) => {
      const seed = (Date.now() & 0xffff) + (ci + 1) * 7919 + code.split('').reduce((a, c) => a + c.charCodeAt(0) * 31, 0);
      const rng = seededRng(seed);

      const mcqOrder = shuffleArr(mcqSrc, rng);
      const tfOrder = shuffleArr(tfSrc, rng);
      const shGroups = [];
      for (const item of shSrc) {
        const ctxKey = (item.q.context || '').trim();
        const prev = shGroups[shGroups.length - 1];
        if (ctxKey && prev && prev.ctxKey === ctxKey) prev.items.push(item);
        else shGroups.push({ ctxKey, items: [item] });
      }
      const shOrder = shuffleArr(shGroups, rng).flatMap(g => g.items);

      const questions = [];
      const key = { mcq: {}, tf: {}, short: {} };
      const map = { mcq: [], tf: [], short: [] };

      mcqOrder.forEach(({ q, origPartNum }, idx) => {
        const optIdxs = (q.options || ['', '', '', '']).map((_, oi) => oi);
        const order = shuffleOptions ? shuffleArr(optIdxs, rng) : optIdxs;
        const origCorrIdx = getOriginalMcqIndex(q);
        const newCorrIdx = origCorrIdx >= 0 ? order.indexOf(origCorrIdx) : -1;
        const newOpts = order.map(oi => (q.options || [])[oi] || '');
        const clone = JSON.parse(JSON.stringify(q));
        clone.options = newOpts;
        clone.correctAnswer = newCorrIdx >= 0 ? (newOpts[newCorrIdx] || LETTERS[newCorrIdx]) : '';
        clone._origQId = q.id;
        clone._origPartNum = origPartNum;
        questions.push(clone);
        key.mcq[idx + 1] = newCorrIdx >= 0 ? LETTERS[newCorrIdx] : '';
        map.mcq.push({ origQId: q.id, origPartNum, points: Number(q.points) || 0.25 });
      });

      tfOrder.forEach(({ q, origPartNum }, idx) => {
        const subs = q.subQuestions || [];
        const subIdxs = subs.map((_, si) => si);
        const order = shuffleTfSub ? shuffleArr(subIdxs, rng) : subIdxs;
        const clone = JSON.parse(JSON.stringify(q));
        clone.subQuestions = order.map(si => subs[si]);
        clone._origQId = q.id;
        clone._origPartNum = origPartNum;
        questions.push(clone);
        key.tf[idx + 1] = clone.subQuestions.map(s => s.correctAnswer || '');
        map.tf.push({ origQId: q.id, origPartNum, subOrder: order, points: Number(q.points) || 1.0 });
      });

      shOrder.forEach(({ q, origPartNum }, idx) => {
        const clone = JSON.parse(JSON.stringify(q));
        clone._origQId = q.id;
        clone._origPartNum = origPartNum;
        questions.push(clone);
        key.short[idx + 1] = String(q.correctAnswer || '').trim().replace(/,/g, '.');
        map.short.push({ origQId: q.id, origPartNum, points: Number(q.points) || 0.25 });
      });

      return { code: String(code), questions, key, map };
    });

    return {
      id: (global.ExamStore ? global.ExamStore.uid() : 'var-' + Date.now()),
      baseExamId: baseExam.id,
      baseTitle: baseExam.title,
      subject: baseExam.subject || 'Vật lí',
      grade: baseExam.grade || '12',
      durationMinutes: baseExam.durationMinutes || 50,
      createdAt: new Date().toISOString(),
      origQuestions: JSON.parse(JSON.stringify(baseExam.questions || [])),
      counts: { mcq: mcqSrc.length, tf: tfSrc.length, short: shSrc.length },
      variants
    };
  }

  // ---------- 1b. Compact Answer-Key Pack (JSON ~2-4KB — NO exam text/images!) ----------
  function buildAnswerKeyPack(variantSet) {
    const origSource = Array.isArray(variantSet.origQuestions)
      ? variantSet.origQuestions
      : (Array.isArray(variantSet.origMeta) ? variantSet.origMeta : []);

    const origMeta = origSource.map(q => ({
      id: q.id,
      type: q.type,
      level: q.level || '',
      points: Number(q.points) || (q.type === 'group-tf' ? 1.0 : 0.25),
      text: q.snippet || String(q.text || '').replace(/\s+/g, ' ').slice(0, 72)
    }));

    return {
      format: 'gdpt2018-omr-key',
      version: 1,
      id: variantSet.id,
      baseExamId: variantSet.baseExamId,
      baseTitle: variantSet.baseTitle,
      subject: variantSet.subject || 'Vật lí',
      grade: variantSet.grade || '12',
      durationMinutes: variantSet.durationMinutes || 50,
      createdAt: variantSet.createdAt || new Date().toISOString(),
      counts: variantSet.counts || { mcq: 0, tf: 0, short: 0 },
      origMeta,
      variants: (variantSet.variants || []).map(v => {
        const mcLen = (v.map?.mcq || []).length;
        const tfLen = (v.map?.tf || []).length;
        return {
          code: String(v.code),
          key: v.key,
          map: {
            mcq: (v.map?.mcq || []).map((m, i) => ({
              origQId: m.origQId,
              origPartNum: m.origPartNum,
              points: m.points != null ? Number(m.points) : (Number(v.questions?.[i]?.points) || 0.25)
            })),
            tf: (v.map?.tf || []).map((m, i) => ({
              origQId: m.origQId,
              origPartNum: m.origPartNum,
              subOrder: m.subOrder,
              points: m.points != null ? Number(m.points) : (Number(v.questions?.[mcLen + i]?.points) || 1.0)
            })),
            short: (v.map?.short || []).map((m, i) => ({
              origQId: m.origQId,
              origPartNum: m.origPartNum,
              points: m.points != null ? Number(m.points) : (Number(v.questions?.[mcLen + tfLen + i]?.points) || 0.25)
            }))
          }
        };
      })
    };
  }

  function normalizeLoadedGradingSet(obj) {
    if (!obj || !Array.isArray(obj.variants) || !obj.variants.length) {
      throw new Error('File không đúng định dạng bộ đáp án hoặc gói mã đề.');
    }
    if (obj.format === 'gdpt2018-omr-key' || Array.isArray(obj.origMeta)) {
      const normalizedOrig = (obj.origMeta || []).map(m => ({
        id: m.id,
        type: m.type,
        level: m.level || '',
        points: Number(m.points) || (m.type === 'group-tf' ? 1.0 : 0.25),
        text: m.text || m.snippet || ''
      }));
      return {
        ...obj,
        isKeyOnly: true,
        origQuestions: normalizedOrig
      };
    }
    if (Array.isArray(obj.origQuestions)) {
      return { ...obj, isKeyOnly: false };
    }
    // Minimal manual answer key fallback (no origQuestions mapping -> still grades scores!)
    const first = obj.variants[0];
    const synthOrig = [];
    Object.keys(first.key?.mcq || {}).forEach(k => synthOrig.push({ id: `mcq_${k}`, type: 'mcq', points: 0.25, text: `Phần I - Câu ${k}` }));
    Object.keys(first.key?.tf || {}).forEach(k => synthOrig.push({ id: `tf_${k}`, type: 'group-tf', points: 1.0, text: `Phần II - Câu ${k}` }));
    Object.keys(first.key?.short || {}).forEach(k => synthOrig.push({ id: `sh_${k}`, type: 'short', points: 0.25, text: `Phần III - Câu ${k}` }));
    const patchedVars = obj.variants.map(v => ({
      ...v,
      map: v.map || {
        mcq: Object.keys(v.key?.mcq || {}).map(k => ({ origQId: `mcq_${k}`, origPartNum: Number(k), points: 0.25 })),
        tf: Object.keys(v.key?.tf || {}).map(k => ({ origQId: `tf_${k}`, origPartNum: Number(k), points: 1.0 })),
        short: Object.keys(v.key?.short || {}).map(k => ({ origQId: `sh_${k}`, origPartNum: Number(k), points: 0.25 }))
      }
    }));
    return {
      ...obj,
      isKeyOnly: true,
      counts: obj.counts || {
        mcq: Object.keys(first.key?.mcq || {}).length,
        tf: Object.keys(first.key?.tf || {}).length,
        short: Object.keys(first.key?.short || {}).length
      },
      origQuestions: synthOrig,
      variants: patchedVars
    };
  }

  // Export lightweight readable Excel answer key (DapAn4MaDe + Mapping_PD)
  function exportAnswerKeyExcel(variantSet, filename = 'DapAn_4MaDe.xlsx') {
    if (!global.XLSX) throw new Error('Chưa tải được thư viện SheetJS (XLSX).');
    const pack = buildAnswerKeyPack(variantSet);
    const wb = global.XLSX.utils.book_new();

    const rows = [['Phần', 'Câu', ...pack.variants.map(v => `Mã ${v.code}`)]];
    const mcqCount = pack.counts.mcq || 0;
    const tfCount = pack.counts.tf || 0;
    const shCount = pack.counts.short || 0;

    for (let i = 1; i <= mcqCount; i++) {
      rows.push(['P.I', i, ...pack.variants.map(v => v.key?.mcq?.[i] || '')]);
    }
    for (let i = 1; i <= tfCount; i++) {
      rows.push([
        'P.II', i,
        ...pack.variants.map(v => (v.key?.tf?.[i] || []).map(a => a === 'True' ? 'Đ' : a === 'False' ? 'S' : '').join(''))
      ]);
    }
    for (let i = 1; i <= shCount; i++) {
      rows.push(['P.III', i, ...pack.variants.map(v => String(v.key?.short?.[i] || ''))]);
    }
    const ws = global.XLSX.utils.aoa_to_sheet(rows);
    global.XLSX.utils.book_append_sheet(wb, ws, 'DapAn4MaDe');

    // Sheet 2: Metadata JSON chunks so re-importing preserves 100% P,D mapping to original exam
    const jsonStr = JSON.stringify(pack);
    const metaRows = [['GDPT2018_KEY_CHUNK']];
    for (let i = 0; i < jsonStr.length; i += 30000) metaRows.push([jsonStr.slice(i, i + 30000)]);
    const wsMeta = global.XLSX.utils.aoa_to_sheet(metaRows);
    global.XLSX.utils.book_append_sheet(wb, wsMeta, 'Meta_PD');

    global.XLSX.writeFile(wb, filename);
  }

  async function parseAnswerKeyExcel(file) {
    if (!global.XLSX) throw new Error('Chưa tải được thư viện SheetJS (XLSX).');
    const buf = await file.arrayBuffer();
    const wb = global.XLSX.read(buf, { type: 'array' });

    // If exported by this app, reconstruct full Meta_PD mapping directly
    if (wb.Sheets['Meta_PD']) {
      const mRows = global.XLSX.utils.sheet_to_json(wb.Sheets['Meta_PD'], { header: 1, raw: true });
      if (mRows.length >= 2 && String(mRows[0][0]) === 'GDPT2018_KEY_CHUNK') {
        const rawJson = mRows.slice(1).map(r => String(r[0] || '')).join('');
        try {
          return normalizeLoadedGradingSet(JSON.parse(rawJson));
        } catch {}
      }
    }

    // Fallback: parse plain table "Phần | Câu | Mã 101 | Mã 102 ..."
    const ws = wb.Sheets[wb.SheetNames[0]];
    const rows = global.XLSX.utils.sheet_to_json(ws, { header: 1, raw: false, defval: '' });
    if (rows.length < 2) throw new Error('File Excel đáp án trống.');
    const hdr = rows[0].map(x => String(x || '').trim());
    const codeCols = [];
    for (let c = 2; c < hdr.length; c++) {
      const m = hdr[c].match(/(\d{2,5})/);
      if (m) codeCols.push({ col: c, code: m[1] });
    }
    if (!codeCols.length) throw new Error('Không tìm thấy cột Mã đề (VD: "Mã 101", "Mã 102"...) trong file Excel đáp án.');

    const variants = codeCols.map(({ code }) => ({ code, key: { mcq: {}, tf: {}, short: {} } }));
    for (let r = 1; r < rows.length; r++) {
      const partRaw = String(rows[r][0] || '').trim().toUpperCase();
      const qNum = parseInt(String(rows[r][1] || '').replace(/\D+/g, ''), 10);
      if (!qNum) continue;
      codeCols.forEach(({ col }, vi) => {
        const val = String(rows[r][col] || '').trim();
        if (/III|P\.?3|TLN|NGAN/.test(partRaw)) {
          variants[vi].key.short[qNum] = val.replace(/,/g, '.');
        } else if (/II|P\.?2|DS|D\/S/.test(partRaw)) {
          const letters = val.toUpperCase().replace(/[^ĐSDTF]/g, '').split('');
          variants[vi].key.tf[qNum] = letters.slice(0, 4).map(ch => (ch === 'Đ' || ch === 'D' || ch === 'T') ? 'True' : 'False');
        } else {
          variants[vi].key.mcq[qNum] = val.toUpperCase().replace(/[^A-D]/g, '');
        }
      });
    }
    const first = variants[0];
    const mcqKeys = Object.keys(first.key.mcq).map(Number).sort((a, b) => a - b);
    const tfKeys = Object.keys(first.key.tf).map(Number).sort((a, b) => a - b);
    const shKeys = Object.keys(first.key.short).map(Number).sort((a, b) => a - b);

    const origMeta = [
      ...mcqKeys.map(k => ({ id: `mcq_${k}`, type: 'mcq', points: 0.25, text: `Phần I - Câu ${k}` })),
      ...tfKeys.map(k => ({ id: `tf_${k}`, type: 'group-tf', points: 1.0, text: `Phần II - Câu ${k}` })),
      ...shKeys.map(k => ({ id: `sh_${k}`, type: 'short', points: 0.25, text: `Phần III - Câu ${k}` }))
    ];
    const mappedVariants = variants.map(v => ({
      ...v,
      map: {
        mcq: Object.keys(v.key.mcq).map(k => ({ origQId: `mcq_${k}`, origPartNum: Number(k), points: 0.25 })),
        tf: Object.keys(v.key.tf).map(k => ({ origQId: `tf_${k}`, origPartNum: Number(k), points: 1.0 })),
        short: Object.keys(v.key.short).map(k => ({ origQId: `sh_${k}`, origPartNum: Number(k), points: 0.25 }))
      }
    }));

    return normalizeLoadedGradingSet({
      format: 'gdpt2018-omr-key',
      baseTitle: file.name.replace(/\.(xlsx|xls|csv)$/i, ''),
      subject: 'Vật lí',
      grade: '12',
      counts: { mcq: mcqKeys.length, tf: tfKeys.length, short: shKeys.length },
      origMeta,
      variants: mappedVariants
    });
  }

  function esc(s) {
    return String(s == null ? '' : s)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  }

  // ---------- 2. Printable Exam Booklet HTML (All 4 Variants + Answer Key) ----------
  function generateVariantsBookletHTML(variantSet) {
    const renderImgs = (arr) => {
      if (!Array.isArray(arr) || !arr.length) return '';
      return '<div class="imgs">' + arr.map(im => `<img src="${esc(im.src)}" style="max-width:${im.width || 80}%">`).join('') + '</div>';
    };
    const body = variantSet.variants.map(v => {
      const mcq = v.questions.filter(q => q.type === 'mcq');
      const tf = v.questions.filter(q => q.type === 'group-tf');
      const sh = v.questions.filter(q => q.type === 'short');

      let html = `<section class="variant-page">
        <div class="v-header">
          <div>
            <div class="v-title">${esc(variantSet.baseTitle)}</div>
            <div class="v-sub">Môn: ${esc(variantSet.subject)} • Khối ${esc(variantSet.grade)} • Thời gian làm bài: ${variantSet.durationMinutes} phút</div>
          </div>
          <div class="v-code">MÃ ĐỀ<br><strong>${esc(v.code)}</strong></div>
        </div>
        <div class="v-student">Họ và tên: .............................................................. &nbsp; Lớp: ................ &nbsp; SBD: ........................</div>`;

      if (mcq.length) {
        html += `<h3 class="part-h">PHẦN I. Câu trắc nghiệm nhiều phương án lựa chọn (${mcq.length} câu)</h3>`;
        mcq.forEach((q, i) => {
          html += `<div class="q"><strong>Câu ${i + 1}.</strong> ${esc(q.text).replace(/\n/g, '<br>')}${renderImgs(q.images)}
            <div class="opts">${(q.options || []).map((o, oi) => `<div><strong>${LETTERS[oi]}.</strong> ${esc(o)}</div>`).join('')}</div></div>`;
        });
      }
      if (tf.length) {
        html += `<h3 class="part-h">PHẦN II. Câu trắc nghiệm đúng sai (${tf.length} câu)</h3>`;
        tf.forEach((q, i) => {
          html += `<div class="q"><strong>Câu ${i + 1}.</strong> ${esc(q.text).replace(/\n/g, '<br>')}${renderImgs(q.images)}
            <div class="subs">${(q.subQuestions || []).map((s, si) => `<div><strong>${SUB_LETTERS[si]})</strong> ${esc(s.text)}</div>`).join('')}</div></div>`;
        });
      }
      if (sh.length) {
        html += `<h3 class="part-h">PHẦN III. Câu trắc nghiệm trả lời ngắn (${sh.length} câu)</h3>`;
        let prevCtx = '';
        sh.forEach((q, i) => {
          const ctx = (q.context || '').trim();
          if (ctx && ctx !== prevCtx) {
            html += `<div class="ctx"><strong>Sử dụng thông tin sau:</strong> ${esc(ctx).replace(/\n/g, '<br>')}${renderImgs(q.contextImages)}</div>`;
          }
          prevCtx = ctx;
          html += `<div class="q"><strong>Câu ${i + 1}.</strong> ${esc(q.text).replace(/\n/g, '<br>')}${renderImgs(q.images)}</div>`;
        });
      }
      html += `<div class="v-end">— HẾT (Mã đề ${esc(v.code)}) —</div></section>`;
      return html;
    }).join('');

    let keyPage = `<section class="variant-page">
      <h2 style="margin:0 0 12px;text-align:center">BẢNG ĐÁP ÁN TỔNG HỢP — ${esc(variantSet.baseTitle)}</h2>
      <div class="key-grid">`;
    for (const v of variantSet.variants) {
      const mRows = Object.entries(v.key.mcq).map(([k, val]) => `<tr><td>${k}</td><td><strong>${esc(val)}</strong></td></tr>`).join('');
      const tRows = Object.entries(v.key.tf).map(([k, arr]) => `<tr><td>${k}</td><td>${arr.map((a, i) => `${SUB_LETTERS[i]}:${a === 'True' ? 'Đ' : a === 'False' ? 'S' : '?'}`).join(' ')}</td></tr>`).join('');
      const sRows = Object.entries(v.key.short).map(([k, val]) => `<tr><td>${k}</td><td><strong>${esc(val)}</strong></td></tr>`).join('');
      keyPage += `<div class="key-card"><h3>Mã đề ${esc(v.code)}</h3>
        ${mRows ? `<table><tr><th colspan="2">Phần I</th></tr>${mRows}</table>` : ''}
        ${tRows ? `<table><tr><th colspan="2">Phần II</th></tr>${tRows}</table>` : ''}
        ${sRows ? `<table><tr><th colspan="2">Phần III</th></tr>${sRows}</table>` : ''}
      </div>`;
    }
    keyPage += `</div></section>`;

    return `<!DOCTYPE html><html lang="vi"><head><meta charset="UTF-8">
<title>Bộ ${variantSet.variants.length} mã đề — ${esc(variantSet.baseTitle)}</title>
<link rel="stylesheet" href="https://cdn.jsdelivr.net/npm/katex@0.16.11/dist/katex.min.css">
<style>
  @page { size: A4; margin: 14mm; }
  body { font-family: 'Times New Roman', Times, serif; font-size: 13.5px; line-height: 1.45; color: #111; margin: 0; background: #eee; }
  .toolbar { position: sticky; top: 0; background: #1e4d7b; color: #fff; padding: 10px 18px; display: flex; justify-content: space-between; align-items: center; font-family: system-ui, sans-serif; }
  .toolbar button { padding: 6px 14px; border-radius: 6px; border: none; background: #fff; color: #1e4d7b; font-weight: 700; cursor: pointer; }
  .variant-page { width: 210mm; min-height: 297mm; margin: 14px auto; padding: 14mm 15mm; background: #fff; box-shadow: 0 2px 12px rgba(0,0,0,.15); box-sizing: border-box; page-break-after: always; }
  .v-header { display: flex; justify-content: space-between; align-items: center; border-bottom: 2px solid #111; padding-bottom: 8px; margin-bottom: 8px; }
  .v-title { font-size: 17px; font-weight: 700; text-transform: uppercase; }
  .v-sub { font-size: 12.5px; font-style: italic; }
  .v-code { border: 2px solid #111; padding: 4px 14px; text-align: center; font-size: 11px; }
  .v-code strong { font-size: 19px; }
  .v-student { margin-bottom: 10px; font-size: 13px; }
  .part-h { font-size: 13.5px; margin: 12px 0 6px; text-transform: uppercase; border-bottom: 1px solid #888; padding-bottom: 2px; }
  .q { margin-bottom: 7px; break-inside: avoid; }
  .opts { display: grid; grid-template-columns: 1fr 1fr; gap: 2px 14px; margin-top: 2px; padding-left: 12px; }
  .subs { margin-top: 2px; padding-left: 14px; }
  .ctx { background: #f7f7f7; border-left: 3px solid #555; padding: 6px 10px; margin: 6px 0; font-style: italic; }
  .imgs { margin: 5px 0; text-align: center; }
  .imgs img { max-height: 180px; border: 1px solid #ddd; }
  .v-end { text-align: center; font-weight: 700; margin-top: 16px; }
  .key-grid { display: grid; grid-template-columns: repeat(4, 1fr); gap: 10px; }
  .key-card { border: 1px solid #333; padding: 8px; }
  .key-card h3 { margin: 0 0 6px; text-align: center; font-size: 14px; background: #eee; padding: 3px; }
  .key-card table { width: 100%; border-collapse: collapse; margin-bottom: 6px; font-size: 11.5px; }
  .key-card th, .key-card td { border: 1px solid #888; padding: 2px 4px; text-align: center; }
  @media print { .toolbar { display: none; } body { background: #fff; } .variant-page { margin: 0; box-shadow: none; width: auto; min-height: auto; padding: 0; } }
</style></head><body>
<div class="toolbar"><span>Bộ ${variantSet.variants.length} mã đề (${variantSet.variants.map(v => v.code).join(', ')}) — ${esc(variantSet.baseTitle)}</span><button onclick="window.print()">🖨 In bộ đề / Lưu PDF</button></div>
${body}${keyPage}
<script defer src="https://cdn.jsdelivr.net/npm/katex@0.16.11/dist/katex.min.js"></script>
<script defer src="https://cdn.jsdelivr.net/npm/katex@0.16.11/dist/contrib/auto-render.min.js" onload="renderMathInElement(document.body,{delimiters:[{left:'$$',right:'$$',display:true},{left:'$',right:'$',display:false}],throwOnError:false,strict:'ignore'})"></script>
</body></html>`;
  }

  // ---------- 3. Printable Standardized A4 OMR Bubble Sheet (SVG exact coordinates!) ----------
  function generateOMRSheetHTML(title = 'PHIẾU TRẢ LỜI TRẮC NGHIỆM GDPT 2018') {
    const r = LAYOUT.bubbleR;
    let svg = `<svg viewBox="0 0 ${W} ${H}" width="100%" height="100%" xmlns="http://www.w3.org/2000/svg" style="display:block;background:#fff">`;
    const hs = MARKER_SIZE / 2;
    for (const m of Object.values(MARKERS)) {
      svg += `<rect x="${m.x - hs}" y="${m.y - hs}" width="${MARKER_SIZE}" height="${MARKER_SIZE}" fill="#000"/>`;
    }
    svg += `<text x="${W / 2}" y="72" text-anchor="middle" font-family="Arial,sans-serif" font-size="28" font-weight="700" fill="#000">${esc(title)}</text>`;
    svg += `<text x="${W / 2}" y="100" text-anchor="middle" font-family="Arial,sans-serif" font-size="14" fill="#333">Tô kín và đậm ô tròn bằng bút chì đen (2B). Giữ phiếu phẳng, không gấp rách 4 ô vuông đen ở 4 góc.</text>`;
    svg += `<rect x="92" y="132" width="560" height="365" rx="6" fill="none" stroke="#000" stroke-width="2"/>`;
    svg += `<text x="112" y="168" font-family="Arial,sans-serif" font-size="16" font-weight="700">THÔNG TIN THÍ SINH</text>`;
    ['Kỳ thi / Đề:', 'Họ và tên:', 'Lớp:', 'Ngày thi:', 'Chữ ký thí sinh:'].forEach((lbl, i) => {
      const y = 225 + i * 56;
      svg += `<text x="112" y="${y}" font-family="Arial,sans-serif" font-size="15">${lbl}</text>`;
      svg += `<line x1="230" y1="${y + 4}" x2="630" y2="${y + 4}" stroke="#666" stroke-dasharray="3,3" stroke-width="1.2"/>`;
    });

    svg += `<rect x="680" y="132" width="246" height="365" rx="6" fill="none" stroke="#000" stroke-width="2"/>`;
    svg += `<text x="803" y="160" text-anchor="middle" font-family="Arial,sans-serif" font-size="15" font-weight="700">SỐ BÁO DANH</text>`;
    for (let c = 0; c < LAYOUT.sbd.cols; c++) {
      const cx = LAYOUT.sbd.x0 + c * LAYOUT.sbd.dx;
      svg += `<rect x="${cx - 13}" y="170" width="26" height="28" fill="none" stroke="#000" stroke-width="1.2"/>`;
      for (let d = 0; d <= 9; d++) {
        const cy = LAYOUT.sbd.y0 + d * LAYOUT.sbd.dy;
        svg += `<circle cx="${cx}" cy="${cy}" r="${r}" fill="none" stroke="#222" stroke-width="1.3"/>`;
        svg += `<text x="${cx}" y="${cy + 4}" text-anchor="middle" font-family="Arial,sans-serif" font-size="11" fill="#444">${d}</text>`;
      }
    }

    svg += `<rect x="952" y="132" width="196" height="365" rx="6" fill="none" stroke="#000" stroke-width="2"/>`;
    svg += `<text x="1050" y="160" text-anchor="middle" font-family="Arial,sans-serif" font-size="15" font-weight="700">MÃ ĐỀ</text>`;
    for (let c = 0; c < LAYOUT.code.cols; c++) {
      const cx = LAYOUT.code.x0 + c * LAYOUT.code.dx;
      svg += `<rect x="${cx - 13}" y="170" width="26" height="28" fill="none" stroke="#000" stroke-width="1.2"/>`;
      for (let d = 0; d <= 9; d++) {
        const cy = LAYOUT.code.y0 + d * LAYOUT.code.dy;
        svg += `<circle cx="${cx}" cy="${cy}" r="${r}" fill="none" stroke="#222" stroke-width="1.3"/>`;
        svg += `<text x="${cx}" y="${cy + 4}" text-anchor="middle" font-family="Arial,sans-serif" font-size="11" fill="#444">${d}</text>`;
      }
    }

    svg += `<text x="92" y="535" font-family="Arial,sans-serif" font-size="17" font-weight="700">PHẦN I. Câu trắc nghiệm nhiều phương án lựa chọn (1 – 40)</text>`;
    svg += `<rect x="92" y="545" width="1056" height="352" rx="6" fill="none" stroke="#000" stroke-width="2"/>`;
    for (const blk of LAYOUT.mcq.blocks) {
      for (let oi = 0; oi < 4; oi++) {
        svg += `<text x="${blk.x0 + oi * blk.dx}" y="${blk.y0 - 20}" text-anchor="middle" font-family="Arial,sans-serif" font-size="13" font-weight="700">${LETTERS[oi]}</text>`;
      }
      for (let ri = 0; ri < blk.count; ri++) {
        const cy = blk.y0 + ri * blk.dy;
        svg += `<text x="${blk.x0 - 26}" y="${cy + 4}" text-anchor="end" font-family="Arial,sans-serif" font-size="13" font-weight="700">${blk.start + ri}</text>`;
        for (let oi = 0; oi < 4; oi++) {
          const cx = blk.x0 + oi * blk.dx;
          svg += `<circle cx="${cx}" cy="${cy}" r="${r}" fill="none" stroke="#222" stroke-width="1.3"/>`;
          svg += `<text x="${cx}" y="${cy + 4}" text-anchor="middle" font-family="Arial,sans-serif" font-size="10.5" fill="#555">${LETTERS[oi]}</text>`;
        }
      }
    }

    svg += `<text x="92" y="925" font-family="Arial,sans-serif" font-size="17" font-weight="700">PHẦN II. Câu trắc nghiệm đúng sai (Câu 1 – 8, tô Đ hoặc S cho mỗi ý a, b, c, d)</text>`;
    svg += `<rect x="92" y="935" width="1056" height="322" rx="6" fill="none" stroke="#000" stroke-width="2"/>`;
    for (let qi = 0; qi < LAYOUT.tf.maxQ; qi++) {
      const rr = Math.floor(qi / 4);
      const cc = qi % 4;
      const xBase = LAYOUT.tf.colX[cc];
      const yBase = LAYOUT.tf.rowY[rr];
      svg += `<text x="${xBase + 21}" y="${yBase - 18}" text-anchor="middle" font-family="Arial,sans-serif" font-size="13.5" font-weight="700">Câu ${qi + 1}</text>`;
      svg += `<text x="${xBase}" y="${yBase - 3}" text-anchor="middle" font-family="Arial,sans-serif" font-size="11.5" font-weight="700" fill="#157a50">Đ</text>`;
      svg += `<text x="${xBase + LAYOUT.tf.dxDS}" y="${yBase - 3}" text-anchor="middle" font-family="Arial,sans-serif" font-size="11.5" font-weight="700" fill="#b83232">S</text>`;
      for (let si = 0; si < 4; si++) {
        const cy = yBase + 16 + si * LAYOUT.tf.dySub;
        svg += `<text x="${xBase - 22}" y="${cy + 4}" text-anchor="end" font-family="Arial,sans-serif" font-size="13" font-weight="700">${SUB_LETTERS[si]})</text>`;
        svg += `<circle cx="${xBase}" cy="${cy}" r="${r}" fill="none" stroke="#222" stroke-width="1.3"/>`;
        svg += `<text x="${xBase}" y="${cy + 4}" text-anchor="middle" font-family="Arial,sans-serif" font-size="10.5" fill="#555">Đ</text>`;
        svg += `<circle cx="${xBase + LAYOUT.tf.dxDS}" cy="${cy}" r="${r}" fill="none" stroke="#222" stroke-width="1.3"/>`;
        svg += `<text x="${xBase + LAYOUT.tf.dxDS}" y="${cy + 4}" text-anchor="middle" font-family="Arial,sans-serif" font-size="10.5" fill="#555">S</text>`;
      }
    }

    svg += `<text x="92" y="1285" font-family="Arial,sans-serif" font-size="17" font-weight="700">PHẦN III. Câu trắc nghiệm trả lời ngắn (Câu 1 – 6, ghi số vào ô & tô tương ứng)</text>`;
    svg += `<rect x="92" y="1295" width="1056" height="370" rx="6" fill="none" stroke="#000" stroke-width="2"/>`;
    for (let qi = 0; qi < LAYOUT.short.maxQ; qi++) {
      const x0 = LAYOUT.short.colX[qi];
      svg += `<text x="${x0 + 48}" y="1316" text-anchor="middle" font-family="Arial,sans-serif" font-size="13" font-weight="700">Câu ${qi + 1}</text>`;
      for (let col = 0; col < 4; col++) {
        const cx = x0 + col * LAYOUT.short.dx;
        svg += `<rect x="${cx - 12}" y="1322" width="24" height="20" fill="none" stroke="#000" stroke-width="1.1"/>`;
        for (let si = 0; si < LAYOUT.short.symbols.length; si++) {
          const sym = LAYOUT.short.symbols[si];
          const cy = LAYOUT.short.y0 + si * LAYOUT.short.dy;
          svg += `<circle cx="${cx}" cy="${cy}" r="9.5" fill="none" stroke="#222" stroke-width="1.1"/>`;
          svg += `<text x="${cx}" y="${cy + 3.5}" text-anchor="middle" font-family="Arial,sans-serif" font-size="10" fill="#555">${sym}</text>`;
        }
      }
    }
    svg += `</svg>`;

    return `<!DOCTYPE html><html lang="vi"><head><meta charset="UTF-8"><title>Phiếu trả lời OMR GDPT 2018</title>
<style>
  @page { size: A4; margin: 0; }
  html, body { margin: 0; padding: 0; background: #e8e8e8; }
  .bar { position: sticky; top: 0; background: #1e4d7b; color: #fff; padding: 10px 18px; display: flex; justify-content: space-between; align-items: center; font-family: system-ui, sans-serif; }
  .bar button { padding: 6px 14px; border-radius: 6px; border: none; background: #fff; color: #1e4d7b; font-weight: 700; cursor: pointer; }
  .sheet { width: 210mm; height: 297mm; margin: 12px auto; background: #fff; box-shadow: 0 2px 14px rgba(0,0,0,.2); }
  @media print { .bar { display: none; } body { background: #fff; } .sheet { margin: 0; box-shadow: none; width: 210mm; height: 297mm; } }
</style></head><body>
<div class="bar"><span>Phiếu trả lời trắc nghiệm chuẩn GDPT 2018 (có 4 ô định vị góc) — In tỉ lệ 100%</span><button onclick="window.print()">🖨 In phiếu A4</button></div>
<div class="sheet">${svg}</div></body></html>`;
  }

  // ---------- 4. Fast Multi-Scale Integral-Image Corner Detector & Perspective Homography ----------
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

  function computeHomography(srcPts, dstPts) {
    const A = [];
    const b = [];
    for (let i = 0; i < 4; i++) {
      const [x, y] = dstPts[i];
      const [u, v] = srcPts[i];
      A.push([x, y, 1, 0, 0, 0, -u * x, -u * y]); b.push(u);
      A.push([0, 0, 0, x, y, 1, -v * x, -v * y]); b.push(v);
    }
    const h = solveLinear(A, b);
    return [...h, 1];
  }

  function buildIntegral(gray, w, h) {
    const stride = w + 1;
    const sat = new Uint32Array((w + 1) * (h + 1));
    for (let y = 0; y < h; y++) {
      let rowSum = 0;
      const gOff = y * w;
      const sOff = (y + 1) * stride;
      const pOff = y * stride;
      for (let x = 0; x < w; x++) {
        rowSum += gray[gOff + x];
        sat[sOff + x + 1] = sat[pOff + x + 1] + rowSum;
      }
    }
    return sat;
  }

  function rectMean(sat, stride, x0, y0, x1, y1, w, h) {
    const cx0 = Math.max(0, Math.min(w, x0 | 0));
    const cy0 = Math.max(0, Math.min(h, y0 | 0));
    const cx1 = Math.max(0, Math.min(w, x1 | 0));
    const cy1 = Math.max(0, Math.min(h, y1 | 0));
    const area = (cx1 - cx0) * (cy1 - cy0);
    if (area <= 0) return -1;
    return (sat[cy1 * stride + cx1] - sat[cy0 * stride + cx1] - sat[cy1 * stride + cx0] + sat[cy0 * stride + cx0]) / area;
  }

  function percentileGray(gray, w, h, x0, y0, x1, y1, pct = 0.85, step = 4) {
    const vals = [];
    for (let y = Math.max(0, y0 | 0); y < Math.min(h, y1 | 0); y += step) {
      const off = y * w;
      for (let x = Math.max(0, x0 | 0); x < Math.min(w, x1 | 0); x += step) vals.push(gray[off + x]);
    }
    if (!vals.length) return 210;
    vals.sort((a, b) => a - b);
    return vals[Math.min(vals.length - 1, Math.floor(vals.length * pct))];
  }

  function findCornerCandidates(gray, sat, w, h, region, sizes, globalPaper, topK = 5) {
    const stride = w + 1;
    const xMin = Math.floor(region.x0 * w);
    const xMax = Math.floor(region.x1 * w);
    const yMin = Math.floor(region.y0 * h);
    const yMax = Math.floor(region.y1 * h);

    // Local bright paper estimate (blend with global so dark table edges or shadows don't depress threshold)
    const localPaper = percentileGray(gray, w, h, xMin, yMin, xMax, yMax, 0.88, 4);
    const paper = Math.max(95, Math.min(255, Math.max(localPaper, globalPaper * 0.68)));
    const maxIn = paper * 0.68;
    const minRing = Math.max(55, localPaper * 0.50);
    const probeThr = minRing * 0.88;

    const raw = [];
    for (const s of sizes) {
      const hs = s >> 1;
      const gap = Math.max(2, Math.round(s * 0.24));
      const pad = Math.max(3, Math.round(s * 0.50));
      const step = s <= 8 ? 1 : 2;
      const pr = Math.max(4, hs + gap + (pad >> 1));
      const sy0 = Math.max(pr, yMin);
      const sy1 = Math.min(h - pr - 1, yMax);
      const sx0 = Math.max(pr, xMin);
      const sx1 = Math.min(w - pr - 1, xMax);

      for (let y = sy0; y < sy1; y += step) {
        const y0 = y - hs, y1 = y0 + s;
        const ym = (y0 + y1) >> 1;
        const gRow = y * w;
        const topProbeRow = (y - pr) * w;
        const botProbeRow = (y + pr) * w;
        for (let x = sx0; x < sx1; x += step) {
          // Ultra-fast reject: center dark AND at least 3 of 4 outer cardinal probes bright paper
          // (kills 99%+ of desk/paper while tolerating a printed letter near one side of a real corner!)
          if (gray[gRow + x] > maxIn) continue;
          let bp = 0;
          if (gray[topProbeRow + x] >= probeThr) bp++;
          if (gray[botProbeRow + x] >= probeThr) bp++;
          if (gray[gRow + x - pr] >= probeThr) bp++;
          if (gray[gRow + x + pr] >= probeThr) bp++;
          if (bp < 3) continue;
          const x0 = x - hs, x1 = x0 + s;
          const inMean = rectMean(sat, stride, x0, y0, x1, y1, w, h);
          if (inMean < 0 || inMean > maxIn || inMean > 168) continue;

          // 4 surrounding bright-paper border strips (rejects dark desk corners & lines!)
          const topM = rectMean(sat, stride, x0 - pad, y0 - gap - pad, x1 + pad, y0 - gap, w, h);
          const botM = rectMean(sat, stride, x0 - pad, y1 + gap, x1 + pad, y1 + gap + pad, w, h);
          const lftM = rectMean(sat, stride, x0 - gap - pad, y0 - pad, x0 - gap, y1 + pad, w, h);
          const rgtM = rectMean(sat, stride, x1 + gap, y0 - pad, x1 + gap + pad, y1 + pad, w, h);
          if (topM < 0 || botM < 0 || lftM < 0 || rgtM < 0) continue;

          const minSide = Math.min(topM, botM, lftM, rgtM);
          if (minSide < inMean + 30 || minSide < minRing) continue;

          // Check all 4 inner quadrants are reasonably dark (solid square, NOT hollow ring/text/line!)
          const xm = (x0 + x1) >> 1;
          const q1 = rectMean(sat, stride, x0, y0, xm, ym, w, h);
          const q2 = rectMean(sat, stride, xm, y0, x1, ym, w, h);
          const q3 = rectMean(sat, stride, x0, ym, xm, y1, w, h);
          const q4 = rectMean(sat, stride, xm, ym, x1, y1, w, h);
          const maxQ = Math.max(q1, q2, q3, q4);
          if (maxQ > inMean + 42 || maxQ > paper * 0.72) continue;

          // CIRCLE KILLER: Compare 4 EXTREME CORNER sub-patches vs CENTER sub-patch!
          // Solid SQUARE (■): all 4 corners are DARK just like the center.
          // Filled CIRCLE (●): all 4 extreme corners sit on WHITE paper (much brighter than center)!
          let squareness = 1.0;
          if (s >= 6) {
            const cs = Math.max(2, Math.round(s * 0.27));
            const ccHalf = Math.max(1, Math.round(s * 0.22));
            const ctrM = rectMean(sat, stride, x - ccHalf, y - ccHalf, x + ccHalf, y + ccHalf, w, h);
            const c1 = rectMean(sat, stride, x0, y0, x0 + cs, y0 + cs, w, h);
            const c2 = rectMean(sat, stride, x1 - cs, y0, x1, y0 + cs, w, h);
            const c3 = rectMean(sat, stride, x0, y1 - cs, x0 + cs, y1, w, h);
            const c4 = rectMean(sat, stride, x1 - cs, y1 - cs, x1, y1, w, h);
            const cAvg = (c1 + c2 + c3 + c4) * 0.25;
            const cMax = Math.max(c1, c2, c3, c4);
            // Measure how bright the 4 corners are relative to center->background contrast
            const bgGap = Math.max(30, minSide - ctrM);
            const cornerExcessAvg = (cAvg - ctrM) / bgGap;
            const cornerExcessMax = (cMax - ctrM) / bgGap;
            // On a real square, corners are dark (excess ~ 0.0–0.22). On a filled circle, excess ~ 0.42–0.70!
            if (cornerExcessAvg > 0.34 || cornerExcessMax > 0.48) continue;
            squareness = Math.max(0, 1 - cornerExcessAvg * 2.0);
          }

          // Check outer 4 diagonal corners around the square are also bright white paper (isolated fiducial!)
          const d1 = rectMean(sat, stride, x0 - pad, y0 - pad, x0 - 1, y0 - 1, w, h);
          const d2 = rectMean(sat, stride, x1 + 1, y0 - pad, x1 + pad, y0 - 1, w, h);
          const d3 = rectMean(sat, stride, x0 - pad, y1 + 1, x0 - 1, y1 + pad, w, h);
          const d4 = rectMean(sat, stride, x1 + 1, y1 + 1, x1 + pad, y1 + pad, w, h);
          const diagMin = Math.min(d1, d2, d3, d4);
          if (diagMin >= 0 && diagMin < inMean + 24) continue;

          const ringMean = (topM + botM + lftM + rgtM) * 0.25;
          const contrast = (ringMean - inMean) / 255;
          const uniformity = 1 - Math.min(1, (maxQ - Math.min(q1, q2, q3, q4)) / 80);
          const sideGap = Math.min(1, (minSide - inMean) / 115);
          const score = contrast * 0.36 + sideGap * 0.22 + squareness * 0.30 + uniformity * 0.12;
          raw.push({ x, y, s, score, squareness, inMean, ringMean });
        }
      }
    }

    raw.sort((a, b) => b.score - a.score);
    const nmsPicked = [];
    for (const c of raw) {
      const nmsR2 = Math.pow(Math.max(12, c.s * 1.6), 2);
      if (nmsPicked.every(p => (c.x - p.x) * (c.x - p.x) + (c.y - p.y) * (c.y - p.y) > nmsR2)) {
        nmsPicked.push(c);
        if (nmsPicked.length >= Math.max(10, topK * 2)) break;
      }
    }

    // TRUE SQUARE VERIFIER (BFS on the tight bounding box of the ENTIRE dark blob!)
    // Mathematically separates solid squares (fill ~0.90–1.00, 4/4 dark corners)
    // from filled circles/answer bubbles (fill ~0.75–0.79, 0–1/4 dark corners)!
    const verified = [];
    const maxDimAllow = Math.max(18, Math.round(Math.min(w, h) * 0.085));
    for (const c of nmsPicked) {
      const shape = verifySquareBlob(gray, w, h, c.x, c.y, c.inMean, c.ringMean, maxDimAllow);
      if (!shape) continue;
      verified.push({
        x: shape.cx,
        y: shape.cy,
        s: shape.size,
        score: c.score * 0.65 + shape.fill * 0.35,
        squareness: shape.fill,
        cornerHits: shape.cornerHits,
        inMean: c.inMean,
        ringMean: c.ringMean
      });
      if (verified.length >= topK) break;
    }
    return verified;
  }

  function verifySquareBlob(gray, w, h, sx, sy, inMean, ringMean, maxDimAllow) {
    const bx = Math.max(0, Math.min(w - 1, Math.round(sx)));
    const by = Math.max(0, Math.min(h - 1, Math.round(sy)));
    const thr = Math.min(168, inMean + (ringMean - inMean) * 0.52);
    if (gray[by * w + bx] >= thr) return null;

    const seen = new Set();
    const stack = [bx, by];
    seen.add(by * w + bx);
    let mnx = bx, mxx = bx, mny = by, mxy = by;
    let sumX = 0, sumY = 0, cnt = 0;
    const maxPixels = maxDimAllow * maxDimAllow + 40;

    while (stack.length) {
      const y = stack.pop();
      const x = stack.pop();
      cnt++;
      if (cnt > maxPixels) return null; // connected to huge dark bar/desk border!
      sumX += x; sumY += y;
      if (x < mnx) mnx = x;
      if (x > mxx) mxx = x;
      if (y < mny) mny = y;
      if (y > mxy) mxy = y;
      if (mxx - mnx > maxDimAllow || mxy - mny > maxDimAllow) return null;

      if (x + 1 < w && !seen.has(y * w + x + 1) && gray[y * w + x + 1] < thr) { seen.add(y * w + x + 1); stack.push(x + 1, y); }
      if (x - 1 >= 0 && !seen.has(y * w + x - 1) && gray[y * w + x - 1] < thr) { seen.add(y * w + x - 1); stack.push(x - 1, y); }
      if (y + 1 < h && !seen.has((y + 1) * w + x) && gray[(y + 1) * w + x] < thr) { seen.add((y + 1) * w + x); stack.push(x, y + 1); }
      if (y - 1 >= 0 && !seen.has((y - 1) * w + x) && gray[(y - 1) * w + x] < thr) { seen.add((y - 1) * w + x); stack.push(x, y - 1); }
    }

    const bw = mxx - mnx + 1;
    const bh = mxy - mny + 1;
    if (bw < 3 || bh < 3) return null;
    // Must be roughly square (reject rectangles, dashes, text bars)
    const sqRatio = Math.min(bw, bh) / Math.max(bw, bh);
    if (sqRatio < 0.68) return null;

    // Exact rectangular fill factor (circle = 0.75–0.785, square = 0.89–1.00;
    // small 5–7px tilted squares can lose 1–2 corner px to antialiasing -> 0.79 with >=3/4 dark corners!)
    const fill = cnt / (bw * bh);
    const minFill = (bw >= 8 && bh >= 8) ? 0.835 : 0.79;
    if (fill < minFill) return null;

    // Extreme tight bounding-box corners check (circles have 0–1/4 dark corners!)
    let cornerHits = 4;
    if (bw >= 6 && bh >= 6) {
      const corners = [
        gray[(mny + 1) * w + (mnx + 1)],
        gray[(mny + 1) * w + (mxx - 1)],
        gray[(mxy - 1) * w + (mnx + 1)],
        gray[(mxy - 1) * w + (mxx - 1)]
      ];
      cornerHits = corners.filter(v => v < thr).length;
      if (cornerHits < 3) return null;
    }

    return { cx: sumX / cnt, cy: sumY / cnt, size: (bw + bh) * 0.5, fill, cornerHits, bw, bh };
  }

  function dist2D(a, b) {
    return Math.hypot(a.x - b.x, a.y - b.y);
  }

  function isConvexQuad(tl, tr, br, bl) {
    const pts = [tl, tr, br, bl];
    let sign = 0;
    for (let i = 0; i < 4; i++) {
      const a = pts[i], b = pts[(i + 1) % 4], c = pts[(i + 2) % 4];
      const cross = (b.x - a.x) * (c.y - b.y) - (b.y - a.y) * (c.x - b.x);
      if (Math.abs(cross) < 1e-3) return false;
      const s = cross > 0 ? 1 : -1;
      if (sign === 0) sign = s;
      else if (sign !== s) return false;
    }
    return true;
  }

  function quadArea(tl, tr, br, bl) {
    const pts = [tl, tr, br, bl];
    let sum = 0;
    for (let i = 0; i < 4; i++) {
      const a = pts[i], b = pts[(i + 1) % 4];
      sum += a.x * b.y - b.x * a.y;
    }
    return Math.abs(sum) * 0.5;
  }

  function pickBestQuad(cTL, cTR, cBR, cBL, w, h) {
    if (!cTL.length || !cTR.length || !cBR.length || !cBL.length) return null;
    const frameArea = w * h;
    let best = null;
    let bestVal = -1;

    for (const tl of cTL) {
      for (const tr of cTR) {
        if (tr.x <= tl.x + w * 0.18) continue;
        for (const br of cBR) {
          if (br.y <= tr.y + h * 0.25) continue;
          for (const bl of cBL) {
            if (bl.y <= tl.y + h * 0.25 || br.x <= bl.x + w * 0.18) continue;
            if (!isConvexQuad(tl, tr, br, bl)) continue;
            const area = quadArea(tl, tr, br, bl);
            if (area < frameArea * 0.18) continue;

            const topW = dist2D(tl, tr), botW = dist2D(bl, br);
            const lftH = dist2D(tl, bl), rgtH = dist2D(tr, br);
            const avgW = (topW + botW) * 0.5;
            const avgH = (lftH + rgtH) * 0.5;

            // Strict perspective consistency: opposite sides must match closely
            const wRatio = Math.min(topW, botW) / Math.max(topW, botW, 1);
            const hRatio = Math.min(lftH, rgtH) / Math.max(lftH, rgtH, 1);
            if (wRatio < 0.72 || hRatio < 0.72) continue;

            // A4 portrait aspect ratio ~ 0.695 (allow comfortable tilt 0.54..0.90)
            const aspect = avgW / Math.max(avgH, 1);
            if (aspect < 0.54 || aspect > 0.90) continue;

            // Consistent marker sizes across all 4 corners (rejects mixing a big square with a small bubble!)
            const sMin = Math.min(tl.s, tr.s, br.s, bl.s);
            const sMax = Math.max(tl.s, tr.s, br.s, bl.s);
            const sCons = sMin / Math.max(sMax, 1);
            if (sCons < 0.52) continue;

            const avgScore = (tl.score + tr.score + br.score + bl.score) * 0.25;
            const avgSq = ((tl.squareness ?? 1) + (tr.squareness ?? 1) + (br.squareness ?? 1) + (bl.squareness ?? 1)) * 0.25;
            const areaBonus = Math.min(1, area / (frameArea * 0.72));
            const aspectBonus = 1 - Math.min(1, Math.abs(aspect - 0.695) / 0.28);
            const val = avgScore * 0.36 + avgSq * 0.16 + areaBonus * 0.24 + aspectBonus * 0.10 + ((wRatio + hRatio) * 0.5) * 0.08 + sCons * 0.06;
            if (val > bestVal) {
              bestVal = val;
              best = { tl, tr, br, bl, quadScore: val, aspect, areaRatio: area / frameArea };
            }
          }
        }
      }
    }
    return best;
  }

  function refineCornerCentroid(gray, iw, ih, cx, cy, s, inMean, ringMean) {
    const rad = Math.max(8, Math.round(s * 0.72));
    const thr = Math.min(160, inMean + (ringMean - inMean) * 0.52);
    let sx = 0, sy = 0, cnt = 0;
    const y0 = Math.max(0, Math.floor(cy - rad));
    const y1 = Math.min(ih - 1, Math.ceil(cy + rad));
    const x0 = Math.max(0, Math.floor(cx - rad));
    const x1 = Math.min(iw - 1, Math.ceil(cx + rad));
    for (let y = y0; y <= y1; y++) {
      const off = y * iw;
      for (let x = x0; x <= x1; x++) {
        if (gray[off + x] < thr) { sx += x; sy += y; cnt++; }
      }
    }
    if (cnt >= 10) return { x: sx / cnt, y: sy / cnt, size: s };
    return { x: cx, y: cy, size: s };
  }

  function measureSharpness(gray, w, h, quad) {
    // Fast gradient magnitude inside detected sheet area (higher = crisper focus)
    const x0 = Math.max(2, Math.floor(Math.min(quad.tl.x, quad.bl.x) + (quad.tr.x - quad.tl.x) * 0.12));
    const x1 = Math.min(w - 3, Math.floor(Math.max(quad.tr.x, quad.br.x) - (quad.tr.x - quad.tl.x) * 0.12));
    const y0 = Math.max(2, Math.floor(Math.min(quad.tl.y, quad.tr.y) + (quad.bl.y - quad.tl.y) * 0.12));
    const y1 = Math.min(h - 3, Math.floor(Math.max(quad.bl.y, quad.br.y) - (quad.bl.y - quad.tl.y) * 0.12));
    let sum = 0, cnt = 0;
    const step = Math.max(3, Math.floor((x1 - x0) / 36));
    for (let y = y0; y < y1; y += step) {
      const off = y * w;
      for (let x = x0; x < x1; x += step) {
        const gx = Math.abs(gray[off + x + 1] - gray[off + x - 1]);
        const gy = Math.abs(gray[off + w + x] - gray[off - w + x]);
        sum += gx + gy;
        cnt++;
      }
    }
    return cnt ? sum / cnt : 0;
  }

  // Reusable corner detector for BOTH real-time live camera overlay & full-res OMR scanning!
  function detectSheetCornersFromGray(graySrc, iw, ih, opts = {}) {
    // Use 640px working width/height for BOTH live & full-res so tiny landscape Azota markers stay >= 6px!
    const maxDim = opts.fast ? (iw > ih ? 640 : 520) : 640;
    const scale = Math.max(iw, ih) > maxDim ? maxDim / Math.max(iw, ih) : 1;
    const w = Math.max(80, Math.round(iw * scale));
    const h = Math.max(80, Math.round(ih * scale));

    let workGray = graySrc;
    if (scale < 1) {
      workGray = new Uint8Array(w * h);
      for (let y = 0; y < h; y++) {
        const sy = Math.min(ih - 1, (y / scale) | 0);
        const sOff = sy * iw;
        const dOff = y * w;
        for (let x = 0; x < w; x++) {
          workGray[dOff + x] = graySrc[sOff + Math.min(iw - 1, (x / scale) | 0)];
        }
      }
    }

    const sat = buildIntegral(workGray, w, h);
    const globalPaper = percentileGray(workGray, w, h, 0, 0, w, h, 0.88, 6);

    // Marker size relative to working image (handles portrait, landscape 16:9, zoomed-out & close-up, both templates!)
    const shortDim = Math.min(w, h);
    const baseSizes = opts.templateId === 'default'
      ? [Math.round(shortDim * 0.022), Math.round(shortDim * 0.030), Math.round(shortDim * 0.038), Math.round(shortDim * 0.048)]
      : opts.templateId === 'azota_001'
        ? [Math.round(shortDim * 0.013), Math.round(shortDim * 0.018), Math.round(shortDim * 0.023), Math.round(shortDim * 0.030)]
        : [Math.round(shortDim * 0.013), Math.round(shortDim * 0.019), Math.round(shortDim * 0.026), Math.round(shortDim * 0.035), Math.round(shortDim * 0.045)];
    const sizes = [...new Set(baseSizes.map(s => Math.max(5, Math.min(34, s))))];

    // Generous quadrant search regions so slightly zoomed-out / landscape-framed sheets NEVER miss corners!
    const cTL = findCornerCandidates(workGray, sat, w, h, { x0: 0, y0: 0, x1: 0.44, y1: 0.40 }, sizes, globalPaper, 5);
    const cTR = findCornerCandidates(workGray, sat, w, h, { x0: 0.56, y0: 0, x1: 1, y1: 0.40 }, sizes, globalPaper, 5);
    const cBR = findCornerCandidates(workGray, sat, w, h, { x0: 0.56, y0: 0.60, x1: 1, y1: 1 }, sizes, globalPaper, 5);
    const cBL = findCornerCandidates(workGray, sat, w, h, { x0: 0, y0: 0.60, x1: 0.44, y1: 1 }, sizes, globalPaper, 5);

    const best = pickBestQuad(cTL, cTR, cBR, cBL, w, h);
    const partialCorners = {
      tl: cTL[0] ? { x: cTL[0].x / scale, y: cTL[0].y / scale, score: cTL[0].score } : null,
      tr: cTR[0] ? { x: cTR[0].x / scale, y: cTR[0].y / scale, score: cTR[0].score } : null,
      br: cBR[0] ? { x: cBR[0].x / scale, y: cBR[0].y / scale, score: cBR[0].score } : null,
      bl: cBL[0] ? { x: cBL[0].x / scale, y: cBL[0].y / scale, score: cBL[0].score } : null
    };
    const foundCount = Object.values(partialCorners).filter(Boolean).length;

    if (!best) {
      return { foundCorners: false, foundCount, partialCorners, sharpness: 0, paperBright: globalPaper };
    }

    const inv = 1 / scale;
    const tl = refineCornerCentroid(graySrc, iw, ih, best.tl.x * inv, best.tl.y * inv, best.tl.s * inv, best.tl.inMean, best.tl.ringMean);
    const tr = refineCornerCentroid(graySrc, iw, ih, best.tr.x * inv, best.tr.y * inv, best.tr.s * inv, best.tr.inMean, best.tr.ringMean);
    const br = refineCornerCentroid(graySrc, iw, ih, best.br.x * inv, best.br.y * inv, best.br.s * inv, best.br.inMean, best.br.ringMean);
    const bl = refineCornerCentroid(graySrc, iw, ih, best.bl.x * inv, best.bl.y * inv, best.bl.s * inv, best.bl.inMean, best.bl.ringMean);
    const sharpness = measureSharpness(workGray, w, h, best);

    return {
      foundCorners: true,
      foundCount: 4,
      tl, tr, br, bl,
      partialCorners: { tl, tr, br, bl },
      quadScore: best.quadScore,
      aspect: best.aspect,
      areaRatio: best.areaRatio,
      sharpness,
      paperBright: globalPaper
    };
  }

  function detectSheetCorners(sourceCanvas, templateId = 'auto', opts = { fast: true }) {
    const iw = sourceCanvas.width;
    const ih = sourceCanvas.height;
    const sCtx = sourceCanvas.getContext('2d', { willReadFrequently: true });
    const sData = sCtx.getImageData(0, 0, iw, ih).data;
    const graySrc = new Uint8Array(iw * ih);
    for (let i = 0, p = 0; i < graySrc.length; i++, p += 4) {
      graySrc[i] = (sData[p] * 0.299 + sData[p + 1] * 0.587 + sData[p + 2] * 0.114) | 0;
    }
    return detectSheetCornersFromGray(graySrc, iw, ih, { ...opts, templateId });
  }

  function sampleBubbleDarkness(gray, iw, ih, cx, cy, rad) {
    const r = Math.max(4, rad * 0.68);
    const r2 = r * r;
    let sum = 0, cnt = 0;
    const y0 = Math.max(0, Math.floor(cy - r));
    const y1 = Math.min(ih - 1, Math.ceil(cy + r));
    const x0 = Math.max(0, Math.floor(cx - r));
    const x1 = Math.min(iw - 1, Math.ceil(cx + r));
    for (let y = y0; y <= y1; y++) {
      const dy = y - cy;
      for (let x = x0; x <= x1; x++) {
        const dx = x - cx;
        if (dx * dx + dy * dy <= r2) {
          sum += (255 - gray[y * iw + x]);
          cnt++;
        }
      }
    }
    return cnt ? sum / cnt : 0;
  }

  function scoreTemplateRingFit(grayW, tpl) {
    let total = 0, count = 0;
    for (const [cx, cy, r] of (tpl.probePoints || [])) {
      // Average darkness along the printed circle perimeter (radius r)
      let onSum = 0;
      for (let k = 0; k < 16; k++) {
        const ang = (2 * Math.PI * k) / 16;
        const ox = Math.round(cx + r * Math.cos(ang));
        const oy = Math.round(cy + r * Math.sin(ang));
        if (ox >= 0 && ox < W && oy >= 0 && oy < H) onSum += (255 - grayW[oy * W + ox]);
      }
      total += onSum / 16;
      count++;
    }
    return count ? total / count : 0;
  }

  // Relative column-baseline picker: works even under phone shadow gradients!
  function pickFilledIndex(scores, minAbs = 52, ratioGap = 1.25) {
    const sorted = scores.map((s, i) => ({ s, i })).sort((a, b) => b.s - a.s);
    const top = sorted[0];
    const second = sorted[1] || { s: 0 };
    // Median/lower baseline of this row/column removes uneven shadow offset!
    const baseline = sorted.length >= 4 ? sorted[sorted.length - 1].s : Math.min(second.s, 45);
    const effMin = Math.max(minAbs, baseline + 36);
    if (top.s < effMin) return { idx: -1, status: 'blank' };
    if (second.s >= effMin && (top.s - baseline) / Math.max(1, second.s - baseline) < ratioGap) {
      return { idx: top.i, status: 'double' };
    }
    return { idx: top.i, status: 'ok' };
  }

  function scanOMRCanvas(sourceCanvas, expectedCounts = { mcq: 40, tf: 8, short: 6 }, templateId = 'auto', preDetectedCorners = null) {
    const iw = sourceCanvas.width;
    const ih = sourceCanvas.height;
    const sCtx = sourceCanvas.getContext('2d', { willReadFrequently: true });
    const srcImg = sCtx.getImageData(0, 0, iw, ih);
    const sData = srcImg.data;
    const graySrc = new Uint8Array(iw * ih);
    for (let i = 0, p = 0; i < graySrc.length; i++, p += 4) {
      graySrc[i] = (sData[p] * 0.299 + sData[p + 1] * 0.587 + sData[p + 2] * 0.114) | 0;
    }

    // Use pre-detected corners if supplied (scaled to sourceCanvas), otherwise run multi-scale integral-image detector!
    let det = preDetectedCorners && preDetectedCorners.foundCorners
      ? preDetectedCorners
      : detectSheetCornersFromGray(graySrc, iw, ih, { fast: false, templateId });
    const foundCorners = Boolean(det && det.foundCorners);
    const { tl, tr, br, bl } = det || {};

    // Warp to canonical 1240 x 1754
    const warpCanvas = document.createElement('canvas');
    warpCanvas.width = W;
    warpCanvas.height = H;
    const wCtx = warpCanvas.getContext('2d');
    const dstImg = wCtx.createImageData(W, H);
    const dData = dstImg.data;
    const grayW = new Uint8Array(W * H);

    const srcQuad = foundCorners
      ? [[tl.x, tl.y], [tr.x, tr.y], [br.x, br.y], [bl.x, bl.y]]
      : [[iw * 0.045, ih * 0.032], [iw * 0.955, ih * 0.032], [iw * 0.955, ih * 0.968], [iw * 0.045, ih * 0.968]];
    const dstQuad = [
      [MARKERS.tl.x, MARKERS.tl.y],
      [MARKERS.tr.x, MARKERS.tr.y],
      [MARKERS.br.x, MARKERS.br.y],
      [MARKERS.bl.x, MARKERS.bl.y]
    ];
    const Hm = computeHomography(srcQuad, dstQuad);

    for (let y = 0; y < H; y++) {
      for (let x = 0; x < W; x++) {
        const denom = Hm[6] * x + Hm[7] * y + 1;
        const sx = ((Hm[0] * x + Hm[1] * y + Hm[2]) / denom) | 0;
        const sy = ((Hm[3] * x + Hm[4] * y + Hm[5]) / denom) | 0;
        const di = (y * W + x) * 4;
        if (sx >= 0 && sx < iw && sy >= 0 && sy < ih) {
          const si = (sy * iw + sx) * 4;
          dData[di] = sData[si]; dData[di + 1] = sData[si + 1]; dData[di + 2] = sData[si + 2]; dData[di + 3] = 255;
          grayW[y * W + x] = graySrc[sy * iw + sx];
        } else {
          dData[di] = 255; dData[di + 1] = 255; dData[di + 2] = 255; dData[di + 3] = 255;
          grayW[y * W + x] = 255;
        }
      }
    }
    wCtx.putImageData(dstImg, 0, 0);

    // Choose template (auto-detect or explicit)
    let tpl = TEMPLATES[templateId];
    if (!tpl) {
      let bestId = 'default', bestFit = -1;
      for (const [id, cand] of Object.entries(TEMPLATES)) {
        const fit = scoreTemplateRingFit(grayW, cand);
        if (fit > bestFit) { bestFit = fit; bestId = id; }
      }
      // Scale-invariant tie-breaker using marker width / detected sheet width!
      if (foundCorners) {
        const sheetW = (dist2D(tl, tr) + dist2D(bl, br)) * 0.5;
        const avgMarker = ((tl.size || 0) + (tr.size || 0) + (br.size || 0) + (bl.size || 0)) * 0.25;
        const mRatio = avgMarker / Math.max(sheetW, 1);
        const sAz = scoreTemplateRingFit(grayW, TEMPLATES.azota_001) + (Math.abs(mRatio - 0.022) < 0.006 ? 18 : 0);
        const sDf = scoreTemplateRingFit(grayW, TEMPLATES.default) + (Math.abs(mRatio - 0.039) < 0.007 ? 18 : 0);
        bestId = sAz >= sDf ? 'azota_001' : 'default';
      }
      tpl = TEMPLATES[bestId];
    }

    // Estimate paper baseline darkness (robust against uneven phone lighting)
    const sampleBlank = [];
    for (let y = 140; y < 520; y += 22) {
      for (let x = 200; x < 640; x += 60) sampleBlank.push(255 - grayW[y * W + x]);
    }
    sampleBlank.sort((a, b) => a - b);
    const baseDark = sampleBlank.length ? sampleBlank[Math.floor(sampleBlank.length * 0.35)] : 15;
    const minAbs = Math.max(55, baseDark + 45);

    const drawMark = (cx, cy, r, color) => {
      wCtx.beginPath();
      wCtx.arc(cx, cy, r + 2, 0, Math.PI * 2);
      wCtx.strokeStyle = color;
      wCtx.lineWidth = 3;
      wCtx.stroke();
    };

    const warnings = [];
    if (!foundCorners) warnings.push('Không nhận đủ 4 ô vuông đen ở góc — vui lòng kiểm tra lại ảnh chụp và đáp án.');

    // Read SBD
    let sbd = '';
    for (let c = 0; c < tpl.sbd.cols; c++) {
      const cx = tpl.sbd.x0 + c * tpl.sbd.dx;
      const scores = [];
      for (let d = 0; d <= 9; d++) scores.push(sampleBubbleDarkness(grayW, W, H, cx, tpl.sbd.y0 + d * tpl.sbd.dy, tpl.bubbleR));
      const p = pickFilledIndex(scores, minAbs, 1.32);
      if (p.idx >= 0) {
        sbd += String(p.idx);
        drawMark(cx, tpl.sbd.y0 + p.idx * tpl.sbd.dy, tpl.bubbleR, p.status === 'ok' ? '#157a50' : '#d97706');
      } else sbd += '?';
    }

    // Read Mã đề
    let code = '';
    for (let c = 0; c < tpl.code.cols; c++) {
      const cx = tpl.code.x0 + c * tpl.code.dx;
      const scores = [];
      for (let d = 0; d <= 9; d++) scores.push(sampleBubbleDarkness(grayW, W, H, cx, tpl.code.y0 + d * tpl.code.dy, tpl.bubbleR));
      const p = pickFilledIndex(scores, minAbs, 1.32);
      if (p.idx >= 0) {
        code += String(p.idx);
        drawMark(cx, tpl.code.y0 + p.idx * tpl.code.dy, tpl.bubbleR, p.status === 'ok' ? '#157a50' : '#d97706');
      } else code += '?';
    }

    // Read Phần I (MCQ)
    const mcq = {};
    const mcqMax = Math.min(40, expectedCounts.mcq || 40);
    for (const blk of tpl.mcq.blocks) {
      for (let ri = 0; ri < blk.count; ri++) {
        const qNum = blk.start + ri;
        if (qNum > mcqMax) break;
        const cy = blk.y0 + ri * blk.dy;
        const scores = [];
        for (let oi = 0; oi < 4; oi++) scores.push(sampleBubbleDarkness(grayW, W, H, blk.x0 + oi * blk.dx, cy, tpl.bubbleR));
        const p = pickFilledIndex(scores, minAbs, 1.32);
        if (p.status === 'ok') {
          mcq[qNum] = LETTERS[p.idx];
          drawMark(blk.x0 + p.idx * blk.dx, cy, tpl.bubbleR, '#157a50');
        } else if (p.status === 'double') {
          mcq[qNum] = '';
          warnings.push(`P1 Câu ${qNum}: tô trùng nhiều đáp án`);
          drawMark(blk.x0 + p.idx * blk.dx, cy, tpl.bubbleR, '#d97706');
        } else {
          mcq[qNum] = '';
        }
      }
    }

    // Read Phần II (Đúng / Sai)
    const tf = {};
    const tfMax = Math.min(tpl.tf.maxQ, expectedCounts.tf || 8);
    if (tpl.tfMode === 'paired4') {
      // Azota 001: 4 blocks, each block has 2 Qs side-by-side (Q1|Q2, Q3|Q4, Q5|Q6, Q7|Q8)
      for (let qi = 0; qi < tfMax; qi++) {
        const bi = Math.floor(qi / 2);
        const qOff = qi % 2;
        const xD = tpl.tf.blockX[bi] + (qOff * 2) * tpl.tf.dx;
        const xS = xD + tpl.tf.dx;
        const arr = [];
        for (let si = 0; si < 4; si++) {
          const cy = tpl.tf.y0 + si * tpl.tf.dy;
          const sD = sampleBubbleDarkness(grayW, W, H, xD, cy, tpl.bubbleR);
          const sS = sampleBubbleDarkness(grayW, W, H, xS, cy, tpl.bubbleR);
          const p = pickFilledIndex([sD, sS], minAbs, 1.25);
          if (p.status === 'ok') {
            arr.push(p.idx === 0 ? 'True' : 'False');
            drawMark(p.idx === 0 ? xD : xS, cy, tpl.bubbleR, '#157a50');
          } else if (p.status === 'double') {
            arr.push('');
            warnings.push(`P2 Câu ${qi + 1}${SUB_LETTERS[si]}: tô trùng Đ & S`);
            drawMark(xD, cy, tpl.bubbleR, '#d97706');
          } else {
            arr.push('');
          }
        }
        tf[qi + 1] = arr;
      }
    } else {
      for (let qi = 0; qi < tfMax; qi++) {
        const rr = Math.floor(qi / 4);
        const cc = qi % 4;
        const xBase = tpl.tf.colX[cc];
        const yBase = tpl.tf.rowY[rr];
        const arr = [];
        for (let si = 0; si < 4; si++) {
          const cy = yBase + (tpl.tf.yOffset || 16) + si * tpl.tf.dySub;
          const sD = sampleBubbleDarkness(grayW, W, H, xBase, cy, tpl.bubbleR);
          const sS = sampleBubbleDarkness(grayW, W, H, xBase + tpl.tf.dxDS, cy, tpl.bubbleR);
          const p = pickFilledIndex([sD, sS], minAbs, 1.25);
          if (p.status === 'ok') {
            arr.push(p.idx === 0 ? 'True' : 'False');
            drawMark(xBase + (p.idx === 0 ? 0 : tpl.tf.dxDS), cy, tpl.bubbleR, '#157a50');
          } else if (p.status === 'double') {
            arr.push('');
            warnings.push(`P2 Câu ${qi + 1}${SUB_LETTERS[si]}: tô trùng Đ & S`);
            drawMark(xBase, cy, tpl.bubbleR, '#d97706');
          } else {
            arr.push('');
          }
        }
        tf[qi + 1] = arr;
      }
    }

    // Read Phần III (Trả lời ngắn)
    const short = {};
    const shMax = Math.min(tpl.short.maxQ, expectedCounts.short || 6);
    const shR = tpl.shortBubbleR || 9.5;
    if (tpl.shortMode === 'staggered') {
      // Azota 001: '-' ONLY col 0, ',' ONLY col 1 & 2, '0'..'9' all 4 cols
      for (let qi = 0; qi < shMax; qi++) {
        const x0 = tpl.short.colX[qi];
        let val = '';
        for (let col = 0; col < 4; col++) {
          const cx = x0 + col * tpl.short.dx;
          const candidates = [];
          if (col === 0) candidates.push({ sym: '-', cy: tpl.short.yMinus });
          if (col === 1 || col === 2) candidates.push({ sym: ',', cy: tpl.short.yComma });
          for (let d = 0; d <= 9; d++) candidates.push({ sym: String(d), cy: tpl.short.yZero + d * tpl.short.dy });
          const scores = candidates.map(c => sampleBubbleDarkness(grayW, W, H, cx, c.cy, shR));
          const p = pickFilledIndex(scores, minAbs, 1.30);
          if (p.status === 'ok') {
            const hit = candidates[p.idx];
            val += hit.sym;
            drawMark(cx, hit.cy, shR, '#157a50');
          }
        }
        short[qi + 1] = val.replace(',', '.');
      }
    } else {
      for (let qi = 0; qi < shMax; qi++) {
        const x0 = tpl.short.colX[qi];
        let val = '';
        for (let col = 0; col < 4; col++) {
          const cx = x0 + col * tpl.short.dx;
          const scores = tpl.short.symbols.map((_, si) =>
            sampleBubbleDarkness(grayW, W, H, cx, tpl.short.y0 + si * tpl.short.dy, shR)
          );
          const p = pickFilledIndex(scores, minAbs, 1.28);
          if (p.status === 'ok') {
            val += tpl.short.symbols[p.idx];
            drawMark(cx, tpl.short.y0 + p.idx * tpl.short.dy, shR, '#157a50');
          }
        }
        short[qi + 1] = val.replace(',', '.');
      }
    }

    const previewUrl = warpCanvas.toDataURL('image/jpeg', 0.65);
    return {
      sbd: sbd.replace(/\?/g, ''),
      code: code.replace(/\?/g, ''),
      mcq,
      tf,
      short,
      foundCorners,
      templateId: tpl.id,
      templateName: tpl.shortName,
      warnings,
      previewUrl
    };
  }

  // ---------- 5. Student Roster Parser (.xlsx / .csv) ----------
  async function parseRosterFile(file) {
    if (!global.XLSX) throw new Error('Chưa tải được thư viện SheetJS (XLSX).');
    const buf = await file.arrayBuffer();
    const wb = global.XLSX.read(buf, { type: 'array' });
    const ws = wb.Sheets[wb.SheetNames[0]];
    const rows = global.XLSX.utils.sheet_to_json(ws, { header: 1, raw: false, defval: '' });
    let headerIdx = 0, sbdCol = -1, nameCol = -1, classCol = -1;
    for (let r = 0; r < Math.min(rows.length, 10); r++) {
      const row = (rows[r] || []).map(x => String(x || '').trim().toLowerCase());
      const si = row.findIndex(c => /sbd|số\s*báo\s*danh|so\s*bao\s*danh|mã\s*hs/.test(c));
      if (si >= 0) {
        headerIdx = r;
        sbdCol = si;
        nameCol = row.findIndex(c => /họ\s*(?:và\s*)?tên|tên\s*học\s*sinh|name|ho\s*ten/.test(c));
        classCol = row.findIndex(c => /^lớp$|^lop$|class/.test(c));
        break;
      }
    }
    if (sbdCol < 0) throw new Error('Không tìm thấy cột "SBD" (Số báo danh) trong danh sách học sinh.');
    const students = {};
    let count = 0;
    for (let r = headerIdx + 1; r < rows.length; r++) {
      const row = rows[r] || [];
      const rawSbd = String(row[sbdCol] || '').trim().replace(/\s+/g, '');
      if (!rawSbd) continue;
      const normKey = rawSbd.replace(/^0+/, '') || '0';
      students[normKey] = {
        sbd: rawSbd,
        name: nameCol >= 0 ? String(row[nameCol] || '').trim() : '',
        className: classCol >= 0 ? String(row[classCol] || '').trim() : ''
      };
      count++;
    }
    return { students, count };
  }

  function matchStudentBySbd(roster, sbd) {
    const raw = String(sbd || '').trim().replace(/\s+/g, '');
    if (!raw || !roster) return null;
    return roster[raw.replace(/^0+/, '') || '0'] || null;
  }

  // ---------- 6. Grade Scans & Compute Psychometric Item Analysis (P, D — Kelley 27%) ----------
  function checkShortMatch(userVal, correctRaw) {
    const u = String(userVal || '').trim().replace(/,/g, '.');
    if (!u) return false;
    const accepted = String(correctRaw || '').split(/[|;]/).map(x => x.trim().replace(/,/g, '.')).filter(Boolean);
    const un = /^[+-]?\d+(\.\d+)?$/.test(u) ? Number(u) : null;
    for (const acc of accepted) {
      const an = /^[+-]?\d+(\.\d+)?$/.test(acc) ? Number(acc) : null;
      if (un !== null && an !== null && Math.abs(un - an) <= 1e-6) return true;
      if (u.toLowerCase() === acc.toLowerCase()) return true;
    }
    return false;
  }

  function gradeAndAnalyze(variantSet, scannedList, roster = {}, criteria = {}) {
    const pMin = criteria.pMin != null ? Number(criteria.pMin) : 0.20;
    const pMax = criteria.pMax != null ? Number(criteria.pMax) : 0.85;
    const dMin = criteria.dMin != null ? Number(criteria.dMin) : 0.20;

    const varByCode = new Map((variantSet.variants || []).map(v => [String(v.code), v]));
    const origSource = Array.isArray(variantSet.origQuestions) && variantSet.origQuestions.length
      ? variantSet.origQuestions
      : (variantSet.origMeta || []);
    const origMcq = origSource.filter(q => q.type === 'mcq');
    const origTf = origSource.filter(q => q.type === 'group-tf');
    const origSh = origSource.filter(q => q.type === 'short');

    const studentResults = scannedList.map((sc, si) => {
      const v = varByCode.get(String(sc.code || '').trim());
      const stInfo = matchStudentBySbd(roster, sc.sbd);
      const warns = [...(sc.warnings || [])];
      if (!stInfo && sc.sbd) warns.push('SBD không có trong danh sách');
      if (!v) {
        warns.push(`Không khớp Mã đề "${sc.code || '?'}"`);
        return {
          idx: si + 1, sbd: sc.sbd || '', name: stInfo?.name || '', className: stInfo?.className || '',
          code: sc.code || '', scoreP1: 0, scoreP2: 0, scoreP3: 0, totalScore: 0,
          origScores: {}, warnings: warns, raw: sc
        };
      }

      let s1 = 0, s2 = 0, s3 = 0;
      const origScores = {};

      const mcqMap = v.map?.mcq || [];
      mcqMap.forEach((m, i) => {
        const qNum = i + 1;
        const pts = m.points != null ? Number(m.points) : (Number(v.questions?.[i]?.points) || 0.25);
        const ok = sc.mcq[qNum] && v.key?.mcq?.[qNum] && String(sc.mcq[qNum]).toUpperCase() === String(v.key.mcq[qNum]).toUpperCase();
        if (ok) s1 += pts;
        origScores[m.origQId] = ok ? 1 : 0;
      });

      const tfBaseIdx = mcqMap.length;
      const tfMap = v.map?.tf || [];
      tfMap.forEach((m, i) => {
        const qNum = i + 1;
        const pts = m.points != null ? Number(m.points) : (Number(v.questions?.[tfBaseIdx + i]?.points) || 1.0);
        const ansArr = v.key?.tf?.[qNum] || [];
        const userArr = sc.tf[qNum] || [];
        let right = 0;
        for (let k = 0; k < ansArr.length; k++) {
          if (userArr[k] && userArr[k] === ansArr[k]) right++;
        }
        const ratio = TF_SCALE[right] != null ? TF_SCALE[right] : (ansArr.length ? right / ansArr.length : 0);
        s2 += ratio * pts;
        origScores[m.origQId] = ratio;
      });

      const shBaseIdx = mcqMap.length + tfMap.length;
      const shMap = v.map?.short || [];
      shMap.forEach((m, i) => {
        const qNum = i + 1;
        const pts = m.points != null ? Number(m.points) : (Number(v.questions?.[shBaseIdx + i]?.points) || 0.25);
        const ok = checkShortMatch(sc.short[qNum], v.key?.short?.[qNum]);
        if (ok) s3 += pts;
        origScores[m.origQId] = ok ? 1 : 0;
      });

      const total = Math.round((s1 + s2 + s3) * 100) / 100;
      return {
        idx: si + 1,
        sbd: stInfo?.sbd || sc.sbd || '',
        name: stInfo?.name || '',
        className: stInfo?.className || '',
        code: v.code,
        scoreP1: Math.round(s1 * 100) / 100,
        scoreP2: Math.round(s2 * 100) / 100,
        scoreP3: Math.round(s3 * 100) / 100,
        totalScore: total,
        origScores,
        warnings: warns,
        raw: sc
      };
    });

    const gradedOnly = studentResults.filter(r => varByCode.has(String(r.code)));
    const N = gradedOnly.length;
    const sortedByScore = [...gradedOnly].sort((a, b) => b.totalScore - a.totalScore);
    const kGroup = N >= 2 ? Math.max(1, Math.round(N * 0.27)) : 0;
    const upper = sortedByScore.slice(0, kGroup);
    const lower = sortedByScore.slice(N - kGroup);

    const allOrig = [
      ...origMcq.map((q, i) => ({ q, part: 'Phần I', partNum: i + 1 })),
      ...origTf.map((q, i) => ({ q, part: 'Phần II', partNum: i + 1 })),
      ...origSh.map((q, i) => ({ q, part: 'Phần III', partNum: i + 1 }))
    ];

    const itemStats = allOrig.map(({ q, part, partNum }) => {
      let sum = 0, fullRight = 0;
      for (const r of gradedOnly) {
        const val = r.origScores[q.id] || 0;
        sum += val;
        if (val >= 0.999) fullRight++;
      }
      const P = N ? Math.round((sum / N) * 1000) / 1000 : 0;
      const pHigh = kGroup ? upper.reduce((a, r) => a + (r.origScores[q.id] || 0), 0) / kGroup : 0;
      const pLow = kGroup ? lower.reduce((a, r) => a + (r.origScores[q.id] || 0), 0) / kGroup : 0;
      const D = kGroup ? Math.round((pHigh - pLow) * 1000) / 1000 : 0;

      const diffLabel = P > 0.85 ? 'Rất dễ' : P >= 0.70 ? 'Dễ' : P >= 0.30 ? 'Trung bình' : P >= 0.20 ? 'Khó' : 'Rất khó';
      const discLabel = D >= 0.40 ? 'Rất tốt' : D >= 0.30 ? 'Tốt' : D >= 0.20 ? 'Đạt' : D >= 0 ? 'Kém' : 'Âm (nghi sai đề/đáp án)';

      const reasons = [];
      if (N < 3) reasons.push('Cỡ mẫu nhỏ (cần ≥3 HS)');
      else {
        if (P < pMin) reasons.push(`Quá khó (P=${P} < ${pMin})`);
        if (P > pMax) reasons.push(`Quá dễ (P=${P} > ${pMax})`);
        if (D < 0) reasons.push('D âm — kiểm tra lại đáp án!');
        else if (D < dMin) reasons.push(`Phân biệt kém (D=${D} < ${dMin})`);
      }
      const verdict = N < 3 ? 'Tham khảo' : (reasons.length === 0 ? 'Đạt' : 'Không đạt');

      return {
        origQId: q.id,
        part,
        partNum,
        type: q.type,
        level: q.level || '',
        snippet: String(q.snippet || q.text || '').replace(/\s+/g, ' ').slice(0, 72),
        fullRight,
        wrongOrBlank: N - fullRight,
        P,
        D,
        diffLabel,
        discLabel,
        verdict,
        reason: reasons.length ? reasons.join('; ') : 'Đạt yêu cầu'
      };
    });

    const scores = gradedOnly.map(r => r.totalScore).sort((a, b) => a - b);
    const mean = N ? scores.reduce((a, b) => a + b, 0) / N : 0;
    const median = N ? (N % 2 ? scores[(N - 1) / 2] : (scores[N / 2 - 1] + scores[N / 2]) / 2) : 0;
    const summary = {
      totalScanned: scannedList.length,
      gradedCount: N,
      mean: Math.round(mean * 100) / 100,
      median: Math.round(median * 100) / 100,
      max: N ? scores[N - 1] : 0,
      min: N ? scores[0] : 0,
      pass5: N ? Math.round((scores.filter(s => s >= 5).length / N) * 1000) / 10 : 0,
      good8: N ? Math.round((scores.filter(s => s >= 8).length / N) * 1000) / 10 : 0,
      kGroup,
      passedItems: itemStats.filter(it => it.verdict === 'Đạt').length,
      totalItems: itemStats.length,
      criteria: { pMin, pMax, dMin }
    };

    return { studentResults, itemStats, summary };
  }

  function exportGradingExcel(variantSet, analysis, filename = 'KetQua_ChamThi_PD.xlsx') {
    if (!global.XLSX) throw new Error('Chưa tải được thư viện SheetJS (XLSX).');
    const wb = global.XLSX.utils.book_new();

    const s1Rows = analysis.studentResults.map(r => ({
      'STT': r.idx,
      'SBD': r.sbd,
      'Họ và tên': r.name,
      'Lớp': r.className,
      'Mã đề': r.code,
      'Điểm P.I': r.scoreP1,
      'Điểm P.II': r.scoreP2,
      'Điểm P.III': r.scoreP3,
      'Tổng điểm': r.totalScore,
      'Xếp loại': r.totalScore >= 8 ? 'Giỏi' : r.totalScore >= 6.5 ? 'Khá' : r.totalScore >= 5 ? 'Trung bình' : 'Yếu',
      'Cảnh báo': r.warnings.join('; ')
    }));
    global.XLSX.utils.book_append_sheet(wb, global.XLSX.utils.json_to_sheet(s1Rows), 'KetQuaHocSinh');

    const s2Rows = analysis.itemStats.map(it => ({
      'Phần': it.part,
      'Câu (đề gốc)': `Câu ${it.partNum}`,
      'Loại câu': it.type,
      'Mức độ': it.level,
      'Nội dung tóm tắt': it.snippet,
      'Số HS đúng đủ': it.fullRight,
      'Số HS sai/trống': it.wrongOrBlank,
      'Chỉ số P (Độ khó)': it.P,
      'Phân loại P': it.diffLabel,
      'Chỉ số D (Phân biệt)': it.D,
      'Phân loại D': it.discLabel,
      'Đánh giá': it.verdict,
      'Nhận xét / Gợi ý': it.reason
    }));
    global.XLSX.utils.book_append_sheet(wb, global.XLSX.utils.json_to_sheet(s2Rows), 'ThongKe_P_D');

    const sm = analysis.summary;
    const ws3 = global.XLSX.utils.aoa_to_sheet([
      ['BÁO CÁO TỔNG QUAN CHẤM THI & PHÂN TÍCH CÂU HỎI'],
      ['Đề thi gốc', variantSet.baseTitle],
      ['Môn học', variantSet.subject],
      ['Các mã đề', (variantSet.variants || []).map(v => v.code).join(', ')],
      ['Tổng phiếu đã quét', sm.totalScanned],
      ['Số bài chấm hợp lệ', sm.gradedCount],
      ['Cỡ nhóm cao / thấp (27%)', sm.kGroup],
      ['Điểm trung bình', sm.mean],
      ['Điểm trung vị', sm.median],
      ['Điểm cao nhất', sm.max],
      ['Điểm thấp nhất', sm.min],
      ['Tỉ lệ đạt (≥ 5.0)', sm.pass5 + '%'],
      ['Tỉ lệ giỏi (≥ 8.0)', sm.good8 + '%'],
      ['Tiêu chí Đạt', `${sm.criteria.pMin} ≤ P ≤ ${sm.criteria.pMax} và D ≥ ${sm.criteria.dMin}`],
      ['Số câu đạt tiêu chí', `${sm.passedItems} / ${sm.totalItems}`]
    ]);
    global.XLSX.utils.book_append_sheet(wb, ws3, 'TongQuan');

    global.XLSX.writeFile(wb, filename);
  }

  function downloadAnswerKeyTemplateExcel(filename = 'Mau_DapAn_4MaDe.xlsx') {
    if (!global.XLSX) throw new Error('Chưa tải được thư viện SheetJS (XLSX).');
    const wb = global.XLSX.utils.book_new();
    const rows = [
      ['Phần', 'Câu', 'Mã 101', 'Mã 102', 'Mã 103', 'Mã 104'],
      ['P.I', 1, 'C', 'A', 'B', 'D'],
      ['P.I', 2, 'C', 'B', 'D', 'A'],
      ['P.I', 3, 'C', 'D', 'A', 'B'],
      ['P.I', 4, 'C', 'A', 'C', 'D'],
      ['P.I', 5, 'C', 'B', 'A', 'C'],
      ['P.I', 6, 'A', 'C', 'B', 'D'],
      ['P.I', 7, 'C', 'D', 'A', 'B'],
      ['P.I', 8, 'A', 'B', 'D', 'C'],
      ['P.I', 9, 'D', 'A', 'C', 'B'],
      ['P.I', 10, 'A', 'C', 'B', 'D'],
      ['P.I', 11, 'C', 'D', 'A', 'B'],
      ['P.I', 12, 'B', 'A', 'D', 'C'],
      ['P.I', 13, 'C', 'B', 'A', 'D'],
      ['P.I', 14, 'D', 'C', 'B', 'A'],
      ['P.I', 15, 'D', 'A', 'C', 'B'],
      ['P.I', 16, 'D', 'B', 'A', 'C'],
      ['P.I', 17, 'D', 'C', 'D', 'A'],
      ['P.I', 18, 'B', 'D', 'A', 'C'],
      ['P.II', 1, 'ĐĐSĐ', 'ĐSĐĐ', 'SĐĐĐ', 'ĐĐĐS'],
      ['P.II', 2, 'ĐĐĐS', 'SĐĐĐ', 'ĐĐSĐ', 'ĐSĐĐ'],
      ['P.II', 3, 'ĐSĐĐ', 'ĐĐSĐ', 'ĐĐĐS', 'SĐĐĐ'],
      ['P.II', 4, 'ĐĐSS', 'SĐSĐ', 'ĐSĐS', 'SSĐĐ'],
      ['P.III', 1, '0,5', '1,2', '2,5', '0,8'],
      ['P.III', 2, '0,2', '-1,5', '0,4', '3,6'],
      ['P.III', 3, '273', '300', '298', '310'],
      ['P.III', 4, '202', '125', '45', '80'],
      ['P.III', 5, '6720', '4200', '1500', '3600'],
      ['P.III', 6, '14', '20', '12', '18']
    ];
    const ws = global.XLSX.utils.aoa_to_sheet(rows);
    ws['!cols'] = [{ wch: 8 }, { wch: 6 }, { wch: 10 }, { wch: 10 }, { wch: 10 }, { wch: 10 }];
    global.XLSX.utils.book_append_sheet(wb, ws, 'DapAn4MaDe');

    const guide = global.XLSX.utils.aoa_to_sheet([
      ['HƯỚNG DẪN ĐIỀN FILE ĐÁP ÁN MẪU (CHẤM NHANH OMR)'],
      ['1. Giữ nguyên cấu trúc sheet đầu tiên (DapAn4MaDe): dòng 1 là tiêu đề.'],
      ['2. Cột A (Phần): ghi P.I, P.II hoặc P.III.'],
      ['3. Cột B (Câu): ghi số thứ tự câu (1, 2, 3...). Có thể thêm hoặc xóa dòng tùy số câu của đề.'],
      ['4. Từ cột C trở đi: mỗi cột là 1 mã đề. Tiêu đề PHẢI chứa mã đề 2–5 chữ số (VD: Mã 001, Mã 101, Mã 102...).'],
      ['5. Cách điền đáp án:'],
      ['   - Phần I (MCQ): ghi A, B, C hoặc D.'],
      ['   - Phần II (Đúng/Sai): ghi 4 chữ Đ hoặc S theo thứ tự a, b, c, d (VD: ĐĐSĐ).'],
      ['   - Phần III (Trả lời ngắn): ghi số (chấp nhận cả dấu phẩy "," và dấu chấm ".").'],
      ['6. Thang điểm mặc định: P.I = 0.25đ/câu • P.II = 1.0đ/câu (0,1 / 0,25 / 0,5 / 1,0) • P.III = 0.25đ/câu.']
    ]);
    guide['!cols'] = [{ wch: 92 }];
    global.XLSX.utils.book_append_sheet(wb, guide, 'HuongDan');
    global.XLSX.writeFile(wb, filename);
  }

  function downloadRosterTemplateExcel(filename = 'Mau_DanhSachHS.xlsx') {
    if (!global.XLSX) throw new Error('Chưa tải được thư viện SheetJS (XLSX).');
    const wb = global.XLSX.utils.book_new();
    const rows = [
      ['SBD', 'Họ và tên', 'Lớp'],
      ['332574', 'Nguyễn Văn An', '12A1'],
      ['332575', 'Trần Thị Bình', '12A1'],
      ['332576', 'Lê Minh Châu', '12A2'],
      ['000101', 'Phạm Quốc Dũng', '12A2']
    ];
    const ws = global.XLSX.utils.aoa_to_sheet(rows);
    ws['!cols'] = [{ wch: 14 }, { wch: 28 }, { wch: 10 }];
    // Format SBD column as text so Excel keeps leading zeros (e.g. 000101)
    for (let r = 1; r < rows.length; r++) {
      const ref = global.XLSX.utils.encode_cell({ r, c: 0 });
      if (ws[ref]) { ws[ref].t = 's'; ws[ref].z = '@'; }
    }
    global.XLSX.utils.book_append_sheet(wb, ws, 'DanhSachHS');

    const guide = global.XLSX.utils.aoa_to_sheet([
      ['HƯỚNG DẪN ĐIỀN DANH SÁCH HỌC SINH'],
      ['1. Bắt buộc phải có cột "SBD" (Số báo danh).'],
      ['2. Hai cột "Họ và tên" và "Lớp" là tùy chọn nhưng nên điền để bảng điểm đẹp và dễ kiểm tra.'],
      ['3. Nên định dạng cột SBD kiểu Text để Excel không làm mất số 0 đứng đầu (khi chấm app tự bỏ số 0 đầu để khớp).'],
      ['4. Thay thế các dòng ví dụ bằng danh sách lớp của bạn rồi lưu lại (.xlsx).']
    ]);
    guide['!cols'] = [{ wch: 92 }];
    global.XLSX.utils.book_append_sheet(wb, guide, 'HuongDan');
    global.XLSX.writeFile(wb, filename);
  }

  global.OMREngine = {
    LAYOUT,
    MARKERS,
    TEMPLATES,
    getTemplateList,
    generateVariants,
    buildAnswerKeyPack,
    normalizeLoadedGradingSet,
    exportAnswerKeyExcel,
    parseAnswerKeyExcel,
    downloadAnswerKeyTemplateExcel,
    downloadRosterTemplateExcel,
    generateVariantsBookletHTML,
    generateOMRSheetHTML,
    detectSheetCorners,
    scanOMRCanvas,
    parseRosterFile,
    matchStudentBySbd,
    gradeAndAnalyze,
    exportGradingExcel
  };
})(window);
