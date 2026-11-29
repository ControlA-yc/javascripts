'use strict';

const fs = require('fs');
const path = require('path');
const { PUBLIC_DIR, MIME } = require('./config');
const { notFound } = require('./http-utils');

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
  if (rel.includes('\0') || rel.split('/').some((seg) => seg.startsWith('.'))) {
    return notFound(res);
  }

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

module.exports = { serveStatic };
