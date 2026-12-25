import {
  ExtensionConfig,
  ExtensionClient,
  SearchResult,
  MangaInfo,
  ChapterInfo,
  ChapterImages,
  EpisodeStream,
  EpisodeStreamsResult,
  sha256Hex,
  pbkdf2,
  aesCbcDecrypt,
  utf8,
  utf8Decode,
  b64ToBytes,
  wasmModule,
} from '@extension-lib';

const BASE_URL = 'https://1anime.app';

const DEFAULT_UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/135.0.0.0 Safari/537.36';

const config: ExtensionConfig = {
  id: 'oneanime',
  kind: 'anime',
  name: '1Anime',
  version: '1.0.0',
  description: '1Anime extension - Watch anime online',
  author: 'wzread',
  site: '1anime.app',
  sites: ['1anime.app', 'flixcloud.cc'],
};

const client = new ExtensionClient(config);

function getHeaders(): Record<string, string> {
  return {
    'User-Agent': DEFAULT_UA,
    'Accept': 'application/json',
    'Referer': BASE_URL + '/',
  };
}

function matchOne(str: string | null | undefined, rx: RegExp): string | null {
  const m = String(str || '').match(rx);
  return m ? m[1] : null;
}

function fieldRx(field: string): RegExp {
  const esc = field.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return new RegExp('"?' + esc + '"?\\s*:\\s*"([^"]+)"');
}

function resolveUrl(uri: string, base: string): string {
  if (/^https?:\/\//i.test(uri)) return uri;
  const origin = (base.match(/^(https?:\/\/[^\/]+)/) || [])[1] || '';
  if (uri.charAt(0) === '/') return origin + uri;
  const dir = base.split('?')[0].slice(origin.length).split('/').slice(0, -1);
  const rel = uri.split('/');
  for (let i = 0; i < rel.length; i++) {
    if (rel[i] === '..') { if (dir.length > 1) dir.pop(); }
    else if (rel[i] !== '.') dir.push(rel[i]);
  }
  return origin + dir.join('/');
}

function playlistText(body: string, pk: Uint8Array): string {
  const t = String(body || '').trim();
  if (t.indexOf('#EXTM3U') === 0) return t;
  const raw = b64ToBytes(t);
  const out = new Uint8Array(raw.length);
  for (let i = 0; i < raw.length; i++) out[i] = raw[i] ^ pk[i % pk.length];
  return utf8Decode(out);
}

function animeTitle(item: any): string {
  const t = item && item.title;
  if (typeof t === 'string') return t;
  return t?.english || t?.romaji || t?.native || '';
}

function posterOf(item: any): string {
  const p = item && item.poster;
  return p?.large || p?.medium || p?.small || '';
}

function stripHtml(str: string): string {
  return (str || '')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<[^>]*>/g, '')
    .replace(/&amp;/g, '&').replace(/&quot;/g, '"').replace(/&#039;/g, "'")
    .replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&nbsp;/g, ' ')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

function statusCode(status: string | undefined): number {
  return ({
    'RELEASING': 0,
    'FINISHED': 1,
    'NOT_YET_RELEASED': 4,
    'CANCELLED': 5,
    'HIATUS': 6,
  }[status ?? '']) ?? 5;
}

async function listApi(params: string): Promise<{ list: SearchResult[]; hasNextPage: boolean }> {
  const url = BASE_URL + '/api/animes?' + params;
  const res = await fetchJson(url, DEFAULT_UA);
  const info = res.page_info || {};
  const list: SearchResult[] = (res.data || []).map((item: any) => ({
    name: animeTitle(item),
    link: String(item.id),
    imageUrl: posterOf(item),
  }));
  return { list, hasNextPage: !!info.has_next_page };
}

async function search(query: string, userAgent: string) {
  const params = ['page=1', 'perPage=24', 'is_adult=0', 'sort=POPULARITY_DESC'];
  if (query && query.trim().length) params.push('search=' + encodeURIComponent(query.trim()));
  const data = await listApi(params.join('&'));
  return {
    data: data.list,
    total: data.list.length,
    page: 1,
    per_page: data.list.length,
    has_more: data.hasNextPage,
  };
}

async function getPopular(userAgent: string, page = 1) {
  const data = await listApi('page=' + page + '&perPage=24&sort=POPULARITY_DESC&is_adult=0');
  return {
    data: data.list,
    total: data.list.length,
    page,
    per_page: data.list.length,
    has_more: data.hasNextPage,
  };
}

async function getLatest(userAgent: string, page = 1) {
  const data = await listApi('page=' + page + '&perPage=24&sort=LAST_SUBDUB_EPISODE_DESC&is_adult=0');
  return {
    data: data.list,
    total: data.list.length,
    page,
    per_page: data.list.length,
    has_more: data.hasNextPage,
  };
}

async function mangaInfo(identifier: string, userAgent: string): Promise<MangaInfo> {
  const id = identifier;
  const metaRes = await fetchJson(BASE_URL + '/api/anime/' + id, DEFAULT_UA);
  const epRes = await fetchJson(BASE_URL + '/api/episodes-id?id=' + id, DEFAULT_UA);
  const meta = metaRes as any;
  const epJson = epRes as any;

  const thumbs = true;
  const audioPref = 'sub_dub';
  const split = false;
  const eps = epJson.episodes || [];
  const chapters: ChapterInfo[] = [];

  for (let i = 0; i < eps.length; i++) {
    const ep = eps[i];
    if (!ep.sub && !ep.dub) continue;
    if ((audioPref as 'sub' | 'dub') === 'sub' && !ep.sub) continue;
    if ((audioPref as 'dub' | 'sub') === 'dub' && !ep.dub) continue;

    let label = 'Episode ' + ep.number;
    if (ep.title && !/^Episode\s+\d+$/i.test(ep.title)) label += ' - ' + ep.title;

    const img = ep.image || '';
    const epUrl = (ep.anilistId || id) + '|' + ep.number + '|' + (ep.sub ? '1' : '0') + (ep.dub ? '1' : '0');
    const date = ep.date ? String(Date.parse(ep.date)) : '';

    chapters.push({
      number: ep.number,
      slug: String(ep.number),
      title: label,
      date,
      url: epUrl,
    });
  }

  chapters.reverse();

  const studios: string[] = [];
  const ss = meta.studios || [];
  for (let s = 0; s < ss.length; s++) {
    if (ss[s].is_main && ss[s].studio) studios.push(ss[s].studio.name);
  }

  const genres: string[] = [];
  const gs = meta.genres || [];
  for (let g = 0; g < gs.length; g++) genres.push(gs[g].name);

  return {
    id,
    slug: id,
    title: animeTitle(meta),
    alt_title: '',
    description: stripHtml(meta.description),
    cover: posterOf(meta),
    author: studios.join(', '),
    artist: '',
    status: String(statusCode(meta.status)),
    type: 'anime',
    genres,
    chapters,
  };
}

function decryptEmbed(html: string): { masterUrl: string; pk: Uint8Array } | null {
  const seed = matchOne(html, /obfuscation_seed:"([0-9a-f]+)"/);
  const wPayload = matchOne(html, /w_payload:"([A-Za-z0-9+\/=]+)"/);
  const frag1B64 = matchOne(html, /kf_[0-9a-f]+:"([^"]+)"/);
  const ivB64 = matchOne(html, /ivf_[0-9a-f]+:"([^"]+)"/);
  if (!seed || !wPayload || !frag1B64 || !ivB64) return null;

  let e = seed;
  for (let i = 0; i < 3; i++) e = sha256Hex(e + i);
  let s = e;
  for (let j = 0; j < 3; j++) s = sha256Hex(s + j);
  const keyFrag2B64 = matchOne(html, fieldRx(s.slice(0, 16) + '_' + s.slice(16, 24)));
  const token = matchOne(html, fieldRx(e.slice(48, 64) + '_' + e.slice(56, 64)));
  if (!keyFrag2B64 || !token) return null;

  const tkRes = fetchJson('https://flixcloud.cc/api/m3u8/' + token, DEFAULT_UA);
  const tk = tkRes as any;
  const cipherB64 = tk[sha256Hex(token + 'vid').slice(0, 10)];
  const fragTB64 = tk[sha256Hex(token + 'key').slice(0, 10)];
  if (!cipherB64 || !fragTB64) return null;

  const wasm = wasmModule(b64ToBytes(wPayload));
  const frag1 = b64ToBytes(frag1B64);
  const keyFrag2 = b64ToBytes(keyFrag2B64);
  const fragT = b64ToBytes(fragTB64);
  const k = frag1.length;
  const pA = 1000, pB = pA + k, pC = pB + k, pOut = pC + k;
  wasm.memory.set(frag1, pA);
  wasm.memory.set(keyFrag2, pB);
  wasm.memory.set(fragT, pC);
  wasm.call('_s', [parseInt(seed.slice(0, 8), 16) >>> 0]);
  wasm.call('_r', [pA, pB, pC, pOut, k]);
  const E = wasm.memory.slice(pOut, pOut + k);
  const pkPtr = wasm.call('_c', []);
  const pk = new Uint8Array(wasm.memory.buffer, pkPtr, 32);

  const dk = pbkdf2(E, utf8(seed), 1000, 32);
  for (let d = 0; d < 32; d++) dk[d] ^= seed.charCodeAt(d % seed.length);
  const aesKey = sha256Hex(Array.from(dk).map(b => String.fromCharCode(b)).join(''));
  const masterUrl = utf8Decode(aesCbcDecrypt(utf8(aesKey), b64ToBytes(ivB64), b64ToBytes(cipherB64))).trim();
  if (!/^https?:\/\//.test(masterUrl)) return null;
  return { masterUrl, pk };
}

async function episodeStreams(id: string, userAgent: string, chapter: string): Promise<EpisodeStreamsResult> {
  const parts = String(chapter).split('|');
  const anilistId = parts[0];
  const episode = parts[1];
  const flags = parts[2] || '11';
  if (!/^\d+$/.test(anilistId) || !episode) return { streams: [], total: 0 };

  const hasSub = flags.charAt(0) !== '0';
  const hasDub = flags.charAt(1) !== '0';
  if (!hasSub && !hasDub) return { streams: [], total: 0 };

  const zeRes = await fetchJson(BASE_URL + '/api/zen-embed?anilistId=' + anilistId +
    '&episodeNumber=' + encodeURIComponent(episode) + '&providerName=Zen', {
    ...getHeaders(),
  } as any);
  if (zeRes.statusCode !== 200) {
    throw new Error('1Anime has no playable stream for this episode');
  }
  const playerUrl = (zeRes as any).playerUrl;
  if (!playerUrl) throw new Error('no player for this episode');

  const pageRes = await fetchText(playerUrl, DEFAULT_UA);
  const html = pageRes as string;

  const dec = decryptEmbed(html);
  if (!dec) throw new Error('embed page changed (no key data)');

  const videoId = matchOne(html, /video_id:"([0-9a-f-]{36})"/) || matchOne(dec.masterUrl, /\/_v7\/([0-9a-f-]{36})\//);
  const jwt = matchOne(dec.masterUrl, /[?&]token=([^&]+)/);
  const origin = dec.masterUrl.split('/_v7/')[0];
  if (!videoId || !jwt) throw new Error('no video id in the playlist URL');

  const dl = origin + '/download/' + videoId + '?token=' + jwt;

  const streams: EpisodeStream[] = [];
  if (hasSub) {
    streams.push({
      url: dl + '#sub',
      label: 'Sub',
      type: 'sub',
    });
  }
  if (hasDub) {
    streams.push({
      url: dl + '#dub',
      label: 'Dub',
      type: 'dub',
    });
  }

  return { streams, total: streams.length };
}

client.setSearch(search);
client.setGetPopular(getPopular);
client.setGetLatest(getLatest);
client.setMangaInfo(mangaInfo);
client.setEpisodeStreams(episodeStreams);

export async function handleCall(method: string, params: any[]): Promise<any> {
  return client.call(method, params);
}

export { client, config };
export default client;

client.startBrowserHost();
