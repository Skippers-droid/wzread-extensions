import {
  ExtensionClient,
  ExtensionConfig,
  SearchResult,
  MangaInfo,
  ChapterImages,
  ChapterInfo,
} from '../../extension-lib/index';
import fetch from 'node-fetch';







const BASE_URL = 'https://www.webtoons.com/en';
const DEFAULT_UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Safari/537.36';
const PER_PAGE = 20;


const EPISODES_PER_PAGE = 10;

const config: ExtensionConfig = {
  id: 'webtoon',
  name: 'WEBTOON',
  version: '1.0.0',
  description: 'WEBTOON extension - Read comics from WEBTOON',
  author: 'wzread',
  cover: './extension_cover.png',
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

function normalizePerPage(perPage: any): number {
  const parsed = parseInt(String(perPage), 10);
  return isNaN(parsed) || parsed < 1 ? 5 : parsed;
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

function isNotFound(err: any): boolean {
  return err?.status === 404 || String(err?.message || err).includes('404');
}

function decodeEntities(value: string): string {
  return String(value)
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&#39;/g, "'")
    .replace(/&nbsp;/g, ' ')
    .replace(/&#x([0-9a-fA-F]+);/g, (_m, hex) =>
      String.fromCharCode(parseInt(hex, 16)),
    )
    .replace(/&#(\d+);/g, (_m, dec) => String.fromCharCode(parseInt(dec, 10)));
}

function stripTags(value: string): string {
  return decodeEntities(String(value).replace(/<[^>]+>/g, ' '))
    .replace(/\s+/g, ' ')
    .trim();
}

function prettifySegment(segment: string): string {
  const known: Record<string, string> = {
    'super-hero': 'Superhero',
    superhero: 'Superhero',
    super_hero: 'Superhero',
    sf: 'Sci-fi',
    canvas: 'Canvas',
    tiptoon: 'Informative',
  };
  const key = String(segment || '').toLowerCase();
  if (known[key]) return known[key];
  return key
    .replace(/[-_]+/g, ' ')
    .split(' ')
    .filter(Boolean)
    .map((w) => w.charAt(0).toUpperCase() + w.slice(1))
    .join(' ');
}

function matchAll(re: RegExp, html: string): RegExpMatchArray[] {
  return Array.from(html.matchAll(re));
}







interface SeriesParts {
  genre: string;
  seriesSlug: string;
  titleNo: string;
}

function encodeSeriesId(parts: SeriesParts): string {
  return `${parts.genre}__${parts.seriesSlug}__${parts.titleNo}`;
}

function parseSeriesId(identifier: any): SeriesParts {
  const raw = String(identifier ?? '').trim();

  if (raw.includes('__')) {
    const [genre = '', seriesSlug = '', titleNo = ''] = raw.split('__');
    return { genre: genre.trim(), seriesSlug: seriesSlug.trim(), titleNo: titleNo.trim() };
  }

  
  if (raw.includes('/')) {
    const segments = raw
      .replace(/^https?:\/\/[^/]+/, '')
      .split(/[/?#]+/)
      .filter(Boolean);
    const genre = segments[0] === 'en' ? segments[1] || '' : segments[0] || '';
    const seriesSlug =
      segments[0] === 'en' ? segments[2] || '' : segments[1] || '';
    const titleNo =
      segments.find((s) => /^\d+$/.test(s)) ||
      (raw.match(/title_no=(\d+)/)?.[1] ?? '');
    return { genre, seriesSlug, titleNo };
  }

  if (/^\d+$/.test(raw)) {
    
    return { genre: '', seriesSlug: '', titleNo: raw };
  }

  return { genre: '', seriesSlug: raw, titleNo: '' };
}

function listPageUrl(parts: SeriesParts, page = 1): string {
  const genre = parts.genre || 'action';
  const seriesSlug = parts.seriesSlug || 'series';
  const base = `${BASE_URL}/${genre}/${seriesSlug}/list?title_no=${parts.titleNo}`;
  return page > 1 ? `${base}&page=${page}` : base;
}






function parseSeriesCards(html: string): SearchResult[] {
  const results: SearchResult[] = [];
  const seen = new Set<string>();

  const cardRe = /<a\s+href="([^"]+)"([^>]*)>([\s\S]*?)<\/a>/g;
  for (const cap of matchAll(cardRe, html)) {
    const href = decodeEntities(cap[1]);
    const block = cap[3];

    const urlMatch = href.match(/\/en\/([^/"]+)\/([^/"]+)\/list\?title_no=(\d+)/);
    if (!urlMatch) continue;

    const titleMatch = block.match(/<strong class="title">([\s\S]*?)<\/strong>/);
    if (!titleMatch) continue;

    const titleNo = urlMatch[3];
    const dedupeKey = titleNo;
    if (seen.has(dedupeKey)) continue;
    seen.add(dedupeKey);

    const genreSegment = urlMatch[1];
    const seriesSlug = urlMatch[2];

    let cover = '';
    for (const img of matchAll(/<img[^>]*>/g, block)) {
      const tag = img[0];
      const src =
        tag.match(/\bdata-url="([^"]+)"/)?.[1] ||
        tag.match(/\bsrc="([^"]+)"/)?.[1] ||
        '';
      if (src && !src.includes('bg_transparency')) {
        cover = decodeEntities(src);
        break;
      }
    }

    const genreText = stripTags(block.match(/<div class="genre">([\s\S]*?)<\/div>/)?.[1] || '');

    const id = encodeSeriesId({
      genre: genreSegment,
      seriesSlug,
      titleNo,
    });

    results.push({
      id,
      slug: id,
      title: stripTags(titleMatch[1]),
      cover,
      status: 'Ongoing',
      type: genreText || prettifySegment(genreSegment),
    });
  }

  return results;
}

function deduplicateResults(results: SearchResult[]): SearchResult[] {
  const seen = new Set<string>();
  return results.filter((item) => {
    if (seen.has(item.id)) return false;
    seen.add(item.id);
    return true;
  });
}

function paginate(
  items: SearchResult[],
  page: number,
  perPage: number,
): {
  data: SearchResult[];
  total: number;
  page: number;
  per_page: number;
  has_more: boolean;
} {
  const start = (page - 1) * perPage;
  const data = items.slice(start, start + perPage);
  return {
    data,
    total: items.length,
    page,
    per_page: perPage,
    has_more: start + data.length < items.length,
  };
}

function sectionSlice(html: string, startMarker: string, endMarker?: string): string {
  const start = html.indexOf(startMarker);
  if (start === -1) return html;
  if (endMarker) {
    const end = html.indexOf(endMarker, start);
    if (end > start) return html.slice(start, end);
  }
  return html.slice(start);
}

async function fetchHomeSection(
  userAgent: string,
  startMarker: string,
  endMarker: string | undefined,
  page: number,
) {
  const html = await fetchHtml(BASE_URL + '/', userAgent);
  const cards = deduplicateResults(parseSeriesCards(sectionSlice(html, startMarker, endMarker)));
  return paginate(cards, normalizePage(page), PER_PAGE);
}











function parseEpisodes(html: string): ChapterInfo[] {
  const episodes: ChapterInfo[] = [];
  const seen = new Set<number>();

  const itemRe =
    /<li[^>]*data-episode-no="(\d+)"[^>]*>\s*<a\s+href="([^"]+)"[^>]*>([\s\S]*?)<\/a>\s*<\/li>/g;

  for (const cap of matchAll(itemRe, html)) {
    const href = decodeEntities(cap[2]);
    const block = cap[3];

    const episodeNo =
      parseInt(cap[1], 10) ||
      parseInt(href.match(/episode_no=(\d+)/)?.[1] || '', 10) ||
      0;
    if (!episodeNo || seen.has(episodeNo)) continue;
    seen.add(episodeNo);

    const title =
      stripTags(block.match(/<span class="subj">\s*<span>([\s\S]*?)<\/span>/)?.[1] || '') ||
      stripTags(block.match(/<img[^>]*\balt="([^"]+)"/)?.[1] || '') ||
      `Episode ${episodeNo}`;

    episodes.push({
      number: episodeNo,
      slug: String(episodeNo),
      title,
      date: toIsoDate(stripTags(block.match(/<span class="date">([^<]*)<\/span>/)?.[1] || '')),
      url: href,
    });
  }

  return episodes;
}

function toIsoDate(value: string): string {
  const text = String(value).trim();
  const months: Record<string, string> = {
    jan: '01', feb: '02', mar: '03', apr: '04', may: '05', jun: '06',
    jul: '07', aug: '08', sep: '09', oct: '10', nov: '11', dec: '12',
  };
  const m = text.match(/^([A-Za-z]{3})[a-z]*\.?\s+(\d{1,2}),?\s+(\d{4})$/);
  if (m && months[m[1].toLowerCase()]) {
    return `${m[3]}-${months[m[1].toLowerCase()]}-${m[2].padStart(2, '0')}`;
  }
  return text;
}

function parseEpisodeCount(html: string): number | null {
  const m = html.match(/<span class="episode_count">\s*([\d,]+)\s*Episodes?\s*<\/span>/i);
  if (!m) return null;
  const count = parseInt(m[1].replace(/,/g, ''), 10);
  return isNaN(count) ? null : count;
}

async function fetchEpisodesPage(
  parts: SeriesParts,
  userAgent: string,
  page: number,
): Promise<ChapterInfo[]> {
  const html = await fetchHtml(listPageUrl(parts, page), userAgent);
  return parseEpisodes(html);
}




async function fetchAllEpisodes(
  parts: SeriesParts,
  userAgent: string,
  firstHtml?: string,
): Promise<ChapterInfo[]> {
  const firstPageHtml = firstHtml ?? (await fetchHtml(listPageUrl(parts, 1), userAgent));
  const episodes = parseEpisodes(firstPageHtml);
  const seen = new Set(episodes.map((e) => e.number));

  const count = parseEpisodeCount(firstPageHtml);
  const totalPages =
    count != null ? Math.max(1, Math.ceil(count / EPISODES_PER_PAGE)) : null;

  if (totalPages && totalPages > 1) {
    for (let start = 2; start <= totalPages; start += 6) {
      const batch = Array.from(
        { length: Math.min(6, totalPages - start + 1) },
        (_v, i) => start + i,
      );
      const pages = await Promise.all(
        batch.map((page) =>
          fetchEpisodesPage(parts, userAgent, page).catch(() => [] as ChapterInfo[]),
        ),
      );
      for (const pageEpisodes of pages) {
        for (const ep of pageEpisodes) {
          if (!seen.has(ep.number)) {
            seen.add(ep.number);
            episodes.push(ep);
          }
        }
      }
    }
  } else if (!totalPages) {
    
    for (let page = 2; page <= 200; page++) {
      const pageEpisodes = await fetchEpisodesPage(parts, userAgent, page).catch(
        () => [] as ChapterInfo[],
      );
      const fresh = pageEpisodes.filter((ep) => !seen.has(ep.number));
      if (fresh.length === 0) break;
      for (const ep of fresh) {
        seen.add(ep.number);
        episodes.push(ep);
      }
    }
  }

  
  
  
  if (count != null && episodes.length < count) {
    for (let page = (totalPages || 1) + 1; page <= 200 && episodes.length < count; page++) {
      const pageEpisodes = await fetchEpisodesPage(parts, userAgent, page).catch(
        () => [] as ChapterInfo[],
      );
      const fresh = pageEpisodes.filter((ep) => !seen.has(ep.number));
      if (fresh.length === 0) break;
      for (const ep of fresh) {
        seen.add(ep.number);
        episodes.push(ep);
      }
    }
  }

  episodes.sort((a, b) => a.number - b.number);
  return episodes;
}



async function findEpisodeViewerUrl(
  parts: SeriesParts,
  userAgent: string,
  by: { episodeNo?: number; episodeSlug?: string },
): Promise<string | null> {
  const matches = (ep: ChapterInfo) => {
    if (by.episodeNo != null) return ep.number === by.episodeNo;
    if (by.episodeSlug) return ep.url.includes(`/${by.episodeSlug}/viewer`);
    return false;
  };

  const firstHtml = await fetchHtml(listPageUrl(parts, 1), userAgent);
  const firstPage = parseEpisodes(firstHtml);
  const foundFirst = firstPage.find(matches);
  if (foundFirst) return foundFirst.url;

  const count = parseEpisodeCount(firstHtml);
  const totalPages =
    count != null ? Math.max(1, Math.ceil(count / EPISODES_PER_PAGE)) : 200;

  for (let start = 2; start <= totalPages; start += 5) {
    const batch = Array.from(
      { length: Math.min(5, totalPages - start + 1) },
      (_v, i) => start + i,
    );
    const pages = await Promise.all(
      batch.map((page) =>
        fetchEpisodesPage(parts, userAgent, page).catch(() => [] as ChapterInfo[]),
      ),
    );
    for (const pageEpisodes of pages) {
      const found = pageEpisodes.find(matches);
      if (found) return found.url;
    }
    
    if (count == null && pages.every((p) => p.length === 0)) break;
  }

  return null;
}





function parseViewerImages(html: string): string[] {
  const images: string[] = [];

  for (const cap of matchAll(/<img[^>]*\bclass="[^"]*_images[^"]*"[^>]*>/g, html)) {
    const tag = cap[0];
    const url =
      tag.match(/\bdata-url="([^"]+)"/)?.[1] ||
      tag.match(/\bsrc="([^"]+)"/)?.[1] ||
      '';
    if (url && !url.includes('bg_transparency')) images.push(decodeEntities(url));
  }

  if (images.length === 0) {
    const start = html.indexOf('id="_imageList"');
    if (start !== -1) {
      
      
      let scope = html.slice(start);
      const endMarkers = ['viewer_ad_area', 'viewer_info_area', 'id="_bottomEpisodeList"'];
      let end = scope.length;
      for (const marker of endMarkers) {
        const idx = scope.indexOf(marker);
        if (idx !== -1 && idx < end) end = idx;
      }
      scope = scope.slice(0, end);
      for (const cap of matchAll(/<img[^>]*>/g, scope)) {
        const tag = cap[0];
        const url =
          tag.match(/\bdata-url="([^"]+)"/)?.[1] ||
          tag.match(/\bsrc="([^"]+)"/)?.[1] ||
          '';
        if (url && !url.includes('bg_transparency')) images.push(decodeEntities(url));
      }
    }
  }

  return images;
}



async function search(query: string, userAgent: string) {
  const url = `${BASE_URL}/search?keyword=${encodeURIComponent(query)}`;
  const html = await fetchHtml(url, userAgent);
  const data = deduplicateResults(parseSeriesCards(html));

  
  
  const counts = matchAll(/<em class="number">([\d,]+)<\/em>/g, html).map((m) =>
    parseInt(m[1].replace(/,/g, ''), 10),
  );
  const counted = counts.filter((n) => !isNaN(n)).reduce((sum, n) => sum + n, 0);

  return {
    data,
    total: counted > 0 ? counted : data.length,
    page: 1,
    per_page: data.length,
    has_more: false,
  };
}

async function getPopular(userAgent: string, page = 1) {
  
  return fetchHomeSection(
    userAgent,
    'id="trending_tab_popular"',
    '<div class="disney_banner_area"',
    normalizePage(page),
  );
}

async function getLatest(userAgent: string, page = 1) {
  
  return fetchHomeSection(
    userAgent,
    'id="_new_originals"',
    'id="_daily_tab_section"',
    normalizePage(page),
  );
}

async function getPagination(userAgent: string, page = 1) {
  return getLatest(userAgent, page);
}

const GENRE_ALIASES: Record<string, string> = {
  superhero: 'super_hero',
  super_hero: 'super_hero',
  scifi: 'sf',
  sci_fi: 'sf',
  informative: 'tiptoon',
};

function normalizeGenreSlug(filter: string): string {
  const raw = String(filter || '').trim().toLowerCase();
  const aliased = GENRE_ALIASES[raw.replace(/[\s-]+/g, '_')] || GENRE_ALIASES[raw];
  if (aliased) return aliased;
  return raw.replace(/[\s-]+/g, '_');
}

async function getFiltered(filter: string, userAgent: string, page = 1) {
  const currentPage = normalizePage(page);
  const genre = normalizeGenreSlug(filter);
  
  
  const url = `${BASE_URL}/genres/${genre}?sortOrder=MANA`;

  try {
    const html = await fetchHtml(url, userAgent);
    return paginate(deduplicateResults(parseSeriesCards(html)), currentPage, PER_PAGE);
  } catch (err) {
    if (isNotFound(err)) {
      return { data: [] as SearchResult[], total: 0, page: currentPage, per_page: PER_PAGE, has_more: false };
    }
    throw err;
  }
}

async function mangaInfo(identifier: string, userAgent: string): Promise<MangaInfo> {
  const parts = parseSeriesId(identifier);
  const html = await fetchHtml(listPageUrl(parts, 1), userAgent);

  const title =
    stripTags(html.match(/<h1 class="subj">([\s\S]*?)<\/h1>/)?.[1] || '') ||
    stripTags(html.match(/<meta property="og:title" content="([^"]+)"/)?.[1] || '') ||
    stripTags(html.match(/<title>([\s\S]*?)<\/title>/)?.[1] || '') ||
    parts.seriesSlug;

  const genreLabel =
    stripTags(html.match(/<h2 class="genre[^"]*">([\s\S]*?)<\/h2>/)?.[1] || '') ||
    prettifySegment(parts.genre);

  const author =
    decodeEntities(
      html.match(/<meta property="com-linewebtoon:webtoon:author" content="([^"]+)"/)?.[1] || '',
    ).trim() ||
    stripTags(html.match(/<div class="author_area">([\s\S]*?)<\/div>/)?.[1] || '').replace(
      /\.\.\./g,
      '',
    );

  const description =
    stripTags(html.match(/<p class="summary">([\s\S]*?)<\/p>/)?.[1] || '') ||
    stripTags(html.match(/<meta property="og:description" content="([^"]+)"/)?.[1] || '');

  const cover =
    decodeEntities(html.match(/<meta property="og:image" content="([^"]+)"/)?.[1] || '') ||
    decodeEntities(
      html.match(/<span class="thmb"><img[^>]*\bsrc="([^"]+)"/)?.[1] || '',
    );

  const chapters = await fetchAllEpisodes(parts, userAgent, html);
  const id = encodeSeriesId({
    genre: parts.genre,
    seriesSlug: parts.seriesSlug,
    titleNo: parts.titleNo,
  });

  return {
    id: parts.titleNo && parts.genre && parts.seriesSlug ? id : String(identifier).trim(),
    slug: parts.titleNo && parts.genre && parts.seriesSlug ? id : String(identifier).trim(),
    title,
    alt_title: '',
    description,
    cover,
    author,
    artist: '',
    status: 'Ongoing',
    type: parts.genre === 'canvas' ? 'Canvas' : genreLabel,
    genres: genreLabel ? [genreLabel] : [],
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
  const parts = parseSeriesId(bookId);
  const currentPage = normalizePage(page);
  const currentPerPage = normalizePerPage(perPage);
  const empty: ChapterImages = {
    images: [],
    total: 0,
    page: currentPage,
    per_page: currentPerPage,
    has_more: false,
  };

  const chapterStr = String(chapter ?? '').trim();
  if (!chapterStr || !parts.titleNo) return empty;

  
  
  let episodeNo: number | null = null;
  let episodeSlug: string | null = null;

  const episodeNoMatch = chapterStr.match(/episode_no=(\d+)/);
  if (/^\d+$/.test(chapterStr)) {
    episodeNo = parseInt(chapterStr, 10);
  } else if (episodeNoMatch) {
    episodeNo = parseInt(episodeNoMatch[1], 10);
    episodeSlug = chapterStr.match(/\/en\/[^/]+\/[^/]+\/([^/]+)\/viewer/)?.[1] || null;
  } else {
    episodeSlug = chapterStr.replace(/^chapter-/, '');
  }

  let allImages: string[] = [];

  
  
  
  try {
    const viewerUrl = await findEpisodeViewerUrl(
      parts,
      userAgent,
      episodeNo != null
        ? { episodeNo }
        : { episodeSlug: episodeSlug || chapterStr },
    );
    if (viewerUrl) {
      const html = await fetchHtml(viewerUrl, userAgent);
      allImages = parseViewerImages(html);
    }
  } catch (err) {
    if (!isNotFound(err)) throw err;
  }

  
  
  if (allImages.length === 0 && episodeNo != null) {
    const genre = parts.genre || 'action';
    const seriesSlug = parts.seriesSlug || 'series';
    const viewerUrl = `${BASE_URL}/${genre}/${seriesSlug}/episode-${episodeNo}/viewer?title_no=${parts.titleNo}&episode_no=${episodeNo}`;
    try {
      const html = await fetchHtml(viewerUrl, userAgent);
      allImages = parseViewerImages(html);
    } catch (err) {
      if (!isNotFound(err)) throw err;
    }
  }

  if (allImages.length === 0) return empty;

  const total = allImages.length;
  const start = (currentPage - 1) * currentPerPage;
  const end = Math.min(start + currentPerPage, total);

  return {
    images: start < total ? allImages.slice(start, end) : [],
    total,
    page: currentPage,
    per_page: currentPerPage,
    has_more: end < total,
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
