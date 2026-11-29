'use strict';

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

function addNotice(event) {
  event.preventDefault();
  const title = str(val('notice-title'), 200);
  const date = val('notice-date');
  if (!title || !isDateStr(date)) return;
  const category = str(val('notice-category') || '직접등록', 20) || '직접등록';
  const url = safeUrl(val('notice-url'));

  appData.notices.push({
    id: nextId(appData.notices),
    title,
    date,
    category,
    url,
    custom: true,
  });
  saveData();
  renderNoticeList();
  toggleModal('notice-modal', false);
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
function deleteNotice(id) {
  removeFrom('notices', id, '이 공지를 삭제할까요?');
  renderNoticeList();
}

async function init() {
  loadStoredData();
  updateCurrentDateBadge();
  renderAll();
  switchTab('dashboard');

  const startSel = el('class-start');
  const endSel = el('class-end');
  if (startSel && endSel) {
    startSel.addEventListener('change', () => {
      if (Number(endSel.value) < Number(startSel.value)) endSel.value = startSel.value;
    });
  }

  document.addEventListener('keydown', (e) => { if (e.key === 'Escape') closeAllModals(); });
  document.querySelectorAll('[id$="-modal"]').forEach((m) => {
    m.addEventListener('mousedown', (e) => { if (e.target === m) toggleModal(m.id, false); });
  });

  syncId = lsGet(LS_SYNC_ID) || '';
  if (!SYNC_ID_PATTERN.test(syncId)) {
    syncId = generateSyncId();
    lsSet(LS_SYNC_ID, syncId);
    lsSet(LS_REV, '0');
    setDirty(false);
  }
  showSyncId();
  bindSyncCodeControls();

  window.addEventListener('online', () => { if (isDirty()) pushNow(); else pullIfNewer(); });
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden) { if (isDirty()) pushNow(); else pullIfNewer(); }
  });
  setInterval(() => {
    if (isDirty()) pushNow();
    else pullIfNewer();
  }, 30000);

  window.addEventListener('pagehide', () => {
    if(isDirty()) pushNow();
  });

  await syncOnStart();
}

if (typeof document !== 'undefined') {
  document.addEventListener('DOMContentLoaded', init);
}
