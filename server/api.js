'use strict';

const { ID_PATTERN } = require('./config');
const { sendJson, readJsonBody } = require('./http-utils');
const { readEntry, writeEntry, sanitizeData } = require('./storage');
const { getYonamNotices } = require('./notices');

async function handleApi(req, res, pathname) {
  if (req.method === 'GET' && pathname === '/api/health') {
    return sendJson(res, 200, { ok: true });
  }

  if (req.method === 'GET' && pathname === '/api/notices') {
    const result = await getYonamNotices();
    return sendJson(res, 200, { success: true, source: result.source, items: result.items });
  }

  if (req.method === 'POST' && pathname === '/api/sync/save') {
    let body;
    try {
      body = await readJsonBody(req);
    } catch (e) {
      const tooLarge = e.status === 413;
      return sendJson(res, e.status || 400, {
        success: false,
        message: tooLarge ? '데이터가 너무 큽니다.' : '잘못된 요청입니다.',
      });
    }
    const userId = body && typeof body.userId === 'string' ? body.userId : '';
    if (!ID_PATTERN.test(userId)) {
      return sendJson(res, 400, { success: false, message: '동기화 ID 형식이 올바르지 않습니다.' });
    }
    const data = sanitizeData(body.data);
    if (!data) {
      return sendJson(res, 400, { success: false, message: '데이터가 필요합니다.' });
    }
    const prev = readEntry(userId);
    const entry = { rev: ((prev && prev.rev) || 0) + 1, updatedAt: Date.now(), data };
    writeEntry(userId, entry);
    return sendJson(res, 200, { success: true, rev: entry.rev, updatedAt: entry.updatedAt });
  }

  const m = pathname.match(/^\/api\/sync\/load\/([^/]+)$/);
  if (req.method === 'GET' && m) {
    let userId;
    try {
      userId = decodeURIComponent(m[1]);
    } catch (e) {
      userId = '';
    }
    if (!ID_PATTERN.test(userId)) {
      return sendJson(res, 400, { success: false, message: '동기화 ID 형식이 올바르지 않습니다.' });
    }
    const entry = readEntry(userId);
    if (!entry) {
      return sendJson(res, 404, { success: false, message: '해당 ID로 저장된 데이터가 없습니다.' });
    }
    return sendJson(res, 200, {
      success: true,
      rev: entry.rev || 1,
      updatedAt: entry.updatedAt || 0,
      data: entry.data,
    });
  }

  return sendJson(res, 404, { success: false, message: 'Not found' });
}

module.exports = { handleApi };
