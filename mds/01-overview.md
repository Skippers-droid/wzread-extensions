# Overview — WZRead Extension System

WZRead extensions run inside the app's Web Worker. They parse HTML with **cheerio** instead of regex or DOMParser, and are bundled at build time with esbuild.

## Runtime Environment

Extensions run in a Web Worker. This means:

- **No `require()` or Node builtins** — calling `require('...')` throws `require(...) is not available in the extension worker`.
- **No DOM / DOMParser** — the worker has no browser DOM.
- **No `window` or `document`** in module scope (they are only available inside the `startBrowserHost()` message handler).
- **Global `fetch`** is proxied to Rust (CORS-free) via `extension_fetch`. Do not replace the worker's global `fetch`.
- Your extension bundle is evaluated as `new Function('module', 'exports', 'require', script)`.
- The entry must export a client object with a `.call(method, params)` method (via `module.exports.default` or `module.exports`).
- Extensions end with `client.startBrowserHost()`, which sets up `onmessage` / `postMessage` communication with the Rust host.

## Bundle Output Convention

- Output path: `bundled-extensions/<kind>/<id>/index.cjs`
- Manifest: `bundled-extensions/wzread.mf.json` with `scriptPath: "<kind>/<id>/index.cjs"`
- Supported kinds: `comic`, `novel`, `anime`

## Site Allowlisting

Each extension config **must** declare either `site` (string) or `sites` (string[]):

```ts
site: 'example.com',           // single allowed host
sites: ['example.com', 'foo.com'], // multiple allowed hosts
```

- Extensions without `site` or `sites` **fail to load** at install time.
- Fetches to hosts **not** in the allowed list are **blocked** and logged, and a site-violation event is emitted to the frontend.
