'use strict';

const http = require('http');
const { DATA_DIR } = require('./server/config');
const { isRateLimited, sendJson } = require('./server/http-utils');
const { handleApi } = require('./server/api');
const { serveStatic } = require('./server/static');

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
      if (!res.headersSent) {
        sendJson(res, 500, { success: false, message: '서버 오류가 발생했습니다.' });
      } else {
        res.end();
      }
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
