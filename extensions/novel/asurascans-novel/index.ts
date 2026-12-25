import {
  ExtensionClient,
  ExtensionConfig,
  SearchResult,
  MangaInfo,
  NovelInfo,
  NovelChapterContent,
  ChapterInfo,
} from '@extension-lib';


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
  site: 'asurascans.com',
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

function stripUrlToken(segment: string): string {
  return String(segment || '').replace(/-[0-9a-f]{8}$/i, '');
}

function absoluteUrl(url: string): string {
  const u = decodeHtmlEntities(String(url || '').trim());
  if (!u) return '';
  if (u.startsWith('//')) return `https:${u}`;
  if (u.startsWith('/')) return `${SITE_URL}${u}`;
  if (!/^[a-z][a-z0-9+.-]*:/i.test(u)) return `${SITE_URL}/${u}`;
  return u;
}

function coverFromHtml(html: string): string {
  const $ = loadHtml(html);
  const og = absUrl(firstAttr($('meta[property="og:image"]').first(), 'content') || '', SITE_URL);
  if (og) return og;
  const twitter = absUrl(firstAttr($('meta[name="twitter:image"]').first(), 'content') || '', SITE_URL);
  if (twitter) return twitter;
  const img = $('img[src*="asura-images/covers/"]').first();
  if (img.length) {
    return absoluteUrl(decodeHtmlEntities(imageSrc(img)).replace(/-(?:160|400)\.(webp|jpg|png)$/i, '.$1'));
  }
  return '';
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
      const rawProps = JSON.parse(decodeHtmlEntities(propsAttr));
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

function dedupe(results: SearchResult[]): SearchResult[] {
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
  const $ = loadHtml(html);
  const results: SearchResult[] = [];
  const seen = new Set<string>();
  const prefix = kind === 'novel' ? '/novels/' : '/comics/';

  $('a[href]').each((_i, el) => {
    const a = $(el);
    const href = decodeHtmlEntities(a.attr('href') || '').replace(SITE_URL, '');
    if (!href.startsWith(prefix)) return;
    const segment = href.slice(prefix.length).split(/[/?#]+/)[0];
    if (!segment || segment === 'chapter') return;
    const slug = stripUrlToken(segment);
    if (!slug) return;

    const id = encodeSeriesId({ kind, slug });
    if (seen.has(id)) return;

    const img = a.find('img').first();
    const altTitle = stripTags(img.attr('alt') || '');
    const spanTitle = stripTags(a.find('span.truncate, span.line-clamp-2').first().text());
    const title = altTitle || spanTitle;
    if (!title) return;
    seen.add(id);

    let cover = decodeHtmlEntities(imageSrc(img));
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
  });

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
  if (novelItems.length > 0) return paginate(dedupe(novelItems), currentPage, PER_PAGE);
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
    if (novelItems.length > 0) return paginate(dedupe(novelItems), currentPage, PER_PAGE);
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
    data: dedupe(items),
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
      dedupe(parseGenericCards(html, 'novel')),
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
  const $ = loadHtml(html);
  const chapters: ChapterInfo[] = [];
  const seen = new Set<number>();

  $('a[href*="/chapter/"]').each((_i, el) => {
    const a = $(el);
    const href = decodeHtmlEntities(a.attr('href') || '');
    if (!href.startsWith('/novels/')) return;
    const segMatch = href.match(/\/chapter\/([^/?#]+)/);
    if (!segMatch) return;
    const number = chapterNumberOf(normalizeChapterSegment(segMatch[1]));
    if (!number || seen.has(number)) return;
    seen.add(number);
    const text = stripTags(a.text());
    const titleMatch = text.match(/^Chapter\s+[\d.]+\s*(?:-\s*)?([\s\S]*)$/);
    chapters.push({
      number,
      slug: String(number),
      title: titleMatch?.[1]?.trim() || `Chapter ${number}`,
      date: '',
      url: chapterPageUrl('novel', slug, String(number)),
    });
  });

  chapters.sort((a, b) => a.number - b.number);
  return chapters;
}

async function novelMangaInfo(slug: string, userAgent: string): Promise<NovelInfo> {
  const html = await fetchHtml(seriesPageUrl('novel', slug), userAgent);
  const $ = loadHtml(html);
  const id = encodeSeriesId({ kind: 'novel', slug });

  const title =
    stripTags($('h1').first().text()) ||
    stripTags(decodeHtmlEntities(firstAttr($('meta[property="og:title"]').first(), 'content') || '').replace(/\s*-\s*Asura Scans$/, '')) ||
    slug;

  const altTitle = stripTags($('#alt-titles').first().text());

  const description =
    stripTags($('#description-text').first().text()) ||
    stripTags($('#mobile-description-text').first().text()) ||
    decodeHtmlEntities(firstAttr($('meta[name="description"]').first(), 'content') || '');

  const cover = coverFromHtml(html);

  const authorLink = $('a[href*="/browse/novels?author="]').first();
  const author =
    stripTags(authorLink.text()) || decodeHtmlEntities(authorLink.attr('href')?.match(/author=([^"]+)/)?.[1] || '');

  let status = 'Unknown';
  const statusLabel = $(':contains("Status")').first();
  if (statusLabel.length) {
    const value = stripTags(statusLabel.next('span').first().text()) || stripTags(statusLabel.parent().find('span').first().text());
    if (value) status = titleCase(value);
  }

  const genres: string[] = [];
  const seenGenres = new Set<string>();
  $('a[href*="/browse/novels?genres="]').each((_i, el) => {
    const genre = stripTags($(el).text());
    if (genre && !seenGenres.has(genre)) {
      seenGenres.add(genre);
      genres.push(genre);
    }
  });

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
    const $ = loadHtml(text);
    const ps = $('p');
    if (ps.length > 0) {
      ps.each((_i, el) => {
        const para = stripTags($(el).text());
        if (para && !/^=+$/.test(para)) paragraphs.push(para);
      });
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
    const $ = loadHtml(html);
    $('p[data-para]').each((_i, el) => {
      const para = stripTags($(el).text());
      if (para && !/^=+$/.test(para)) paragraphs.push(para);
    });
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

client.startBrowserHost();
