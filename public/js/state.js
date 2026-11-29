'use strict';

let appData = buildDefaultData();
let syncId = '';
let localVersion = 0;
let pushTimer = null;
let pushing = false;
let pushAgain = false;
let noticesLoaded = false;
let remoteNotices = [];

function el(id) { return document.getElementById(id); }
function val(id) { const e = el(id); return e ? e.value.trim() : ''; }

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

function saveData() {
  localVersion += 1;
  persistLocal();
  setDirty(true);
  renderAll();
  scheduleSync();
}
