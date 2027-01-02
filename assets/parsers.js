/**
 * Multi-format Exam Parsers (NO AI required)
 * Supports:
 *   1. JSON (native user schema, single exam / array of exams / array of questions)
 *   2. DOCX (True XML via JSZip: full OMML-to-LaTeX, superscript/subscript, red/underline answers,
 *            tables, embedded images, MathType OLE detection; fallback to Mammoth.js)
 *   3. PDF (PDF.js: repeating header/footer stripping, baseline-aware super/subscript merging,
 *           anti-jump sequential question parser + returns pdfDoc for visual image cropping)
 */
(function (global) {
  'use strict';

  const LETTERS = ['A', 'B', 'C', 'D', 'E', 'F'];
  const SUB_LETTERS = ['a', 'b', 'c', 'd', 'e', 'f'];

  // ---------- Symbol / MathType Font PUA -> Unicode/LaTeX ----------
  const SYMBOL_PUA_MAP = {
    '\uF020': ' ', '\uF022': '∀', '\uF024': '∃', '\uF027': '∋',
    '\uF02A': '*', '\uF02D': '−', '\uF040': '≅',
    '\uF041': 'Α', '\uF042': 'Β', '\uF043': 'Χ', '\uF044': 'Δ',
    '\uF045': 'Ε', '\uF046': 'Φ', '\uF047': 'Γ', '\uF048': 'Η',
    '\uF049': 'Ι', '\uF04B': 'Κ', '\uF04C': 'Λ', '\uF04D': 'Μ',
    '\uF04E': 'Ν', '\uF04F': 'Ο', '\uF050': 'Π', '\uF051': 'Θ',
    '\uF052': 'Ρ', '\uF053': 'Σ', '\uF054': 'Τ', '\uF055': 'Υ',
    '\uF057': 'Ω', '\uF058': 'Ξ', '\uF059': 'Ψ', '\uF05A': 'Ζ',
    '\uF05C': '∴', '\uF05E': '⊥',
    '\uF061': 'α', '\uF062': 'β', '\uF063': 'χ', '\uF064': 'δ',
    '\uF065': 'ε', '\uF066': 'φ', '\uF067': 'γ', '\uF068': 'η',
    '\uF069': 'ι', '\uF06B': 'κ', '\uF06C': 'λ', '\uF06D': 'μ',
    '\uF06E': 'ν', '\uF06F': 'ο', '\uF070': 'π', '\uF071': 'θ',
    '\uF072': 'ρ', '\uF073': 'σ', '\uF074': 'τ', '\uF075': 'υ',
    '\uF076': 'ϖ', '\uF077': 'ω', '\uF078': 'ξ', '\uF079': 'ψ',
    '\uF07A': 'ζ', '\uF07E': '∼',
    '\uF0A3': '≤', '\uF0A4': '/', '\uF0A5': '∞', '\uF0AB': '↔',
    '\uF0AC': '←', '\uF0AD': '↑', '\uF0AE': '→', '\uF0AF': '↓',
    '\uF0B0': '°', '\uF0B1': '±', '\uF0B2': '″', '\uF0B3': '≥',
    '\uF0B4': '×', '\uF0B5': '∝', '\uF0B6': '∂', '\uF0B7': '·',
    '\uF0B8': '÷', '\uF0B9': '≠', '\uF0BA': '≡', '\uF0BB': '≈',
    '\uF0BC': '…', '\uF0C4': '⊗', '\uF0C5': '⊕', '\uF0C6': '∅',
    '\uF0C7': '∩', '\uF0C8': '∪', '\uF0C9': '⊃', '\uF0CA': '⊇',
    '\uF0CB': '⊄', '\uF0CC': '⊂', '\uF0CD': '⊆', '\uF0CE': '∈',
    '\uF0CF': '∉', '\uF0D0': '∠', '\uF0D1': '∇', '\uF0D5': '∏',
    '\uF0D6': '√', '\uF0D7': '⋅', '\uF0D9': '∧', '\uF0DA': '∨',
    '\uF0DB': '⇔', '\uF0DC': '⇐', '\uF0DD': '⇑', '\uF0DE': '⇒',
    '\uF0DF': '⇓', '\uF0E5': '∑', '\uF0F2': '∫',
    '\u00B5': 'μ'
  };

  function normalizeMathSymbols(str) {
    if (!str) return '';
    let out = String(str)
      .replace(/\u00ad/g, '') // soft hyphen
      .replace(/\u00a0/g, ' '); // nbsp
    // Replace Symbol / MathType PUA glyphs
    out = out.replace(/[\uF020-\uF0FF\u00B5]/g, ch => SYMBOL_PUA_MAP[ch] || '');
    // Replace stray Wingdings arrow/icon characters (like  in PDF header)
    out = out.replace(/[\uF000-\uF01F\uF100-\uF8FF]/g, '');
    // Fix invalid KaTeX degree syntax where ^\circ has no base atom (causes red KaTeX error!)
    // e.g. "$-2\,^\circ\text{C}$" -> "$-2\,{}^{\circ}\text{C}$", "$t(^\circ\text{C})$" -> "$t({}^{\circ}\text{C})$", "$^\circ\text{C}$" -> "${}^{\circ}\text{C}$"
    out = out.replace(/\\[,;:!]\s*\^\s*(?:\{\s*\\circ\s*\}|\\circ)/g, '\\,{}^{\\circ}');
    out = out.replace(/(^|[\s$(\[{=+\-*,;:])\^\s*(?:\{\s*\\circ\s*\}|\\circ)/gm, '$1{}^{\\circ}');
    // Also wrap single-token \circ superscript without braces inside math: ^\circ -> ^{\circ}
    out = out.replace(/\^\s*\\circ(?![a-zA-Z])/g, '^{\\circ}');
    // Normalize alternative ring/degree glyphs (MathType/PDF often emits ∘ U+2218, ◦ U+25E6, ⁰ U+2070)
    out = out.replace(/[\u2218\u25E6\u2070]/g, '°');
    // Fix already-broken wrapped degrees like "$10^{°}$C" or "$10^{∘}$C" or "$10^{0}$C"
    out = out.replace(/\$(\d+(?:[.,]\d+)?)\s*\^\s*\{\s*[o0°∘◦⁰]\s*\}\s*\$\s*([CFR])/g, '$1°$2');
    out = out.replace(/\$\s*\^\s*\{\s*[o0°∘◦⁰]\s*\}\s*\$\s*([CFR])/g, '°$1');
    // Common Vietnamese Physics/Chemistry degree fixes (handles 1^{∘}C, t(^{∘}C), 758^{0}C, 27 oC, etc.)
    out = out.replace(/\^\s*\{\s*[o0°∘◦⁰]\s*\}\s*([CFR])(?=\s|[.,;:)!?/+\-*=]|$)/g, '°$1');
    out = out.replace(/(\d+(?:[.,]\d+)?)\s*\^\s*\{\s*[o°∘◦⁰]\s*\}(?=\s|[.,;:)!?]|$)/g, '$1°');
    out = out.replace(/(\d+(?:[.,]\d+)?)\s*\^\s*[o°]\s*C(?=\s|[.,;:)!?]|$)/gi, '$1°C');
    out = out.replace(/(\d+(?:[.,]\d+)?)\s+o\s*C(?=\s|[.,;:)!?]|$)/g, '$1°C');
    out = out.replace(/(\d+(?:[.,]\d+)?)oC(?=\s|[.,;:)!?]|$)/g, '$1°C');
    out = out.replace(/(\d+(?:[.,]\d+)?)\s*°\s*([CFR])\b/g, '$1°$2');
    out = out.replace(/°\s+([CFR])\b/g, '°$1');
    // Fix stray spaces inside Vietnamese decimal numbers: "3, 4.10" -> "3,4.10"
    out = out.replace(/(\d),\s+(\d)/g, '$1,$2');
    // Fix stray space after "/" in units: "J/ kg" -> "J/kg", "m/ s" -> "m/s"
    out = out.replace(/\b(J|kJ|MJ|N|m|km|cm|W|kW|mol|g|kg)\s*\/\s*(kgK|kg\.K|kg|mol\.K|mol|K|s|h|m\^?2|m\^?3|cm\^?2|cm\^?3|l)\b/g, '$1/$2');
    // Fix displaced MathType exponents after unit + punctuation!
    // e.g. "3,4.10 J/kg,5" -> "$3{,}4 \cdot 10^{5}$ J/kg,"
    //      "2,09.10 J/kgK,3" -> "$2{,}09 \cdot 10^{3}$ J/kgK,"
    //      "2,3.10 J/kg.6" -> "$2{,}3 \cdot 10^{6}$ J/kg."
    out = out.replace(
      /(\d+(?:,\d+)?)\s*[.×·]\s*10\s+([A-Za-z]+(?:\/[A-Za-z.]+)+)([.,;:])(\-?\d{1,2})(?=\s|$|[^\d])/g,
      (_, coef, unit, punct, exp) => `$${coef.replace(',', '{,}')} \\cdot 10^{${exp}}$ ${unit}${punct}`
    );
    // Also handle displaced exponent with space before unitless/simple unit e.g. "6,02.10 mol,23"
    out = out.replace(
      /(\d+(?:,\d+)?)\s*[.×·]\s*10\s+([A-Za-z]+(?:\/[A-Za-z.]+)*)\s*([.,;:])\s*(\-?\d{1,2})(?=\s+[a-zA-ZÀ-ỹ]|\s*$)/g,
      (_, coef, unit, punct, exp) => `$${coef.replace(',', '{,}')} \\cdot 10^{${exp}}$ ${unit}${punct}`
    );
    // Protect existing $...$ math blocks so subsequent regexes never double-wrap them!
    const mathKeep = [];
    out = out.replace(/\$\$[\s\S]+?\$\$|\$[^$\n]+?\$/g, m => {
      const k = `@@MK_${mathKeep.length}@@`;
      mathKeep.push(m);
      return k;
    });
    // Also handle bare scientific notation with caret: "3,4.10^5" -> "$3{,}4 \cdot 10^{5}$"
    out = out.replace(
      /(\d+(?:,\d+)?)\s*[.×·]\s*10\s*\^\s*\{?\s*([+-]?\d{1,2})\s*\}?(?=\s|[.,;:)!?]|$)/g,
      (_, coef, exp) => `$${coef.replace(',', '{,}')} \\cdot 10^{${exp}}$`
    );
    // Also handle bare "10^{-21}" or "10^-3" outside math blocks
    out = out.replace(/\b10\s*\^\s*\{?\s*([+-]?\d{1,2})\s*\}?(?=\s|[.,;:)!?]|$)/g, (_, exp) => `$10^{${exp}}$`);
    // Wrap any remaining bare LaTeX commands (\frac, \sqrt, \vec, \overline) outside $...$
    out = out.replace(/\\(?:frac|dfrac|tfrac)\{[^{}]*\}\{[^{}]*\}/g, m => `$${m}$`);
    out = out.replace(/\\(?:sqrt|overline|vec|hat|tilde)\{[^{}]*\}/g, m => `$${m}$`);
    // Protect newly wrapped blocks before wrapping bare ^ / _ scripts
    out = out.replace(/\$[^$\n]+?\$/g, m => {
      const k = `@@MK_${mathKeep.length}@@`;
      mathKeep.push(m);
      return k;
    });
    // Wrap any remaining bare superscript/subscript tokens like v_{1}^{2}, m^{3}, X^{2}, t_{1} outside $...$
    out = out.replace(
      /([A-Za-z0-9Δμλρπασβγφωθ]+)((?:_\{[^{}]+\}\^\{[^{}]+\}|\^\{[^{}]+\}_\{[^{}]+\}|\^\{[^{}]+\}|_\{[^{}]+\}))/g,
      (_, base, script) => {
        const k = `@@MK_${mathKeep.length}@@`;
        mathKeep.push(`$${base}${script}$`);
        return k;
      }
    );
    // Wrap any standalone orphaned ^{...} or _{...} (e.g. after punctuation like "?^{202}")
    out = out.replace(/(_\{[^{}]+\}|\^\{[^{}]+\})/g, m => `$${m}$`);
    // Restore protected math blocks
    out = out.replace(/@@MK_(\d+)@@/g, (_, idx) => mathKeep[Number(idx)]);
    // Ensure a space between closing $ of \frac and immediate Vietnamese word letter (e.g. "$\frac{3}{4}$khối")
    out = out.replace(/(\})\$(\p{L})/gu, '$1$ $2');
    // Normalize weird broken hyphen across line wraps: "pít-\ntông" -> "pít-tông"
    out = out.replace(/([a-zA-ZÀ-ỹ])-\s*\n\s*([a-zA-ZÀ-ỹ])/g, '$1-$2');
    // Collapse multiple spaces (preserve newlines)
    out = out.replace(/[ \t]{2,}/g, ' ');
    return out;
  }

  // ---------- Smart PDF Line Reflow (joins stray mid-sentence wraps, keeps intentional breaks) ----------
  function isIntentionalBreakLine(line) {
    const t = String(line || '').trim();
    if (!t) return true;
    if (/^[-•*+]\s+/.test(t)) return true;                 // bullet item
    if (/^\|.*\|$/.test(t)) return true;                   // table row
    if (/^\$\$/.test(t)) return true;                      // display math
    if (/^[a-d]\)\s+/i.test(t)) return true;               // TF sub-item / solution a) b) c) d)
    if (/^\d+[.)]\s+/.test(t)) return true;                // numbered list item
    if (/^(bước\s*\d+|lời\s*giải|hướng\s*dẫn|giải\s*thích|đáp\s*(?:án|số)|kết\s*quả|chú\s*ý|lưu\s*ý)\s*[:.]/i.test(t)) return true;
    if (/^lần\s*đo\s*\d+/i.test(t)) return true;           // lab table line
    if (/<br\s*\/?>/i.test(t)) return true;
    return false;
  }

  function reflowWrappedLines(raw) {
    if (!raw) return '';
    let str = String(raw).replace(/\r\n/g, '\n').replace(/\r/g, '\n');
    // Fix broken hyphenated words across newline (e.g. "pít-\ntông" -> "pít-tông")
    str = str.replace(/([a-zA-ZÀ-ỹ])-\s*\n\s*([a-zA-ZÀ-ỹ])/g, '$1-$2');
    const lines = str.split('\n');
    const out = [];
    for (let i = 0; i < lines.length; i++) {
      const cur = lines[i].trim();
      if (!cur) {
        if (out.length && out[out.length - 1] !== '') out.push('');
        continue;
      }
      if (!out.length || out[out.length - 1] === '' || isIntentionalBreakLine(cur) || isIntentionalBreakLine(out[out.length - 1])) {
        out.push(cur);
        continue;
      }
      const prev = out[out.length - 1];
      // Keep break if previous line ended clearly as a standalone heading/title with ":" followed by short structured line
      if (/[:]$/.test(prev) && /^[A-ZĐÁÀẢÃẠĂẮẰẲẴẶÂẤẦẨẪẬÉÈẺẼẸÊẾỀỂỄỆÍÌỈĨỊÓÒỎÕỌÔỐỒỔỖỘƠỚỜỞỠỢÚÙỦŨỤƯỨỪỬỮỰÝỲỶỸỴ]/.test(cur) && prev.length < 45) {
        out.push(cur);
        continue;
      }
      // Otherwise join mid-sentence wrapped line smoothly with one space!
      out[out.length - 1] = (prev + ' ' + cur).replace(/[ \t]{2,}/g, ' ');
    }
    return out.join('\n').trim();
  }

  function cleanupExamMath(exam) {
    let changed = 0;
    const fix = (s) => {
      const n = reflowWrappedLines(normalizeMathSymbols(s || ''));
      if (n !== (s || '')) changed++;
      return n;
    };
    for (const q of (exam.questions || [])) {
      q.context = fix(q.context);
      q.text = fix(q.text);
      q.solution = fix(q.solution);
      if (Array.isArray(q.options)) q.options = q.options.map(fix);
      if (Array.isArray(q.subQuestions)) {
        q.subQuestions.forEach(sq => { sq.text = fix(sq.text); });
      }
    }
    return { exam, changed };
  }

  // ---------- Full OMML (<m:oMath>) -> LaTeX Converter ----------
  function localName(node) {
    return (node.localName || (node.nodeName || '').split(':').pop() || '').toLowerCase();
  }

  function childByName(node, name) {
    const target = name.toLowerCase();
    for (let i = 0; i < node.childNodes.length; i++) {
      const c = node.childNodes[i];
      if (c.nodeType === 1 && localName(c) === target) return c;
    }
    return null;
  }

  function childrenByName(node, name) {
    const target = name.toLowerCase();
    const res = [];
    for (let i = 0; i < node.childNodes.length; i++) {
      const c = node.childNodes[i];
      if (c.nodeType === 1 && localName(c) === target) res.push(c);
    }
    return res;
  }

  function getAttrVal(node, name) {
    if (!node || !node.attributes) return '';
    for (let i = 0; i < node.attributes.length; i++) {
      const a = node.attributes[i];
      if (localName(a) === name.toLowerCase()) return a.value || '';
    }
    return '';
  }

  function ommlChildrenToLatex(node) {
    if (!node) return '';
    let out = '';
    for (let i = 0; i < node.childNodes.length; i++) {
      const c = node.childNodes[i];
      if (c.nodeType === 1) out += ommlNodeToLatex(c);
      else if (c.nodeType === 3) out += c.nodeValue;
    }
    return out;
  }

  function ommlTextToLatex(txt) {
    if (!txt) return '';
    let s = normalizeMathSymbols(txt);
    const map = {
      'α': '\\alpha ', 'β': '\\beta ', 'γ': '\\gamma ', 'δ': '\\delta ',
      'ε': '\\varepsilon ', 'ζ': '\\zeta ', 'η': '\\eta ', 'θ': '\\theta ',
      'ι': '\\iota ', 'κ': '\\kappa ', 'λ': '\\lambda ', 'μ': '\\mu ',
      'ν': '\\nu ', 'ξ': '\\xi ', 'π': '\\pi ', 'ρ': '\\rho ',
      'σ': '\\sigma ', 'τ': '\\tau ', 'υ': '\\upsilon ', 'φ': '\\varphi ',
      'χ': '\\chi ', 'ψ': '\\psi ', 'ω': '\\omega ',
      'Γ': '\\Gamma ', 'Δ': '\\Delta ', 'Θ': '\\Theta ', 'Λ': '\\Lambda ',
      'Ξ': '\\Xi ', 'Π': '\\Pi ', 'Σ': '\\Sigma ', 'Φ': '\\Phi ',
      'Ψ': '\\Psi ', 'Ω': '\\Omega ',
      '≤': '\\le ', '≥': '\\ge ', '≠': '\\ne ', '≈': '\\approx ',
      '≡': '\\equiv ', '±': '\\pm ', '∓': '\\mp ', '×': '\\times ',
      '÷': '\\div ', '⋅': '\\cdot ', '·': '\\cdot ', '∞': '\\infty ',
      '⇒': '\\Rightarrow ', '⇔': '\\Leftrightarrow ', '→': '\\to ', '←': '\\leftarrow ',
      '∈': '\\in ', '∉': '\\notin ', '⊂': '\\subset ', '⊆': '\\subseteq ',
      '∪': '\\cup ', '∩': '\\cap ', '∅': '\\emptyset ', '∀': '\\forall ',
      '∃': '\\exists ', '∂': '\\partial ', '∇': '\\nabla ', '∝': '\\propto ',
      '°': '^{\\circ}', '⊥': '\\perp ', '∥': '\\parallel ', '∠': '\\angle ',
      '−': '-', '–': '-', '…': '\\ldots '
    };
    let out = '';
    for (const ch of s) {
      out += map[ch] != null ? map[ch] : ch;
    }
    return out;
  }

  function wrapGroup(s) {
    s = (s || '').trim();
    return s.length <= 1 ? s : `{${s}}`;
  }

  function ommlNodeToLatex(node) {
    const tag = localName(node);
    switch (tag) {
      case 'omathpara':
      case 'omath':
        return ommlChildrenToLatex(node).trim();

      case 'r': {
        const t = childByName(node, 't');
        const txt = t ? ommlTextToLatex(t.textContent || '') : '';
        // Check italic / normal text inside equation
        const rPr = childByName(node, 'rpr');
        const nor = rPr ? childByName(rPr, 'nor') : null;
        if (nor && /[a-zA-ZÀ-ỹ]/.test(txt) && txt.trim().length > 1) {
          return `\\text{${txt}}`;
        }
        return txt;
      }
      case 't':
        return ommlTextToLatex(node.textContent || '');

      case 'f': { // Fraction
        const num = ommlChildrenToLatex(childByName(node, 'num')).trim();
        const den = ommlChildrenToLatex(childByName(node, 'den')).trim();
        return `\\frac{${num}}{${den}}`;
      }

      case 'ssup': { // Superscript
        const e = ommlChildrenToLatex(childByName(node, 'e')).trim();
        const sup = ommlChildrenToLatex(childByName(node, 'sup')).trim();
        return `${wrapGroup(e)}^{${sup}}`;
      }

      case 'ssub': { // Subscript
        const e = ommlChildrenToLatex(childByName(node, 'e')).trim();
        const sub = ommlChildrenToLatex(childByName(node, 'sub')).trim();
        return `${wrapGroup(e)}_{${sub}}`;
      }

      case 'ssubsup': { // Sub + Sup
        const e = ommlChildrenToLatex(childByName(node, 'e')).trim();
        const sub = ommlChildrenToLatex(childByName(node, 'sub')).trim();
        const sup = ommlChildrenToLatex(childByName(node, 'sup')).trim();
        return `${wrapGroup(e)}_{${sub}}^{${sup}}`;
      }

      case 'rad': { // Radical / Square root
        const deg = ommlChildrenToLatex(childByName(node, 'deg')).trim();
        const e = ommlChildrenToLatex(childByName(node, 'e')).trim();
        return deg ? `\\sqrt[${deg}]{${e}}` : `\\sqrt{${e}}`;
      }

      case 'nary': { // Integral / Sum / Product
        const pr = childByName(node, 'narypr');
        const chrNode = pr ? childByName(pr, 'chr') : null;
        const chr = chrNode ? getAttrVal(chrNode, 'val') : '∫';
        const opMap = { '∫': '\\int', '∬': '\\iint', '∮': '\\oint', '∑': '\\sum', '∏': '\\prod', '∪': '\\bigcup', '∩': '\\bigcap' };
        const op = opMap[chr] || ommlTextToLatex(chr || '∫');
        const sub = ommlChildrenToLatex(childByName(node, 'sub')).trim();
        const sup = ommlChildrenToLatex(childByName(node, 'sup')).trim();
        const e = ommlChildrenToLatex(childByName(node, 'e')).trim();
        return `${op}${sub ? `_{${sub}}` : ''}${sup ? `^{${sup}}` : ''} ${e}`;
      }

      case 'd': { // Delimiter (brackets, parentheses, abs)
        const pr = childByName(node, 'dpr');
        const beg = pr ? getAttrVal(childByName(pr, 'begchr'), 'val') : '(';
        const end = pr ? getAttrVal(childByName(pr, 'endchr'), 'val') : ')';
        const lMap = { '{': '\\{', '}': '\\}', '|': '|', '(': '(', ')': ')', '[': '[', ']': ']', '': '.' };
        const lb = lMap[beg] !== undefined ? lMap[beg] : (beg || '(');
        const rb = lMap[end] !== undefined ? lMap[end] : (end || ')');
        const es = childrenByName(node, 'e').map(e => ommlChildrenToLatex(e).trim());
        const sep = pr ? (getAttrVal(childByName(pr, 'sepchr'), 'val') || ',') : ',';
        return `\\left${lb}${es.join(sep)}\\right${rb}`;
      }

      case 'acc': { // Accent (vector arrow, bar, hat, dot)
        const pr = childByName(node, 'accpr');
        const chr = pr ? getAttrVal(childByName(pr, 'chr'), 'val') : '\u0302';
        const e = ommlChildrenToLatex(childByName(node, 'e')).trim();
        if (chr === '\u20D7' || chr === '→' || chr === '⃗') return `\\vec{${e}}`;
        if (chr === '\u0304' || chr === '\u0305' || chr === '¯' || chr === '‾') return `\\overline{${e}}`;
        if (chr === '\u0302' || chr === '^') return `\\hat{${e}}`;
        if (chr === '\u0307' || chr === '˙') return `\\dot{${e}}`;
        if (chr === '\u0308') return `\\ddot{${e}}`;
        if (chr === '\u0303' || chr === '~') return `\\tilde{${e}}`;
        return e;
      }

      case 'bar': {
        const e = ommlChildrenToLatex(childByName(node, 'e')).trim();
        return `\\overline{${e}}`;
      }

      case 'func': {
        const fn = ommlChildrenToLatex(childByName(node, 'fname')).trim();
        const e = ommlChildrenToLatex(childByName(node, 'e')).trim();
        const known = ['sin', 'cos', 'tan', 'cot', 'log', 'ln', 'lim', 'max', 'min', 'exp'];
        const fClean = fn.replace(/\\text\{([^}]+)\}/g, '$1').trim();
        const fOut = known.includes(fClean.toLowerCase()) ? `\\${fClean.toLowerCase()}` : fClean;
        return `${fOut} ${e}`;
      }

      case 'limlow': {
        const e = ommlChildrenToLatex(childByName(node, 'e')).trim();
        const lim = ommlChildrenToLatex(childByName(node, 'lim')).trim();
        return `${e}_{${lim}}`;
      }
      case 'limupp': {
        const e = ommlChildrenToLatex(childByName(node, 'e')).trim();
        const lim = ommlChildrenToLatex(childByName(node, 'lim')).trim();
        return `${e}^{${lim}}`;
      }

      case 'eqarr': {
        const rows = childrenByName(node, 'e').map(e => ommlChildrenToLatex(e).trim());
        return rows.join(' \\\\ ');
      }

      case 'm': { // Matrix
        const rows = childrenByName(node, 'mr').map(mr =>
          childrenByName(mr, 'e').map(e => ommlChildrenToLatex(e).trim()).join(' & ')
        );
        return `\\begin{matrix}${rows.join(' \\\\ ')}\\end{matrix}`;
      }

      case 'spr':
      case 'rpr':
      case 'npr':
      case 'dpr':
      case 'fpr':
      case 'radpr':
      case 'accpr':
      case 'barpr':
      case 'narypr':
      case 'funcpr':
      case 'mpr':
      case 'ctrlpr':
      case 'argpr':
      case 'omathparapr':
        return '';

      default:
        return ommlChildrenToLatex(node);
    }
  }

  // ---------- 1. JSON Parser (supports ```json ... ``` fences, prose wrap & unescaped LaTeX backslashes) ----------
  function stripJsonFence(rawText) {
    let s = String(rawText || '').trim();
    const fence = s.match(/```(?:json)?\s*([\s\S]*?)```/i);
    if (fence) return fence[1].trim();
    const firstObj = s.indexOf('{');
    const lastObj = s.lastIndexOf('}');
    if (firstObj >= 0 && lastObj > firstObj && (firstObj > 0 || lastObj < s.length - 1)) {
      const firstArr = s.indexOf('[');
      if (firstArr === -1 || firstObj < firstArr) return s.slice(firstObj, lastObj + 1);
    }
    return s;
  }

  function repairJsonLatexEscapes(raw) {
    // State-machine repair walking inside JSON double-quoted strings:
    // - Escapes lone backslashes in LaTeX commands (\Delta, \Omega, \circ, \underline, \,, \{, \})
    // - ALSO escapes \b, \f, \n, \r, \t when immediately followed by a letter (e.g. \frac, \text, \right, \nu, \beta)
    //   so Gemini's unescaped LaTeX never silently becomes FORMFEED/TAB/CR or throws "Bad escaped character"!
    // - Escapes raw unescaped control chars (newline/tab/CR) inside JSON strings.
    const s = String(raw || '');
    let out = '';
    let inStr = false;
    for (let i = 0; i < s.length; i++) {
      const ch = s[i];
      if (!inStr) {
        out += ch;
        if (ch === '"') inStr = true;
        continue;
      }
      if (ch === '"') {
        out += ch;
        inStr = false;
        continue;
      }
      if (ch === '\\') {
        const next = s[i + 1];
        if (next === undefined) {
          out += '\\\\';
          continue;
        }
        // Already escaped quote, backslash, or slash
        if (next === '"' || next === '\\' || next === '/') {
          out += '\\' + next;
          i++;
          continue;
        }
        // Valid 4-hex unicode escape \uXXXX
        if (next === 'u' && /^[0-9a-fA-F]{4}$/.test(s.slice(i + 2, i + 6))) {
          out += s.slice(i, i + 6);
          i += 5;
          continue;
        }
        // \b, \f, \n, \r, \t: if followed by an ASCII letter it's almost certainly a LaTeX command
        // (\beta, \frac, \forall, \neq, \nu, \right, \rho, \text, \times, \theta...)
        if ('bfnrt'.includes(next)) {
          const after = s[i + 2] || '';
          if (/[a-zA-Z]/.test(after)) {
            out += '\\\\' + next;
            i++;
            continue;
          }
          out += '\\' + next;
          i++;
          continue;
        }
        // Any other single backslash (\D, \O, \c, \s, \v, \l, \m, \p, \u without 4 hex, \,, \;, \{, \}, ...)
        out += '\\\\' + next;
        i++;
        continue;
      }
      // Raw control characters inside JSON string values
      const code = ch.charCodeAt(0);
      if (code < 0x20) {
        if (ch === '\n') out += '\\n';
        else if (ch === '\r') out += '\\r';
        else if (ch === '\t') out += '\\t';
        else out += ' ';
        continue;
      }
      out += ch;
    }
    // Remove accidental trailing commas before } or ]
    out = out.replace(/,(\s*[}\]])/g, '$1');
    return out;
  }

  function parseJsonInput(rawText) {
    let parsed;
    if (typeof rawText === 'string') {
      const cleaned = stripJsonFence(rawText);
      try {
        parsed = JSON.parse(cleaned);
      } catch (e1) {
        try {
          parsed = JSON.parse(repairJsonLatexEscapes(cleaned));
        } catch (e2) {
          // Second fallback: double-escape all lone non-quote backslashes inside repaired text
          try {
            const cleaned2 = stripJsonFence(rawText).replace(/,(\s*[}\]])/g, '$1');
            parsed = JSON.parse(repairJsonLatexEscapes(cleaned2));
          } catch (e3) {
            throw new Error('JSON không hợp lệ: ' + e1.message);
          }
        }
      }
    } else {
      parsed = rawText;
    }
    if (Array.isArray(parsed)) {
      if (!parsed.length) throw new Error('Mảng JSON trống.');
      if (parsed[0] && Array.isArray(parsed[0].questions)) {
        return parsed.map(e => global.ExamStore.normalizeExam(e));
      }
      return [global.ExamStore.normalizeExam({ title: 'Đề thi nhập từ JSON', questions: parsed })];
    }
    if (parsed && typeof parsed === 'object') {
      if (Array.isArray(parsed.exams)) {
        return parsed.exams.map(e => global.ExamStore.normalizeExam(e));
      }
      if (Array.isArray(parsed.questions)) {
        return [global.ExamStore.normalizeExam(parsed)];
      }
    }
    throw new Error('Không tìm thấy mảng "questions" trong JSON.');
  }

  // ---------- 2. Rule-based GDPT 2018 Text Parser (Anti-Jump) ----------
  function cleanLine(s) {
    return String(s || '').replace(/\u00a0/g, ' ').replace(/[ \t]+/g, ' ').trim();
  }

  function extractAnswerKeySection(lines) {
    let ansStart = -1;
    for (let i = Math.floor(lines.length * 0.4); i < lines.length; i++) {
      const l = lines[i].trim().toUpperCase();
      if (/^(BẢNG\s+)?ĐÁP\s*ÁN(\s+CHI\s+TIẾT|\s+VÀ\s+LỜI\s+GIẢI|\s+THAM\s+KHẢO)?\s*:?\s*$/.test(l)) {
        ansStart = i;
        break;
      }
    }
    if (ansStart === -1) return { bodyLines: lines, keyText: '' };
    return {
      bodyLines: lines.slice(0, ansStart),
      keyText: lines.slice(ansStart + 1).join('\n')
    };
  }

  function detectSectionFromHeading(line) {
    if (/^PHẦN\s*(I|1)\b[\s.:–-]/i.test(line) || /^PHẦN\s*(I|1)\s*$/i.test(line)) return 'mcq';
    if (/^PHẦN\s*(II|2)\b[\s.:–-]/i.test(line) || /^PHẦN\s*(II|2)\s*$/i.test(line)) return 'group-tf';
    if (/^PHẦN\s*(III|3)\b[\s.:–-]/i.test(line) || /^PHẦN\s*(III|3)\s*$/i.test(line)) return 'short';
    return null;
  }

  function isLikelyNewQuestionLine(line) {
    // Must start with "Câu N." / "Câu N:" / "Câu N)" / "Bài N." (case-insensitive)
    // Reject things like "Câu 1 và Câu 2:" or "Câu 1 của phần..."
    const m = line.match(/^(?:câu|bài)\s*(\d{1,3})\s*([.:)–-])\s*(.*)$/i);
    if (!m) return null;
    const after = m[3] || '';
    if (/^(và|đến|,|-)\s*(?:câu\s*)?\d+/i.test(after.trim())) return null;
    return { num: Number(m[1]), rest: after.trim() };
  }

  function parseTextToExam(rawText, meta = {}) {
    const warnings = [];
    const mathTypeWarnings = [];
    const normalizedText = normalizeMathSymbols(String(rawText || '').replace(/\r\n/g, '\n').replace(/\r/g, '\n'));
    const rawLines = normalizedText.split('\n').map(l => l.replace(/\u00a0/g, ' ').trimEnd());
    const { bodyLines, keyText } = extractAnswerKeySection(rawLines);

    let detectedTitle = meta.title || '';
    let detectedDuration = 50;
    const durMatch = normalizedText.match(/thời\s*gian\s*(?:làm\s*bài)?\s*[:\-]?\s*(\d{1,3})\s*phút/i);
    if (durMatch) detectedDuration = Number(durMatch[1]);
    if (!detectedTitle) {
      for (const l of bodyLines.slice(0, 8)) {
        const cl = cleanLine(l);
        if (cl.length > 4 && !/^(trang\s+\d+|đề\s*thi|mã\s*đề|\(thời gian)/i.test(cl)) {
          detectedTitle = cl.slice(0, 90);
          break;
        }
      }
    }

    let section = 'mcq';
    let lastNumInSection = 0;
    let currentContext = '';
    let currentContextRange = null;
    let currentQ = null;
    const questions = [];

    function pushCurrent() {
      if (!currentQ) return;
      if (currentQ._rawLines && currentQ._rawLines.length) {
        finalizeQuestion(currentQ, currentQ._rawLines, warnings);
      }
      // Track MathType OLE placeholders
      const qBlob = [
        currentQ.context, currentQ.text, currentQ.solution,
        ...(currentQ.options || []),
        ...((currentQ.subQuestions || []).map(s => s.text))
      ].join(' ');
      if (/\[MathType:/i.test(qBlob)) {
        mathTypeWarnings.push(`Phần ${partRoman(currentQ.type)} – Câu ${currentQ._partNum}: có công thức MathType (WMF/OLE) cần đối chiếu PDF / cắt ảnh.`);
      }
      // Flag obvious missing numerator/left-hand side in MCQ options (e.g. "A. = const.")
      if (currentQ.type === 'mcq' && (currentQ.options || []).some(o => /^\s*=/.test(o || ''))) {
        mathTypeWarnings.push(`Phần I – Câu ${currentQ._partNum}: có phương án bắt đầu bằng dấu "=" (khả năng mất phân số/biểu thức trước dấu "=" — nên đối chiếu PDF).`);
      }
      delete currentQ._rawLines;
      questions.push(currentQ);
      currentQ = null;
    }

    function partRoman(t) {
      return t === 'mcq' ? 'I' : t === 'group-tf' ? 'II' : 'III';
    }

    for (let i = 0; i < bodyLines.length; i++) {
      const line = bodyLines[i].trim();
      if (!line) continue;

      // Skip bare page numbers / footers
      if (/^trang\s*\d+(\s*\/\s*\d+)?$/i.test(line)) continue;
      if (/^\d{1,3}\s*\/\s*\d{1,3}$/.test(line)) continue;

      // Explicit Part Heading
      const nextSec = detectSectionFromHeading(line);
      if (nextSec) {
        pushCurrent();
        section = nextSec;
        lastNumInSection = 0;
        currentContext = '';
        currentContextRange = null;
        continue;
      }

      // Shared passage: "Sử dụng thông tin sau cho Câu 1, Câu 2 và Câu 3: ..."
      const ctxMatch = line.match(/^sử\s*dụng\s*(?:thông\s*tin|dữ\s*kiện|đoạn\s*văn|bảng\s*số\s*liệu)\s*sau\s*(?:cho|để\s*trả\s*lời)\s*([^:]+):(.*)$/i);
      if (ctxMatch) {
        pushCurrent();
        const nums = (ctxMatch[1].match(/\d+/g) || []).map(Number);
        currentContextRange = nums.length ? new Set(nums) : null;
        currentContext = ctxMatch[2].trim();
        let j = i + 1;
        while (j < bodyLines.length) {
          const nl = bodyLines[j].trim();
          if (isLikelyNewQuestionLine(nl) || detectSectionFromHeading(nl)) break;
          if (nl && !/^trang\s*\d+/i.test(nl)) currentContext += (currentContext ? '\n' : '') + nl;
          j++;
        }
        i = j - 1;
        continue;
      }

      // Question start check with anti-jump monotonic guard
      const qCand = isLikelyNewQuestionLine(line);
      if (qCand) {
        const qNum = qCand.num;

        // Guard 1: inside an existing question, if number is strictly smaller than lastNumInSection
        // and NOT equal to 1 (implicit new part reset), treat as stray prose inside the current question!
        if (currentQ && qNum > 1 && qNum <= lastNumInSection) {
          currentQ._rawLines.push(line);
          continue;
        }

        // Guard 2: Implicit part transition (e.g. PHẦN II / PHẦN III heading was missing/OCR-dropped!)
        if (qNum === 1 && lastNumInSection >= 3) {
          pushCurrent();
          // Peek next few lines to guess the new section type
          const peek = bodyLines.slice(i, i + 12).join('\n');
          if (/(^|\n)\s*a\)\s+/i.test(peek) && /(^|\n)\s*b\)\s+/i.test(peek)) {
            section = 'group-tf';
          } else if (/(^|\n)\s*A\.\s+/.test(peek) && /(^|\n)\s*B\.\s+/.test(peek)) {
            section = 'mcq';
          } else {
            section = 'short';
          }
          lastNumInSection = 0;
          currentContext = '';
          currentContextRange = null;
          warnings.push(`Tự nhận diện chuyển sang PHẦN ${partRoman(section)} tại Câu 1 (do tiêu đề phần không rõ).`);
        }

        // Guard 3: Detect skipped/jumped question number (e.g. Câu 5 -> Câu 7)
        if (lastNumInSection > 0 && qNum > lastNumInSection + 1) {
          warnings.push(`⚠ Nhảy số ở PHẦN ${partRoman(section)}: từ Câu ${lastNumInSection} nhảy sang Câu ${qNum} (có thể Câu ${lastNumInSection + 1} bị gộp vào câu trước hoặc thiếu chữ "Câu").`);
        }

        pushCurrent();
        lastNumInSection = qNum;
        const useCtx = currentContext && (!currentContextRange || currentContextRange.has(qNum));
        currentQ = {
          id: global.ExamStore.uid(),
          index: questions.length + 1,
          _partNum: qNum,
          type: section,
          level: '',
          context: useCtx ? currentContext : '',
          text: '',
          options: section === 'mcq' ? [] : undefined,
          subQuestions: section === 'group-tf' ? [] : undefined,
          correctAnswer: '',
          solution: '',
          points: section === 'group-tf' ? 1 : 0.25,
          chapterName: '',
          images: [],
          contextImages: [],
          solutionImages: [],
          _rawLines: qCand.rest ? [qCand.rest] : []
        };
        continue;
      }

      if (currentQ) {
        currentQ._rawLines.push(line);
      }
    }
    pushCurrent();

    if (keyText) {
      applyAnswerKey(questions, keyText, warnings);
    }
    if (meta.imageMap) {
      attachImagesFromTokens(questions, meta.imageMap);
    }
    if (!questions.length) {
      warnings.push('Không nhận diện được cấu trúc "Câu 1.", "A. B. C. D.". Vui lòng kiểm tra định dạng file nguồn.');
    }

    const allWarnings = [...warnings];
    if (mathTypeWarnings.length) {
      allWarnings.push(`Phát hiện ${mathTypeWarnings.length} câu có công thức MathType dạng OLE/WMF (trình duyệt không hiển thị trực tiếp được WMF). Gợi ý: mở bản PDF gốc ở khung bên trái để cắt ảnh đính kèm!`);
    }
    if (meta.ommlCount > 0) {
      allWarnings.push(`✓ Đã tự chuyển đổi ${meta.ommlCount} công thức Word Equation (OMML) sang LaTeX.`);
    }

    const exam = global.ExamStore.normalizeExam({
      title: detectedTitle || meta.title || 'Đề thi mới',
      subject: meta.subject || '',
      grade: meta.grade || '12',
      category: meta.category || 'Chung',
      durationMinutes: detectedDuration,
      source: meta.source || '',
      questions: questions.map(q => {
        const copy = { ...q };
        delete copy._partNum;
        return copy;
      })
    });

    return { exam, warnings: allWarnings, keyFound: Boolean(keyText), mathTypeCount: mathTypeWarnings.length, ommlCount: meta.ommlCount || 0 };
  }

  function finalizeQuestion(q, lines, warnings) {
    const solIdx = lines.findIndex(l => /^(lời\s*giải|hướng\s*dẫn\s*giải|giải\s*thích)\s*[:.]/i.test(l));
    let workLines = lines;
    if (solIdx >= 0) {
      const solLines = lines.slice(solIdx);
      solLines[0] = solLines[0].replace(/^(lời\s*giải|hướng\s*dẫn\s*giải|giải\s*thích)\s*[:.]\s*/i, '');
      q.solution = solLines.join('\n').trim();
      workLines = lines.slice(0, solIdx);
    }

    let inlineAns = '';
    workLines = workLines.filter(l => {
      const m = l.match(/^(?:đáp\s*(?:án|số)|kết\s*quả|chọn)\s*[:.]?\s*(.+)$/i);
      if (m && l.length < 60) {
        inlineAns = m[1].trim();
        return false;
      }
      return true;
    });

    // Also catch trailing inline "Đáp số: xxx" attached at the end of a line without newline
    if (!inlineAns && workLines.length) {
      const last = workLines[workLines.length - 1];
      const tm = last.match(/\s+(?:đáp\s*(?:án|số)|kết\s*quả)\s*[:.]\s*([+-]?\d+(?:[.,]\d+)?(?:\s*\|\s*[+-]?\d+(?:[.,]\d+)?)*)\s*\.?\s*$/i);
      if (tm) {
        inlineAns = tm[1].trim();
        workLines[workLines.length - 1] = last.slice(0, tm.index).trim();
      }
    }

    const fullText = workLines.join('\n');

    if (q.type === 'mcq') {
      // Stricter option split: require start-of-line OR >=2 spaces/tab OR sentence boundary before A/B/C/D
      const optRegex = /(^|\n|\t| {2,}|[.?!;:]\s+)(\*?)\s*(?:@@ANS@@\s*)?([A-D])\s*(?:@@ANS@@\s*)?[.)]\s*(?:@@ANS@@\s*)?/g;
      const matches = [];
      let m;
      while ((m = optRegex.exec(fullText)) !== null) {
        const letter = m[3].toUpperCase();
        const expected = LETTERS[matches.length];
        if (letter === expected) {
          matches.push({
            letter,
            star: m[2] === '*' || /@@ANS@@/.test(m[0]),
            start: m.index + m[1].length,
            contentStart: m.index + m[0].length
          });
        }
      }
      // Fallback: looser split if strict found < 4 (e.g. single space between columns from PDF)
      if (matches.length < 4) {
        matches.length = 0;
        const looseRx = /(^|[\s\n])(\*?)\s*(?:@@ANS@@\s*)?([A-D])\s*(?:@@ANS@@\s*)?[.)]\s*(?:@@ANS@@\s*)?/g;
        while ((m = looseRx.exec(fullText)) !== null) {
          const letter = m[3].toUpperCase();
          if (letter === LETTERS[matches.length]) {
            matches.push({
              letter,
              star: m[2] === '*' || /@@ANS@@/.test(m[0]),
              start: m.index + m[1].length,
              contentStart: m.index + m[0].length
            });
          }
        }
      }

      if (matches.length >= 2) {
        q.text = reflowWrappedLines(fullText.slice(0, matches[0].start).replace(/@@ANS@@/g, ''));
        const opts = [];
        let markedIdx = -1;
        for (let k = 0; k < matches.length; k++) {
          const end = k + 1 < matches.length ? matches[k + 1].start : fullText.length;
          let txt = fullText.slice(matches[k].contentStart, end);
          const hasAnsToken = /@@ANS@@/.test(txt);
          if (hasAnsToken) txt = txt.replace(/@@ANS@@/g, '');
          txt = reflowWrappedLines(txt).replace(/\n+/g, ' ').trim();
          if (matches[k].star || hasAnsToken) markedIdx = k;
          opts.push(txt);
        }
        while (opts.length < 4) opts.push('');
        q.options = opts.slice(0, 4);
        if (markedIdx >= 0) q.correctAnswer = q.options[markedIdx];
        else if (inlineAns) {
          const lm = inlineAns.match(/^([A-D])\b/i);
          if (lm) {
            const idx = LETTERS.indexOf(lm[1].toUpperCase());
            if (idx >= 0 && q.options[idx]) q.correctAnswer = q.options[idx];
          }
        }
      } else {
        q.text = reflowWrappedLines(fullText.replace(/@@ANS@@/g, ''));
        q.options = ['', '', '', ''];
        warnings.push(`Câu ${q._partNum || q.index} (Phần I): không tách đủ 4 phương án A–D.`);
      }
    } else if (q.type === 'group-tf') {
      const subRegex = /(^|\n)\s*(\*?)\s*(?:@@ANS@@\s*)?([a-d])\s*(?:@@ANS@@\s*)?\)\s*(?:@@ANS@@\s*)?/gi;
      const matches = [];
      let m;
      while ((m = subRegex.exec(fullText)) !== null) {
        const ch = m[3].toLowerCase();
        if (ch === SUB_LETTERS[matches.length]) {
          matches.push({
            letter: ch,
            star: m[2] === '*' || /@@ANS@@/.test(m[0]),
            start: m.index + m[1].length,
            contentStart: m.index + m[0].length
          });
        }
      }
      if (matches.length >= 2) {
        q.text = reflowWrappedLines(fullText.slice(0, matches[0].start).replace(/@@ANS@@/g, ''));
        q.subQuestions = [];
        let anyMarked = false;
        const temp = [];
        for (let k = 0; k < matches.length; k++) {
          const end = k + 1 < matches.length ? matches[k + 1].start : fullText.length;
          let txt = fullText.slice(matches[k].contentStart, end);
          const marked = matches[k].star || /@@ANS@@/.test(txt);
          if (marked) anyMarked = true;
          txt = reflowWrappedLines(txt.replace(/@@ANS@@/g, '')).replace(/\n+/g, ' ').trim();
          temp.push({ text: txt, marked });
        }
        // Quy ước: nếu trong câu có ÍT NHẤT 1 ý được gạch chân/đánh dấu -> ý đánh dấu là Đúng (True),
        // các ý KHÔNG gạch chân tự động là Sai (False). Nếu không ý nào đánh dấu -> để trống '' để soát tay.
        for (const it of temp) {
          q.subQuestions.push({
            id: global.ExamStore.uid(),
            text: it.text,
            level: '',
            correctAnswer: anyMarked ? (it.marked ? 'True' : 'False') : ''
          });
        }
      } else {
        q.text = reflowWrappedLines(fullText.replace(/@@ANS@@/g, ''));
        warnings.push(`Câu ${q._partNum || q.index} (Phần II): không tách đủ 4 ý a), b), c), d).`);
      }
    } else {
      q.text = reflowWrappedLines(fullText.replace(/@@ANS@@/g, ''));
      if (inlineAns) {
        // Giữ số sạch (cho phép dấu âm & nhiều đáp án ngăn cách bởi "|")
        q.correctAnswer = inlineAns.replace(/\s+/g, '').replace(/\.$/, '').replace(/,/g, '.');
      }
    }
    if (q.context) q.context = reflowWrappedLines(q.context);
    if (q.solution) q.solution = reflowWrappedLines(q.solution);
  }

  function applyAnswerKey(questions, keyText, warnings) {
    const mcqQs = questions.filter(q => q.type === 'mcq');
    const tfQs = questions.filter(q => q.type === 'group-tf');
    const shortQs = questions.filter(q => q.type === 'short');

    const parts = keyText.split(/PHẦN\s*(I{1,3}|[1-3])\b/i);
    if (parts.length > 1) {
      for (let i = 1; i < parts.length; i += 2) {
        const p = parts[i].toUpperCase();
        const txt = parts[i + 1] || '';
        if (p === 'I' || p === '1') {
          const rx = /(\d+)\s*[.:–\-\s]\s*([A-D])\b/gi;
          let m;
          while ((m = rx.exec(txt)) !== null) {
            const q = mcqQs[Number(m[1]) - 1];
            const idx = LETTERS.indexOf(m[2].toUpperCase());
            if (q && q.options && q.options[idx]) q.correctAnswer = q.options[idx];
          }
        } else if (p === 'II' || p === '2') {
          const qBlocks = txt.split(/(?=(?:^|\n)\s*\d+\s*[.:–\-])/);
          for (const blk of qBlocks) {
            const qm = blk.match(/^\s*(\d+)\s*[.:–\-]\s*([\s\S]+)$/);
            if (!qm) continue;
            const q = tfQs[Number(qm[1]) - 1];
            if (!q || !q.subQuestions) continue;
            const body = qm[2];
            const subRx = /([a-d])\s*[.):–\-]?\s*(Đúng|Sai|Đ|S|T|F)(?=\s|$|[,;./–\-])/gi;
            let sm, matchedAny = false;
            while ((sm = subRx.exec(body)) !== null) {
              const si = SUB_LETTERS.indexOf(sm[1].toLowerCase());
              const v = /^(đ|t)/i.test(sm[2]) ? 'True' : 'False';
              if (q.subQuestions[si]) { q.subQuestions[si].correctAnswer = v; matchedAny = true; }
            }
            if (!matchedAny) {
              const seqRx = /(Đúng|Sai|Đ|S|T|F)(?=\s|$|[,;./–\-])/gi;
              const vals = [];
              let xm;
              while ((xm = seqRx.exec(body)) !== null) vals.push(/^(đ|t)/i.test(xm[1]) ? 'True' : 'False');
              vals.slice(0, 4).forEach((v, si) => { if (q.subQuestions[si]) q.subQuestions[si].correctAnswer = v; });
            }
          }
          const rxCompact = /(\d+)\s*([a-d])\s*[.):–\-]?\s*(Đúng|Sai|Đ|S|T|F)(?=\s|$|[,;./–\-])/gi;
          let m;
          while ((m = rxCompact.exec(txt)) !== null) {
            const q = tfQs[Number(m[1]) - 1];
            const si = SUB_LETTERS.indexOf(m[2].toLowerCase());
            const v = /^(đ|t)/i.test(m[3]) ? 'True' : 'False';
            if (q && q.subQuestions && q.subQuestions[si]) q.subQuestions[si].correctAnswer = v;
          }
        } else if (p === 'III' || p === '3') {
          const rxShort = /(\d+)\s*[.:–\-]\s*([+-]?\d+(?:[.,]\d+)?)/g;
          let m;
          while ((m = rxShort.exec(txt)) !== null) {
            const q = shortQs[Number(m[1]) - 1];
            if (q) q.correctAnswer = m[2].replace(',', '.');
          }
        }
      }
    } else {
      const rx = /(\d+)\s*[.:–\-]\s*([A-D])\b/gi;
      let m, count = 0;
      while ((m = rx.exec(keyText)) !== null) {
        const q = mcqQs[Number(m[1]) - 1];
        const idx = LETTERS.indexOf(m[2].toUpperCase());
        if (q && q.options && q.options[idx]) { q.correctAnswer = q.options[idx]; count++; }
      }
      if (!count) warnings.push('Tìm thấy mục Đáp án nhưng chưa tự khớp được định dạng.');
    }
  }

  function attachImagesFromTokens(questions, imageMap) {
    const tokenRx = /@@IMG_(\d+)@@/g;
    for (const q of questions) {
      q.context = (q.context || '').replace(tokenRx, (_, id) => {
        if (imageMap[id]) q.contextImages.push({ id: global.ExamStore.uid(), src: imageMap[id], caption: '', width: 100 });
        return '';
      }).trim();
      q.text = (q.text || '').replace(tokenRx, (_, id) => {
        if (imageMap[id]) q.images.push({ id: global.ExamStore.uid(), src: imageMap[id], caption: '', width: 100 });
        return '';
      }).trim();
      q.solution = (q.solution || '').replace(tokenRx, (_, id) => {
        if (imageMap[id]) q.solutionImages.push({ id: global.ExamStore.uid(), src: imageMap[id], caption: '', width: 100 });
        return '';
      }).trim();
      if (Array.isArray(q.options)) {
        q.options = q.options.map(o => o.replace(tokenRx, '').trim());
      }
    }
  }

  // ---------- 3. DOCX XML Parser (JSZip + OMML->LaTeX + MathType OLE + Mammoth fallback) ----------
  function isRedHex(hex) {
    if (!hex || hex.toLowerCase() === 'auto') return false;
    const h = hex.replace('#', '');
    if (h.length !== 6) return false;
    const r = parseInt(h.slice(0, 2), 16);
    const g = parseInt(h.slice(2, 4), 16);
    const b = parseInt(h.slice(4, 6), 16);
    return r >= 170 && g <= 90 && b <= 90;
  }

  function guessImageMime(filename) {
    const ext = (filename.split('.').pop() || '').toLowerCase();
    if (ext === 'png') return 'image/png';
    if (ext === 'jpg' || ext === 'jpeg') return 'image/jpeg';
    if (ext === 'gif') return 'image/gif';
    if (ext === 'webp') return 'image/webp';
    if (ext === 'svg') return 'image/svg+xml';
    if (ext === 'bmp') return 'image/bmp';
    if (ext === 'wmf' || ext === 'emf') return null; // Not renderable in browser directly
    return null;
  }

  async function parseDocxWithJSZip(file) {
    const buf = await file.arrayBuffer();
    const zip = await global.JSZip.loadAsync(buf);
    const docXmlFile = zip.file('word/document.xml');
    if (!docXmlFile) throw new Error('File DOCX không chứa word/document.xml.');
    const docXmlText = await docXmlFile.async('text');
    const docXml = new DOMParser().parseFromString(docXmlText, 'application/xml');

    // Load relationships (rId -> target path in word/...)
    const rels = {};
    const relsFile = zip.file('word/_rels/document.xml.rels');
    if (relsFile) {
      const relsXml = new DOMParser().parseFromString(await relsFile.async('text'), 'application/xml');
      const relNodes = relsXml.getElementsByTagName('Relationship');
      for (let i = 0; i < relNodes.length; i++) {
        const id = relNodes[i].getAttribute('Id');
        const target = relNodes[i].getAttribute('Target');
        if (id && target) rels[id] = target.startsWith('/') ? target.slice(1) : 'word/' + target.replace(/^\.\//, '');
      }
    }

    const imageMap = {};
    let imgCounter = 0;
    let ommlCount = 0;
    let oleMathTypeCount = 0;

    async function loadEmbeddedImage(rId) {
      const target = rels[rId];
      if (!target) return null;
      const mime = guessImageMime(target);
      if (!mime) return { unsupported: true, target };
      const f = zip.file(target);
      if (!f) return null;
      const b64 = await f.async('base64');
      const id = String(++imgCounter);
      imageMap[id] = `data:${mime};base64,${b64}`;
      return { token: `@@IMG_${id}@@` };
    }

    async function walkParagraph(pNode) {
      let line = '';
      for (let i = 0; i < pNode.childNodes.length; i++) {
        const c = pNode.childNodes[i];
        if (c.nodeType !== 1) continue;
        const tag = localName(c);

        if (tag === 'omathpara' || tag === 'omath') {
          const latex = ommlNodeToLatex(c);
          if (latex) {
            ommlCount++;
            line += ` $${latex}$ `;
          }
          continue;
        }
        if (tag === 'hyperlink' || tag === 'sdt' || tag === 'sdtcontent' || tag === 'smarttag') {
          line += await walkParagraph(c);
          continue;
        }
        if (tag === 'r') {
          const rPr = childByName(c, 'rpr');
          const hasUnderline = rPr && childByName(rPr, 'u') && getAttrVal(childByName(rPr, 'u'), 'val') !== 'none';
          const colorNode = rPr ? childByName(rPr, 'color') : null;
          const isRed = colorNode && isRedHex(getAttrVal(colorNode, 'val'));
          const vertNode = rPr ? childByName(rPr, 'vertalign') : null;
          const vert = vertNode ? getAttrVal(vertNode, 'val') : '';
          const fontNode = rPr ? childByName(rPr, 'rfonts') : null;
          const fontName = fontNode ? (getAttrVal(fontNode, 'ascii') || getAttrVal(fontNode, 'hAnsi') || '') : '';
          const isSymbolFont = /symbol|mt extra|mathtype/i.test(fontName);

          let runTxt = '';
          for (let j = 0; j < c.childNodes.length; j++) {
            const rc = c.childNodes[j];
            if (rc.nodeType !== 1) continue;
            const rt = localName(rc);
            if (rt === 't') runTxt += rc.textContent || '';
            else if (rt === 'tab') runTxt += '   ';
            else if (rt === 'br') runTxt += '\n';
            else if (rt === 'sym') {
              const chHex = getAttrVal(rc, 'char');
              if (chHex) {
                const code = parseInt(chHex, 16);
                if (!Number.isNaN(code)) runTxt += normalizeMathSymbols(String.fromCharCode(code));
              }
            } else if (rt === 'object') {
              // MathType OLE Object!
              const oleObj = rc.getElementsByTagName('o:OLEObject')[0] || rc.getElementsByTagName('OLEObject')[0];
              const progId = oleObj ? (oleObj.getAttribute('ProgID') || '') : '';
              const imgData = rc.getElementsByTagName('v:imagedata')[0] || rc.getElementsByTagName('imagedata')[0];
              const rId = imgData ? (imgData.getAttribute('r:id') || imgData.getAttribute('o:relid') || '') : '';
              if (/equation|mathtype/i.test(progId) || rId) {
                const loaded = rId ? await loadEmbeddedImage(rId) : null;
                if (loaded && loaded.token) {
                  runTxt += ` ${loaded.token} `;
                } else {
                  oleMathTypeCount++;
                  runTxt += ' [MathType: xem PDF] ';
                }
              }
            } else if (rt === 'drawing' || rt === 'pict') {
              const blips = rc.getElementsByTagName('*');
              let foundImg = false;
              for (let k = 0; k < blips.length; k++) {
                const bn = localName(blips[k]);
                if (bn === 'blip' || bn === 'imagedata') {
                  const rId = blips[k].getAttribute('r:embed') || blips[k].getAttribute('r:id') || blips[k].getAttribute('r:link');
                  if (rId) {
                    const loaded = await loadEmbeddedImage(rId);
                    if (loaded && loaded.token) { runTxt += ` ${loaded.token} `; foundImg = true; }
                    else if (loaded && loaded.unsupported) { oleMathTypeCount++; runTxt += ' [MathType: xem PDF] '; foundImg = true; }
                  }
                }
              }
              if (!foundImg && rt === 'pict' && /equation/i.test(rc.innerHTML || '')) {
                oleMathTypeCount++;
                runTxt += ' [MathType: xem PDF] ';
              }
            }
          }

          if (isSymbolFont && runTxt) {
            runTxt = runTxt.split('').map(ch => SYMBOL_PUA_MAP[String.fromCharCode(0xF000 + (ch.charCodeAt(0) & 0xFF))] || ch).join('');
          }

          // Preserve Word superscripts / subscripts as compact LaTeX when short!
          const trimmed = runTxt.trim();
          if (trimmed && vert === 'superscript') {
            if (trimmed === 'o' || trimmed === '°' || trimmed === '∘' || trimmed === '◦' || trimmed === '⁰') runTxt = '°';
            else runTxt = `$^{${trimmed}}$`;
          } else if (trimmed && vert === 'subscript') {
            runTxt = `$_{${trimmed}}$`;
          }

          // Mark underlined or red option labels:
          // - Phần I (MCQ): A. / B. / C. / D. (gạch chân chữ cái hoặc cả dòng bắt đầu bằng A./B./C./D.)
          // - Phần II (Đ/S): a) / b) / c) / d) (gạch chân ý đúng -> True; không gạch chân -> False)
          if (hasUnderline || isRed) {
            if (/^[A-D]\s*[.)]?$/.test(trimmed) || /^[A-D]\s*[.)]\s+/.test(trimmed)) {
              runTxt = runTxt + ' @@ANS@@ ';
            } else if (/^[a-d]\s*\)?$/.test(trimmed) && hasUnderline) {
              runTxt = runTxt + ' @@ANS@@ ';
            } else if (/^[a-d]\s*\)\s+/.test(trimmed)) {
              runTxt = runTxt + ' @@ANS@@ ';
            }
          }
          line += runTxt;
        }
      }
      return line;
    }

    const body = docXml.getElementsByTagNameNS('*', 'body')[0] || docXml.getElementsByTagName('w:body')[0];
    if (!body) throw new Error('Không đọc được phần nội dung Word.');

    const lines = [];
    for (let i = 0; i < body.childNodes.length; i++) {
      const node = body.childNodes[i];
      if (node.nodeType !== 1) continue;
      const tag = localName(node);
      if (tag === 'p') {
        const l = await walkParagraph(node);
        if (l.trim()) lines.push(l);
      } else if (tag === 'tbl') {
        const trs = childrenByName(node, 'tr');
        for (const tr of trs) {
          const tcs = childrenByName(tr, 'tc');
          const cells = [];
          for (const tc of tcs) {
            const ps = childrenByName(tc, 'p');
            const cParts = [];
            for (const p of ps) {
              const t = (await walkParagraph(p)).trim();
              if (t) cParts.push(t);
            }
            cells.push(cParts.join(' '));
          }
          if (cells.some(Boolean)) lines.push('| ' + cells.join(' | ') + ' |');
        }
      }
    }

    const titleFromFile = file.name.replace(/\.docx$/i, '').replace(/[_-]+/g, ' ').trim();
    const parsed = parseTextToExam(lines.join('\n'), {
      title: titleFromFile,
      source: file.name,
      imageMap,
      ommlCount
    });
    parsed.extractedImages = Object.values(imageMap);
    if (oleMathTypeCount > 0 && !parsed.warnings.some(w => w.includes('MathType'))) {
      parsed.warnings.push(`Phát hiện ${oleMathTypeCount} đối tượng MathType OLE (WMF/EMF) — hãy mở file PDF gốc để cắt ảnh gắn lại.`);
    }
    return parsed;
  }

  async function parseDocxFile(file) {
    if (global.JSZip) {
      return parseDocxWithJSZip(file);
    }
    if (!global.mammoth) {
      throw new Error('Chưa tải được thư viện JSZip / Mammoth.js (kiểm tra kết nối mạng).');
    }
    // Fallback to Mammoth if JSZip unavailable
    const arrayBuffer = await file.arrayBuffer();
    const imageMap = {};
    let imgCounter = 0;
    const result = await global.mammoth.convertToHtml(
      { arrayBuffer },
      {
        convertImage: global.mammoth.images.imgElement(async function (image) {
          const b64 = await image.read('base64');
          const id = String(++imgCounter);
          imageMap[id] = 'data:' + image.contentType + ';base64,' + b64;
          return { src: '@@IMG_SRC_' + id + '@@' };
        }),
        styleMap: ['u => u', 'b => strong']
      }
    );
    const doc = new DOMParser().parseFromString(result.value, 'text/html');
    doc.querySelectorAll('img').forEach(img => {
      const m = (img.getAttribute('src') || '').match(/@@IMG_SRC_(\d+)@@/);
      img.replaceWith(document.createTextNode(m ? ` @@IMG_${m[1]}@@ ` : ''));
    });
    doc.querySelectorAll('u').forEach(el => {
      const t = el.textContent.trim();
      if (/^[A-D]\s*[.)]?$/.test(t) || /^[A-D]\s*[.)]\s+/.test(t) || /^[a-d]\s*\)/.test(t)) {
        el.textContent += ' @@ANS@@ ';
      }
    });
    const lines = [];
    doc.body.childNodes.forEach(n => { if ((n.textContent || '').trim()) lines.push(n.textContent); });
    const titleFromFile = file.name.replace(/\.docx$/i, '').replace(/[_-]+/g, ' ').trim();
    const parsed = parseTextToExam(lines.join('\n'), { title: titleFromFile, source: file.name, imageMap });
    parsed.extractedImages = Object.values(imageMap);
    return parsed;
  }

  // ---------- 4. PDF Parser (PDF.js + Header/Footer Strip + Baseline Sub/Sup Merge) ----------
  async function loadPdfDocument(file) {
    if (!global.pdfjsLib) {
      throw new Error('Chưa tải được thư viện PDF.js (kiểm tra kết nối mạng).');
    }
    if (!global.pdfjsLib.GlobalWorkerOptions.workerSrc) {
      global.pdfjsLib.GlobalWorkerOptions.workerSrc =
        'https://cdn.jsdelivr.net/npm/pdfjs-dist@3.11.174/build/pdf.worker.min.js';
    }
    const buf = await file.arrayBuffer();
    return global.pdfjsLib.getDocument({ data: buf }).promise;
  }

  function normHeaderSig(line) {
    return line.toLowerCase().replace(/\d+/g, '#').replace(/[^\p{L}#\s]/gu, '').replace(/\s+/g, ' ').trim();
  }

  function isMathTokenText(s) {
    const t = String(s || '').trim();
    if (!t || t.length > 14) return false;
    // Reject Vietnamese prose words with diacritics > 2 chars
    if (/[àáảãạăằắẳẵặâầấẩẫậèéẻẽẹêềếểễệìíỉĩịòóỏõọôồốổỗộơờớởỡợùúủũụưừứửữựỳýỷỹỵđ]/i.test(t) && t.length > 2) return false;
    if (/^[A-D]\.$/.test(t)) return false;
    return /^[A-Za-z0-9Δμλρπασβγφωθ+\-−=().*/,'_^{}]+$/.test(t);
  }

  function mergeCloseTokensInRow(items) {
    const sorted = [...items].sort((a, b) => a.x - b.x);
    const groups = [];
    for (const it of sorted) {
      const prev = groups[groups.length - 1];
      if (prev && (it.x - prev.endX) <= 5) {
        prev.text += it.str;
        prev.endX = Math.max(prev.endX, it.x + it.width);
        prev.centerX = (prev.x + prev.endX) / 2;
      } else {
        groups.push({
          x: it.x,
          endX: it.x + (it.width || 6),
          centerX: it.x + (it.width || 6) / 2,
          text: it.str,
          rawItems: [it]
        });
      }
    }
    return groups;
  }

  function reconstructFractionsOnPage(rows, medH) {
    // Helper: identify sparse math-only rows (candidate numerator/denominator rows)
    const isSparseMathRow = (r) => {
      if (!r.items.length || r.items.length > 12) return false;
      const fullTxt = r.items.map(i => i.str).join(' ').trim();
      if (/^(PHẦN|Câu|Bài|Trang)/i.test(fullTxt)) return false;
      // Avoid touching normal option rows like "A. 620 kJ.  B. 760 kJ."
      if (/\b[A-D]\./.test(fullTxt)) return false;
      if (/=\s*const/i.test(fullTxt)) return false;
      return r.items.every(i => isMathTokenText(i.str));
    };

    rows.sort((a, b) => b.y - a.y);
    const consumedRows = new Set();

    // Scan each main row (center of potential fraction)
    for (let mi = 0; mi < rows.length; mi++) {
      if (consumedRows.has(mi)) continue;
      const mainR = rows[mi];
      if (isSparseMathRow(mainR) && mainR.items.length <= 3) continue;

      // Find candidate numerator row(s) slightly above and denominator row(s) slightly below
      const numCands = [];
      const denCands = [];
      for (let oi = 0; oi < rows.length; oi++) {
        if (oi === mi || consumedRows.has(oi)) continue;
        const r = rows[oi];
        if (!isSparseMathRow(r)) continue;
        const dy = r.y - mainR.y;
        if (dy > medH * 0.22 && dy < medH * 1.55) numCands.push({ idx: oi, row: r });
        else if (dy < -medH * 0.22 && dy > -medH * 1.55) denCands.push({ idx: oi, row: r });
      }
      if (!numCands.length || !denCands.length) continue;

      // Merge close items into logical numerator/denominator chunks (e.g. "p" + "V" -> "pV")
      const nums = [];
      for (const nc of numCands) {
        for (const g of mergeCloseTokensInRow(nc.row.items)) {
          nums.push({ ...g, rowIdx: nc.idx, used: false });
        }
      }
      const dens = [];
      for (const dc of denCands) {
        for (const g of mergeCloseTokensInRow(dc.row.items)) {
          dens.push({ ...g, rowIdx: dc.idx, used: false });
        }
      }

      // Match numerator & denominator chunks aligned on the same X column!
      for (const num of nums) {
        let bestDen = null, bestDx = Infinity;
        for (const den of dens) {
          if (den.used) continue;
          const overlapX = Math.min(num.endX, den.endX) - Math.max(num.x, den.x);
          const dx = Math.abs(num.centerX - den.centerX);
          const tol = Math.max(18, (num.endX - num.x) + (den.endX - den.x));
          if ((overlapX >= -4 || dx <= tol * 0.65) && dx < bestDx) {
            bestDx = dx;
            bestDen = den;
          }
        }
        if (bestDen) {
          num.used = true;
          bestDen.used = true;
          const xPos = Math.min(num.x, bestDen.x);
          const width = Math.max(num.endX, bestDen.endX) - xPos;
          const fracLatex = `$\\frac{${num.text.trim()}}{${bestDen.text.trim()}}$`;
          mainR.items.push({
            x: xPos,
            y: mainR.y,
            h: medH,
            width: Math.max(width, 10),
            str: fracLatex,
            _isFrac: true
          });
        }
      }

      // Remove consumed chunks from their original rows
      const updateRowAfterConsume = (list) => {
        const byRow = {};
        for (const g of list) {
          if (!byRow[g.rowIdx]) byRow[g.rowIdx] = [];
          byRow[g.rowIdx].push(g);
        }
        for (const [rIdxStr, groups] of Object.entries(byRow)) {
          const rIdx = Number(rIdxStr);
          const remaining = [];
          for (const g of groups) {
            if (!g.used) remaining.push(...g.rawItems);
          }
          if (remaining.length === 0) consumedRows.add(rIdx);
          else rows[rIdx].items = remaining;
        }
      };
      updateRowAfterConsume(nums);
      updateRowAfterConsume(dens);
    }

    return rows.filter((_, i) => !consumedRows.has(i));
  }

  async function extractTextFromPdfDoc(pdfDoc) {
    const rawPages = [];

    for (let p = 1; p <= pdfDoc.numPages; p++) {
      const page = await pdfDoc.getPage(p);
      const vp = page.getViewport({ scale: 1 });
      const tc = await page.getTextContent();

      const heights = tc.items.map(it => Math.abs(it.height || it.transform[3] || 10)).filter(h => h > 2 && h < 40).sort((a, b) => a - b);
      const medH = heights.length ? heights[Math.floor(heights.length / 2)] : 11;
      const baseTol = Math.max(3.2, medH * 0.34);
      const subSupTol = Math.max(6.5, medH * 0.78);

      // First pass: group ALL items into tight baseline rows (keeps fraction num/den separate!)
      let rows = [];
      for (const item of tc.items) {
        if (!item.str || !item.str.trim()) continue;
        const x = item.transform[4];
        const y = item.transform[5];
        const h = Math.abs(item.height || item.transform[3] || medH);
        const obj = { x, y, h, str: item.str, width: item.width || 0 };
        let row = rows.find(r => Math.abs(r.y - y) <= baseTol);
        if (!row) {
          row = { y, items: [] };
          rows.push(row);
        }
        row.items.push(obj);
      }

      // Second pass FIRST: reconstruct 2D stacked MathType fractions (e.g. p/T, V/T, pV/T) by X-alignment!
      // Running this BEFORE sup/sub attachment ensures fraction numerators/denominators aren't swallowed as ^{p} or _{T}.
      rows = reconstructFractionsOnPage(rows, medH);

      // Third pass: merge remaining small superscript/subscript rows/items onto their nearest main baseline row
      const isMainRow = (r) => r.items.some(it => it.h >= medH * 0.80 || it._isFrac);
      const mainRows = rows.filter(isMainRow);
      const supSubRows = rows.filter(r => !isMainRow(r));
      const keptSupSubRows = [];

      for (const sr of supSubRows) {
        const leftover = [];
        for (const sm of sr.items) {
          if (sm.str.trim().length > 6 || !mainRows.length) { leftover.push(sm); continue; }
          let best = null, bestDist = Infinity;
          for (const mr of mainRows) {
            const d = Math.abs(mr.y - sm.y);
            if (d <= subSupTol && d < bestDist) { bestDist = d; best = mr; }
          }
          if (best) {
            const dy = sm.y - best.y;
            const t = sm.str.trim();
            const hasLeftNeighbor = best.items.some(it => it.x < sm.x && (sm.x - (it.x + it.width)) < medH * 1.6 && it.str.trim().length > 0);
            if (hasLeftNeighbor && dy > medH * 0.16) {
              if (/^[o°∘◦⁰]$/.test(t)) {
                sm.str = '°';
              } else {
                sm.str = `^{${t}}`;
              }
              sm._isSupSub = true;
            } else if (hasLeftNeighbor && dy < -medH * 0.16) {
              sm.str = `_{${t}}`;
              sm._isSupSub = true;
            }
            best.items.push(sm);
          } else {
            leftover.push(sm);
          }
        }
        if (leftover.length) keptSupSubRows.push({ y: sr.y, items: leftover });
      }
      // Also merge inline small superscript/subscript items that were slightly within baseTol or close inside mainRows
      rows = [...mainRows, ...keptSupSubRows];

      rows.sort((a, b) => b.y - a.y);
      const pageLines = rows.map(r => {
        r.items.sort((a, b) => a.x - b.x);
        // Tag inline raised/lowered small glyphs inside same row (e.g. 10^5 inside same baselineTol)
        const baseY = (() => {
          const bigs = r.items.filter(it => it.h >= medH * 0.85 && !it._isFrac).map(it => it.y).sort((a, b) => a - b);
          return bigs.length ? bigs[Math.floor(bigs.length / 2)] : r.y;
        })();
        let line = '';
        let lastEnd = null;
        for (const it of r.items) {
          let s = it.str;
          const isSmallInline = !it._isSupSub && !it._isFrac && it.h < medH * 0.78 && s.trim().length <= 5 && lastEnd !== null;
          if (isSmallInline) {
            const dy = it.y - baseY;
            const t = s.trim();
            if (dy > medH * 0.15) {
              s = /^[o0°∘◦⁰]$/.test(t) ? '°' : `^{${t}}`;
              it._isSupSub = true;
            } else if (dy < -medH * 0.15) {
              s = `_{${t}}`;
              it._isSupSub = true;
            }
          }
          if (lastEnd !== null) {
            if (it._isSupSub) {
              // No extra space before superscript / subscript
            } else if (it.x - lastEnd > 2.5) {
              line += it.x - lastEnd > 14 ? '   ' : ' ';
            }
          }
          line += s;
          lastEnd = it.x + it.width;
        }
        // Fuse clean inline superscript/subscript into LaTeX for KaTeX readability
        let text = line.trim()
          .replace(/(\d+(?:[.,]\d+)?)\s*[.×·]\s*10\^\{([^}]+)\}/g, (_, c, e) => `$${c.replace(',', '{,}')} \\cdot 10^{${e}}$`)
          .replace(/(?<!\\cdot\s)10\^\{([^}]+)\}/g, (m, e, offset, full) => {
            const before = full.slice(Math.max(0, offset - 12), offset);
            return /\\cdot\s*$/.test(before) ? m : `$10^{${e}}$`;
          })
          .replace(/\b(cm|dm|mm|km|m|s)\^\{([+-]?\d+)\}/g, (_, u, e) => `$\\text{${u}}^{${e}}$`)
          .replace(/\b([a-zA-Z])_\{([^}]+)\}/g, (_, v, sub) => `$${v}_{${sub}}$`)
          .replace(/°\s*C\b/g, '°C');
        text = normalizeMathSymbols(text);
        return {
          y: r.y,
          relY: r.y / (vp.height || 842),
          text
        };
      }).filter(l => l.text);

      rawPages.push(pageLines);
    }

    // Auto-detect & strip repeating page headers/footers across pages!
    const topSigCount = {};
    const botSigCount = {};
    if (rawPages.length >= 2) {
      for (const pl of rawPages) {
        const seenTop = new Set(), seenBot = new Set();
        for (const l of pl) {
          const sig = normHeaderSig(l.text);
          if (!sig) continue;
          if (l.relY > 0.90 && !seenTop.has(sig)) { topSigCount[sig] = (topSigCount[sig] || 0) + 1; seenTop.add(sig); }
          if (l.relY < 0.09 && !seenBot.has(sig)) { botSigCount[sig] = (botSigCount[sig] || 0) + 1; seenBot.add(sig); }
        }
      }
    }

    const pagesText = rawPages.map(pl => {
      return pl.filter(l => {
        const sig = normHeaderSig(l.text);
        if (rawPages.length >= 2) {
          if (l.relY > 0.90 && topSigCount[sig] >= Math.min(2, rawPages.length)) return false;
          if (l.relY < 0.09 && botSigCount[sig] >= Math.min(2, rawPages.length)) return false;
        }
        if (/^trang\s*\d+(\s*\/\s*\d+)?$/i.test(l.text)) return false;
        return true;
      }).map(l => l.text).join('\n');
    });

    return pagesText.join('\n\n');
  }

  async function parsePdfFile(file) {
    const pdfDoc = await loadPdfDocument(file);
    const fullText = await extractTextFromPdfDoc(pdfDoc);
    const titleFromFile = file.name.replace(/\.pdf$/i, '').replace(/[_-]+/g, ' ').trim();
    const parsed = parseTextToExam(fullText, {
      title: titleFromFile,
      source: file.name
    });
    parsed.pdfDoc = pdfDoc;
    parsed.rawText = fullText;
    return parsed;
  }

  // ---------- 5. Excel (.xlsx) Answer Key Parser (supports Đapan.xlsx format!) ----------
  function parseAnswerKeyRows(rows) {
    // Returns { mcq: { 1: 'D', 2: 'A', ... }, tf: { 1: ['True','False','True','True'], ... }, short: { 1: '45', ... } }
    const out = { mcq: {}, tf: {}, short: {} };
    let section = 'mcq';

    const norm = v => String(v == null ? '' : v).replace(/\u00a0/g, ' ').trim();
    const parseTfVal = v => {
      const s = norm(v).toLowerCase();
      if (!s) return '';
      if (/^(đ|đúng|d|dung|t|true|1|x)$/.test(s)) return 'True';
      if (/^(s|sai|f|false|0)$/.test(s)) return 'False';
      return '';
    };
    const parseQNum = v => {
      const m = norm(v).match(/^(?:câu|bài|c)?\s*(\d{1,3})\s*[.:)]?$/i);
      return m ? Number(m[1]) : null;
    };

    for (let r = 0; r < rows.length; r++) {
      const row = (rows[r] || []).map(norm);
      if (!row.some(Boolean)) continue;
      const joined = row.join(' ').toUpperCase();

      // Detect section banners
      if (/PHẦN\s*(I|1)\b/.test(joined) && !/PHẦN\s*(II|III|2|3)\b/.test(joined)) { section = 'mcq'; continue; }
      if (/PHẦN\s*(II|2)\b|ĐÚNG\s*[/\-]?\s*SAI/.test(joined)) { section = 'tf'; continue; }
      if (/PHẦN\s*(III|3)\b|TRẢ\s*LỜI\s*NGẮN/.test(joined)) { section = 'short'; continue; }

      if (section === 'mcq') {
        // Horizontal paired rows: Row r has "Câu 1", "Câu 2"...; Row r+1 has "D", "A"...
        const qCols = [];
        for (let c = 0; c < row.length; c++) {
          const m = row[c].match(/^(?:câu|bài)\s*(\d{1,3})\b/i);
          if (m) qCols.push({ col: c, num: Number(m[1]) });
        }
        if (qCols.length >= 2 && r + 1 < rows.length) {
          const nextRow = (rows[r + 1] || []).map(norm);
          let matched = 0;
          for (const qc of qCols) {
            const ans = (nextRow[qc.col] || '').toUpperCase();
            if (/^[A-D]$/.test(ans)) { out.mcq[qc.num] = ans; matched++; }
          }
          if (matched >= 1) { r++; continue; }
        }
        // Vertical 2-column fallback: [ "Câu 1", "D" ] or [ 1, "D" ]
        if (row.length >= 2) {
          const n = parseQNum(row[0]);
          const ans = (row[1] || '').toUpperCase();
          if (n && /^[A-D]$/.test(ans)) out.mcq[n] = ans;
        }
      } else if (section === 'tf') {
        // Skip header row "Câu | a | b | c | d"
        if (/^câu$/i.test(row[0]) && /^a$/i.test(row[1] || '')) continue;
        const n = parseQNum(row[0]);
        if (n && row.length >= 2) {
          const vals = [row[1], row[2], row[3], row[4]].map(parseTfVal);
          if (vals.some(Boolean)) out.tf[n] = vals;
        }
      } else if (section === 'short') {
        // Skip header row "Câu | Đáp án"
        if (/^câu$/i.test(row[0]) && /đáp/i.test(row[1] || '')) continue;
        const n = parseQNum(row[0]);
        const rawAns = row[1];
        if (n && rawAns !== '' && rawAns != null) {
          out.short[n] = norm(rawAns).replace(/,/g, '.');
        }
      }
    }
    return out;
  }

  function applyParsedExcelKeyToExam(exam, keyData) {
    const mcqQs = (exam.questions || []).filter(q => q.type === 'mcq');
    const tfQs = (exam.questions || []).filter(q => q.type === 'group-tf');
    const shortQs = (exam.questions || []).filter(q => q.type === 'short');
    const applied = { mcq: 0, tf: 0, short: 0, totalMcq: mcqQs.length, totalTf: tfQs.length, totalShort: shortQs.length };

    for (const [numStr, letter] of Object.entries(keyData.mcq || {})) {
      const q = mcqQs[Number(numStr) - 1];
      const idx = LETTERS.indexOf(String(letter).toUpperCase());
      if (q && idx >= 0) {
        q.correctAnswer = (q.options && q.options[idx] && q.options[idx].trim()) ? q.options[idx] : LETTERS[idx];
        applied.mcq++;
      }
    }
    for (const [numStr, vals] of Object.entries(keyData.tf || {})) {
      const q = tfQs[Number(numStr) - 1];
      if (q && Array.isArray(q.subQuestions)) {
        let any = false;
        vals.forEach((v, si) => {
          if (q.subQuestions[si] && (v === 'True' || v === 'False')) {
            q.subQuestions[si].correctAnswer = v;
            any = true;
          }
        });
        if (any) applied.tf++;
      }
    }
    for (const [numStr, val] of Object.entries(keyData.short || {})) {
      const q = shortQs[Number(numStr) - 1];
      if (q && String(val).trim() !== '') {
        q.correctAnswer = String(val).trim();
        applied.short++;
      }
    }
    return applied;
  }

  async function parseAnswerKeyExcelFile(file) {
    if (!global.XLSX) {
      throw new Error('Chưa tải được thư viện SheetJS (XLSX). Hãy kiểm tra kết nối mạng và tải lại trang.');
    }
    const buf = await file.arrayBuffer();
    const wb = global.XLSX.read(buf, { type: 'array' });
    const ws = wb.Sheets[wb.SheetNames[0]];
    const rows = global.XLSX.utils.sheet_to_json(ws, { header: 1, raw: false, defval: '' });
    return { sheetName: wb.SheetNames[0], rows, keyData: parseAnswerKeyRows(rows) };
  }

  global.ExamParsers = {
    normalizeMathSymbols,
    reflowWrappedLines,
    cleanupExamMath,
    ommlNodeToLatex,
    parseJsonInput,
    parseTextToExam,
    parseDocxFile,
    loadPdfDocument,
    extractTextFromPdfDoc,
    parsePdfFile,
    parseAnswerKeyRows,
    applyParsedExcelKeyToExam,
    parseAnswerKeyExcelFile
  };
})(window);
