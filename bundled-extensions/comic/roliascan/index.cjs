// ===== @extension-lib =====
"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.ExtensionClient = void 0;
exports.createMangaReaderExtension = createMangaReaderExtension;
exports.matchAll = matchAll;
exports.deduplicateResults = deduplicateResults;
class ExtensionClient {
    constructor(config, userAgent) {
        this.functions = {};
        this.config = config;
        this.userAgent = userAgent ?? '';
    }
    getId() { return this.config.id; }
    getName() { return this.config.name; }
    getVersion() { return this.config.version; }
    getDescription() { return this.config.description; }
    getAuthor() { return this.config.author; }
    getCover() { return this.config.cover ?? this.config.icon ?? ''; }
    getIcon() { return this.config.icon ?? this.config.cover ?? ''; }
    getKind() { return this.config.kind ?? 'comic'; }
    getUserAgent() { return this.userAgent; }
    setUserAgent(ua) { this.userAgent = ua; }
    setSearch(fn) { this.functions.search = fn; }
    setGetPopular(fn) { this.functions.getPopular = fn; }
    setGetLatest(fn) { this.functions.getLatest = fn; }
    setGetFiltered(fn) { this.functions.getFiltered = fn; }
    setGetPagination(fn) { this.functions.getPagination = fn; }
    setMangaInfo(fn) { this.functions.mangaInfo = fn; }
    setChapterImages(fn) { this.functions.chapterImages = fn; }
    setNovelInfo(fn) { this.functions.novelInfo = fn; }
    setNovelChapter(fn) { this.functions.novelChapter = fn; }
    setEpisodeStreams(fn) { this.functions.episodeStreams = fn; }
    normalizePageParam(params) {
        if (params.length >= 2 && typeof params[0] === 'string' && params[0].includes('Mozilla/')) {
            return typeof params[1] === 'number' ? params[1] : 1;
        }
        return typeof params[0] === 'number' ? params[0] : 1;
    }
    async call(method, params) {
        const ua = this.userAgent;
        switch (method) {
            case 'search': return await this.functions.search?.(params[0] || '', ua);
            case 'getPopular': return await this.functions.getPopular?.(ua, this.normalizePageParam(params));
            case 'getLatest': return await this.functions.getLatest?.(ua, this.normalizePageParam(params));
            case 'getFiltered': return await this.functions.getFiltered?.(params[0] || '', ua, params[2] ?? params[1] ?? 1);
            case 'getPagination': return await this.functions.getPagination?.(ua, this.normalizePageParam(params));
            case 'manga_info': return await this.functions.mangaInfo?.(params[0] || '', ua);
            case 'novel_info': return await (this.functions.novelInfo ?? this.functions.mangaInfo)?.(params[0] || '', ua);
            case 'novelInfo': return await (this.functions.novelInfo ?? this.functions.mangaInfo)?.(params[0] || '', ua);
            case 'get_novel_chapter':
            case 'novel_chapter':
            case 'novelChapter': return await this.functions.novelChapter?.(params[0] || '', ua, params[1] || '');
            case 'get_chapter_images': return await this.functions.chapterImages?.(params[0] || '', ua, params[1] || '', params[2] || 1, params[3] || 5);
            case 'get_episode_streams':
            case 'episodeStreams': return await this.functions.episodeStreams?.(params[0] || '', ua, String(params[1] ?? '1'));
            case 'extension_info': return { id: this.config.id, name: this.config.name, version: this.config.version, description: this.config.description, author: this.config.author, cover: this.config.cover ?? this.config.icon, icon: this.config.icon ?? this.config.cover, kind: this.config.kind ?? 'comic' };
            default: throw new Error(`Unknown method: ${method}`);
        }
    }
    /**
     * Serve this client to a browser Web Worker.
     *
     * Replaces the old Node.js JSON-RPC-over-stdio server: the extension now
     * answers `{ id, method, params }` messages with `{ id, result }` or
     * `{ id, error }`, so a bundled `.cjs` can be dropped straight into
     * `new Worker(...)` with no Node runtime involved.
     */
    startBrowserHost() {
        const scope = globalThis;
        // Only wire up inside a real worker. A window also has `postMessage`,
        // but it always has `document` — a worker never does.
        if (!scope || typeof scope.postMessage !== 'function' || typeof scope.document !== 'undefined')
            return;
        scope.onmessage = async (event) => {
            const data = event && event.data;
            if (!data || typeof data.method !== 'string')
                return;
            const id = data.id;
            const params = Array.isArray(data.params) ? data.params : [];
            try {
                const result = await this.call(data.method, params);
                scope.postMessage({ id, result: result === undefined ? null : result });
            }
            catch (err) {
                scope.postMessage({ id, error: err && err.message ? err.message : String(err) });
            }
        };
    }
}
exports.ExtensionClient = ExtensionClient;
function matchAll(re, html) { return Array.from(html.matchAll(re)); }
function deduplicateResults(results) {
    const seen = new Set();
    return results.filter((item) => { if (seen.has(item.id))
        return false; seen.add(item.id); return true; });
}
function createMangaReaderExtension(config, extConfig, defaultUA) {
    const client = new ExtensionClient(extConfig);
    const BASE_URL = config.baseUrl;
    const AJAX_URL = config.ajaxUrl || `${BASE_URL}/wp-admin/admin-ajax.php`;
    async function fetchHtml(url, userAgent, init = {}) {
        const res = await fetch(url, { ...init, headers: { 'User-Agent': userAgent, ...(init.headers || {}) } });
        if (!res.ok)
            throw new Error(`HTTP error! status: ${res.status}`);
        return res.text();
    }
    const parseCard = (html) => (config.parseCard || defaultParseCard(config.cardClass))(html, config.cardClass);
    const parseMangaInfo = config.parseMangaInfo || defaultParseMangaInfo(config);
    const parseChapterImages = config.parseChapterImages || defaultParseChapterImages(config);
    const parseChapters = config.parseChapters || defaultParseChapters(config);
    function defaultParseCard(cardClass) {
        const cls = cardClass.replace(/[.\\+*?[^\]$(){}=!<>|:-]/g, '\\$&');
        const re = new RegExp(`<div class="${cls}">[\\s\\S]*?<a href="([^"]+)" title="([^"]+)">[\\s\\S]*?<img[^>]*src="([^"]+)"[^>]*>[\\s\\S]*?<div class="tt">([^<]+)</div>[\\s\\S]*?<span class="type ([^"]+)"></span>`, 'g');
        return (html) => {
            const items = [];
            for (const cap of matchAll(re, html)) {
                const url = cap[1], title = cap[2], cover = cap[3], titleText = cap[4].trim(), type = cap[5].trim();
                const id = url.match(/\/manga\/([^\/]+)\/?/)?.[1] || url;
                items.push({ id, slug: id, title: titleText || title, cover, status: 'Ongoing', type: type || 'Unknown' });
            }
            return deduplicateResults(items);
        };
    }
    function defaultParseMangaInfo(cfg) {
        return (html, identifier) => {
            const titleM = /<h1 class="entry-title"[^>]*>([^<]+)<\/h1>/.exec(html);
            const title = titleM ? titleM[1].trim() : identifier;
            const coverM = /<div class="thumb"[^>]*>[\s\S]*?<img[^>]*src="([^"]+)"[^>]*>/.exec(html);
            const cover = coverM ? coverM[1] : '';
            const descM = /<div class="entry-content entry-content-single"[^>]*>[\s\S]*?<p>([\s\S]*?)<\/p>/.exec(html);
            const description = descM ? descM[1].replace(/<[^>]+>/g, '').trim() : '';
            const getMeta = (label) => { const re = new RegExp(`<td>${label}</td>\\s*<td>([^<]+)</td>`); const m = re.exec(html); return m ? m[1].trim() : ''; };
            const status = getMeta('Status'), type = getMeta('Type'), author = getMeta('Author'), artist = getMeta('Artist');
            const genres = [];
            const genreRe = /<a href="[^"]*\/genres\/[^\/]+\/" rel="tag">([^<]+)<\/a>/g;
            for (const cap of matchAll(genreRe, html))
                genres.push(cap[1].trim());
            const chapters = [];
            const chRe = /<li data-num="(\d+)">[\s\S]*?<a[^>]*href="([^"]+)"[^>]*>[\s\S]*?<span class="chapternum">([^<]+)<\/span>[\s\S]*?<span class="chapterdate">([^<]+)<\/span>/g;
            for (const cap of matchAll(chRe, html)) {
                const number = parseInt(cap[1], 10) || 0, chapterUrl = cap[2], chapterTitle = cap[3].trim(), date = cap[4].trim();
                const slug = String(number);
                chapters.push({ number, slug, title: chapterTitle, date, url: chapterUrl });
            }
            chapters.sort((a, b) => a.number - b.number);
            return { id: identifier, slug: identifier, title, alt_title: '', description, cover, author, artist, status: status || 'Unknown', type: type || 'Unknown', genres, chapters };
        };
    }
    function defaultParseChapterImages(cfg) {
        return (html) => {
            const images = [];
            const readerAreaM = /<div id="readerarea"[^>]*>([\s\S]*?)<\/div>/.exec(html);
            if (readerAreaM) {
                const imgRe = /<img[^>]*src="([^"]+)"[^>]*>/g;
                for (const cap of matchAll(imgRe, readerAreaM[1])) {
                    let src = cap[1];
                    if (!src.includes('data:') && !src.includes('blank') && !src.includes('loading'))
                        images.push(src);
                }
            }
            if (images.length === 0) {
                const altRe = /https:\/\/cdn\.[^"]+\.webp/g;
                for (const cap of matchAll(altRe, html))
                    images.push(cap[0]);
            }
            return images;
        };
    }
    function defaultParseChapters(cfg) {
        return (html) => {
            const chapters = [];
            const chRe = /<li data-num="(\d+)">[\s\S]*?<a[^>]*href="([^"]+)"[^>]*>[\s\S]*?<span class="chapternum">([^<]+)<\/span>[\s\S]*?<span class="chapterdate">([^<]+)<\/span>/g;
            for (const cap of matchAll(chRe, html)) {
                const number = parseInt(cap[1], 10) || 0, chapterUrl = cap[2], chapterTitle = cap[3].trim(), date = cap[4].trim();
                const slug = String(number);
                chapters.push({ number, slug, title: chapterTitle, date, url: chapterUrl });
            }
            chapters.sort((a, b) => a.number - b.number);
            return chapters;
        };
    }
    async function search(query, userAgent) {
        const url = typeof config.searchUrl === 'function' ? config.searchUrl(query) : config.searchUrl ? `${config.searchUrl}${encodeURIComponent(query)}` : `${BASE_URL}/?s=${encodeURIComponent(query)}`;
        const html = await fetchHtml(url, userAgent);
        return { data: parseCard(html), total: 0, page: 1, per_page: 0, has_more: false };
    }
    async function getPopular(userAgent, page = 1) {
        const url = config.popularBaseUrl || BASE_URL;
        const fullUrl = page <= 1 ? url : `${url}/page/${page}/`;
        const html = await fetchHtml(fullUrl, userAgent);
        return { data: parseCard(html), total: 0, page: 1, per_page: 0, has_more: false };
    }
    async function getLatest(userAgent, page = 1) {
        const url = config.latestBaseUrl || `${BASE_URL}/page/1/`;
        const fullUrl = page <= 1 ? url : `${BASE_URL}/page/${page}/`;
        const html = await fetchHtml(fullUrl, userAgent);
        return { data: parseCard(html), total: 0, page, per_page: 0, has_more: true };
    }
    async function getPagination(userAgent, page = 1) {
        const url = config.paginationBaseUrl || `${BASE_URL}/page/1/`;
        const fullUrl = page <= 1 ? url : url.replace('/page/1/', `/page/${page}/`);
        const html = await fetchHtml(fullUrl, userAgent);
        return { data: parseCard(html), total: 0, page, per_page: 0, has_more: true };
    }
    async function getFiltered(filter, userAgent, page = 1) {
        const base = config.filterBaseUrl || `${BASE_URL}/manga/`;
        const url = page <= 1 ? `${base}?${filter}` : `${base}page/${page}/?${filter}`;
        try {
            const html = await fetchHtml(url, userAgent);
            return { data: parseCard(html), total: 0, page, per_page: 12, has_more: true };
        }
        catch (e) {
            const msg = e instanceof Error ? e.message : String(e);
            if (msg.includes('404'))
                return { data: [], total: 0, page, per_page: 12, has_more: false };
            throw e;
        }
    }
    async function mangaInfo(identifier, userAgent) {
        const url = config.mangaUrl ? config.mangaUrl(identifier) : `${BASE_URL}/manga/${identifier}/`;
        const html = await fetchHtml(url, userAgent);
        return parseMangaInfo(html, identifier);
    }
    async function getChapterImages(id, userAgent, chapter = '1', page = 1, perPage = 5) {
        const chapterNum = chapter.replace('chapter-', '');
        const url = config.chapterUrl ? config.chapterUrl(id, chapterNum) : `${BASE_URL}/${id}-chapter-${chapterNum}/`;
        try {
            const html = await fetchHtml(url, userAgent);
            const allImages = parseChapterImages(html);
            const total = allImages.length;
            const start = (page - 1) * perPage;
            const end = Math.min(start + perPage, total);
            return { images: start < total ? allImages.slice(start, end) : [], total, page, per_page: perPage, has_more: end < total };
        }
        catch (e) {
            const msg = e instanceof Error ? e.message : String(e);
            if (msg.includes('404'))
                return { images: [], total: 0, page, per_page: perPage, has_more: false };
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
    return client;
}

// Expose extension-lib exports globally for bundled extensions
for (const _key of Object.keys(exports)) { globalThis[_key] = exports[_key]; }

"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.MangaReaderExtension = void 0;
exports.createMangaReaderExtension = createMangaReaderExtension;
class MangaReaderExtension {
    constructor(extConfig, mangaReaderConfig, defaultUA = '') {
        this.config = mangaReaderConfig;
        this.defaultUA = defaultUA;
        this.client = new ExtensionClient(extConfig);
        this.setupMethods();
    }
    setupMethods() {
        this.client.setSearch(this.search.bind(this));
        this.client.setGetPopular(this.getPopular.bind(this));
        this.client.setGetLatest(this.getLatest.bind(this));
        this.client.setGetPagination(this.getPagination.bind(this));
        this.client.setGetFiltered(this.getFiltered.bind(this));
        this.client.setMangaInfo(this.mangaInfo.bind(this));
        this.client.setChapterImages(this.getChapterImages.bind(this));
    }
    async fetchHtml(url, userAgent) {
        const ua = userAgent || this.defaultUA;
        const res = await fetch(url, {
            headers: { 'User-Agent': ua },
        });
        if (!res.ok)
            throw new Error(`HTTP error! status: ${res.status}`);
        return res.text();
    }
    matchAll(re, html) {
        return Array.from(html.matchAll(re));
    }
    deduplicateResults(results) {
        const seen = new Set();
        return results.filter((item) => {
            if (seen.has(item.id))
                return false;
            seen.add(item.id);
            return true;
        });
    }
    parseCard(html, cardClass) {
        const cls = cardClass.replace(/[.\\+*?[^\]$(){}=!<>|:-]/g, '\\$&');
        const re = new RegExp(`<div class="${cls}">[\\s\\S]*?<a href="([^"]+)" title="([^"]+)">[\\s\\S]*?<img[^>]*src="([^"]+)"[^>]*>[\\s\\S]*?<div class="tt">([^<]+)</div>[\\s\\S]*?<span class="type ([^"]+)"></span>`, 'g');
        const items = [];
        for (const cap of this.matchAll(re, html)) {
            const url = cap[1], title = cap[2], cover = cap[3], titleText = cap[4].trim(), type = cap[5].trim();
            const id = url.match(/\/manga\/([^\/]+)\/?/)?.[1] || url;
            items.push({ id, slug: id, title: titleText || title, cover, status: 'Ongoing', type: type || 'Unknown' });
        }
        return this.deduplicateResults(items);
    }
    parseMangaInfo(html, identifier) {
        const titleM = /<h1 class="entry-title"[^>]*>([^<]+)<\/h1>/.exec(html);
        const title = titleM ? titleM[1].trim() : identifier;
        const coverM = /<div class="thumb"[^>]*>[\s\S]*?<img[^>]*src="([^"]+)"[^>]*>/.exec(html);
        const cover = coverM ? coverM[1] : '';
        const descM = /<div class="entry-content entry-content-single"[^>]*>[\s\S]*?<p>([\s\S]*?)<\/p>/.exec(html);
        const description = descM ? descM[1].replace(/<[^>]+>/g, '').trim() : '';
        const getMeta = (label) => {
            const re = new RegExp(`<td>${label}</td>\\s*<td>([^<]+)</td>`);
            const m = re.exec(html);
            return m ? m[1].trim() : '';
        };
        const status = getMeta('Status'), type = getMeta('Type'), author = getMeta('Author'), artist = getMeta('Artist');
        const genres = [];
        const genreRe = /<a href="[^"]*\/genres\/[^\/]+\/" rel="tag">([^<]+)<\/a>/g;
        for (const cap of this.matchAll(genreRe, html))
            genres.push(cap[1].trim());
        const chapters = [];
        const chRe = /<li data-num="(\d+)">[\s\S]*?<a[^>]*href="([^"]+)"[^>]*>[\s\S]*?<span class="chapternum">([^<]+)<\/span>[\s\S]*?<span class="chapterdate">([^<]+)<\/span>/g;
        for (const cap of this.matchAll(chRe, html)) {
            const number = parseInt(cap[1], 10) || 0, chapterUrl = cap[2], chapterTitle = cap[3].trim(), date = cap[4].trim();
            const slug = String(number);
            chapters.push({ number, slug, title: chapterTitle, date, url: chapterUrl });
        }
        chapters.sort((a, b) => a.number - b.number);
        return { id: identifier, slug: identifier, title, alt_title: '', description, cover, author, artist, status: status || 'Unknown', type: type || 'Unknown', genres, chapters };
    }
    parseChapterImages(html) {
        const images = [];
        const readerAreaM = /<div id="readerarea"[^>]*>([\s\S]*?)<\/div>/.exec(html);
        if (readerAreaM) {
            const imgRe = /<img[^>]*src="([^"]+)"[^>]*>/g;
            for (const cap of this.matchAll(imgRe, readerAreaM[1])) {
                let src = cap[1];
                if (!src.includes('data:') && !src.includes('blank') && !src.includes('loading'))
                    images.push(src);
            }
        }
        if (images.length === 0) {
            const altRe = /https:\/\/cdn\.[^"]+\.webp/g;
            for (const cap of this.matchAll(altRe, html))
                images.push(cap[0]);
        }
        return images;
    }
    async search(query, userAgent) {
        const url = this.config.searchUrl ? this.config.searchUrl(query) : `${this.config.baseUrl}/?s=${encodeURIComponent(query)}`;
        const html = await this.fetchHtml(url, userAgent);
        return { data: this.parseCard(html, this.config.cardClass), total: 0, page: 1, per_page: 0, has_more: false };
    }
    async getPopular(userAgent, page = 1) {
        const url = this.config.popularBaseUrl || this.config.baseUrl;
        const fullUrl = page <= 1 ? url : `${url}/page/${page}/`;
        const html = await this.fetchHtml(fullUrl, userAgent);
        return { data: this.parseCard(html, this.config.cardClass), total: 0, page: 1, per_page: 0, has_more: false };
    }
    async getLatest(userAgent, page = 1) {
        const url = this.config.latestBaseUrl || `${this.config.baseUrl}/page/1/`;
        const fullUrl = page <= 1 ? url : `${this.config.baseUrl}/page/${page}/`;
        const html = await this.fetchHtml(fullUrl, userAgent);
        return { data: this.parseCard(html, this.config.cardClass), total: 0, page, per_page: 0, has_more: true };
    }
    async getPagination(userAgent, page = 1) {
        const url = this.config.paginationBaseUrl || `${this.config.baseUrl}/page/1/`;
        const fullUrl = page <= 1 ? url : url.replace('/page/1/', `/page/${page}/`);
        const html = await this.fetchHtml(fullUrl, userAgent);
        return { data: this.parseCard(html, this.config.cardClass), total: 0, page, per_page: 0, has_more: true };
    }
    async getFiltered(filter, userAgent, page = 1) {
        const base = this.config.filterBaseUrl || `${this.config.baseUrl}/manga/`;
        const url = page <= 1 ? `${base}?${filter}` : `${base}page/${page}/?${filter}`;
        try {
            const html = await this.fetchHtml(url, userAgent);
            return { data: this.parseCard(html, this.config.cardClass), total: 0, page, per_page: 12, has_more: true };
        }
        catch (e) {
            const msg = e instanceof Error ? e.message : String(e);
            if (msg.includes('404'))
                return { data: [], total: 0, page, per_page: 12, has_more: false };
            throw e;
        }
    }
    async mangaInfo(identifier, userAgent) {
        const url = this.config.mangaUrl ? this.config.mangaUrl(identifier) : `${this.config.baseUrl}/manga/${identifier}/`;
        const html = await this.fetchHtml(url, userAgent);
        return this.parseMangaInfo(html, identifier);
    }
    async getChapterImages(id, userAgent, chapter = '1', page = 1, perPage = 5) {
        const chapterNum = chapter.replace('chapter-', '');
        const url = this.config.chapterUrl ? this.config.chapterUrl(id, chapterNum) : `${this.config.baseUrl}/${id}-chapter-${chapterNum}/`;
        try {
            const html = await this.fetchHtml(url, userAgent);
            const allImages = this.parseChapterImages(html);
            const total = allImages.length;
            const start = (page - 1) * perPage;
            const end = Math.min(start + perPage, total);
            return { images: start < total ? allImages.slice(start, end) : [], total, page, per_page: perPage, has_more: end < total };
        }
        catch (e) {
            const msg = e instanceof Error ? e.message : String(e);
            if (msg.includes('404'))
                return { images: [], total: 0, page, per_page: perPage, has_more: false };
            throw e;
        }
    }
    getClient() {
        return this.client;
    }
}
exports.MangaReaderExtension = MangaReaderExtension;
function createMangaReaderExtension(extConfig, mangaReaderConfig, defaultUA) {
    const extension = new MangaReaderExtension(extConfig, mangaReaderConfig, defaultUA);
    return extension.getClient();
}

// Expose mangareader exports globally for bundled extensions
for (const _key of Object.keys(exports)) { globalThis[_key] = exports[_key]; }

"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.decodeHtmlEntities = decodeHtmlEntities;
exports.stripTags = stripTags;
exports.slugFromUrl = slugFromUrl;
exports.parseFlwItem = parseFlwItem;
exports.parseEpisodeList = parseEpisodeList;
exports.normalizeStreamUrl = normalizeStreamUrl;
exports.parseEpisodeServers = parseEpisodeServers;
/** Decode a base64 payload to a UTF-8 string using browser built-ins only. */
function decodeBase64Utf8(value) {
    const binary = atob(value);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++)
        bytes[i] = binary.charCodeAt(i);
    return new TextDecoder('utf-8').decode(bytes);
}
function matchAll(re, html) {
    return Array.from(html.matchAll(re));
}
function decodeHtmlEntities(value) {
    return String(value)
        .replace(/&#x([0-9a-fA-F]+);/g, (_m, hex) => String.fromCharCode(parseInt(hex, 16)))
        .replace(/&#(\d+);/g, (_m, dec) => String.fromCharCode(parseInt(dec, 10)))
        .replace(/&amp;/g, '&')
        .replace(/&lt;/g, '<')
        .replace(/&gt;/g, '>')
        .replace(/&quot;/g, '"')
        .replace(/&apos;/g, "'");
}
function stripTags(value) {
    return decodeHtmlEntities(String(value).replace(/<[^>]+>/g, ' '))
        .replace(/\s+/g, ' ')
        .trim();
}
function slugFromUrl(rawUrl) {
    const url = decodeHtmlEntities(String(rawUrl || '')).trim();
    const animeMatch = url.match(/\/anime\/([^/?#]+)\/?/);
    if (animeMatch)
        return animeMatch[1];
    const epMatch = url.match(/\/([^/?#]+?)(?:-episode-\d+.*)?\/?$/);
    if (epMatch)
        return epMatch[1].replace(/-episode-\d+.*$/, '');
    return url.split('/').filter(Boolean).pop() || url;
}
function parseFlwItem(html) {
    const items = [];
    const seen = new Set();
    const parts = String(html).split(/<div[^>]*class="[^"]*\bflw-item\b[^"]*"[^>]*>/i).slice(1);
    for (const block of parts) {
        const href = block.match(/<a[^>]*href="([^"]+)"/)?.[1] || '';
        if (!href)
            continue;
        const slug = slugFromUrl(href);
        if (!slug || seen.has(slug))
            continue;
        const imgTag = block.match(/<img[^>]*>/)?.[0] || '';
        const cover = decodeHtmlEntities(imgTag.match(/\bdata-src="([^"]+)"/)?.[1] || imgTag.match(/\bsrc="([^"]+)"/)?.[1] || '');
        const titleBlock = block.match(/<a[^>]*class="[^"]*\bdynamic-name\b[^"]*"[^>]*>([\s\S]*?)<\/a>/)?.[1] || '';
        const jname = block.match(/<a[^>]*\bdata-jname="([^"]*)"/)?.[1] || block.match(/\bdata-jname="([^"]*)"/)?.[1] || '';
        const title = stripTags(titleBlock) || decodeHtmlEntities(jname) || slug;
        const infoTexts = [];
        for (const cap of matchAll(/<span[^>]*class="[^"]*\bfdi-item\b[^"]*"[^>]*>([\s\S]*?)<\/span>/g, block)) {
            const text = stripTags(cap[1]);
            if (text)
                infoTexts.push(text);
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
function parseEpisodeList(html, slug, baseUrl) {
    const chapters = [];
    const seen = new Set();
    const pushChapter = (number, title, url) => {
        if (!number || seen.has(number))
            return;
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
        if (number)
            pushChapter(number, name || `Episode ${number}`, href);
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
function normalizeStreamUrl(rawUrl) {
    try {
        const u = new URL(rawUrl);
        const file = u.searchParams.get('file');
        if (file && /play/i.test(u.search)) {
            return `${u.origin}/videos/${file.replace(/^\/+/, '')}`;
        }
        return rawUrl;
    }
    catch {
        return rawUrl;
    }
}
function parseEpisodeServers(html) {
    const streams = [];
    const seen = new Set();
    const tagRe = /<[^>]*\bdata-hash="([^"]+)"[^>]*>/g;
    for (const cap of matchAll(tagRe, html)) {
        const whole = cap[0];
        const hash = cap[1].trim();
        const typeMatch = whole.match(/\bdata-type="(sub|dub)"/i);
        let type = typeMatch?.[1]?.toLowerCase() || 'sub';
        if (!typeMatch) {
            const before = String(html).slice(0, (cap.index || 0)).toLowerCase();
            const lastSub = before.lastIndexOf('data-type="sub"');
            const lastDub = before.lastIndexOf('data-type="dub"');
            if (lastDub > lastSub)
                type = 'dub';
        }
        const label = whole.match(/\bdata-server-name="([^"]+)"/)?.[1] ||
            whole.match(/\bdata-name="([^"]+)"/)?.[1] ||
            'Server';
        let url = '';
        try {
            const decoded = decodeBase64Utf8(hash).trim();
            if (/^https?:\/\//i.test(decoded))
                url = decoded;
            else if (/\.mp4$/i.test(decoded))
                url = `https://my.1anime.site/videos/${decoded.replace(/^\/+/, '')}`;
        }
        catch {
        }
        if (!url && /^https?:\/\//i.test(hash))
            url = hash;
        url = normalizeStreamUrl(url);
        if (!url || seen.has(url))
            continue;
        seen.add(url);
        streams.push({ url, label: decodeHtmlEntities(label), type });
    }
    streams.sort((a, b) => (a.type === b.type ? 0 : a.type === 'sub' ? -1 : 1));
    return streams;
}

// Expose anime exports globally for bundled extensions
for (const _key of Object.keys(exports)) { globalThis[_key] = exports[_key]; }


// ===== Extension: roliascan =====
"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.config = exports.client = void 0;
exports.handleCall = handleCall;
const BASE_URL = 'https://roliascan.com';
const API_URL = 'https://roliascan.com/wp-json/manga/v1';
const AUTH_URL = 'https://roliascan.com/auth';
function normalizePage(page) {
    if (typeof page === 'string' && page.includes('Mozilla/')) {
        return 1;
    }
    const parsed = parseInt(String(page), 10);
    return isNaN(parsed) ? 1 : parsed;
}
const config = {
    id: 'roliascan',
    kind: 'comic',
    name: 'Roliascan',
    version: '1.0.0',
    description: 'Roliascan extension - Read comics from Roliascan',
    author: 'wzread',
    icon: './extension_icon.png',
};
exports.config = config;
const client = new ExtensionClient(config);
exports.client = client;
async function fetchJson(url, userAgent) {
    const res = await fetch(url, {
        headers: { 'User-Agent': userAgent },
    });
    if (!res.ok) {
        throw new Error(`HTTP error! status: ${res.status}`);
    }
    return res.json();
}
async function fetchHtml(url, userAgent) {
    const res = await fetch(url, {
        headers: { 'User-Agent': userAgent },
    });
    if (!res.ok) {
        throw new Error(`HTTP error! status: ${res.status}`);
    }
    return res.text();
}
function extractMangaIdFromHtml(html) {
    let m = html.match(/data-manga-id=["'](\d+)["']/);
    if (m)
        return m[1];
    const re = /<meta[^>]*name=["']twitter:image["'][^>]*content=["']https:\/\/roliascan\.com\/content\/media\/manga-(\d+)-[^"']+["'][^>]*>/;
    m = html.match(re);
    if (m)
        return m[1];
    const re2 = /<meta[^>]*property=["']og:image["'][^>]*content=["']https:\/\/roliascan\.com\/content\/media\/manga-(\d+)-[^"']+["'][^>]*>/;
    m = html.match(re2);
    if (m)
        return m[1];
    return '0';
}
function metaContent(html, key) {
    const patterns = [
        new RegExp(`<meta[^>]*property=["']${key}["'][^>]*content=["']([^"']+)["']`),
        new RegExp(`<meta[^>]*content=["']([^"']+)["'][^>]*property=["']${key}["']`),
        new RegExp(`<meta[^>]*name=["']${key}["'][^>]*content=["']([^"']+)["']`),
        new RegExp(`<meta[^>]*content=["']([^"']+)["'][^>]*name=["']${key}["']`),
    ];
    for (const re of patterns) {
        const m = html.match(re);
        if (m)
            return m[1].trim();
    }
    return '';
}
function jsonLdValue(html, field) {
    const m = html.match(new RegExp(`"${field}"\\s*:\\s*"([^"]+)"`));
    return m ? m[1].trim() : '';
}
function relativeToIsoDate(value) {
    const text = String(value).trim();
    const m = text.match(/(\d+)\s*(second|minute|hour|day|week|month|year)s?\s*ago/i);
    if (!m)
        return text;
    const n = parseInt(m[1], 10);
    const unit = m[2].toLowerCase();
    const now = new Date();
    if (unit === 'day')
        now.setDate(now.getDate() - n);
    else if (unit === 'week')
        now.setDate(now.getDate() - n * 7);
    else if (unit === 'month')
        now.setMonth(now.getMonth() - n);
    else if (unit === 'year')
        now.setFullYear(now.getFullYear() - n);
    else if (unit === 'hour')
        now.setHours(now.getHours() - n);
    else if (unit === 'minute')
        now.setMinutes(now.getMinutes() - n);
    else
        now.setSeconds(now.getSeconds() - n);
    return now.toISOString().slice(0, 10);
}
function extractMangaInfoFromHtml(html, slug) {
    let title = slug;
    const m1 = html.match(/<h1[^>]*>([^<]+)<\/h1>/);
    if (m1)
        title = m1[1].trim();
    let altTitles = '';
    const m2 = html.match(/<p[^>]*class="[^"]*alt-titles[^"]*"[^>]*>([^<]+)<\/p>/);
    if (m2)
        altTitles = m2[1].trim();
    let description = metaContent(html, 'og:description') || metaContent(html, 'description');
    if (!description) {
        const m3 = html.match(/<div[^>]*id="description-content-tab"[^>]*>([\s\S]*?)<\/div>/);
        if (m3) {
            description = m3[1].replace(/<[^>]*>/g, '').trim();
        }
    }
    let cover = metaContent(html, 'og:image') || metaContent(html, 'twitter:image');
    if (!cover) {
        const m4 = html.match(/<img[^>]*src="([^"]+)"[^>]*alt="[^"]*cover[^"]*"[^>]*>/);
        if (m4)
            cover = m4[1];
    }
    let author = '';
    const authorLd = html.match(/"author"\s*:\s*\{\s*"@type"\s*:\s*"Person"\s*,\s*"name"\s*:\s*"([^"]+)"/);
    if (authorLd)
        author = authorLd[1].trim();
    if (!author) {
        const m5 = html.match(/<div[^>]*class="[^"]*text-neutral-200[^"]*"[^>]*>([^<]+)<\/div>/);
        if (m5)
            author = m5[1].trim();
    }
    const ldType = jsonLdValue(html, 'genre');
    const typeMatch = html.match(/Manhwa|Manga|Manhua/);
    const type = ldType === 'Manga' || ldType === 'Manhwa' || ldType === 'Manhua'
        ? ldType
        : typeMatch
            ? typeMatch[0]
            : 'Unknown';
    const ldStatus = jsonLdValue(html, 'status');
    const statusMatch = html.match(/Ongoing|Completed|Hiatus|Cancelled/);
    const status = ldStatus || (statusMatch ? statusMatch[0] : 'Unknown');
    const genres = [];
    const genreRe = /<a[^>]*href="[^"]*tag\/[^"]+"[^>]*>([^<]+)<\/a>/g;
    let gm;
    while ((gm = genreRe.exec(html)) !== null) {
        const g = gm[1].trim();
        if (g)
            genres.push(g);
    }
    const mangaId = extractMangaIdFromHtml(html);
    return {
        id: mangaId,
        slug,
        title,
        alt_title: altTitles,
        description,
        cover,
        author,
        artist: '',
        status,
        type,
        genres,
        chapters: [],
    };
}
function extractChaptersFromHtml(html) {
    const chapters = [];
    const chapterRe = /<a[^>]*href="([^"]+)"[^>]*>[\s\S]*?Chapter\s*([\d.]+)[\s\S]*?<span[^>]*class="[^"]*date[^"]*"[^>]*>([^<]+)<\/span>/g;
    let m;
    while ((m = chapterRe.exec(html)) !== null) {
        const url = m[1];
        const chapterNum = parseFloat(m[2]) || 0;
        const date = m[3].trim();
        const idMatch = url.match(/\/ch(\d+)-|\/ch(\d+)\//);
        const id = idMatch ? (idMatch[1] || idMatch[2]) : '0';
        chapters.push({
            number: chapterNum,
            slug: String(chapterNum),
            title: `Chapter ${chapterNum}`,
            date: relativeToIsoDate(date),
            url,
        });
    }
    return chapters;
}
async function search(query, userAgent) {
    const url = `${AUTH_URL}/auth/search`;
    const res = await fetch(url, {
        method: 'POST',
        headers: {
            'Content-Type': 'application/json',
            'User-Agent': userAgent,
        },
        body: JSON.stringify({ query, limit: 20 }),
    });
    if (!res.ok) {
        throw new Error(`HTTP error! status: ${res.status}`);
    }
    const json = await res.json();
    const results = (json.results || []).map((item) => ({
        id: String(item.id),
        slug: item.slug,
        title: item.title,
        cover: item.thumbnail,
        status: item.status,
        type: item.type,
    }));
    return {
        data: results,
        total: results.length,
        page: 1,
        per_page: results.length,
        has_more: false,
    };
}
async function getLatest(userAgent, page = 1) {
    const normalizedPage = normalizePage(page);
    const url = `${API_URL}/load`;
    const res = await fetch(url, {
        method: 'POST',
        headers: {
            'Content-Type': 'application/json',
            'User-Agent': userAgent,
        },
        body: JSON.stringify({
            page: normalizedPage,
            search: '',
            years: '[]',
            genres: '[]',
            types: '[]',
            statuses: '[]',
            sort: 'post_desc',
            genreMatchMode: 'any',
        }),
    });
    if (!res.ok) {
        throw new Error(`HTTP error! status: ${res.status}`);
    }
    const items = await res.json();
    const results = items.map((item) => {
        const slug = item.url.replace(/\/$/, '').split('/').pop() || '';
        return {
            id: item.id,
            slug,
            title: item.title,
            cover: item.cover,
            status: item.status,
            type: item.type,
        };
    });
    return {
        data: results,
        total: results.length,
        page: normalizedPage,
        per_page: 20,
        has_more: results.length === 20,
    };
}
async function getPopular(userAgent, page = 1) {
    const normalizedPage = normalizePage(page);
    const url = `${API_URL}/load`;
    const res = await fetch(url, {
        method: 'POST',
        headers: {
            'Content-Type': 'application/json',
            'User-Agent': userAgent,
        },
        body: JSON.stringify({
            page: normalizedPage,
            search: '',
            years: '[]',
            genres: '[]',
            types: '[]',
            statuses: '[]',
            sort: 'popular_desc',
            genreMatchMode: 'any',
        }),
    });
    if (!res.ok) {
        throw new Error(`HTTP error! status: ${res.status}`);
    }
    const items = await res.json();
    const results = items.map((item) => {
        const slug = item.url.replace(/\/$/, '').split('/').pop() || '';
        return {
            id: item.id,
            slug,
            title: item.title,
            cover: item.cover,
            status: item.status,
            type: item.type,
        };
    });
    return {
        data: results,
        total: results.length,
        page: normalizedPage,
        per_page: 20,
        has_more: results.length === 20,
    };
}
async function getFiltered(filter, userAgent, page = 1) {
    return search(filter, userAgent);
}
async function mangaInfo(identifier, userAgent) {
    const url = `${BASE_URL}/manga/${identifier}/`;
    const html = await fetchHtml(url, userAgent);
    let info = extractMangaInfoFromHtml(html, identifier);
    if (info.id !== '0') {
        const chaptersUrl = `${AUTH_URL}/manga-chapters?manga_id=${info.id}&offset=0&limit=500&order=DESC`;
        try {
            const chaptersResponse = await fetchJson(chaptersUrl, userAgent);
            if (chaptersResponse.success) {
                info.chapters = chaptersResponse.chapters
                    .map((item) => {
                    const chapterNum = parseFloat(item.chapter) || 0;
                    return {
                        number: chapterNum,
                        slug: String(item.chapter).trim(),
                        title: item.title && item.title !== 'N/A'
                            ? item.title
                            : `Chapter ${chapterNum}`,
                        date: relativeToIsoDate(item.date || ''),
                        url: item.url,
                    };
                })
                    .sort((a, b) => a.number - b.number);
            }
        }
        catch (e) {
            info.chapters = extractChaptersFromHtml(html);
        }
    }
    else {
        info.chapters = extractChaptersFromHtml(html);
    }
    return info;
}
async function getChapterImages(id, userAgent, chapter, page = 1, perPage = 5) {
    const chapterNum = chapter.replace('chapter-', '');
    const mangaUrl = `${BASE_URL}/manga/${id}/`;
    const html = await fetchHtml(mangaUrl, userAgent);
    const mangaId = extractMangaIdFromHtml(html);
    const chaptersUrl = `${AUTH_URL}/manga-chapters?manga_id=${mangaId}&offset=0&limit=500&order=DESC`;
    const chaptersResponse = await fetchJson(chaptersUrl, userAgent);
    let chapterId = null;
    if (chaptersResponse.success && chaptersResponse.chapters) {
        const chapterData = chaptersResponse.chapters.find((item) => parseFloat(item.chapter) === parseFloat(chapterNum));
        if (chapterData) {
            if (chapterData.id) {
                chapterId = String(chapterData.id);
            }
            else {
                const idMatch = chapterData.url.match(/\/ch(\d+)-|\/ch(\d+)\//);
                chapterId = idMatch ? (idMatch[1] || idMatch[2]) : null;
            }
        }
    }
    if (!chapterId) {
        return { images: [], total: 0, page, per_page: perPage, has_more: false };
    }
    const url = `${AUTH_URL}/chapter-content?chapter_id=${chapterId}`;
    const response = await fetchJson(url, userAgent);
    const allImages = response.images || [];
    const total = allImages.length;
    const start = (page - 1) * perPage;
    const end = Math.min(start + perPage, total);
    const paginated = start < total ? allImages.slice(start, end) : [];
    return {
        images: paginated,
        total,
        page,
        per_page: perPage,
        has_more: end < total,
    };
}
client.setSearch(search);
client.setGetPopular(getPopular);
client.setGetLatest(getLatest);
client.setGetFiltered(getFiltered);
client.setMangaInfo(mangaInfo);
client.setChapterImages(getChapterImages);
async function handleCall(method, params) {
    return client.call(method, params);
}
exports.default = client;
client.startBrowserHost();
