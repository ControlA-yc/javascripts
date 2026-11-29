'use strict';

const { MAX_BODY_BYTES, RATE_LIMIT } = require('./config');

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
  for (const [ip, h] of hits) {
    if (h.resetAt <= now) hits.delete(ip);
  }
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

function notFound(res) {
  res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
  res.end('Not found');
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
        chunks.length = 0;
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

module.exports = { isRateLimited, sendJson, notFound, readJsonBody };
