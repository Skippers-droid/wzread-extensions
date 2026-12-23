# WZRead Extension Repository

This repository builds WZRead comic/novel/anime extensions. It uses TypeScript source extensions under `extensions/` that are bundled by `bundle-extension.cjs` into `bundled-extensions/` as `.cjs` files, plus a `wzread.mf.json` manifest.

## Repository Layout

```
template/madara/madara.js          # General Madara base class (Keiyoushi-style, not site-specific)
extensions/comic/aquamanga/index.ts  # Aqua Manga comic extension (extends Madara)
extension-lib/                     # Shared library (lib.ts, index.ts, mangareader.ts, anime.ts)
extensions/
  comic/                           # Comic extension sources (<id>/index.ts)
  anime/                           # Anime extension sources (<id>/index.ts)
  novel/                           # Novel extension sources (<id>/index.ts)
bundled-extensions/                # Built output (<kind>/<id>/index.cjs + images)
  wzread.mf.json                   # Extension manifest consumed by WZRead app
test/                              # Mocha tests (<kind>/<id>/<id>.test.ts)
bundle-extension.cjs               # Build script (TS -> CJS bundler)
extension.maker.json               # Build configuration
package.json / tsconfig.json       # Project config
AGENTS.md                          # This file
```

## Core Library (`extension-lib/`)

- `lib.ts` — Defines `ExtensionConfig`, `ExtensionClient`, `SearchResult`, `MangaInfo`, `ChapterInfo`, `ChapterImages`, function types (`SeriesFunc`, `GetSeriesFunc`, `ChapterImagesFunc`, etc.), and `createMangaReaderExtension()`.
- `mangareader.ts` — `MangaReaderExtension` class and `createMangaReaderExtension()` factory.
- `anime.ts` — Anime-specific helpers (`EpisodeStream`, `parseFlwItem`, `parseEpisodeList`, `parseEpisodeServers`, etc.).
- `index.ts` — Re-exports everything from `lib.ts`, `mangareader.ts`, and `anime.ts`.

## Madara Template (`template/madara/madara.js`)

A general-purpose Madara base class (based on keiyoushi MadaraBase / Madara). It is **not** tied to any single site. Subclasses set the selectors and chapterMode for their target site.

Constructor takes `baseUrl` only. Provides:

- `searchManga(query)` — POSTs to `wp-admin/admin-ajax.php` (`action=aqua_search_manga`, `nonce=98821e9dd0`).
- `getMangaDetails(url)` — Parses title, cover, description, rating, bookmarks, views, status, type, author, artist, released, last_update, chapters count, genres.
- `getChapters(url)` — Parses chapter list, sorted newest first.
- `getChapterImages(url)` — Parses reader page images.
- `parseChapterList(document, mangaPath)` — Override for custom chapter parsing.
- `chapterFromElement(element, mangaPath)` — Override for custom chapter item parsing.
- `parsePages(document)` — Override for custom image parsing.
- `imageFromElement(element)` — Extracts image URL from element (supports data-src, data-lazy-src, etc.).
- `toStatus(value)` — Maps status text to `completed`/`ongoing`/`on_hiatus`/`cancelled`/`unknown`.
- `parseChapterDate(date)` — Parses relative dates to epoch ms.
- `fetchText(url)` — Fetch with same-origin credentials.

Subclass selectors (overridable):
- `archiveSelector`, `searchCardSelector`, `archiveUrlSelector`
- `mangaDetailsSelectorTitle`, `mangaDetailsSelectorAuthor`, `mangaDetailsSelectorArtist`
- `mangaDetailsSelectorStatus`, `mangaDetailsSelectorDescription`, `mangaDetailsSelectorThumbnail`
- `mangaDetailsSelectorGenre`, `mangaDetailsSelectorTag`, `seriesTypeSelector`, `altNameSelector`
- `chapterListSelector`, `chapterNameSelector`, `chapterUrlSelector`, `chapterDateSelector`
- `pageListParseSelector`, `filterGenresSelector`
- `chapterMode`: `'MangaPage'` | `'AdminAjax'` | `'AdminAjaxGetChapters'` | `'MangaAjax'` | `'MangaAjaxPaginated'` | `'MangaAjaxQuery'`

## Extension Pattern (`extensions/<kind>/<id>/index.ts`)

Every extension follows this structure:

```ts
import Madara from '../../../template/madara/madara';

class MyExtension extends Madara {
  constructor() {
    super('https://example.com');
    // Set site-specific selectors here
    this.mangaDetailsSelectorTitle = 'h1.title';
    this.chapterListSelector = 'a.chapter-link';
    // etc.
  }

  async search(query: string) {
    return this.searchManga(query);
  }

  async mangaInfo(url: string) {
    return this.getMangaDetails(url);
  }

  async chapters(url: string) {
    return this.getChapters(url);
  }

  async chapterImages(url: string) {
    return this.getChapterImages(url);
  }
}

export default MyExtension;
```

For full WZRead `ExtensionClient` integration (search, mangaInfo, getChapterImages with pagination, etc.), wrap the Madara calls in the `ExtensionClient` function pattern as seen in `extensions/comic/asurascans/index.ts`.

## Aqua Manga Extension

Source: `extensions/comic/aquamanga/index.ts` — extends `Madara` with `baseUrl = 'https://aquamanga.io'` and Aqua Manga-specific selectors. Exposes `search()`, `mangaInfo()`, `chapters()`, `chapterImages()`.

## Adding a New Comic Extension

1. Create `extensions/comic/<id>/index.ts` extending `Madara`.
2. Set site-specific selectors in the constructor.
3. Optionally add `extensions/comic/<id>/extension_icon.png`.
4. Add a test at `test/comic/<id>/<id>.test.ts`.
5. Run `node bundle-extension.cjs` to build.

## Commands

- `npm run build` — Run `bundle-extension.cjs` to build all extensions.
- `npm run check` — TypeScript type check (`tsc --noEmit`).
- `npm test` — Run Mocha tests.

## Key Conventions

- Extension `id` is the folder name under `extensions/<kind>/`.
- Bundled output path: `bundled-extensions/<kind>/<id>/index.cjs`.
- Manifest entry `scriptPath`: `<kind>/<id>/index.cjs`.
- Extensions are bundled into a single `.cjs` with `@extension-lib` inlined.
- `client.startBrowserHost()` enables Web Worker message-based invocation.
- The WZRead app consumes `wzread.mf.json` and loads `scriptPath` URLs.