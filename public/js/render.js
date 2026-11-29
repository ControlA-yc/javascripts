'use strict';

const TRASH_BTN = 'class="icon-del-btn" title="삭제" aria-label="삭제"';

function emptyHtml(message, extraClass) {
  return `<p class="empty ${extraClass || ''}">${escapeHtml(message)}</p>`;
}

function switchTab(name) {
  if (!TABS.includes(name)) name = 'dashboard';
  TABS.forEach((t) => {
    const section = el('tab-' + t);
    if (section) section.classList.toggle('hidden', t !== name);
    const nav = el('nav-' + t);
    if (nav) nav.classList.toggle('active', t === name);
  });
  const select = el('mobile-tab-select');
  if (select) select.value = name;
  if (name === 'notices') {
    if (!noticesLoaded) loadNoticesApi();
    else renderNoticeList();
  }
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

function renderAll() {
  renderDashboard();
  renderTimetable();
  renderTasks();
  renderAcademic();
  renderClubs();
  renderNotes();
  if (noticesLoaded) renderNoticeList();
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

function renderNoticeList() {
  const box = el('notice-list');
  if (!box) return;

  const customItems = [...(appData.notices || [])].sort((a, b) => b.date.localeCompare(a.date) || b.id - a.id);
  const merged = [...customItems, ...remoteNotices];

  box.innerHTML = merged.length
    ? merged.map((n) => {
      const title = escapeHtml(n.title);
      const titleHtml = n.url
        ? `<a href="${escapeHtml(n.url)}" target="_blank" rel="noopener noreferrer" class="hover:underline">${title}</a>`
        : title;
      const delBtn = n.custom
        ? `<button type="button" onclick="deleteNotice(${n.id})" ${TRASH_BTN}><i class="fa-solid fa-trash-can"></i></button>`
        : '';
      return `
      <div class="notice-row">
        <span class="notice-cat">${escapeHtml(n.category)}</span>
        <p class="notice-title">${titleHtml}</p>
        <span class="notice-date">${escapeHtml(n.date)}</span>
        ${delBtn}
      </div>`;
    }).join('')
    : emptyHtml('등록된 공지사항이 없습니다.');
}

async function loadNoticesApi() {
  const box = el('notice-list');
  const banner = el('notice-status-banner');
  if (!box) return;
  box.innerHTML = emptyHtml('공지사항을 불러오는 중...');

  try {
    if (NOTICE_API_URL) {
      const res = await fetch(NOTICE_API_URL, { cache: 'no-store' });
      if (!res.ok) throw new Error('HTTP ' + res.status);
      const json = await res.json();
      const items = Array.isArray(json) ? json : (json && json.items) || [];
      remoteNotices = items.map((n) => ({
        title: str(n.title, 200),
        date: str(n.date, 20),
        category: str(n.category || '연암공대', 20),
        url: safeUrl(n.url),
        custom: false,
      }));
      if (banner) {
        const msg = json && json.source === 'live'
          ? '연암공과대학교 공지 및 직접 등록한 공지 목록입니다.'
          : '기본 공지 및 직접 등록한 공지 목록입니다.';
        banner.innerHTML = `<i class="fa-solid fa-circle-info" aria-hidden="true"></i><span>${escapeHtml(msg)}</span>`;
      }
    } else {
      remoteNotices = SAMPLE_NOTICES.map((n) => ({ ...n, custom: false }));
    }
    noticesLoaded = true;
    renderNoticeList();
  } catch (e) {
    remoteNotices = SAMPLE_NOTICES.map((n) => ({ ...n, custom: false }));
    noticesLoaded = true;
    renderNoticeList();
    if (banner) {
      banner.innerHTML = `<i class="fa-solid fa-triangle-exclamation" aria-hidden="true"></i><span>공지를 불러오지 못해 등록된 공지만 표시합니다.</span>`;
    }
  }
}
