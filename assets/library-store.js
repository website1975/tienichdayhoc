/**
 * Shared Library Store (IndexedDB + Built-in Catalog + Progress in localStorage)
 * Works seamlessly on both http://localhost and file:// (with export/import catalog.js fallback).
 */
(function (global) {
  'use strict';

  const DB_NAME = 'gdpt2018_exam_library_v1';
  const DB_VERSION = 1;
  const STORE_EXAMS = 'exams';
  const PROGRESS_KEY = 'gdpt2018_exam_progress_v1';
  const THEME_KEY = 'gdpt2018_theme';

  function uid() {
    if (global.crypto && typeof global.crypto.randomUUID === 'function') {
      return global.crypto.randomUUID();
    }
    return 'id-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 9);
  }

  function inferSubject(exam) {
    if (exam.subject && String(exam.subject).trim()) return String(exam.subject).trim();
    const blob = ((exam.title || '') + ' ' + (exam.category || '') + ' ' +
      ((exam.questions || []).slice(0, 5).map(q => (q.chapterName || '') + ' ' + (q.text || '')).join(' '))
    ).toLowerCase();
    if (/vật\s*l[íý]|nhiệt|khí\s*l[íý]\s*tưởng|điện\s*từ|quang|dao\s*động|sóng|hạt\s*nhân/.test(blob)) return 'Vật lí';
    if (/h[óo]a|mol|este|peptit|oxi\s*h[óo]a|axit|bazơ|kim\s*loại|hydrocarbon|alkane/.test(blob)) return 'Hóa học';
    if (/sinh|gen|adn|arn|nhiễm\s*sắc\s*thể|quần\s*thể|tiến\s*h[óo]a|di\s*truyền/.test(blob)) return 'Sinh học';
    if (/hàm\s*số|đạo\s*hàm|tích\s*phân|logarit|ma\s*trận|xác\s*suất|không\s*gian\s*oxyz|lăng\s*trụ/.test(blob)) return 'Toán học';
    if (/mark the letter|read the following|choose the correct|passage/.test(blob)) return 'Tiếng Anh';
    if (/lịch\s*sử|chiến\s*tranh|cách\s*mạng|hiệp\s*định|phong\s*trào/.test(blob)) return 'Lịch sử';
    if (/địa\s*l[íý]|khí\s*hậu|dân\s*số|nông\s*nghiệp|đồng\s*bằng|vùng\s*kinh\s*tế/.test(blob)) return 'Địa lí';
    return 'Tổng hợp';
  }

  function normalizeImages(val) {
    if (!val) return [];
    if (Array.isArray(val)) {
      return val.map(item => {
        if (typeof item === 'string') return { id: uid(), src: item, caption: '', width: 100 };
        if (item && item.src) {
          return {
            id: item.id || uid(),
            src: item.src,
            caption: item.caption || '',
            width: Number(item.width) > 0 ? Math.min(100, Number(item.width)) : 100
          };
        }
        return null;
      }).filter(Boolean);
    }
    if (typeof val === 'string') return [{ id: uid(), src: val, caption: '', width: 100 }];
    return [];
  }

  function normalizeQuestion(q, idx) {
    const type = ['mcq', 'group-tf', 'short'].includes(q.type) ? q.type : (
      Array.isArray(q.subQuestions) && q.subQuestions.length ? 'group-tf' :
        Array.isArray(q.options) && q.options.length ? 'mcq' : 'short'
    );
    const out = {
      id: q.id || uid(),
      index: idx + 1,
      type,
      level: q.level || '',
      context: q.context || '',
      text: q.text || '',
      solution: q.solution || '',
      points: (typeof q.points === 'number' && !Number.isNaN(q.points))
        ? q.points
        : (type === 'group-tf' ? 1 : 0.25),
      chapterId: q.chapterId || '',
      chapterName: q.chapterName || '',
      images: normalizeImages(q.images || q.image),
      contextImages: normalizeImages(q.contextImages || q.contextImage),
      solutionImages: normalizeImages(q.solutionImages || q.solutionImage)
    };
    if (type === 'mcq') {
      out.options = Array.isArray(q.options) && q.options.length ? q.options.map(String) : ['', '', '', ''];
      out.correctAnswer = q.correctAnswer != null ? String(q.correctAnswer) : '';
    } else if (type === 'group-tf') {
      const subs = Array.isArray(q.subQuestions) ? q.subQuestions : [];
      out.subQuestions = subs.map(sq => ({
        id: sq.id || uid(),
        // Strip duplicate leading "a) " / "b) " prefix from EduQuiz JSON so quiz renders "a) ..." once
        text: String(sq.text || '').replace(/^\s*[a-d]\s*\)\s*/i, '').trim(),
        level: sq.level || '',
        correctAnswer: String(sq.correctAnswer || '').toLowerCase() === 'true' || String(sq.correctAnswer || '').toLowerCase() === 'đúng'
          ? 'True'
          : (String(sq.correctAnswer || '').toLowerCase() === 'false' || String(sq.correctAnswer || '').toLowerCase() === 'sai'
            ? 'False'
            : '')
      }));
      while (out.subQuestions.length < 4) {
        out.subQuestions.push({ id: uid(), text: '', level: '', correctAnswer: '' });
      }
    } else {
      out.correctAnswer = q.correctAnswer != null ? String(q.correctAnswer) : '';
    }
    return out;
  }

  function normalizeExam(raw) {
    if (!raw || typeof raw !== 'object') throw new Error('Dữ liệu đề thi không hợp lệ.');
    const questions = Array.isArray(raw.questions) ? raw.questions.map((q, i) => normalizeQuestion(q, i)) : [];
    const exam = {
      id: raw.id || uid(),
      title: String(raw.title || raw.quizTitle || 'Đề thi mới').trim(),
      subject: inferSubject(raw),
      grade: String(raw.grade || '12').trim(),
      type: raw.type || 'test',
      category: String(raw.category || 'Chung').trim(),
      durationMinutes: Number(raw.durationMinutes) > 0 ? Number(raw.durationMinutes) : 50,
      orderIndex: Number.isFinite(Number(raw.orderIndex)) ? Number(raw.orderIndex) : 1,
      isPublished: raw.isPublished !== false,
      isMonitored: Boolean(raw.isMonitored),
      isUnlisted: Boolean(raw.isUnlisted),
      targetType: raw.targetType || 'all',
      assignedClassIds: Array.isArray(raw.assignedClassIds) ? raw.assignedClassIds : [],
      startTime: raw.startTime || '',
      endTime: raw.endTime || '',
      questionCount: questions.length,
      questions,
      createdAt: raw.createdAt || new Date().toISOString(),
      updatedAt: new Date().toISOString(),
      description: raw.description || '',
      source: raw.source || '',
      storageFolder: String(raw.storageFolder || '').replace(/\\/g, '/').replace(/^\/+|\/+$/g, ''),
      storageName: String(raw.storageName || '').trim()
    };
    return exam;
  }

  function examStats(exam) {
    if (exam && exam._lazy && exam.stats) {
      return exam.stats;
    }
    const qs = exam.questions || [];
    let mcq = 0, tf = 0, short = 0, totalPoints = 0, missingAnswer = 0, imageCount = 0;
    const chapters = new Set();
    for (const q of qs) {
      totalPoints += Number(q.points) || 0;
      if (q.chapterName) chapters.add(q.chapterName.trim());
      imageCount += (q.images?.length || 0) + (q.contextImages?.length || 0) + (q.solutionImages?.length || 0);
      if (q.type === 'mcq') {
        mcq++;
        const ans = (q.correctAnswer || '').trim();
        const found = ans && (q.options || []).some(o => o.trim() === ans);
        if (!ans || (!found && !/^[A-D]$/i.test(ans))) missingAnswer++;
      } else if (q.type === 'group-tf') {
        tf++;
        const subs = q.subQuestions || [];
        if (subs.some(s => s.correctAnswer !== 'True' && s.correctAnswer !== 'False')) missingAnswer++;
      } else {
        short++;
        if (!String(q.correctAnswer || '').trim()) missingAnswer++;
      }
    }
    return {
      total: qs.length,
      mcq,
      tf,
      short,
      totalPoints: Math.round(totalPoints * 100) / 100,
      missingAnswer,
      imageCount,
      chapters: Array.from(chapters)
    };
  }

  function slugify(str) {
    return String(str || 'de-thi')
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/đ/g, 'd').replace(/Đ/g, 'D')
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 64) || 'de-thi';
  }

  // ---------- IndexedDB ----------
  function openDB() {
    return new Promise((resolve, reject) => {
      if (!global.indexedDB) {
        return reject(new Error('Trình duyệt không hỗ trợ IndexedDB'));
      }
      const req = global.indexedDB.open(DB_NAME, DB_VERSION);
      req.onupgradeneeded = (e) => {
        const db = e.target.result;
        if (!db.objectStoreNames.contains(STORE_EXAMS)) {
          db.createObjectStore(STORE_EXAMS, { keyPath: 'id' });
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
  }

  async function idbGetAll() {
    try {
      const db = await openDB();
      return await new Promise((resolve, reject) => {
        const tx = db.transaction(STORE_EXAMS, 'readonly');
        const req = tx.objectStore(STORE_EXAMS).getAll();
        req.onsuccess = () => resolve(req.result || []);
        req.onerror = () => reject(req.error);
      });
    } catch {
      return [];
    }
  }

  async function idbPut(exam) {
    const db = await openDB();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_EXAMS, 'readwrite');
      tx.objectStore(STORE_EXAMS).put(exam);
      tx.oncomplete = () => resolve(exam);
      tx.onerror = () => reject(tx.error);
    });
  }

  async function idbDelete(id) {
    const db = await openDB();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_EXAMS, 'readwrite');
      tx.objectStore(STORE_EXAMS).delete(id);
      tx.oncomplete = () => resolve(true);
      tx.onerror = () => reject(tx.error);
    });
  }

  const _fullExamCache = new Map();

  function buildPaths(item) {
    const folder = String(item.storageFolder || '').replace(/\\/g, '/').replace(/^\/+|\/+$/g, '');
    const name = String(item.storageName || slugify(item.title || item.id)).trim();
    const prefix = folder ? `exams/${folder}/${name}` : `exams/${name}`;
    return {
      storageFolder: folder,
      storageName: name,
      jsonPath: item.jsonPath || `${prefix}.json`,
      htmlPath: item.htmlPath || `${prefix}.html`
    };
  }

  function normalizeCatalogEntry(item) {
    const paths = buildPaths(item);
    const hasQuestions = Array.isArray(item.questions);
    const stats = hasQuestions ? examStats(item) : (item.stats || {
      total: Number(item.questionCount) || 0,
      mcq: 0, tf: 0, short: 0, totalPoints: 0, missingAnswer: 0, imageCount: 0, chapters: []
    });
    return {
      id: item.id || uid(),
      title: String(item.title || 'Đề thi mới').trim(),
      subject: inferSubject(item),
      grade: String(item.grade || '12').trim(),
      type: item.type || 'test',
      category: String(item.category || 'Chung').trim(),
      durationMinutes: Number(item.durationMinutes) > 0 ? Number(item.durationMinutes) : 50,
      orderIndex: Number.isFinite(Number(item.orderIndex)) ? Number(item.orderIndex) : 1,
      isPublished: item.isPublished !== false,
      isMonitored: Boolean(item.isMonitored),
      isUnlisted: Boolean(item.isUnlisted),
      description: item.description || '',
      questionCount: stats.total,
      stats,
      createdAt: item.createdAt || new Date().toISOString(),
      updatedAt: item.updatedAt || item.createdAt || new Date().toISOString(),
      ...paths,
      _lazy: !hasQuestions,
      _builtin: true
    };
  }

  async function getAllExams({ includeUnpublished = true } = {}) {
    const builtInCatalog = Array.isArray(global.BUILTIN_CATALOG) ? global.BUILTIN_CATALOG : null;
    const builtInLegacy = Array.isArray(global.BUILTIN_EXAMS) ? global.BUILTIN_EXAMS : [];
    const saved = await idbGetAll();
    const map = new Map();

    // 1. Lightweight catalog index (preferred — 99% smaller for GitHub Pages!)
    if (builtInCatalog) {
      for (const item of builtInCatalog) {
        try {
          const entry = normalizeCatalogEntry(item);
          map.set(entry.id, entry);
        } catch {}
      }
    } else {
      // Backward compatibility with legacy window.BUILTIN_EXAMS
      for (const item of builtInLegacy) {
        try {
          const norm = normalizeExam(item);
          norm._builtin = true;
          norm._lazy = false;
          Object.assign(norm, buildPaths(norm));
          map.set(norm.id, norm);
        } catch {}
      }
    }

    // 2. Local IndexedDB overrides (only if saved after catalog or when not using server)
    for (const item of saved) {
      try {
        const norm = normalizeExam(item);
        norm._builtin = false;
        norm._lazy = false;
        Object.assign(norm, buildPaths(norm));
        const existing = map.get(norm.id);
        if (existing && existing._lazy) {
          const catTime = new Date(existing.updatedAt || 0).getTime();
          const idbTime = new Date(norm.updatedAt || 0).getTime();
          // Prefer disk catalog entry if it is newer than stale IndexedDB copy
          if (catTime > idbTime + 2000) continue;
        }
        map.set(norm.id, norm);
      } catch {}
    }

    let list = Array.from(map.values());
    if (!includeUnpublished) list = list.filter(e => e.isPublished && !e.isUnlisted);
    list.sort((a, b) => (a.orderIndex - b.orderIndex) || (new Date(a.createdAt) - new Date(b.createdAt)));
    return list;
  }

  async function loadExamFull(examOrEntry) {
    if (!examOrEntry) throw new Error('Thiếu thông tin đề thi.');
    if (!examOrEntry._lazy && Array.isArray(examOrEntry.questions)) {
      return examOrEntry;
    }
    const id = examOrEntry.id;
    if (id && _fullExamCache.has(id)) {
      return _fullExamCache.get(id);
    }
    const jsonPath = examOrEntry.jsonPath || buildPaths(examOrEntry).jsonPath;
    if (!/^https?:$/i.test(global.location?.protocol || '')) {
      throw new Error(`Đang mở qua file:// nên trình duyệt chặn đọc "${jsonPath}". Hãy mở bằng Mo_App.bat (hoặc tải file HTML trực tiếp).`);
    }
    const isLocal = /^(127\.0\.0\.1|localhost)$/i.test(global.location?.hostname || '');
    const url = jsonPath.split('/').map(encodeURIComponent).join('/');
    const res = await fetch(url, isLocal ? { cache: 'no-store' } : {});
    if (!res.ok) {
      throw new Error(`Không tải được đề "${jsonPath}" (HTTP ${res.status}).`);
    }
    const raw = await res.json();
    const norm = normalizeExam(raw);
    Object.assign(norm, buildPaths({ ...examOrEntry, ...norm }));
    norm._builtin = Boolean(examOrEntry._builtin);
    norm._lazy = false;
    if (id) _fullExamCache.set(id, norm);
    return norm;
  }

  async function saveExam(exam) {
    const norm = normalizeExam(exam);
    norm._lazy = false;
    Object.assign(norm, buildPaths(norm));
    await idbPut(norm);
    _fullExamCache.set(norm.id, norm);
    return norm;
  }

  async function deleteExam(id) {
    _fullExamCache.delete(id);
    return idbDelete(id);
  }

  // ---------- Progress (localStorage) ----------
  function getAllProgress() {
    try {
      return JSON.parse(global.localStorage.getItem(PROGRESS_KEY) || '{}') || {};
    } catch {
      return {};
    }
  }

  function getExamProgress(examId) {
    const all = getAllProgress();
    return all[examId] || { attempts: [], bestScore: null, lastScore: null, lastAt: null };
  }

  function recordAttempt(examId, attempt) {
    const all = getAllProgress();
    const entry = all[examId] || { attempts: [], bestScore: null, lastScore: null, lastAt: null };
    entry.attempts = Array.isArray(entry.attempts) ? entry.attempts : [];
    entry.attempts.unshift({
      at: new Date().toISOString(),
      score: Number(attempt.score) || 0,
      maxScore: Number(attempt.maxScore) || 10,
      durationSec: Number(attempt.durationSec) || 0,
      mode: attempt.mode || 'exam',
      correctCount: attempt.correctCount || 0,
      totalCount: attempt.totalCount || 0,
      breakdown: attempt.breakdown || null
    });
    entry.attempts = entry.attempts.slice(0, 20);
    entry.lastScore = Number(attempt.score) || 0;
    entry.lastAt = entry.attempts[0].at;
    entry.bestScore = entry.bestScore == null ? entry.lastScore : Math.max(entry.bestScore, entry.lastScore);
    all[examId] = entry;
    try {
      global.localStorage.setItem(PROGRESS_KEY, JSON.stringify(all));
    } catch {}
    return entry;
  }

  function clearProgress(examId) {
    const all = getAllProgress();
    if (examId) delete all[examId];
    else Object.keys(all).forEach(k => delete all[k]);
    try {
      global.localStorage.setItem(PROGRESS_KEY, JSON.stringify(all));
    } catch {}
  }

  // ---------- Export Helpers ----------
  function downloadText(filename, content, mime = 'text/plain;charset=utf-8') {
    const blob = new Blob([content], { type: mime });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    setTimeout(() => {
      document.body.removeChild(a);
      URL.revokeObjectURL(url);
    }, 100);
  }

  function buildCatalogJs(exams) {
    const entries = exams.map(e => {
      const paths = buildPaths(e);
      const stats = e._lazy && e.stats ? e.stats : examStats(e);
      return {
        id: e.id,
        title: String(e.title || 'Đề thi mới').trim(),
        subject: inferSubject(e),
        grade: String(e.grade || '12').trim(),
        type: e.type || 'test',
        category: String(e.category || 'Chung').trim(),
        durationMinutes: Number(e.durationMinutes) > 0 ? Number(e.durationMinutes) : 50,
        orderIndex: Number.isFinite(Number(e.orderIndex)) ? Number(e.orderIndex) : 1,
        isPublished: e.isPublished !== false,
        isUnlisted: Boolean(e.isUnlisted),
        description: String(e.description || ''),
        questionCount: stats.total,
        stats,
        storageFolder: paths.storageFolder,
        storageName: paths.storageName,
        jsonPath: paths.jsonPath,
        htmlPath: paths.htmlPath,
        createdAt: e.createdAt || '',
        updatedAt: e.updatedAt || ''
      };
    });
    return `/* Mục lục nhẹ (Lazy Loading) — xuất từ Admin Studio (${new Date().toLocaleString('vi-VN')}) */\nwindow.BUILTIN_CATALOG = ${JSON.stringify(entries, null, 2)};\n`;
  }

  // ---------- Image Compression (WebP with JPEG fallback, maxWidth 1200, quality 0.80) ----------
  function dataUrlBytes(dataUrl) {
    if (!dataUrl || typeof dataUrl !== 'string') return 0;
    const idx = dataUrl.indexOf(',');
    if (idx < 0) return dataUrl.length;
    const b64 = dataUrl.slice(idx + 1);
    const pad = b64.endsWith('==') ? 2 : b64.endsWith('=') ? 1 : 0;
    return Math.max(0, Math.floor((b64.length * 3) / 4) - pad);
  }

  function formatBytes(bytes) {
    if (bytes < 1024) return bytes + ' B';
    if (bytes < 1024 * 1024) return (bytes / 1024).toFixed(0) + ' KB';
    return (bytes / (1024 * 1024)).toFixed(2) + ' MB';
  }

  function compressImageDataUrl(dataUrl, { maxWidth = 1200, quality = 0.80 } = {}) {
    return new Promise((resolve) => {
      if (!dataUrl || typeof dataUrl !== 'string' || !dataUrl.startsWith('data:image/')) {
        return resolve({ src: dataUrl, origBytes: 0, newBytes: 0, saved: false });
      }
      if (dataUrl.startsWith('data:image/svg+xml')) {
        const b = dataUrlBytes(dataUrl);
        return resolve({ src: dataUrl, origBytes: b, newBytes: b, saved: false });
      }
      const origBytes = dataUrlBytes(dataUrl);
      const img = new Image();
      img.onload = () => {
        try {
          let w = img.naturalWidth || img.width;
          let h = img.naturalHeight || img.height;
          if (!w || !h) return resolve({ src: dataUrl, origBytes, newBytes: origBytes, saved: false });
          if (w > maxWidth) {
            h = Math.round(h * (maxWidth / w));
            w = maxWidth;
          }
          const canvas = document.createElement('canvas');
          canvas.width = w;
          canvas.height = h;
          const ctx = canvas.getContext('2d');
          // Fill white background so transparent PNG graphs stay legible when saved as JPEG
          ctx.fillStyle = '#ffffff';
          ctx.fillRect(0, 0, w, h);
          ctx.drawImage(img, 0, 0, w, h);

          let out = canvas.toDataURL('image/webp', quality);
          if (!out || !out.startsWith('data:image/webp')) {
            out = canvas.toDataURL('image/jpeg', Math.min(0.85, quality + 0.02));
          }
          const newBytes = dataUrlBytes(out);
          // Only keep compressed output if it is genuinely smaller than original!
          if (newBytes > 0 && newBytes < origBytes * 0.96) {
            resolve({ src: out, origBytes, newBytes, saved: true, width: w, height: h });
          } else {
            resolve({ src: dataUrl, origBytes, newBytes: origBytes, saved: false, width: w, height: h });
          }
        } catch {
          resolve({ src: dataUrl, origBytes, newBytes: origBytes, saved: false });
        }
      };
      img.onerror = () => resolve({ src: dataUrl, origBytes, newBytes: origBytes, saved: false });
      img.src = dataUrl;
    });
  }

  async function compressExamImages(exam, opts = {}) {
    let count = 0, compressed = 0, totalOrig = 0, totalNew = 0;
    for (const q of (exam.questions || [])) {
      for (const slot of ['images', 'contextImages', 'solutionImages']) {
        const arr = q[slot];
        if (!Array.isArray(arr)) continue;
        for (const im of arr) {
          if (!im || !im.src || !im.src.startsWith('data:image/')) continue;
          count++;
          const r = await compressImageDataUrl(im.src, opts);
          totalOrig += r.origBytes;
          totalNew += r.newBytes;
          if (r.saved) {
            im.src = r.src;
            compressed++;
          }
        }
      }
    }
    return { count, compressed, totalOrig, totalNew };
  }

  // ---------- Theme & Toast ----------
  function applyTheme(theme) {
    const t = theme || global.localStorage.getItem(THEME_KEY) || 'light';
    document.documentElement.setAttribute('data-theme', t);
    try { global.localStorage.setItem(THEME_KEY, t); } catch {}
    return t;
  }

  function toggleTheme() {
    const current = document.documentElement.getAttribute('data-theme') || 'light';
    return applyTheme(current === 'dark' ? 'light' : 'dark');
  }

  function toast(message, type = 'default', duration = 3000) {
    let wrap = document.querySelector('.toast-container');
    if (!wrap) {
      wrap = document.createElement('div');
      wrap.className = 'toast-container';
      document.body.appendChild(wrap);
    }
    const el = document.createElement('div');
    el.className = `toast ${type !== 'default' ? 'toast-' + type : ''}`;
    el.textContent = message;
    wrap.appendChild(el);
    setTimeout(() => {
      el.style.opacity = '0';
      el.style.transition = 'opacity 0.25s ease';
      setTimeout(() => el.remove(), 260);
    }, duration);
  }

  function escapeHtml(str) {
    return String(str == null ? '' : str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  // ---------- Local Disk Server Sync (optional, active when launched via Mo_App.bat / server.py) ----------
  let _serverInfo = null;

  async function checkServer(force = false) {
    if (!force && _serverInfo !== null) return _serverInfo;
    if (!/^https?:$/i.test(global.location?.protocol || '')) {
      _serverInfo = { active: false };
      return _serverInfo;
    }
    try {
      const res = await fetch('/api/status', { cache: 'no-store' });
      if (!res.ok) throw new Error('no api');
      const data = await res.json();
      if (data && data.ok) {
        _serverInfo = {
          active: true,
          examsDir: data.examsDir,
          catalogPath: data.catalogPath,
          folders: Array.isArray(data.folders) ? data.folders : [''],
          files: data.files || []
        };
        return _serverInfo;
      }
    } catch {}
    _serverInfo = { active: false };
    return _serverInfo;
  }

  async function listFolders() {
    const srv = await checkServer();
    if (!srv.active) return [''];
    try {
      const res = await fetch('/api/folders', { cache: 'no-store' });
      const data = await res.json();
      if (data && data.ok && Array.isArray(data.folders)) {
        _serverInfo.folders = data.folders;
        return data.folders;
      }
    } catch {}
    return srv.folders || [''];
  }

  async function createFolder(folder) {
    const srv = await checkServer();
    if (!srv.active) return { ok: false, offline: true };
    const res = await fetch('/api/mkdir', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ folder: String(folder || '').trim() })
    });
    const data = await res.json();
    if (data && data.ok && Array.isArray(data.folders)) {
      _serverInfo.folders = data.folders;
    }
    return data;
  }

  async function saveExamToDisk(exam, html, opts = {}) {
    const srv = await checkServer();
    if (!srv.active) return { ok: false, offline: true };
    const clean = { ...exam };
    delete clean._builtin;
    const folder = opts.folder !== undefined ? opts.folder : (exam.storageFolder || '');
    const filename = opts.filename || exam.storageName || slugify(exam.title);
    const res = await fetch('/api/save-exam', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ exam: clean, html: html || '', slug: filename, filename, folder })
    });
    const data = await res.json();
    if (data && data.ok && Array.isArray(data.folders)) {
      _serverInfo.folders = data.folders;
    }
    return data;
  }

  async function saveFileToDisk(filename, content, folder = '') {
    const srv = await checkServer();
    if (!srv.active) return { ok: false, offline: true };
    const res = await fetch('/api/save-file', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ filename, content, folder })
    });
    const data = await res.json();
    if (data && data.ok && Array.isArray(data.folders)) {
      _serverInfo.folders = data.folders;
    }
    return data;
  }

  async function saveWithPickerOrDownload(filename, content, mime = 'text/plain;charset=utf-8', desc = 'File', ext = '.html') {
    if (typeof global.showSaveFilePicker === 'function') {
      try {
        const handle = await global.showSaveFilePicker({
          suggestedName: filename,
          types: [{ description: desc, accept: { [mime.split(';')[0]]: [ext] } }]
        });
        const writable = await handle.createWritable();
        await writable.write(content);
        await writable.close();
        return { ok: true, method: 'picker', name: handle.name };
      } catch (err) {
        if (err && err.name === 'AbortError') return { ok: false, cancelled: true };
        // Fall through to standard browser download
      }
    }
    downloadText(filename, content, mime);
    return { ok: true, method: 'download', name: filename };
  }

  async function deleteExamFromDisk(examId, slug) {
    const srv = await checkServer();
    if (!srv.active) return { ok: false, offline: true };
    const res = await fetch('/api/delete-exam', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ id: examId, slug: slug || '' })
    });
    return res.json();
  }

  async function openExamsFolder(folder = '') {
    const srv = await checkServer();
    if (!srv.active) return { ok: false, offline: true };
    const res = await fetch('/api/open-exams-folder', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ folder })
    });
    return res.json();
  }

  global.ExamStore = {
    uid,
    inferSubject,
    normalizeExam,
    normalizeQuestion,
    examStats,
    slugify,
    getAllExams,
    loadExamFull,
    saveExam,
    deleteExam,
    getAllProgress,
    getExamProgress,
    recordAttempt,
    clearProgress,
    downloadText,
    buildCatalogJs,
    dataUrlBytes,
    formatBytes,
    compressImageDataUrl,
    compressExamImages,
    checkServer,
    listFolders,
    createFolder,
    saveExamToDisk,
    saveFileToDisk,
    saveWithPickerOrDownload,
    deleteExamFromDisk,
    openExamsFolder,
    applyTheme,
    toggleTheme,
    toast,
    escapeHtml
  };
})(window);
