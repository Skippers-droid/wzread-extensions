import {
  ExtensionClient,
  ExtensionConfig,
  SearchResult,
  MangaInfo,
  ChapterInfo,
  EpisodeStreamsResult,
} from '../../../extension-lib/index';
import fetch from 'node-fetch';

const BASE_URL = 'https://kuroko.cc';
const DEFAULT_UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Safari/537.36';
const PER_PAGE = 24;

const config: ExtensionConfig = {
  id: 'kuroko',
  name: 'Kuroko',
  version: '1.0.0',
  kind: 'anime',
  description: 'Kuroko.cc anime extension - Catalog, details and streams scraped from kuroko.cc',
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

async function fetchHtml(url: string, userAgent: string): Promise<string> {
  const res = await fetch(url, {
    headers: {
      'User-Agent': uaOf(userAgent),
      Accept: 'text/html,application/xhtml+xml',
    },
  });
  if (!res.ok) {
    const err: any = new Error(`HTTP error! status: ${res.status}`);
    err.status = res.status;
    throw err;
  }
  return res.text();
}

function paginatePage(items: SearchResult[], page: number, perPage: number): any {
  return {
    data: items,
    total: items.length,
    page,
    per_page: perPage,
    has_more: items.length >= perPage,
  };
}

function absolute(url: string): string {
  if (!url) return '';
  if (/^https?:\/\//i.test(url)) return url;
  return `${BASE_URL.replace(/\/$/, '')}/${url.replace(/^\//, '')}`;
}

function trimTags(html: string): string {
  return String(html || '')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/gi, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/* ── Browse / home catalog cards ──────────────────────────────────
   Each card:
     <article class="anime-card" data-id="151807">
       <div class="poster"><a href="details?id=151807"><img src="assets/covers/...jpg" ...></a></div>
       <a class="card-title" href="details?id=151807">Solo Leveling</a>
     </article>
*/
function parseCatalogCards(html: string): SearchResult[] {
  const items: SearchResult[] = [];
  const seen = new Set<string>();
  const cardRe = /<article[^>]*class="[^"]*\banime-card\b[^"]*"[^>]*data-id="([^"]+)"[\s\S]*?<\/article>/gi;
  for (const cap of html.matchAll(cardRe)) {
    const id = cap[1];
    if (!id || seen.has(id)) continue;
    seen.add(id);
    const block = cap[0];

    const hrefM = block.match(/href="details\?id=([^"]+)"/i);
    const slug = hrefM ? hrefM[1] : id;

    const imgM = block.match(/<img[^>]*src="([^"]+)"/i);
    const cover = absolute(imgM ? imgM[1] : '');

    let title = '';
    const titleM = block.match(/<a[^>]*class="card-title"[^>]*>([\s\S]*?)<\/a>/i);
    if (titleM) title = trimTags(titleM[1]);
    if (!title) {
      const altM = block.match(/<img[^>]*alt="([^"]*)"/i);
      title = altM ? trimTags(altM[1]) : '';
    }
    if (!title) title = slug;

    items.push({ id, slug, title, cover, status: 'Unknown', type: 'TV' });
  }
  return items;
}

function buildBrowseUrl(query: string | null, page: number): string {
  const params: string[] = [`page=browse`];
  if (query) params.push(`q=${encodeURIComponent(query)}`);
  // kuroko.cc 404s when ?page=browse&page=1 is used; page 1 has no param.
  if (page > 1) params.push(`p=${page}`);
  return `${BASE_URL}/index.php?${params.join('&')}`;
}

async function search(query: string, userAgent: string): Promise<any> {
  const currentPage = 1;
  const html = await fetchHtml(buildBrowseUrl(query, currentPage), userAgent);
  return paginatePage(parseCatalogCards(html), currentPage, PER_PAGE);
}

async function getPopular(userAgent: string, page = 1): Promise<any> {
  const currentPage = normalizePage(page);
  const html = await fetchHtml(buildBrowseUrl(null, currentPage), userAgent);
  return paginatePage(parseCatalogCards(html), currentPage, PER_PAGE);
}

async function getLatest(userAgent: string, page = 1): Promise<any> {
  return getPopular(userAgent, page);
}

async function getPagination(userAgent: string, page = 1): Promise<any> {
  return getPopular(userAgent, page);
}

async function getFiltered(filter: string, userAgent: string, page = 1): Promise<any> {
  return getPopular(userAgent, page);
}

/* ── Details page ─────────────────────────────────────────────────
   https://kuroko.cc/details?id=151807
*/
function parseDetails(html: string, identifier: string): Omit<MangaInfo, 'chapters'> {
  let title = identifier;
  const ogTitle = html.match(/<meta[^>]*property="og:title"[^>]*content="([^"]*)"/i);
  if (ogTitle) title = trimTags(ogTitle[1]);
  if (!title) {
    const h1 = html.match(/<h1[^>]*>([\s\S]*?)<\/h1>/i);
    if (h1) title = trimTags(h1[1]);
  }

  let description = '';
  const ogDesc = html.match(/<meta[^>]*property="og:description"[^>]*content="([^"]*)"/i);
  if (ogDesc) description = trimTags(ogDesc[1]);
  if (!description) {
    const descM = html.match(/class="desc"[^>]*>([\s\S]*?)<\/div>/i) ||
      html.match(/<p[^>]*class="desc"[^>]*>([\s\S]*?)<\/p>/i);
    if (descM) description = trimTags(descM[1]);
  }

  let cover = '';
  const ogImage = html.match(/<meta[^>]*property="og:image"[^>]*content="([^"]*)"/i);
  if (ogImage) cover = absolute(ogImage[1]);
  if (!cover) {
    const posterM = html.match(/class="poster"[^>]*>\s*<img[^>]*src="([^"]+)"/i) ||
      html.match(/<img[^>]*class="poster"[^>]*src="([^"]+)"/i);
    if (posterM) cover = absolute(posterM[1]);
  }

  let status = 'Unknown';
  const statusM = html.match(/(Completed|Ongoing|Upcoming|Finished Airing|Currently Airing)/i);
  if (statusM) status = statusM[1];

  const type = 'TV';

  const genres: string[] = [];
  const genreRe = /href="[^"]*browse\?genre=([^&"]+)"[^>]*>([^<]*)</gi;
  const seenGenre = new Set<string>();
  for (const cap of html.matchAll(genreRe)) {
    const g = trimTags(cap[2] || cap[1]);
    if (g && !seenGenre.has(g)) {
      seenGenre.add(g);
      genres.push(g);
    }
  }

  return {
    id: identifier,
    slug: identifier,
    title,
    alt_title: '',
    description,
    cover,
    author: '',
    artist: '',
    status,
    type,
    genres,
  };
}

function parseEpisodes(html: string, baseUrl: string): ChapterInfo[] {
  const chapters: ChapterInfo[] = [];
  const seen = new Set<number>();
  // <a class="ep-card" href="watch?id=151807&amp;ep=1"> ... <div class="ep-title">Episode 1</div>
  const epRe = /<a[^>]*class="[^"]*\bep-card\b[^"]*"[^>]*href="watch\?id=([^&"]+)[^"]*ep=(\d+)"[\s\S]*?<\/a>/gi;
  for (const cap of html.matchAll(epRe)) {
    const id = cap[1];
    const num = parseInt(cap[2], 10) || 0;
    if (!num || seen.has(num)) continue;
    seen.add(num);
    const block = cap[0];
    let title = `Episode ${num}`;
    const titleM = block.match(/<div[^>]*class="ep-title"[^>]*>([\s\S]*?)<\/div>/i);
    if (titleM) title = trimTags(titleM[1]) || title;
    chapters.push({
      number: num,
      slug: String(num),
      title,
      date: '',
      url: `${baseUrl}/watch?id=${id}&ep=${num}`,
      is_locked: false,
    });
  }
  chapters.sort((a, b) => a.number - b.number);
  return chapters;
}

async function mangaInfo(identifier: string, userAgent: string): Promise<MangaInfo> {
  const html = await fetchHtml(`${BASE_URL}/details?id=${encodeURIComponent(identifier)}`, userAgent);
  const details = parseDetails(html, identifier);
  const chapters = parseEpisodes(html, BASE_URL);
  return { ...details, chapters };
}

/* ── Watch page / streams ─────────────────────────────────────────
   https://kuroko.cc/watch?id=151807&ep=1
   The page embeds <script type="application/json" id="kvs-config">{"api":"index.php?page=api.stream&id=...&ep=...", ...}</script>
*/
function extractKvsConfig(html: string): any {
  const m = html.match(/<script[^>]*id="kvs-config"[^>]*type="application\/json"[^>]*>([\s\S]*?)<\/script>/i);
  if (!m) return null;
  try {
    return JSON.parse(m[1]);
  } catch {
    return null;
  }
}

async function getEpisodeStreams(
  identifier: string,
  userAgent: string,
  chapter: string,
): Promise<EpisodeStreamsResult> {
  const watchUrl = `${BASE_URL}/watch?id=${encodeURIComponent(identifier)}&ep=${encodeURIComponent(chapter)}`;
  let streams = [];

  try {
    const html = await fetchHtml(watchUrl, userAgent);
    const cfg = extractKvsConfig(html);
    const apiPath = cfg?.api;
    if (apiPath) {
      const apiUrl = absolute(apiPath);
      try {
        const res = await fetch(apiUrl, {
          headers: {
            'User-Agent': uaOf(userAgent),
            Accept: 'application/json, text/plain, */*',
            Referer: watchUrl,
          },
        });
        if (res.ok) {
          const data: any = await res.json().catch(() => null);
          const found = extractStreamUrl(data);
          if (found) streams.push({ url: found, label: 'Server 1', type: 'sub' });
        }
      } catch {}
    }
  } catch {}

  if (streams.length === 0) {
    // Fallback: expose the watch page URL so the player shell can load it.
    streams.push({ url: watchUrl, label: 'Watch page', type: 'sub' });
  }

  return { streams, total: streams.length };
}

function extractStreamUrl(data: any): string | null {
  if (!data || typeof data !== 'object') return null;
  const walk = (node: any): string | null => {
    if (node === null || node === undefined) return null;
    if (typeof node === 'string') {
      if (/^https?:\/\//i.test(node) || /\.m3u8/i.test(node) || /\.mp4/i.test(node)) return node;
      return null;
    }
    if (Array.isArray(node)) {
      for (const item of node) {
        const r = walk(item);
        if (r) return r;
      }
      return null;
    }
    // Common KVSteam-style fields.
    for (const key of ['file', 'src', 'url', 'source', 'video_url', 'stream_url', 'file_url']) {
      if (typeof node[key] === 'string' && /^https?:\/\//i.test(node[key])) return node[key];
    }
    if (node.sources && Array.isArray(node.sources)) {
      for (const s of node.sources) {
        const r = walk(s);
        if (r) return r;
      }
    }
    for (const k of Object.keys(node)) {
      const r = walk(node[k]);
      if (r) return r;
    }
    return null;
  };
  return walk(data);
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
