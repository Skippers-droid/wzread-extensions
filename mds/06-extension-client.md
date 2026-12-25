# ExtensionClient API

```ts
class ExtensionClient {
    constructor(config: ExtensionConfig, userAgent?: string);

    // Getters
    getId(): string;
    getName(): string;
    getVersion(): string;
    getDescription(): string;
    getAuthor(): string;
    getCover(): string;
    getIcon(): string;
    getKind(): string;
    getUserAgent(): string;
    setUserAgent(ua: string): void;

    // Register handlers
    setSearch(fn: SeriesFunc): void;
    setGetPopular(fn: PaginatedFunc): void;
    setGetLatest(fn: PaginatedFunc): void;
    setGetFiltered(fn: GetFilteredFunc): void;
    setGetPagination(fn: GetPaginationFunc): void;
    setMangaInfo(fn: GetSeriesFunc): void;
    setChapterImages(fn: ChapterImagesFunc): void;
    setNovelInfo(fn: NovelInfoFunc): void;
    setNovelChapter(fn: NovelChapterFunc): void;
    setEpisodeStreams(fn: EpisodeStreamsFunc): void;

    // Called by the worker host
    async call(method: string, params: any[]): Promise<any>;
    startBrowserHost(): void;
}
```

## Handler Function Types

```ts
type SeriesFunc = (query: string, userAgent: string) => Promise<{
    data: SearchResult[];
    total: number;
    page: number;
    per_page: number;
    has_more: boolean;
}>;

type PaginatedFunc = (userAgent: string, page?: number) => Promise<{
    data: SearchResult[];
    total: number;
    page: number;
    per_page: number;
    has_more: boolean;
}>;

type GetSeriesFunc = (identifier: string, userAgent: string) => Promise<MangaInfo>;

type NovelInfoFunc = (identifier: string, userAgent: string) => Promise<NovelInfo>;

type NovelChapterFunc = (id: string, userAgent: string, chapter: string) => Promise<NovelChapterContent>;

type ChapterImagesFunc = (id: string, userAgent: string, chapter: string, page?: number, perPage?: number) => Promise<ChapterImages>;

type EpisodeStreamsFunc = (id: string, userAgent: string, chapter: string) => Promise<EpisodeStreamsResult>;

type GetFilteredFunc = (filter: string, userAgent: string, page?: number) => Promise<{
    data: SearchResult[];
    total: number;
    page: number;
    per_page: number;
    has_more: boolean;
}>;

type GetPaginationFunc = (userAgent: string, page?: number) => Promise<{
    data: SearchResult[];
    total: number;
    page: number;
    per_page: number;
    has_more: boolean;
}>;
```

## `call` Method Dispatch Table

| Method | Params | Returns |
|--------|--------|---------|
| `search` | `[query, ua]` | `PageResult<SearchResult>` |
| `getPopular` | `[ua, page]` | `PageResult<SearchResult>` |
| `getLatest` | `[ua, page]` | `PageResult<SearchResult>` |
| `getFiltered` | `[filter, ua, page]` | `PageResult<SearchResult>` |
| `getPagination` | `[ua, page]` | `PageResult<SearchResult>` |
| `manga_info` | `[id, ua]` | `MangaInfo` |
| `novel_info` / `novelInfo` | `[id, ua]` | `NovelInfo` (falls back to `mangaInfo`) |
| `get_novel_chapter` / `novel_chapter` / `novelChapter` | `[id, ua, chapter]` | `NovelChapterContent` |
| `get_chapter_images` | `[id, ua, chapter, page?, perPage?]` | `ChapterImages` |
| `get_episode_streams` / `episodeStreams` | `[id, ua, chapter]` | `EpisodeStreamsResult` |
| `extension_info` | `[]` | Extension metadata object |

## `startBrowserHost()`

Checks that `globalThis` has `postMessage` and no `document` (i.e. running in a worker), then sets `onmessage` to handle incoming RPC calls from the Rust host. Each call invokes `this.call(data.method, params)` and posts back `{ id, result }` or `{ id, error }`.
