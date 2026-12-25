# agents.md — WZRead Extension System Guide for AI Agents

This is a detailed reference for AI agents working on the WZRead extensions repository (`C:\Users\whitz\Downloads\New folder`) and the WZRead app (`C:\Users\whitz\Downloads\WZREAD-main`). It covers the extension library, build system, app-side runtime, site allowlisting, backup/migrate features, and common tasks.

---

## Repository Layout

### Extensions Repo (`C:\Users\whitz\Downloads\New folder`)

```
New folder/
├── extension-lib/                 # Shared library, bundled into every extension
│   ├── index.ts                   # Barrel re-exports
│   ├── lib.ts                     # Core types + ExtensionClient + MangaReader helper
│   ├── helpers.ts                 # Global helpers (fetchHtml, loadHtml, etc.)
│   ├── parsers.ts                 # Cheerio-based default parsers
│   ├── mangareader.ts             # createMangaReaderExtension factory
│   └── node-fetch-shim.ts         # Aliases node-fetch to runtime fetch
├── extensions/
│   ├── comic/
│   │   ├── aquamanga/index.ts
│   │   ├── asurascans/index.ts
│   │   ├── kingofshojo/index.ts
│   │   ├── qimanga/index.ts
│   │   ├── roliascan/index.ts
│   │   ├── thunderscans/index.ts
│   │   ├── vortexscans/index.ts
│   │   └── webtoon/index.ts
│   ├── novel/
│   │   └── asurascans-novel/index.ts
│   └── anime/
│       ├── anikoto/index.ts
│       └── kuroko/index.ts
├── bundled-extensions/            # Build output (generated)
├── bundle-extension.cjs           # esbuild-based bundler
├── extension.maker.json           # Builder config
├── package.json                   # cheerio@^1.2.0, esbuild@^0.28.2
├── tsconfig.json
├── tester.cjs                     # Bundle tester
├── EXTENSION_DOCS.md              # Legacy combined docs (superseded by mds/)
└── mds/                           # Separated markdown docs
    ├── 01-overview.md
    ├── 02-entry-point.md
    ├── 03-config-reference.md
    ├── 04-result-types.md
    ├── 05-global-helpers.md
    ├── 06-extension-client.md
    ├── 07-mangareader-helper.md
    ├── 08-building-extensions.md
    ├── 09-file-layout.md
    ├── 10-conversion-example.md
    ├── 11-testing.md
    └── 12-important-rules.md
```

### WZRead App (`C:\Users\whitz\Downloads\WZREAD-main`)

Key app-side files for extensions:

| File | Purpose |
|------|---------|
| `src/extension-worker.ts` | Web Worker runtime contract. Evaluates `.cjs` as `new Function('module','exports','require',script)`. `require` throws. Global `fetch` proxied to Rust. |
| `crates/extension/src/http_proxy.rs` | `EXTENSION_ALLOWED_SITES` registry, `site_allowed`, `emit_site_violation`, site validation in `extension_fetch`. |
| `src-tauri/src/extension/handler.rs` | Populates `site`/`sites` at load, rejects extensions without a site. |
| `src-tauri/src/extension/extension_ops.rs` | Validates site at install time. |
| `src-tauri/src/lib.rs` | Tauri app, command registrations, Supabase register/sync/restore. |
| `src-tauri/src/services/backup_service.rs` | Backup/restore/import, `auto_migrate`, `import_bookmarks`, `delete_unmigrated_comic`. |
| `src-tauri/src/commands/events/backup_event.rs` | Dispatches backup operations. |
| `src/components/ui/form/backupRestoreForm.tsx` | Backup/restore/import/migrate UI + bookmark import dropzone. |
| `src/components/ui/form/unmigratedMangaList.tsx` | Unmigrated comics list + delete per comic. |
| `src/components/service/hooks/backup/useBackup.ts` | Backup hooks (`fetchBackupData`, `restoreBackup`, `importBackupManga`, `autoMigrate`, `importBookmarks`, `deleteUnmigratedComic`, `fetchUnassignedComics`). |
| `supabase/functions/register/index.ts` | Supabase edge function for device registration. |

---

## Extension Runtime Contract

### How Extensions Are Loaded

1. Extension `.cjs` bundle is evaluated as `new Function('module', 'exports', 'require', script)`.
2. `require` throws for all packages (no Node builtins).
3. Worker has no DOM/DOMParser.
4. Global `fetch` is proxied to Rust via `extension_fetch` (CORS-free). Must not be replaced.
5. Entry must export `module.exports.default` (or `module.exports`) as a client with `.call(method, params)`.
6. Extensions end with `client.startBrowserHost()`.

### Site Allowlisting (App-Side)

- Each extension config must declare `site` (string) or `sites` (string[]).
- Extensions without a site are refused at load time (`handler.rs`).
- Fetches to non-allowed hosts are blocked and logged (`http_proxy.rs`), and a site-violation event is emitted.
- Site is validated at install time (`extension_ops.rs`).

### Allowed Fetch Hosts

Declared in `ExtensionConfig.site` / `ExtensionConfig.sites`. Example:

```ts
site: 'aquamanga.com',
sites: ['aquamanga.com', 'www.aquamanga.com'],
```

---

## Extension Library (`extension-lib/`)

### Global Helpers (available without import)

Installed on `globalThis` by `helpers.ts`:

| Category | Helpers |
|----------|---------|
| Fetching | `fetchHtml`, `fetchText`, `fetchJson`, `fetchPost`, `fetchForm`, `request` |
| Cheerio | `loadHtml`, `htmlText`, `firstAttr`, `imageSrc`, `pick`, `pickText`, `absUrl`, `decodeHtmlEntities`, `stripTags` |
| Utilities | `matchAll`, `dedupe`, `paginate`, `isNotFound`, `DEFAULT_USER_AGENT`, `HttpError` |

**Rule:** Never `import` or `require` these. They are globals.

### Core Types (`lib.ts`)

- `ExtensionConfig` — `id`, `name`, `version`, `description`, `author`, `kind?`, `cover?`, `icon?`, `site?`, `sites?`
- `SearchResult`, `ChapterInfo`, `MangaInfo`, `ChapterImages`, `NovelInfo`, `NovelChapterContent`, `EpisodeStream`, `EpisodeStreamsResult`
- `ExtensionClient` — class with `setSearch`, `setGetPopular`, `setGetLatest`, `setGetFiltered`, `setGetPagination`, `setMangaInfo`, `setChapterImages`, `setNovelInfo`, `setNovelChapter`, `setEpisodeStreams`, `call(method, params)`, `startBrowserHost()`
- `createMangaReaderExtension(config, extConfig, defaultUA)` — factory for standard WordPress/manga sites

### `ExtensionClient.call` Dispatch Table

| Method | Params | Returns |
|--------|--------|---------|
| `search` | `[query, ua]` | `PageResult<SearchResult>` |
| `getPopular` | `[ua, page]` | `PageResult<SearchResult>` |
| `getLatest` | `[ua, page]` | `PageResult<SearchResult>` |
| `getFiltered` | `[filter, ua, page]` | `PageResult<SearchResult>` |
| `getPagination` | `[ua, page]` | `PageResult<SearchResult>` |
| `manga_info` | `[id, ua]` | `MangaInfo` |
| `novel_info` / `novelInfo` | `[id, ua]` | `NovelInfo` |
| `get_novel_chapter` / `novel_chapter` / `novelChapter` | `[id, ua, chapter]` | `NovelChapterContent` |
| `get_chapter_images` | `[id, ua, chapter, page?, perPage?]` | `ChapterImages` |
| `get_episode_streams` / `episodeStreams` | `[id, ua, chapter]` | `EpisodeStreamsResult` |
| `extension_info` | `[]` | Extension metadata object |

---

## Build System

### `bundle-extension.cjs`

Uses esbuild with these options:

```js
{
  bundle: true,
  format: 'cjs',
  platform: 'browser',
  target: 'es2020',
  minifySyntax: true,
  minifyWhitespace: true,
  legalComments: 'none',
  conditions: ['browser'],
  alias: {
    '@extension-lib': '<path>/extension-lib/index.ts',
    'node-fetch': '<path>/extension-lib/node-fetch-shim.ts',
  },
}
```

- `platform: 'browser'` selects cheerio's browser export condition, avoids Node builtins.
- `format: 'cjs'` required (worker wraps as `new Function`).
- `node-fetch` aliased to shim redirecting to runtime `fetch`.
- Multi-file extensions supported via synthetic entry imports.

### Build Guarantees (verified per bundle)

- 0 comment lines
- 0 `require()` calls
- 0 `node:` builtins
- 0 `DOMParser` mentions
- Working `extension_info()` export

### Commands

```powershell
# Install deps
npm install

# Build all extensions
node bundle-extension.cjs

# Type check (offline, reliable)
npx tsc --noEmit

# Test a built bundle
node tester.cjs
```

### `extension.maker.json`

```json
{
  "extensionsDir": "./extension",
  "outputDir": "./bundled-extensions",
  "concurrency": 8,
  "skipUnchanged": true,
  "mode": "build",
  "githubRepo": null
}
```

### Output Path Convention

`bundled-extensions/<kind>/<id>/index.cjs`
Manifest: `bundled-extensions/wzread.mf.json` with `scriptPath: "<kind>/<id>/index.cjs"`

---

## Adding a New Extension

1. Create `extensions/<kind>/<id>/index.ts`.
2. Define `ExtensionConfig` with `id`, `name`, `version`, `description`, `author`, `kind`, and `site`/`sites`.
3. Instantiate `ExtensionClient(config)`.
4. Implement async handler functions (`search`, `mangaInfo`, `getChapterImages`, etc.).
5. Register with `client.setSearch(...)`, etc.
6. Export `handleCall`, `client`, `config`, `export default client`.
7. Call `client.startBrowserHost()`.
8. Run `node bundle-extension.cjs` and `npx tsc --noEmit`.

### Minimal Extension Template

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
    id: 'myextension',
    kind: 'comic',
    name: 'My Extension',
    version: '1.0.0',
    description: 'Reads comics from example.com',
    author: 'you',
    site: 'example.com',
};

const client = new ExtensionClient(config);

async function search(query: string, userAgent: string) {
    const html = await fetchHtml(`https://example.com/search?q=${encodeURIComponent(query)}`, userAgent);
    const $ = loadHtml(html);
    // parse with cheerio...
    return { data: [], total: 0, page: 1, per_page: 0, has_more: false };
}

async function mangaInfo(identifier: string, userAgent: string): Promise<MangaInfo> {
    // ...
}

async function getChapterImages(id: string, userAgent: string, chapter = 'chapter-1', page = 1, perPage = 20): Promise<ChapterImages> {
    // ...
}

client.setSearch(search);
client.setMangaInfo(mangaInfo);
client.setChapterImages(getChapterImages);

export async function handleCall(method: string, params: any[]): Promise<any> {
    return client.call(method, params);
}

export { client, config };
export default client;

client.startBrowserHost();
```

---

## Backup / Migrate / Bookmark Import

### App-Side Commands (via `events` dispatcher)

| Operation | Payload | Description |
|-----------|---------|-------------|
| `get_backup_data` | `{ include?: string[] }` | Backup sources, trackers, comics, tags, tracked, reading_history, settings. |
| `restore_backup` | `{ data }` | Restore from backup JSON. |
| `import_backup_manga` | `{ data }` | Import backup manga as unmigrated. |
| `get_unassigned_comics` | `null` | Get comics without extension. |
| `auto_migrate` | `null` | Auto-assign unmigrated comics to extensions by ext_id/title. Creates "Migrated" tag for assigned comics. |
| `import_bookmarks` | `{ html }` | Import Netscape bookmarks HTML as unmigrated comics. |
| `delete_unmigrated_comic` | `{ comic_id }` | Delete an unmigrated comic. |

### Frontend UI (`backupRestoreForm.tsx`)

- **Backup tab:** Choose categories, download JSON.
- **Restore tab:** Drop or choose backup JSON.
- **Import tab:** Drop or choose JSON (unmigrated comics).
- **Migrate tab:** Run auto-migrate; shows per-kind tabs (comic/novel/anime).
- **Import Bookmarks section (in Migrate tab):** Drop or choose Netscape bookmarks HTML (`.html`).

### Bookmark Import Behavior

- Parses `<A HREF="url">title</a>` links from Netscape bookmarks HTML.
- Creates comics with `extension_id=""` (unmigrated).
- **Always remains unmigrated** regardless of extension site matches. User must run "Migrate" separately.

---

## Supabase Edge Function

### Location

`supabase/functions/register/index.ts`

### Purpose

Device registration. Accepts `email` and `device_name`, creates a profile, returns `identification` and `auth_url`.

### Deployment

```powershell
supabase login
supabase link --project-ref <PROJECT_REF>
supabase functions deploy register --use-api
```

- `--use-api` bundles server-side without Docker (works on Windows).
- Requires `SUPABASE_URL` and `SUPABASE_SERVICE_ROLE_KEY` env vars in the Supabase project.

### Authentication Flow

1. Client calls `supabase_register(email, device_name)`.
2. Edge function waits 5 seconds (proof of work), upserts profile, returns `auth_url`.
3. User pastes `auth_url` on other devices to sync.

### App-Side Supabase Commands

| Command | Description |
|---------|-------------|
| `supabase_register` | Register device, store identification/auth_url. |
| `supabase_status` | Check registration status. |
| `supabase_sync` | Sync backup data to Supabase. |
| `supabase_restore` | Restore backup data from Supabase. |

---

## Common Tasks & Gotchas

### Adding `site` to an extension

Edit `extensions/<kind>/<id>/index.ts` config:

```ts
const config: ExtensionConfig = {
    id: 'myext',
    site: 'example.com',   // required
    sites: ['example.com'], // optional alternative
    // ...
};
```

### Debugging bundle failures

- Run `npx tsc --noEmit` first (offline type check).
- Check esbuild error output for `require`, `node:`, or `DOMParser`.
- Verify `legalComments: 'none'` strips comments.
- Verify `@extension-lib` and `node-fetch` aliases resolve.

### Cheerio in worker

- Cheerio is bundled at build time (not required at runtime).
- Use `loadHtml(html)` instead of `DOMParser`.
- Do not use `window` or `document` at module scope.

### Modifying shared helpers

- `extension-lib/helpers.ts` — add global helper + `declare global` typing.
- `extension-lib/parsers.ts` — add cheerio-based default parser.
- `extension-lib/lib.ts` — add core type or `ExtensionClient` method.
- Rebuild all extensions after changing shared lib (build state tracks lib hash).

### Testing

- `npx tsc --noEmit` — reliable offline check.
- `node tester.cjs` — tests built bundles (live network).
- Live-network tests may fail on Cloudflare independently of code changes.

---

## Files You Should NOT Modify Unless Necessary

- `src/extension-worker.ts` — runtime contract; breaking it breaks all extensions.
- `bundle-extension.cjs` — build system; changing esbuild options may break guarantees.
- `crates/extension/src/http_proxy.rs` — site allowlisting enforcement.
