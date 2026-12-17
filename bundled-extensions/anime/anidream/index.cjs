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
    async runRpcServer() {
        const readline = require('readline');
        const rl = readline.createInterface({ input: process.stdin, output: process.stdout, terminal: false });
        for await (const line of rl) {
            const trimmed = line.trim();
            if (!trimmed)
                continue;
            try {
                const request = JSON.parse(trimmed);
                const method = request.method;
                const params = request.params || [];
                const id = request.id;
                let result;
                try {
                    result = await this.call(method, params);
                }
                catch (err) {
                    process.stdout.write(JSON.stringify({ jsonrpc: '2.0', error: { code: -32603, message: err.message }, id }) + '\n');
                    continue;
                }
                process.stdout.write(JSON.stringify({ jsonrpc: '2.0', result, id }) + '\n');
            }
            catch (err) {
                process.stdout.write(JSON.stringify({ jsonrpc: '2.0', error: { code: -32700, message: err.message }, id: null }) + '\n');
            }
        }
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
            const decoded = Buffer.from(hash, 'base64').toString('utf8').trim();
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


// ===== Extension: anidream =====
"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.config = exports.client = void 0;
exports.handleCall = handleCall;
const BASE_URL = 'https://anidream.to';
const DEFAULT_UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Safari/537.36';
const PER_PAGE = 24;
const config = {
    id: 'anidream',
    name: 'AniDream',
    version: '1.0.0',
    kind: 'anime',
    description: 'AniDream anime extension - Watch anime from AniDream',
    author: 'wzread',
    icon: './extension_icon.png',
};
exports.config = config;
const client = new ExtensionClient(config);
exports.client = client;
function uaOf(userAgent) {
    return userAgent && userAgent.trim() ? userAgent : DEFAULT_UA;
}
function normalizePage(page) {
    if (typeof page === 'string' && page.includes('Mozilla/'))
        return 1;
    const parsed = parseInt(String(page), 10);
    return isNaN(parsed) || parsed < 1 ? 1 : parsed;
}
function matchAll(re, html) {
    return Array.from(html.matchAll(re));
}
async function fetchHtml(url, userAgent) {
    const res = await fetch(url, {
        headers: {
            'User-Agent': uaOf(userAgent),
            Accept: 'text/html,application/xhtml+xml',
            'Accept-Language': 'en-US,en;q=0.9',
        },
    });
    if (!res.ok) {
        const err = new Error(`HTTP error! status: ${res.status}`);
        err.status = res.status;
        throw err;
    }
    return res.text();
}
function paginatePage(items, page) {
    return {
        data: items,
        total: items.length,
        page,
        per_page: PER_PAGE,
        has_more: items.length >= PER_PAGE,
    };
}
function pageUrl(base, page) {
    if (page <= 1)
        return base;
    return `${base.replace(/\/$/, '')}/page/${page}/`;
}
function parseGenericCards(html) {
    const items = [];
    const seen = new Set();
    for (const cap of matchAll(/<a\s+href="([^"]+)"[^>]*>([\s\S]*?)<\/a>/g, html)) {
        const href = decodeHtmlEntities(cap[1]);
        if (!href.includes('/anime/'))
            continue;
        const slug = slugFromUrl(href);
        if (!slug || seen.has(slug))
            continue;
        const block = cap[2];
        const imgTag = block.match(/<img[^>]*>/)?.[0] || '';
        const cover = decodeHtmlEntities(imgTag.match(/\bdata-src="([^"]+)"/)?.[1] || imgTag.match(/\bsrc="([^"]+)"/)?.[1] || '');
        const alt = stripTags(imgTag.match(/\balt="([^"]+)"/)?.[1] || '');
        const spanTitle = stripTags(block.match(/<span[^>]*>([^<]+)<\/span>/)?.[1] || '');
        const title = alt || spanTitle;
        if (!title)
            continue;
        seen.add(slug);
        items.push({ id: slug, slug, title, cover, status: 'Ongoing', type: 'Unknown' });
    }
    return items;
}
function parseCards(html) {
    const flw = parseFlwItem(html);
    if (flw.length > 0)
        return flw;
    return parseGenericCards(html);
}
async function search(query, userAgent) {
    const page = 1;
    const html = await fetchHtml(`${BASE_URL}/?s=${encodeURIComponent(query)}`, userAgent);
    return paginatePage(parseCards(html), page);
}
async function getPopular(userAgent, page = 1) {
    const currentPage = normalizePage(page);
    const html = await fetchHtml(pageUrl(`${BASE_URL}/most-popular-anime/`, currentPage), userAgent);
    return paginatePage(parseCards(html), currentPage);
}
async function getLatest(userAgent, page = 1) {
    const currentPage = normalizePage(page);
    const html = await fetchHtml(pageUrl(`${BASE_URL}/recently-updated/`, currentPage), userAgent);
    return paginatePage(parseCards(html), currentPage);
}
async function getPagination(userAgent, page = 1) {
    const currentPage = normalizePage(page);
    const html = await fetchHtml(pageUrl(`${BASE_URL}/most-popular-anime/`, currentPage), userAgent);
    return paginatePage(parseCards(html), currentPage);
}
async function getFiltered(filter, userAgent, page = 1) {
    const currentPage = normalizePage(page);
    const raw = String(filter || '').trim();
    const genreMatch = raw.match(/genre=([^&]+)/) || raw.match(/^genre\/(.+)$/);
    const genre = decodeURIComponent(genreMatch?.[1] || raw)
        .trim()
        .toLowerCase()
        .replace(/[\s_]+/g, '-')
        .replace(/[^a-z0-9-]/g, '')
        .replace(/-+/g, '-');
    if (genre) {
        const html = await fetchHtml(pageUrl(`${BASE_URL}/genre/${genre}/`, currentPage), userAgent);
        return paginatePage(parseCards(html), currentPage);
    }
    return getPopular(userAgent, currentPage);
}
function episodeUrlVariants(slug, episode) {
    const ep = String(episode).replace(/^0+/, '') || '1';
    return [
        `${BASE_URL}/${slug}-episode-${ep}/`,
        `${BASE_URL}/${slug}-episode-${ep}-english-sub/`,
        `${BASE_URL}/${slug}-episode-${ep}-english-subbed/`,
    ];
}
async function fetchFirstOk(urls, userAgent) {
    let lastErr = null;
    for (const url of urls) {
        try {
            return await fetchHtml(url, userAgent);
        }
        catch (err) {
            lastErr = err;
            if (err?.status !== 404)
                throw err;
        }
    }
    throw lastErr || new Error('No episode page found');
}
function parseAnimeDetails(html, slug) {
    const title = stripTags(html.match(/<h2[^>]*class="[^"]*\bfilm-name\b[^"]*"[^>]*>([\s\S]*?)<\/h2>/)?.[1] || html.match(/<h1[^>]*>([\s\S]*?)<\/h1>/)?.[1] || '') || slug;
    const altTitle = decodeHtmlEntities(html.match(/\bdata-jname="([^"]*)"/)?.[1] || html.match(/<h2[^>]*data-jname="([^"]*)"/)?.[1] || '');
    const posterBlock = html.match(/<div[^>]*class="[^"]*\banisc-poster\b[^"]*"[^>]*>([\s\S]*?)<\/div>/)?.[1] || '';
    const posterImg = posterBlock.match(/<img[^>]*>/)?.[0] || '';
    const cover = decodeHtmlEntities(posterImg.match(/\bdata-src="([^"]+)"/)?.[1] || posterImg.match(/\bsrc="([^"]+)"/)?.[1] || '');
    const description = stripTags(html.match(/<div[^>]*class="[^"]*\bfilm-description\b[^"]*"[^>]*>([\s\S]*?)<\/div>/)?.[1] || '') ||
        stripTags(html.match(/<p[^>]*class="[^"]*\bdesc\b[^"]*"[^>]*>([\s\S]*?)<\/p>/)?.[1] || '');
    const info = {};
    for (const cap of matchAll(/<div[^>]*class="[^"]*\bitem\b[^"]*"[^>]*>([\s\S]*?)<\/div>/g, html)) {
        const block = cap[1];
        const label = stripTags(block.match(/<span[^>]*class="[^"]*\bine-name\b[^"]*"[^>]*>([\s\S]*?)<\/span>/)?.[1] || block.match(/<span[^>]*>([^<]+)<\/span>/)?.[1] || '');
        const valueSpan = block.match(/<div[^>]*class="[^"]*\bine-name\b[^"]*"[^>]*>[\s\S]*?<\/span>\s*(?:<span[^>]*>)?([\s\S]*?)(?:<\/span>)?<\/div>/)?.[1];
        const value = stripTags(valueSpan || block.replace(/<span[^>]*class="[^"]*\bine-name\b[^"]*"[^>]*>[\s\S]*?<\/span>/, ''));
        if (label)
            info[label.replace(/:$/, '').toLowerCase()] = value;
    }
    const genres = [];
    for (const cap of matchAll(/<a[^>]*href="[^"]*\/genre\/[^"]+"[^>]*>([\s\S]*?)<\/a>/g, html)) {
        const genre = stripTags(cap[1]);
        if (genre && !genres.includes(genre))
            genres.push(genre);
    }
    return {
        id: slug,
        slug,
        title,
        alt_title: altTitle,
        description,
        cover,
        author: info['studios'] || info['studio'] || '',
        artist: '',
        status: info['status'] || 'Unknown',
        type: info['type'] || 'TV',
        genres,
    };
}
async function mangaInfo(identifier, userAgent) {
    const slug = slugFromUrl(identifier);
    const html = await fetchHtml(`${BASE_URL}/anime/${slug}/`, userAgent);
    const details = parseAnimeDetails(html, slug);
    let chapters = [];
    try {
        const epHtml = await fetchFirstOk(episodeUrlVariants(slug, '1'), userAgent);
        chapters = parseEpisodeList(epHtml, slug, BASE_URL);
        if (chapters.length === 0) {
            const detailEpisodes = parseEpisodeList(html, slug, BASE_URL);
            if (detailEpisodes.length > 0)
                chapters = detailEpisodes;
        }
    }
    catch {
        chapters = parseEpisodeList(html, slug, BASE_URL);
    }
    return { ...details, chapters };
}
async function getEpisodeStreams(identifier, userAgent, chapter) {
    const slug = slugFromUrl(identifier);
    const ep = String(chapter || '1').replace(/^episode-/, '');
    const html = await fetchFirstOk(episodeUrlVariants(slug, ep), userAgent);
    const streams = parseEpisodeServers(html);
    return { streams, total: streams.length };
}
client.setSearch(search);
client.setGetPopular(getPopular);
client.setGetLatest(getLatest);
client.setGetPagination(getPagination);
client.setGetFiltered(getFiltered);
client.setMangaInfo(mangaInfo);
client.setEpisodeStreams(getEpisodeStreams);
async function handleCall(method, params) {
    return client.call(method, params);
}
exports.default = client;
if (require.main === module) {
    client.runRpcServer().catch((err) => {
        console.error('RPC server error:', err);
        process.exit(1);
    });
}
