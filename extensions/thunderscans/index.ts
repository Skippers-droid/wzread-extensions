import {
  ExtensionClient,
  ExtensionConfig,
  SearchResult,
  MangaInfo,
  ChapterInfo,
} from '../../extension-lib/index';
import { MangaReaderExtension } from '../../extension-lib/mangareader';

const BASE_URL = 'https://en-thunderscans.com';

const config: ExtensionConfig = {
  id: 'thunderscans',
  name: 'ThunderScans',
  version: '1.0.0',
  description: 'ThunderScans EN extension - Read comics from ThunderScans',
  author: 'wzread',
};

const mangaReaderConfig = {
  baseUrl: BASE_URL,
  cardClass: 'bs',
  latestBaseUrl: BASE_URL,
  popularBaseUrl: BASE_URL,
  filterBaseUrl: `${BASE_URL}/comics/`,
  paginationBaseUrl: `${BASE_URL}/page/1/`,
  searchUrl: (query: string) => `${BASE_URL}/?s=${encodeURIComponent(query)}`,
  mangaUrl: (id: string) => `${BASE_URL}/comics/${id}/`,
  chapterUrl: (bookId: string, chapter: string) => `${BASE_URL}/${bookId}-chapter-${chapter}/`,
};

class ThunderScansExtension extends MangaReaderExtension {
  private client: ExtensionClient;
  private config: typeof mangaReaderConfig;
  private defaultUA: string;

  constructor() {
    const extConfig: ExtensionConfig = {
      id: 'thunderscans',
      name: 'ThunderScans',
      version: '1.0.0',
      description: 'ThunderScans EN extension - Read comics from ThunderScans',
      author: 'wzread',
    };
    super(extConfig, mangaReaderConfig, '');
    this.config = mangaReaderConfig;
    this.defaultUA = '';
    this.client = new ExtensionClient(extConfig);
    this.client.setSearch(this.search.bind(this));
    this.client.setGetPopular(this.getPopular.bind(this));
    this.client.setGetLatest(this.getLatest.bind(this));
    this.client.setGetPagination(this.getPagination.bind(this));
    this.client.setGetFiltered(this.getFiltered.bind(this));
    this.client.setMangaInfo(this.mangaInfo.bind(this));
    this.client.setChapterImages(this.getChapterImages.bind(this));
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
    const url = this.config.popularBaseUrl || this.config.baseUrl;
    const fullUrl = normalizedPage <= 1 ? url : `${url}/page/${normalizedPage}/`;
    const html = await this.fetchHtml(fullUrl, userAgent);
    return { data: this.parseCard(html, this.config.cardClass), total: 0, page: normalizedPage, per_page: 0, has_more: false };
  }

  async getLatest(userAgent: string, page = 1) {
    const normalizedPage = this.normalizePage(page);
    const url = this.config.latestBaseUrl || `${this.config.baseUrl}/page/1/`;
    const fullUrl = normalizedPage <= 1 ? url : `${this.config.baseUrl}/page/${normalizedPage}/`;
    const html = await this.fetchHtml(fullUrl, userAgent);
    return { data: this.parseCard(html, this.config.cardClass), total: 0, page: normalizedPage, per_page: 0, has_more: true };
  }
}

const extension = new ThunderScansExtension();

extension.getClient().setSearch(extension['search'].bind(extension));
extension.getClient().setGetPopular(extension['getPopular'].bind(extension));
extension.getClient().setGetLatest(extension['getLatest'].bind(extension));
extension.getClient().setGetPagination(extension['getPagination'].bind(extension));
extension.getClient().setGetFiltered(extension['getFiltered'].bind(extension));
extension.getClient().setMangaInfo(extension['mangaInfo'].bind(extension));
extension.getClient().setChapterImages(extension['getChapterImages'].bind(extension));

const originalParseCard = extension['parseCard'].bind(extension);
extension['parseCard'] = (html: string, cardClass: string): SearchResult[] => {
  const cls = cardClass.replace(/[.\\+*?[^\]$(){}=!<>|:-]/g, '\\$&');
  let re: RegExp;
  if (cardClass.includes('styletere')) {
    re = new RegExp(
      `<div class="${cls}[^"]*">[\\s\\S]*?<a href="([^"]+)" title="([^"]+)">[\\s\\S]*?<img[^>]*src="([^"]+)"[^>]*>[\\s\\S]*?<div class="tt">([^<]+)</div>[\\s\\S]*?<span class="status-dot ([^"]+)"></span>[\\s\\S]*?<i>([^<]+)</i>`,
      'g',
    );
  } else {
    re = new RegExp(
      `<div class="${cls}">[\\s\\S]*?<a href="([^"]+)" title="([^"]+)">[\\s\\S]*?<img[^>]*src="([^"]+)"[^>]*>[\\s\\S]*?<div class="tt">([^<]+)</div>[\\s\\S]*?<span class="status-dot ([^"]+)"></span>[\\s\\S]*?<i>([^<]+)</i>`,
      'g',
    );
  }
  const items: SearchResult[] = [];
  const matchAll = extension['matchAll'].bind(extension);
  const deduplicateResults = extension['deduplicateResults'].bind(extension);
  for (const cap of matchAll(re, html)) {
    const url = cap[1], title = cap[2], cover = cap[3], titleText = cap[4].trim(), statusText = cap[6]?.trim() || '';
    const id = url.match(/\/comics\/([^\/]+)\/?/)?.[1] || url;
    items.push({ id, slug: id, title: titleText || title, cover, status: statusText, type: 'Unknown' });
  }
  return deduplicateResults(items);
};

const originalParseMangaInfo = extension['parseMangaInfo'].bind(extension);
extension['parseMangaInfo'] = (html: string, identifier: string): MangaInfo => {
  const titleM = /<h1 class="entry-title"[^>]*>([^<]+)<\/h1>/.exec(html);
  const title = titleM ? titleM[1].trim() : identifier;
  const coverM = /<div class="thumb"[^>]*>[\s\S]*?<img[^>]*src="([^"]+)"[^>]*>/.exec(html);
  const cover = coverM ? coverM[1] : '';
  const chapters: ChapterInfo[] = [];
  const matchAll = extension['matchAll'].bind(extension);
  const chRe = /<li data-num="(\d+)">[\s\S]*?<a[^>]*href="([^"]+)"[^>]*>[\s\S]*?<span class="chapternum">[\s\S]*?Chapter\s*(\d+)<\/span>[\s\S]*?<span class="chapterdate">([^<]+)<\/span>/g;
  for (const cap of matchAll(chRe, html)) {
    const number = parseInt(cap[1], 10) || 0, chapterUrl = cap[2], chapterNum = parseInt(cap[3], 10) || number, date = cap[4].trim();
    const sm = /\/[^\/]+-chapter-(\d+)\/?/.exec(chapterUrl);
    const slug = sm ? `${sm[1]}` : `${chapterNum}`;
    chapters.push({ number, slug, title: `Chapter ${chapterNum}`, date, url: chapterUrl });
  }
  chapters.sort((a, b) => a.number - b.number);
  const statusM = /<span class="status-dot ([^"]+)"><\/span>\s*<i>([^<]+)<\/i>/.exec(html) || /<h1>\s*Status\s*<\/h1>\s*<i>([^<]+)<\/i>/.exec(html);
  const status = statusM ? (statusM[2] || statusM[1]).trim() : 'Unknown';
  const typeM = /<h1>\s*Type\s*<\/h1>\s*<i>([^<]+)<\/i>/.exec(html);
  const type = typeM ? typeM[1].trim() : 'Unknown';
  return { id: identifier, slug: identifier, title, alt_title: '', description: '', cover, author: '', artist: '', status, type, genres: [], chapters };
};

const originalParseChapterImages = extension['parseChapterImages'].bind(extension);
extension['parseChapterImages'] = (html: string): string[] => {
  const images: string[] = [];
  const matchAll = extension['matchAll'].bind(extension);
  const runIndex = html.indexOf('ts_reader.run(');
  if (runIndex !== -1) {
    const start = html.indexOf('{', runIndex);
    if (start !== -1) {
      let depth = 0;
      let inString = false;
      let escaped = false;
      let end = -1;
      for (let i = start; i < html.length; i++) {
        const ch = html[i];
        if (inString) {
          if (escaped) escaped = false;
          else if (ch === '\\') escaped = true;
          else if (ch === '"') inString = false;
        } else if (ch === '"') inString = true;
        else if (ch === '{') depth++;
        else if (ch === '}') {
          depth--;
          if (depth === 0) { end = i; break; }
        }
      }
      if (end !== -1) {
        try {
          const readerConfig = JSON.parse(html.slice(start, end + 1));
          const sources = Array.isArray(readerConfig?.sources) ? readerConfig.sources : [];
          const preferred = sources.find((s: any) => s?.source === readerConfig?.defaultSource) || sources[0];
          if (preferred && Array.isArray(preferred.images)) {
            for (const url of preferred.images) {
              if (typeof url === 'string' && url) images.push(url);
            }
          }
        } catch {
        }
      }
    }
  }
  if (images.length === 0) {
    const readerAreaM = /<div id="readerarea"[^>]*>([\s\S]*?)<\/div>/.exec(html);
    if (readerAreaM) {
      const imgRe = /<img[^>]*src="([^"]+)"[^>]*>/g;
      for (const cap of matchAll(imgRe, readerAreaM[1])) {
        const src = cap[1];
        if (!src.includes('data:') && !src.includes('blank') && !src.includes('loading')) images.push(src);
      }
    }
  }
  if (images.length === 0) {
    const altRe = /https:\/\/en-thunderscans\.com\/wp-content\/uploads\/manga\/[^"'\s]+\.(?:jpg|jpeg|png|webp|gif)/g;
    for (const cap of matchAll(altRe, html)) images.push(cap[0]);
  }
  return images;
};

const client = extension.getClient();

export async function handleCall(method: string, params: any[]): Promise<any> {
  return client.call(method, params);
}

export { client, config };
export default client;

if (require.main === module) {
  client.runRpcServer().catch((err: any) => { console.error('RPC server error:', err); process.exit(1); });
}