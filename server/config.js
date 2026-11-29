'use strict';

const path = require('path');

const ROOT_DIR = path.resolve(__dirname, '..');
const PUBLIC_DIR = path.join(ROOT_DIR, 'public');
const DATA_DIR = path.resolve(process.env.DATA_DIR || path.join(ROOT_DIR, 'data'));

const ID_PATTERN = /^[A-Za-z0-9_-]{16,64}$/;
const MAX_BODY_BYTES = 2 * 1024 * 1024;
const MAX_ITEMS_PER_LIST = 2000;
const DATA_LISTS = ['classes', 'tasks', 'academic', 'clubs', 'notes', 'notices'];
const RATE_LIMIT = { windowMs: 60 * 1000, max: 300 };

const NOTICE_SOURCE_URLS = [
  'https://www.yc.ac.kr/www/yc-notice.do',
];
const NOTICE_CACHE_TTL_MS = 5 * 60 * 1000;

const FALLBACK_NOTICES = [
  { title: '[학사] 2학기 기말고사 일정 안내', date: '2026-11-20', category: '연암공대', url: 'https://www.yc.ac.kr/www/index.do' },
  { title: '[장학] 2027학년도 1학기 교내 장학금 신청 안내', date: '2026-11-18', category: '연암공대', url: 'https://www.yc.ac.kr/www/index.do' },
  { title: '[행사] 겨울학기 계절수업 수강신청 안내', date: '2026-11-15', category: '연암공대', url: 'https://www.yc.ac.kr/www/index.do' },
  { title: '[시설] 도서관 시험기간 24시간 운영 안내', date: '2026-11-12', category: '연암공대', url: 'https://www.yc.ac.kr/www/index.do' },
];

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

module.exports = {
  ROOT_DIR, PUBLIC_DIR, DATA_DIR, ID_PATTERN, MAX_BODY_BYTES,
  MAX_ITEMS_PER_LIST, DATA_LISTS, RATE_LIMIT, NOTICE_SOURCE_URLS,
  NOTICE_CACHE_TTL_MS, FALLBACK_NOTICES, MIME,
};
