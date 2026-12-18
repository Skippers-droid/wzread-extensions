import {
  ExtensionClient,
  ExtensionConfig,
  SearchResult,
  MangaInfo,
  ChapterInfo,
  EpisodeStreamsResult,
} from '../../../extension-lib/index';
import fetch from 'node-fetch';

const BASE_URL = 'https://anikotoapi.site';
const MEGAPLAY_BASE = 'https://megaplay.buzz';
const DEFAULT_UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Safari/537.36';
const PER_PAGE = 20;

const config: ExtensionConfig = {
  id: 'anikoto',
  name: 'Anikoto',
  version: '1.0.1',
  kind: 'anime',
  description: 'Anikoto anime extension - Latest anime via the Anikoto API (HiAnime library)',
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

function paginatePage(items: SearchResult[], page: number, perPage: number): any {
  return {
    data: items,
    total: items.length,
    page,
    per_page: perPage,
    has_more: items.length >= perPage,
  };
}

function mapSearchResult(anime: any): SearchResult {
  // The API requires the numeric id: /series/{id} 404s for the slug
  // (e.g. /series/dreamland-e1c9b), while /series/9127 works. The app
  // navigates to details using `slug`, so both must be the numeric id.
  const id = String(anime.id || anime.slug || '');
  const slug = id;
  return {
    id,
    slug,
    title: anime.title || 'Untitled',
    cover: anime.poster || '',
    status: anime.status || 'Unknown',
    type: Array.isArray(anime.terms_by_type?.type) && anime.terms_by_type.type[0]
      ? anime.terms_by_type.type[0]
      : 'TV',
  };
}

async function fetchRecentAnime(page: number, perPage: number, userAgent: string): Promise<any> {
  const data = await fetchJson(
    `${BASE_URL}/recent-anime?page=${page}&per_page=${perPage}`,
    userAgent,
  );
  return data?.data ?? [];
}

async function search(query: string, userAgent: string): Promise<any> {
  const currentPage = 1;
  const animes = await fetchRecentAnime(currentPage, PER_PAGE, userAgent);
  const q = String(query || '').trim().toLowerCase();
  const items = q
    ? animes
        .filter((a: any) => String(a.title || '').toLowerCase().includes(q))
        .map(mapSearchResult)
    : animes.map(mapSearchResult);
  return paginatePage(items, currentPage, PER_PAGE);
}

async function getPopular(userAgent: string, page = 1): Promise<any> {
  const currentPage = normalizePage(page);
  const animes = await fetchRecentAnime(currentPage, PER_PAGE, userAgent);
  return paginatePage(animes.map(mapSearchResult), currentPage, PER_PAGE);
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

async function resolveSeriesId(identifier: string, userAgent: string): Promise<string> {
  const trimmed = String(identifier || '').trim();
  if (/^\d+$/.test(trimmed)) return trimmed;
  // Legacy entries saved before the id fix are keyed by slug; resolve the
  // slug to its numeric id via /recent-anime when possible.
  try {
    for (let page = 1; page <= 3; page++) {
      const animes = await fetchRecentAnime(page, 50, userAgent);
      const hit = (animes || []).find((a: any) => String(a.slug || '') === trimmed);
      if (hit?.id != null) return String(hit.id);
    }
  } catch {
    // Fall through with the original identifier (the request will 404).
  }
  return trimmed;
}

async function fetchSeries(identifier: string, userAgent: string): Promise<any> {
  const seriesId = await resolveSeriesId(identifier, userAgent);
  return fetchJson(`${BASE_URL}/series/${encodeURIComponent(seriesId)}`, userAgent);
}

function parseEpisodes(episodesRaw: any[]): ChapterInfo[] {
  const chapters: ChapterInfo[] = [];
  const seen = new Set<number>();
  const raw = Array.isArray(episodesRaw) ? episodesRaw : [];
  for (const ep of raw) {
    if (!ep) continue;
    const number = ep.number ?? ep.episode ?? ep.ep ?? ep.num ?? chapters.length + 1;
    const num = parseInt(String(number), 10) || 0;
    if (!num || seen.has(num)) continue;
    seen.add(num);
    chapters.push({
      number: num,
      slug: String(num),
      title: ep.title || `Episode ${num}`,
      date: ep.updated_at || '',
      url: '',
      is_locked: false,
    });
  }
  chapters.sort((a, b) => a.number - b.number);
  return chapters;
}

function episodeDataOf(series: any): any {
  return series?.data ?? series;
}

async function mangaInfo(identifier: string, userAgent: string): Promise<MangaInfo> {
  const series = await fetchSeries(identifier, userAgent);
  const data = episodeDataOf(series);
  const anime = data?.anime ?? data;
  const episodesRaw = data?.episodes ?? anime?.episodes ?? series?.episodes ?? [];
  const chapters = parseEpisodes(episodesRaw);

  const terms = anime?.terms_by_type ?? {};
  const genres: string[] = Array.isArray(terms.genre) ? terms.genre : [];
  const studios: string[] = Array.isArray(terms.studios) ? terms.studios : [];
  const producers: string[] = Array.isArray(terms.producers) ? terms.producers : [];

  return {
    id: String(anime?.id ?? series?.id ?? identifier),
    // Slug must be the numeric id too: it is saved as the library ext_id
    // and passed back into manga_info / get_episode_streams.
    slug: String(anime?.id ?? series?.id ?? identifier),
    title: anime?.title || 'Untitled',
    alt_title: anime?.alternative || '',
    description: anime?.description || '',
    cover: anime?.poster || anime?.background_image || '',
    author: studios.join(', ') || producers.join(', ') || '',
    artist: '',
    status: anime?.status || 'Unknown',
    type: Array.isArray(terms.type) && terms.type[0] ? terms.type[0] : 'TV',
    genres,
    chapters,
  };
}

function findEpisode(series: any, chapter: string): any | null {
  const data = episodeDataOf(series);
  const raw =
    data?.episodes ?? animeOf(series)?.episodes ?? series?.episodes ?? (Array.isArray(series) ? series : []);
  const target = parseInt(String(chapter), 10);
  for (const ep of raw) {
    if (!ep) continue;
    const number = ep.number ?? ep.episode ?? ep.ep ?? ep.num;
    const num = parseInt(String(number), 10);
    if (num === target) return ep;
  }
  return null;
}

function animeOf(series: any): any {
  const data = episodeDataOf(series);
  return data?.anime ?? data;
}

async function getEpisodeStreams(
  identifier: string,
  userAgent: string,
  chapter: string,
): Promise<EpisodeStreamsResult> {
  const series = await fetchSeries(identifier, userAgent);
  const ep = findEpisode(series, chapter);
  const streams: EpisodeStreamsResult['streams'] = [];
  if (ep) {
    const embedUrl = ep.embed_url;
    if (embedUrl?.sub) streams.push({ url: embedUrl.sub, label: 'Sub', type: 'sub' });
    if (embedUrl?.dub) streams.push({ url: embedUrl.dub, label: 'Dub', type: 'dub' });
    const embedId = ep.episode_embed_id;
    if (!streams.length && embedId) {
      streams.push({ url: `${MEGAPLAY_BASE}/stream/s-2/${embedId}/sub`, label: 'Sub', type: 'sub' });
    }
  }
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
