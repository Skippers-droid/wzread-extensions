import {
  ExtensionClient,
  ExtensionConfig,
  SearchResult,
  NovelInfo,
  NovelChapterContent,
  ChapterInfo,
  loadHtml,
  htmlText,
  firstAttr,
  imageSrc,
  fetchHtml,
  stripTags,
  isNotFound,
} from '@extension-lib';

const SITE_URL = 'https://noveltoon.mobi';
const DEFAULT_UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Safari/537.36';
const PER_PAGE = 20;

const config: ExtensionConfig = {
  id: 'noveltoon',
  kind: 'novel',
  name: 'NovelToon',
  version: '1.0.0',
  description: 'NovelToon extension - Read novels from noveltoon.mobi',
  author: 'wzread',
  icon: './extension_icon.png',
  site: 'noveltoon.mobi',
};

const client = new ExtensionClient(config);

function normalizePage(page: any): number {
  if (typeof page === 'string' && page.includes('Mozilla/')) return 1;
  const parsed = parseInt(String(page), 10);
  return isNaN(parsed) || parsed < 1 ? 1 : parsed;
}

function parseContentId(url: string): string | null {
  const m = String(url).match(/[?&]content_id=(\d+)/);
  return m ? m[1] : null;
}

function parseSlugFromUrl(url: string): string | null {
  const m = String(url).match(/\/en\/([^/?#]+)\?/);
  return m ? m[1] : null;
}

function makeId(contentId: string, slug: string): string {
  return `${contentId}|${slug}`;
}

function parseId(identifier: string): { contentId: string; slug: string } {
  const parts = String(identifier).split('|');
  return { contentId: parts[0] || '', slug: parts[1] || '' };
}

function parseNovelCards($: any, baseUrl: string): SearchResult[] {
  const results: SearchResult[] = [];
  const seen = new Set<string>();

  const addCard = ($el: any) => {
    const a = $el.find('a').first();
    const href = a.attr('href') || '';
    const contentId = parseContentId(href);
    const slug = parseSlugFromUrl(href);
    if (!contentId || !slug) return;

    const id = makeId(contentId, slug);
    if (seen.has(id)) return;
    seen.add(id);

    let title = stripTags($el.find('.genre-item-title, .content-title span').first().text()) || slug;
    if (!title) title = slug;

    const cover = imageSrc(
      $el.find('.genre-item-image img, .like-item-image img').first()
    );

    const labels: string[] = [];
    $el.find('.genre-item-label span, .content-label .label-item span').each((_i: number, le: any) => {
      const t = stripTags($(le).text());
      if (t) labels.push(t);
    });

    results.push({
      id,
      slug: id,
      title,
      cover,
      status: 'Ongoing',
      type: 'Novel',
      kind: 'novel',
      genres: labels,
    });
  };

  $('.genre-item-box').each((_i: number, el: any) => addCard($(el)));
  if (results.length === 0) {
    $('.like-content-item').each((_i: number, el: any) => addCard($(el)));
  }

  return results;
}

async function search(query: string, userAgent: string): Promise<{
  data: SearchResult[];
  total: number;
  page: number;
  per_page: number;
  has_more: boolean;
}> {
  const searchUrl = `${SITE_URL}/en/search?word=${encodeURIComponent(query)}`;
  try {
    const html = await fetchHtml(searchUrl, userAgent);
    const $ = loadHtml(html);
    const results = parseNovelCards($, SITE_URL);
    return {
      data: results,
      total: results.length,
      page: 1,
      per_page: results.length,
      has_more: false,
    };
  } catch (err) {
    console.error(`[NovelToon] Search error for ${query}:`, err);
    return { data: [], total: 0, page: 1, per_page: 0, has_more: false };
  }
}

async function mangaInfo(identifier: string, userAgent: string): Promise<NovelInfo> {
  const { contentId, slug } = parseId(identifier);
  const detailUrl = slug
    ? `${SITE_URL}/en/${slug}?content_id=${contentId}`
    : `${SITE_URL}/en/?content_id=${contentId}`;

  const html = await fetchHtml(detailUrl, userAgent);
  const $ = loadHtml(html);

  let title = stripTags($('.detail-title h1').first().text());
  if (!title) {
    title = firstAttr($('meta[property="og:title"]').first(), 'content') || slug;
  }

  let author = '';
  const authorNode = $('.detail-author.web-author, .detail-author.app-author').first();
  if (authorNode.length) {
    author = stripTags(authorNode.text()).replace(/^Author Name:\s*/i, '');
  }

  let cover = '';
  const ogImage = firstAttr($('meta[property="og:image"]').first(), 'content');
  if (ogImage) cover = ogImage;
  if (!cover) {
    cover = imageSrc($('.detail-top-right img, .detail-top img').first());
  }

  let description = '';
  const descNode = $('.detail-desc-info').first();
  if (descNode.length) {
    description = stripTags(descNode.html() || descNode.text());
  } else {
    description = firstAttr($('meta[name="description"]').first(), 'content') || '';
  }

  let status = 'Ongoing';

  const genres: string[] = [];
  const seenGenres = new Set<string>();
  $('.detail-tag-item a span').each((_i: number, el: any) => {
    const g = stripTags($(el).text());
    if (g && !seenGenres.has(g)) {
      seenGenres.add(g);
      genres.push(g);
    }
  });

  const chapters: ChapterInfo[] = [];
  const seenChapters = new Set<number>();
  $('.episodes-item').each((_i: number, el: any) => {
    const $el = $(el);
    const a = $el.closest('a');
    const href = a.attr('href') || '';
    const numText = stripTags($el.find('.episode-item-num').text());
    const number = parseFloat(numText) || 0;
    if (!number || seenChapters.has(number)) return;
    seenChapters.add(number);

    const titleNode = $el.find('.episode-item-title').first();
    const chapterTitle = stripTags(titleNode.text()) || `Chapter ${number}`;

    const epMatch = href.match(/\/watch\/(\d+)\/(\d+)/);
    const epId = epMatch ? epMatch[2] : String(number);

    chapters.push({
      number,
      slug: epId,
      title: chapterTitle,
      date: '',
      url: href,
    });
  });

  chapters.sort((a, b) => a.number - b.number);

  return {
    id: makeId(contentId, slug),
    slug: makeId(contentId, slug),
    title,
    alt_title: '',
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

async function novelInfo(identifier: string, userAgent: string): Promise<NovelInfo> {
  return mangaInfo(identifier, userAgent);
}

async function novelChapter(
  id: string,
  userAgent: string,
  chapter: string
): Promise<NovelChapterContent> {
  const { contentId } = parseId(id);
  const episodeId = chapter;
  const url = `${SITE_URL}/en/watch/${contentId}/${episodeId}`;

  try {
    const html = await fetchHtml(url, userAgent);
    const $ = loadHtml(html);

    const title =
      stripTags($('.watch-chapter-title').first().text()) || `Chapter ${episodeId}`;

    const paragraphs: string[] = [];
    $('.watch-page-fiction-content').each((_i: number, el: any) => {
      const pText = stripTags($(el).text());
      if (pText && !/^=+$/.test(pText)) paragraphs.push(pText);
    });

    const text = paragraphs.join('\n\n');

    const isLocked = $('.lock-icon').length > 0 || $('.lock-episodes').length > 0;

    return {
      slug: episodeId,
      number: parseFloat(episodeId) || 0,
      title,
      text,
      is_locked: isLocked,
    };
  } catch (err) {
    if (isNotFound(err)) {
      return { slug: episodeId, number: 0, title: '', text: '', is_locked: false };
    }
    throw err;
  }
}

async function getLatest(userAgent: string, page = 1): Promise<{
  data: SearchResult[];
  total: number;
  page: number;
  per_page: number;
  has_more: boolean;
}> {
  const currentPage = normalizePage(page);
  const url = currentPage <= 1 ? SITE_URL : `${SITE_URL}/page/${currentPage}/`;
  try {
    const html = await fetchHtml(url, userAgent);
    const $ = loadHtml(html);
    const results = parseNovelCards($, SITE_URL);
    return {
      data: results,
      total: results.length,
      page: currentPage,
      per_page: results.length,
      has_more: false,
    };
  } catch (err) {
    console.error(`[NovelToon] Latest error page ${currentPage}:`, err);
    return { data: [], total: 0, page: currentPage, per_page: 0, has_more: false };
  }
}

async function getPopular(userAgent: string, page = 1): Promise<{
  data: SearchResult[];
  total: number;
  page: number;
  per_page: number;
  has_more: boolean;
}> {
  const currentPage = normalizePage(page);
  const url = currentPage <= 1 ? `${SITE_URL}/en/genre/novel` : `${SITE_URL}/en/genre/novel?page=${currentPage}`;
  try {
    const html = await fetchHtml(url, userAgent);
    const $ = loadHtml(html);
    const results = parseNovelCards($, SITE_URL);
    return {
      data: results,
      total: results.length,
      page: currentPage,
      per_page: results.length,
      has_more: false,
    };
  } catch (err) {
    console.error(`[NovelToon] Popular error page ${currentPage}:`, err);
    return { data: [], total: 0, page: currentPage, per_page: 0, has_more: false };
  }
}

async function getFiltered(filter: string, userAgent: string, page = 1): Promise<{
  data: SearchResult[];
  total: number;
  page: number;
  per_page: number;
  has_more: boolean;
}> {
  return search(filter, userAgent);
}

async function getPagination(userAgent: string, page = 1): Promise<{
  data: SearchResult[];
  total: number;
  page: number;
  per_page: number;
  has_more: boolean;
}> {
  return getPopular(userAgent, page);
}

client.setSearch(search);
client.setGetPopular(getPopular);
client.setGetLatest(getLatest);
client.setGetPagination(getPagination);
client.setGetFiltered(getFiltered);
client.setMangaInfo(mangaInfo);
client.setNovelInfo(novelInfo);
client.setNovelChapter(novelChapter);

export async function handleCall(method: string, params: any[]): Promise<any> {
  return client.call(method, params);
}

export { client, config };
export default client;

client.startBrowserHost();
