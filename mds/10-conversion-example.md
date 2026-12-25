# Example: Converting an Extension

1. Create `extensions/comic/<id>/index.ts`.
2. Add `site` or `sites` to the `ExtensionConfig`.
3. Use global `fetchHtml` / `fetchJson` instead of importing them.
4. Use `loadHtml` (cheerio) instead of `DOMParser`.
5. End the file with `client.startBrowserHost()`.
6. Run `node bundle-extension.cjs` and verify 0 warnings.

## Before (regex / DOMParser)

```ts
// OLD: uses DOMParser and regex — not allowed in worker
const parser = new DOMParser();
const doc = parser.parseFromString(html, 'text/html');
```

## After (cheerio + globals)

```ts
import {
  ExtensionClient,
  ExtensionConfig,
  SearchResult,
  MangaInfo,
  ChapterImages,
  loadHtml,
  htmlText,
  imageSrc,
  fetchHtml,
} from '@extension-lib';

const config: ExtensionConfig = {
    id: 'mysite',
    kind: 'comic',
    name: 'My Site',
    version: '1.0.0',
    description: 'Reads from mysite.com',
    author: 'you',
    site: 'mysite.com',
};

const client = new ExtensionClient(config);

async function search(query: string, userAgent: string) {
    const html = await fetchHtml(`https://mysite.com/search?q=${encodeURIComponent(query)}`, userAgent);
    const $ = loadHtml(html);
    // ... parse with cheerio
}

// ... register handlers ...

client.startBrowserHost();
```
