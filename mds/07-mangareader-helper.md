# MangaReader Helper (`createMangaReaderExtension`)

For sites that follow a standard WordPress/manga structure, use `createMangaReaderExtension` instead of wiring everything by hand. It is exported from `@extension-lib/mangareader`.

## Signature

```ts
interface MangaReaderConfig {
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

function createMangaReaderExtension(
    config: MangaReaderConfig,
    extConfig: ExtensionConfig,
    defaultUA: string
): ExtensionClient;
```

## Example

```ts
import { createMangaReaderExtension, ExtensionConfig } from '@extension-lib';

const config: ExtensionConfig = {
    id: 'mysite',
    kind: 'comic',
    name: 'My Site',
    version: '1.0.0',
    description: 'Reads from mysite.com',
    author: 'you',
    site: 'mysite.com',
};

const client = createMangaReaderExtension(
    {
        baseUrl: 'https://mysite.com',
        cardClass: 'bs',
        searchUrl: (q) => `https://mysite.com/?s=${encodeURIComponent(q)}`,
        mangaUrl: (id) => `https://mysite.com/comics/${id}/`,
        chapterUrl: (id, ch) => `https://mysite.com/${id}-chapter-${ch}/`,
    },
    config,
    'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Safari/537.36'
);

export async function handleCall(method: string, params: any[]): Promise<any> {
    return client.call(method, params);
}

export { client, config };
export default client;

client.startBrowserHost();
```

The factory automatically wires `search`, `getPopular`, `getLatest`, `getPagination`, `getFiltered`, `mangaInfo`, and `getChapterImages` using `fetchHtml`, `loadHtml`, and the bundled cheerio-based default parsers (`parseCards`, `parseMangaInfo`, `parseChapterImages`, `parseChapters`).

See `extensions/comic/thunderscans/index.ts` and `extensions/comic/vortexscans/index.ts` for full examples — one uses cheerio manually, the other uses a JSON API.
