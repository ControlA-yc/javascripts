'use strict';

/* ==================================================================
 * Campus Life Assistant - 클라이언트
 * - 데이터는 브라우저 localStorage에 저장되고,
 *   자동 생성된 동기화 ID 기준으로 Node.js 서버에도 저장됩니다.
 * - 다른 기기에서 같은 ID를 입력하면 데이터가 연동됩니다. (로그인 없음)
 * ================================================================== */

const LS_DATA = 'cla_local_app_data';
const LS_SYNC_ID = 'cla_sync_id';
const LS_REV = 'cla_sync_rev';
const LS_DIRTY = 'cla_sync_dirty';

const SYNC_ID_PATTERN = /^[A-Za-z0-9_-]{16,64}$/;
const TABS = ['dashboard', 'timetable', 'tasks', 'academic', 'clubs', 'notes', 'notices', 'sync'];
const DAY_NAMES = ['일', '월', '화', '수', '목', '금', '토'];
const PERIOD_COUNT = 8;
const MAX_IMPORT_BYTES = 2 * 1024 * 1024;

const CLASS_COLORS = [
  'tt-c0', 'tt-c1', 'tt-c2', 'tt-c3',
  'tt-c4', 'tt-c5', 'tt-c6', 'tt-c7',
];
const CONFLICT_COLOR = 'tt-conflict';

const CATEGORY_STYLES = {
  '시험': 'cat-exam',
  '축제': 'cat-fest',
  '휴강': 'cat-off',
  '기타': 'cat-etc',
};
const CATEGORY_LABELS = { '시험': '시험', '축제': '축제/행사', '휴강': '휴강/보강', '기타': '기타' };

// 학교 공지 API를 연결하려면 URL을 넣으세요. 비어 있으면 샘플 데이터를 보여줍니다.
// 응답 형식: [{ title, date, category, url }, ...] 또는 { items: [...] }
const NOTICE_API_URL = '';
const SAMPLE_NOTICES = [
  { title: '[학사] 2학기 기말고사 일정 안내', date: '2026-11-20', category: '학사', url: '' },
  { title: '[장학] 2027학년도 1학기 교내 장학금 신청 안내', date: '2026-11-18', category: '장학', url: '' },
  { title: '[행사] 겨울학기 계절수업 수강신청 안내', date: '2026-11-15', category: '행사', url: '' },
  { title: '[시설] 도서관 시험기간 24시간 운영 안내', date: '2026-11-12', category: '시설', url: '' },
];

/* ------------------------------------------------------------------
 * 순수 유틸 (DOM 없이 동작 - 테스트 대상)
 * ------------------------------------------------------------------ */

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

// 같은 요일에 교시가 겹치는 첫 수업 반환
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

// 어떤 출처(localStorage / 서버 / 백업 파일)의 데이터든 안전한 형태로 정리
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

  return {
    classes: finalizeIds(classes),
    tasks: finalizeIds(tasks),
    academic: finalizeIds(academic),
    clubs: finalizeIds(clubs),
    notes: finalizeIds(notes),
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

function safeUrl(u) {
  return typeof u === 'string' && /^https?:\/\//i.test(u) ? u : '';
}

/* ------------------------------------------------------------------
 * 상태 / 저장
 * ------------------------------------------------------------------ */

let appData = buildDefaultData();
let syncId = '';
let localVersion = 0;       // 로컬 변경 횟수 (동기화 중 추가 변경 감지용)
let pushTimer = null;
let pushing = false;
let pushAgain = false;
let noticesLoaded = false;

function lsGet(key) {
  try { return localStorage.getItem(key); } catch (e) { return null; }
}
function lsSet(key, value) {
  try { localStorage.setItem(key, value); return true; } catch (e) { return false; }
}

function isDirty() { return lsGet(LS_DIRTY) === '1'; }
function setDirty(v) { lsSet(LS_DIRTY, v ? '1' : '0'); }
function getRev() { return Number(lsGet(LS_REV)) || 0; }

function loadStoredData() {
  const saved = lsGet(LS_DATA);
  if (!saved) {
    appData = buildDefaultData();
    return;
  }
  try {
    appData = normalizeData(JSON.parse(saved));
  } catch (e) {
    appData = buildDefaultData();
  }
}

function persistLocal() {
  lsSet(LS_DATA, JSON.stringify(appData));
}

// 모든 데이터 변경은 여기로: 로컬 저장 -> 화면 갱신 -> 서버 동기화 예약
function saveData() {
  localVersion += 1;
  persistLocal();
  setDirty(true);
  renderAll();
  scheduleSync();
}

/* ------------------------------------------------------------------
 * 서버 동기화
 * ------------------------------------------------------------------ */

function el(id) { return document.getElementById(id); }
function val(id) { const e = el(id); return e ? e.value.trim() : ''; }

function setSyncStatus(msg) {
  ['sync-status', 'sync-status-detail'].forEach((id) => {
    const e = el(id);
    if (e) e.textContent = msg;
  });
}

function showSyncId() {
  const e = el('sync-my-id');
  if (e) e.value = syncId;
}

function timeText() {
  return new Date().toLocaleTimeString('ko-KR', { hour: '2-digit', minute: '2-digit', second: '2-digit' });
}

async function apiLoad(id) {
  const res = await fetch('/api/sync/load/' + encodeURIComponent(id), { cache: 'no-store' });
  if (res.status === 404) return null;
  if (!res.ok) throw new Error('HTTP ' + res.status);
  const json = await res.json();
  return json && json.success ? json : null;
}

async function apiSave(id, data) {
  const res = await fetch('/api/sync/save', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ userId: id, data }),
  });
  if (!res.ok) throw new Error('HTTP ' + res.status);
  const json = await res.json();
  if (!json.success) throw new Error('save failed');
  return json;
}

function scheduleSync() {
  clearTimeout(pushTimer);
  pushTimer = setTimeout(pushNow, 500);
}

async function pushNow() {
  clearTimeout(pushTimer);
  if (!syncId) return;
  if (pushing) { pushAgain = true; return; }
  pushing = true;
  const idAtStart = syncId;
  const versionAtStart = localVersion;
  try {
    const result = await apiSave(idAtStart, appData);
    if (idAtStart !== syncId) return; // 도중에 다른 ID로 연결됨
    lsSet(LS_REV, String(result.rev));
    if (versionAtStart === localVersion) setDirty(false);
    setSyncStatus(`동기화 완료 (${timeText()})`);
  } catch (e) {
    setSyncStatus('서버 저장 실패 · 이 기기에는 저장됨 (연결되면 자동 재시도)');
  } finally {
    pushing = false;
    if (pushAgain) {
      pushAgain = false;
      pushNow();
    }
  }
}

function adoptRemote(remote) {
  appData = normalizeData(remote.data);
  persistLocal();
  lsSet(LS_REV, String(remote.rev || 1));
  setDirty(false);
  renderAll();
}

// 앱 시작 시: 서버 상태와 로컬 상태를 맞춤
async function syncOnStart() {
  setSyncStatus('서버 확인 중...');
  try {
    const remote = await apiLoad(syncId);
    if (!remote) {
      if (isDirty() || getRev() > 0) await pushNow(); // 서버 데이터가 사라졌으면 로컬로 복구
      else setSyncStatus('준비됨 · 데이터를 저장하면 자동으로 동기화됩니다');
      return;
    }
    const localRev = getRev();
    if (isDirty() || remote.rev < localRev) {
      await pushNow(); // 서버로 보내지 못한 로컬 변경이 있음
    } else if (remote.rev > localRev) {
      adoptRemote(remote); // 다른 기기에서 변경됨
      setSyncStatus(`다른 기기의 변경사항을 불러왔습니다 (${timeText()})`);
    } else {
      setSyncStatus(`동기화됨 (${timeText()})`);
    }
  } catch (e) {
    setSyncStatus('오프라인 · 이 기기에만 저장됨');
  }
}

// 다른 기기에서 바뀐 내용이 있으면 가져오기
async function pullIfNewer() {
  if (!syncId || pushing || isDirty() || document.hidden) return;
  const versionAtStart = localVersion;
  try {
    const remote = await apiLoad(syncId);
    if (!remote || pushing || isDirty() || versionAtStart !== localVersion) return;
    if (remote.rev > getRev()) {
      adoptRemote(remote);
      setSyncStatus(`다른 기기의 변경사항을 불러왔습니다 (${timeText()})`);
    }
  } catch (e) { /* 오프라인이면 조용히 무시 */ }
}

// 동기화 탭을 열 때: 서버에 아직 기록이 없으면 지금 만들어 둠 (다른 기기에서 바로 연결 가능)
function ensureServerRecord() {
  if (getRev() === 0 && !pushing) pushNow();
}

// 다른 기기의 ID로 연결
async function applySyncId() {
  const input = el('sync-user-id');
  const id = input ? input.value.trim() : '';
  if (!id) { alert('불러올 동기화 ID를 입력해주세요.'); return; }
  if (!SYNC_ID_PATTERN.test(id)) { alert('올바른 ID 형식이 아닙니다. (영문/숫자/-/_ 16~64자)'); return; }
  if (id === syncId) { alert('이미 이 기기에서 사용 중인 ID입니다.'); return; }

  let remote;
  try {
    remote = await apiLoad(id);
  } catch (e) {
    alert('서버와 통신하는 중 오류가 발생했습니다.');
    return;
  }
  if (!remote) {
    alert('해당 ID로 저장된 데이터가 없습니다. ID를 다시 확인해주세요.');
    return;
  }
  if (!confirm('이 기기의 현재 데이터가 해당 ID의 데이터로 대체됩니다. 계속할까요?')) return;

  clearTimeout(pushTimer);
  syncId = id;
  lsSet(LS_SYNC_ID, id);
  localVersion += 1;
  adoptRemote(remote);
  showSyncId();
  if (input) input.value = '';
  setSyncStatus(`연결됨 (${timeText()})`);
  alert('데이터를 불러왔습니다.');
}

async function copySyncId() {
  const input = el('sync-my-id');
  if (!input) return;
  try {
    await navigator.clipboard.writeText(input.value);
  } catch (e) {
    // http(LAN 주소) 등 보안 컨텍스트가 아니면 clipboard API를 쓸 수 없어 대체 방식 사용
    input.select();
    input.setSelectionRange(0, input.value.length);
    try { document.execCommand('copy'); } catch (e2) { /* 수동 복사 */ }
  }
  const msg = el('sync-copy-msg');
  if (msg) {
    msg.textContent = '복사되었습니다.';
    setTimeout(() => { msg.textContent = ''; }, 2000);
  }
}

/* ------------------------------------------------------------------
 * 화면 전환 / 모달
 * ------------------------------------------------------------------ */

function switchTab(name) {
  if (!TABS.includes(name)) name = 'dashboard';
  TABS.forEach((t) => {
    const section = el('tab-' + t);
    if (section) section.classList.toggle('hidden', t !== name);
    const nav = el('nav-' + t);
    if (nav) {
      nav.classList.toggle('active', t === name);
    }
  });
  const select = el('mobile-tab-select');
  if (select) select.value = name;
  if (name === 'notices' && !noticesLoaded) loadNoticesApi();
  if (name === 'sync') ensureServerRecord();
}

function toggleModal(id, show) {
  const modal = el(id);
  if (!modal) return;
  modal.classList.toggle('hidden', !show);
  if (show) {
    const dateInput = modal.querySelector('input[type="date"]');
    if (dateInput && !dateInput.value) dateInput.value = formatDateStr(new Date());
    const first = modal.querySelector('input:not([type="date"]), textarea, select');
    if (first) first.focus();
  } else {
    const form = modal.querySelector('form');
    if (form) form.reset();
  }
}

function closeAllModals() {
  document.querySelectorAll('[id$="-modal"]').forEach((m) => {
    if (!m.classList.contains('hidden')) toggleModal(m.id, false);
  });
}

function updateCurrentDateBadge() {
  const now = new Date();
  const badge = el('current-date-badge');
  if (badge) {
    badge.textContent = `${now.getFullYear()}년 ${now.getMonth() + 1}월 ${now.getDate()}일 (${DAY_NAMES[now.getDay()]})`;
  }
}

/* ------------------------------------------------------------------
 * 렌더링 (사용자 입력은 모두 escapeHtml 처리)
 * ------------------------------------------------------------------ */

function emptyHtml(message, extraClass) {
  return `<p class="empty ${extraClass || ''}">${escapeHtml(message)}</p>`;
}

const TRASH_BTN = 'class="icon-del-btn" title="삭제" aria-label="삭제"';

function renderAll() {
  renderDashboard();
  renderTimetable();
  renderTasks();
  renderAcademic();
  renderClubs();
  renderNotes();
}

function renderDashboard() {
  const dow = new Date().getDay();
  const dayEl = el('today-day-name');
  if (dayEl) dayEl.textContent = `${DAY_NAMES[dow]}요일`;

  const classBox = el('dashboard-today-classes');
  if (classBox) {
    const todays = appData.classes.filter((c) => c.day === dow).sort((a, b) => a.start - b.start);
    classBox.innerHTML = todays.length
      ? todays.map((c) => `
        <div class="dash-item dash-item-blue">
          <div class="dash-item-left">
            <div class="dash-period">${c.start}~${c.end}교시</div>
            <div class="dash-item-left" style="flex-direction:column;align-items:flex-start;gap:1px">
              <p class="dash-title">${escapeHtml(c.title)}</p>
              <p class="dash-sub">${periodStart(c.start)}~${periodEnd(c.end)}${c.location ? ' · ' + escapeHtml(c.location) : ''}</p>
            </div>
          </div>
        </div>`).join('')
      : emptyHtml('오늘 예정된 수업이 없습니다.');
  }

  const taskBox = el('dashboard-urgent-tasks');
  if (taskBox) {
    const urgent = appData.tasks
      .filter((t) => !t.completed && calcDday(t.date) <= 7)
      .sort((a, b) => a.date.localeCompare(b.date))
      .slice(0, 5);
    taskBox.innerHTML = urgent.length
      ? urgent.map((t) => {
        const diff = calcDday(t.date);
        return `
        <div class="dash-item dash-item-amber">
          <div class="dash-item-left" style="flex-direction:column;align-items:flex-start;gap:1px">
            <p class="dash-title">${escapeHtml(t.title)}</p>
            <p class="dash-sub">${escapeHtml(t.subject || t.date)}</p>
          </div>
          <span class="badge ${ddayBadgeClass(diff, false)}">${ddayLabel(diff)}</span>
        </div>`;
      }).join('')
      : emptyHtml('마감 임박 과제가 없습니다.');
  }

  const acadBox = el('dashboard-academic-events');
  if (acadBox) {
    const upcoming = appData.academic
      .filter((a) => calcDday(a.date) >= 0)
      .sort((a, b) => a.date.localeCompare(b.date))
      .slice(0, 5);
    acadBox.innerHTML = upcoming.length
      ? upcoming.map((a) => {
        const diff = calcDday(a.date);
        return `
        <div class="dash-item dash-item-green">
          <div class="dash-item-left" style="flex-direction:column;align-items:flex-start;gap:1px">
            <p class="dash-title">${escapeHtml(a.title)}</p>
            <p class="dash-sub">${a.date} (${weekdayOf(a.date)})</p>
          </div>
          <span class="badge ${ddayBadgeClass(diff, false)}">${ddayLabel(diff)}</span>
        </div>`;
      }).join('')
      : emptyHtml('등록된 학사일정이 없습니다.');
  }
}

function classCellHtml(c, period, conflict) {
  const color = conflict ? CONFLICT_COLOR : CLASS_COLORS[c.id % CLASS_COLORS.length];
  const base = `timetable-cell ${color}`;
  if (period !== c.start) return `<div class="${base}"></div>`;
  return `
    <div class="${base}">
      <p class="tt-title">${escapeHtml(c.title)}</p>
      ${c.location ? `<p class="tt-loc">${escapeHtml(c.location)}</p>` : ''}
      ${conflict ? '<p class="tt-warn">⚠ 시간 겹침</p>' : ''}
      <button type="button" onclick="deleteClass(${c.id})" class="tt-del" title="삭제" aria-label="삭제">
        <i class="fa-solid fa-xmark"></i>
      </button>
    </div>`;
}

function renderTimetable() {
  const grid = el('timetable-grid');
  if (!grid) return;
  const conflictIds = findOverlappingIds(appData.classes);
  let html = '';
  for (let p = 1; p <= PERIOD_COUNT; p++) {
    html += '<div class="tt-row">';
    html += `<div class="tt-period">
      <strong>${p}교시</strong>
      <span>${periodStart(p)}</span>
    </div>`;
    for (let day = 1; day <= 5; day++) {
      const here = appData.classes.filter((c) => c.day === day && c.start <= p && p <= c.end);
      if (!here.length) {
        html += '<div class="tt-col"><div class="timetable-cell tt-empty-slot"></div></div>';
      } else {
        html += `<div class="tt-col">${here.map((c) => classCellHtml(c, p, conflictIds.has(c.id))).join('')}</div>`;
      }
    }
    html += '</div>';
  }
  grid.innerHTML = html;
}

function renderTasks() {
  const box = el('task-list');
  if (!box) return;
  const sorted = [...appData.tasks].sort((a, b) => (
    Number(a.completed) - Number(b.completed) || a.date.localeCompare(b.date) || a.id - b.id
  ));
  const open = sorted.filter((t) => !t.completed).length;
  const count = el('task-count');
  if (count) count.textContent = `총 ${sorted.length}개 (미완료 ${open}개)`;

  box.innerHTML = sorted.length
    ? sorted.map((t) => {
      const diff = calcDday(t.date);
      return `
      <div class="task-row">
        <input type="checkbox" ${t.completed ? 'checked' : ''} onchange="toggleTask(${t.id})" class="task-check" aria-label="완료" />
        <div class="task-main">
          <p class="task-title ${t.completed ? 'done' : ''}">${escapeHtml(t.title)}</p>
          <p class="task-meta">${t.subject ? escapeHtml(t.subject) + ' · ' : ''}${t.date} (${weekdayOf(t.date)})</p>
        </div>
        <span class="badge ${ddayBadgeClass(diff, t.completed)}">${t.completed ? '완료' : ddayLabel(diff)}</span>
        <button type="button" onclick="deleteTask(${t.id})" ${TRASH_BTN}><i class="fa-solid fa-trash-can"></i></button>
      </div>`;
    }).join('')
    : emptyHtml('등록된 과제가 없습니다.', 'py-8');
}

function renderAcademic() {
  const box = el('academic-list');
  if (!box) return;
  const sorted = [...appData.academic].sort((a, b) => a.date.localeCompare(b.date) || a.id - b.id);
  box.innerHTML = sorted.length
    ? sorted.map((a) => {
      const diff = calcDday(a.date);
      const past = diff < 0;
      return `
      <div class="acad-card ${past ? 'is-past' : ''}">
        <div class="acad-main">
          <span class="cat-tag ${CATEGORY_STYLES[a.category]}">${escapeHtml(CATEGORY_LABELS[a.category])}</span>
          <p class="acad-title">${escapeHtml(a.title)}</p>
          <p class="acad-date">${a.date} (${weekdayOf(a.date)})</p>
        </div>
        <span class="badge ${ddayBadgeClass(diff, past)}">${ddayLabel(diff)}</span>
        <button type="button" onclick="deleteAcademic(${a.id})" ${TRASH_BTN}><i class="fa-solid fa-trash-can"></i></button>
      </div>`;
    }).join('')
    : emptyHtml('등록된 학사 일정이 없습니다.', 'col-span-2 py-8');
}

function renderClubs() {
  const box = el('club-list');
  if (!box) return;
  box.innerHTML = appData.clubs.length
    ? appData.clubs.map((c) => `
      <div class="info-card">
        <div class="info-card-head">
          <h3>${escapeHtml(c.name)}</h3>
          <button type="button" onclick="deleteClub(${c.id})" ${TRASH_BTN}><i class="fa-solid fa-trash-can"></i></button>
        </div>
        <p class="info-card-body">${escapeHtml(c.desc)}</p>
        ${c.schedule ? `<p class="sched-pill"><i class="fa-solid fa-clock"></i> ${escapeHtml(c.schedule)}</p>` : ''}
      </div>`).join('')
    : emptyHtml('등록된 동아리 정보가 없습니다.', 'col-span-3 py-8');
}

function renderNotes() {
  const box = el('note-list');
  if (!box) return;
  const sorted = [...appData.notes].sort((a, b) => b.date.localeCompare(a.date) || b.id - a.id);
  box.innerHTML = sorted.length
    ? sorted.map((n) => `
      <div class="info-card">
        <div class="info-card-head">
          <h3>${escapeHtml(n.title)}</h3>
          <button type="button" onclick="deleteNote(${n.id})" ${TRASH_BTN}><i class="fa-solid fa-trash-can"></i></button>
        </div>
        <p class="info-card-body note-scroll">${escapeHtml(n.content)}</p>
        <p class="note-date">${n.date}</p>
      </div>`).join('')
    : emptyHtml('작성된 강의노트가 없습니다.', 'col-span-3 py-8');
}

async function loadNoticesApi() {
  const box = el('notice-list');
  if (!box) return;
  box.innerHTML = emptyHtml('불러오는 중...');
  let notices;
  try {
    if (NOTICE_API_URL) {
      const res = await fetch(NOTICE_API_URL);
      if (!res.ok) throw new Error('HTTP ' + res.status);
      const json = await res.json();
      const items = Array.isArray(json) ? json : (json && json.items) || [];
      notices = items.map((n) => ({
        title: str(n.title, 200),
        date: str(n.date, 20),
        category: str(n.category || '공지', 20),
        url: safeUrl(n.url),
      }));
    } else {
      notices = SAMPLE_NOTICES;
    }
  } catch (e) {
    box.innerHTML = emptyHtml('공지사항을 불러오지 못했습니다.');
    return;
  }
  noticesLoaded = true;
  box.innerHTML = notices.length
    ? notices.map((n) => {
      const title = escapeHtml(n.title);
      const titleHtml = n.url
        ? `<a href="${escapeHtml(n.url)}" target="_blank" rel="noopener noreferrer" class="hover:underline">${title}</a>`
        : title;
      return `
      <div class="notice-row">
        <span class="notice-cat">${escapeHtml(n.category)}</span>
        <p class="notice-title">${titleHtml}</p>
        <span class="notice-date">${escapeHtml(n.date)}</span>
      </div>`;
    }).join('')
    : emptyHtml('등록된 공지사항이 없습니다.');
}

/* ------------------------------------------------------------------
 * 추가 / 삭제
 * ------------------------------------------------------------------ */

function addClass(event) {
  event.preventDefault();
  const title = str(val('class-title'), 100);
  if (!title) return;
  const cand = {
    day: intIn(val('class-day'), 1, 5, 1),
    start: intIn(val('class-start'), 1, PERIOD_COUNT, 1),
    end: intIn(val('class-end'), 1, PERIOD_COUNT, 1),
  };
  if (cand.end < cand.start) {
    alert('종료 교시는 시작 교시보다 빠를 수 없습니다.');
    return;
  }
  const clash = findOverlap(appData.classes, cand);
  if (clash && !confirm(`'${clash.title}' 수업과 시간이 겹칩니다. 그래도 추가할까요?`)) return;

  appData.classes.push({ id: nextId(appData.classes), title, location: str(val('class-location'), 100), ...cand });
  saveData();
  toggleModal('class-modal', false);
}

function addTask(event) {
  event.preventDefault();
  const title = str(val('task-title'), 200);
  const date = val('task-date');
  if (!title || !isDateStr(date)) return;
  appData.tasks.push({ id: nextId(appData.tasks), title, subject: str(val('task-subject'), 100), date, completed: false });
  saveData();
  toggleModal('task-modal', false);
}

function addAcademicEvent(event) {
  event.preventDefault();
  const title = str(val('academic-title'), 200);
  const date = val('academic-date');
  if (!title || !isDateStr(date)) return;
  const category = Object.prototype.hasOwnProperty.call(CATEGORY_STYLES, val('academic-category')) ? val('academic-category') : '기타';
  appData.academic.push({ id: nextId(appData.academic), title, date, category });
  saveData();
  toggleModal('academic-modal', false);
}

function addClub(event) {
  event.preventDefault();
  const name = str(val('club-name'), 100);
  if (!name) return;
  appData.clubs.push({ id: nextId(appData.clubs), name, desc: str(val('club-desc'), 1000), schedule: str(val('club-schedule'), 100) });
  saveData();
  toggleModal('club-modal', false);
}

function addNote(event) {
  event.preventDefault();
  const title = str(val('note-title'), 200);
  if (!title) return;
  appData.notes.push({ id: nextId(appData.notes), title, content: str(el('note-content').value, 10000), date: formatDateStr(new Date()) });
  saveData();
  toggleModal('note-modal', false);
}

function toggleTask(id) {
  const t = appData.tasks.find((x) => x.id === id);
  if (!t) return;
  t.completed = !t.completed;
  saveData();
}

function removeFrom(listName, id, message) {
  if (!confirm(message)) return;
  appData[listName] = appData[listName].filter((x) => x.id !== id);
  saveData();
}

function deleteClass(id) { removeFrom('classes', id, '이 수업을 삭제할까요?'); }
function deleteTask(id) { removeFrom('tasks', id, '이 과제를 삭제할까요?'); }
function deleteAcademic(id) { removeFrom('academic', id, '이 학사 일정을 삭제할까요?'); }
function deleteClub(id) { removeFrom('clubs', id, '이 동아리를 삭제할까요?'); }
function deleteNote(id) { removeFrom('notes', id, '이 노트를 삭제할까요?'); }

/* ------------------------------------------------------------------
 * 백업 / 복원
 * ------------------------------------------------------------------ */

function exportData() {
  const payload = { app: 'campus-life-assistant', version: 1, exportedAt: new Date().toISOString(), data: appData };
  const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `campus-life-backup-${formatDateStr(new Date())}.json`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function importData(event) {
  const input = event.target;
  const file = input.files && input.files[0];
  if (!file) return;
  if (file.size > MAX_IMPORT_BYTES) {
    alert('파일이 너무 큽니다. (최대 2MB)');
    input.value = '';
    return;
  }
  const reader = new FileReader();
  reader.onload = () => {
    try {
      const parsed = JSON.parse(reader.result);
      const data = normalizeData(parsed && parsed.data ? parsed.data : parsed);
      const total = Object.values(data).reduce((sum, list) => sum + list.length, 0);
      if (total === 0) {
        alert('불러올 데이터가 없습니다. 올바른 백업 파일인지 확인해주세요.');
        return;
      }
      if (!confirm(`백업 파일의 데이터(${total}개 항목)로 현재 데이터를 대체할까요?`)) return;
      appData = data;
      saveData();
      alert('데이터를 복원했습니다.');
    } catch (e) {
      alert('올바른 백업 파일이 아닙니다.');
    } finally {
      input.value = '';
    }
  };
  reader.onerror = () => { alert('파일을 읽을 수 없습니다.'); input.value = ''; };
  reader.readAsText(file);
}

/* ------------------------------------------------------------------
 * 초기화
 * ------------------------------------------------------------------ */

async function init() {
  loadStoredData();
  updateCurrentDateBadge();
  renderAll();
  switchTab('dashboard');

  // 수업 시작 교시를 바꾸면 종료 교시가 더 빠르지 않게 맞춤
  const startSel = el('class-start');
  const endSel = el('class-end');
  if (startSel && endSel) {
    startSel.addEventListener('change', () => {
      if (Number(endSel.value) < Number(startSel.value)) endSel.value = startSel.value;
    });
  }

  // 모달: ESC 또는 바깥 영역 클릭으로 닫기
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape') closeAllModals(); });
  document.querySelectorAll('[id$="-modal"]').forEach((m) => {
    m.addEventListener('mousedown', (e) => { if (e.target === m) toggleModal(m.id, false); });
  });

  // 동기화 ID: 처음 접속하면 자동 생성
  syncId = lsGet(LS_SYNC_ID) || '';
  if (!SYNC_ID_PATTERN.test(syncId)) {
    syncId = generateSyncId();
    lsSet(LS_SYNC_ID, syncId);
    lsSet(LS_REV, '0');
    setDirty(false);
  }
  showSyncId();

  window.addEventListener('online', () => { if (isDirty()) pushNow(); else pullIfNewer(); });
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden) { if (isDirty()) pushNow(); else pullIfNewer(); }
  });
  setInterval(() => {
    if (isDirty()) pushNow();
    else pullIfNewer();
  }, 30000);

  await syncOnStart();
}

if (typeof document !== 'undefined') {
  document.addEventListener('DOMContentLoaded', init);
}

if (typeof module !== 'undefined' && module.exports) {
  module.exports = {
    normalizeData, escapeHtml, isDateStr, formatDateStr, calcDday, ddayLabel,
    findOverlap, findOverlappingIds, generateSyncId, SYNC_ID_PATTERN, buildDefaultData,
  };
}
