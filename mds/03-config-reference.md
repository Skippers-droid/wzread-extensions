# ExtensionConfig Reference

```ts
export interface ExtensionConfig {
    id: string;
    name: string;
    version: string;
    description: string;
    author: string;
    cover?: string;
    icon?: string;
    kind?: 'comic' | 'novel' | 'anime';
    site?: string;
    sites?: string[];
}
```

| Field | Type | Required | Description |
|-------|------|----------|-------------|
| `id` | `string` | Yes | Unique extension identifier (matches directory name). |
| `name` | `string` | Yes | Human-readable extension name shown in the UI. |
| `version` | `string` | Yes | Semver string (e.g. `1.0.0`). |
| `description` | `string` | Yes | Short description shown in the UI. |
| `author` | `string` | Yes | Author name. |
| `kind` | `'comic' \| 'novel' \| 'anime'` | No | Defaults to `'comic'`. |
| `cover` / `icon` | `string` | No | Paths to cover/icon images (relative to extension directory). |
| `site` | `string` | No* | Allowed host (required by app at load time). |
| `sites` | `string[]` | No* | Multiple allowed hosts. |

*Either `site` or `sites` must be present, or the extension is refused at load time.
