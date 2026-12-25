import {
  ExtensionConfig,
  ExtensionClient,
  SearchResult,
  MangaInfo,
  ChapterInfo,
  ChapterImages,
} from '@extension-lib';

const API_BASE = 'https://api.mangadex.org';

const config: ExtensionConfig = {
  id: 'mangadex',
  kind: 'comic',
  name: 'MangaDex',
  version: '1.0.0',
  description: 'MangaDex extension - Read manga online',
  author: 'wzread',
  site: 'api.mangadex.org',
  sites: ['api.mangadex.org', 'uploads.mangadex.org'],
  icon: './extension_icon.png',
};

const client = new ExtensionClient(config);

function getFirstTitle(titles: Record<string, string>): string {
  if (titles.en) return titles.en;
  if (titles['ja-ro']) return titles['ja-ro'];
  const values = Object.values(titles);
  if (values.length > 0) return values[0];
  return '';
}

function getFirstDescription(descs: Record<string, string>): string {
  if (descs.en) return descs.en;
  const values = Object.values(descs);
  if (values.length > 0) return values[0];
  return '';
}

function mapSearchResult(item: any): SearchResult {
  const coverRel = item.relationships?.find((r: any) => r.type === 'cover_art');
  let coverUrl = '';
  if (coverRel) {
    coverUrl = `https://uploads.mangadex.org/covers/${item.id}/${coverRel.attributes.fileName}`;
  }
  return {
    id: item.id,
    slug: item.id,
    title: getFirstTitle(item.attributes.title),
    cover: coverUrl,
    status: item.attributes.status || 'unknown',
    type: 'manga',
  };
}

async function search(query: string, userAgent: string) {
  const url = `${API_BASE}/manga?title=${encodeURIComponent(query)}&limit=20&contentRating[]=safe&contentRating[]=suggestive&contentRating[]=erotica&includes[]=cover_art&order[relevance]=desc`;
  const data: any = await fetchJson(url, userAgent);
  const results: SearchResult[] = (data.data || []).map(mapSearchResult);
  return { data: results, total: data.total || 0, page: 1, per_page: 20, has_more: false };
}

async function getPopular(userAgent: string, page = 1) {
  const offset = (page - 1) * 20;
  const url = `${API_BASE}/manga?limit=20&offset=${offset}&contentRating[]=safe&contentRating[]=suggestive&contentRating[]=erotica&includes[]=cover_art&order[followedCount]=desc`;
  const data: any = await fetchJson(url, userAgent);
  const results: SearchResult[] = (data.data || []).map(mapSearchResult);
  return { data: results, total: data.total || 0, page, per_page: 20, has_more: offset + results.length < (data.total || 0) };
}

async function getLatest(userAgent: string, page = 1) {
  const offset = (page - 1) * 20;
  const url = `${API_BASE}/manga?limit=20&offset=${offset}&contentRating[]=safe&contentRating[]=suggestive&contentRating[]=erotica&includes[]=cover_art&order[updatedAt]=desc`;
  const data: any = await fetchJson(url, userAgent);
  const results: SearchResult[] = (data.data || []).map(mapSearchResult);
  return { data: results, total: data.total || 0, page, per_page: 20, has_more: offset + results.length < (data.total || 0) };
}

async function mangaInfo(identifier: string, userAgent: string) {
  const url = `${API_BASE}/manga/${identifier}?includes[]=cover_art&includes[]=author&includes[]=artist`;
  const data: any = await fetchJson(url, userAgent);
  const attr = data.data.attributes;
  const coverRel = data.data.relationships?.find((r: any) => r.type === 'cover_art');
  const coverUrl = coverRel ? `https://uploads.mangadex.org/covers/${identifier}/${coverRel.attributes.fileName}` : '';
  const authorRel = data.data.relationships?.find((r: any) => r.type === 'author');
  const artistRel = data.data.relationships?.find((r: any) => r.type === 'artist');
  const author = authorRel ? (authorRel.attributes.name || '') : '';
  const artist = artistRel ? (artistRel.attributes.name || '') : '';
  const genres = (attr.tags || [])
    .filter((t: any) => t.attributes.group === 'genre')
    .map((t: any) => t.attributes.name.en);
  return {
    id: identifier,
    slug: identifier,
    title: getFirstTitle(attr.title),
    alt_title: '',
    description: getFirstDescription(attr.description),
    cover: coverUrl,
    author,
    artist,
    status: attr.status || 'unknown',
    type: attr.publicationDemographic || 'manga',
    genres,
    chapters: [],
  };
}

async function getChapterImages(mangaId: string, userAgent: string, chapterId: string, page = 1, perPage = 5) {
  const serverUrl = `${API_BASE}/at-home/server/${chapterId}`;
  const serverData: any = await fetchJson(serverUrl, userAgent);
  const baseUrl = serverData.baseUrl;
  const hash = serverData.chapter.hash;
  const pages = serverData.chapter.data;
  const start = (page - 1) * perPage;
  const end = Math.min(start + perPage, pages.length);
  const images = pages.slice(start, end).map((p: string) => `${baseUrl}/data/${hash}/${p}`);
  return {
    images,
    total: pages.length,
    page,
    per_page: perPage,
    has_more: end < pages.length,
  };
}

client.setSearch(search);
client.setGetPopular(getPopular);
client.setGetLatest(getLatest);
client.setMangaInfo(mangaInfo);
client.setChapterImages(getChapterImages);

export async function handleCall(method: string, params: any[]): Promise<any> {
  return client.call(method, params);
}

export { client, config };
export default client;

client.startBrowserHost();
