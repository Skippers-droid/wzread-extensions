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
    getHasNovels() { return this.config.has_novels ?? false; }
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
    normalizePageParam(params) {
        if (params.length >= 2 && typeof params[0] === 'string' && params[0].includes('Mozilla/')) {
            return typeof params[1] === 'number' ? params[1] : 1;
        }
        return typeof params[0] === 'number' ? params[0] : 1;
    }
    normalizeIsNovelParam(params) {
        for (const param of params) {
            if (param === true)
                return true;
            if (typeof param !== 'string')
                continue;
            const value = param.trim().toLowerCase();
            if (value === 'novel' || value === 'novels')
                return true;
        }
        return false;
    }
    async call(method, params) {
        const ua = this.userAgent;
        switch (method) {
            case 'search': return await this.functions.search?.(params[0] || '', ua, this.normalizeIsNovelParam(params.slice(1)));
            case 'getPopular': return await this.functions.getPopular?.(ua, this.normalizePageParam(params), this.normalizeIsNovelParam(params));
            case 'getLatest': return await this.functions.getLatest?.(ua, this.normalizePageParam(params), this.normalizeIsNovelParam(params));
            case 'getFiltered': return await this.functions.getFiltered?.(params[0] || '', ua, params[2] ?? params[1] ?? 1, this.normalizeIsNovelParam(params));
            case 'getPagination': return await this.functions.getPagination?.(ua, this.normalizePageParam(params), this.normalizeIsNovelParam(params));
            case 'manga_info': return await this.functions.mangaInfo?.(params[0] || '', ua, this.normalizeIsNovelParam(params.slice(1)));
            case 'novel_info': return await (this.functions.novelInfo ?? this.functions.mangaInfo)?.(params[0] || '', ua, true);
            case 'novelInfo': return await (this.functions.novelInfo ?? this.functions.mangaInfo)?.(params[0] || '', ua, true);
            case 'get_novel_chapter':
            case 'novel_chapter':
            case 'novelChapter': return await this.functions.novelChapter?.(params[0] || '', ua, params[1] || '');
            case 'get_chapter_images': return await this.functions.chapterImages?.(params[0] || '', ua, params[1] || '', params[2] || 1, params[3] || 5);
            case 'extension_info': return { id: this.config.id, name: this.config.name, version: this.config.version, description: this.config.description, author: this.config.author, cover: this.config.cover ?? this.config.icon, icon: this.config.icon ?? this.config.cover, has_novels: this.config.has_novels ?? false };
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
    client.setNovelInfo(mangaInfo);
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
        this.client.setNovelInfo(this.mangaInfo.bind(this));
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


// ===== Extension: asurascans =====
"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.config = exports.client = void 0;
exports.handleCall = handleCall;
const SITE_URL = 'https://asurascans.com';
const API_URL = 'https://api.asurascans.com/api';
const DEFAULT_UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Safari/537.36';
const PER_PAGE = 20;
const config = {
    id: 'asurascans',
    name: 'Asura Scans',
    version: '1.0.0',
    description: 'Asura Scans extension - Read comics and novels from Asura Scans',
    author: 'wzread',
    icon: './extension_icon.webp',
    has_novels: true,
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
function normalizePerPage(perPage) {
    const parsed = parseInt(String(perPage), 10);
    return isNaN(parsed) || parsed < 1 ? 5 : parsed;
}
function titleCase(value) {
    const text = String(value || '').trim();
    if (!text)
        return 'Unknown';
    return text.charAt(0).toUpperCase() + text.slice(1).toLowerCase();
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
async function fetchJson(url, userAgent) {
    const res = await fetch(url, {
        headers: {
            'User-Agent': uaOf(userAgent),
            Accept: 'application/json',
        },
    });
    if (!res.ok) {
        const err = new Error(`HTTP error! status: ${res.status}`);
        err.status = res.status;
        throw err;
    }
    return res.json();
}
function isNotFound(err) {
    return err?.status === 404 || String(err?.message || err).includes('404');
}
function decodeEntities(value) {
    return String(value)
        .replace(/&amp;/g, '&')
        .replace(/&lt;/g, '<')
        .replace(/&gt;/g, '>')
        .replace(/&quot;/g, '"')
        .replace(/&apos;/g, "'")
        .replace(/&#39;/g, "'")
        .replace(/&nbsp;/g, ' ')
        .replace(/&#x([0-9a-fA-F]+);/g, (_m, hex) => String.fromCharCode(parseInt(hex, 16)))
        .replace(/&#(\d+);/g, (_m, dec) => String.fromCharCode(parseInt(dec, 10)));
}
function stripTags(value) {
    return decodeEntities(String(value).replace(/<[^>]+>/g, ' '))
        .replace(/\s+/g, ' ')
        .trim();
}
function matchAll(re, html) {
    return Array.from(html.matchAll(re));
}
function stripUrlToken(segment) {
    return String(segment || '').replace(/-[0-9a-f]{8}$/i, '');
}
function metaContent(html, key) {
    const forward = html.match(new RegExp(`<meta[^>]*(?:property|name)="${key}"[^>]*\\bcontent="([^"]*)"`))?.[1];
    if (forward)
        return forward;
    return html.match(new RegExp(`<meta[^>]*\\bcontent="([^"]*)"[^>]*(?:property|name)="${key}"`))?.[1] || '';
}
function absoluteUrl(url) {
    const u = decodeEntities(String(url || '').trim());
    if (!u)
        return '';
    if (u.startsWith('//'))
        return `https:${u}`;
    if (u.startsWith('/'))
        return `${SITE_URL}${u}`;
    if (!/^[a-z][a-z0-9+.-]*:/i.test(u))
        return `${SITE_URL}/${u}`;
    return u;
}
function coverFromHtml(html) {
    const og = absoluteUrl(metaContent(html, 'og:image'));
    if (og)
        return og;
    const twitter = absoluteUrl(metaContent(html, 'twitter:image'));
    if (twitter)
        return twitter;
    const img = html.match(/<img[^>]*\bsrc="([^"]*asura-images\/covers\/[^"]+)"/)?.[1] || '';
    return absoluteUrl(decodeEntities(img).replace(/-(?:160|400)\.(webp|jpg|png)$/i, '.$1'));
}
function encodeSeriesId(parts) {
    const slug = stripUrlToken(parts.slug);
    return parts.kind === 'novel' ? `novel__${slug}` : slug;
}
function parseSeriesId(identifier) {
    const raw = String(identifier ?? '').trim();
    if (raw.startsWith('novel__')) {
        return { kind: 'novel', slug: stripUrlToken(raw.slice('novel__'.length)) };
    }
    if (raw.startsWith('comic__')) {
        return { kind: 'comic', slug: stripUrlToken(raw.slice('comic__'.length)) };
    }
    if (raw.includes('/novels/')) {
        const slug = raw.split('/novels/')[1]?.split(/[/?#]+/)[0] || '';
        return { kind: 'novel', slug: stripUrlToken(slug) };
    }
    if (raw.includes('/comics/')) {
        const slug = raw.split('/comics/')[1]?.split(/[/?#]+/)[0] || '';
        return { kind: 'comic', slug: stripUrlToken(slug) };
    }
    return { kind: 'comic', slug: stripUrlToken(raw) };
}
function seriesPageUrl(kind, slug) {
    return `${SITE_URL}/${kind === 'novel' ? 'novels' : 'comics'}/${slug}`;
}
function chapterPageUrl(kind, slug, chapterSegment) {
    return `${seriesPageUrl(kind, slug)}/chapter/${chapterSegment}`;
}
function normalizeChapterSegment(chapter) {
    const raw = String(chapter ?? '').trim();
    if (!raw)
        return '';
    const urlMatch = raw.match(/\/chapter\/([^/?#]+)/);
    if (urlMatch)
        return decodeURIComponent(urlMatch[1]);
    const slugMatch = raw.match(/^chapter-(\d+(?:\.\d+)?)$/i);
    if (slugMatch)
        return slugMatch[1];
    return raw;
}
function chapterNumberOf(segment) {
    const parsed = parseFloat(segment);
    return isNaN(parsed) ? 0 : parsed;
}
function decodeAstroValue(value) {
    if (Array.isArray(value))
        return decodeAstroNode(value);
    if (value && typeof value === 'object') {
        const out = {};
        for (const key of Object.keys(value))
            out[key] = decodeAstroNode(value[key]);
        return out;
    }
    return value;
}
function decodeAstroNode(node) {
    if (!Array.isArray(node))
        return decodeAstroValue(node);
    if (node.length === 0)
        return undefined;
    const tag = node[0];
    if (tag === 0) {
        if (node.length < 2)
            return undefined;
        const value = node[1];
        if (Array.isArray(value))
            return value.map((item) => decodeAstroNode(item));
        if (value && typeof value === 'object')
            return decodeAstroValue(value);
        return value;
    }
    if (tag === 1) {
        const value = node[1];
        if (Array.isArray(value))
            return value.map((item) => decodeAstroNode(item));
        return decodeAstroValue(value);
    }
    if (tag === 2)
        return node[1];
    return node.map((item) => decodeAstroNode(item));
}
function findIslands(html) {
    const islands = [];
    const islandRe = /<astro-island\b[^>]*>/g;
    for (const cap of matchAll(islandRe, html)) {
        const tag = cap[0];
        const component = tag.match(/\bcomponent-url="([^"]+)"/)?.[1] || '';
        const propsAttr = tag.match(/\bprops="([^"]*)"/)?.[1];
        if (!component || propsAttr == null)
            continue;
        try {
            const rawProps = JSON.parse(decodeEntities(propsAttr));
            if (!rawProps || typeof rawProps !== 'object' || Array.isArray(rawProps)) {
                continue;
            }
            const props = {};
            for (const key of Object.keys(rawProps)) {
                props[key] = decodeAstroNode(rawProps[key]);
            }
            islands.push({ component, props });
        }
        catch {
        }
    }
    return islands;
}
function findIsland(html, componentPart, predicate) {
    for (const island of findIslands(html)) {
        if (!island.component.includes(componentPart))
            continue;
        if (predicate && !predicate(island.props))
            continue;
        return island.props;
    }
    return null;
}
function findJsonLd(html, types) {
    const scriptRe = /<script type="application\/ld\+json">([\s\S]*?)<\/script>/g;
    for (const cap of matchAll(scriptRe, html)) {
        try {
            const data = JSON.parse(cap[1]);
            const entries = Array.isArray(data) ? data : [data];
            for (const entry of entries) {
                if (entry && types.includes(String(entry['@type'] || '')))
                    return entry;
            }
        }
        catch {
        }
    }
    return null;
}
function slugOfItem(item) {
    if (item?.slug)
        return stripUrlToken(String(item.slug));
    const publicUrl = String(item?.public_url || '');
    const segment = publicUrl.split('/').filter(Boolean).pop() || '';
    return stripUrlToken(segment);
}
function toComicResult(item) {
    const slug = slugOfItem(item);
    return {
        id: slug,
        slug,
        title: item?.title || slug,
        cover: absoluteUrl(item?.cover_url || item?.cover || ''),
        status: titleCase(item?.status || ''),
        type: titleCase(item?.type || ''),
        kind: 'comic',
    };
}
function toNovelResult(item) {
    const slug = slugOfItem(item);
    return {
        id: encodeSeriesId({ kind: 'novel', slug }),
        slug: encodeSeriesId({ kind: 'novel', slug }),
        title: item?.title || slug,
        cover: absoluteUrl(item?.cover_url || item?.cover || ''),
        status: titleCase(item?.status || ''),
        type: 'Novel',
        kind: 'novel',
    };
}
function deduplicateResults(results) {
    const seen = new Set();
    return results.filter((item) => {
        if (seen.has(item.id))
            return false;
        seen.add(item.id);
        return true;
    });
}
function paginate(items, page, perPage) {
    const start = (page - 1) * perPage;
    const data = items.slice(start, start + perPage);
    return {
        data,
        total: items.length,
        page,
        per_page: perPage,
        has_more: start + data.length < items.length,
    };
}
function parseGenericCards(html, kind) {
    const results = [];
    const seen = new Set();
    const prefix = kind === 'novel' ? '/novels/' : '/comics/';
    const anchorRe = /<a\s+href="([^"]+)"[^>]*>([\s\S]*?)<\/a>/g;
    for (const cap of matchAll(anchorRe, html)) {
        const href = decodeEntities(cap[1]).replace(SITE_URL, '');
        const block = cap[2];
        if (!href.startsWith(prefix))
            continue;
        const segment = href.slice(prefix.length).split(/[/?#]+/)[0];
        if (!segment || segment === 'chapter')
            continue;
        const slug = stripUrlToken(segment);
        if (!slug)
            continue;
        const id = encodeSeriesId({ kind, slug });
        if (seen.has(id))
            continue;
        const imgTag = block.match(/<img[^>]*>/)?.[0] || '';
        const altTitle = stripTags(imgTag.match(/\balt="([^"]+)"/)?.[1] || '');
        const spanTitle = stripTags(block.match(/<span[^>]*class="[^"]*(?:truncate|line-clamp-2)[^"]*"[^>]*>([\s\S]*?)<\/span>/)?.[1] || '');
        const title = altTitle || spanTitle;
        if (!title)
            continue;
        seen.add(id);
        let cover = decodeEntities(imgTag.match(/\bsrc="([^"]+)"/)?.[1] || '');
        cover = cover.replace(/-\d+\.webp(\?.*)?$/, '.webp$1');
        results.push({
            id,
            slug: id,
            title,
            cover,
            status: 'Ongoing',
            type: kind === 'novel' ? 'Novel' : 'Manhwa',
            kind,
        });
    }
    return results;
}
async function fetchComicsHome(userAgent, page) {
    const url = page > 1 ? `${SITE_URL}/comics?page=${page}` : `${SITE_URL}/comics`;
    return fetchHtml(url, userAgent);
}
async function getPopular(userAgent, page = 1, isNovel = false) {
    const currentPage = normalizePage(page);
    const html = await fetchComicsHome(userAgent, currentPage);
    if (isNovel) {
        const novelProps = findIsland(html, 'TrendingSection', (p) => String(p.title || '').toLowerCase().includes('novel')) ||
            findIsland(html, 'TrendingSection', (p) => Array.isArray(p.items) && String(p.items[0]?.public_url || '').startsWith('/novels/'));
        const novelItems = Array.isArray(novelProps?.items) ? novelProps.items.map(toNovelResult) : [];
        if (novelItems.length > 0)
            return paginate(deduplicateResults(novelItems), currentPage, PER_PAGE);
        return fetchNovelSeriesPage(userAgent, '', currentPage);
    }
    const props = findIsland(html, 'TrendingSection', (p) => p.title === 'Trending Comics') ||
        findIsland(html, 'TrendingSection', (p) => Array.isArray(p.items) && String(p.items[0]?.public_url || '').startsWith('/comics/'));
    const items = Array.isArray(props?.items)
        ? props.items.map(toComicResult)
        : parseGenericCards(html, 'comic');
    return paginate(deduplicateResults(items), currentPage, PER_PAGE);
}
async function getLatest(userAgent, page = 1, isNovel = false) {
    const currentPage = normalizePage(page);
    if (isNovel)
        return fetchNovelSeriesPage(userAgent, '', currentPage);
    const html = await fetchComicsHome(userAgent, currentPage);
    const props = findIsland(html, 'LatestUpdates');
    let items = [];
    if (props && Array.isArray(props.chapters)) {
        for (const chapter of props.chapters) {
            const slug = stripUrlToken(String(chapter?.comic_slug || slugOfItem({ public_url: chapter?.comic_public_url }) || ''));
            if (!slug)
                continue;
            items.push({
                id: slug,
                slug,
                title: chapter?.comic_name || slug,
                cover: chapter?.comic_cover || '',
                status: 'Ongoing',
                type: titleCase(chapter?.type || '') === 'Unknown' ? 'Manhwa' : titleCase(chapter?.type || ''),
                kind: 'comic',
            });
        }
    }
    else {
        items = parseGenericCards(html, 'comic');
    }
    return paginate(deduplicateResults(items), currentPage, PER_PAGE);
}
async function getPagination(userAgent, page = 1, isNovel = false) {
    const currentPage = normalizePage(page);
    if (isNovel) {
        try {
            const novelsHtml = await fetchHtml(`${SITE_URL}/novels`, userAgent);
            const sidebar = findIsland(novelsHtml, 'PopularSidebar');
            const novelItems = Array.isArray(sidebar?.items) ? sidebar.items.map(toNovelResult) : [];
            if (novelItems.length > 0)
                return paginate(deduplicateResults(novelItems), currentPage, PER_PAGE);
        }
        catch {
        }
        return fetchNovelSeriesPage(userAgent, '', currentPage);
    }
    const html = await fetchComicsHome(userAgent, currentPage);
    const props = findIsland(html, 'PopularSidebar');
    const items = Array.isArray(props?.items)
        ? props.items.map(toComicResult)
        : parseGenericCards(html, 'comic');
    return paginate(deduplicateResults(items), currentPage, PER_PAGE);
}
async function searchComics(query, userAgent) {
    const url = `${API_URL}/search?q=${encodeURIComponent(query)}`;
    const data = await fetchJson(url, userAgent);
    const items = Array.isArray(data?.data) ? data.data.map(toComicResult) : [];
    const total = typeof data?.meta?.total === 'number' ? data.meta.total : items.length;
    const perPage = typeof data?.meta?.per_page === 'number' && data.meta.per_page > 0
        ? data.meta.per_page
        : items.length;
    return {
        data: deduplicateResults(items),
        total,
        page: 1,
        per_page: perPage,
        has_more: items.length < total,
    };
}
async function fetchNovelSeriesPage(userAgent, search, page) {
    const params = new URLSearchParams({
        sort: 'update',
        limit: String(PER_PAGE),
        offset: String((page - 1) * PER_PAGE),
    });
    if (search)
        params.set('search', search);
    const url = `${API_URL}/novel-series?${params.toString()}`;
    const data = await fetchJson(url, userAgent);
    const items = Array.isArray(data?.data) ? data.data.map(toNovelResult) : [];
    const total = typeof data?.meta?.total === 'number' ? data.meta.total : items.length;
    return {
        data: deduplicateResults(items),
        total,
        page,
        per_page: PER_PAGE,
        has_more: (page - 1) * PER_PAGE + items.length < total,
    };
}
async function searchNovels(query, userAgent) {
    return fetchNovelSeriesPage(userAgent, query, 1);
}
async function search(query, userAgent, isNovel = false) {
    if (isNovel)
        return searchNovels(query, userAgent);
    return searchComics(query, userAgent);
}
function normalizeGenreSlug(filter) {
    return String(filter || '')
        .trim()
        .toLowerCase()
        .replace(/[\s_]+/g, '-')
        .replace(/[^a-z0-9-]/g, '')
        .replace(/-+/g, '-');
}
async function getFiltered(filter, userAgent, page = 1, isNovel = false) {
    const currentPage = normalizePage(page);
    const genre = normalizeGenreSlug(filter);
    const url = isNovel
        ? `${SITE_URL}/browse/novels?genres=${encodeURIComponent(genre)}`
        : `${SITE_URL}/browse/comics?genres=${encodeURIComponent(genre)}`;
    try {
        const html = await fetchHtml(url, userAgent);
        return paginate(deduplicateResults(parseGenericCards(html, isNovel ? 'novel' : 'comic')), currentPage, PER_PAGE);
    }
    catch (err) {
        if (isNotFound(err)) {
            return { data: [], total: 0, page: currentPage, per_page: PER_PAGE, has_more: false };
        }
        throw err;
    }
}
function parseComicChapterAnchors(html, slug) {
    const chapters = [];
    const seen = new Set();
    const anchorRe = /<a\s+href="([^"]+)"[^>]*>([\s\S]*?)<\/a>/g;
    for (const cap of matchAll(anchorRe, html)) {
        const href = decodeEntities(cap[1]);
        const segMatch = href.match(/\/chapter\/([^/?#]+)/);
        if (!segMatch)
            continue;
        const number = chapterNumberOf(normalizeChapterSegment(segMatch[1]));
        if (!number || seen.has(number))
            continue;
        seen.add(number);
        const text = stripTags(cap[2]);
        const titleMatch = text.match(/^Chapter\s+[\d.]+\s*(?:-\s*)?([\s\S]*)$/);
        chapters.push({
            number,
            slug: String(number),
            title: titleMatch?.[1]?.trim() || `Chapter ${number}`,
            date: '',
            url: chapterPageUrl('comic', slug, String(number)),
            is_locked: false,
        });
    }
    chapters.sort((a, b) => a.number - b.number);
    return chapters;
}
async function comicMangaInfo(slug, userAgent) {
    const html = await fetchHtml(seriesPageUrl('comic', slug), userAgent);
    const modal = findIsland(html, 'DescriptionModal');
    const chapterList = findIsland(html, 'ChapterListReact');
    const jsonLd = findJsonLd(html, ['ComicSeries', 'Article']) || {};
    const title = stripTags(String(modal?.title || '')) ||
        stripTags(String(jsonLd.name || '')) ||
        stripTags(html.match(/<h1[^>]*>([\s\S]*?)<\/h1>/)?.[1] || '') ||
        stripTags(metaContent(html, 'og:title').replace(/\s*\|\s*Asura Scans$/, '')) ||
        slug;
    const altTitle = stripTags(String(modal?.alternativeTitles || '')) ||
        stripTags(String(jsonLd.alternateName || '')) ||
        stripTags(html.match(/<p id="alt-titles"[^>]*>([\s\S]*?)<\/p>/)?.[1] || '');
    const description = stripTags(String(modal?.description || '')) ||
        stripTags(html.match(/<div id="description-text"[^>]*>([\s\S]*?)<\/div>/)?.[1] || '') ||
        decodeEntities(metaContent(html, 'og:description'));
    const cover = absoluteUrl(String(modal?.coverUrl || '')) ||
        absoluteUrl(typeof jsonLd.image === 'string' ? jsonLd.image : jsonLd.image?.url || '') ||
        coverFromHtml(html);
    const author = stripTags(String(modal?.author || '')) ||
        stripTags(String(jsonLd.author?.name || ''));
    const artist = stripTags(String(modal?.artist || '')) ||
        stripTags(String(jsonLd.illustrator?.name || ''));
    const genres = Array.isArray(modal?.genres)
        ? modal.genres
            .map((g) => (typeof g === 'string' ? g : g?.name || ''))
            .filter((g) => Boolean(g))
        : Array.isArray(jsonLd.genre)
            ? jsonLd.genre.map((g) => String(g))
            : [];
    let chapters = [];
    if (chapterList && Array.isArray(chapterList.chapters)) {
        const seen = new Set();
        for (const chapter of chapterList.chapters) {
            const number = Number(chapter?.number) || 0;
            if (!number || seen.has(number))
                continue;
            seen.add(number);
            chapters.push({
                number,
                slug: String(number),
                title: chapter?.title ? String(chapter.title) : `Chapter ${number}`,
                date: chapter?.published_at ? String(chapter.published_at).slice(0, 10) : '',
                url: chapterPageUrl('comic', slug, String(number)),
                is_locked: chapter?.free === false,
            });
        }
        chapters.sort((a, b) => a.number - b.number);
    }
    if (chapters.length === 0) {
        chapters = parseComicChapterAnchors(html, slug);
    }
    return {
        id: slug,
        slug,
        title,
        alt_title: altTitle,
        description,
        cover,
        author,
        artist,
        status: modal?.status ? titleCase(String(modal.status)) : 'Unknown',
        type: modal?.type ? titleCase(String(modal.type)) : 'Unknown',
        genres,
        chapters,
    };
}
function parseNovelChapterAnchors(html, slug) {
    const chapters = [];
    const seen = new Set();
    const anchorRe = /<a\s+href="([^"]+)"[^>]*>([\s\S]*?)<\/a>/g;
    for (const cap of matchAll(anchorRe, html)) {
        const href = decodeEntities(cap[1]);
        if (!href.startsWith('/novels/'))
            continue;
        const segMatch = href.match(/\/chapter\/([^/?#]+)/);
        if (!segMatch)
            continue;
        const number = chapterNumberOf(normalizeChapterSegment(segMatch[1]));
        if (seen.has(number))
            continue;
        seen.add(number);
        const text = stripTags(cap[2]);
        const titleMatch = text.match(/^Chapter\s+[\d.]+\s*(?:-\s*)?([\s\S]*)$/);
        chapters.push({
            number,
            slug: String(number),
            title: titleMatch?.[1]?.trim() || `Chapter ${number}`,
            date: '',
            url: chapterPageUrl('novel', slug, String(number)),
        });
    }
    chapters.sort((a, b) => a.number - b.number);
    return chapters;
}
async function novelMangaInfo(slug, userAgent) {
    const html = await fetchHtml(seriesPageUrl('novel', slug), userAgent);
    const id = encodeSeriesId({ kind: 'novel', slug });
    const title = stripTags(html.match(/<h1[^>]*>([\s\S]*?)<\/h1>/)?.[1] || '') ||
        stripTags(metaContent(html, 'og:title').replace(/\s*-\s*Asura Scans$/, '')) ||
        slug;
    const altTitle = stripTags(html.match(/<p id="alt-titles"[^>]*>([\s\S]*?)<\/p>/)?.[1] || '');
    const description = stripTags(html.match(/<div id="description-text"[^>]*>([\s\S]*?)<\/div>/)?.[1] || '') ||
        stripTags(html.match(/<div id="mobile-description-text"[^>]*>([\s\S]*?)<\/div>/)?.[1] || '') ||
        decodeEntities(metaContent(html, 'description'));
    const cover = coverFromHtml(html);
    const authorMatch = html.match(/<a\s+href="\/browse\/novels\?author=([^"]+)"[^>]*>([\s\S]*?)<\/a>/);
    const author = stripTags(authorMatch?.[2] || '') || decodeEntities(authorMatch?.[1] || '');
    let status = 'Unknown';
    const statusLabelIndex = html.indexOf('>Status<');
    if (statusLabelIndex !== -1) {
        const after = html.slice(statusLabelIndex);
        const value = stripTags(after.match(/<span[^>]*>([^<]{1,40})<\/span>/)?.[1] || '');
        if (value)
            status = titleCase(value);
    }
    const genres = [];
    const seenGenres = new Set();
    const genreRe = /<a\s+href="\/browse\/novels\?genres=[^"]+"[^>]*>([\s\S]*?)<\/a>/g;
    for (const cap of matchAll(genreRe, html)) {
        const genre = stripTags(cap[1]);
        if (genre && !seenGenres.has(genre)) {
            seenGenres.add(genre);
            genres.push(genre);
        }
    }
    let chapters = [];
    const chapterList = findIsland(html, 'NovelChapterList');
    if (chapterList && Array.isArray(chapterList.chapters)) {
        const seen = new Set();
        for (const chapter of chapterList.chapters) {
            const number = Number(chapter?.number) || 0;
            if (seen.has(number))
                continue;
            seen.add(number);
            chapters.push({
                number,
                slug: String(number),
                title: chapter?.title ? String(chapter.title) : `Chapter ${number}`,
                date: chapter?.date ? String(chapter.date) : '',
                url: chapterPageUrl('novel', slug, String(number)),
                is_locked: chapter?.free === false,
            });
        }
        chapters.sort((a, b) => a.number - b.number);
    }
    if (chapters.length === 0) {
        chapters = parseNovelChapterAnchors(html, slug);
    }
    return {
        id,
        slug: id,
        title,
        alt_title: altTitle,
        description,
        cover,
        author,
        artist: '',
        status,
        type: 'Novel',
        genres,
        chapters,
    };
}
async function mangaInfo(identifier, userAgent, isNovel = false) {
    const parts = parseSeriesId(identifier);
    return isNovel || parts.kind === 'novel'
        ? novelMangaInfo(parts.slug, userAgent)
        : comicMangaInfo(parts.slug, userAgent);
}
async function novelInfo(identifier, userAgent) {
    const parts = parseSeriesId(identifier);
    return novelMangaInfo(parts.slug, userAgent);
}
function parseChapterReaderImages(html) {
    const props = findIsland(html, 'ChapterReader');
    if (props && Array.isArray(props.pages)) {
        const images = props.pages
            .map((page) => (typeof page === 'string' ? page : page?.url || ''))
            .filter((u) => Boolean(u));
        if (images.length > 0)
            return images;
    }
    const images = [];
    for (const cap of matchAll(/<img[^>]*data-page-index[^>]*>/g, html)) {
        const src = decodeEntities(cap[0].match(/\bsrc="([^"]+)"/)?.[1] || '');
        if (src)
            images.push(src);
    }
    if (images.length > 0)
        return images;
    for (const cap of matchAll(/<img[^>]*>/g, html)) {
        const src = decodeEntities(cap[0].match(/\bsrc="([^"]+)"/)?.[1] || '');
        if (src.includes('/asura-images/chapters/') && !images.includes(src)) {
            images.push(src);
        }
    }
    return images;
}
async function getChapterImages(id, userAgent, chapter, page = 1, perPage = 5) {
    const parts = parseSeriesId(id);
    const currentPage = normalizePage(page);
    const currentPerPage = normalizePerPage(perPage);
    const empty = {
        images: [],
        total: 0,
        page: currentPage,
        per_page: currentPerPage,
        has_more: false,
    };
    if (parts.kind === 'novel')
        return empty;
    const segment = normalizeChapterSegment(chapter);
    if (!segment || !parts.slug)
        return empty;
    let allImages = [];
    try {
        const html = await fetchHtml(chapterPageUrl('comic', parts.slug, segment), userAgent);
        allImages = parseChapterReaderImages(html);
    }
    catch (err) {
        if (!isNotFound(err))
            throw err;
    }
    if (allImages.length === 0)
        return empty;
    const total = allImages.length;
    const start = (currentPage - 1) * currentPerPage;
    const end = Math.min(start + currentPerPage, total);
    return {
        images: start < total ? allImages.slice(start, end) : [],
        total,
        page: currentPage,
        per_page: currentPerPage,
        has_more: end < total,
    };
}
function paragraphsFromChunks(chunks) {
    const paragraphs = [];
    const items = Array.isArray(chunks) ? chunks : [chunks];
    for (const chunk of items) {
        const text = String(chunk ?? '');
        const blocks = matchAll(/<p[^>]*>([\s\S]*?)<\/p>/g, text);
        if (blocks.length > 0) {
            for (const block of blocks) {
                const para = stripTags(block[1]);
                if (para && !/^=+$/.test(para))
                    paragraphs.push(para);
            }
        }
        else {
            const para = stripTags(text);
            if (para && !/^=+$/.test(para))
                paragraphs.push(para);
        }
    }
    return paragraphs;
}
async function getNovelChapter(id, userAgent, chapter) {
    const parts = parseSeriesId(id);
    const segment = normalizeChapterSegment(chapter);
    const number = chapterNumberOf(segment);
    const empty = {
        slug: segment ? String(number || segment) : '',
        number,
        title: segment ? `Chapter ${segment}` : '',
        text: '',
        is_locked: false,
    };
    if (!segment || !parts.slug)
        return empty;
    let html;
    try {
        html = await fetchHtml(chapterPageUrl('novel', parts.slug, segment), userAgent);
    }
    catch (err) {
        if (isNotFound(err))
            return empty;
        throw err;
    }
    const props = findIsland(html, 'NovelReader');
    const isLocked = props?.isLocked === true;
    const title = stripTags(String(props?.chapterTitle || '')) || `Chapter ${number || segment}`;
    if (isLocked) {
        return { slug: String(number || segment), number, title, text: '', is_locked: true };
    }
    let paragraphs = paragraphsFromChunks(props?.paragraphs);
    if (paragraphs.length === 0) {
        for (const cap of matchAll(/<p[^>]*data-para="\d+"[^>]*>([\s\S]*?)<\/p>/g, html)) {
            const para = stripTags(cap[1]);
            if (para && !/^=+$/.test(para))
                paragraphs.push(para);
        }
    }
    return {
        slug: String(number || segment),
        number,
        title,
        text: paragraphs.join('\n\n'),
        is_locked: false,
    };
}
client.setSearch(search);
client.setGetPopular(getPopular);
client.setGetLatest(getLatest);
client.setGetPagination(getPagination);
client.setGetFiltered(getFiltered);
client.setMangaInfo(mangaInfo);
client.setChapterImages(getChapterImages);
client.setNovelInfo(novelInfo);
client.setNovelChapter(getNovelChapter);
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
