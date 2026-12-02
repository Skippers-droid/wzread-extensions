import {
  ExtensionClient,
  ExtensionConfig,
  SearchResult,
  MangaInfo,
  ChapterImages,
  ChapterInfo,
} from '../../extension-lib/index';
import { MangaReaderExtension } from '../../extension-lib/mangareader';

const config: ExtensionConfig = {
  id: 'vortexscans',
  name: 'Vortex Scans',
  version: '1.0.0',
  description: 'Vortex Scans extension - Read Comics, manga, manhua, manhwa',
  author: 'wzread',
};

const API_URL = 'https://api.vortexscans.org';

async function fetchJson(url: string, userAgent: string): Promise<any> {
  const res = await fetch(url, {
    headers: { 'User-Agent': userAgent },
  });
  if (!res.ok) {
    throw new Error(`HTTP error! status: ${res.status}`);
  }
  return res.json();
}

async function fetchHtml(url: string, userAgent: string): Promise<string> {
  const res = await fetch(url, {
    headers: { 'User-Agent': userAgent },
  });
  if (!res.ok) {
    throw new Error(`HTTP error! status: ${res.status}`);
  }
  return res.text();
}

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

function parseChapterToChapterInfo(chapter: any, postId: number): ChapterInfo {
  return {
    number: chapter.number,
    slug: chapter.slug,
    title: chapter.title || `Chapter ${chapter.number}`,
    date: chapter.updatedAt || chapter.createdAt,
    url: `https://vortexscans.org/series/${postId}/${chapter.slug}`,
  };
}

const mangaReaderConfig = {
  baseUrl: 'https://vortexscans.org',
  cardClass: 'manga-card',
  popularBaseUrl: 'https://vortexscans.org',
  latestBaseUrl: 'https://vortexscans.org',
  filterBaseUrl: 'https://vortexscans.org/series',
  paginationBaseUrl: `${API_URL}/api/posts`,
  searchUrl: (query: string) => `${API_URL}/api/posts?searchTerm=${encodeURIComponent(query)}&isNovel=false`,
  mangaUrl: (id: string) => `https://vortexscans.org/series/${id}`,
  chapterUrl: (bookId: string, chapter: string) => `https://vortexscans.org/series/${bookId}/${chapter}`,
  userAgent: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36',
};

class VortexScansExtension extends MangaReaderExtension {
  private client: ExtensionClient;
  private config: typeof mangaReaderConfig;
  private defaultUA: string;

  constructor() {
    const extConfig: ExtensionConfig = {
      id: 'vortexscans',
      name: 'Vortex Scans',
      version: '1.0.0',
      description: 'Vortex Scans extension - Read Comics, manga, manhua, manhwa',
      author: 'wzread',
    };
    super(extConfig, mangaReaderConfig, mangaReaderConfig.userAgent || '');
    this.config = mangaReaderConfig;
    this.defaultUA = mangaReaderConfig.userAgent || '';
    this.client = new ExtensionClient(extConfig);
    this.client.setSearch(this.search.bind(this));
    this.client.setGetPopular(this.getPopular.bind(this));
    this.client.setGetLatest(this.getLatest.bind(this));
    this.client.setGetPagination(this.getPagination.bind(this));
    this.client.setGetFiltered(this.getFiltered.bind(this));
    this.client.setMangaInfo(this.mangaInfo.bind(this));
    this.client.setChapterImages(this.getChapterImages.bind(this));
  }

  private async fetchHtml(url: string, userAgent: string): Promise<string> {
    const ua = userAgent || this.defaultUA;
    const res = await fetch(url, { headers: { 'User-Agent': ua } });
    if (!res.ok) throw new Error(`HTTP error! status: ${res.status}`);
    return res.text();
  }

  async search(query: string, userAgent: string) {
    const url = this.config.searchUrl(query);
    const data = await fetchJson(url, userAgent);
    const results = (data.posts || []).map(parsePostToSearchResult);
    return { data: results, total: data.totalCount || 0, page: 1, per_page: results.length, has_more: false };
  }

  private normalizePage(page: any): number {
    if (typeof page === 'string' && page.includes('Mozilla/')) {
      return 1;
    }
    const parsed = parseInt(String(page), 10);
    return isNaN(parsed) ? 1 : parsed;
  }

  async getPopular(userAgent: string, page = 1) {
    const normalizedPage = this.normalizePage(page);
    const url = `${this.config.paginationBaseUrl}?page=${normalizedPage}&perPage=36&tag=popular&isNovel=false`;
    const data = await fetchJson(url, userAgent);
    const results = (data.posts || []).map(parsePostToSearchResult);
    return { data: results, total: data.totalCount || 0, page: normalizedPage, per_page: results.length, has_more: results.length === 36 };
  }

  async getLatest(userAgent: string, page = 1) {
    const normalizedPage = this.normalizePage(page);
    const url = `${this.config.paginationBaseUrl}?page=${normalizedPage}&perPage=36&tag=latestUpdate&isNovel=false`;
    const data = await fetchJson(url, userAgent);
    const results = (data.posts || []).map(parsePostToSearchResult);
    return { data: results, total: data.totalCount || 0, page: normalizedPage, per_page: results.length, has_more: results.length === 36 };
  }

  async getPagination(userAgent: string, page = 1) {
    const normalizedPage = this.normalizePage(page);
    const url = `${this.config.paginationBaseUrl}?page=${normalizedPage}&perPage=36&isNovel=false`;
    const data = await fetchJson(url, userAgent);
    const results = (data.posts || []).map(parsePostToSearchResult);
    return { data: results, total: data.totalCount || 0, page: normalizedPage, per_page: results.length, has_more: results.length === 36 };
  }

  async getFiltered(filter: string, userAgent: string, page = 1) {
    const url = `${this.config.paginationBaseUrl}?page=${page}&perPage=36&genres=${encodeURIComponent(filter)}&isNovel=false`;
    try {
      const data = await fetchJson(url, userAgent);
      const results = (data.posts || []).map(parsePostToSearchResult);
      return { data: results, total: data.totalCount || 0, page, per_page: results.length, has_more: results.length === 36 };
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      if (msg.includes('404')) return { data: [], total: 0, page, per_page: 12, has_more: false };
      throw e;
    }
  }

  async mangaInfo(identifier: string, userAgent: string) {
    const url = this.config.mangaUrl(identifier);
    const html = await this.fetchHtml(url, userAgent);
    return this.parseMangaInfoFromHtml(html, identifier);
  }

  private parseMangaInfoFromHtml(html: string, identifier: string): MangaInfo {
    const titleM = /<title>([^<]+)<\/title>/.exec(html);
    const title = titleM ? titleM[1].replace(' Manhwa', '').trim() : identifier;
    
    const descM = /<meta name="description" content="([^"]+)"/.exec(html);
    const description = descM ? descM[1].trim() : '';
    
    const coverM = /<meta property="og:image" content="([^"]+)"/.exec(html);
    const cover = coverM ? coverM[1] : '';
    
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

  async getChapterImages(bookId: string, userAgent: string, chapter = 'chapter-1', page = 1, perPage = 5) {
    const chapterNum = chapter.replace('chapter-', '');
    const url = this.config.chapterUrl(bookId, chapterNum);
    try {
      const html = await this.fetchHtml(url, userAgent);
      const images: string[] = [];
      
      const readerAreaM = /<div id="readerarea"[^>]*>([\s\S]*?)<\/div>/.exec(html);
      if (readerAreaM) {
        const imgRe = /<img[^>]*src="([^"]+)"[^>]*>/g;
        for (const cap of readerAreaM[1].matchAll(imgRe)) {
          let src = cap[1];
          if (!src.includes('data:') && !src.includes('blank') && !src.includes('loading')) images.push(src);
        }
      }
      if (images.length === 0) {
        const altRe = /https:\/\/storage\.vortexscans\.org\/upload\/series\/[^"]+\.webp/g;
        for (const cap of html.matchAll(altRe)) images.push(cap[0]);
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

  getClient(): ExtensionClient {
    return this.client;
  }
}

const extConfig: ExtensionConfig = {
  id: 'vortexscans',
  name: 'Vortex Scans',
  version: '1.0.0',
  description: 'Vortex Scans extension - Read Comics, manga, manhua, manhwa',
  author: 'wzread',
};

const extension = new VortexScansExtension();
const client = extension.getClient();

export async function handleCall(method: string, params: any[]): Promise<any> {
  return client.call(method, params);
}

export { client, extConfig as config };
export default client;

if (require.main === module) {
  client.runRpcServer().catch((err: any) => {
    console.error('RPC server error:', err);
    process.exit(1);
  });
}