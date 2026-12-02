// qimanga/index.ts - TypeScript extension for WZREAD
// Uses @extension-lib ExtensionClient

import {
  ExtensionClient,
  ExtensionConfig,
  SearchResult,
  MangaInfo,
  ChapterImages,
  ChapterInfo,
} from '../../extension-lib/index';
import fetch from 'node-fetch';

const BASE_URL = 'https://qimanga.com';
const API_URL = 'https://qimanga.com/api';

const config: ExtensionConfig = {
  id: 'qimanga',
  name: 'Qimanga',
  version: '1.0.0',
  description: 'Qimanga extension - Read comics from Qimanga',
  author: 'wzread',
  cover: './extension_cover.png',
  icon: './extension_icon.png',
};

const client = new ExtensionClient(config);

async function fetchJson(url: string, userAgent: string): Promise<any> {
  const res = await fetch(url, {
    headers: { 'User-Agent': userAgent },
  });
  if (!res.ok) {
    throw new Error(`HTTP error! status: ${res.status}`);
  }
  return res.json();
}

async function fetchHtml(url: string, userAgent: string): Promise<string> {
  const res = await fetch(url, {
    headers: { 'User-Agent': userAgent },
  });
  if (!res.ok) {
    throw new Error(`HTTP error! status: ${res.status}`);
  }
  return res.text();
}

async function search(
  query: string,
  userAgent: string,
): Promise<{
  data: SearchResult[];
  total: number;
  page: number;
  per_page: number;
  has_more: boolean;
}> {
  const url = `${API_URL}/search?q=${encodeURIComponent(query)}`;
  const data: any = await fetchJson(url, userAgent);

  const results: SearchResult[] = (data.results || data.data || []).map(
    (item: any) => ({
      id: String(item.id || item.slug),
      slug: item.slug,
      title: item.title,
      cover: item.cover || item.thumbnail,
      status: item.status || 'Unknown',
      type: item.type || 'Unknown',
    }),
  );

  return {
    data: results,
    total: results.length,
    page: 1,
    per_page: results.length,
    has_more: false,
  };
}

async function getPopular(
  userAgent: string,
  page = 1,
): Promise<{
  data: SearchResult[];
  total: number;
  page: number;
  per_page: number;
  has_more: boolean;
}> {
  const url = `${API_URL}/popular?page=${page}`;
  const data: any = await fetchJson(url, userAgent);

  const results: SearchResult[] = (data.results || data.data || []).map(
    (item: any) => ({
      id: String(item.id || item.slug),
      slug: item.slug,
      title: item.title,
      cover: item.cover || item.thumbnail,
      status: item.status || 'Unknown',
      type: item.type || 'Unknown',
    }),
  );

  return {
    data: results,
    total: results.length,
    page,
    per_page: 20,
    has_more: results.length === 20,
  };
}

async function getLatest(
  userAgent: string,
  page = 1,
): Promise<{
  data: SearchResult[];
  total: number;
  page: number;
  per_page: number;
  has_more: boolean;
}> {
  const url = `${API_URL}/latest?page=${page}`;
  const data: any = await fetchJson(url, userAgent);

  const results: SearchResult[] = (data.results || data.data || []).map(
    (item: any) => ({
      id: String(item.id || item.slug),
      slug: item.slug,
      title: item.title,
      cover: item.cover || item.thumbnail,
      status: item.status || 'Unknown',
      type: item.type || 'Unknown',
    }),
  );

  return {
    data: results,
    total: results.length,
    page,
    per_page: 20,
    has_more: results.length === 20,
  };
}

async function getFiltered(
  filter: string,
  userAgent: string,
  page = 1,
): Promise<{
  data: SearchResult[];
  total: number;
  page: number;
  per_page: number;
  has_more: boolean;
}> {
  return search(filter, userAgent);
}

async function mangaInfo(
  identifier: string,
  userAgent: string,
): Promise<MangaInfo> {
  const url = `${BASE_URL}/manga/${identifier}/`;
  const html = await fetchHtml(url, userAgent);

  return {
    id: identifier,
    slug: identifier,
    title: identifier,
    alt_title: '',
    description: '',
    cover: '',
    author: '',
    artist: '',
    status: 'Unknown',
    type: 'Unknown',
    genres: [],
    chapters: [],
  };
}

async function getChapterImages(
  seriesSlug: string,
  userAgent: string,
  page = 1,
  perPage = 5,
): Promise<ChapterImages> {
  const url = `${API_URL}/chapter/${seriesSlug}?page=${page}&per_page=${perPage}`;
  const data: any = await fetchJson(url, userAgent);

  const images: string[] = data.images || [];
  const total = images.length;
  const start = (page - 1) * perPage;
  const end = Math.min(start + perPage, total);
  const paginated = start < total ? images.slice(start, end) : [];

  return {
    images: paginated,
    total,
    page,
    per_page: perPage,
    has_more: end < total,
  };
}

// Register all functions with the client
client.setSearch(search);
client.setGetPopular(getPopular);
client.setGetLatest(getLatest);
client.setGetFiltered(getFiltered);
client.setMangaInfo(mangaInfo);
client.setChapterImages((chapterId, ua, chapter, page, perPage) =>
  getChapterImages(chapterId, ua, page, perPage),
);

// Extism plugin entry point
export async function handleCall(method: string, params: any[]): Promise<any> {
  return client.call(method, params);
}

export { client, config };
export default client;

// Run as JSON-RPC server when executed directly
if (require.main === module) {
  client.runRpcServer().catch((err: any) => {
    console.error('RPC server error:', err);
    process.exit(1);
  });
}
