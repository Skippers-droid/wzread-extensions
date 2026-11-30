// thunderscans/index.ts - TypeScript extension for WZREAD
// Scrapes ThunderScans EN (https://en-thunderscans.com) HTML pages.
//
// Endpoints used (all HTML scraping, no JSON API):
//   search        GET  https://en-thunderscans.com/?s={query}
//   getPopular    GET  https://en-thunderscans.com/                      (Popular Today)
//   getLatest     GET  https://en-thunderscans.com/                      (Latest Comics on homepage)
//   getFiltered   GET  https://en-thunderscans.com/comics/page/{page}/?{filter}
//   mangaInfo     GET  https://en-thunderscans.com/comics/{identifier}/
//   getChapterImages GET https://en-thunderscans.com/{bookId}-{chapter}/   (slug-chapter)

import {
  ExtensionClient,
  ExtensionConfig,
  SearchResult,
  MangaInfo,
  ChapterImages,
  ChapterInfo,
} from '../../extension-lib/index';

const BASE_URL = 'https://en-thunderscans.com';
const AJAX_URL = `${BASE_URL}/wp-admin/admin-ajax.php`;

const config: ExtensionConfig = {
  id: 'thunderscans',
  name: 'ThunderScans',
  version: '1.0.0',
  description: 'ThunderScans EN extension - Read comics from ThunderScans',
  author: 'wzread',
  cover: './extension_cover.png',
  icon: './extension_icon.png',
};

const client = new ExtensionClient(config);

const DEFAULT_UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36';

async function fetchHtml(url: string, userAgent: string, init: RequestInit = {}): Promise<string> {
  const res = await fetch(url, {
    ...init,
    headers: { 'User-Agent': userAgent, ...(init.headers || {}) },
  });
  if (!res.ok) {
    throw new Error(`HTTP error! status: ${res.status}`);
  }
  return res.text();
}

async function postForm(
  url: string,
  userAgent: string,
  fields: Record<string, string>,
): Promise<string> {
  const body = new URLSearchParams(fields).toString();
  return fetchHtml(url, userAgent, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body,
  });
}

/* ---------- parsing helpers ---------- */

function matchAll(re: RegExp, html: string): RegExpMatchArray[] {
  return Array.from(html.matchAll(re));
}

function slugFromUrl(url: string): string {
  const m = /\/comics\/([^\/]+)\/?/.exec(url);
  return m ? m[1] : '';
}

// Match a series card:
//
//   <div class="CLASS"> ... <a href="URL" title="TITLE"> ... <img src="IMG"> ...
//   <div class="tt">TITLE_TEXT</div> ... <span class="status-dot STATUS_CLASS"></span> ... <i>STATUS_TEXT</i>
//
// Used for search results (<div class="bs">), Popular Today (<div class="bs">)
// and Latest Comics (<div class="bs styletere 5">).
function parseResultCards(html: string, cardClass: string): SearchResult[] {
  const cls = cardClass.replace(/[.\\+*?[^\]$(){}=!<>|:-]/g, '\\$&');
  const re = new RegExp(
    `<div class="${cls}">[\\s\\S]*?<a href="([^"]+)" title="([^"]+)">[\\s\\S]*?<img[^>]*src="([^"]+)"[^>]*>[\\s\\S]*?<div class="tt">([^<]+)</div>[\\s\\S]*?<span class="status-dot ([^"]+)"></span>[\\s\\S]*?<i>([^<]+)</i>`,
    'g',
  );
  const items: SearchResult[] = [];
  for (const cap of matchAll(re, html)) {
    const url = cap[1];
    const title = cap[2];
    const cover = cap[3];
    const titleText = cap[4].trim();
    const statusText = cap[6].trim();
    const id = slugFromUrl(url);
    items.push({
      id,
      slug: id,
      title: titleText || title,
      cover,
      status: statusText,
      type: 'Unknown',
    });
  }
  return items;
}

/* ---------- extension methods ---------- */

async function search(
  query: string,
  userAgent: string,
): Promise<{
  data: SearchResult[];
  total: number;
  page: number;
  per_page: number;
  has_more: boolean;
}> {
  let lastError: unknown;
  for (let attempt = 1; attempt <= 3; attempt++) {
    try {
      const url = `${BASE_URL}/?s=${encodeURIComponent(query)}`;
      const html = await fetchHtml(url, userAgent);
      const data = parseResultCards(html, 'bs');
      return {
        data,
        total: data.length,
        page: 1,
        per_page: data.length,
        has_more: false,
      };
    } catch (e) {
      lastError = e;
      if (attempt >= 3) break;
      await new Promise((r) => setTimeout(r, attempt * 500));
    }
  }
  throw lastError;
}

async function getPopular(
  userAgent: string,
  page = 1,
): Promise<{
  data: SearchResult[];
  total: number;
  page: number;
  per_page: number;
  has_more: boolean;
}> {
  let lastError: unknown;
  for (let attempt = 1; attempt <= 3; attempt++) {
    try {
      const html = await fetchHtml(BASE_URL, userAgent);
      const data = parseResultCards(html, 'bs');
      return {
        data,
        total: data.length,
        page: 1,
        per_page: data.length,
        has_more: false,
      };
    } catch (e) {
      lastError = e;
      if (attempt >= 3) break;
      await new Promise((r) => setTimeout(r, attempt * 500));
    }
  }
  throw lastError;
}

async function getLatest(
  userAgent: string,
  page = 1,
): Promise<{
  data: SearchResult[];
  total: number;
  page: number;
  per_page: number;
  has_more: boolean;
}> {
  let lastError: unknown;
  for (let attempt = 1; attempt <= 3; attempt++) {
    try {
      // Latest Comics are listed on the homepage (per site structure).
      const html = await fetchHtml(BASE_URL, userAgent);
      const data = parseResultCards(html, 'bs styletere ');
      return {
        data,
        total: data.length,
        page: 1,
        per_page: data.length,
        has_more: false,
      };
    } catch (e) {
      lastError = e;
      if (attempt >= 3) break;
      await new Promise((r) => setTimeout(r, attempt * 500));
    }
  }
  throw lastError;
}

async function getFiltered(
  filter: string,
  userAgent: string,
  page = 1,
): Promise<{
  data: SearchResult[];
  total: number;
  page: number;
  per_page: number;
  has_more: boolean;
}> {
  let lastError: unknown;
  for (let attempt = 1; attempt <= 3; attempt++) {
    try {
      const url =
        page <= 1
          ? `${BASE_URL}/comics/?${filter}`
          : `${BASE_URL}/comics/page/${page}/?${filter}`;

      let html: string;
      try {
        html = await fetchHtml(url, userAgent);
      } catch (e) {
        const msg = e instanceof Error ? e.message : String(e);
        if (msg.includes('status: 404')) {
          // Unrecognized filter -> no results.
          return {
            data: [],
            total: 0,
            page,
            per_page: 12,
            has_more: false,
          };
        }
        throw e;
      }
      const data = parseResultCards(html, 'bs');
      const has_more = data.length === 12;
      return {
        data,
        total: data.length,
        page,
        per_page: 12,
        has_more,
      };
    } catch (e) {
      lastError = e;
      if (attempt >= 3) break;
      await new Promise((r) => setTimeout(r, attempt * 500));
    }
  }
  throw lastError;
}

async function mangaInfo(
  identifier: string,
  userAgent: string,
): Promise<MangaInfo> {
  let lastError: unknown;
  for (let attempt = 1; attempt <= 3; attempt++) {
    try {
      const html = await fetchHtml(`${BASE_URL}/comics/${identifier}/`, userAgent);

      const titleM = /<h1 class="entry-title"[^>]*>([^<]+)<\/h1>/.exec(html);
      const title = titleM ? titleM[1].trim() : identifier;

      const coverM = /<div class="thumb"[^>]*>[\s\S]*?<img[^>]*src="([^"]+)"[^>]*>/.exec(html);
      const cover = coverM ? coverM[1] : '';

      const chapters: ChapterInfo[] = [];
      const chRe =
        /<li data-num="(\d+)">[\s\S]*?<a[^>]*href="([^"]+)"[^>]*>[\s\S]*?<span class="chapternum">[\s\S]*?Chapter\s*(\d+)<\/span>[\s\S]*?<span class="chapterdate">([^<]+)<\/span>/g;
      for (const cap of matchAll(chRe, html)) {
        const number = parseInt(cap[1], 10) || 0;
        const chapterUrl = cap[2];
        const chapterNum = parseInt(cap[3], 10) || number;
        const date = cap[4].trim();
        const sm = /\/[^\/]+-chapter-(\d+)\/?/.exec(chapterUrl);
        const slug = sm ? `chapter-${sm[1]}` : `chapter-${chapterNum}`;
        chapters.push({
          number,
          slug,
          title: `Chapter ${chapterNum}`,
          date,
          url: chapterUrl,
        });
      }
      chapters.sort((a, b) => a.number - b.number);

      return {
        id: identifier,
        slug: identifier,
        title,
        alt_title: '',
        description: '',
        cover,
        author: '',
        artist: '',
        status: 'Unknown',
        type: 'Unknown',
        genres: [],
        chapters,
      };
    } catch (e) {
      lastError = e;
      if (attempt >= 3) break;
      await new Promise((r) => setTimeout(r, attempt * 500));
    }
  }
  throw lastError;
}

async function getChapterImages(
  bookId: string,
  userAgent: string,
  chapter = 'chapter-1',
  page = 1,
  perPage = 5,
): Promise<ChapterImages> {
  let lastError: unknown;
  for (let attempt = 1; attempt <= 3; attempt++) {
    try {
      // URL pattern: https://en-thunderscans.com/{slug}-{chapter}/
      const url = `${BASE_URL}/${bookId}-${chapter}/`;

      let html: string;
      try {
        html = await fetchHtml(url, userAgent);
      } catch (e) {
        const msg = e instanceof Error ? e.message : String(e);
        if (msg.includes('status: 404')) {
          // Chapter does not exist -> no images.
          return { images: [], total: 0, page, per_page: perPage, has_more: false };
        }
        throw e;
      }

      let images: string[] = [];
      const imagesM = /"images"\s*:\s*\[([\s\S]*?)\]/.exec(html);
      if (imagesM) {
        const imgRe = /"([^"]+\.(?:jpg|jpeg|png|webp|gif))"/g;
        for (const cap of matchAll(imgRe, imagesM[1])) {
          images.push(cap[1]);
        }
      }

      if (images.length === 0) {
        const altRe =
          /https:\/\/en-thunderscans\.com\/wp-content\/uploads\/manga\/[^"]+\.(?:jpg|jpeg|png|webp|gif)/g;
        for (const cap of matchAll(altRe, html)) {
          images.push(cap[0]);
        }
      }

      const total = images.length;
      const start = (page - 1) * perPage;
      const end = Math.min(start + perPage, total);
      const paginated = start < total ? images.slice(start, end) : [];

      return {
        images: paginated,
        total,
        page,
        per_page: perPage,
        has_more: end < total,
      };
    } catch (e) {
      lastError = e;
      if (attempt >= 3) break;
      await new Promise((r) => setTimeout(r, attempt * 500));
    }
  }
  throw lastError;
}

// Register all functions with the client
client.setSearch(search);
client.setGetPopular(getPopular);
client.setGetLatest(getLatest);
client.setGetFiltered(getFiltered);
client.setMangaInfo(mangaInfo);
client.setChapterImages(
  (
    bookId: string,
    ua: string,
    chapter: string,
    page?: number,
    perPage?: number,
  ) => getChapterImages(bookId, ua, chapter, page, perPage),
);

// Extism plugin entry point
export async function handleCall(method: string, params: any[]): Promise<any> {
  return client.call(method, params);
}

export { client, config, search, getPopular, getLatest, getFiltered, mangaInfo, getChapterImages };
export default client;

// Run as JSON-RPC server when executed directly
if (require.main === module) {
  client.runRpcServer().catch((err: any) => {
    console.error('RPC server error:', err);
    process.exit(1);
  });
}
