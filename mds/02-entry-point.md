# Extension Entry Point

Every extension `index.ts` must follow this structure:

## Required Steps

1. Import `ExtensionClient`, `ExtensionConfig`, and result types from `@extension-lib`.
2. Define a `config: ExtensionConfig` with at least `id`, `name`, `version`, `description`, `author`, `kind`, and `site`/`sites`.
3. Instantiate `const client = new ExtensionClient(config)`.
4. Implement the async functions you want to expose (`search`, `getPopular`, `getLatest`, `getPagination`, `getFiltered`, `mangaInfo`, `getChapterImages`, etc.).
5. Register them with `client.setSearch(...)`, `client.setGetPopular(...)`, etc.
6. Export `handleCall`, `client`, `config`, and `export default client`.
7. Call `client.startBrowserHost()` at the end.

## Minimal Extension Skeleton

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

const BASE_URL = 'https://example.com';

const config: ExtensionConfig = {
  id: 'myextension',
  kind: 'comic',
  name: 'My Extension',
  version: '1.0.0',
  description: 'Reads comics from example.com',
  author: 'you',
  icon: './extension_icon.png',
  site: 'example.com',
};

const client = new ExtensionClient(config);

function uaOf(userAgent: string): string {
  return userAgent && userAgent.trim()
    ? userAgent
    : 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Safari/537.36';
}

async function search(query: string, userAgent: string) {
  const url = `${BASE_URL}/search?q=${encodeURIComponent(query)}`;
  const html = await fetchHtml(url, uaOf(userAgent));
  const $ = loadHtml(html);

  const results: SearchResult[] = [];
  $('.card').each((_i, el) => {
    const card = $(el);
    const a = card.find('a[href]').first();
    const href = a.attr('href') || '';
    const id = href.replace(/^.*\/([^\/]+)\/?$/, '$1');
    const title = htmlText(card.find('.title').first()) || a.attr('title') || '';
    const cover = imageSrc(card.find('img').first());

    if (!id || !title) return;
    results.push({ id, slug: id, title, cover, status: 'Unknown', type: 'Unknown' });
  });

  return { data: results, total: results.length, page: 1, per_page: results.length, has_more: false };
}

async function mangaInfo(identifier: string, userAgent: string): Promise<MangaInfo> {
  const html = await fetchHtml(`${BASE_URL}/comic/${identifier}/`, uaOf(userAgent));
  const $ = loadHtml(html);

  return {
    id: identifier,
    slug: identifier,
    title: htmlText($('h1').first()) || identifier,
    alt_title: '',
    description: htmlText($('.description').first()) || '',
    cover: imageSrc($('.cover img').first()),
    author: '',
    artist: '',
    status: 'Unknown',
    type: 'Unknown',
    genres: [],
    chapters: [],
  };
}

async function getChapterImages(
  id: string,
  userAgent: string,
  chapter = 'chapter-1',
  page = 1,
  perPage = 20,
): Promise<ChapterImages> {
  const url = `${BASE_URL}/comic/${id}/${chapter}/`;
  const html = await fetchHtml(url, uaOf(userAgent));
  const $ = loadHtml(html);

  const images: string[] = [];
  $('#reader img').each((_i, el) => {
    const src = imageSrc($(el));
    if (src && !src.startsWith('data:')) images.push(src);
  });

  const total = images.length;
  const start = (page - 1) * perPage;
  const end = Math.min(start + perPage, total);

  return {
    images: start < total ? images.slice(start, end) : [],
    total,
    page,
    per_page: perPage,
    has_more: end < total,
  };
}

// Register functions with the client
client.setSearch(search);
client.setMangaInfo(mangaInfo);
client.setChapterImages(getChapterImages);

// Optional: setGetPopular, setGetLatest, setGetPagination, setGetFiltered

export async function handleCall(method: string, params: any[]): Promise<any> {
  return client.call(method, params);
}

export { client, config };
export default client;

client.startBrowserHost();
```
