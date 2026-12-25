# Global Helpers

These helpers are installed on `globalThis` by `extension-lib/helpers.ts` and are available in every extension bundle **without importing them**.

## Fetching

| Helper | Signature | Description |
|--------|-----------|-------------|
| `fetchHtml` | `(url, uaOrOpts?) => Promise<string>` | GET a URL and return HTML text. |
| `fetchText` | `(url, uaOrOpts?) => Promise<string>` | GET a URL and return raw text. |
| `fetchJson<T>` | `(url, uaOrOpts?) => Promise<T>` | GET a URL and parse JSON. |
| `fetchPost<T>` | `(url, body, uaOrOpts?) => Promise<T>` | POST JSON body. |
| `fetchForm<T>` | `(url, fields, uaOrOpts?) => Promise<T>` | POST form-encoded body. |
| `request` | `(url, uaOrOpts?, accept?) => Promise<Response>` | Low-level fetch wrapper. |

`uaOrOpts` can be a user-agent string or a `RequestOptions` object:

```ts
interface RequestOptions {
    userAgent?: string;
    headers?: Record<string, string>;
    method?: string;
    body?: string;
    timeoutMs?: number;
}
```

## Cheerio HTML Parsing

| Helper | Signature | Description |
|--------|-----------|-------------|
| `loadHtml` | `(html, options?) => CheerioAPI` | Load HTML into cheerio (like `$`). |
| `htmlText` | `(sel) => string` | Extract trimmed, whitespace-normalized text. |
| `firstAttr` | `(sel, ...names) => string` | First matching attribute value. |
| `imageSrc` | `(sel) => string` | Best image source (`data-src`, `data-lazy-src`, `data-lzl-src`, `data-manga-src`, `data-cfsrc`, `src`); filters out `data:` URIs. |
| `pick` | `$`, `...selectors => Cheerio \| null` | First matching element across selectors. |
| `pickText` | `$`, `...selectors => string` | Text of first matching element. |
| `absUrl` | `(url, base) => string` | Resolve relative URL against base via `new URL()`. |
| `decodeHtmlEntities` | `(value) => string` | Decode `&#xHH;`, `&#N;`, `&amp;`, `&lt;`, `&gt;`, `&quot;`, `&apos;`, `&#39;`, `&nbsp;`. |
| `stripTags` | `(value) => string` | Remove HTML tags and decode entities. |

## Utilities

| Helper | Signature | Description |
|--------|-----------|-------------|
| `matchAll` | `(re, html) => RegExpMatchArray[]` | All regex matches in HTML. |
| `dedupe<T>` | `(items: T[]) => T[]` | Dedupe array of objects by `id` (requires `{ id: string }`). |
| `paginate<T>` | `(items, page?, perPage?) => PageResult<T>` | Slice array into pages. |
| `isNotFound` | `(err) => boolean` | Check if error is a 404 (status === 404 or message includes '404'). |
| `DEFAULT_USER_AGENT` | `string` | Default UA: `Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Safari/537.36` |
| `HttpError` | `class` | Thrown on non-OK HTTP responses; has `.status` and `.url`. |

## Cheerio Types

The following types are also exported: `CheerioAPI`, `Cheerio`, `AnyNode`.

**Rule:** Never `import` or `require` any of these helpers. They are injected as globals by the build process.
