import {
  ExtensionConfig,
  ExtensionClient,
  SearchResult,
  MangaInfo,
  ChapterImages,
  ChapterInfo,
  loadHtml,
  htmlText,
  firstAttr,
  imageSrc,
  fetchJson,
} from '@extension-lib';

const BASE_URL = 'https://divascan.com';

const DEFAULT_UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Safari/537.36';

const config: ExtensionConfig = {
  id: 'divascan',
  kind: 'comic',
  name: 'Diva Scan',
  version: '1.0.0',
  description: 'Diva Scan extension - Read manga online',
  author: 'wzread',
  site: 'divascan.com',
  sites: ['divascan.com'],
  icon: './extension_icon.png',
};

const client = new ExtensionClient(config);

function getFirstTitle(titles: Record<string, string>): string {
  if (titles.en) return titles.en;
  if (titles['ja-ro']) return titles['ja-ro'];
  const values = Object.values(titles);
  if (values.length > 0) return values[0];
  return '';
}

function getFirstDescription(descs: Record<string, string>): string {
  if (descs.en) return descs.en;
  const values = Object.values(descs);
  if (values.length > 0) return values[0];
  return '';
}

// Use vinetheme search adapted for diva scan
async function divaSearch(query: string, userAgent: string) {
  const searchUrl = BASE_URL + '/wp-admin/admin-ajax.php';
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
          id: item.slug || item.url?.replace(BASE_URL, '').replace(/\\/g, '') || String(item.id),
          slug: item.slug || '',
          title: item.title || '',
          cover: item.thumb || item.cover || '',
          status: item.status || 'Ongoing',
          type: item.type || 'Manga',
        });
      }
    }

    return { data: results, total: json?.total || 0, page: 1, per_page: results.length, has_more: false };
  } catch (err) {
    console.error(`[DivaScan] Search error for ${query}:`, err);
    return { data: [], total: 0, page: 1, per_page: 0, has_more: false };
  }
}

// Use vinetheme manga info adapted for diva scan
async function divaMangaInfo(identifier: string, userAgent: string) {
  const mangaUrl = BASE_URL + '/manga/' + identifier + '/';
  const html = await fetchHtml(mangaUrl, userAgent);
  const $ = loadHtml(html);

  let title = identifier;
  const titleNode = $('h1.entry-title, h1.entry-title-wp, .post-title h1').first();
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

// Use vinetheme chapter images adapted for diva scan
async function divaChapterImages(mangaId: string, userAgent: string, chapterId: string, page = 1, perPage = 5): Promise<ChapterImages> {
  const chapterUrl = BASE_URL + '/manga/' + chapterId + '/';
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
    console.error(`[DivaScan] Error fetching chapter images for ${mangaId} chapter ${chapterId}:`, err);
    return {
      images: [],
      total: 0,
      page: page >= 1 ? Math.floor(page) : 1,
      per_page: perPage >= 1 ? Math.floor(perPage) : 5,
      has_more: false,
    };
  }
}

client.setSearch(divaSearch);
client.setMangaInfo(divaMangaInfo);
client.setChapterImages(divaChapterImages);

export async function handleCall(method: string, params: any[]): Promise<any> {
  return client.call(method, params);
}

export { client, config };
export default client;

client.startBrowserHost();
