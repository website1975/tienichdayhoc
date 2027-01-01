/**
 * Surgical OpenXML (.docx) Shuffler Engine (GDPT 2018)
 * 100% Client-Side in Browser Memory — ZERO uploads, ZERO server storage!
 *
 * Preserves EXACT original Word formatting, fonts, spacing, borders, tables,
 * embedded images (<w:drawing>), native Word Equations (<m:oMath>),
 * AND MathType OLE objects (<w:object> / <o:OLEObject>) by cloning & reordering
 * the original <w:p> / <w:tbl> XML nodes directly inside word/document.xml!
 */
(function (global) {
  'use strict';

  const W_NS = 'http://schemas.openxmlformats.org/wordprocessingml/2006/main';
  const LETTERS = ['A', 'B', 'C', 'D'];
  const SUB_LETTERS = ['a', 'b', 'c', 'd'];

  function localName(node) {
    return node ? (node.localName || String(node.nodeName || '').replace(/^.*:/, '')) : '';
  }

  function childEls(node, targetLocal) {
    const out = [];
    if (!node || !node.childNodes) return out;
    for (let i = 0; i < node.childNodes.length; i++) {
      const c = node.childNodes[i];
      if (c.nodeType === 1 && (!targetLocal || localName(c) === targetLocal)) out.push(c);
    }
    return out;
  }

  function firstChildEl(node, targetLocal) {
    if (!node || !node.childNodes) return null;
    for (let i = 0; i < node.childNodes.length; i++) {
      const c = node.childNodes[i];
      if (c.nodeType === 1 && localName(c) === targetLocal) return c;
    }
    return null;
  }

  function getAttrVal(el, name = 'val') {
    if (!el || !el.attributes) return '';
    for (let i = 0; i < el.attributes.length; i++) {
      const a = el.attributes[i];
      const ln = a.localName || String(a.name || '').replace(/^.*:/, '');
      if (ln === name) return a.value;
    }
    return '';
  }

  function isRedHex(hex) {
    const h = String(hex || '').replace('#', '').trim();
    if (!/^[0-9a-fA-F]{6}$/.test(h)) return false;
    const r = parseInt(h.slice(0, 2), 16);
    const g = parseInt(h.slice(2, 4), 16);
    const b = parseInt(h.slice(4, 6), 16);
    return r >= 150 && g <= 95 && b <= 95;
  }

  function isRunHighlightedAnswer(rNode) {
    const rPr = firstChildEl(rNode, 'rPr');
    if (!rPr) return false;
    const u = firstChildEl(rPr, 'u');
    const hasU = u && getAttrVal(u, 'val') !== 'none' && getAttrVal(u, 'val') !== '';
    const uSimple = u && !u.attributes.length;
    const c = firstChildEl(rPr, 'color');
    const isRed = c && isRedHex(getAttrVal(c, 'val'));
    return Boolean(hasU || uSimple || isRed);
  }

  function getTextFromNode(node) {
    if (!node) return '';
    if (node.nodeType === 3) return node.nodeValue || '';
    if (node.nodeType !== 1) return '';
    const ln = localName(node);
    if (ln === 'tab') return '\t';
    if (ln === 'br' || ln === 'cr') return '\n';
    if (ln === 'rPr' || ln === 'pPr' || ln === 'tblPr' || ln === 'tblGrid' || ln === 'tcPr') return '';
    let out = '';
    for (let i = 0; i < node.childNodes.length; i++) out += getTextFromNode(node.childNodes[i]);
    return out;
  }

  // Strip underline & red answer color from label run (optionally all runs in an option block)
  function stripAnswerHighlightFromRun(rNode, stripRed = true, stripUnderline = true) {
    const rPr = firstChildEl(rNode, 'rPr');
    if (!rPr) return;
    if (stripUnderline) {
      const u = firstChildEl(rPr, 'u');
      if (u && getAttrVal(u, 'val') !== 'none') rPr.removeChild(u);
    }
    if (stripRed) {
      const c = firstChildEl(rPr, 'color');
      if (c && isRedHex(getAttrVal(c, 'val'))) rPr.removeChild(c);
    }
  }

  function stripHighlightDeep(node, stripRed = true, stripUnderline = true) {
    if (!node || node.nodeType !== 1) return;
    if (localName(node) === 'r') stripAnswerHighlightFromRun(node, stripRed, stripUnderline);
    for (let i = 0; i < node.childNodes.length; i++) {
      if (node.childNodes[i].nodeType === 1) stripHighlightDeep(node.childNodes[i], stripRed, stripUnderline);
    }
  }

  function collectFirstLabelInfo(node, pattern) {
    // Returns { run, textNode, match, isHighlighted, fullText }
    const runs = [];
    const walk = (n) => {
      if (!n || n.nodeType !== 1) return;
      if (localName(n) === 'r') { runs.push(n); return; }
      for (let i = 0; i < n.childNodes.length; i++) walk(n.childNodes[i]);
    };
    walk(node);

    let acc = '';
    const spans = [];
    for (const r of runs) {
      const ts = childEls(r, 't');
      for (const t of ts) {
        const txt = t.textContent || '';
        spans.push({ r, t, start: acc.length, end: acc.length + txt.length, txt });
        acc += txt;
      }
      if (firstChildEl(r, 'tab')) {
        spans.push({ r, t: null, start: acc.length, end: acc.length + 1, txt: '\t' });
        acc += '\t';
      }
      if (acc.length > 30) break;
    }

    const m = acc.match(pattern);
    if (!m) return null;
    const matchStart = m.index + (m[0].length - m[0].trimStart().length);
    const matchEnd = m.index + m[0].length;
    let isHighlighted = false;
    const hitSpans = [];
    for (const sp of spans) {
      if (sp.end > matchStart && sp.start < matchEnd) {
        hitSpans.push(sp);
        if (isRunHighlightedAnswer(sp.r)) isHighlighted = true;
      }
    }
    return { match: m, matchStart, matchEnd, spans: hitSpans, isHighlighted, acc };
  }

  // Replace leading label (e.g., "Câu 1." -> "Câu 5.", "A." -> "C.", "a)" -> "b)") in-place while keeping ALL MathType/OMML/images!
  function replaceLeadingLabelInNode(node, pattern, replacementFn) {
    const info = collectFirstLabelInfo(node, pattern);
    if (!info || !info.spans.length) return false;
    const newLabel = replacementFn(...info.match);
    // Find first text span covering the label
    const first = info.spans.find(sp => sp.t);
    if (!first) return false;
    const localStart = Math.max(0, info.matchStart - first.start);
    const localEnd = Math.min(first.txt.length, info.matchEnd - first.start);
    first.t.textContent = first.txt.slice(0, localStart) + newLabel + first.txt.slice(localEnd);
    first.t.setAttribute('xml:space', 'preserve');

    // Clear remainder of the matched label if it spanned multiple runs (e.g., "A" in run1, "." in run2)
    for (const sp of info.spans) {
      if (sp === first || !sp.t) continue;
      const rs = Math.max(0, info.matchStart - sp.start);
      const re = Math.min(sp.txt.length, info.matchEnd - sp.start);
      if (re > rs) {
        sp.t.textContent = sp.txt.slice(0, rs) + sp.txt.slice(re);
        if (/^\s|\s$/.test(sp.t.textContent)) sp.t.setAttribute('xml:space', 'preserve');
      }
    }
    return true;
  }

  function hasMultipleMcqOptionsInline(pNode) {
    const txt = getTextFromNode(pNode).replace(/\u00a0/g, ' ');
    const matches = txt.match(/(?:^|\s{2,}|\t)([A-D])\s*[.)]/g) || [];
    return matches.length >= 2;
  }

  function cloneInto(targetDoc, node) {
    if (!node) return null;
    return targetDoc.importNode ? targetDoc.importNode(node, true) : node.cloneNode(true);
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

  function createDocxParagraphXml(doc, text, opts = {}) {
    const p = doc.createElementNS(W_NS, 'w:p');
    const pPr = doc.createElementNS(W_NS, 'w:pPr');
    if (opts.align) {
      const jc = doc.createElementNS(W_NS, 'w:jc');
      jc.setAttributeNS(W_NS, 'w:val', opts.align);
      pPr.appendChild(jc);
    }
    const sp = doc.createElementNS(W_NS, 'w:spacing');
    sp.setAttributeNS(W_NS, 'w:before', String(opts.spaceBefore != null ? opts.spaceBefore : 40));
    sp.setAttributeNS(W_NS, 'w:after', String(opts.spaceAfter != null ? opts.spaceAfter : 60));
    pPr.appendChild(sp);
    if (opts.borderBottom) {
      const pBdr = doc.createElementNS(W_NS, 'w:pBdr');
      const bot = doc.createElementNS(W_NS, 'w:bottom');
      bot.setAttributeNS(W_NS, 'w:val', 'single');
      bot.setAttributeNS(W_NS, 'w:sz', '8');
      bot.setAttributeNS(W_NS, 'w:space', '4');
      bot.setAttributeNS(W_NS, 'w:color', '1E4D7B');
      pBdr.appendChild(bot);
      pPr.appendChild(pBdr);
    }
    p.appendChild(pPr);

    const r = doc.createElementNS(W_NS, 'w:r');
    const rPr = doc.createElementNS(W_NS, 'w:rPr');
    const rf = doc.createElementNS(W_NS, 'w:rFonts');
    rf.setAttributeNS(W_NS, 'w:ascii', 'Times New Roman');
    rf.setAttributeNS(W_NS, 'w:hAnsi', 'Times New Roman');
    rf.setAttributeNS(W_NS, 'w:cs', 'Times New Roman');
    rPr.appendChild(rf);
    const sz = Math.round((opts.size || 12) * 2);
    const szEl = doc.createElementNS(W_NS, 'w:sz');
    szEl.setAttributeNS(W_NS, 'w:val', String(sz));
    rPr.appendChild(szEl);
    const szCs = doc.createElementNS(W_NS, 'w:szCs');
    szCs.setAttributeNS(W_NS, 'w:val', String(sz));
    rPr.appendChild(szCs);
    if (opts.bold) rPr.appendChild(doc.createElementNS(W_NS, 'w:b'));
    if (opts.italic) rPr.appendChild(doc.createElementNS(W_NS, 'w:i'));
    if (opts.color) {
      const col = doc.createElementNS(W_NS, 'w:color');
      col.setAttributeNS(W_NS, 'w:val', opts.color);
      rPr.appendChild(col);
    }
    r.appendChild(rPr);

    if (opts.pageBreak) {
      const br = doc.createElementNS(W_NS, 'w:br');
      br.setAttributeNS(W_NS, 'w:type', 'page');
      r.appendChild(br);
    } else {
      const t = doc.createElementNS(W_NS, 'w:t');
      t.setAttribute('xml:space', 'preserve');
      t.textContent = text;
      r.appendChild(t);
    }
    p.appendChild(r);
    return p;
  }

  function buildKeyTablesForVariant(doc, variant) {
    const tables = [];
    const makeTbl = (rows, colWidths, headerFill = 'EEF3F8') => {
      const tbl = doc.createElementNS(W_NS, 'w:tbl');
      const tblPr = doc.createElementNS(W_NS, 'w:tblPr');
      const tblW = doc.createElementNS(W_NS, 'w:tblW');
      const totalW = colWidths.reduce((a, b) => a + b, 0);
      tblW.setAttributeNS(W_NS, 'w:w', String(totalW));
      tblW.setAttributeNS(W_NS, 'w:type', 'dxa');
      tblPr.appendChild(tblW);
      const borders = doc.createElementNS(W_NS, 'w:tblBorders');
      ['top', 'left', 'bottom', 'right', 'insideH', 'insideV'].forEach(side => {
        const b = doc.createElementNS(W_NS, 'w:' + side);
        b.setAttributeNS(W_NS, 'w:val', 'single');
        b.setAttributeNS(W_NS, 'w:sz', '4');
        b.setAttributeNS(W_NS, 'w:color', '666666');
        borders.appendChild(b);
      });
      tblPr.appendChild(borders);
      tbl.appendChild(tblPr);

      const grid = doc.createElementNS(W_NS, 'w:tblGrid');
      for (const cw of colWidths) {
        const gc = doc.createElementNS(W_NS, 'w:gridCol');
        gc.setAttributeNS(W_NS, 'w:w', String(cw));
        grid.appendChild(gc);
      }
      tbl.appendChild(grid);

      rows.forEach((cells, ri) => {
        const isHdr = ri === 0;
        const tr = doc.createElementNS(W_NS, 'w:tr');
        cells.forEach((txt, ci) => {
          const tc = doc.createElementNS(W_NS, 'w:tc');
          const tcPr = doc.createElementNS(W_NS, 'w:tcPr');
          const tcW = doc.createElementNS(W_NS, 'w:tcW');
          tcW.setAttributeNS(W_NS, 'w:w', String(colWidths[ci] || 900));
          tcW.setAttributeNS(W_NS, 'w:type', 'dxa');
          tcPr.appendChild(tcW);
          if (isHdr) {
            const shd = doc.createElementNS(W_NS, 'w:shd');
            shd.setAttributeNS(W_NS, 'w:val', 'clear');
            shd.setAttributeNS(W_NS, 'w:fill', headerFill);
            tcPr.appendChild(shd);
          }
          tc.appendChild(tcPr);
          tc.appendChild(createDocxParagraphXml(doc, String(txt), { align: 'center', bold: isHdr || ci === 0, size: 10.5, spaceBefore: 16, spaceAfter: 16 }));
          tr.appendChild(tc);
        });
        tbl.appendChild(tr);
      });
      return tbl;
    };

    const mEntries = Object.entries(variant.key.mcq || {});
    for (let s = 0; s < mEntries.length; s += 10) {
      const slice = mEntries.slice(s, s + 10);
      const cw = [1100, ...slice.map(() => Math.floor(8500 / Math.max(1, slice.length)))];
      tables.push(makeTbl([
        ['P.I Câu', ...slice.map(([k]) => k)],
        ['Đáp án', ...slice.map(([, a]) => a || '?')]
      ], cw, 'E9F0F7'));
      tables.push(createDocxParagraphXml(doc, '', { size: 4, spaceBefore: 0, spaceAfter: 20 }));
    }
    const tEntries = Object.entries(variant.key.tf || {});
    if (tEntries.length) {
      const rows = [['P.II Câu', 'a', 'b', 'c', 'd']];
      for (const [k, arr] of tEntries) {
        rows.push([`Câu ${k}`, ...(arr || []).slice(0, 4).map(a => a === 'True' ? 'Đ' : a === 'False' ? 'S' : '?')]);
      }
      tables.push(makeTbl(rows, [1600, 1200, 1200, 1200, 1200], 'F0ECFA'));
      tables.push(createDocxParagraphXml(doc, '', { size: 4, spaceBefore: 0, spaceAfter: 20 }));
    }
    const sEntries = Object.entries(variant.key.short || {});
    if (sEntries.length) {
      const rows = [['P.III Câu', 'Đáp số']];
      for (const [k, val] of sEntries) rows.push([`Câu ${k}`, val || '?']);
      tables.push(makeTbl(rows, [1600, 2400], 'FCF1DF'));
    }
    return tables;
  }

  // ==================== PARSE UPLOADED .DOCX INTO SHUFFLABLE STRUCTURED BLOCKS ====================
  async function parseDocxForShuffle(file) {
    if (!global.JSZip) throw new Error('Chưa tải được thư viện JSZip.');
    const buf = await file.arrayBuffer();
    const baseZip = await global.JSZip.loadAsync(buf);
    const docEntry = baseZip.file('word/document.xml');
    if (!docEntry) throw new Error('File không phải định dạng Microsoft Word (.docx) hợp lệ.');

    const docXmlStr = await docEntry.async('text');
    const parser = new DOMParser();
    const doc = parser.parseFromString(docXmlStr, 'application/xml');
    if (doc.querySelector('parsererror')) throw new Error('Không đọc được cấu trúc XML của file Word.');
    const body = firstChildEl(doc.documentElement, 'body');
    if (!body) throw new Error('File Word không có nội dung <w:body>.');

    const topNodes = [];
    let sectPr = null;
    for (let i = 0; i < body.childNodes.length; i++) {
      const c = body.childNodes[i];
      if (c.nodeType !== 1) continue;
      if (localName(c) === 'sectPr') { sectPr = c; continue; }
      topNodes.push(c);
    }

    const headerNodes = [];
    const parts = {
      mcq: { headingNode: null, rawNodes: [] },
      tf: { headingNode: null, rawNodes: [] },
      short: { headingNode: null, rawNodes: [] }
    };
    let currentPart = null;
    let inFooter = false;

    const partHeadingRe = /^\s*PHẦN\s*(I{1,3}|1|2|3)\b/i;
    const endMarkerRe = /^\s*(?:[-—–_=\s]*HẾT[-—–_=\s]*|BẢNG\s*ĐÁP\s*ÁN|HƯỚNG\s*DẪN\s*GIẢI|ĐÁP\s*ÁN\s*(?:VÀ|&)\s*HƯỚNG\s*DẪN)/i;

    for (const node of topNodes) {
      const txt = getTextFromNode(node).replace(/\u00a0/g, ' ').trim();
      if (!inFooter && currentPart && endMarkerRe.test(txt) && txt.length < 90) {
        inFooter = true;
        continue;
      }
      if (inFooter) continue;

      const pm = txt.match(partHeadingRe);
      if (pm && txt.length < 180) {
        const tag = pm[1].toUpperCase();
        if (tag === 'I' || tag === '1') currentPart = 'mcq';
        else if (tag === 'II' || tag === '2') currentPart = 'tf';
        else if (tag === 'III' || tag === '3') currentPart = 'short';
        parts[currentPart].headingNode = node;
        continue;
      }

      if (!currentPart) {
        // Fallback: if file has no "PHẦN I." heading but starts with "Câu 1.", treat as MCQ
        if (/^\s*Câu\s*\d+\s*[.:]/i.test(txt)) {
          currentPart = 'mcq';
          parts.mcq.rawNodes.push(node);
        } else {
          headerNodes.push(node);
        }
      } else {
        parts[currentPart].rawNodes.push(node);
      }
    }

    // Group raw nodes inside a part into question blocks (keeping shared-context paragraphs attached!)
    const splitIntoQuestions = (rawNodes, partType) => {
      const qStartRe = /^\s*Câu\s*(\d+)\s*[.:]/i;
      const ctxStartRe = /^\s*(?:Sử\s*dụng|Dùng)\s*(?:thông\s*tin|đoạn\s*văn|bảng|dữ\s*kiện|hình)\s*sau/i;
      const items = [];
      let cur = null;
      let pendingCtxNodes = [];
      let ctxGroupCounter = 0;
      let curCtxGroupId = null;
      let curCtxTargets = new Set();

      const extractCtxTargets = (text) => {
        const s = new Set();
        const range = text.match(/câu\s*(\d+)\s*(?:đến|-|–)\s*(?:câu\s*)?(\d+)/i);
        if (range) {
          const a = parseInt(range[1], 10), b = parseInt(range[2], 10);
          for (let k = Math.min(a, b); k <= Math.max(a, b); k++) s.add(k);
          return s;
        }
        const mPart = text.match(/(?:trả\s*lời|cho)\s+([^.:]+)/i);
        if (mPart) {
          for (const nm of mPart[1].matchAll(/\d+/g)) s.add(parseInt(nm[0], 10));
        }
        return s;
      };

      for (const node of rawNodes) {
        const txt = getTextFromNode(node).replace(/\u00a0/g, ' ').trim();
        if (!txt && !node.getElementsByTagName('*').length) continue;

        if (partType === 'short' && ctxStartRe.test(txt)) {
          if (cur) { items.push(cur); cur = null; }
          pendingCtxNodes = [node];
          ctxGroupCounter++;
          curCtxGroupId = `ctx_${ctxGroupCounter}`;
          curCtxTargets = extractCtxTargets(txt);
          continue;
        }
        const qm = txt.match(qStartRe);
        if (qm) {
          if (cur) items.push(cur);
          const qNum = parseInt(qm[1], 10) || (items.length + 1);
          const joinsActiveCtx = pendingCtxNodes.length > 0 || (curCtxGroupId && curCtxTargets.has(qNum));
          cur = {
            id: `${partType}_${items.length + 1}`,
            partType,
            origNum: qNum,
            ctxGroupId: joinsActiveCtx ? curCtxGroupId : null,
            ctxNodes: pendingCtxNodes.length ? pendingCtxNodes.slice() : [],
            nodes: [node]
          };
          pendingCtxNodes = [];
          if (!joinsActiveCtx) { curCtxGroupId = null; curCtxTargets = new Set(); }
        } else if (pendingCtxNodes.length && !cur) {
          pendingCtxNodes.push(node);
        } else if (cur) {
          cur.nodes.push(node);
        } else {
          if (txt) pendingCtxNodes.push(node);
        }
      }
      if (cur) items.push(cur);

      // Analyze options / answers for each question
      return items.map((q, idx) => {
        q.partNum = idx + 1;
        q.snippet = getTextFromNode(q.nodes[0]).replace(/\u00a0/g, ' ').replace(/\s+/g, ' ').replace(/^\s*Câu\s*\d+\s*[.:]\s*/i, '').slice(0, 75);
        q.canShuffleOpts = false;
        q.optLayout = 'fixed';
        q.optNodes = [];
        q.stemNodes = [];
        q.answerNode = null;
        q.detectedAnswer = '';
        q.tfAnswers = ['?', '?', '?', '?'];
        q.note = '';

        if (partType === 'mcq') {
          // Case A: 4 separate paragraphs starting with A., B., C., D.
          const singleOptIdxs = [];
          for (let ni = 0; ni < q.nodes.length; ni++) {
            const n = q.nodes[ni];
            if (localName(n) !== 'p') continue;
            const info = collectFirstLabelInfo(n, /^\s*([A-D])\s*[.)]/);
            if (info && !hasMultipleMcqOptionsInline(n)) {
              singleOptIdxs.push({ ni, letter: info.match[1], info });
            }
          }
          if (singleOptIdxs.length === 4 && singleOptIdxs.map(x => x.letter).join('') === 'ABCD') {
            q.optLayout = 'paragraphs4';
            q.canShuffleOpts = true;
            const optSet = new Set(singleOptIdxs.map(x => x.ni));
            q.stemNodes = q.nodes.filter((_, ni) => !optSet.has(ni));
            q.optNodes = singleOptIdxs.map(x => ({ letter: x.letter, node: q.nodes[x.ni], isAns: x.info.isHighlighted }));
            const hit = q.optNodes.find(o => o.isAns);
            if (hit) q.detectedAnswer = hit.letter;
          } else {
            // Case B: Options inside a <w:tbl> with exactly 4 cells containing A./B./C./D.
            const tblIdx = q.nodes.findIndex(n => localName(n) === 'tbl');
            if (tblIdx >= 0) {
              const cells = [];
              for (const tr of childEls(q.nodes[tblIdx], 'tr')) {
                for (const tc of childEls(tr, 'tc')) cells.push(tc);
              }
              const optCells = cells.map(tc => ({ tc, info: collectFirstLabelInfo(tc, /^\s*([A-D])\s*[.)]/) })).filter(x => x.info);
              if (optCells.length === 4 && optCells.map(x => x.info.match[1]).join('') === 'ABCD') {
                q.optLayout = 'table4';
                q.canShuffleOpts = true;
                q.optTblIndex = tblIdx;
                q.optTblCellAnswers = optCells.map(x => x.info.isHighlighted);
                const hitIdx = q.optTblCellAnswers.indexOf(true);
                if (hitIdx >= 0) q.detectedAnswer = LETTERS[hitIdx];
              }
            }
          }
          if (!q.canShuffleOpts) {
            // Still try to detect correct answer from inline highlighted A./B./C./D.
            for (const n of q.nodes) {
              const runs = [];
              const walk = (x) => { if (!x || x.nodeType !== 1) return; if (localName(x) === 'r') { runs.push(x); return; } for (let i = 0; i < x.childNodes.length; i++) walk(x.childNodes[i]); };
              walk(n);
              for (const r of runs) {
                const rt = getTextFromNode(r).trim();
                const lm = rt.match(/^([A-D])\s*[.)]?$/);
                if (lm && isRunHighlightedAnswer(r)) { q.detectedAnswer = lm[1]; break; }
              }
              if (q.detectedAnswer) break;
            }
            q.note = 'Giữ nguyên thứ tự A–D (bố cục chung dòng)';
          }
        } else if (partType === 'tf') {
          const subIdxs = [];
          for (let ni = 0; ni < q.nodes.length; ni++) {
            const n = q.nodes[ni];
            if (localName(n) !== 'p') continue;
            const info = collectFirstLabelInfo(n, /^\s*([a-d])\s*[.)]/);
            if (info) subIdxs.push({ ni, letter: info.match[1], info });
          }
          if (subIdxs.length === 4 && subIdxs.map(x => x.letter).join('') === 'abcd') {
            q.optLayout = 'subParagraphs4';
            q.canShuffleOpts = true;
            const subSet = new Set(subIdxs.map(x => x.ni));
            q.stemNodes = q.nodes.filter((_, ni) => !subSet.has(ni));
            q.optNodes = subIdxs.map(x => ({ letter: x.letter, node: q.nodes[x.ni], isTrue: x.info.isHighlighted }));
            // Only assume False for un-highlighted if AT LEAST ONE statement was highlighted!
            const anyMarked = q.optNodes.some(o => o.isTrue);
            q.tfAnswers = q.optNodes.map(o => o.isTrue ? 'True' : (anyMarked ? 'False' : ''));
            q.detectedAnswer = q.tfAnswers.map(a => a === 'True' ? 'Đ' : a === 'False' ? 'S' : '?').join('');
          } else {
            q.tfAnswers = ['', '', '', ''];
            q.detectedAnswer = '';
            q.note = 'Không tách được đủ 4 ý a–d riêng dòng';
          }
        } else if (partType === 'short') {
          const ansRe = /^\s*(?:Đáp\s*(?:số|án)|KQ|Kết\s*quả)\s*[:=]\s*(.+?)\s*$/i;
          for (let ni = q.nodes.length - 1; ni >= 0; ni--) {
            const txt = getTextFromNode(q.nodes[ni]).replace(/\u00a0/g, ' ').trim();
            const am = txt.match(ansRe);
            if (am) {
              q.answerNodeIndex = ni;
              q.detectedAnswer = am[1].replace(/\.$/, '').trim().replace(/,/g, '.');
              break;
            }
          }
          q.stemNodes = q.nodes.filter((_, ni) => ni !== q.answerNodeIndex);
        }

        return q;
      });
    };

    const mcq = splitIntoQuestions(parts.mcq.rawNodes, 'mcq');
    const tf = splitIntoQuestions(parts.tf.rawNodes, 'tf');
    const short = splitIntoQuestions(parts.short.rawNodes, 'short');

    if (!mcq.length && !tf.length && !short.length) {
      throw new Error('Không tìm thấy câu hỏi nào ("Câu 1.", "Câu 2."...) trong file Word. Hãy kiểm tra định dạng tiêu đề câu.');
    }

    return {
      fileName: file.name,
      baseTitle: file.name.replace(/\.docx$/i, ''),
      baseZip,
      docXmlStr,
      doc,
      body,
      sectPr,
      headerNodes,
      headings: {
        mcq: parts.mcq.headingNode,
        tf: parts.tf.headingNode,
        short: parts.short.headingNode
      },
      questions: { mcq, tf, short },
      counts: { mcq: mcq.length, tf: tf.length, short: short.length }
    };
  }

  // ==================== GENERATE SHUFFLED VARIANTS (.DOCX + KEY PACK) ====================
  function buildVariantSet(parsed, {
    codes = ['101', '102', '103', '104'],
    shuffleOptions = true,
    shuffleTfSub = false,
    stripHighlights = true,
    stripShortAnswers = true,
    includeKeyPage = true
  } = {}) {
    const variants = codes.map((code, ci) => {
      const seed = (Date.now() & 0xffff) + (ci + 1) * 7919 + String(code).split('').reduce((a, c) => a + c.charCodeAt(0) * 31, 0);
      const rng = seededRng(seed);

      const mcqOrder = shuffleArr(parsed.questions.mcq, rng);
      const tfOrder = shuffleArr(parsed.questions.tf, rng);

      // Keep shared-context short questions grouped together!
      const shGroups = [];
      for (const q of parsed.questions.short) {
        const prev = shGroups[shGroups.length - 1];
        if (q.ctxGroupId && prev && prev.ctxGroupId === q.ctxGroupId) prev.items.push(q);
        else shGroups.push({ ctxGroupId: q.ctxGroupId, items: [q] });
      }
      const shOrder = shuffleArr(shGroups, rng).flatMap(g => g.items);

      const key = { mcq: {}, tf: {}, short: {} };
      const map = { mcq: [], tf: [], short: [] };
      const plan = { mcq: [], tf: [], short: [] };

      mcqOrder.forEach((q, idx) => {
        const qNum = idx + 1;
        let optOrder = [0, 1, 2, 3];
        if (shuffleOptions && q.canShuffleOpts) optOrder = shuffleArr([0, 1, 2, 3], rng);
        const origCorrIdx = LETTERS.indexOf(String(q.detectedAnswer || '').trim().toUpperCase());
        const newCorrIdx = origCorrIdx >= 0 ? optOrder.indexOf(origCorrIdx) : -1;
        key.mcq[qNum] = newCorrIdx >= 0 ? LETTERS[newCorrIdx] : (origCorrIdx >= 0 ? LETTERS[origCorrIdx] : '');
        map.mcq.push({ origQId: q.id, origPartNum: q.partNum, points: 0.25 });
        plan.mcq.push({ q, optOrder, newNum: qNum });
      });

      tfOrder.forEach((q, idx) => {
        const qNum = idx + 1;
        let subOrder = [0, 1, 2, 3];
        if (shuffleTfSub && q.canShuffleOpts) subOrder = shuffleArr([0, 1, 2, 3], rng);
        const origArr = q.tfAnswers || ['', '', '', ''];
        const newArr = subOrder.map(si => origArr[si] || '');
        key.tf[qNum] = newArr;
        map.tf.push({ origQId: q.id, origPartNum: q.partNum, subOrder, points: 1.0 });
        plan.tf.push({ q, subOrder, newNum: qNum });
      });

      shOrder.forEach((q, idx) => {
        const qNum = idx + 1;
        key.short[qNum] = String(q.detectedAnswer || '').trim().replace(/,/g, '.');
        map.short.push({ origQId: q.id, origPartNum: q.partNum, points: 0.25 });
        plan.short.push({ q, newNum: qNum });
      });

      return { code: String(code), key, map, plan };
    });

    const origMeta = [
      ...parsed.questions.mcq.map(q => ({ id: q.id, type: 'mcq', level: '', points: 0.25, text: q.snippet })),
      ...parsed.questions.tf.map(q => ({ id: q.id, type: 'group-tf', level: '', points: 1.0, text: q.snippet })),
      ...parsed.questions.short.map(q => ({ id: q.id, type: 'short', level: '', points: 0.25, text: q.snippet }))
    ];

    return {
      format: 'gdpt2018-omr-key',
      version: 1,
      id: 'word-' + Date.now(),
      baseTitle: parsed.baseTitle,
      subject: 'Đề Word trộn',
      grade: '',
      durationMinutes: 50,
      createdAt: new Date().toISOString(),
      counts: parsed.counts,
      origMeta,
      variants,
      options: { shuffleOptions, shuffleTfSub, stripHighlights, stripShortAnswers, includeKeyPage }
    };
  }

  function renderVariantNodes(targetDoc, parsed, variant, opts) {
    const out = [];
    // Code badge banner at top of each variant
    out.push(createDocxParagraphXml(targetDoc, `MÃ ĐỀ THI: ${variant.code}`, {
      align: 'right', bold: true, size: 13, color: '1E4D7B', spaceBefore: 0, spaceAfter: 60, borderBottom: true
    }));

    // Original header nodes (preserved verbatim — school name, title, instructions, etc.)
    for (const hNode of parsed.headerNodes) {
      out.push(cloneInto(targetDoc, hNode));
    }

    // PHẦN I
    if (variant.plan.mcq.length) {
      if (parsed.headings.mcq) out.push(cloneInto(targetDoc, parsed.headings.mcq));
      for (const item of variant.plan.mcq) {
        const { q, optOrder, newNum } = item;
        if (q.optLayout === 'paragraphs4') {
          const stems = q.stemNodes.map(n => cloneInto(targetDoc, n));
          if (stems.length) replaceLeadingLabelInNode(stems[0], /^\s*Câu\s*\d+\s*([.:])/, (_, p) => `Câu ${newNum}${p}`);
          stems.forEach(s => out.push(s));
          optOrder.forEach((origOi, newOi) => {
            const on = cloneInto(targetDoc, q.optNodes[origOi].node);
            replaceLeadingLabelInNode(on, /^\s*[A-D]\s*([.)])/, (_, p) => `${LETTERS[newOi]}${p}`);
            if (opts.stripHighlights) stripHighlightDeep(on, true, true);
            out.push(on);
          });
        } else if (q.optLayout === 'table4') {
          const clones = q.nodes.map(n => cloneInto(targetDoc, n));
          if (clones.length) replaceLeadingLabelInNode(clones[0], /^\s*Câu\s*\d+\s*([.:])/, (_, p) => `Câu ${newNum}${p}`);
          // Swap cell INNER contents (preserving cell widths/borders!)
          const tblClone = clones[q.optTblIndex];
          const cells = [];
          for (const tr of childEls(tblClone, 'tr')) {
            for (const tc of childEls(tr, 'tc')) cells.push(tc);
          }
          const origOptCells = cells.filter(tc => collectFirstLabelInfo(tc, /^\s*[A-D]\s*[.)]/));
          if (origOptCells.length === 4) {
            const origChildSets = origOptCells.map(tc => childEls(tc).filter(c => localName(c) !== 'tcPr').map(c => cloneInto(targetDoc, c)));
            origOptCells.forEach((tc, newOi) => {
              childEls(tc).filter(c => localName(c) !== 'tcPr').forEach(c => tc.removeChild(c));
              const srcChildren = origChildSets[optOrder[newOi]];
              srcChildren.forEach(ch => {
                if (opts.stripHighlights) stripHighlightDeep(ch, true, true);
                tc.appendChild(ch);
              });
              replaceLeadingLabelInNode(tc, /^\s*[A-D]\s*([.)])/, (_, p) => `${LETTERS[newOi]}${p}`);
            });
          }
          clones.forEach(n => out.push(n));
        } else {
          const clones = q.nodes.map(n => cloneInto(targetDoc, n));
          if (clones.length) replaceLeadingLabelInNode(clones[0], /^\s*Câu\s*\d+\s*([.:])/, (_, p) => `Câu ${newNum}${p}`);
          if (opts.stripHighlights) clones.forEach(n => stripHighlightDeep(n, true, true));
          clones.forEach(n => out.push(n));
        }
      }
    }

    // PHẦN II
    if (variant.plan.tf.length) {
      if (parsed.headings.tf) out.push(cloneInto(targetDoc, parsed.headings.tf));
      for (const item of variant.plan.tf) {
        const { q, subOrder, newNum } = item;
        if (q.optLayout === 'subParagraphs4') {
          const stems = q.stemNodes.map(n => cloneInto(targetDoc, n));
          if (stems.length) replaceLeadingLabelInNode(stems[0], /^\s*Câu\s*\d+\s*([.:])/, (_, p) => `Câu ${newNum}${p}`);
          stems.forEach(s => out.push(s));
          subOrder.forEach((origSi, newSi) => {
            const sn = cloneInto(targetDoc, q.optNodes[origSi].node);
            replaceLeadingLabelInNode(sn, /^\s*[a-d]\s*([.)])/, (_, p) => `${SUB_LETTERS[newSi]}${p}`);
            if (opts.stripHighlights) stripHighlightDeep(sn, true, true);
            out.push(sn);
          });
        } else {
          const clones = q.nodes.map(n => cloneInto(targetDoc, n));
          if (clones.length) replaceLeadingLabelInNode(clones[0], /^\s*Câu\s*\d+\s*([.:])/, (_, p) => `Câu ${newNum}${p}`);
          if (opts.stripHighlights) clones.forEach(n => stripHighlightDeep(n, true, true));
          clones.forEach(n => out.push(n));
        }
      }
    }

    // PHẦN III
    if (variant.plan.short.length) {
      if (parsed.headings.short) out.push(cloneInto(targetDoc, parsed.headings.short));
      let prevCtx = null;
      for (const item of variant.plan.short) {
        const { q, newNum } = item;
        if (q.ctxGroupId && q.ctxGroupId !== prevCtx) {
          for (const cn of q.ctxNodes) out.push(cloneInto(targetDoc, cn));
        }
        prevCtx = q.ctxGroupId;
        const srcNodes = opts.stripShortAnswers ? q.stemNodes : q.nodes;
        const clones = srcNodes.map(n => cloneInto(targetDoc, n));
        if (clones.length) replaceLeadingLabelInNode(clones[0], /^\s*Câu\s*\d+\s*([.:])/, (_, p) => `Câu ${newNum}${p}`);
        clones.forEach(n => out.push(n));
      }
    }

    out.push(createDocxParagraphXml(targetDoc, `——— HẾT (Mã đề ${variant.code}) ———`, {
      align: 'center', bold: true, size: 11, spaceBefore: 160, spaceAfter: 60
    }));
    return out;
  }

  async function buildDocxBlobFromNodes(parsed, nodeBuilderFn) {
    // Clone ALL original ZIP parts (media, MathType OLE embeddings, styles, fonts, rels, theme!)
    const newZip = new global.JSZip();
    const entries = Object.keys(parsed.baseZip.files);
    for (const path of entries) {
      const f = parsed.baseZip.files[path];
      if (f.dir) continue;
      if (path === 'word/document.xml') continue;
      const data = await f.async('uint8array');
      newZip.file(path, data);
    }

    const workDoc = new DOMParser().parseFromString(parsed.docXmlStr, 'application/xml');
    const body = firstChildEl(workDoc.documentElement, 'body');
    const sectPr = firstChildEl(body, 'sectPr');
    const sectPrClone = sectPr ? sectPr.cloneNode(true) : null;

    // Clear body
    while (body.firstChild) body.removeChild(body.firstChild);

    // Append generated nodes + restore original sectPr (page margins/orientation/headers/footers!)
    const newNodes = nodeBuilderFn(workDoc);
    for (const n of newNodes) body.appendChild(n);
    if (sectPrClone) body.appendChild(sectPrClone);

    const outXml = new XMLSerializer().serializeToString(workDoc);
    newZip.file('word/document.xml', outXml);
    return newZip.generateAsync({ type: 'blob', mimeType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' });
  }

  async function exportCombinedDocxBlob(parsed, variantSet) {
    const opts = variantSet.options || {};
    return buildDocxBlobFromNodes(parsed, (doc) => {
      const nodes = [];
      variantSet.variants.forEach((v, idx) => {
        if (idx > 0) nodes.push(createDocxParagraphXml(doc, '', { pageBreak: true }));
        nodes.push(...renderVariantNodes(doc, parsed, v, opts));
      });
      if (opts.includeKeyPage !== false) {
        nodes.push(createDocxParagraphXml(doc, '', { pageBreak: true }));
        nodes.push(createDocxParagraphXml(doc, `BẢNG ĐÁP ÁN TỔNG HỢP — ${String(parsed.baseTitle || '').toUpperCase()}`, {
          align: 'center', bold: true, size: 13.5, color: '1E4D7B', spaceBefore: 0, spaceAfter: 100
        }));
        for (const v of variantSet.variants) {
          nodes.push(createDocxParagraphXml(doc, `MÃ ĐỀ ${v.code}`, { bold: true, size: 12, spaceBefore: 100, spaceAfter: 40 }));
          nodes.push(...buildKeyTablesForVariant(doc, v));
        }
      }
      return nodes;
    });
  }

  async function exportSeparateVariantsZipBlob(parsed, variantSet) {
    const opts = variantSet.options || {};
    const bundle = new global.JSZip();
    for (const v of variantSet.variants) {
      const vBlob = await buildDocxBlobFromNodes(parsed, (doc) => renderVariantNodes(doc, parsed, v, opts));
      const slug = global.ExamStore ? global.ExamStore.slugify(parsed.baseTitle) : parsed.baseTitle.replace(/\s+/g, '_');
      bundle.file(`${slug}_MaDe_${v.code}.docx`, vBlob);
    }
    return bundle.generateAsync({ type: 'blob' });
  }

  function toPortableKeyPack(variantSet) {
    return {
      format: 'gdpt2018-omr-key',
      version: 1,
      id: variantSet.id,
      baseTitle: variantSet.baseTitle,
      subject: variantSet.subject || 'Đề Word trộn',
      grade: variantSet.grade || '',
      durationMinutes: variantSet.durationMinutes || 50,
      createdAt: variantSet.createdAt || new Date().toISOString(),
      counts: variantSet.counts,
      origMeta: variantSet.origMeta,
      variants: variantSet.variants.map(v => ({
        code: String(v.code),
        key: v.key,
        map: v.map
      }))
    };
  }

  function downloadBlob(filename, blob) {
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    setTimeout(() => { document.body.removeChild(a); URL.revokeObjectURL(url); }, 150);
  }

  global.DocxShuffler = {
    parseDocxForShuffle,
    buildVariantSet,
    exportCombinedDocxBlob,
    exportSeparateVariantsZipBlob,
    toPortableKeyPack,
    downloadBlob
  };
})(window);
