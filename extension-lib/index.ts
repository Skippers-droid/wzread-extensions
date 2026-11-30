export interface ExtensionConfig {
  id: string;
  name: string;
  version: string;
  description: string;
  author: string;
  cover: string;
  icon?: string;
}

export interface SearchResult {
  id: string;
  slug: string;
  title: string;
  cover: string;
  status: string;
  type: string;
}

export interface ChapterInfo {
  number: number;
  slug: string;
  title: string;
  date: string;
  url: string;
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

export type ChapterImagesFunc = (
  chapterId: string,
  userAgent: string,
  chapter: string,
  page?: number,
  perPage?: number,
) => Promise<ChapterImages>;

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

export interface ExtensionFunctions {
  search?: SeriesFunc;
  getPopular?: PaginatedFunc;
  getLatest?: PaginatedFunc;
  getFiltered?: GetFilteredFunc;
  mangaInfo?: GetSeriesFunc;
  chapterImages?: ChapterImagesFunc;
}

export class ExtensionClient {
  private config: ExtensionConfig;
  private functions: ExtensionFunctions = {};
  private userAgent: string;

  constructor(config: ExtensionConfig, userAgent?: string) {
    this.config = config;
    this.userAgent = userAgent ?? '';
  }

  getId(): string {
    return this.config.id;
  }

  getName(): string {
    return this.config.name;
  }

  getVersion(): string {
    return this.config.version;
  }

  getDescription(): string {
    return this.config.description;
  }

  getAuthor(): string {
    return this.config.author;
  }

  getCover(): string {
    return this.config.cover;
  }

  getUserAgent(): string {
    return this.userAgent;
  }

  setUserAgent(ua: string): void {
    this.userAgent = ua;
  }

  setSearch(fn: SeriesFunc): void {
    this.functions.search = fn;
  }

  setGetPopular(fn: PaginatedFunc): void {
    this.functions.getPopular = fn;
  }

  setGetLatest(fn: PaginatedFunc): void {
    this.functions.getLatest = fn;
  }

  setGetFiltered(fn: GetFilteredFunc): void {
    this.functions.getFiltered = fn;
  }

  setMangaInfo(fn: GetSeriesFunc): void {
    this.functions.mangaInfo = fn;
  }

  setChapterImages(fn: ChapterImagesFunc): void {
    this.functions.chapterImages = fn;
  }

  async call(method: string, params: any[]): Promise<any> {
    const ua = this.userAgent;

    switch (method) {
      case 'search':
        return await this.functions.search?.(params[0] || '', ua);
      case 'getPopular':
        return await this.functions.getPopular?.(ua, params[0] || 1);
      case 'getLatest':
        return await this.functions.getLatest?.(ua, params[0] || 1);
      case 'getFiltered':
        return await this.functions.getFiltered?.(
          params[0] || '',
          ua,
          params[2] ?? params[1] ?? 1, // page
        );
      case 'manga_info':
        return await this.functions.mangaInfo?.(params[0] || '', ua);
      case 'get_chapter_images':
        return await this.functions.chapterImages?.(
          params[0] || '',
          ua,
          params[1] || '',    // chapter (e.g. "chapter-56")
          params[2] || 1,     // page
          params[3] || 5,     // per_page
        );
      case 'extension_info':
        return {
          id: this.config.id,
          name: this.config.name,
          version: this.config.version,
          description: this.config.description,
          author: this.config.author,
          cover: this.config.cover,
          icon: this.config.icon,
        };
      default:
        throw new Error(`Unknown method: ${method}`);
    }
  }

  /**
   * Run as a JSON-RPC server over stdin/stdout.
   * Reads JSON-RPC requests from stdin, dispatches to registered functions,
   * and writes results to stdout.
   */
  async runRpcServer(): Promise<void> {
    const readline = require('readline');
    const rl = readline.createInterface({
      input: process.stdin,
      output: process.stdout,
      terminal: false,
    });

    for await (const line of rl) {
      const trimmed = line.trim();
      if (!trimmed) continue;

      try {
        const request = JSON.parse(trimmed);
        const method = request.method;
        const params = request.params || [];
        const id = request.id;

        let result: any;
        try {
          result = await this.call(method, params);
        } catch (err: any) {
          const errorResponse = {
            jsonrpc: '2.0',
            error: { code: -32603, message: err.message },
            id,
          };
          process.stdout.write(JSON.stringify(errorResponse) + '\n');
          continue;
        }

        const response = {
          jsonrpc: '2.0',
          result,
          id,
        };
        process.stdout.write(JSON.stringify(response) + '\n');
      } catch (err: any) {
        const errorResponse = {
          jsonrpc: '2.0',
          error: { code: -32700, message: err.message },
          id: null,
        };
        process.stdout.write(JSON.stringify(errorResponse) + '\n');
      }
    }
  }
}
