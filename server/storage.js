'use strict';

const fs = require('fs');
const path = require('path');
const { DATA_DIR, MAX_ITEMS_PER_LIST, DATA_LISTS } = require('./config');

function filePathFor(id) {
  return path.join(DATA_DIR, id + '.json');
}

function readEntry(id) {
  const file = filePathFor(id);
  let text;
  try {
    text = fs.readFileSync(file, 'utf8');
  } catch (err) {
    if (err.code === 'ENOENT') return null;
    throw err;
  }
  try {
    return JSON.parse(text);
  } catch (err) {
    const backup = `${file}.corrupt-${Date.now()}`;
    fs.renameSync(file, backup);
    console.error(`[경고] ${id}.json 파싱 실패 -> 백업: ${backup}`);
    return null;
  }
}

function writeEntry(id, entry) {
  fs.mkdirSync(DATA_DIR, { recursive: true });
  const file = filePathFor(id);
  const tmp = `${file}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(entry));
  fs.renameSync(tmp, file);
}

function sanitizeData(data) {
  if (!data || typeof data !== 'object' || Array.isArray(data)) return null;
  const out = {};
  for (const key of DATA_LISTS) {
    const list = Array.isArray(data[key]) ? data[key] : [];
    out[key] = list
      .filter((item) => item && typeof item === 'object' && !Array.isArray(item))
      .slice(0, MAX_ITEMS_PER_LIST);
  }
  return out;
}

module.exports = { filePathFor, readEntry, writeEntry, sanitizeData };
