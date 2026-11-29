'use strict';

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
  pushTimer = setTimeout(pushNow, 150);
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
    if (idAtStart !== syncId) return;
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

async function syncOnStart() {
  setSyncStatus('서버 확인 중...');
  try {
    const remote = await apiLoad(syncId);
    if (!remote) {
      if (isDirty() || getRev() > 0) await pushNow();
      else setSyncStatus('준비됨 · 데이터를 저장하면 자동으로 동기화됩니다');
      return;
    }
    const localRev = getRev();
    if (isDirty() || remote.rev < localRev) {
      await pushNow();
    } else if (remote.rev > localRev) {
      adoptRemote(remote);
      setSyncStatus(`다른 기기의 변경사항을 불러왔습니다 (${timeText()})`);
    } else {
      setSyncStatus(`동기화됨 (${timeText()})`);
    }
  } catch (e) {
    setSyncStatus('오프라인 · 이 기기에만 저장됨');
  }
}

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

function ensureServerRecord() {
  if (getRev() === 0 && !pushing) pushNow();
}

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

async function setCustomSyncCode(rawCode){
  const code = String(rawCode || '').trim();
  if(!SYNC_ID_PATTERN.test(code)){
    alert('올바른 ID 형식이 아닙니다. (영문/숫자/-/_ 8~64자)');
    return false;
  }
  if(code === syncId){
    await pushNow();
    return true;
  }

  let remote = null;
  try{
    remote = await apiLoad(code);
  } catch(e){
    alert('서버 확인 중 오류가 발생했습니다. 로컬에는 저장되며 연결 시 업로드됩니다.');
  }

  if(remote && remote.data){
    const loadExisting = confirm('이미 해당 코드에 저장된 데이터가 있습니다. 서버 데이터를 불러오시겠습니까? (취소하면 현재 데이터를 업로드합니다.)')
    clearTimeout(pushTimer);
    syncId = code;
    lsSet(LS_SYNC_ID, code);
    showSyncId();
    if(loadExisting){
      localVersion += 1;
      adoptRemote(remote);
      setSyncStatus(`연결됨 (${timeText()})`);
      return true;
    }
  }

  clearTimeout(pushTimer);
  syncId = code;
  lsSet(LS_SYNC_ID, code);
  lsSet(LS_REV, '0');
  localVersion += 1;
  persistLocal();
  setDirty(true);
  showSyncId();
  await pushNow();
  return true;
}

async function issueNewSyncCode(prefix = ''){
  const cleanPrefix = String(prefix || '').replace(/[^A-Za-z0-9_-]/g, '').slice(0,20);
  const randomHex = generateSyncId().slice(0,12);
  const code = cleanPrefix ? `${cleanPrefix}-${randomHex}` : randomHex;
  return setCustomSyncCode(code);
}

async function copySyncId() {
  const input = el('sync-my-id');
  if (!input) return;
  try {
    await navigator.clipboard.writeText(input.value);
  } catch (e) {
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

function bindSyncCodeControls() {
  const input = el('sync-custom-input');
  const setBtn = el('sync-set-code-btn');
  const issueBtn = el('sync-issue-code-btn');

  if (setBtn && input) {
    setBtn.addEventListener('click', async () => {
      const ok = await setCustomSyncCode(input.value);
      if (ok) input.value = '';
    });

    input.addEventListener('keydown', async (e) => {
      if (e.key === 'Enter') {
        e.preventDefault();
        const ok = await setCustomSyncCode(input.value);
        if (ok) input.value = '';
      }
    });
  }

  if (issueBtn) {
    issueBtn.addEventListener('click', async () => {
      await issueNewSyncCode();
    });
  }
}