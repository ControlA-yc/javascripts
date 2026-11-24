'use strict';

/**
 * Campus Life Assistant - 서버
 * - 외부 패키지 없이 Node.js 내장 모듈만 사용합니다 (npm install 불필요).
 * - 사용자별 데이터는 data/<동기화ID>.json 파일 하나로 저장됩니다.
 */

const http = require('http');
const fs = require('fs');
const path = require('path');

const PUBLIC_DIR = path.join(__dirname, 'public');
const DATA_DIR = path.resolve(process.env.DATA_DIR || path.join(__dirname, 'data'));

// 동기화 ID: 영문/숫자/-/_ 16~64자 (점, 슬래시가 없어 경로 조작이 불가능)
const ID_PATTERN = /^[A-Za-z0-9_-]{16,64}$/;
const MAX_BODY_BYTES = 2 * 1024 * 1024;
const MAX_ITEMS_PER_LIST = 2000;
const DATA_LISTS = ['classes', 'tasks', 'academic', 'clubs', 'notes'];
const RATE_LIMIT = { windowMs: 60 * 1000, max: 300 }; // IP당 1분 300회

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.ico': 'image/x-icon',
  '.txt': 'text/plain; charset=utf-8',
};

// ---------------------------------------------------------------- 저장소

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
    // 깨진 파일은 지우지 않고 백업해 둔 뒤 없는 것으로 취급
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
  fs.renameSync(tmp, file); // 원자적 교체: 저장 도중 종료돼도 기존 파일이 깨지지 않음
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

// ---------------------------------------------------------------- 유틸

const hits = new Map();
function isRateLimited(ip) {
  const now = Date.now();
  let h = hits.get(ip);
  if (!h || h.resetAt <= now) {
    h = { count: 0, resetAt: now + RATE_LIMIT.windowMs };
    hits.set(ip, h);
  }
  h.count += 1;
  return h.count > RATE_LIMIT.max;
}
setInterval(() => {
  const now = Date.now();
  for (const [ip, h] of hits) if (h.resetAt <= now) hits.delete(ip);
}, 60 * 1000).unref();

function sendJson(res, status, body) {
  const payload = JSON.stringify(body);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': Buffer.byteLength(payload),
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff',
  });
  res.end(payload);
}

function readJsonBody(req) {
  return new Promise((resolve, reject) => {
    let size = 0;
    let tooLarge = false;
    const chunks = [];
    req.on('data', (chunk) => {
      size += chunk.length;
      if (size > MAX_BODY_BYTES) {
        tooLarge = true;
        chunks.length = 0; // 더 이상 쌓지 않고 나머지는 버림
      } else if (!tooLarge) {
        chunks.push(chunk);
      }
    });
    req.on('end', () => {
      if (tooLarge) return reject(Object.assign(new Error('too large'), { status: 413 }));
      try {
        resolve(JSON.parse(Buffer.concat(chunks).toString('utf8') || 'null'));
      } catch (e) {
        reject(Object.assign(new Error('bad json'), { status: 400 }));
      }
    });
    req.on('error', reject);
  });
}

// ---------------------------------------------------------------- API

async function handleApi(req, res, pathname) {
  if (req.method === 'GET' && pathname === '/api/health') {
    return sendJson(res, 200, { ok: true });
  }

  // 데이터 저장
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

  // 데이터 불러오기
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

// ---------------------------------------------------------------- 정적 파일

function serveStatic(req, res, pathname) {
  if (req.method !== 'GET' && req.method !== 'HEAD') {
    res.writeHead(405, { Allow: 'GET, HEAD' });
    return res.end();
  }
  if (pathname === '/') pathname = '/index.html';

  let rel;
  try {
    rel = decodeURIComponent(pathname);
  } catch (e) {
    return notFound(res);
  }
  // 숨김 파일(.git 등)과 널 문자 차단
  if (rel.includes('\0') || rel.split('/').some((seg) => seg.startsWith('.'))) return notFound(res);

  const full = path.join(PUBLIC_DIR, path.normalize(rel));
  if (!full.startsWith(PUBLIC_DIR + path.sep)) return notFound(res);

  fs.stat(full, (err, st) => {
    if (err || !st.isFile()) return notFound(res);
    res.writeHead(200, {
      'Content-Type': MIME[path.extname(full).toLowerCase()] || 'application/octet-stream',
      'Content-Length': st.size,
      'Cache-Control': 'no-cache',
      'X-Content-Type-Options': 'nosniff',
    });
    if (req.method === 'HEAD') return res.end();
    fs.createReadStream(full).on('error', () => res.destroy()).pipe(res);
  });
}

function notFound(res) {
  res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
  res.end('Not found');
}

// ---------------------------------------------------------------- 서버

async function handle(req, res) {
  const { pathname } = new URL(req.url, 'http://localhost');

  if (pathname.startsWith('/api/')) {
    if (isRateLimited(req.socket.remoteAddress || 'unknown')) {
      return sendJson(res, 429, { success: false, message: '요청이 너무 많습니다. 잠시 후 다시 시도하세요.' });
    }
    return handleApi(req, res, pathname);
  }
  return serveStatic(req, res, pathname);
}

function createServer() {
  return http.createServer((req, res) => {
    handle(req, res).catch((err) => {
      console.error(err);
      if (!res.headersSent) sendJson(res, 500, { success: false, message: '서버 오류가 발생했습니다.' });
      else res.end();
    });
  });
}

if (require.main === module) {
  const PORT = Number(process.env.PORT) || 3000;
  const HOST = process.env.HOST || '0.0.0.0';
  const server = createServer();
  server.on('error', (err) => {
    if (err.code === 'EADDRINUSE') {
      console.error(`포트 ${PORT}가 이미 사용 중입니다. 다른 포트로 실행하세요. 예) PORT=3001 npm start`);
    } else {
      console.error(err);
    }
    process.exit(1);
  });
  server.listen(PORT, HOST, () => {
    console.log(`서버 실행 성공: http://localhost:${PORT}`);
    console.log(`데이터 저장 위치: ${DATA_DIR}`);
  });
}

module.exports = { createServer };
