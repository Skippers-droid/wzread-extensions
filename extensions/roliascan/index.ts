// roliascan/index.ts - TypeScript extension for WZREAD
// Uses @extension-lib ExtensionClient

import {
  ExtensionClient,
  ExtensionConfig,
  SearchResult,
  MangaInfo,
  ChapterImages,
  ChapterInfo,
} from '../../extension-lib/index';
import fetch from 'node-fetch';

const BASE_URL = 'https://roliascan.com';
const API_URL = 'https://roliascan.com/wp-json/manga/v1';
const AUTH_URL = 'https://roliascan.com/auth';
const TOKEN_T = '52e1c3e5cc3f1d07';
const TOKEN_TS = '1787211165';

function normalizePage(page: any): number {
  if (typeof page === 'string' && page.includes('Mozilla/')) {
    return 1;
  }
  const parsed = parseInt(String(page), 10);
  return isNaN(parsed) ? 1 : parsed;
}

const config: ExtensionConfig = {
  id: 'roliascan',
  name: 'Roliascan',
  version: '1.0.0',
  description: 'Roliascan extension - Read comics from Roliascan',
  author: 'wzread',
  cover: './extension_cover.png',
  icon: './extension_icon.png',
};

const client = new ExtensionClient(config);

async function fetchJson(url: string, userAgent: string): Promise<any> {
  const res = await fetch(url, {
    headers: { 'User-Agent': userAgent },
  });
  if (!res.ok) {
    throw new Error(`HTTP error! status: ${res.status}`);
  }
  return res.json();
}

async function fetchHtml(url: string, userAgent: string): Promise<string> {
  const res = await fetch(url, {
    headers: { 'User-Agent': userAgent },
  });
  if (!res.ok) {
    throw new Error(`HTTP error! status: ${res.status}`);
  }
  return res.text();
}

function extractMangaIdFromHtml(html: string): string {
  const re =
    /<meta[^>]*name=["']twitter:image["'][^>]*content=["']https:\/\/roliascan\.com\/content\/media\/manga-(\d+)-[^"']+["'][^>]*>/;
  let m = html.match(re);
  if (m) return m[1];

  const re2 =
    /<meta[^>]*property=["']og:image["'][^>]*content=["']https:\/\/roliascan\.com\/content\/media\/manga-(\d+)-[^"']+["'][^>]*>/;
  m = html.match(re2);
  if (m) return m[1];

  const re3 = /data-manga-id=["'](\d+)["']/;
  m = html.match(re3);
  if (m) return m[1];

  return '0';
}

function extractMangaInfoFromHtml(
  html: string,
  slug: string,
): Omit<MangaInfo, 'chapters'> & { chapters: ChapterInfo[] } {
  let title = slug;
  const m1 = html.match(/<h1[^>]*>([^<]+)<\/h1>/);
  if (m1) title = m1[1].trim();

  let altTitles = '';
  const m2 = html.match(
    /<p[^>]*class="[^"]*alt-titles[^"]*"[^>]*>([^<]+)<\/p>/,
  );
  if (m2) altTitles = m2[1].trim();

  let description = '';
  const m3 = html.match(
    /<div[^>]*id="description-content-tab"[^>]*>([\s\S]*?)<\/div>/,
  );
  if (m3) {
    description = m3[1].replace(/<[^>]*>/g, '').trim();
  }

  let cover = '';
  const m4 = html.match(
    /<img[^>]*src="([^"]+)"[^>]*alt="[^"]*cover[^"]*"[^>]*>/,
  );
  if (m4) cover = m4[1];

  let author = '';
  const m5 = html.match(
    /<div[^>]*class="[^"]*text-neutral-200[^"]*"[^>]*>([^<]+)<\/div>/,
  );
  if (m5) author = m5[1].trim();

  const typeMatch = html.match(/Manhwa|Manga|Manhua/);
  const type = typeMatch ? typeMatch[0] : 'Unknown';

  const statusMatch = html.match(/Ongoing|Completed|Hiatus|Cancelled/);
  const status = statusMatch ? statusMatch[0] : 'Unknown';

  const genres: string[] = [];
  const genreRe =
    /<a[^>]*href="[^"]*tag\/[^"]+"[^>]*>([^<]+)<\/a>/g;
  let gm;
  while ((gm = genreRe.exec(html)) !== null) {
    const g = gm[1].trim();
    if (g) genres.push(g);
  }

  const mangaId = extractMangaIdFromHtml(html);

  return {
    id: mangaId,
    slug,
    title,
    alt_title: altTitles,
    description,
    cover,
    author,
    artist: '',
    status,
    type,
    genres,
    chapters: [],
  };
}

function extractChaptersFromHtml(html: string): ChapterInfo[] {
  const chapters: ChapterInfo[] = [];
  const chapterRe =
    /<a[^>]*href="([^"]+)"[^>]*>[\s\S]*?Chapter\s*([\d.]+)[\s\S]*?<span[^>]*class="[^"]*date[^"]*"[^>]*>([^<]+)<\/span>/g;
  let m;
  while ((m = chapterRe.exec(html)) !== null) {
    const url = m[1];
    const chapterNum = parseFloat(m[2]) || 0;
    const date = m[3].trim();
    const idMatch = url.match(/\/ch(\d+)-|\/ch(\d+)\//);
    const id = idMatch ? (idMatch[1] || idMatch[2]) : '0';
    chapters.push({
      number: chapterNum,
      slug: id,
      title: `Chapter ${chapterNum}`,
      date,
      url,
    });
  }
  return chapters;
}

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
  const url = `${AUTH_URL}/auth/search`;
  const res = await fetch(url, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'User-Agent': userAgent,
    },
    body: JSON.stringify({ query, limit: 20 }),
  });
  if (!res.ok) {
    throw new Error(`HTTP error! status: ${res.status}`);
  }
  const json: any = await res.json();

  const results: SearchResult[] = (json.results || []).map(
    (item: any) => ({
      id: String(item.id),
      slug: item.slug,
      title: item.title,
      cover: item.thumbnail,
      status: item.status,
      type: item.type,
    }),
  );

  return {
    data: results,
    total: results.length,
    page: 1,
    per_page: results.length,
    has_more: false,
  };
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
  const normalizedPage = normalizePage(page);
  const url = `${API_URL}/load`;
  const res = await fetch(url, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'User-Agent': userAgent,
    },
    body: JSON.stringify({
      page: normalizedPage,
      search: '',
      years: '[]',
      genres: '[]',
      types: '[]',
      statuses: '[]',
      sort: 'post_desc',
      genreMatchMode: 'any',
    }),
  });
  if (!res.ok) {
    throw new Error(`HTTP error! status: ${res.status}`);
  }
  const items: any = await res.json();

  const results: SearchResult[] = items.map((item: any) => {
    const slug = item.url.replace(/\/$/, '').split('/').pop() || '';
    return {
      id: item.id,
      slug,
      title: item.title,
      cover: item.cover,
      status: item.status,
      type: item.type,
    };
  });

  return {
    data: results,
    total: results.length,
    page: normalizedPage,
    per_page: 20,
    has_more: results.length === 20,
  };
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
  const normalizedPage = normalizePage(page);
  const url = `${API_URL}/load`;
  const res = await fetch(url, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'User-Agent': userAgent,
    },
    body: JSON.stringify({
      page: normalizedPage,
      search: '',
      years: '[]',
      genres: '[]',
      types: '[]',
      statuses: '[]',
      sort: 'popular_desc',
      genreMatchMode: 'any',
    }),
  });
  if (!res.ok) {
    throw new Error(`HTTP error! status: ${res.status}`);
  }
  const items: any = await res.json();

  const results: SearchResult[] = items.map((item: any) => {
    const slug = item.url.replace(/\/$/, '').split('/').pop() || '';
    return {
      id: item.id,
      slug,
      title: item.title,
      cover: item.cover,
      status: item.status,
      type: item.type,
    };
  });

  return {
    data: results,
    total: results.length,
    page: normalizedPage,
    per_page: 20,
    has_more: results.length === 20,
  };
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
  return search(filter, userAgent);
}

async function mangaInfo(
  identifier: string,
  userAgent: string,
): Promise<MangaInfo> {
  const url = `${BASE_URL}/manga/${identifier}/`;
  const html = await fetchHtml(url, userAgent);

  let info = extractMangaInfoFromHtml(html, identifier);

  if (info.id !== '0') {
    const chaptersUrl = `${AUTH_URL}/manga-chapters?manga_id=${info.id}&offset=0&limit=500&order=DESC&_t=${TOKEN_T}&_ts=${TOKEN_TS}`;
    try {
      const chaptersResponse: any = await fetchJson(chaptersUrl, userAgent);
      if (chaptersResponse.success) {
        info.chapters = chaptersResponse.chapters.map((item: any) => {
          const chapterNum = parseFloat(item.chapter) || 0;
          const idMatch = item.url.match(/\/ch(\d+)-|\/ch(\d+)\//);
          const id = idMatch ? (idMatch[1] || idMatch[2]) : '0';
          return {
            number: chapterNum,
            slug: id,
            title:
              item.title !== 'N/A'
                ? item.title
                : `Chapter ${chapterNum}`,
            date: item.date,
            url: item.url,
          };
        });
      }
    } catch (e) {
      info.chapters = extractChaptersFromHtml(html);
    }
  } else {
    info.chapters = extractChaptersFromHtml(html);
  }

  return info;
}

async function getChapterImages(
  bookId: string,
  userAgent: string,
  chapter: string,
  page = 1,
  perPage = 5,
): Promise<ChapterImages> {
  const chapterNum = chapter.replace('chapter-', '');
  const mangaUrl = `${BASE_URL}/manga/${bookId}/`;
  const html = await fetchHtml(mangaUrl, userAgent);
  const mangaId = extractMangaIdFromHtml(html);
  
  const chaptersUrl = `${AUTH_URL}/manga-chapters?manga_id=${mangaId}&offset=0&limit=500&order=DESC&_t=${TOKEN_T}&_ts=${TOKEN_TS}`;
  const chaptersResponse: any = await fetchJson(chaptersUrl, userAgent);
  
  let chapterId: string | null = null;
  if (chaptersResponse.success && chaptersResponse.chapters) {
    const chapterData = chaptersResponse.chapters.find((item: any) => 
      parseFloat(item.chapter) === parseFloat(chapterNum)
    );
    if (chapterData) {
      const idMatch = chapterData.url.match(/\/ch(\d+)-|\/ch(\d+)\//);
      chapterId = idMatch ? (idMatch[1] || idMatch[2]) : null;
    }
  }
  
  if (!chapterId) {
    return { images: [], total: 0, page, per_page: perPage, has_more: false };
  }
  
  const url = `${AUTH_URL}/chapter-content?chapter_id=${chapterId}`;
  const response: any = await fetchJson(url, userAgent);

  const allImages: string[] = response.images || [];
  const total = allImages.length;
  const start = (page - 1) * perPage;
  const end = Math.min(start + perPage, total);
  const paginated = start < total ? allImages.slice(start, end) : [];

  return {
    images: paginated,
    total,
    page,
    per_page: perPage,
    has_more: end < total,
  };
}

// Register all functions with the client
client.setSearch(search);
client.setGetPopular(getPopular);
client.setGetLatest(getLatest);
client.setGetFiltered(getFiltered);
client.setMangaInfo(mangaInfo);
client.setChapterImages(getChapterImages);

// Extism plugin entry point
export async function handleCall(method: string, params: any[]): Promise<any> {
  return client.call(method, params);
}

export { client, config };
export default client;

// Run as JSON-RPC server when executed directly
if (require.main === module) {
  client.runRpcServer().catch((err: any) => {
    console.error('RPC server error:', err);
    process.exit(1);
  });
}

// Run as JSON-RPC server when executed directly
if (require.main === module) {
  client.runRpcServer().catch((err: any) => {
    console.error('RPC server error:', err);
    process.exit(1);
  });
}
