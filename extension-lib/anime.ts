export interface EpisodeStream {
  url: string;
  label: string;
  type: 'sub' | 'dub';
}

export interface EpisodeStreamsResult {
  streams: EpisodeStream[];
  total: number;
}

export type EpisodeStreamsFunc = (
  id: string,
  userAgent: string,
  chapter: string,
) => Promise<EpisodeStreamsResult>;

/** Decode a base64 payload to a UTF-8 string using browser built-ins only. */
function decodeBase64Utf8(value: string): string {
  const binary = atob(value);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return new TextDecoder('utf-8').decode(bytes);
}

export interface AnimeConfig {
  baseUrl: string;
  popularUrl?: string;
  latestUrl?: string;
  genreUrl?: string;
  searchUrl?: (query: string) => string;
  animeUrl?: (slug: string) => string;
  episodeUrl?: (slug: string, episode: string) => string[];
  parseCards?: (html: string) => import('./index').SearchResult[];
  parseInfo?: (html: string, slug: string) => import('./index').MangaInfo;
  parseEpisodes?: (html: string, slug: string) => import('./index').ChapterInfo[];
  parseServers?: (html: string) => EpisodeStream[];
}

function matchAll(re: RegExp, html: string): RegExpMatchArray[] {
  return Array.from(html.matchAll(re));
}

export function decodeHtmlEntities(value: string): string {
  return String(value)
    .replace(/&#x([0-9a-fA-F]+);/g, (_m, hex) => String.fromCharCode(parseInt(hex, 16)))
    .replace(/&#(\d+);/g, (_m, dec) => String.fromCharCode(parseInt(dec, 10)))
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'");
}

export function stripTags(value: string): string {
  return decodeHtmlEntities(String(value).replace(/<[^>]+>/g, ' '))
    .replace(/\s+/g, ' ')
    .trim();
}

export function slugFromUrl(rawUrl: string): string {
  const url = decodeHtmlEntities(String(rawUrl || '')).trim();
  const animeMatch = url.match(/\/anime\/([^/?#]+)\/?/);
  if (animeMatch) return animeMatch[1];
  const epMatch = url.match(/\/([^/?#]+?)(?:-episode-\d+.*)?\/?$/);
  if (epMatch) return epMatch[1].replace(/-episode-\d+.*$/, '');
  return url.split('/').filter(Boolean).pop() || url;
}

export function parseFlwItem(html: string): import('./index').SearchResult[] {
  const items: import('./index').SearchResult[] = [];
  const seen = new Set<string>();
  const parts = String(html).split(/<div[^>]*class="[^"]*\bflw-item\b[^"]*"[^>]*>/i).slice(1);

  for (const block of parts) {
    const href = block.match(/<a[^>]*href="([^"]+)"/)?.[1] || '';
    if (!href) continue;
    const slug = slugFromUrl(href);
    if (!slug || seen.has(slug)) continue;

    const imgTag = block.match(/<img[^>]*>/)?.[0] || '';
    const cover = decodeHtmlEntities(
      imgTag.match(/\bdata-src="([^"]+)"/)?.[1] || imgTag.match(/\bsrc="([^"]+)"/)?.[1] || '',
    );

    const titleBlock =
      block.match(/<a[^>]*class="[^"]*\bdynamic-name\b[^"]*"[^>]*>([\s\S]*?)<\/a>/)?.[1] || '';
    const jname =
      block.match(/<a[^>]*\bdata-jname="([^"]*)"/)?.[1] || block.match(/\bdata-jname="([^"]*)"/)?.[1] || '';
    const title = stripTags(titleBlock) || decodeHtmlEntities(jname) || slug;

    const infoTexts: string[] = [];
    for (const cap of matchAll(/<span[^>]*class="[^"]*\bfdi-item\b[^"]*"[^>]*>([\s\S]*?)<\/span>/g, block)) {
      const text = stripTags(cap[1]);
      if (text) infoTexts.push(text);
    }
    const type = infoTexts.find((t) => /^(TV|Movie|ONA|Special|Music|CM)/i.test(t)) || infoTexts[0] || 'Unknown';
    const duration = infoTexts.find((t) => /(min|hr|sec)/i.test(t)) || '';

    const epsText = block.match(/<div[^>]*class="[^"]*\btick-eps\b[^"]*"[^>]*>([\s\S]*?)<\/div>/)?.[1] || '';
    const epsCount = stripTags(epsText).match(/\d+/)?.[0] || '';

    seen.add(slug);
    items.push({
      id: slug,
      slug,
      title,
      cover,
      status: 'Ongoing',
      type: duration ? `${type} · ${duration}` : type,
    });
    void epsCount;
  }
  return items;
}

export function parseEpisodeList(html: string, slug: string, baseUrl: string): import('./index').ChapterInfo[] {
  const chapters: import('./index').ChapterInfo[] = [];
  const seen = new Set<number>();

  const pushChapter = (number: number, title: string, url: string) => {
    if (!number || seen.has(number)) return;
    seen.add(number);
    chapters.push({
      number,
      slug: String(number),
      title: title || `Episode ${number}`,
      date: '',
      url: url.startsWith('http') ? url : `${baseUrl.replace(/\/$/, '')}/${url.replace(/^\//, '')}`,
    });
  };

  for (const cap of matchAll(/<a[^>]*\bep-item\b[^>]*>([\s\S]*?)<\/a>/g, html)) {
    const whole = cap[0];
    const number = parseInt(whole.match(/\bdata-number="(\d+)"/)?.[1] || '', 10) || 0;
    const href = whole.match(/href="([^"]+)"/)?.[1] || '';
    const name = stripTags(whole.match(/<div[^>]*class="[^"]*\bep-name\b[^"]*"[^>]*>([\s\S]*?)<\/div>/)?.[1] || '');
    if (number) pushChapter(number, name || `Episode ${number}`, href);
  }

  if (chapters.length === 0) {
    const re = new RegExp(`href="[^"]*${slug.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}-episode-(\\d+)[^"]*"`, 'g');
    for (const cap of matchAll(re, html)) {
      const number = parseInt(cap[1], 10) || 0;
      pushChapter(number, `Episode ${number}`, cap[0].slice(6, -1));
    }
  }

  chapters.sort((a, b) => a.number - b.number);
  return chapters;
}

export function normalizeStreamUrl(rawUrl: string): string {
  try {
    const u = new URL(rawUrl);
    const file = u.searchParams.get('file');
    if (file && /play/i.test(u.search)) {
      return `${u.origin}/videos/${file.replace(/^\/+/, '')}`;
    }
    return rawUrl;
  } catch {
    return rawUrl;
  }
}

export function parseEpisodeServers(html: string): EpisodeStream[] {
  const streams: EpisodeStream[] = [];
  const seen = new Set<string>();

  const tagRe = /<[^>]*\bdata-hash="([^"]+)"[^>]*>/g;
  for (const cap of matchAll(tagRe, html)) {
    const whole = cap[0];
    const hash = cap[1].trim();
    const typeMatch = whole.match(/\bdata-type="(sub|dub)"/i);
    let type: 'sub' | 'dub' = (typeMatch?.[1]?.toLowerCase() as 'sub' | 'dub') || 'sub';
    if (!typeMatch) {
      const before = String(html).slice(0, (cap.index || 0)).toLowerCase();
      const lastSub = before.lastIndexOf('data-type="sub"');
      const lastDub = before.lastIndexOf('data-type="dub"');
      if (lastDub > lastSub) type = 'dub';
    }
    const label =
      whole.match(/\bdata-server-name="([^"]+)"/)?.[1] ||
      whole.match(/\bdata-name="([^"]+)"/)?.[1] ||
      'Server';

    let url = '';
    try {
      const decoded = decodeBase64Utf8(hash).trim();
      if (/^https?:\/\//i.test(decoded)) url = decoded;
      else if (/\.mp4$/i.test(decoded)) url = `https://my.1anime.site/videos/${decoded.replace(/^\/+/, '')}`;
    } catch {
    }
    if (!url && /^https?:\/\//i.test(hash)) url = hash;
    url = normalizeStreamUrl(url);
    if (!url || seen.has(url)) continue;
    seen.add(url);
    streams.push({ url, label: decodeHtmlEntities(label), type });
  }

  streams.sort((a, b) => (a.type === b.type ? 0 : a.type === 'sub' ? -1 : 1));
  return streams;
}
