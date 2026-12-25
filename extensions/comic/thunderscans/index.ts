import {
  ExtensionClient,
  ExtensionConfig,
  SearchResult,
  MangaInfo,
  ChapterInfo,
  ChapterImages,
  loadHtml,
  htmlText,
  imageSrc,
  fetchHtml,
  fetchJson,
  dedupe,
  absUrl,
} from '@extension-lib';

const BASE_URL = 'https://en-thunderscans.com';

const config: ExtensionConfig = {
  id: 'thunderscans',
  kind: 'comic',
  name: 'ThunderScans',
  version: '1.0.0',
  description: 'ThunderScans EN extension - Read comics from ThunderScans',
  author: 'wzread',
  icon: './extension_icon.png',
  site: 'en-thunderscans.com',
};

const client = new ExtensionClient(config);

function uaOf(userAgent: string): string {
  return userAgent && userAgent.trim() ? userAgent : 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Safari/537.36';
}

function normalizePage(page: any): number {
  if (typeof page === 'string' && page.includes('Mozilla/')) return 1;
  const parsed = parseInt(String(page), 10);
  return isNaN(parsed) ? 1 : parsed;
}

function parseCard(html: string, cardClass: string): SearchResult[] {
  const $ = loadHtml(html);
  const items: SearchResult[] = [];
  const seen = new Set<string>();

  $(`div.${cardClass}`).each((_i, el) => {
    const card = $(el);
    const a = card.find('a[href]').first();
    const href = a.attr('href') || '';
    if (!href) return;

    const id = href.match(/\/comics\/([^\/]+)\/?/)?.[1] || href;
    if (!id || seen.has(id)) return;
    seen.add(id);

    const title = htmlText(card.find('.tt').first()) || (a.attr('title') || '').trim();
    if (!title) return;

    const cover = imageSrc(card.find('img').first());

    let status = '';
    const statusDot = card.find('span[class*="status-dot"]').first();
    if (statusDot.length) {
      const cls = statusDot.attr('class') || '';
      const m = cls.match(/(?:^|\s)status-dot\s+(\S+)/);
      if (m) status = m[1].trim();
      if (!status) status = htmlText(statusDot.next('i').first());
    }
    if (!status) status = htmlText(card.find('i').first());

    items.push({ id, slug: id, title, cover, status: status || 'Unknown', type: 'Unknown' });
  });

  return dedupe(items);
}

async function search(query: string, userAgent: string) {
  const url = `${BASE_URL}/?s=${encodeURIComponent(query)}`;
  const html = await fetchHtml(url, uaOf(userAgent));
  return { data: parseCard(html, 'bs'), total: 0, page: 1, per_page: 0, has_more: false };
}

async function getPopular(userAgent: string, page = 1) {
  const normalizedPage = normalizePage(page);
  const url = normalizedPage <= 1 ? BASE_URL : `${BASE_URL}/page/${normalizedPage}/`;
  const html = await fetchHtml(url, uaOf(userAgent));
  return { data: parseCard(html, 'bs'), total: 0, page: normalizedPage, per_page: 0, has_more: false };
}

async function getLatest(userAgent: string, page = 1) {
  const normalizedPage = normalizePage(page);
  const fullUrl = normalizedPage <= 1 ? BASE_URL : `${BASE_URL}/page/${normalizedPage}/`;
  const html = await fetchHtml(fullUrl, uaOf(userAgent));
  return { data: parseCard(html, 'bs'), total: 0, page: normalizedPage, per_page: 0, has_more: true };
}

async function getPagination(userAgent: string, page = 1) {
  return getPopular(userAgent, page);
}

async function getFiltered(filter: string, userAgent: string, page = 1) {
  return getPopular(userAgent, page);
}

async function mangaInfo(identifier: string, userAgent: string): Promise<MangaInfo> {
  const html = await fetchHtml(`${BASE_URL}/comics/${identifier}/`, uaOf(userAgent));
  const $ = loadHtml(html);

  const title = htmlText($('h1.entry-title').first()) || identifier;
  const cover = imageSrc($('.thumb img').first());

  const chapters: ChapterInfo[] = [];
  const seen = new Set<number>();

  $('li[data-num]').each((_i, el) => {
    const li = $(el);
    const number = parseInt(li.attr('data-num') || '', 10) || 0;
    if (!number || seen.has(number)) return;
    seen.add(number);

    const a = li.find('a[href]').first();
    const chapterUrl = a.attr('href') || '';
    const sm = chapterUrl.match(/\/[^\/]+-chapter-(\d+)\/?/);
    const slug = sm ? sm[1] : String(number);
    const chapNumText = li.find('.chapternum').text();
    const chapterNum = parseInt(chapNumText.match(/Chapter\s*(\d+)/i)?.[1] || '', 10) || number;
    const date = htmlText(li.find('.chapterdate').first());

    chapters.push({ number, slug, title: `Chapter ${chapterNum}`, date, url: chapterUrl });
  });

  chapters.sort((a, b) => a.number - b.number);

  let status = 'Unknown';
  const statusDot = $('span.status-dot').first();
  if (statusDot.length) {
    const cls = statusDot.attr('class') || '';
    const m = cls.match(/(?:^|\s)status-dot\s+(\S+)/);
    if (m) status = m[1].trim();
    if (status === 'Unknown' || !status) {
      const iText = htmlText(statusDot.next('i').first());
      if (iText) status = iText;
    }
  }
  if (status === 'Unknown') {
    const h1Status = html.match(/<h1>\s*Status\s*<\/h1>\s*<i>([^<]+)<\/i>/);
    if (h1Status) status = h1Status[1].trim();
  }

  let type = 'Unknown';
  const h1Type = html.match(/<h1>\s*Type\s*<\/h1>\s*<i>([^<]+)<\/i>/);
  if (h1Type) type = h1Type[1].trim();

  return {
    id: identifier,
    slug: identifier,
    title,
    alt_title: '',
    description: '',
    cover,
    author: '',
    artist: '',
    status,
    type,
    genres: [],
    chapters,
  };
}

async function getChapterImages(id: string, userAgent: string, chapter = 'chapter-1', page = 1, perPage = 5): Promise<ChapterImages> {
  const chapterNum = chapter.replace('chapter-', '');
  const url = `${BASE_URL}/${id}-chapter-${chapterNum}/`;
  try {
    const html = await fetchHtml(url, uaOf(userAgent));
    const images: string[] = [];
    const seen = new Set<string>();
    const runIndex = html.indexOf('ts_reader.run(');
    if (runIndex !== -1) {
      const start = html.indexOf('{', runIndex);
      if (start !== -1) {
        let depth = 0;
        let inString = false;
        let escaped = false;
        let end = -1;
        for (let i = start; i < html.length; i++) {
          const ch = html[i];
          if (inString) {
            if (escaped) escaped = false;
            else if (ch === '\\') escaped = true;
            else if (ch === '"') inString = false;
          } else if (ch === '"') inString = true;
          else if (ch === '{') depth++;
          else if (ch === '}') {
            depth--;
            if (depth === 0) { end = i; break; }
          }
        }
        if (end !== -1) {
          try {
            const readerConfig = JSON.parse(html.slice(start, end + 1));
            const sources = Array.isArray(readerConfig?.sources) ? readerConfig.sources : [];
            const preferred = sources.find((s: any) => s?.source === readerConfig?.defaultSource) || sources[0];
            if (preferred && Array.isArray(preferred.images)) {
              for (const url of preferred.images) {
                if (typeof url === 'string' && url && !seen.has(url)) {
                  seen.add(url);
                  images.push(url);
                }
              }
            }
          } catch {}
        }
      }
    }
    if (images.length === 0) {
      const $ = loadHtml(html);
      $('#readerarea img').each((_i, el) => {
        const src = imageSrc($(el));
        if (src && !src.includes('data:') && !src.includes('blank') && !src.includes('loading') && !seen.has(src)) {
          seen.add(src);
          images.push(src);
        }
      });
    }
    if (images.length === 0) {
      const altRe = /https:\/\/en-thunderscans\.com\/wp-content\/uploads\/manga\/[^"'\s]+\.(?:jpg|jpeg|png|webp|gif)/g;
      for (const cap of html.matchAll(altRe)) {
        if (!seen.has(cap[0])) {
          seen.add(cap[0]);
          images.push(cap[0]);
        }
      }
    }

    const total = images.length;
    const start = (page - 1) * perPage;
    const end = Math.min(start + perPage, total);
    return { images: start < total ? images.slice(start, end) : [], total, page, per_page: perPage, has_more: end < total };
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    if (msg.includes('404')) return { images: [], total: 0, page, per_page: perPage, has_more: false };
    throw e;
  }
}

client.setSearch(search);
client.setGetPopular(getPopular);
client.setGetLatest(getLatest);
client.setGetPagination(getPagination);
client.setGetFiltered(getFiltered);
client.setMangaInfo(mangaInfo);
client.setChapterImages(getChapterImages);

export async function handleCall(method: string, params: any[]): Promise<any> {
  return client.call(method, params);
}

export { client, config };
export default client;

client.startBrowserHost();
