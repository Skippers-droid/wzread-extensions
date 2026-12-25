# Result Types

```ts
interface SearchResult {
    id: string;      // unique identifier (used as ext_id)
    slug: string;    // URL-friendly slug
    title: string;
    cover: string;   // cover image URL
    status: string;  // 'Ongoing', 'Completed', etc.
    type: string;    // 'manga', 'manhwa', etc.
    kind?: string;
}

interface ChapterInfo {
    number: number;
    slug: string;
    title: string;
    date: string;
    url: string;
    is_locked?: boolean;
}

interface MangaInfo {
    id: string;
    slug: string;
    title: string;
    alt_title: string;
    description: string;
    cover: string;
    author: string;
    artist: string;
    status: string;
    type: string;
    genres: string[];
    chapters: ChapterInfo[];
}

interface ChapterImages {
    images: string[];
    total: number;
    page: number;
    per_page: number;
    has_more: boolean;
}

type NovelInfo = MangaInfo;

interface NovelChapterContent {
    slug: string;
    number: number;
    title: string;
    text: string;
    is_locked: boolean;
}

interface EpisodeStream {
    url: string;
    label: string;
    type: 'sub' | 'dub';
}

interface EpisodeStreamsResult {
    streams: EpisodeStream[];
    total: number;
}

interface PageResult<T> {
    data: T[];
    total: number;
    page: number;
    per_page: number;
    has_more: boolean;
}
```
