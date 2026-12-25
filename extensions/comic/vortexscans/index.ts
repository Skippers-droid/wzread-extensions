import {
  ExtensionClient,
  ExtensionConfig,
  SearchResult,
  MangaInfo,
  ChapterInfo,
  ChapterImages,
  loadHtml,
  htmlText,
  imageSrc,
  fetchHtml,
  fetchJson,
  fetchText,
  dedupe,
  absUrl,
  stripTags,
} from '@extension-lib';

const config: ExtensionConfig = {
  id: 'vortexscans',
  kind: 'comic',
  name: 'Vortex Scans',
  version: '1.0.0',
  description: 'Vortex Scans extension - Read Comics, manga, manhua, manhwa',
  author: 'wzread',
  icon: './extension_icon.png',
  site: 'vortexscans.org',
};

const client = new ExtensionClient(config);

const API_URL = 'https://api.vortexscans.org';

function parsePostToSearchResult(post: any): SearchResult {
  return {
    id: String(post.id),
    slug: post.slug,
    title: post.postTitle,
    cover: post.featuredImage,
    status: post.seriesStatus || 'Unknown',
    type: post.seriesType || 'Unknown',
  };
}

function uaOf(userAgent: string): string {
  return userAgent && userAgent.trim() ? userAgent : 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Safari/537.36';
}

function normalizePage(page: any): number {
  if (typeof page === 'string' && page.includes('Mozilla/')) return 1;
  const parsed = parseInt(String(page), 10);
  return isNaN(parsed) ? 1 : parsed;
}

async function search(query: string, userAgent: string) {
  const url = `${API_URL}/api/posts?searchTerm=${encodeURIComponent(query)}&isNovel=false`;
  const data = await fetchJson(url, uaOf(userAgent));
  const results = (data.posts || []).map(parsePostToSearchResult);
  return { data: results, total: data.totalCount || 0, page: 1, per_page: results.length, has_more: false };
}

async function getPopular(userAgent: string, page = 1) {
  const normalizedPage = normalizePage(page);
  const url = `${API_URL}/api/posts?page=${normalizedPage}&perPage=36&tag=popular&isNovel=false`;
  const data = await fetchJson(url, uaOf(userAgent));
  const results = (data.posts || []).map(parsePostToSearchResult);
  return { data: results, total: data.totalCount || 0, page: normalizedPage, per_page: results.length, has_more: results.length === 36 };
}

async function getLatest(userAgent: string, page = 1) {
  const normalizedPage = normalizePage(page);
  const url = `${API_URL}/api/posts?page=${normalizedPage}&perPage=36&tag=latestUpdate&isNovel=false`;
  const data = await fetchJson(url, uaOf(userAgent));
  const results = (data.posts || []).map(parsePostToSearchResult);
  return { data: results, total: data.totalCount || 0, page: normalizedPage, per_page: results.length, has_more: results.length === 36 };
}

async function getPagination(userAgent: string, page = 1) {
  const normalizedPage = normalizePage(page);
  const url = `${API_URL}/api/posts?page=${normalizedPage}&perPage=36&isNovel=false`;
  const data = await fetchJson(url, uaOf(userAgent));
  const results = (data.posts || []).map(parsePostToSearchResult);
  return { data: results, total: data.totalCount || 0, page: normalizedPage, per_page: results.length, has_more: results.length === 36 };
}

async function getFiltered(filter: string, userAgent: string, page = 1) {
  const url = `${API_URL}/api/posts?page=${page}&perPage=36&genres=${encodeURIComponent(filter)}&isNovel=false`;
  try {
    const data = await fetchJson(url, uaOf(userAgent));
    const results = (data.posts || []).map(parsePostToSearchResult);
    return { data: results, total: data.totalCount || 0, page, per_page: results.length, has_more: results.length === 36 };
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    if (msg.includes('404')) return { data: [], total: 0, page, per_page: 12, has_more: false };
    throw e;
  }
}

async function mangaInfo(identifier: string, userAgent: string): Promise<MangaInfo> {
  const url = `https://vortexscans.org/series/${identifier}`;
  const html = await fetchHtml(url, uaOf(userAgent));
  const $ = loadHtml(html);

  const titleM = $('title').first();
  const title = titleM.length ? titleM.text().replace(' Manhwa', '').trim() : identifier;

  const descM = firstAttr($('meta[name="description"]').first(), 'content');
  const description = descM ? descM.trim() : '';

  const coverM = firstAttr($('meta[property="og:image"]').first(), 'content');
  const cover = coverM ? coverM.trim() : '';

  const authorM = /"author":\s*{\s*"@type":\s*"Person",\s*"name":\s*"([^"]+)"/.exec(html);
  const author = authorM ? authorM[1] : '';

  const artistM = /"contributor":\s*{\s*"@type":\s*"Person",\s*"name":\s*"([^"]+)"/.exec(html);
  const artist = artistM ? artistM[1] : '';

  const statusM = /"seriesStatus":\s*"([^"]+)"/.exec(html);
  const status = statusM ? statusM[1] : 'Unknown';

  const typeM = /"seriesType":\s*"([^"]+)"/.exec(html);
  const type = typeM ? typeM[1] : 'Unknown';

  const genres: string[] = [];
  const genreRe = /"genre":\s*\[\s*([\s\S]*?)\s*\]/;
  const genreMatch = genreRe.exec(html);
  if (genreMatch) {
    const genreItems = /"name":\s*"([^"]+)"/g;
    for (const cap of html.matchAll(genreItems)) {
      genres.push(cap[1].trim());
    }
  }

  const chapters: ChapterInfo[] = [];
  const chapterRe = /"chapters":\s*\[\s*([\s\S]*?)\s*\]/;
  const chapterMatch = chapterRe.exec(html);
  if (chapterMatch) {
    const chapterItems = /{\s*"number":\s*([\d.]+),[\s\S]*?"slug":\s*"([^"]+)",[\s\S]*?"title":\s*"([^"]*)",[\s\S]*?"featuredImage":\s*"([^"]*)",[\s\S]*?"updatedAt":\s*"([^"]+)"/g;
    for (const cap of chapterMatch[1].matchAll(chapterItems)) {
      const number = parseFloat(cap[1]);
      const slug = cap[2];
      const chapterTitle = cap[3] || `Chapter ${number}`;
      const date = cap[5];
      chapters.push({
        number,
        slug,
        title: chapterTitle,
        date,
        url: `https://vortexscans.org/series/${identifier}/${slug}`,
      });
    }
  }
  chapters.sort((a, b) => a.number - b.number);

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

async function getChapterImages(id: string, userAgent: string, chapter = 'chapter-1', page = 1, perPage = 5): Promise<ChapterImages> {
  const chapterNum = chapter.replace('chapter-', '');
  const url = `https://vortexscans.org/series/${id}/${chapterNum}`;
  try {
    const html = await fetchHtml(url, uaOf(userAgent));
    const images: string[] = [];
    const seen = new Set<string>();

    const $ = loadHtml(html);
    $('#readerarea img').each((_i, el) => {
      const src = imageSrc($(el));
      if (src && !src.includes('data:') && !src.includes('blank') && !src.includes('loading') && !seen.has(src)) {
        seen.add(src);
        images.push(src);
      }
    });

    if (images.length === 0) {
      const altRe = /https:\/\/storage\.vortexscans\.org\/upload\/series\/[^"]+\.webp/g;
      for (const cap of html.matchAll(altRe)) {
        if (!seen.has(cap[0])) {
          seen.add(cap[0]);
          images.push(cap[0]);
        }
      }
    }

    const total = images.length;
    const start = (page - 1) * perPage;
    const end = Math.min(start + perPage, total);
    return { images: start < total ? images.slice(start, end) : [], total, page, per_page: perPage, has_more: end < total };
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    if (msg.includes('404')) return { images: [], total: 0, page, per_page: perPage, has_more: false };
    throw e;
  }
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

client.startBrowserHost();
