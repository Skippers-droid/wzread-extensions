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
    getCover() { return this.config.cover ?? ''; }
    getUserAgent() { return this.userAgent; }
    setUserAgent(ua) { this.userAgent = ua; }
    setSearch(fn) { this.functions.search = fn; }
    setGetPopular(fn) { this.functions.getPopular = fn; }
    setGetLatest(fn) { this.functions.getLatest = fn; }
    setGetFiltered(fn) { this.functions.getFiltered = fn; }
    setGetPagination(fn) { this.functions.getPagination = fn; }
    setMangaInfo(fn) { this.functions.mangaInfo = fn; }
    setChapterImages(fn) { this.functions.chapterImages = fn; }
    async call(method, params) {
        const ua = this.userAgent;
        switch (method) {
            case 'search': return await this.functions.search?.(params[0] || '', ua);
            case 'getPopular': return await this.functions.getPopular?.(ua, params[0] || 1);
            case 'getLatest': return await this.functions.getLatest?.(ua, params[0] || 1);
            case 'getFiltered': return await this.functions.getFiltered?.(params[0] || '', ua, params[2] ?? params[1] ?? 1);
            case 'getPagination': return await this.functions.getPagination?.(ua, params[0] || 1);
            case 'manga_info': return await this.functions.mangaInfo?.(params[0] || '', ua);
            case 'get_chapter_images': return await this.functions.chapterImages?.(params[0] || '', ua, params[1] || '', params[2] || 1, params[3] || 5);
            case 'extension_info': return { id: this.config.id, name: this.config.name, version: this.config.version, description: this.config.description, author: this.config.author, cover: this.config.cover, icon: this.config.icon };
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
    const parseCard = config.parseCard || defaultParseCard(config.cardClass);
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
                const slug = chapterUrl.match(/\/([^\/]+-chapter-\d+)\/?/)?.[1] || `chapter-${number}`;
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
                const slug = chapterUrl.match(/\/([^\/]+-chapter-\d+)\/?/)?.[1] || `chapter-${number}`;
                chapters.push({ number, slug, title: chapterTitle, date, url: chapterUrl });
            }
            chapters.sort((a, b) => a.number - b.number);
            return chapters;
        };
    }
    async function search(query, userAgent) {
        const url = config.searchUrl ? config.searchUrl(query) : `${BASE_URL}/?s=${encodeURIComponent(query)}`;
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
    async function getChapterImages(bookId, userAgent, chapter = 'chapter-1', page = 1, perPage = 5) {
        const chapterNum = chapter.replace('chapter-', '');
        const url = config.chapterUrl ? config.chapterUrl(bookId, chapterNum) : `${BASE_URL}/${bookId}-chapter-${chapterNum}/`;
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


// ===== Extension: qimanga =====
"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.config = exports.client = void 0;
exports.handleCall = handleCall;
// qimanga/index.ts - TypeScript extension for WZREAD
// Uses @extension-lib ExtensionClient
const BASE_URL = 'https://qimanga.com';
const API_URL = 'https://qimanga.com/api';
const config = {
    id: 'qimanga',
    name: 'Qimanga',
    version: '1.0.0',
    description: 'Qimanga extension - Read comics from Qimanga',
    author: 'wzread',
    cover: './extension_cover.png',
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
async function search(query, userAgent) {
    const url = `${API_URL}/search?q=${encodeURIComponent(query)}`;
    const data = await fetchJson(url, userAgent);
    const results = (data.results || data.data || []).map((item) => ({
        id: String(item.id || item.slug),
        slug: item.slug,
        title: item.title,
        cover: item.cover || item.thumbnail,
        status: item.status || 'Unknown',
        type: item.type || 'Unknown',
    }));
    return {
        data: results,
        total: results.length,
        page: 1,
        per_page: results.length,
        has_more: false,
    };
}
async function getPopular(userAgent, page = 1) {
    const url = `${API_URL}/popular?page=${page}`;
    const data = await fetchJson(url, userAgent);
    const results = (data.results || data.data || []).map((item) => ({
        id: String(item.id || item.slug),
        slug: item.slug,
        title: item.title,
        cover: item.cover || item.thumbnail,
        status: item.status || 'Unknown',
        type: item.type || 'Unknown',
    }));
    return {
        data: results,
        total: results.length,
        page,
        per_page: 20,
        has_more: results.length === 20,
    };
}
async function getLatest(userAgent, page = 1) {
    const url = `${API_URL}/latest?page=${page}`;
    const data = await fetchJson(url, userAgent);
    const results = (data.results || data.data || []).map((item) => ({
        id: String(item.id || item.slug),
        slug: item.slug,
        title: item.title,
        cover: item.cover || item.thumbnail,
        status: item.status || 'Unknown',
        type: item.type || 'Unknown',
    }));
    return {
        data: results,
        total: results.length,
        page,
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
async function getChapterImages(seriesSlug, userAgent, page = 1, perPage = 5) {
    const url = `${API_URL}/chapter/${seriesSlug}?page=${page}&per_page=${perPage}`;
    const data = await fetchJson(url, userAgent);
    const images = data.images || [];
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
client.setChapterImages((chapterId, ua, chapter, page, perPage) => getChapterImages(chapterId, ua, page, perPage));
// Extism plugin entry point
async function handleCall(method, params) {
    return client.call(method, params);
}
exports.default = client;
// Run as JSON-RPC server when executed directly
if (require.main === module) {
    client.runRpcServer().catch((err) => {
        console.error('RPC server error:', err);
        process.exit(1);
    });
}
