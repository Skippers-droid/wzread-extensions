# Important Rules

1. **Never `import` or `require`** `fetchHtml`, `fetchJson`, `loadHtml`, etc. They are injected as globals by the build process.
2. **Never use `DOMParser`, `window`, or `document`** at module scope (the worker has no DOM).
3. **Always declare `site` or `sites`** in the extension config; extensions without one fail to load.
4. **Always call `client.startBrowserHost()`** at the end of the file.
5. **Always export `handleCall`, `client`, `config`, and `export default client`.**
6. **Fetches are restricted to declared sites.** Out-of-site fetch attempts are blocked and reported with a frontend notification.
7. **The bundle output must contain:**
   - 0 comment lines
   - 0 `require()` calls
   - 0 `node:` builtins
   - 0 `DOMParser` mentions
   - A working `extension_info()` export
