import {
  ExtensionClient,
  ExtensionConfig,
  SearchResult,
  MangaInfo,
  ChapterInfo,
  EpisodeStreamsResult,
} from '../../../extension-lib/index';
import {
  parseFlwItem,
  parseEpisodeList,
  parseEpisodeServers,
  slugFromUrl,
  stripTags,
  decodeHtmlEntities,
} from '../../../extension-lib/anime';
import fetch from 'node-fetch';

const BASE_URL = 'https://anidream.to';
const DEFAULT_UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Safari/537.36';
const PER_PAGE = 24;

const config: ExtensionConfig = {
  id: 'anidream',
  name: 'AniDream',
  version: '1.0.0',
  kind: 'anime',
  description: 'AniDream anime extension - Watch anime from AniDream',
  author: 'wzread',
  icon: './extension_icon.png',
};

const client = new ExtensionClient(config);

function uaOf(userAgent: string): string {
  return userAgent && userAgent.trim() ? userAgent : DEFAULT_UA;
}

function normalizePage(page: any): number {
  if (typeof page === 'string' && page.includes('Mozilla/')) return 1;
  const parsed = parseInt(String(page), 10);
  return isNaN(parsed) || parsed < 1 ? 1 : parsed;
}

function matchAll(re: RegExp, html: string): RegExpMatchArray[] {
  return Array.from(html.matchAll(re));
}

async function fetchHtml(url: string, userAgent: string): Promise<string> {
  const res = await fetch(url, {
    headers: {
      'User-Agent': uaOf(userAgent),
      Accept: 'text/html,application/xhtml+xml',
      'Accept-Language': 'en-US,en;q=0.9',
    },
  });
  if (!res.ok) {
    const err: any = new Error(`HTTP error! status: ${res.status}`);
    err.status = res.status;
    throw err;
  }
  return res.text();
}

function paginatePage(items: SearchResult[], page: number) {
  return {
    data: items,
    total: items.length,
    page,
    per_page: PER_PAGE,
    has_more: items.length >= PER_PAGE,
  };
}

function pageUrl(base: string, page: number): string {
  if (page <= 1) return base;
  return `${base.replace(/\/$/, '')}/page/${page}/`;
}

function parseGenericCards(html: string): SearchResult[] {
  const items: SearchResult[] = [];
  const seen = new Set<string>();
  for (const cap of matchAll(/<a\s+href="([^"]+)"[^>]*>([\s\S]*?)<\/a>/g, html)) {
    const href = decodeHtmlEntities(cap[1]);
    if (!href.includes('/anime/')) continue;
    const slug = slugFromUrl(href);
    if (!slug || seen.has(slug)) continue;
    const block = cap[2];
    const imgTag = block.match(/<img[^>]*>/)?.[0] || '';
    const cover = decodeHtmlEntities(
      imgTag.match(/\bdata-src="([^"]+)"/)?.[1] || imgTag.match(/\bsrc="([^"]+)"/)?.[1] || '',
    );
    const alt = stripTags(imgTag.match(/\balt="([^"]+)"/)?.[1] || '');
    const spanTitle = stripTags(block.match(/<span[^>]*>([^<]+)<\/span>/)?.[1] || '');
    const title = alt || spanTitle;
    if (!title) continue;
    seen.add(slug);
    items.push({ id: slug, slug, title, cover, status: 'Ongoing', type: 'Unknown' });
  }
  return items;
}

function parseCards(html: string): SearchResult[] {
  const flw = parseFlwItem(html);
  if (flw.length > 0) return flw;
  return parseGenericCards(html);
}

async function search(query: string, userAgent: string) {
  const page = 1;
  const html = await fetchHtml(`${BASE_URL}/?s=${encodeURIComponent(query)}`, userAgent);
  return paginatePage(parseCards(html), page);
}

async function getPopular(userAgent: string, page = 1) {
  const currentPage = normalizePage(page);
  const html = await fetchHtml(pageUrl(`${BASE_URL}/most-popular-anime/`, currentPage), userAgent);
  return paginatePage(parseCards(html), currentPage);
}

async function getLatest(userAgent: string, page = 1) {
  const currentPage = normalizePage(page);
  const html = await fetchHtml(pageUrl(`${BASE_URL}/recently-updated/`, currentPage), userAgent);
  return paginatePage(parseCards(html), currentPage);
}

async function getPagination(userAgent: string, page = 1) {
  const currentPage = normalizePage(page);
  const html = await fetchHtml(pageUrl(`${BASE_URL}/most-popular-anime/`, currentPage), userAgent);
  return paginatePage(parseCards(html), currentPage);
}

async function getFiltered(filter: string, userAgent: string, page = 1) {
  const currentPage = normalizePage(page);
  const raw = String(filter || '').trim();
  const genreMatch = raw.match(/genre=([^&]+)/) || raw.match(/^genre\/(.+)$/);
  const genre = decodeURIComponent(genreMatch?.[1] || raw)
    .trim()
    .toLowerCase()
    .replace(/[\s_]+/g, '-')
    .replace(/[^a-z0-9-]/g, '')
    .replace(/-+/g, '-');
  if (genre) {
    const html = await fetchHtml(pageUrl(`${BASE_URL}/genre/${genre}/`, currentPage), userAgent);
    return paginatePage(parseCards(html), currentPage);
  }
  return getPopular(userAgent, currentPage);
}

function episodeUrlVariants(slug: string, episode: string): string[] {
  const ep = String(episode).replace(/^0+/, '') || '1';
  return [
    `${BASE_URL}/${slug}-episode-${ep}/`,
    `${BASE_URL}/${slug}-episode-${ep}-english-sub/`,
    `${BASE_URL}/${slug}-episode-${ep}-english-subbed/`,
  ];
}

async function fetchFirstOk(urls: string[], userAgent: string): Promise<string> {
  let lastErr: any = null;
  for (const url of urls) {
    try {
      return await fetchHtml(url, userAgent);
    } catch (err: any) {
      lastErr = err;
      if (err?.status !== 404) throw err;
    }
  }
  throw lastErr || new Error('No episode page found');
}

function parseAnimeDetails(html: string, slug: string): Omit<MangaInfo, 'chapters'> {
  const title =
    stripTags(html.match(/<h2[^>]*class="[^"]*\bfilm-name\b[^"]*"[^>]*>([\s\S]*?)<\/h2>/)?.[1] || html.match(/<h1[^>]*>([\s\S]*?)<\/h1>/)?.[1] || '') || slug;

  const altTitle = decodeHtmlEntities(
    html.match(/\bdata-jname="([^"]*)"/)?.[1] || html.match(/<h2[^>]*data-jname="([^"]*)"/)?.[1] || '',
  );

  const posterBlock = html.match(/<div[^>]*class="[^"]*\banisc-poster\b[^"]*"[^>]*>([\s\S]*?)<\/div>/)?.[1] || '';
  const posterImg = posterBlock.match(/<img[^>]*>/)?.[0] || '';
  const cover = decodeHtmlEntities(
    posterImg.match(/\bdata-src="([^"]+)"/)?.[1] || posterImg.match(/\bsrc="([^"]+)"/)?.[1] || '',
  );

  const description =
    stripTags(html.match(/<div[^>]*class="[^"]*\bfilm-description\b[^"]*"[^>]*>([\s\S]*?)<\/div>/)?.[1] || '') ||
    stripTags(html.match(/<p[^>]*class="[^"]*\bdesc\b[^"]*"[^>]*>([\s\S]*?)<\/p>/)?.[1] || '');

  const info: Record<string, string> = {};
  for (const cap of matchAll(/<div[^>]*class="[^"]*\bitem\b[^"]*"[^>]*>([\s\S]*?)<\/div>/g, html)) {
    const block = cap[1];
    const label = stripTags(block.match(/<span[^>]*class="[^"]*\bine-name\b[^"]*"[^>]*>([\s\S]*?)<\/span>/)?.[1] || block.match(/<span[^>]*>([^<]+)<\/span>/)?.[1] || '');
    const valueSpan = block.match(/<div[^>]*class="[^"]*\bine-name\b[^"]*"[^>]*>[\s\S]*?<\/span>\s*(?:<span[^>]*>)?([\s\S]*?)(?:<\/span>)?<\/div>/)?.[1];
    const value = stripTags(valueSpan || block.replace(/<span[^>]*class="[^"]*\bine-name\b[^"]*"[^>]*>[\s\S]*?<\/span>/, ''));
    if (label) info[label.replace(/:$/, '').toLowerCase()] = value;
  }

  const genres: string[] = [];
  for (const cap of matchAll(/<a[^>]*href="[^"]*\/genre\/[^"]+"[^>]*>([\s\S]*?)<\/a>/g, html)) {
    const genre = stripTags(cap[1]);
    if (genre && !genres.includes(genre)) genres.push(genre);
  }

  return {
    id: slug,
    slug,
    title,
    alt_title: altTitle,
    description,
    cover,
    author: info['studios'] || info['studio'] || '',
    artist: '',
    status: info['status'] || 'Unknown',
    type: info['type'] || 'TV',
    genres,
  };
}

async function mangaInfo(identifier: string, userAgent: string): Promise<MangaInfo> {
  const slug = slugFromUrl(identifier);
  const html = await fetchHtml(`${BASE_URL}/anime/${slug}/`, userAgent);
  const details = parseAnimeDetails(html, slug);

  let chapters: ChapterInfo[] = [];
  try {
    const epHtml = await fetchFirstOk(episodeUrlVariants(slug, '1'), userAgent);
    chapters = parseEpisodeList(epHtml, slug, BASE_URL);
    if (chapters.length === 0) {
      const detailEpisodes = parseEpisodeList(html, slug, BASE_URL);
      if (detailEpisodes.length > 0) chapters = detailEpisodes;
    }
  } catch {
    chapters = parseEpisodeList(html, slug, BASE_URL);
  }

  return { ...details, chapters };
}

async function getEpisodeStreams(identifier: string, userAgent: string, chapter: string): Promise<EpisodeStreamsResult> {
  const slug = slugFromUrl(identifier);
  const ep = String(chapter || '1').replace(/^episode-/, '');
  const html = await fetchFirstOk(episodeUrlVariants(slug, ep), userAgent);
  const streams = parseEpisodeServers(html);
  return { streams, total: streams.length };
}

client.setSearch(search);
client.setGetPopular(getPopular);
client.setGetLatest(getLatest);
client.setGetPagination(getPagination);
client.setGetFiltered(getFiltered);
client.setMangaInfo(mangaInfo);
client.setEpisodeStreams(getEpisodeStreams);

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
