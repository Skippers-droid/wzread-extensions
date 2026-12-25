# File Layout

```
New folder/
├── extension-lib/                 # Shared library (bundled into every extension)
│   ├── index.ts                   # Barrel re-exports
│   ├── lib.ts                     # Core types + ExtensionClient + MangaReader helper
│   ├── helpers.ts                 # Global helpers (fetchHtml, loadHtml, etc.)
│   ├── parsers.ts                 # Cheerio-based default parsers
│   ├── mangareader.ts             # createMangaReaderExtension factory
│   └── node-fetch-shim.ts         # Aliases node-fetch to runtime fetch
├── extensions/
│   ├── comic/
│   │   ├── aquamanga/
│   │   │   └── index.ts
│   │   ├── asurascans/
│   │   │   └── index.ts
│   │   ├── asurascans-novel/      # (novel kind, actually under novel/)
│   │   ├── kingofshojo/
│   │   │   └── index.ts
│   │   ├── qimanga/
│   │   │   └── index.ts
│   │   ├── roliascan/
│   │   │   └── index.ts
│   │   ├── thunderscans/
│   │   │   └── index.ts
│   │   ├── vortexscans/
│   │   │   └── index.ts
│   │   └── webtoon/
│   │       └── index.ts
│   ├── novel/
│   │   └── asurascans-novel/
│   │       └── index.ts
│   └── anime/
│       ├── anikoto/
│       │   └── index.ts
│       └── kuroko/
│           └── index.ts
├── bundled-extensions/            # Build output
│   ├── comic/<id>/index.cjs
│   ├── novel/<id>/index.cjs
│   ├── anime/<id>/index.cjs
│   └── wzread.mf.json
├── bundle-extension.cjs           # esbuild-based bundler
├── extension.maker.json           # Builder config
├── package.json
├── tsconfig.json
├── tester.cjs                     # Bundle tester
└── mds/                           # This documentation
```

> Note: `extensions/anime/anidream` and `extensions/anime/aniwatch` were removed (their orphaned tests were deleted). `extension-lib/anime.ts` was deleted because nothing imported it.
