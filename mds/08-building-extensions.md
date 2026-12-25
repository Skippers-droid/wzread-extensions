# Building Extensions

Extensions are bundled at build time with **esbuild** (v0.28.2, Node v20.20.2) via `bundle-extension.cjs`. Cheerio cannot be `require`d at runtime, so it is inlined at build time.

## Install Dependencies

```powershell
npm install
```

## Run the Builder

```powershell
node bundle-extension.cjs
```

## `extension.maker.json`

```json
{
  "extensionsDir": "./extension",
  "outputDir": "./bundled-extensions",
  "targetDir": "./target",
  "binariesDir": "./bin",
  "concurrency": 8,
  "buildTimeoutMs": 3600000,
  "skipUnchanged": true,
  "mode": "build",
  "platform": "windows",
  "githubRepo": null
}
```

| Field | Description |
|-------|-------------|
| `extensionsDir` | Source extensions directory (default `./extension`). |
| `outputDir` | Output directory for bundles (default `./bundled-extensions`). |
| `concurrency` | Parallel esbuild builds (default `8`). |
| `skipUnchanged` | Skip re-bundling unchanged extensions (default `true`). |
| `mode` | `build`, `assemble`, or `download` (default `build`). |
| `githubRepo` | Required for `download` mode. |

## esbuild Options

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
  logLevel: 'silent',
}
```

- `platform: 'browser'` selects cheerio's browser export condition and avoids Node builtins.
- `format: 'cjs'` is required because the worker wraps the script as `new Function('module', 'exports', 'require', script)`.
- `node-fetch` is aliased to a shim that redirects to the runtime `fetch`.
- Multi-file extensions are supported via synthetic entry imports.

## Build Guarantees

Each output bundle is verified to contain:

- **0 comment lines** (`legalComments: 'none'`)
- **0 `require()` calls**
- **0 `node:` builtins**
- **0 `DOMParser` mentions**
- A working `extension_info()` export

## Output Layout

```
bundled-extensions/
├── comic/
│   └── <id>/
│       └── index.cjs
├── novel/
├── anime/
└── wzread.mf.json
```

The manifest (`wzread.mf.json`) lists each extension with `scriptPath: "<kind>/<id>/index.cjs"` and optional `site`/`sites`.
