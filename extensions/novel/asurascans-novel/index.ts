import {
  ExtensionClient,
  ExtensionConfig,
  SearchResult,
  MangaInfo,
  NovelInfo,
  NovelChapterContent,
  ChapterInfo,
} from '../../../extension-lib/index';
import fetch from 'node-fetch';












const SITE_URL = 'https://asurascans.com';
const API_URL = 'https://api.asurascans.com/api';
const DEFAULT_UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Safari/537.36';
const PER_PAGE = 20;

const config: ExtensionConfig = {
  id: 'asurascans-novel',
  kind: 'novel',
  name: 'Asura Scans (Novel)',
  version: '2.0.0',
  description: 'Asura Scans (Novel) extension - Read novels from Asura Scans',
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

function toNovelResult(item: any): SearchResult {
  const slug = slugOfItem(item);
  return {
    id: encodeSeriesId({ kind: 'novel', slug }),
    slug: encodeSeriesId({ kind: 'novel', slug }),
    title: item?.title || slug,
    cover: absoluteUrl(item?.cover_url || item?.cover || ''),
    status: titleCase(item?.status || ''),
    type: 'Novel',
    kind: 'novel',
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
  const novelProps =
    findIsland(html, 'TrendingSection', (p) => String(p.title || '').toLowerCase().includes('novel')) ||
    findIsland(html, 'TrendingSection', (p) =>
      Array.isArray(p.items) && String(p.items[0]?.public_url || '').startsWith('/novels/'),
    );
  const novelItems = Array.isArray(novelProps?.items) ? novelProps.items.map(toNovelResult) : [];
  if (novelItems.length > 0) return paginate(deduplicateResults(novelItems), currentPage, PER_PAGE);
  return fetchNovelSeriesPage(userAgent, '', currentPage);
}

async function getLatest(userAgent: string, page = 1) {
  const currentPage = normalizePage(page);
  return fetchNovelSeriesPage(userAgent, '', currentPage);
}

async function getPagination(userAgent: string, page = 1) {
  const currentPage = normalizePage(page);
  try {
    const novelsHtml = await fetchHtml(`${SITE_URL}/novels`, userAgent);
    const sidebar = findIsland(novelsHtml, 'PopularSidebar');
    const novelItems = Array.isArray(sidebar?.items) ? sidebar.items.map(toNovelResult) : [];
    if (novelItems.length > 0) return paginate(deduplicateResults(novelItems), currentPage, PER_PAGE);
  } catch {
  }
  return fetchNovelSeriesPage(userAgent, '', currentPage);
}



async function fetchNovelSeriesPage(userAgent: string, search: string, page: number) {
  const params = new URLSearchParams({
    sort: 'update',
    limit: String(PER_PAGE),
    offset: String((page - 1) * PER_PAGE),
  });
  if (search) params.set('search', search);
  const url = `${API_URL}/novel-series?${params.toString()}`;
  const data: any = await fetchJson(url, userAgent);
  const items = Array.isArray(data?.data) ? data.data.map(toNovelResult) : [];
  const total = typeof data?.meta?.total === 'number' ? data.meta.total : items.length;
  return {
    data: deduplicateResults(items),
    total,
    page,
    per_page: PER_PAGE,
    has_more: (page - 1) * PER_PAGE + items.length < total,
  };
}

async function searchNovels(query: string, userAgent: string) {
  return fetchNovelSeriesPage(userAgent, query, 1);
}

async function search(query: string, userAgent: string) {
  return searchNovels(query, userAgent);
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
  
  
  const url = `${SITE_URL}/browse/novels?genres=${encodeURIComponent(genre)}`;
  try {
    const html = await fetchHtml(url, userAgent);
    return paginate(
      deduplicateResults(parseGenericCards(html, 'novel')),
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



function parseNovelChapterAnchors(html: string, slug: string): ChapterInfo[] {
  const chapters: ChapterInfo[] = [];
  const seen = new Set<number>();
  const anchorRe = /<a\s+href="([^"]+)"[^>]*>([\s\S]*?)<\/a>/g;
  for (const cap of matchAll(anchorRe, html)) {
    const href = decodeEntities(cap[1]);
    if (!href.startsWith('/novels/')) continue;
    const segMatch = href.match(/\/chapter\/([^/?#]+)/);
    if (!segMatch) continue;
    const number = chapterNumberOf(normalizeChapterSegment(segMatch[1]));
    if (seen.has(number)) continue;
    seen.add(number);
    const text = stripTags(cap[2]);
    const titleMatch = text.match(/^Chapter\s+[\d.]+\s*(?:-\s*)?([\s\S]*)$/);
    chapters.push({
      number,
      slug: String(number),
      title: titleMatch?.[1]?.trim() || `Chapter ${number}`,
      date: '',
      url: chapterPageUrl('novel', slug, String(number)),
    });
  }
  chapters.sort((a, b) => a.number - b.number);
  return chapters;
}

async function novelMangaInfo(slug: string, userAgent: string): Promise<NovelInfo> {
  const html = await fetchHtml(seriesPageUrl('novel', slug), userAgent);
  const id = encodeSeriesId({ kind: 'novel', slug });

  const title =
    stripTags(html.match(/<h1[^>]*>([\s\S]*?)<\/h1>/)?.[1] || '') ||
    stripTags(metaContent(html, 'og:title').replace(/\s*-\s*Asura Scans$/, '')) ||
    slug;

  const altTitle = stripTags(
    html.match(/<p id="alt-titles"[^>]*>([\s\S]*?)<\/p>/)?.[1] || '',
  );

  const description =
    stripTags(html.match(/<div id="description-text"[^>]*>([\s\S]*?)<\/div>/)?.[1] || '') ||
    stripTags(
      html.match(/<div id="mobile-description-text"[^>]*>([\s\S]*?)<\/div>/)?.[1] || '',
    ) ||
    decodeEntities(metaContent(html, 'description'));

  const cover = coverFromHtml(html);

  const authorMatch = html.match(
    /<a\s+href="\/browse\/novels\?author=([^"]+)"[^>]*>([\s\S]*?)<\/a>/,
  );
  const author =
    stripTags(authorMatch?.[2] || '') || decodeEntities(authorMatch?.[1] || '');

  
  let status = 'Unknown';
  const statusLabelIndex = html.indexOf('>Status<');
  if (statusLabelIndex !== -1) {
    const after = html.slice(statusLabelIndex);
    const value = stripTags(after.match(/<span[^>]*>([^<]{1,40})<\/span>/)?.[1] || '');
    if (value) status = titleCase(value);
  }

  const genres: string[] = [];
  const seenGenres = new Set<string>();
  const genreRe = /<a\s+href="\/browse\/novels\?genres=[^"]+"[^>]*>([\s\S]*?)<\/a>/g;
  for (const cap of matchAll(genreRe, html)) {
    const genre = stripTags(cap[1]);
    if (genre && !seenGenres.has(genre)) {
      seenGenres.add(genre);
      genres.push(genre);
    }
  }

  let chapters: ChapterInfo[] = [];
  const chapterList = findIsland(html, 'NovelChapterList');
  if (chapterList && Array.isArray(chapterList.chapters)) {
    const seen = new Set<number>();
    for (const chapter of chapterList.chapters) {
      const number = Number(chapter?.number) || 0;
      if (seen.has(number)) continue;
      seen.add(number);
      chapters.push({
        number,
        slug: String(number),
        title: chapter?.title ? String(chapter.title) : `Chapter ${number}`,
        date: chapter?.date ? String(chapter.date) : '',
        url: chapterPageUrl('novel', slug, String(number)),
        is_locked: chapter?.free === false,
      });
    }
    chapters.sort((a, b) => a.number - b.number);
  }
  if (chapters.length === 0) {
    chapters = parseNovelChapterAnchors(html, slug);
  }

  return {
    id,
    slug: id,
    title,
    alt_title: altTitle,
    description,
    cover,
    author,
    artist: '',
    status,
    type: 'Novel',
    genres,
    chapters,
  };
}

async function mangaInfo(identifier: string, userAgent: string): Promise<MangaInfo> {
  const parts = parseSeriesId(identifier);
  return novelMangaInfo(parts.slug, userAgent);
}

async function novelInfo(identifier: string, userAgent: string): Promise<NovelInfo> {
  const parts = parseSeriesId(identifier);
  return novelMangaInfo(parts.slug, userAgent);
}



function paragraphsFromChunks(chunks: any): string[] {
  const paragraphs: string[] = [];
  const items = Array.isArray(chunks) ? chunks : [chunks];
  for (const chunk of items) {
    const text = String(chunk ?? '');
    const blocks = matchAll(/<p[^>]*>([\s\S]*?)<\/p>/g, text);
    if (blocks.length > 0) {
      for (const block of blocks) {
        const para = stripTags(block[1]);
        if (para && !/^=+$/.test(para)) paragraphs.push(para);
      }
    } else {
      const para = stripTags(text);
      if (para && !/^=+$/.test(para)) paragraphs.push(para);
    }
  }
  return paragraphs;
}

async function getNovelChapter(
  id: string,
  userAgent: string,
  chapter: string,
): Promise<NovelChapterContent> {
  const parts = parseSeriesId(id);
  const segment = normalizeChapterSegment(chapter);
  const number = chapterNumberOf(segment);
  const empty: NovelChapterContent = {
    slug: segment ? String(number || segment) : '',
    number,
    title: segment ? `Chapter ${segment}` : '',
    text: '',
    is_locked: false,
  };
  if (!segment || !parts.slug) return empty;

  let html: string;
  try {
    html = await fetchHtml(chapterPageUrl('novel', parts.slug, segment), userAgent);
  } catch (err) {
    if (isNotFound(err)) return empty;
    throw err;
  }

  const props = findIsland(html, 'NovelReader');
  const isLocked = props?.isLocked === true;
  const title =
    stripTags(String(props?.chapterTitle || '')) || `Chapter ${number || segment}`;

  if (isLocked) {
    return { slug: String(number || segment), number, title, text: '', is_locked: true };
  }

  let paragraphs = paragraphsFromChunks(props?.paragraphs);
  if (paragraphs.length === 0) {
    
    for (const cap of matchAll(/<p[^>]*data-para="\d+"[^>]*>([\s\S]*?)<\/p>/g, html)) {
      const para = stripTags(cap[1]);
      if (para && !/^=+$/.test(para)) paragraphs.push(para);
    }
  }

  return {
    slug: String(number || segment),
    number,
    title,
    text: paragraphs.join('\n\n'),
    is_locked: false,
  };
}

client.setSearch(search);
client.setGetPopular(getPopular);
client.setGetLatest(getLatest);
client.setGetPagination(getPagination);
client.setGetFiltered(getFiltered);
client.setMangaInfo(mangaInfo);
client.setNovelInfo(novelInfo);
client.setNovelChapter(getNovelChapter);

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
