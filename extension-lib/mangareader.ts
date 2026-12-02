import {
  ExtensionClient,
  ExtensionConfig,
  SearchResult,
  MangaInfo,
  ChapterInfo,
  ChapterImages,
  PaginatedFunc,
  GetSeriesFunc,
  ChapterImagesFunc,
  GetFilteredFunc,
  GetPaginationFunc,
} from './index';

export interface MangaReaderConfig {
  baseUrl: string;
  cardClass: string;
  latestBaseUrl?: string;
  popularBaseUrl?: string;
  filterBaseUrl?: string;
  paginationBaseUrl?: string;
  searchUrl?: (query: string) => string;
  mangaUrl?: (id: string) => string;
  chapterUrl?: (bookId: string, chapter: string) => string;
  userAgent?: string;
}

export class MangaReaderExtension {
  private client: ExtensionClient;
  private config: MangaReaderConfig;
  private defaultUA: string;

  constructor(extConfig: ExtensionConfig, mangaReaderConfig: MangaReaderConfig, defaultUA = '') {
    this.config = mangaReaderConfig;
    this.defaultUA = defaultUA;
    this.client = new ExtensionClient(extConfig);
    this.setupMethods();
  }

  private setupMethods(): void {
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
    const res = await fetch(url, {
      headers: { 'User-Agent': ua },
    });
    if (!res.ok) throw new Error(`HTTP error! status: ${res.status}`);
    return res.text();
  }

  private matchAll(re: RegExp, html: string): RegExpMatchArray[] {
    return Array.from(html.matchAll(re));
  }

  private deduplicateResults<T extends { id: string }>(results: T[]): T[] {
    const seen = new Set<string>();
    return results.filter((item) => {
      if (seen.has(item.id)) return false;
      seen.add(item.id);
      return true;
    });
  }

  private parseCard(html: string, cardClass: string): SearchResult[] {
    const cls = cardClass.replace(/[.\\+*?[^\]$(){}=!<>|:-]/g, '\\$&');
    const re = new RegExp(
      `<div class="${cls}">[\\s\\S]*?<a href="([^"]+)" title="([^"]+)">[\\s\\S]*?<img[^>]*src="([^"]+)"[^>]*>[\\s\\S]*?<div class="tt">([^<]+)</div>[\\s\\S]*?<span class="type ([^"]+)"></span>`,
      'g',
    );
    const items: SearchResult[] = [];
    for (const cap of this.matchAll(re, html)) {
      const url = cap[1], title = cap[2], cover = cap[3], titleText = cap[4].trim(), type = cap[5].trim();
      const id = url.match(/\/manga\/([^\/]+)\/?/)?.[1] || url;
      items.push({ id, slug: id, title: titleText || title, cover, status: 'Ongoing', type: type || 'Unknown' });
    }
    return this.deduplicateResults(items);
  }

  private parseMangaInfo(html: string, identifier: string): MangaInfo {
    const titleM = /<h1 class="entry-title"[^>]*>([^<]+)<\/h1>/.exec(html);
    const title = titleM ? titleM[1].trim() : identifier;
    const coverM = /<div class="thumb"[^>]*>[\s\S]*?<img[^>]*src="([^"]+)"[^>]*>/.exec(html);
    const cover = coverM ? coverM[1] : '';
    const descM = /<div class="entry-content entry-content-single"[^>]*>[\s\S]*?<p>([\s\S]*?)<\/p>/.exec(html);
    const description = descM ? descM[1].replace(/<[^>]+>/g, '').trim() : '';
    const getMeta = (label: string) => {
      const re = new RegExp(`<td>${label}</td>\\s*<td>([^<]+)</td>`);
      const m = re.exec(html);
      return m ? m[1].trim() : '';
    };
    const status = getMeta('Status'), type = getMeta('Type'), author = getMeta('Author'), artist = getMeta('Artist');
    const genres: string[] = [];
    const genreRe = /<a href="[^"]*\/genres\/[^\/]+\/" rel="tag">([^<]+)<\/a>/g;
    for (const cap of this.matchAll(genreRe, html)) genres.push(cap[1].trim());
    const chapters: ChapterInfo[] = [];
    const chRe = /<li data-num="(\d+)">[\s\S]*?<a[^>]*href="([^"]+)"[^>]*>[\s\S]*?<span class="chapternum">([^<]+)<\/span>[\s\S]*?<span class="chapterdate">([^<]+)<\/span>/g;
    for (const cap of this.matchAll(chRe, html)) {
      const number = parseInt(cap[1], 10) || 0, chapterUrl = cap[2], chapterTitle = cap[3].trim(), date = cap[4].trim();
      const slug = chapterUrl.match(/\/([^\/]+-chapter-\d+)\/?/)?.[1] || `chapter-${number}`;
      chapters.push({ number, slug, title: chapterTitle, date, url: chapterUrl });
    }
    chapters.sort((a, b) => a.number - b.number);
    return { id: identifier, slug: identifier, title, alt_title: '', description, cover, author, artist, status: status || 'Unknown', type: type || 'Unknown', genres, chapters };
  }

  private parseChapterImages(html: string): string[] {
    const images: string[] = [];
    const readerAreaM = /<div id="readerarea"[^>]*>([\s\S]*?)<\/div>/.exec(html);
    if (readerAreaM) {
      const imgRe = /<img[^>]*src="([^"]+)"[^>]*>/g;
      for (const cap of this.matchAll(imgRe, readerAreaM[1])) {
        let src = cap[1];
        if (!src.includes('data:') && !src.includes('blank') && !src.includes('loading')) images.push(src);
      }
    }
    if (images.length === 0) {
      const altRe = /https:\/\/cdn\.[^"]+\.webp/g;
      for (const cap of this.matchAll(altRe, html)) images.push(cap[0]);
    }
    return images;
  }

  async search(query: string, userAgent: string) {
    const url = this.config.searchUrl ? this.config.searchUrl(query) : `${this.config.baseUrl}/?s=${encodeURIComponent(query)}`;
    const html = await this.fetchHtml(url, userAgent);
    return { data: this.parseCard(html, this.config.cardClass), total: 0, page: 1, per_page: 0, has_more: false };
  }

  async getPopular(userAgent: string, page = 1) {
    const url = this.config.popularBaseUrl || this.config.baseUrl;
    const fullUrl = page <= 1 ? url : `${url}/page/${page}/`;
    const html = await this.fetchHtml(fullUrl, userAgent);
    return { data: this.parseCard(html, this.config.cardClass), total: 0, page: 1, per_page: 0, has_more: false };
  }

  async getLatest(userAgent: string, page = 1) {
    const url = this.config.latestBaseUrl || `${this.config.baseUrl}/page/1/`;
    const fullUrl = page <= 1 ? url : `${this.config.baseUrl}/page/${page}/`;
    const html = await this.fetchHtml(fullUrl, userAgent);
    return { data: this.parseCard(html, this.config.cardClass), total: 0, page, per_page: 0, has_more: true };
  }

  async getPagination(userAgent: string, page = 1) {
    const url = this.config.paginationBaseUrl || `${this.config.baseUrl}/page/1/`;
    const fullUrl = page <= 1 ? url : url.replace('/page/1/', `/page/${page}/`);
    const html = await this.fetchHtml(fullUrl, userAgent);
    return { data: this.parseCard(html, this.config.cardClass), total: 0, page, per_page: 0, has_more: true };
  }

  async getFiltered(filter: string, userAgent: string, page = 1) {
    const base = this.config.filterBaseUrl || `${this.config.baseUrl}/manga/`;
    const url = page <= 1 ? `${base}?${filter}` : `${base}page/${page}/?${filter}`;
    try {
      const html = await this.fetchHtml(url, userAgent);
      return { data: this.parseCard(html, this.config.cardClass), total: 0, page, per_page: 12, has_more: true };
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      if (msg.includes('404')) return { data: [], total: 0, page, per_page: 12, has_more: false };
      throw e;
    }
  }

  async mangaInfo(identifier: string, userAgent: string) {
    const url = this.config.mangaUrl ? this.config.mangaUrl(identifier) : `${this.config.baseUrl}/manga/${identifier}/`;
    const html = await this.fetchHtml(url, userAgent);
    return this.parseMangaInfo(html, identifier);
  }

  async getChapterImages(bookId: string, userAgent: string, chapter = 'chapter-1', page = 1, perPage = 5) {
    const chapterNum = chapter.replace('chapter-', '');
    const url = this.config.chapterUrl ? this.config.chapterUrl(bookId, chapterNum) : `${this.config.baseUrl}/${bookId}-chapter-${chapterNum}/`;
    try {
      const html = await this.fetchHtml(url, userAgent);
      const allImages = this.parseChapterImages(html);
      const total = allImages.length;
      const start = (page - 1) * perPage;
      const end = Math.min(start + perPage, total);
      return { images: start < total ? allImages.slice(start, end) : [], total, page, per_page: perPage, has_more: end < total };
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

export function createMangaReaderExtension(extConfig: ExtensionConfig, mangaReaderConfig: MangaReaderConfig, defaultUA: string): ExtensionClient {
  const extension = new MangaReaderExtension(extConfig, mangaReaderConfig, defaultUA);
  return extension.getClient();
}