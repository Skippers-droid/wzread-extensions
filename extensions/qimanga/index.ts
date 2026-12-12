import {
  ExtensionClient,
  ExtensionConfig,
  SearchResult,
  MangaInfo,
  ChapterImages,
  ChapterInfo,
} from '../../extension-lib/index';
import fetch from 'node-fetch';

const API_URL = 'https://api.qimanga.com/api/v1';
const API_V2_URL = 'https://api.qimanga.com/api/v2';
const DEFAULT_UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Safari/537.36';
const PER_PAGE = 40;

const config: ExtensionConfig = {
  id: 'qimanga',
  name: 'Qimanga',
  version: '2.0.1',
  description: 'Qimanga extension - Read comics from Qimanga',
  author: 'wzread',
  cover: './extension_cover.png',
  icon: './extension_icon.png',
};

const client = new ExtensionClient(config);

function uaOf(userAgent: string): string {
  return userAgent && userAgent.trim() ? userAgent : DEFAULT_UA;
}

function normalizePage(page: any): number {
  const parsed = parseInt(String(page), 10);
  return isNaN(parsed) || parsed < 1 ? 1 : parsed;
}

function titleCase(value: string): string {
  if (!value) return 'Unknown';
  return value.charAt(0).toUpperCase() + value.slice(1).toLowerCase();
}

async function fetchJson(url: string, userAgent: string): Promise<any> {
  const res = await fetch(url, {
    headers: {
      'User-Agent': uaOf(userAgent),
      Accept: 'application/json',
    },
  });
  if (!res.ok) {
    const err: any = new Error(`HTTP error! status: ${res.status}`);
    err.status = res.status;
    throw err;
  }
  return res.json();
}

function isNotFound(err: any): boolean {
  return err?.status === 404 || String(err?.message || err).includes('404');
}

function normalizePerPage(perPage: any): number {
  const parsed = parseInt(String(perPage), 10);
  return isNaN(parsed) || parsed < 1 ? 5 : parsed;
}





function normalizeChapterSlug(chapter: any): string {
  const value = String(chapter ?? '').trim();
  if (!value) return value;
  if (/^chapter-/i.test(value)) return value;
  if (/^\d+(?:\.\d+)?$/.test(value)) return `chapter-${value}`;
  return value;
}

function toSearchResult(item: any): SearchResult {
  const slug = String(item.slug || item.id || '');
  return {
    id: slug,
    slug,
    title: item.title || slug,
    cover: item.cover || '',
    status: titleCase(item.status || ''),
    type: titleCase(item.type || ''),
  };
}

function pageResult(
  data: any,
  page: number,
  perPage: number,
): {
  data: SearchResult[];
  total: number;
  page: number;
  per_page: number;
  has_more: boolean;
} {
  const items = data && Array.isArray(data.data) ? data.data : [];
  return {
    data: items.map(toSearchResult),
    total: typeof data?.totalItems === 'number' ? data.totalItems : items.length,
    page: typeof data?.current === 'number' ? data.current : page,
    per_page: perPage,
    has_more: data?.next != null,
  };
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
  const url = `${API_URL}/series/search?q=${encodeURIComponent(query)}`;
  const data: any = await fetchJson(url, userAgent);
  return pageResult(data, 1, PER_PAGE);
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
  const url = `${API_URL}/series?page=${normalizedPage}&perPage=${PER_PAGE}&sort=popular`;
  const data: any = await fetchJson(url, userAgent);
  return pageResult(data, normalizedPage, PER_PAGE);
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
  const url = `${API_URL}/home/latest?page=${normalizedPage}&perPage=${PER_PAGE}`;
  const data: any = await fetchJson(url, userAgent);
  return pageResult(data, normalizedPage, PER_PAGE);
}

async function getPagination(
  userAgent: string,
  page = 1,
): Promise<{
  data: SearchResult[];
  total: number;
  page: number;
  per_page: number;
  has_more: boolean;
}> {
  return getLatest(userAgent, page);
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
  void page;
  return search(filter, userAgent);
}

async function fetchAllChapters(
  slug: string,
  userAgent: string,
): Promise<ChapterInfo[]> {
  
  
  
  
  const chapters: ChapterInfo[] = [];
  let cursor: string | null = null;
  for (;;) {
    const params = new URLSearchParams({ limit: '100', sort: 'asc' });
    if (cursor) params.set('cursor', cursor);
    const url = `${API_V2_URL}/series/${encodeURIComponent(
      slug,
    )}/chapters?${params.toString()}`;
    const res: any = await fetchJson(url, userAgent);
    const items = Array.isArray(res.data) ? res.data : [];
    for (const item of items) {
      const number =
        typeof item.number === 'number'
          ? item.number
          : parseFloat(String(item.number)) || 0;
      
      
      const chapterSlug = item.slug
        ? String(item.slug)
        : normalizeChapterSlug(number);
      chapters.push({
        number,
        slug: chapterSlug,
        title: item.title ? String(item.title) : `Chapter ${number}`,
        date: item.createdAt ? String(item.createdAt).slice(0, 10) : '',
        url: `${API_URL}/series/${encodeURIComponent(
          slug,
        )}/chapters/${encodeURIComponent(chapterSlug)}`,
      });
    }
    if (!res.hasMore || !res.nextCursor) break;
    const nextCursor = String(res.nextCursor);
    
    if (nextCursor === cursor) break;
    cursor = nextCursor;
  }
  chapters.sort((a, b) => a.number - b.number);
  return chapters;
}

async function mangaInfo(
  identifier: string,
  userAgent: string,
): Promise<MangaInfo> {
  const slug = identifier.trim();
  
  const url = `${API_URL}/series/${encodeURIComponent(slug)}`;
  const data: any = await fetchJson(url, userAgent);
  let chapters: ChapterInfo[] = [];
  try {
    chapters = await fetchAllChapters(data.slug || slug, userAgent);
  } catch (err) {
    
    if (!isNotFound(err)) throw err;
  }

  const description = data.description
    ? String(data.description).replace(/<[^>]+>/g, '').trim()
    : '';

  const genres: string[] = (Array.isArray(data.genres) ? data.genres : [])
    .map((g: any) => (typeof g === 'string' ? g : g?.name || ''))
    .filter((g: string) => Boolean(g));

  return {
    id: slug,
    slug: data.slug || slug,
    title: data.title || slug,
    alt_title: Array.isArray(data.alternativeTitles)
      ? data.alternativeTitles.join(', ')
      : data.alternativeTitles || '',
    description,
    cover: data.cover || '',
    author: data.author || '',
    artist: data.artist || '',
    status: titleCase(data.status || ''),
    type: titleCase(data.type || ''),
    genres,
    chapters,
  };
}

async function getChapterImages(
  bookId: string,
  userAgent: string,
  chapter: string,
  page = 1,
  perPage = 5,
): Promise<ChapterImages> {
  const slug = String(bookId).trim();
  const chapterSlug = normalizeChapterSlug(chapter);
  const currentPage = normalizePage(page);
  const currentPerPage = normalizePerPage(perPage);

  
  
  const url = `${API_URL}/series/${encodeURIComponent(
    slug,
  )}/chapters/${encodeURIComponent(chapterSlug)}`;

  let data: any;
  try {
    data = await fetchJson(url, userAgent);
  } catch (err) {
    
    
    if (isNotFound(err)) {
      return {
        images: [],
        total: 0,
        page: currentPage,
        per_page: currentPerPage,
        has_more: false,
      };
    }
    throw err;
  }

  const imageItems = (Array.isArray(data.images) ? [...data.images] : [])
    
    .sort((a: any, b: any) => {
      const orderA = typeof a === 'object' && a !== null ? a.order : undefined;
      const orderB = typeof b === 'object' && b !== null ? b.order : undefined;
      return (Number(orderA) || 0) - (Number(orderB) || 0);
    });

  const allImages: string[] = imageItems
    .map((img: any) => (typeof img === 'string' ? img : img?.url || ''))
    .filter((u: string) => Boolean(u));

  
  
  const total = allImages.length;
  const start = (currentPage - 1) * currentPerPage;
  const end = Math.min(start + currentPerPage, allImages.length);
  const paginated = start < allImages.length ? allImages.slice(start, end) : [];

  return {
    images: paginated,
    total,
    page: currentPage,
    per_page: currentPerPage,
    has_more: end < allImages.length,
  };
}

client.setSearch(search);
client.setGetPopular(getPopular);
client.setGetLatest(getLatest);
client.setGetPagination(getPagination);
client.setGetFiltered(getFiltered);
client.setMangaInfo(mangaInfo);
client.setChapterImages(getChapterImages);

export async function handleCall(method: string, params: any[]): Promise<any> {
  return client.call(method, params);
}

export { client, config };
export default client;

if (require.main === module) {
  client.runRpcServer().catch((err: any) => {
    console.error('RPC server error:', err);
    process.exit(1);
  });
}
