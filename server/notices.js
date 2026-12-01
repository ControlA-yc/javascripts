'use strict';

const https = require('https');
const { NOTICE_SOURCE_URLS, NOTICE_CACHE_TTL_MS, FALLBACK_NOTICES } = require('./config');

let noticeCache = { expiresAt: 0, items: null };

function decodeEntities(value) {
  return String(value || '')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&nbsp;/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}
//임시방편 - 사실 이정도만 해도 될거같긴 한데;
function stripYeonamPlaza(text) {
  return String(text || '')
    .replace(/연암광장/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}
function stripTags(html) {
  return decodeEntities(String(html || '').replace(/<[^>]*>/g, ' '));
}

function resolveUrl(href, baseUrl) {
  if (!href || href.startsWith('javascript:') || href.startsWith('#')) return baseUrl;
  try {
    return new URL(href, baseUrl).toString();
  } catch (e) {
    return baseUrl;
  }
}

function fetchHtml(targetUrl) {
  return new Promise((resolve, reject) => {
    const req = https.get(
      targetUrl,
      {
        headers: {
          'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36',
          'Accept': 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
          'Accept-Language': 'ko-KR,ko;q=0.9,en-US;q=0.8',
        },
        timeout: 8000,
      },
      (res) => {
        if (res.statusCode >= 300 && res.statusCode < 400 && res.headers.location) {
          res.resume();
          return fetchHtml(resolveUrl(res.headers.location, targetUrl)).then(resolve, reject);
        }
        if (res.statusCode < 200 || res.statusCode >= 300) {
          res.resume();
          return reject(new Error('HTTP ' + res.statusCode));
        }
        const chunks = [];
        res.on('data', (c) => chunks.push(c));
        res.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
      }
    );
    req.on('timeout', () => req.destroy(new Error('timeout')));
    req.on('error', reject);
  });
}

function parseNoticesFromHtml(html, pageUrl) {
  const results = [];
  const seen = new Set();
  const linkRegex = /<a\b[^>]*href=["']([^"']+)["'][^>]*>([\s\S]*?)<\/a>/gi;
  let match;

  while ((match = linkRegex.exec(html)) !== null) {
    const href = match[1];
    if (!/yc-notice\.do/i.test(href) && !/articleNo=\d+/i.test(href)) continue;
    if (/mode=list/i.test(href) && !/articleNo=\d+/i.test(href)) continue;

    const title = stripTags(match[2]);
    if (!title || title.length < 2 || title.length > 200) continue;
    if (/^(공지사항|목록|글쓰기|검색|이전|다음|처음|마지막|\d+)$/.test(title)) continue;

    const fullUrl = resolveUrl(href, pageUrl);
    if (seen.has(fullUrl)) continue;
    seen.add(fullUrl);

    const around = stripTags(html.slice(Math.max(0, match.index - 200), match.index + match[0].length + 400));
    const dateMatch = around.match(/\b((?:20)?\d{2}[.\-]\d{1,2}[.\-]\d{1,2})\b/);
    let date = '';
    if (dateMatch) {
      const parts = dateMatch[1].replace(/\./g, '-').split('-');
      const year = parts[0].length === 2 ? `20${parts[0]}` : parts[0];
      date = `${year}-${parts[1].padStart(2, '0')}-${parts[2].padStart(2, '0')}`;
    }

    results.push({ title, date, category: '공지사항', url: fullUrl });
    if (results.length >= 15) break;
  }

  return results;
}

async function getYonamNotices() {
  const now = Date.now();
  if (noticeCache.items && noticeCache.expiresAt > now) {
    return { items: noticeCache.items, source: 'cache' };
  }

  for (const url of NOTICE_SOURCE_URLS) {
    try {
      const html = await fetchHtml(url);
      const parsed = parseNoticesFromHtml(html, url);
      if (parsed.length > 0) {
        noticeCache = { items: parsed, expiresAt: now + NOTICE_CACHE_TTL_MS };
        return { items: parsed, source: 'live' };
      }
    } catch (err) {
      console.warn(`[공지 파싱 경고] ${url}: ${err.message}`);
    }
  }

  return { items: FALLBACK_NOTICES, source: 'fallback' };
}

module.exports = { getYonamNotices, parseNoticesFromHtml };
