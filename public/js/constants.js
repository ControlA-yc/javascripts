'use strict';

const LS_DATA = 'cla_local_app_data';
const LS_SYNC_ID = 'cla_sync_id';
const LS_REV = 'cla_sync_rev';
const LS_DIRTY = 'cla_sync_dirty';

const SYNC_ID_PATTERN = /^[A-Za-z0-9_-]{16,64}$/;
const TABS = ['dashboard', 'timetable', 'tasks', 'academic', 'clubs', 'notes', 'notices', 'sync'];
const DAY_NAMES = ['일', '월', '화', '수', '목', '금', '토'];
const PERIOD_COUNT = 8;
const MAX_IMPORT_BYTES = 2 * 1024 * 1024;

const CLASS_COLORS = [
  'tt-c0', 'tt-c1', 'tt-c2', 'tt-c3',
  'tt-c4', 'tt-c5', 'tt-c6', 'tt-c7',
];
const CONFLICT_COLOR = 'tt-conflict';

const CATEGORY_STYLES = {
  '시험': 'cat-exam',
  '축제': 'cat-fest',
  '휴강': 'cat-off',
  '기타': 'cat-etc',
};
const CATEGORY_LABELS = { '시험': '시험', '축제': '축제/행사', '휴강': '휴강/보강', '기타': '기타' };

const NOTICE_API_URL = '/api/notices';
const SAMPLE_NOTICES = [
  { title: '[학사] 2학기 기말고사 일정 안내', date: '2026-11-20', category: '학사', url: '' },
  { title: '[장학] 2027학년도 1학기 교내 장학금 신청 안내', date: '2026-11-18', category: '장학', url: '' },
  { title: '[행사] 겨울학기 계절수업 수강신청 안내', date: '2026-11-15', category: '행사', url: '' },
  { title: '[시설] 도서관 시험기간 24시간 운영 안내', date: '2026-11-12', category: '시설', url: '' },
];

if (typeof module !== 'undefined' && module.exports) {
  module.exports = {
    LS_DATA, LS_SYNC_ID, LS_REV, LS_DIRTY,
    SYNC_ID_PATTERN, TABS, DAY_NAMES, PERIOD_COUNT, MAX_IMPORT_BYTES,
    CLASS_COLORS, CONFLICT_COLOR, CATEGORY_STYLES, CATEGORY_LABELS,
    NOTICE_API_URL, SAMPLE_NOTICES,
  };
}
