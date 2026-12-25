import {
  ExtensionClient,
  ExtensionConfig,
  SearchResult,
  MangaInfo,
  ChapterImages,
  ChapterInfo,
} from '@extension-lib';

const SITE_URL = 'https://www.mgeko.cc';
const DEFAULT_UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Safari/537.36';
const PER_PAGE = 20;

const config: ExtensionConfig = {
  id: 'mgeko',
  kind: 'comic',
  name: 'Mgeko',
  version: '1.0.0',
  description: 'Mgeko extension - Read manga, manhwa & manhua from mgeko.cc',
  author: 'wzread',
  icon: './extension_icon.png',
  site: 'mgeko.cc',
};

const client = new ExtensionClient(config);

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
  return await fetchText(url, { userAgent });
}

async function search(query: string, userAgent: string): Promise<{
  data: SearchResult[];
  total: number;
  page: number;
  per_page: number;
  has_more: boolean;
}> {
  const searchUrl = `${SITE_URL}/search/?s=${encodeURIComponent(query)}`;
  const searchHtml = await fetchHtml(searchUrl, userAgent);
  const $ = loadHtml(searchHtml);

  const results: SearchResult[] = [];
  const seen = new Set<string>();

  $('.browse-comics .comic-card').each((_i, el) => {
    const $el = $(el);
    const titleNode = $el.find('.comic-card__title a').first();
    const coverNode = $el.find('.comic-card__cover img').first();
    const linkNode = titleNode.length ? titleNode : $el.find('a').first();

    if (!titleNode.length || !linkNode.length) return;

    const href = linkNode.attr('href') || '';
    const title = htmlText(titleNode);
    const cover = coverNode.length ? imageSrc(coverNode) : '';
    const id = href.replace('/manga/', '').replace('/', '') || '';

    if (!id || seen.has(id)) return;
    seen.add(id);

    const genres: string[] = [];
    $el.find('.genres a').each((_j, g) => {
      const gText = htmlText($(g));
      if (gText) genres.push(gText);
    });

    const statusNode = $el.find('.dot').first();
    let status = 'Ongoing';
    if (statusNode.length) {
      const statusClass = statusNode.attr('class') || '';
      if (statusClass.includes('done')) status = 'Completed';
      else if (statusClass.includes('hiatus')) status = 'Hiatus';
    }

    const typeNode = $el.find('.name').first();
    let type = 'Manga';
    if (typeNode.length) {
      const typeText = htmlText(typeNode);
      if (typeText.includes('Manhwa')) type = 'Manhwa';
      else if (typeText.includes('Manhua')) type = 'Manhua';
    }

    results.push({
      id,
      slug: id,
      title,
      cover,
      status,
      type,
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

async function mangaInfo(identifier: string, userAgent: string): Promise<MangaInfo> {
  const mangaUrl = `${SITE_URL}/manga/${identifier}/`;
  const html = await fetchHtml(mangaUrl, userAgent);
  const $ = loadHtml(html);

  let title = identifier;
  const titleNode = $('h1.novel-title').first();
  if (titleNode.length) {
    title = htmlText(titleNode);
  } else {
    const ogTitle = firstAttr($('meta[property="og:title"]').first(), 'content');
    if (ogTitle) title = ogTitle;
  }

  let cover = '';
  const coverNode = $('figure.cover img.lazy').first();
  if (coverNode.length) {
    cover = coverNode.attr('data-src') || coverNode.attr('src') || '';
  } else {
    const ogImage = firstAttr($('meta[property="og:image"]').first(), 'content');
    if (ogImage) cover = ogImage;
  }

  let description = '';
  const descNode = $('p.description').first();
  if (descNode.length) {
    description = htmlText(descNode);
  } else {
    const metaDesc = firstAttr($('meta[name="description"]').first(), 'content');
    if (metaDesc) description = metaDesc;
  }

  let author = '';
  const authorNode = $('div.author a.property-item').first();
  if (authorNode.length) {
    author = htmlText(authorNode);
  }

  let rating = 0;
  const ratingNode = $('div.rank strong').first();
  if (ratingNode.length) {
    const ratingText = htmlText(ratingNode);
    rating = parseFloat(ratingText) || 0;
  }

  const genres: string[] = [];
  $('categories li a.property-item').each((_i, el) => {
    const gText = htmlText($(el));
    if (gText) genres.push(gText);
  });

  const chapters: ChapterInfo[] = [];
  $('ul.chapter-list li.chapter-list-item').each((_i, el) => {
    const $el = $(el);
    const chapterLink = $el.find('a').first();
    const chapterNumNode = $el.find('.chapter-number').first();

    if (!chapterLink.length) return;

    const href = chapterLink.attr('href') || '';
    const chapterText = chapterNumNode.length ? htmlText(chapterNumNode) : '';
    const chapterMatch = chapterText.match(/(\d+)(?:-eng-li)?/);
    const chapterNum = chapterMatch ? parseInt(chapterMatch[1], 10) : 0;

    if (!chapterNum) return;

    chapters.push({
      number: chapterNum,
      slug: String(chapterNum),
      title: `Chapter ${chapterNum}`,
      date: '',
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
    artist: '',
    status: 'Ongoing',
    type: 'Manga',
    genres,
    chapters,
  };
}

async function getChapterImages(
  id: string,
  userAgent: string,
  chapter: string,
  page = 1,
  perPage = 5
): Promise<ChapterImages> {
  const chapterNum = chapter.replace('chapter-', '').replace('-eng-li', '');
  const chapterUrl = `${SITE_URL}/reader/en/${id}-chapter-${chapterNum}-eng-li/`;

  try {
    const html = await fetchHtml(chapterUrl, userAgent);
    const $ = loadHtml(html);

    const images: string[] = [];
    $('.mgr-page').each((_i, el) => {
      const $el = $(el);
      const src = $el.attr('src') || $el.attr('data-src') || $el.attr('data-lazy-src') || '';
      if (src && !src.includes('bg_transparency') && !src.includes('credits-mgeko')) {
        images.push(src);
      }
    });

    if (images.length === 0) {
      $('#chapter-reader img.mgr-page').each((_i, el) => {
        const $el = $(el);
        const src = $el.attr('src') || $el.attr('data-src') || $el.attr('data-lazy-src') || '';
        if (src && !src.includes('bg_transparency') && !src.includes('credits-mgeko')) {
          images.push(src);
        }
      });
    }

    if (images.length === 0) {
      const allImgs = matchAll(/<img[^>]*class="[^"]*_images[^"]*"[^>]*>/g, html);
      for (const cap of allImgs) {
        const tag = cap[0];
        const url = tag.match(/\bdata-url="([^"]+)"/)?.[1] || tag.match(/\bsrc="([^"]+)"/)?.[1] || '';
        if (url && !url.includes('bg_transparency') && !url.includes('credits-mgeko')) {
          images.push(decodeHtmlEntities(url));
        }
      }
    }

    const total = images.length;
    const currentPage = normalizePage(page);
    const currentPerPage = normalizePerPage(perPage);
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
    console.error(`Error fetching chapter images for ${id} chapter ${chapter}:`, err);
    return {
      images: [],
      total: 0,
      page: normalizePage(page),
      per_page: normalizePerPage(perPage),
      has_more: false,
    };
  }
}

async function getChapters(url: string, userAgent: string): Promise<ChapterInfo[]> {
  const mangaUrl = `${SITE_URL}${url}`;
  const html = await fetchHtml(mangaUrl, userAgent);
  const $ = loadHtml(html);

  const chapters: ChapterInfo[] = [];

  $('ul.chapter-list li.chapter-list-item').each((_i, el) => {
    const $el = $(el);
    const chapterLink = $el.find('a').first();
    const chapterNumNode = $el.find('.chapter-number').first();

    if (!chapterLink.length) return;

    const href = chapterLink.attr('href') || '';
    const chapterText = chapterNumNode.length ? htmlText(chapterNumNode) : '';
    const chapterMatch = chapterText.match(/(\d+)(?:-eng-li)?/);
    const chapterNum = chapterMatch ? parseInt(chapterMatch[1], 10) : 0;

    if (!chapterNum) return;

    const dateNode = $el.find('.chapter-stats').first();
    let date = '';
    if (dateNode.length) {
      date = htmlText(dateNode);
    }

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

client.setSearch(search);
client.setMangaInfo(mangaInfo);
client.setChapterImages(getChapterImages);
client.setGetLatest(async (userAgent: string, page = 1) => {
  let html = '';
  try {
    html = await fetchHtml(`${SITE_URL}/latest-updates/`, userAgent);
  } catch {
    html = await fetchHtml(`${SITE_URL}/`, userAgent);
  }
  const $ = loadHtml(html);
  const results: SearchResult[] = [];
  const seen = new Set<string>();

  $('a.aqua-manga-card__cover-link').each((_i, el) => {
    const $el = $(el);
    const href = $el.attr('href') || '';
    if (!href || seen.has(href)) return;
    seen.add(href);

    const card = $el.closest('.aqua-manga-card');
    const titleNode = card?.find('.aqua-manga-card__title a').first();
    const title = titleNode?.text().trim() || $el.attr('title') || '';
    if (!title) return;

    const cover = imageSrc($el.find('img').first());
    const id = href.replace('/manga/', '').replace('/', '') || '';

    results.push({
      id,
      slug: id,
      title,
      cover,
      status: 'Ongoing',
      type: 'Unknown',
    });
  });

  return {
    data: results,
    total: results.length,
    page: 1,
    per_page: results.length,
    has_more: false,
  };
});

client.setGetPopular(async (userAgent: string, page = 1) => {
  const html = await fetchHtml(`${SITE_URL}/`, userAgent);
  const $ = loadHtml(html);
  const results: SearchResult[] = [];
  const seen = new Set<string>();

  $('.browse-comics .comic-card').each((_i, el) => {
    const $el = $(el);
    const titleNode = $el.find('.comic-card__title a').first();
    const coverNode = $el.find('.comic-card__cover img').first();
    const linkNode = titleNode.length ? titleNode : $el.find('a').first();

    if (!titleNode.length || !linkNode.length) return;

    const href = linkNode.attr('href') || '';
    const title = htmlText(titleNode);
    const cover = coverNode.length ? imageSrc(coverNode) : '';
    const id = href.replace('/manga/', '').replace('/', '') || '';

    if (!id || seen.has(id)) return;
    seen.add(id);

    results.push({
      id,
      slug: id,
      title,
      cover,
      status: 'Ongoing',
      type: 'Manga',
    });
  });

  const currentPage = normalizePage(page);
  const start = (currentPage - 1) * PER_PAGE;
  const pageData = results.slice(start, start + PER_PAGE);

  return {
    data: pageData,
    total: results.length,
    page: currentPage,
    per_page: PER_PAGE,
    has_more: start + pageData.length < results.length,
  };
});

client.setGetFiltered(async (filter: string, userAgent: string, page = 1) => {
  const html = await fetchHtml(`${SITE_URL}/browse-comics/`, userAgent);
  const $ = loadHtml(html);
  const results: SearchResult[] = [];
  const seen = new Set<string>();

  const genre = String(filter || '').trim().toLowerCase();

  $('.browse-comics .comic-card').each((_i, el) => {
    const $el = $(el);
    const titleNode = $el.find('.comic-card__title a').first();
    const coverNode = $el.find('.comic-card__cover img').first();
    const linkNode = titleNode.length ? titleNode : $el.find('a').first();

    if (!titleNode.length || !linkNode.length) return;

    const href = linkNode.attr('href') || '';
    const title = htmlText(titleNode);
    const cover = coverNode.length ? imageSrc(coverNode) : '';
    const id = href.replace('/manga/', '').replace('/', '') || '';

    if (!id || seen.has(id)) return;
    seen.add(id);

    const comicGenres: string[] = [];
    $el.find('.genres a').each((_j, g) => {
      const gText = htmlText($(g)).toLowerCase();
      if (gText) comicGenres.push(gText);
    });

    const hasGenre = comicGenres.some(g => g.includes(genre) || genre.includes(g));

    results.push({
      id,
      slug: id,
      title,
      cover,
      status: 'Ongoing',
      type: 'Manga',
    });
  });

  const currentPage = normalizePage(page);
  const start = (currentPage - 1) * PER_PAGE;
  const pageData = results.slice(start, start + PER_PAGE);

  return {
    data: pageData,
    total: results.length,
    page: currentPage,
    per_page: PER_PAGE,
    has_more: start + pageData.length < results.length,
  };
});

client.setGetPagination(async (userAgent: string, page = 1) => {
  const html = await fetchHtml(`${SITE_URL}/browse-comics/?page=${page}`, userAgent);
  const $ = loadHtml(html);
  const results: SearchResult[] = [];
  const seen = new Set<string>();

  $('.browse-comics .comic-card').each((_i, el) => {
    const $el = $(el);
    const titleNode = $el.find('.comic-card__title a').first();
    const coverNode = $el.find('.comic-card__cover img').first();
    const linkNode = titleNode.length ? titleNode : $el.find('a').first();

    if (!titleNode.length || !linkNode.length) return;

    const href = linkNode.attr('href') || '';
    const title = htmlText(titleNode);
    const cover = coverNode.length ? imageSrc(coverNode) : '';
    const id = href.replace('/manga/', '').replace('/', '') || '';

    if (!id || seen.has(id)) return;
    seen.add(id);

    results.push({
      id,
      slug: id,
      title,
      cover,
      status: 'Ongoing',
      type: 'Manga',
    });
  });

  const currentPage = normalizePage(page);
  const start = (currentPage - 1) * PER_PAGE;
  const pageData = results.slice(start, start + PER_PAGE);

  return {
    data: pageData,
    total: results.length,
    page: currentPage,
    per_page: PER_PAGE,
    has_more: start + pageData.length < results.length,
  };
});

export async function handleCall(method: string, params: any[]): Promise<any> {
  return client.call(method, params);
}

export { client, config };
export default client;

client.startBrowserHost();