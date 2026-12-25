import {
  ExtensionClient,
  ExtensionConfig,
  SearchResult,
  MangaInfo,
  ChapterImages,
  ChapterInfo,
} from '@extension-lib';

const BASE_URL = 'https://roliascan.com';
const API_URL = 'https://roliascan.com/wp-json/manga/v1';
const AUTH_URL = 'https://roliascan.com/auth';

function normalizePage(page: any): number {
  if (typeof page === 'string' && page.includes('Mozilla/')) {
    return 1;
  }
  const parsed = parseInt(String(page), 10);
  return isNaN(parsed) ? 1 : parsed;
}

const config: ExtensionConfig = {
  id: 'roliascan',
  kind: 'comic',
  name: 'Roliascan',
  version: '1.0.0',
  description: 'Roliascan extension - Read comics from Roliascan',
  author: 'wzread',
  icon: './extension_icon.png',
  site: 'roliascan.com',
};

const client = new ExtensionClient(config);
function jsonLdValue(html: string, field: string): string {
  const m = html.match(new RegExp(`"${field}"\\s*:\\s*"([^"]+)"`));
  return m ? m[1].trim() : '';
}

function relativeToIsoDate(value: string): string {
  const text = String(value).trim();
  const m = text.match(/(\d+)\s*(second|minute|hour|day|week|month|year)s?\s*ago/i);
  if (!m) return text;
  const n = parseInt(m[1], 10);
  const unit = m[2].toLowerCase();
  const now = new Date();
  if (unit === 'day') now.setDate(now.getDate() - n);
  else if (unit === 'week') now.setDate(now.getDate() - n * 7);
  else if (unit === 'month') now.setMonth(now.getMonth() - n);
  else if (unit === 'year') now.setFullYear(now.getFullYear() - n);
  else if (unit === 'hour') now.setHours(now.getHours() - n);
  else if (unit === 'minute') now.setMinutes(now.getMinutes() - n);
  else now.setSeconds(now.getSeconds() - n);
  return now.toISOString().slice(0, 10);
}

function extractMangaInfoFromHtml(
  html: string,
  slug: string,
): Omit<MangaInfo, 'chapters'> & { chapters: ChapterInfo[] } {
  const $ = loadHtml(html);
  let title = slug;
  const m1 = $('h1').first();
  if (m1.length) title = m1.text().trim();

  let altTitles = '';
  const m2 = html.match(
    /<p[^>]*class="[^"]*alt-titles[^"]*"[^>]*>([^<]+)<\/p>/,
  );
  if (m2) altTitles = m2[1].trim();

  let description =
    firstAttr($('meta[property="og:description"]').first(), 'content') ||
    firstAttr($('meta[name="description"]').first(), 'content') || '';
  if (!description) {
    const m3 = $('#description-content-tab').first();
    if (m3.length) {
      description = stripTags(m3.text());
    }
  }

  let cover =
    firstAttr($('meta[property="og:image"]').first(), 'content') ||
    firstAttr($('meta[name="twitter:image"]').first(), 'content') || '';
  if (!cover) {
    const m4 = $('img[alt*="cover"]').first();
    if (m4.length) cover = imageSrc(m4);
  }

  let author = '';
  const authorLd = html.match(
    /"author"\s*:\s*\{\s*"@type"\s*:\s*"Person"\s*,\s*"name"\s*:\s*"([^"]+)"/,
  );
  if (authorLd) author = authorLd[1].trim();
  if (!author) {
    const m5 = html.match(
      /<div[^>]*class="[^"]*text-neutral-200[^"]*"[^>]*>([^<]+)<\/div>/,
    );
    if (m5) author = m5[1].trim();
  }

  const ldType = jsonLdValue(html, 'genre');
  const typeMatch = html.match(/Manhwa|Manga|Manhua/);
  const type =
    ldType === 'Manga' || ldType === 'Manhwa' || ldType === 'Manhua'
      ? ldType
      : typeMatch
        ? typeMatch[0]
        : 'Unknown';

  const ldStatus = jsonLdValue(html, 'status');
  const statusMatch = html.match(/Ongoing|Completed|Hiatus|Cancelled/);
  const status = ldStatus || (statusMatch ? statusMatch[0] : 'Unknown');

  const genres: string[] = [];
  const seenGenres = new Set<string>();
  $('a[href*="tag/"]').each((_i, el) => {
    const g = stripTags($(el).text());
    if (g && !seenGenres.has(g)) {
      seenGenres.add(g);
      genres.push(g);
    }
  });

  const $mangaId = $('[data-manga-id]').first();
  const metaImg = $('meta[name="twitter:image"], meta[property="og:image"]').first();
  const mangaId = $mangaId.length
    ? $mangaId.attr('data-manga-id') || ''
    : metaImg.length
      ? (metaImg.attr('content') || '').match(/manga-(\d+)-/)?.[1] || ''
      : '0';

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
  const $ = loadHtml(html);
  const chapters: ChapterInfo[] = [];
  $('a[href]').each((_i, el) => {
    const a = $(el);
    const href = a.attr('href') || '';
    const text = a.text();
    const chapterNumMatch = text.match(/Chapter\s*([\d.]+)/i);
    if (!chapterNumMatch) return;
    const chapterNum = parseFloat(chapterNumMatch[1]) || 0;
    if (!chapterNum) return;
    const date = htmlText(a.find('span[class*="date"]').first());
    const idMatch = href.match(/\/ch(\d+)-|\/ch(\d+)\//);
    const id = idMatch ? (idMatch[1] || idMatch[2]) : '0';
    chapters.push({
      number: chapterNum,
      slug: String(chapterNum),
      title: `Chapter ${chapterNum}`,
      date: relativeToIsoDate(date),
      url: href,
    });
  });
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
    const chaptersUrl = `${AUTH_URL}/manga-chapters?manga_id=${info.id}&offset=0&limit=500&order=DESC`;
    try {
      const chaptersResponse: any = await fetchJson(chaptersUrl, userAgent);
      if (chaptersResponse.success) {
        info.chapters = chaptersResponse.chapters
          .map((item: any) => {
            const chapterNum = parseFloat(item.chapter) || 0;
            return {
              number: chapterNum,
              slug: String(item.chapter).trim(),
              title:
                item.title && item.title !== 'N/A'
                  ? item.title
                  : `Chapter ${chapterNum}`,
              date: relativeToIsoDate(item.date || ''),
              url: item.url,
            };
          })
          .sort((a: ChapterInfo, b: ChapterInfo) => a.number - b.number);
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
  id: string,
  userAgent: string,
  chapter: string,
  page = 1,
  perPage = 5,
): Promise<ChapterImages> {
  const chapterNum = chapter.replace('chapter-', '');
  const mangaUrl = `${BASE_URL}/manga/${id}/`;
  const html = await fetchHtml(mangaUrl, userAgent);
  const $ = loadHtml(html);
  const $mangaId = $('[data-manga-id]').first();
  const metaImg = $('meta[name="twitter:image"], meta[property="og:image"]').first();
  const mangaId = $mangaId.length
    ? $mangaId.attr('data-manga-id') || ''
    : metaImg.length
      ? (metaImg.attr('content') || '').match(/manga-(\d+)-/)?.[1] || ''
      : '0';
  
  const chaptersUrl = `${AUTH_URL}/manga-chapters?manga_id=${mangaId}&offset=0&limit=500&order=DESC`;
  const chaptersResponse: any = await fetchJson(chaptersUrl, userAgent);

  let chapterId: string | null = null;
  if (chaptersResponse.success && chaptersResponse.chapters) {
    const chapterData = chaptersResponse.chapters.find((item: any) =>
      parseFloat(item.chapter) === parseFloat(chapterNum)
    );
    if (chapterData) {
      if (chapterData.id) {
        chapterId = String(chapterData.id);
      } else {
        const idMatch = chapterData.url.match(/\/ch(\d+)-|\/ch(\d+)\//);
        chapterId = idMatch ? (idMatch[1] || idMatch[2]) : null;
      }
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


client.setSearch(search);
client.setGetPopular(getPopular);
client.setGetLatest(getLatest);
client.setGetFiltered(getFiltered);
client.setMangaInfo(mangaInfo);
client.setChapterImages(getChapterImages);


export async function handleCall(method: string, params: any[]): Promise<any> {
  return client.call(method, params);
}

export { client, config };
export default client;

client.startBrowserHost();
