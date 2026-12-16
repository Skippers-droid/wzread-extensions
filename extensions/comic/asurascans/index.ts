import {
  ExtensionClient,
  ExtensionConfig,
  SearchResult,
  MangaInfo,
  ChapterImages,
  ChapterInfo,
} from '../../../extension-lib/index';
import fetch from 'node-fetch';


const SITE_URL = 'https://asurascans.com';
const API_URL = 'https://api.asurascans.com/api';
const DEFAULT_UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Safari/537.36';
const PER_PAGE = 20;

const config: ExtensionConfig = {
  id: 'asurascans',
  kind: 'comic',
  name: 'Asura Scans',
  version: '2.0.0',
  description: 'Asura Scans extension - Read comics from Asura Scans',
  author: 'wzread',
  icon: './extension_icon.webp',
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

function titleCase(value: string): string {
  const text = String(value || '').trim();
  if (!text) return 'Unknown';
  return text.charAt(0).toUpperCase() + text.slice(1).toLowerCase();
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

function matchAll(re: RegExp, html: string): RegExpMatchArray[] {
  return Array.from(html.matchAll(re));
}




function stripUrlToken(segment: string): string {
  return String(segment || '').replace(/-[0-9a-f]{8}$/i, '');
}

function metaContent(html: string, key: string): string {
  const forward = html.match(new RegExp(`<meta[^>]*(?:property|name)="${key}"[^>]*\\bcontent="([^"]*)"`))?.[1];
  if (forward) return forward;
  return html.match(new RegExp(`<meta[^>]*\\bcontent="([^"]*)"[^>]*(?:property|name)="${key}"`))?.[1] || '';
}

function absoluteUrl(url: string): string {
  const u = decodeEntities(String(url || '').trim());
  if (!u) return '';
  if (u.startsWith('//')) return `https:${u}`;
  if (u.startsWith('/')) return `${SITE_URL}${u}`;
  if (!/^[a-z][a-z0-9+.-]*:/i.test(u)) return `${SITE_URL}/${u}`;
  return u;
}

function coverFromHtml(html: string): string {
  const og = absoluteUrl(metaContent(html, 'og:image'));
  if (og) return og;
  const twitter = absoluteUrl(metaContent(html, 'twitter:image'));
  if (twitter) return twitter;
  const img = html.match(/<img[^>]*\bsrc="([^"]*asura-images\/covers\/[^"]+)"/)?.[1] || '';
  return absoluteUrl(decodeEntities(img).replace(/-(?:160|400)\.(webp|jpg|png)$/i, '.$1'));
}

type SeriesKind = 'comic' | 'novel';

interface SeriesParts {
  kind: SeriesKind;
  slug: string;
}

function encodeSeriesId(parts: SeriesParts): string {
  return stripUrlToken(parts.slug);
}

function parseSeriesId(identifier: any): SeriesParts {
  const raw = String(identifier ?? '').trim();

  // Legacy ids from the pre-split combined extension carried a kind prefix.
  if (raw.includes('__') && !raw.includes('/')) {
    const legacySlug = raw.slice(raw.lastIndexOf('__') + 2);
    if (legacySlug) return { kind: 'novel', slug: stripUrlToken(legacySlug) };
  }
  if (raw.startsWith('comic__')) {
    return { kind: 'comic', slug: stripUrlToken(raw.slice('comic__'.length)) };
  }
  if (raw.includes('/novels/')) {
    const slug = raw.split('/novels/')[1]?.split(/[/?#]+/)[0] || '';
    return { kind: 'novel', slug: stripUrlToken(slug) };
  }
  if (raw.includes('/comics/')) {
    const slug = raw.split('/comics/')[1]?.split(/[/?#]+/)[0] || '';
    return { kind: 'comic', slug: stripUrlToken(slug) };
  }
  return { kind: 'comic', slug: stripUrlToken(raw) };
}

function seriesPageUrl(kind: SeriesKind, slug: string): string {
  return `${SITE_URL}/${kind === 'novel' ? 'novels' : 'comics'}/${slug}`;
}

function chapterPageUrl(
  kind: SeriesKind,
  slug: string,
  chapterSegment: string,
): string {
  return `${seriesPageUrl(kind, slug)}/chapter/${chapterSegment}`;
}



function normalizeChapterSegment(chapter: any): string {
  const raw = String(chapter ?? '').trim();
  if (!raw) return '';
  const urlMatch = raw.match(/\/chapter\/([^/?#]+)/);
  if (urlMatch) return decodeURIComponent(urlMatch[1]);
  const slugMatch = raw.match(/^chapter-(\d+(?:\.\d+)?)$/i);
  if (slugMatch) return slugMatch[1];
  return raw;
}

function chapterNumberOf(segment: string): number {
  const parsed = parseFloat(segment);
  return isNaN(parsed) ? 0 : parsed;
}





function decodeAstroValue(value: any): any {
  if (Array.isArray(value)) return decodeAstroNode(value);
  if (value && typeof value === 'object') {
    const out: Record<string, any> = {};
    for (const key of Object.keys(value)) out[key] = decodeAstroNode(value[key]);
    return out;
  }
  return value;
}

function decodeAstroNode(node: any): any {
  if (!Array.isArray(node)) return decodeAstroValue(node);
  if (node.length === 0) return undefined;
  const tag = node[0];
  if (tag === 0) {
    if (node.length < 2) return undefined;
    const value = node[1];
    if (Array.isArray(value)) return value.map((item) => decodeAstroNode(item));
    if (value && typeof value === 'object') return decodeAstroValue(value);
    return value;
  }
  if (tag === 1) {
    const value = node[1];
    if (Array.isArray(value)) return value.map((item) => decodeAstroNode(item));
    return decodeAstroValue(value);
  }
  if (tag === 2) return node[1];
  return node.map((item) => decodeAstroNode(item));
}

interface Island {
  component: string;
  props: Record<string, any>;
}

function findIslands(html: string): Island[] {
  const islands: Island[] = [];
  const islandRe = /<astro-island\b[^>]*>/g;
  for (const cap of matchAll(islandRe, html)) {
    const tag = cap[0];
    const component = tag.match(/\bcomponent-url="([^"]+)"/)?.[1] || '';
    const propsAttr = tag.match(/\bprops="([^"]*)"/)?.[1];
    if (!component || propsAttr == null) continue;
    try {
      const rawProps = JSON.parse(decodeEntities(propsAttr));
      if (!rawProps || typeof rawProps !== 'object' || Array.isArray(rawProps)) {
        continue;
      }
      const props: Record<string, any> = {};
      for (const key of Object.keys(rawProps)) {
        props[key] = decodeAstroNode(rawProps[key]);
      }
      islands.push({ component, props });
    } catch {
      
    }
  }
  return islands;
}

function findIsland(
  html: string,
  componentPart: string,
  predicate?: (props: Record<string, any>) => boolean,
): Record<string, any> | null {
  for (const island of findIslands(html)) {
    if (!island.component.includes(componentPart)) continue;
    if (predicate && !predicate(island.props)) continue;
    return island.props;
  }
  return null;
}

function findJsonLd(html: string, types: string[]): Record<string, any> | null {
  const scriptRe = /<script type="application\/ld\+json">([\s\S]*?)<\/script>/g;
  for (const cap of matchAll(scriptRe, html)) {
    try {
      const data = JSON.parse(cap[1]);
      const entries = Array.isArray(data) ? data : [data];
      for (const entry of entries) {
        if (entry && types.includes(String(entry['@type'] || ''))) return entry;
      }
    } catch {
      
    }
  }
  return null;
}



function slugOfItem(item: any): string {
  if (item?.slug) return stripUrlToken(String(item.slug));
  const publicUrl = String(item?.public_url || '');
  const segment = publicUrl.split('/').filter(Boolean).pop() || '';
  return stripUrlToken(segment);
}

function toComicResult(item: any): SearchResult {
  const slug = slugOfItem(item);
  return {
    id: slug,
    slug,
    title: item?.title || slug,
    cover: absoluteUrl(item?.cover_url || item?.cover || ''),
    status: titleCase(item?.status || ''),
    type: titleCase(item?.type || ''),
    kind: 'comic',
  };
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



function parseGenericCards(html: string, kind: SeriesKind): SearchResult[] {
  const results: SearchResult[] = [];
  const seen = new Set<string>();
  const prefix = kind === 'novel' ? '/novels/' : '/comics/';

  const anchorRe = /<a\s+href="([^"]+)"[^>]*>([\s\S]*?)<\/a>/g;
  for (const cap of matchAll(anchorRe, html)) {
    const href = decodeEntities(cap[1]).replace(SITE_URL, '');
    const block = cap[2];
    if (!href.startsWith(prefix)) continue;
    const segment = href.slice(prefix.length).split(/[/?#]+/)[0];
    if (!segment || segment === 'chapter') continue;
    const slug = stripUrlToken(segment);
    if (!slug) continue;

    const id = encodeSeriesId({ kind, slug });
    if (seen.has(id)) continue;

    const imgTag = block.match(/<img[^>]*>/)?.[0] || '';
    const altTitle = stripTags(imgTag.match(/\balt="([^"]+)"/)?.[1] || '');
    const spanTitle = stripTags(
      block.match(/<span[^>]*class="[^"]*(?:truncate|line-clamp-2)[^"]*"[^>]*>([\s\S]*?)<\/span>/)?.[1] || '',
    );
    const title = altTitle || spanTitle;
    if (!title) continue;
    seen.add(id);

    let cover = decodeEntities(imgTag.match(/\bsrc="([^"]+)"/)?.[1] || '');
    
    
    cover = cover.replace(/-\d+\.webp(\?.*)?$/, '.webp$1');

    results.push({
      id,
      slug: id,
      title,
      cover,
      status: 'Ongoing',
      type: kind === 'novel' ? 'Novel' : 'Manhwa',
      kind,
    });
  }

  return results;
}









async function fetchComicsHome(userAgent: string, page: number): Promise<string> {
  const url = page > 1 ? `${SITE_URL}/comics?page=${page}` : `${SITE_URL}/comics`;
  return fetchHtml(url, userAgent);
}

async function getPopular(userAgent: string, page = 1) {
  const currentPage = normalizePage(page);
  const html = await fetchComicsHome(userAgent, currentPage);
  const props =
    findIsland(html, 'TrendingSection', (p) => p.title === 'Trending Comics') ||
    findIsland(html, 'TrendingSection', (p) =>
      Array.isArray(p.items) && String(p.items[0]?.public_url || '').startsWith('/comics/'),
    );
  const items = Array.isArray(props?.items)
    ? props.items.map(toComicResult)
    : parseGenericCards(html, 'comic');
  return paginate(deduplicateResults(items), currentPage, PER_PAGE);
}

async function getLatest(userAgent: string, page = 1) {
  const currentPage = normalizePage(page);
  const html = await fetchComicsHome(userAgent, currentPage);
  const props = findIsland(html, 'LatestUpdates');
  let items: SearchResult[] = [];
  if (props && Array.isArray(props.chapters)) {
    for (const chapter of props.chapters) {
      const slug = stripUrlToken(
        String(chapter?.comic_slug || slugOfItem({ public_url: chapter?.comic_public_url }) || ''),
      );
      if (!slug) continue;
      items.push({
        id: slug,
        slug,
        title: chapter?.comic_name || slug,
        cover: chapter?.comic_cover || '',
        status: 'Ongoing',
        type: titleCase(chapter?.type || '') === 'Unknown' ? 'Manhwa' : titleCase(chapter?.type || ''),
        kind: 'comic',
      });
    }
  } else {
    items = parseGenericCards(html, 'comic');
  }
  return paginate(deduplicateResults(items), currentPage, PER_PAGE);
}

async function getPagination(userAgent: string, page = 1) {
  const currentPage = normalizePage(page);
  const html = await fetchComicsHome(userAgent, currentPage);
  const props = findIsland(html, 'PopularSidebar');
  const items = Array.isArray(props?.items)
    ? props.items.map(toComicResult)
    : parseGenericCards(html, 'comic');
  return paginate(deduplicateResults(items), currentPage, PER_PAGE);
}



async function searchComics(query: string, userAgent: string) {
  
  const url = `${API_URL}/search?q=${encodeURIComponent(query)}`;
  const data: any = await fetchJson(url, userAgent);
  const items = Array.isArray(data?.data) ? data.data.map(toComicResult) : [];
  const total = typeof data?.meta?.total === 'number' ? data.meta.total : items.length;
  const perPage =
    typeof data?.meta?.per_page === 'number' && data.meta.per_page > 0
      ? data.meta.per_page
      : items.length;
  return {
    data: deduplicateResults(items),
    total,
    page: 1,
    per_page: perPage,
    has_more: items.length < total,
  };
}

async function search(query: string, userAgent: string) {
  return searchComics(query, userAgent);
}



function normalizeGenreSlug(filter: string): string {
  return String(filter || '')
    .trim()
    .toLowerCase()
    .replace(/[\s_]+/g, '-')
    .replace(/[^a-z0-9-]/g, '')
    .replace(/-+/g, '-');
}

async function getFiltered(filter: string, userAgent: string, page = 1) {
  
  const currentPage = normalizePage(page);
  const genre = normalizeGenreSlug(filter);
  
  
  const url = `${SITE_URL}/browse/comics?genres=${encodeURIComponent(genre)}`;
  try {
    const html = await fetchHtml(url, userAgent);
    return paginate(
      deduplicateResults(parseGenericCards(html, 'comic')),
      currentPage,
      PER_PAGE,
    );
  } catch (err) {
    if (isNotFound(err)) {
      return { data: [] as SearchResult[], total: 0, page: currentPage, per_page: PER_PAGE, has_more: false };
    }
    throw err;
  }
}



function parseComicChapterAnchors(html: string, slug: string): ChapterInfo[] {
  const chapters: ChapterInfo[] = [];
  const seen = new Set<number>();
  const anchorRe = /<a\s+href="([^"]+)"[^>]*>([\s\S]*?)<\/a>/g;
  for (const cap of matchAll(anchorRe, html)) {
    const href = decodeEntities(cap[1]);
    const segMatch = href.match(/\/chapter\/([^/?#]+)/);
    if (!segMatch) continue;
    const number = chapterNumberOf(normalizeChapterSegment(segMatch[1]));
    if (!number || seen.has(number)) continue;
    seen.add(number);
    const text = stripTags(cap[2]);
    const titleMatch = text.match(/^Chapter\s+[\d.]+\s*(?:-\s*)?([\s\S]*)$/);
    chapters.push({
      number,
      slug: String(number),
      title: titleMatch?.[1]?.trim() || `Chapter ${number}`,
      date: '',
      url: chapterPageUrl('comic', slug, String(number)),
      is_locked: false,
    });
  }
  chapters.sort((a, b) => a.number - b.number);
  return chapters;
}

async function comicMangaInfo(slug: string, userAgent: string): Promise<MangaInfo> {
  const html = await fetchHtml(seriesPageUrl('comic', slug), userAgent);

  const modal = findIsland(html, 'DescriptionModal');
  const chapterList = findIsland(html, 'ChapterListReact');
  const jsonLd = findJsonLd(html, ['ComicSeries', 'Article']) || {};

  const title =
    stripTags(String(modal?.title || '')) ||
    stripTags(String(jsonLd.name || '')) ||
    stripTags(html.match(/<h1[^>]*>([\s\S]*?)<\/h1>/)?.[1] || '') ||
    stripTags(metaContent(html, 'og:title').replace(/\s*\|\s*Asura Scans$/, '')) ||
    slug;

  const altTitle =
    stripTags(String(modal?.alternativeTitles || '')) ||
    stripTags(String(jsonLd.alternateName || '')) ||
    stripTags(html.match(/<p id="alt-titles"[^>]*>([\s\S]*?)<\/p>/)?.[1] || '');

  const description =
    stripTags(String(modal?.description || '')) ||
    stripTags(html.match(/<div id="description-text"[^>]*>([\s\S]*?)<\/div>/)?.[1] || '') ||
    decodeEntities(metaContent(html, 'og:description'));

  const cover =
    absoluteUrl(String(modal?.coverUrl || '')) ||
    absoluteUrl(typeof jsonLd.image === 'string' ? jsonLd.image : jsonLd.image?.url || '') ||
    coverFromHtml(html);

  const author =
    stripTags(String(modal?.author || '')) ||
    stripTags(String(jsonLd.author?.name || ''));

  const artist =
    stripTags(String(modal?.artist || '')) ||
    stripTags(String(jsonLd.illustrator?.name || ''));

  const genres: string[] = Array.isArray(modal?.genres)
    ? modal.genres
        .map((g: any) => (typeof g === 'string' ? g : g?.name || ''))
        .filter((g: string) => Boolean(g))
    : Array.isArray(jsonLd.genre)
      ? jsonLd.genre.map((g: any) => String(g))
      : [];

  let chapters: ChapterInfo[] = [];
  if (chapterList && Array.isArray(chapterList.chapters)) {
    const seen = new Set<number>();
    for (const chapter of chapterList.chapters) {
      const number = Number(chapter?.number) || 0;
      if (!number || seen.has(number)) continue;
      seen.add(number);
      chapters.push({
        number,
        slug: String(number),
        title: chapter?.title ? String(chapter.title) : `Chapter ${number}`,
        date: chapter?.published_at ? String(chapter.published_at).slice(0, 10) : '',
        url: chapterPageUrl('comic', slug, String(number)),
        is_locked: chapter?.free === false,
      });
    }
    chapters.sort((a, b) => a.number - b.number);
  }
  if (chapters.length === 0) {
    chapters = parseComicChapterAnchors(html, slug);
  }

  return {
    id: slug,
    slug,
    title,
    alt_title: altTitle,
    description,
    cover,
    author,
    artist,
    status: modal?.status ? titleCase(String(modal.status)) : 'Unknown',
    type: modal?.type ? titleCase(String(modal.type)) : 'Unknown',
    genres,
    chapters,
  };
}



async function mangaInfo(identifier: string, userAgent: string): Promise<MangaInfo> {
  const parts = parseSeriesId(identifier);
  return comicMangaInfo(parts.slug, userAgent);
}



function parseChapterReaderImages(html: string): string[] {
  const props = findIsland(html, 'ChapterReader');
  if (props && Array.isArray(props.pages)) {
    const images = props.pages
      .map((page: any) => (typeof page === 'string' ? page : page?.url || ''))
      .filter((u: string) => Boolean(u));
    if (images.length > 0) return images;
  }

  
  const images: string[] = [];
  for (const cap of matchAll(/<img[^>]*data-page-index[^>]*>/g, html)) {
    const src = decodeEntities(cap[0].match(/\bsrc="([^"]+)"/)?.[1] || '');
    if (src) images.push(src);
  }
  if (images.length > 0) return images;

  for (const cap of matchAll(/<img[^>]*>/g, html)) {
    const src = decodeEntities(cap[0].match(/\bsrc="([^"]+)"/)?.[1] || '');
    if (src.includes('/asura-images/chapters/') && !images.includes(src)) {
      images.push(src);
    }
  }
  return images;
}

async function getChapterImages(
  id: string,
  userAgent: string,
  chapter: string,
  page = 1,
  perPage = 5,
): Promise<ChapterImages> {
  const parts = parseSeriesId(id);
  const currentPage = normalizePage(page);
  const currentPerPage = normalizePerPage(perPage);
  const empty: ChapterImages = {
    images: [],
    total: 0,
    page: currentPage,
    per_page: currentPerPage,
    has_more: false,
  };

  

  const segment = normalizeChapterSegment(chapter);
  if (!segment || !parts.slug) return empty;

  let allImages: string[] = [];
  try {
    const html = await fetchHtml(
      chapterPageUrl('comic', parts.slug, segment),
      userAgent,
    );
    allImages = parseChapterReaderImages(html);
  } catch (err) {
    if (!isNotFound(err)) throw err;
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
