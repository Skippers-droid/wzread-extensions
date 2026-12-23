export interface ExtensionConfig {
  id: string;
  name: string;
  version: string;
  description: string;
  author: string;
  cover?: string;
  icon?: string;
   
  kind?: 'comic' | 'novel' | 'anime';
}

export interface SearchResult {
  id: string;
  slug: string;
  title: string;
  cover: string;
  status: string;
  type: string;
   
  kind?: string;
}

export interface ChapterInfo {
  number: number;
  slug: string;
  title: string;
  date: string;
  url: string;
  is_locked?: boolean;
}

export interface MangaInfo {
  id: string;
  slug: string;
  title: string;
  alt_title: string;
  description: string;
  cover: string;
  author: string;
  artist: string;
  status: string;
  type: string;
  genres: string[];
  chapters: ChapterInfo[];
}

export interface ChapterImages {
  images: string[];
  total: number;
  page: number;
  per_page: number;
  has_more: boolean;
}

export interface EpisodeStream {
  url: string;
  label: string;
  type: 'sub' | 'dub';
}

export interface EpisodeStreamsResult {
  streams: EpisodeStream[];
  total: number;
}

 



export type NovelInfo = MangaInfo;

export interface NovelChapterContent {
  slug: string;
  number: number;
  title: string;
   
   
  text: string;
   
  is_locked: boolean;
}

export type SeriesFunc = (
  query: string,
  userAgent: string,
) => Promise<{
  data: SearchResult[];
  total: number;
  page: number;
  per_page: number;
  has_more: boolean;
}>;

export type PaginatedFunc = (
  userAgent: string,
  page?: number,
) => Promise<{
  data: SearchResult[];
  total: number;
  page: number;
  per_page: number;
  has_more: boolean;
}>;

export type GetSeriesFunc = (
  identifier: string,
  userAgent: string,
) => Promise<MangaInfo>;

export type NovelInfoFunc = (
  identifier: string,
  userAgent: string,
) => Promise<NovelInfo>;

export type NovelChapterFunc = (
  id: string,
  userAgent: string,
  chapter: string,
) => Promise<NovelChapterContent>;

export type ChapterImagesFunc = (
  id: string,
  userAgent: string,
  chapter: string,
  page?: number,
  perPage?: number,
) => Promise<ChapterImages>;

export type EpisodeStreamsFunc = (
  id: string,
  userAgent: string,
  chapter: string,
) => Promise<EpisodeStreamsResult>;

export type GetFilteredFunc = (
  filter: string,
  userAgent: string,
  page?: number,
) => Promise<{
  data: SearchResult[];
  total: number;
  page: number;
  per_page: number;
  has_more: boolean;
}>;

export type GetPaginationFunc = (
  userAgent: string,
  page?: number,
) => Promise<{
  data: SearchResult[];
  total: number;
  page: number;
  per_page: number;
  has_more: boolean;
}>;

export interface ExtensionFunctions {
  search?: SeriesFunc;
  getPopular?: PaginatedFunc;
  getLatest?: PaginatedFunc;
  getFiltered?: GetFilteredFunc;
  getPagination?: GetPaginationFunc;
  mangaInfo?: GetSeriesFunc;
  chapterImages?: ChapterImagesFunc;
  novelInfo?: NovelInfoFunc;
  novelChapter?: NovelChapterFunc;
  episodeStreams?: EpisodeStreamsFunc;
}

export class ExtensionClient {
  private config: ExtensionConfig;
  private functions: ExtensionFunctions = {};
  private userAgent: string;

  constructor(config: ExtensionConfig, userAgent?: string) {
    this.config = config;
    this.userAgent = userAgent ?? '';
  }

  getId(): string { return this.config.id; }
  getName(): string { return this.config.name; }
  getVersion(): string { return this.config.version; }
  getDescription(): string { return this.config.description; }
  getAuthor(): string { return this.config.author; }
  getCover(): string { return this.config.cover ?? this.config.icon ?? ''; }
  getIcon(): string { return this.config.icon ?? this.config.cover ?? ''; }
  getKind(): string { return this.config.kind ?? 'comic'; }
  getUserAgent(): string { return this.userAgent; }
  setUserAgent(ua: string): void { this.userAgent = ua; }

  setSearch(fn: SeriesFunc): void { this.functions.search = fn; }
  setGetPopular(fn: PaginatedFunc): void { this.functions.getPopular = fn; }
  setGetLatest(fn: PaginatedFunc): void { this.functions.getLatest = fn; }
  setGetFiltered(fn: GetFilteredFunc): void { this.functions.getFiltered = fn; }
  setGetPagination(fn: GetPaginationFunc): void { this.functions.getPagination = fn; }
  setMangaInfo(fn: GetSeriesFunc): void { this.functions.mangaInfo = fn; }
  setChapterImages(fn: ChapterImagesFunc): void { this.functions.chapterImages = fn; }
  setNovelInfo(fn: NovelInfoFunc): void { this.functions.novelInfo = fn; }
  setNovelChapter(fn: NovelChapterFunc): void { this.functions.novelChapter = fn; }
  setEpisodeStreams(fn: EpisodeStreamsFunc): void { this.functions.episodeStreams = fn; }

  private normalizePageParam(params: any[]): number {
    if (params.length >= 2 && typeof params[0] === 'string' && params[0].includes('Mozilla/')) {
      return typeof params[1] === 'number' ? params[1] : 1;
    }
    return typeof params[0] === 'number' ? params[0] : 1;
  }

  
  
  
  
  
  async call(method: string, params: any[]): Promise<any> {
    const ua = this.userAgent;
    switch (method) {
      case 'search': return await this.functions.search?.(params[0] || '', ua);
      case 'getPopular': return await this.functions.getPopular?.(ua, this.normalizePageParam(params));
      case 'getLatest': return await this.functions.getLatest?.(ua, this.normalizePageParam(params));
      case 'getFiltered': return await this.functions.getFiltered?.(params[0] || '', ua, params[2] ?? params[1] ?? 1);
      case 'getPagination': return await this.functions.getPagination?.(ua, this.normalizePageParam(params));
      case 'manga_info': return await this.functions.mangaInfo?.(params[0] || '', ua);
      case 'novel_info': return await (this.functions.novelInfo ?? this.functions.mangaInfo)?.(params[0] || '', ua);
      case 'novelInfo': return await (this.functions.novelInfo ?? this.functions.mangaInfo)?.(params[0] || '', ua);
      case 'get_novel_chapter':
      case 'novel_chapter':
      case 'novelChapter': return await this.functions.novelChapter?.(params[0] || '', ua, params[1] || '');
      case 'get_chapter_images': return await this.functions.chapterImages?.(params[0] || '', ua, params[1] || '', params[2] || 1, params[3] || 5);
      case 'get_episode_streams':
      case 'episodeStreams': return await this.functions.episodeStreams?.(params[0] || '', ua, String(params[1] ?? '1'));
      case 'extension_info': return { id: this.config.id, name: this.config.name, version: this.config.version, description: this.config.description, author: this.config.author, cover: this.config.cover ?? this.config.icon, icon: this.config.icon ?? this.config.cover, kind: this.config.kind ?? 'comic' };
      default: throw new Error(`Unknown method: ${method}`);
    }
  }

  /**
   * Serve this client to a browser Web Worker.
   *
   * Replaces the old Node.js JSON-RPC-over-stdio server: the extension now
   * answers `{ id, method, params }` messages with `{ id, result }` or
   * `{ id, error }`, so a bundled `.cjs` can be dropped straight into
   * `new Worker(...)` with no Node runtime involved.
   */
  startBrowserHost(): void {
    const scope: any = globalThis;
    // Only wire up inside a real worker. A window also has `postMessage`,
    // but it always has `document` — a worker never does.
    if (!scope || typeof scope.postMessage !== 'function' || typeof scope.document !== 'undefined') return;

    scope.onmessage = async (event: MessageEvent) => {
      const data: any = event && event.data;
      if (!data || typeof data.method !== 'string') return;
      const id = data.id;
      const params: any[] = Array.isArray(data.params) ? data.params : [];
      try {
        const result = await this.call(data.method, params);
        scope.postMessage({ id, result: result === undefined ? null : result });
      } catch (err: any) {
        scope.postMessage({ id, error: err && err.message ? err.message : String(err) });
      }
    };
  }
}

function matchAll(re: RegExp, html: string): RegExpMatchArray[] { return Array.from(html.matchAll(re)); }

function deduplicateResults<T extends { id: string }>(results: T[]): T[] {
  const seen = new Set<string>();
  return results.filter((item) => { if (seen.has(item.id)) return false; seen.add(item.id); return true; });
}

export interface MangaReaderConfig {
  baseUrl: string;
  ajaxUrl?: string;
  cardClass: string;
  titleSelector?: string;
  coverSelector?: string;
  chapterListSelector?: string;
  chapterItemSelector?: string;
  chapterNumberSelector?: string;
  chapterTitleSelector?: string;
  chapterDateSelector?: string;
  chapterUrlSelector?: string;
  imageContainerSelector?: string;
  imageSelector?: string;
  filterBaseUrl?: string;
  latestBaseUrl?: string;
  popularBaseUrl?: string;
  paginationBaseUrl?: string;
  searchUrl?: string | ((query: string) => string);
  mangaUrl?: (id: string) => string;
  chapterUrl?: (id: string, chapter: string) => string;
  parseCard?: (html: string, cardClass: string) => SearchResult[];
  parseMangaInfo?: (html: string, identifier: string) => MangaInfo;
  parseChapterImages?: (html: string) => string[];
  parseChapters?: (html: string) => ChapterInfo[];
  getGenres?: (html: string) => string[];
  getMeta?: (html: string, label: string) => string;
}

export function createMangaReaderExtension(config: MangaReaderConfig, extConfig: ExtensionConfig, defaultUA: string) {
  const client = new ExtensionClient(extConfig);
  const BASE_URL = config.baseUrl;
  const AJAX_URL = config.ajaxUrl || `${BASE_URL}/wp-admin/admin-ajax.php`;

  async function fetchHtml(url: string, userAgent: string, init: RequestInit = {}): Promise<string> {
    const res = await fetch(url, { ...init, headers: { 'User-Agent': userAgent, ...(init.headers || {}) } });
    if (!res.ok) throw new Error(`HTTP error! status: ${res.status}`);
    return res.text();
  }

  const parseCard = (html: string): SearchResult[] => (config.parseCard || defaultParseCard(config.cardClass))(html, config.cardClass);
  const parseMangaInfo = config.parseMangaInfo || defaultParseMangaInfo(config);
  const parseChapterImages = config.parseChapterImages || defaultParseChapterImages(config);
  const parseChapters = config.parseChapters || defaultParseChapters(config);

  function defaultParseCard(cardClass: string) {
    const cls = cardClass.replace(/[.\\+*?[^\]$(){}=!<>|:-]/g, '\\$&');
    const re = new RegExp(`<div class="${cls}">[\\s\\S]*?<a href="([^"]+)" title="([^"]+)">[\\s\\S]*?<img[^>]*src="([^"]+)"[^>]*>[\\s\\S]*?<div class="tt">([^<]+)</div>[\\s\\S]*?<span class="type ([^"]+)"></span>`, 'g');
    return (html: string) => {
      const items: SearchResult[] = [];
      for (const cap of matchAll(re, html)) {
        const url = cap[1], title = cap[2], cover = cap[3], titleText = cap[4].trim(), type = cap[5].trim();
        const id = url.match(/\/manga\/([^\/]+)\/?/)?.[1] || url;
        items.push({ id, slug: id, title: titleText || title, cover, status: 'Ongoing', type: type || 'Unknown' });
      }
      return deduplicateResults(items);
    };
  }

  function defaultParseMangaInfo(cfg: MangaReaderConfig) {
    return (html: string, identifier: string): MangaInfo => {
      const titleM = /<h1 class="entry-title"[^>]*>([^<]+)<\/h1>/.exec(html);
      const title = titleM ? titleM[1].trim() : identifier;
      const coverM = /<div class="thumb"[^>]*>[\s\S]*?<img[^>]*src="([^"]+)"[^>]*>/.exec(html);
      const cover = coverM ? coverM[1] : '';
      const descM = /<div class="entry-content entry-content-single"[^>]*>[\s\S]*?<p>([\s\S]*?)<\/p>/.exec(html);
      const description = descM ? descM[1].replace(/<[^>]+>/g, '').trim() : '';
      const getMeta = (label: string) => { const re = new RegExp(`<td>${label}</td>\\s*<td>([^<]+)</td>`); const m = re.exec(html); return m ? m[1].trim() : ''; };
      const status = getMeta('Status'), type = getMeta('Type'), author = getMeta('Author'), artist = getMeta('Artist');
      const genres: string[] = []; const genreRe = /<a href="[^"]*\/genres\/[^\/]+\/" rel="tag">([^<]+)<\/a>/g;
      for (const cap of matchAll(genreRe, html)) genres.push(cap[1].trim());
      const chapters: ChapterInfo[] = [];
      const chRe = /<li data-num="(\d+)">[\s\S]*?<a[^>]*href="([^"]+)"[^>]*>[\s\S]*?<span class="chapternum">([^<]+)<\/span>[\s\S]*?<span class="chapterdate">([^<]+)<\/span>/g;
      for (const cap of matchAll(chRe, html)) {
        const number = parseInt(cap[1], 10) || 0, chapterUrl = cap[2], chapterTitle = cap[3].trim(), date = cap[4].trim();
        const slug = String(number);
        chapters.push({ number, slug, title: chapterTitle, date, url: chapterUrl });
      }
      chapters.sort((a, b) => a.number - b.number);
      return { id: identifier, slug: identifier, title, alt_title: '', description, cover, author, artist, status: status || 'Unknown', type: type || 'Unknown', genres, chapters };
    };
  }

  function defaultParseChapterImages(cfg: MangaReaderConfig) {
    return (html: string): string[] => {
      const images: string[] = [];
      const readerAreaM = /<div id="readerarea"[^>]*>([\s\S]*?)<\/div>/.exec(html);
      if (readerAreaM) {
        const imgRe = /<img[^>]*src="([^"]+)"[^>]*>/g;
        for (const cap of matchAll(imgRe, readerAreaM[1])) {
          let src = cap[1];
          if (!src.includes('data:') && !src.includes('blank') && !src.includes('loading')) images.push(src);
        }
      }
      if (images.length === 0) {
        const altRe = /https:\/\/cdn\.[^"]+\.webp/g;
        for (const cap of matchAll(altRe, html)) images.push(cap[0]);
      }
      return images;
    };
  }

  function defaultParseChapters(cfg: MangaReaderConfig) {
    return (html: string): ChapterInfo[] => {
      const chapters: ChapterInfo[] = [];
      const chRe = /<li data-num="(\d+)">[\s\S]*?<a[^>]*href="([^"]+)"[^>]*>[\s\S]*?<span class="chapternum">([^<]+)<\/span>[\s\S]*?<span class="chapterdate">([^<]+)<\/span>/g;
      for (const cap of matchAll(chRe, html)) {
        const number = parseInt(cap[1], 10) || 0, chapterUrl = cap[2], chapterTitle = cap[3].trim(), date = cap[4].trim();
        const slug = String(number);
        chapters.push({ number, slug, title: chapterTitle, date, url: chapterUrl });
      }
      chapters.sort((a, b) => a.number - b.number);
      return chapters;
    };
  }

  async function search(query: string, userAgent: string) {
    const url = typeof config.searchUrl === 'function' ? config.searchUrl(query) : config.searchUrl ? `${config.searchUrl}${encodeURIComponent(query)}` : `${BASE_URL}/?s=${encodeURIComponent(query)}`;
    const html = await fetchHtml(url, userAgent);
    return { data: parseCard(html), total: 0, page: 1, per_page: 0, has_more: false };
  }

  async function getPopular(userAgent: string, page = 1) {
    const url = config.popularBaseUrl || BASE_URL;
    const fullUrl = page <= 1 ? url : `${url}/page/${page}/`;
    const html = await fetchHtml(fullUrl, userAgent);
    return { data: parseCard(html), total: 0, page: 1, per_page: 0, has_more: false };
  }

  async function getLatest(userAgent: string, page = 1) {
    const url = config.latestBaseUrl || `${BASE_URL}/page/1/`;
    const fullUrl = page <= 1 ? url : `${BASE_URL}/page/${page}/`;
    const html = await fetchHtml(fullUrl, userAgent);
    return { data: parseCard(html), total: 0, page, per_page: 0, has_more: true };
  }

  async function getPagination(userAgent: string, page = 1) {
    const url = config.paginationBaseUrl || `${BASE_URL}/page/1/`;
    const fullUrl = page <= 1 ? url : url.replace('/page/1/', `/page/${page}/`);
    const html = await fetchHtml(fullUrl, userAgent);
    return { data: parseCard(html), total: 0, page, per_page: 0, has_more: true };
  }

  async function getFiltered(filter: string, userAgent: string, page = 1) {
    const base = config.filterBaseUrl || `${BASE_URL}/manga/`;
    const url = page <= 1 ? `${base}?${filter}` : `${base}page/${page}/?${filter}`;
    try {
      const html = await fetchHtml(url, userAgent);
      return { data: parseCard(html), total: 0, page, per_page: 12, has_more: true };
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      if (msg.includes('404')) return { data: [], total: 0, page, per_page: 12, has_more: false };
      throw e;
    }
  }

  async function mangaInfo(identifier: string, userAgent: string) {
    const url = config.mangaUrl ? config.mangaUrl(identifier) : `${BASE_URL}/manga/${identifier}/`;
    const html = await fetchHtml(url, userAgent);
    return parseMangaInfo(html, identifier);
  }

  async function getChapterImages(id: string, userAgent: string, chapter = '1', page = 1, perPage = 5) {
    const chapterNum = chapter.replace('chapter-', '');
    const url = config.chapterUrl ? config.chapterUrl(id, chapterNum) : `${BASE_URL}/${id}-chapter-${chapterNum}/`;
    try {
      const html = await fetchHtml(url, userAgent);
      const allImages = parseChapterImages(html);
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

  client.setSearch(search);
  client.setGetPopular(getPopular);
  client.setGetLatest(getLatest);
  client.setGetPagination(getPagination);
  client.setGetFiltered(getFiltered);
  client.setMangaInfo(mangaInfo);
  client.setChapterImages(getChapterImages);
  

  return client;
}

export { matchAll, deduplicateResults };