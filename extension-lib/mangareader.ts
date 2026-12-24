import {
    ExtensionClient,
    ExtensionConfig,
    SearchResult,
    MangaInfo,
    createMangaReader,
} from './lib';
import { fetchHtml, dedupe, } from './helpers';
import { parseCards, parseMangaInfo as parseMangaInfoHtml, parseChapterImages as parseChapterImagesHtml, } from './parsers';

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
    parseChapters?: (html: string) => any[];
    getGenres?: (html: string) => string[];
    getMeta?: (html: string, label: string) => string;
}

export class MangaReaderExtension {
    protected config: MangaReaderConfig;
    protected defaultUA: string;
    protected client: ExtensionClient;

    constructor(extConfig: ExtensionConfig, mangaReaderConfig: MangaReaderConfig, defaultUA = '') {
        this.config = mangaReaderConfig;
        this.defaultUA = defaultUA;
        this.client = createMangaReader(extConfig, mangaReaderConfig, defaultUA);
    }

    protected async fetchHtml(url: string, userAgent: string): Promise<string> {
        return fetchHtml(url, userAgent || this.defaultUA);
    }

    protected parseCard(html: string, cardClass: string): SearchResult[] {
        return parseCards(html, cardClass);
    }

    protected parseMangaInfo(html: string, identifier: string): MangaInfo {
        return parseMangaInfoHtml(html, identifier);
    }

    protected parseChapterImages(html: string): string[] {
        return parseChapterImagesHtml(html);
    }

    getClient(): ExtensionClient {
        return this.client;
    }
}

export function createMangaReaderExtension(extConfig: ExtensionConfig, mangaReaderConfig: MangaReaderConfig, defaultUA: string): ExtensionClient {
    return createMangaReader(extConfig, mangaReaderConfig, defaultUA);
}

export { dedupe, parseCards, parseMangaInfoHtml, parseChapterImagesHtml, fetchHtml };
export { createMangaReader };