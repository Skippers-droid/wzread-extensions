import {
  ExtensionClient,
  ExtensionConfig,
  SearchResult,
  MangaInfo,
  ChapterImages,
  ChapterInfo,
  loadHtml,
  htmlText,
  firstAttr,
  imageSrc,
  absUrl,
  fetchText,
  fetchHtml,
  fetchPost,
  fetchForm,
  decodeHtmlEntities,
  stripTags,
  matchAll,
  dedupe,
  paginate,
} from './index';

const AJAX_URL = '/wp-admin/admin-ajax.php';

async function vinethemeSearch(baseUrl: string, query: string, userAgent: string): Promise<SearchResult[]> {
  const searchUrl = baseUrl + AJAX_URL;
  const fields = {
    action: 'wp-manga-search-manga',
    s: query,
  };

  try {
    const json: any = await fetchForm(searchUrl, fields, { userAgent });
    const results: SearchResult[] = [];

    if (json && json.success && json.data) {
      for (const item of json.data) {
        results.push({
          id: item.slug || item.url?.replace(baseUrl, '').replace(/\\/g, '') || String(item.id),
          slug: item.slug || '',
          title: item.title || '',
          cover: item.thumb || item.cover || '',
          status: item.status || 'Ongoing',
          type: item.type || 'Manga',
        });
      }
    }

    return results;
  } catch (err) {
    console.error(`[Vinetheme] Search error for ${query}:`, err);
    return [];
  }
}

async function vinethemeMangaInfo(baseUrl: string, identifier: string, userAgent: string): Promise<MangaInfo> {
  const mangaUrl = baseUrl + '/manga/' + identifier + '/';
  const html = await fetchHtml(mangaUrl, userAgent);
  const $ = loadHtml(html);

  let title = identifier;
  const titleNode = $('h1.entry-title, h1.entry-title-wp, h1.entry-title.wp-post-title, .post-title h1, .entry-title').first();
  if (titleNode.length) {
    title = htmlText(titleNode);
  } else {
    const ogTitle = firstAttr($('meta[property="og:title"]').first(), 'content');
    if (ogTitle) title = ogTitle;
  }

  let cover = '';
  const coverNode = $('.summary_image img, .poster img, .cover img, .wp-post-image').first();
  if (coverNode.length) {
    cover = imageSrc(coverNode);
  } else {
    const ogImage = firstAttr($('meta[property="og:image"]').first(), 'content');
    if (ogImage) cover = ogImage;
  }

  let description = '';
  const descNode = $('.summary-content .post-content, .entry-content p, .summary-content p, .post-content p, .entry-content').first();
  if (descNode.length) {
    description = htmlText(descNode);
  } else {
    const metaDesc = firstAttr($('meta[name="description"]').first(), 'content');
    if (metaDesc) description = metaDesc;
  }

  let author = '';
  const authorNode = $('.author-content a, .author a, .author a.property-item').first();
  if (authorNode.length) {
    author = htmlText(authorNode);
  }

  let artist = '';
  const artistNode = $('.artist-content a, .artist a, .artist a.property-item').first();
  if (artistNode.length) {
    artist = htmlText(artistNode);
  }

  let status = 'Ongoing';
  const statusNode = $('.post-status .summary-content, .status, .manga-info .status').first();
  if (statusNode.length) {
    const statusText = htmlText(statusNode);
    if (statusText.toLowerCase().includes('completed')) status = 'Completed';
    else if (statusText.toLowerCase().includes('hiatus')) status = 'Hiatus';
    else if (statusText.toLowerCase().includes('cancelled')) status = 'Cancelled';
  }

  let type = 'Manga';
  const typeNode = $('.post-content_item .post-status, .post-content_item .type').first();
  if (typeNode.length) {
    const typeText = htmlText(typeNode);
    if (typeText.toLowerCase().includes('manhwa')) type = 'Manhwa';
    else if (typeText.toLowerCase().includes('manhua')) type = 'Manhua';
    else if (typeText.toLowerCase().includes('manga')) type = 'Manga';
  }

  const genres: string[] = [];
  $('.genres-content a, .genres a, .manga-genres a, .post-content_item .genres a').each((_i, el) => {
    const gText = htmlText($(el));
    if (gText) genres.push(gText);
  });

  const chapters: ChapterInfo[] = [];
  const seen = new Set<number>();
  $('ul.version-chap li, .wp-manga-chapter, .chapter-item').each((_i, el) => {
    const $el = $(el);
    const a = $el.find('a').first();
    const href = a.attr('href') || '';
    const text = $el.text();
    const chapterNumMatch = text.match(/Chapter\s*([\d.]+)/i) || text.match(/Chapter\s*([\d.]+)/i) || text.match(/([\d.]+)/);
    const chapterNum = chapterNumMatch && chapterNumMatch.length > 1 ? parseFloat(chapterNumMatch[1]) : 0;

    if (!chapterNum || seen.has(chapterNum)) return;
    seen.add(chapterNum);

    const dateNode = $el.find('.chapter-release-date, .post-on, .chapter-release-time').first();
    const date = dateNode.length ? htmlText(dateNode) : '';

    chapters.push({
      number: chapterNum,
      slug: String(chapterNum),
      title: `Chapter ${chapterNum}`,
      date,
      url: href,
    });
  });

  chapters.sort((a, b) => b.number - a.number);

  return {
    id: identifier,
    slug: identifier,
    title,
    alt_title: '',
    description,
    cover,
    author,
    artist,
    status,
    type,
    genres,
    chapters,
  };
}

async function vinethemeChapterImages(baseUrl: string, id: string, chapter: string, userAgent: string, page = 1, perPage = 5): Promise<ChapterImages> {
  const chapterNum = chapter.replace('chapter-', '').replace('-eng-li', '');
  const chapterUrl = baseUrl + '/manga/' + id + '/chapter-' + chapterNum + '/';

  try {
    const html = await fetchHtml(chapterUrl, userAgent);
    const $ = loadHtml(html);

    const images: string[] = [];
    $('.reading-content img.wp-manga-chapter-img, .reading-content img, .chapter-content img').each((_i, el) => {
      const $el = $(el);
      const src = imageSrc($el);
      if (src && !src.includes('bg_transparency') && !src.includes('credits') && !src.includes('placeholder')) {
        images.push(src);
      }
    });

    const total = images.length;
    const currentPage = page >= 1 ? Math.floor(page) : 1;
    const currentPerPage = perPage >= 1 ? Math.floor(perPage) : 5;
    const start = (currentPage - 1) * currentPerPage;
    const end = Math.min(start + currentPerPage, total);

    return {
      images: start < total ? images.slice(start, end) : [],
      total,
      page: currentPage,
      per_page: currentPerPage,
      has_more: end < total,
    };
  } catch (err) {
    console.error(`[Vinetheme] Error fetching chapter images for ${id} chapter ${chapter}:`, err);
    return {
      images: [],
      total: 0,
      page: page >= 1 ? Math.floor(page) : 1,
      per_page: perPage >= 1 ? Math.floor(perPage) : 5,
      has_more: false,
    };
  }
}

async function vinethemeGetChapters(baseUrl: string, id: string, userAgent: string): Promise<ChapterInfo[]> {
  const mangaUrl = baseUrl + '/manga/' + id + '/';
  const html = await fetchHtml(mangaUrl, userAgent);
  const $ = loadHtml(html);

  const chapters: ChapterInfo[] = [];
  const seen = new Set<number>();

  $('ul.version-chap li, .wp-manga-chapter, .chapter-item').each((_i, el) => {
    const $el = $(el);
    const a = $el.find('a').first();
    const href = a.attr('href') || '';
    const text = $el.text();
    const chapterNumMatch = text.match(/Chapter\s*([\d.]+)/i) || text.match(/Chapter\s*([\d.]+)/i) || text.match(/([\d.]+)/);
    const chapterNum = chapterNumMatch && chapterNumMatch.length > 1 ? parseFloat(chapterNumMatch[1]) : 0;

    if (!chapterNum || seen.has(chapterNum)) return;
    seen.add(chapterNum);

    const dateNode = $el.find('.chapter-release-date, .post-on, .chapter-release-time').first();
    const date = dateNode.length ? htmlText(dateNode) : '';

    chapters.push({
      number: chapterNum,
      slug: String(chapterNum),
      title: `Chapter ${chapterNum}`,
      date,
      url: href,
    });
  });

  chapters.sort((a, b) => b.number - a.number);
  return chapters;
}

export function createVinethemeExtension(config: ExtensionConfig, baseUrl: string, defaultUA: string) {
  const client = new ExtensionClient(config);

  async function search(query: string, userAgent: string): Promise<{
    data: SearchResult[];
    total: number;
    page: number;
    per_page: number;
    has_more: boolean;
  }> {
    const results = await vinethemeSearch(baseUrl, query, userAgent);
    return {
      data: results,
      total: results.length,
      page: 1,
      per_page: results.length,
      has_more: false,
    };
  }

  async function mangaInfo(identifier: string, userAgent: string): Promise<MangaInfo> {
    return vinethemeMangaInfo(baseUrl, identifier, userAgent);
  }

  async function getChapterImages(
    id: string,
    userAgent: string,
    chapter: string,
    page = 1,
    perPage = 5
  ): Promise<ChapterImages> {
    return vinethemeChapterImages(baseUrl, id, chapter, userAgent, page, perPage);
  }

  async function getChapters(url: string, userAgent: string): Promise<ChapterInfo[]> {
    const id = url.replace(baseUrl, '').replace('/manga/', '').replace(/\\/g, '');
    return vinethemeGetChapters(baseUrl, id, userAgent);
  }

  async function getLatest(userAgent: string, page = 1): Promise<{
    data: SearchResult[];
    total: number;
    page: number;
    per_page: number;
    has_more: boolean;
  }> {
    const html = await fetchHtml(baseUrl + '/manga/', userAgent);
    const $ = loadHtml(html);
    const results: SearchResult[] = [];
    const seen = new Set<string>();

    $('.page-item-detail, .c-blog-post').each((_i, el) => {
      const $el = $(el);
      const a = $el.find('a').first();
      const href = a.attr('href') || '';
      if (!href || seen.has(href)) return;
      seen.add(href);

      const title = $el.find('.post-title a, .post-title h1, .post-title').first();
      const titleText = title.length ? htmlText(title) : htmlText(a);

      const coverNode = $el.find('img').first();
      const cover = imageSrc(coverNode);

      const chapterId = href.replace(baseUrl, '').replace('/manga/', '').replace(/\\/g, '');
      if (!chapterId || !titleText) return;

      results.push({
        id: chapterId,
        slug: chapterId,
        title: titleText,
        cover,
        status: 'Ongoing',
        type: 'Manga',
      });
    });

    return {
      data: results,
      total: results.length,
      page: 1,
      per_page: results.length,
      has_more: false,
    };
  }

  async function getPopular(userAgent: string, page = 1): Promise<{
    data: SearchResult[];
    total: number;
    page: number;
    per_page: number;
    has_more: boolean;
  }> {
    return getLatest(userAgent, page);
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
    return getLatest(userAgent, page);
  }

  client.setSearch(search);
  client.setMangaInfo(mangaInfo);
  client.setChapterImages(getChapterImages);
  client.setGetLatest(getLatest);
  client.setGetPopular(getPopular);
  client.setGetFiltered(getFiltered);
  client.setGetPagination(getPagination);

  return client;
}

export { vinethemeSearch, vinethemeMangaInfo, vinethemeChapterImages, vinethemeGetChapters };
