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
  fetchHtml,
  fetchForm,
} from '@extension-lib';

const SITE_URL = 'https://toonily.com';
const AJAX_URL = SITE_URL + '/wp-admin/admin-ajax.php';
const DEFAULT_UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Safari/537.36';

const config: ExtensionConfig = {
  id: 'toonily',
  kind: 'comic',
  name: 'Toonily',
  version: '1.0.0',
  description: 'Toonily extension - Read manhwa, manga & webtoons from toonily.com',
  author: 'wzread',
  icon: './extension_icon.png',
  site: 'toonily.com',
};

const client = new ExtensionClient(config);

async function search(query: string, userAgent: string): Promise<{
  data: SearchResult[];
  total: number;
  page: number;
  per_page: number;
  has_more: boolean;
}> {
  const fields = {
    action: 'wp-manga-search-manga',
    title: query,
  };

  try {
    const json: any = await fetchForm(AJAX_URL, fields, { userAgent });
    const results: SearchResult[] = [];

    if (json && json.success && json.data) {
      for (const item of json.data) {
        results.push({
          id: item.slug || item.url?.replace(SITE_URL, '').replace(/\//g, '') || String(item.id),
          slug: item.slug || '',
          title: item.title || '',
          cover: item.thumb || item.cover || '',
          status: item.status || 'Ongoing',
          type: item.type || 'Manhwa',
        });
      }
    }

    return {
      data: results,
      total: results.length,
      page: 1,
      per_page: results.length,
      has_more: false,
    };
  } catch (err) {
    console.error(`[Toonily] Search error for ${query}:`, err);
    return { data: [], total: 0, page: 1, per_page: 0, has_more: false };
  }
}

async function mangaInfo(identifier: string, userAgent: string): Promise<MangaInfo> {
  const mangaUrl = SITE_URL + '/serie/' + identifier + '/';
  const html = await fetchHtml(mangaUrl, userAgent);
  const $ = loadHtml(html);

  let title = identifier;
  const titleNode = $('.post-title h1, h1.entry-title, .entry-title').first();
  if (titleNode.length) {
    title = htmlText(titleNode);
  } else {
    const ogTitle = firstAttr($('meta[property="og:title"]').first(), 'content');
    if (ogTitle) title = ogTitle;
  }

  let cover = '';
  const coverNode = $('.summary_image img, .poster img, .wp-post-image').first();
  if (coverNode.length) {
    cover = imageSrc(coverNode);
  } else {
    const ogImage = firstAttr($('meta[property="og:image"]').first(), 'content');
    if (ogImage) cover = ogImage;
  }

  let description = '';
  const descNode = $('.post-content, .summary__content, .entry-content').first();
  if (descNode.length) {
    description = htmlText(descNode);
  } else {
    const metaDesc = firstAttr($('meta[name="description"]').first(), 'content');
    if (metaDesc) description = metaDesc;
  }

  let author = '';
  const authorNode = $('.author-content a, .author a').first();
  if (authorNode.length) {
    author = htmlText(authorNode);
  }

  let artist = '';
  const artistNode = $('.artist-content a').first();
  if (artistNode.length) {
    artist = htmlText(artistNode);
  }

  let status = 'Ongoing';
  $('.post-content_item').each((_i, el) => {
    const $el = $(el);
    const heading = $el.find('.summary-heading h5').first();
    if (heading.length && htmlText(heading).toLowerCase() === 'status') {
      const statusText = htmlText($el.find('.summary-content').first());
      if (statusText.toLowerCase().includes('completed')) status = 'Completed';
      else if (statusText.toLowerCase().includes('hiatus')) status = 'Hiatus';
      else if (statusText.toLowerCase().includes('cancelled')) status = 'Cancelled';
      else if (statusText.toLowerCase().includes('axed')) status = 'Cancelled';
    }
  });

  let type = 'Manhwa';

  const genres: string[] = [];
  $('.genres-content a, .genres a').each((_i, el) => {
    const gText = htmlText($(el));
    if (gText) genres.push(gText);
  });

  const chapters: ChapterInfo[] = [];
  const seen = new Set<number>();
  $('ul.version-chap li.wp-manga-chapter, .wp-manga-chapter').each((_i, el) => {
    const $el = $(el);
    const a = $el.find('a').first();
    const href = a.attr('href') || '';
    const text = $el.text();
    const chapterNumMatch = text.match(/Chapter\s*([\d.]+)/i) || text.match(/([\d.]+)/);
    const chapterNum = chapterNumMatch ? parseFloat(chapterNumMatch[1]) : 0;

    if (!chapterNum || seen.has(chapterNum)) return;
    seen.add(chapterNum);

    const dateNode = $el.find('.chapter-release-date, i').first();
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

async function getChapterImages(
  id: string,
  userAgent: string,
  chapter: string,
  page = 1,
  perPage = 5
): Promise<ChapterImages> {
  const chapterNum = chapter.replace('chapter-', '');
  const chapterUrl = SITE_URL + '/serie/' + id + '/chapter-' + chapterNum + '/';

  try {
    const html = await fetchHtml(chapterUrl, userAgent);
    const $ = loadHtml(html);

    const images: string[] = [];
    $('.reading-content img.wp-manga-chapter-img, .entry-content img.wp-manga-chapter-img').each(
      (_i, el) => {
        const $el = $(el);
        const src = imageSrc($el);
        if (src && !src.includes('999.png') && !src.includes('bg_transparency') && !src.includes('placeholder')) {
          images.push(src);
        }
      }
    );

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
    console.error(`[Toonily] Error fetching chapter images for ${id} chapter ${chapter}:`, err);
    return {
      images: [],
      total: 0,
      page: page >= 1 ? Math.floor(page) : 1,
      per_page: perPage >= 1 ? Math.floor(perPage) : 5,
      has_more: false,
    };
  }
}

async function getLatest(userAgent: string, page = 1): Promise<{
  data: SearchResult[];
  total: number;
  page: number;
  per_page: number;
  has_more: boolean;
}> {
  const latestUrl = page > 1 ? SITE_URL + '/page/' + page + '/' : SITE_URL + '/';
  const html = await fetchHtml(latestUrl, userAgent);
  const $ = loadHtml(html);
  const results: SearchResult[] = [];
  const seen = new Set<string>();

  $('.page-item-detail.manga').each((_i, el) => {
    const $el = $(el);
    const a = $el.find('.item-thumb a, .post-title a, a').first();
    const href = a.attr('href') || '';
    if (!href || seen.has(href)) return;
    seen.add(href);

    const titleNode = $el.find('.post-title h3 a, .post-title a').first();
    const titleText = titleNode.length ? htmlText(titleNode) : htmlText(a);

    const coverNode = $el.find('.item-thumb img, img').first();
    const cover = imageSrc(coverNode);

    const id = href.replace(SITE_URL, '').replace('/serie/', '').replace(/\//g, '');
    if (!id || !titleText) return;

    results.push({
      id,
      slug: id,
      title: titleText,
      cover,
      status: 'Ongoing',
      type: 'Manhwa',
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

export async function handleCall(method: string, params: any[]): Promise<any> {
  return client.call(method, params);
}

export { client, config };
export default client;

client.startBrowserHost();
