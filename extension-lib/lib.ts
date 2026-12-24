import { fetchHtml, matchAll, dedupe } from './helpers';
import { parseCards, parseMangaInfo as parseMangaInfoHtml, parseChapters as parseChaptersHtml, parseChapterImages as parseChapterImagesHtml, } from './parsers';
export interface ExtensionConfig {
    id: string;
    name: string;
    version: string;
    description: string;
    author: string;
    cover?: string;
    icon?: string;
    kind?: 'comic' | 'novel' | 'anime';
    /** Site(s) this extension is allowed to access. Extensions without a site
     *  are refused at load time by the app. */
    site?: string;
    sites?: string[];
}
export interface SearchResult {
    id: string;
    slug: string;
    title: string;
    cover: string;
    status: string;
    type: string;
    kind?: string;
    genres?: string[];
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
export type SeriesFunc = (query: string, userAgent: string) => Promise<{
    data: SearchResult[];
    total: number;
    page: number;
    per_page: number;
    has_more: boolean;
}>;
export type PaginatedFunc = (userAgent: string, page?: number) => Promise<{
    data: SearchResult[];
    total: number;
    page: number;
    per_page: number;
    has_more: boolean;
}>;
export type GetSeriesFunc = (identifier: string, userAgent: string) => Promise<MangaInfo>;
export type NovelInfoFunc = (identifier: string, userAgent: string) => Promise<NovelInfo>;
export type NovelChapterFunc = (id: string, userAgent: string, chapter: string) => Promise<NovelChapterContent>;
export type ChapterImagesFunc = (id: string, userAgent: string, chapter: string, page?: number, perPage?: number) => Promise<ChapterImages>;
export type EpisodeStreamsFunc = (id: string, userAgent: string, chapter: string) => Promise<EpisodeStreamsResult>;
export type GetFilteredFunc = (filter: string, userAgent: string, page?: number) => Promise<{
    data: SearchResult[];
    total: number;
    page: number;
    per_page: number;
    has_more: boolean;
}>;
export type GetPaginationFunc = (userAgent: string, page?: number) => Promise<{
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
    startBrowserHost(): void {
        const scope: any = globalThis;
        if (!scope || typeof scope.postMessage !== 'function' || typeof scope.document !== 'undefined')
            return;
        scope.onmessage = async (event: MessageEvent) => {
            const data: any = event && event.data;
            if (!data || typeof data.method !== 'string')
                return;
            const id = data.id;
            const params: any[] = Array.isArray(data.params) ? data.params : [];
            try {
                const result = await this.call(data.method, params);
                scope.postMessage({ id, result: result === undefined ? null : result });
            }
            catch (err: any) {
                scope.postMessage({ id, error: err && err.message ? err.message : String(err) });
            }
        };
    }
}
const deduplicateResults = dedupe;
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
    const parseCard = (html: string): SearchResult[] => (config.parseCard || ((h: string) => parseCards(h, config.cardClass)))(html, config.cardClass);
    const parseMangaInfo = config.parseMangaInfo || ((html: string, identifier: string) => parseMangaInfoHtml(html, identifier));
    const parseChapterImages = config.parseChapterImages || ((html: string) => parseChapterImagesHtml(html));
    const parseChapters = config.parseChapters || ((html: string) => parseChaptersHtml(html));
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
        }
        catch (e) {
            const msg = e instanceof Error ? e.message : String(e);
            if (msg.includes('404'))
                return { data: [], total: 0, page, per_page: 12, has_more: false };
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
        }
        catch (e) {
            const msg = e instanceof Error ? e.message : String(e);
            if (msg.includes('404'))
                return { images: [], total: 0, page, per_page: perPage, has_more: false };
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

export function createMangaReader(extConfig: ExtensionConfig, config: MangaReaderConfig, defaultUA: string) {
    return createMangaReaderExtension(config, extConfig, defaultUA);
}
export { matchAll, deduplicateResults };
