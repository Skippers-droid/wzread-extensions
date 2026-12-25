import {
  ExtensionClient,
  ExtensionConfig,
  SearchResult,
  MangaInfo,
  ChapterInfo,
  EpisodeStreamsResult,
  EpisodeStream,
} from '@extension-lib';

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
  site: 'kuroko.cc',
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

/* ── Browse / home catalog cards ──────────────────────────────────
   Each card:
     <article class="anime-card" data-id="151807">
       <div class="poster"><a href="details?id=151807"><img src="assets/covers/...jpg" ...></a></div>
       <a class="card-title" href="details?id=151807">Solo Leveling</a>
     </article>
*/
function parseCatalogCards(html: string): SearchResult[] {
  const $ = loadHtml(html);
  const items: SearchResult[] = [];
  const seen = new Set<string>();

  $('article.anime-card').each((_i, el) => {
    const card = $(el);
    const id = card.attr('data-id') || '';
    if (!id || seen.has(id)) return;
    seen.add(id);

    const href = card.find('a[href*="details?id="]').first().attr('href') || '';
    const slug = href.match(/details\?id=([^&"]+)/)?.[1] || id;

    const cover = absolute(card.find('img').first().attr('src') || '');

    let title = htmlText(card.find('a.card-title').first());
    if (!title) title = decodeHtmlEntities(card.find('img').first().attr('alt') || '');
    if (!title) title = slug;

    items.push({ id, slug, title, cover, status: 'Unknown', type: 'TV' });
  });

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
  const $ = loadHtml(html);

  let title = pickText($, 'meta[property="og:title"]', 'h1') || identifier;

  let description = pickText($, 'meta[property="og:description"]', '.desc', 'p.desc');

  let cover = absUrl(firstAttr($('meta[property="og:image"]').first(), 'content') || '', BASE_URL);
  if (!cover) {
    cover = absUrl(imageSrc($('.poster img, img.poster').first()), BASE_URL);
  }

  let status = 'Unknown';
  const statusText = pickText($, 'span.status-dot + i', 'h1 + i');
  if (statusText) status = statusText;

  const type = 'TV';

  const genres: string[] = [];
  const seenGenre = new Set<string>();
  $('a[href*="browse?genre="]').each((_i, el) => {
    const g = htmlText($(el));
    if (g && !seenGenre.has(g)) {
      seenGenre.add(g);
      genres.push(g);
    }
  });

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
  const $ = loadHtml(html);
  const chapters: ChapterInfo[] = [];
  const seen = new Set<number>();

  $('a.ep-card[href*="watch?id="]').each((_i, el) => {
    const a = $(el);
    const href = a.attr('href') || '';
    const idMatch = href.match(/id=([^&"]+)/);
    const numMatch = href.match(/ep=(\d+)/);
    if (!idMatch || !numMatch) return;
    const num = parseInt(numMatch[1], 10) || 0;
    if (!num || seen.has(num)) return;
    seen.add(num);
    const title = htmlText(a.find('.ep-title').first()) || `Episode ${num}`;
    chapters.push({
      number: num,
      slug: String(num),
      title,
      date: '',
      url: `${baseUrl}/watch?id=${idMatch[1]}&ep=${num}`,
      is_locked: false,
    });
  });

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
  let streams: EpisodeStream[] = [];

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

client.startBrowserHost();
