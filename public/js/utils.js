'use strict';

function escapeHtml(value) {
  return String(value === null || value === undefined ? '' : value).replace(/[&<>"']/g, (c) => (
    { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]
  ));
}

function str(value, max) {
  return String(value === null || value === undefined ? '' : value).slice(0, max);
}

function intIn(value, min, max, fallback) {
  const n = parseInt(value, 10);
  return Number.isFinite(n) && n >= min && n <= max ? n : fallback;
}

function pad2(n) {
  return String(n).padStart(2, '0');
}

function formatDateStr(d) {
  return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
}

function parseDate(s) {
  const [y, m, d] = s.split('-').map(Number);
  return new Date(y, m - 1, d);
}

function isDateStr(v) {
  if (typeof v !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(v)) return false;
  const [y, m, d] = v.split('-').map(Number);
  const dt = new Date(y, m - 1, d);
  return dt.getFullYear() === y && dt.getMonth() === m - 1 && dt.getDate() === d;
}

function addDays(date, n) {
  const r = new Date(date);
  r.setDate(r.getDate() + n);
  return r;
}

function todayStart() {
  const d = new Date();
  d.setHours(0, 0, 0, 0);
  return d;
}

function calcDday(dateStr) {
  return Math.round((parseDate(dateStr) - todayStart()) / 86400000);
}

function ddayLabel(diff) {
  if (diff === 0) return 'D-Day';
  return diff > 0 ? `D-${diff}` : `D+${-diff}`;
}

function ddayBadgeClass(diff, done) {
  if (done) return 'badge-done';
  if (diff < 0) return 'badge-overdue';
  if (diff <= 3) return 'badge-urgent';
  return 'badge-normal';
}

function weekdayOf(dateStr) {
  return DAY_NAMES[parseDate(dateStr).getDay()];
}

function periodStart(p) { return `${pad2(8 + p)}:00`; }
function periodEnd(p) { return `${pad2(8 + p)}:50`; }

function nextId(list) {
  return list.reduce((max, item) => Math.max(max, Number(item.id) || 0), 0) + 1;
}

function findOverlap(classes, cand) {
  return classes.find((c) => c.day === cand.day && c.start <= cand.end && cand.start <= c.end) || null;
}

function findOverlappingIds(classes) {
  const ids = new Set();
  for (let i = 0; i < classes.length; i++) {
    for (let j = i + 1; j < classes.length; j++) {
      const a = classes[i];
      const b = classes[j];
      if (a.day === b.day && a.start <= b.end && b.start <= a.end) {
        ids.add(a.id);
        ids.add(b.id);
      }
    }
  }
  return ids;
}

function finalizeIds(items) {
  const seen = new Set();
  let max = 0;
  items.forEach((it) => {
    const n = Number(it.id);
    if (Number.isSafeInteger(n) && n > 0 && !seen.has(n)) {
      seen.add(n);
      it.id = n;
      if (n > max) max = n;
    } else {
      it.id = null;
    }
  });
  items.forEach((it) => {
    if (it.id === null) {
      max += 1;
      it.id = max;
    }
  });
  return items;
}

function safeUrl(u) {
  return typeof u === 'string' && /^https?:\/\//i.test(u) ? u : '';
}

function normalizeData(raw) {
  const src = raw && typeof raw === 'object' ? raw : {};
  const list = (key) => (Array.isArray(src[key]) ? src[key].filter((i) => i && typeof i === 'object') : []);

  const classes = list('classes').map((c) => {
    const title = str(c.title, 100).trim();
    const day = intIn(c.day, 1, 5, 0);
    const start = intIn(c.start, 1, PERIOD_COUNT, 0);
    let end = intIn(c.end, 1, PERIOD_COUNT, 0);
    if (!title || !day || !start) return null;
    if (end < start) end = start;
    return { id: c.id, title, location: str(c.location, 100).trim(), day, start, end };
  }).filter(Boolean);

  const tasks = list('tasks').map((t) => {
    const title = str(t.title, 200).trim();
    if (!title || !isDateStr(t.date)) return null;
    return { id: t.id, title, subject: str(t.subject, 100).trim(), date: t.date, completed: t.completed === true };
  }).filter(Boolean);

  const academic = list('academic').map((a) => {
    const title = str(a.title, 200).trim();
    if (!title || !isDateStr(a.date)) return null;
    const category = Object.prototype.hasOwnProperty.call(CATEGORY_STYLES, a.category) ? a.category : '기타';
    return { id: a.id, title, date: a.date, category };
  }).filter(Boolean);

  const clubs = list('clubs').map((c) => {
    const name = str(c.name, 100).trim();
    if (!name) return null;
    return { id: c.id, name, desc: str(c.desc, 1000).trim(), schedule: str(c.schedule, 100).trim() };
  }).filter(Boolean);

  const today = formatDateStr(new Date());
  const notes = list('notes').map((n) => {
    const title = str(n.title, 200).trim();
    if (!title) return null;
    return { id: n.id, title, content: str(n.content, 10000), date: isDateStr(n.date) ? n.date : today };
  }).filter(Boolean);

  const notices = list('notices').map((n) => {
    const title = str(n.title, 200).trim();
    if (!title) return null;
    return {
      id: n.id,
      title,
      date: isDateStr(n.date) ? n.date : today,
      category: str(n.category || '직접등록', 20).trim() || '직접등록',
      url: safeUrl(n.url),
      custom: true,
    };
  }).filter(Boolean);

  return {
    classes: finalizeIds(classes),
    tasks: finalizeIds(tasks),
    academic: finalizeIds(academic),
    clubs: finalizeIds(clubs),
    notes: finalizeIds(notes),
    notices: finalizeIds(notices),
  };
}

function buildDefaultData() {
  const today = todayStart();
  return {
    classes: [
      { id: 1, title: '웹프로그래밍', location: '301호', day: 1, start: 1, end: 3 },
      { id: 2, title: '데이터베이스', location: '405호', day: 3, start: 4, end: 6 },
    ],
    tasks: [
      { id: 1, title: '자바스크립트 킥오프 발표자료 작성', subject: '오픈소스', date: formatDateStr(addDays(today, 3)), completed: false },
    ],
    academic: [
      { id: 1, title: '2학기 기말고사', date: formatDateStr(addDays(today, 17)), category: '시험' },
    ],
    clubs: [
      { id: 1, name: '앱 개발동아리 Dev-A', desc: '웹 & 모바일 앱 프로젝트 정기 모임', schedule: '매주 수요일 18:00' },
    ],
    notes: [
      { id: 1, title: '동기화 팁', content: '동기화 탭에서 내 ID를 복사해 다른 기기에 입력하면 데이터가 그대로 연동됩니다.', date: formatDateStr(today) },
    ],
    notices: [],
  };
}

function generateSyncId() {
  const bytes = new Uint8Array(16);
  if (typeof crypto !== 'undefined' && crypto.getRandomValues) {
    crypto.getRandomValues(bytes);
  } else {
    for (let i = 0; i < bytes.length; i++) bytes[i] = Math.floor(Math.random() * 256);
  }
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
}

if (typeof module !== 'undefined' && module.exports) {
  module.exports = {
    escapeHtml, str, intIn, pad2, formatDateStr, parseDate, isDateStr,
    addDays, todayStart, calcDday, ddayLabel, ddayBadgeClass, weekdayOf,
    periodStart, periodEnd, nextId, findOverlap, findOverlappingIds,
    finalizeIds, safeUrl, normalizeData, buildDefaultData, generateSyncId,
  };
}
