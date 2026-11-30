// ===== @extension-lib =====
"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.ExtensionClient = void 0;
class ExtensionClient {
    constructor(config, userAgent) {
        this.functions = {};
        this.config = config;
        this.userAgent = userAgent ?? '';
    }
    getId() {
        return this.config.id;
    }
    getName() {
        return this.config.name;
    }
    getVersion() {
        return this.config.version;
    }
    getDescription() {
        return this.config.description;
    }
    getAuthor() {
        return this.config.author;
    }
    getCover() {
        return this.config.cover;
    }
    getUserAgent() {
        return this.userAgent;
    }
    setUserAgent(ua) {
        this.userAgent = ua;
    }
    setSearch(fn) {
        this.functions.search = fn;
    }
    setGetPopular(fn) {
        this.functions.getPopular = fn;
    }
    setGetLatest(fn) {
        this.functions.getLatest = fn;
    }
    setGetFiltered(fn) {
        this.functions.getFiltered = fn;
    }
    setMangaInfo(fn) {
        this.functions.mangaInfo = fn;
    }
    setChapterImages(fn) {
        this.functions.chapterImages = fn;
    }
    async call(method, params) {
        const ua = this.userAgent;
        switch (method) {
            case 'search':
                return await this.functions.search?.(params[0] || '', ua);
            case 'getPopular':
                return await this.functions.getPopular?.(ua, params[0] || 1);
            case 'getLatest':
                return await this.functions.getLatest?.(ua, params[0] || 1);
            case 'getFiltered':
                return await this.functions.getFiltered?.(params[0] || '', ua, params[2] ?? params[1] ?? 1);
            case 'manga_info':
                return await this.functions.mangaInfo?.(params[0] || '', ua);
            case 'get_chapter_images':
                return await this.functions.chapterImages?.(params[0] || '', ua, params[1] || '', // chapter (e.g. "chapter-56")
                params[2] || 1, // page
                params[3] || 5);
            case 'extension_info':
                return {
                    id: this.config.id,
                    name: this.config.name,
                    version: this.config.version,
                    description: this.config.description,
                    author: this.config.author,
                    cover: this.config.cover,
                    icon: this.config.icon,
                };
            default:
                throw new Error(`Unknown method: ${method}`);
        }
    }
    /**
     * Run as a JSON-RPC server over stdin/stdout.
     * Reads JSON-RPC requests from stdin, dispatches to registered functions,
     * and writes results to stdout.
     */
    async runRpcServer() {
        const readline = require('readline');
        const rl = readline.createInterface({
            input: process.stdin,
            output: process.stdout,
            terminal: false,
        });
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
                    const errorResponse = {
                        jsonrpc: '2.0',
                        error: { code: -32603, message: err.message },
                        id,
                    };
                    process.stdout.write(JSON.stringify(errorResponse) + '\n');
                    continue;
                }
                const response = {
                    jsonrpc: '2.0',
                    result,
                    id,
                };
                process.stdout.write(JSON.stringify(response) + '\n');
            }
            catch (err) {
                const errorResponse = {
                    jsonrpc: '2.0',
                    error: { code: -32700, message: err.message },
                    id: null,
                };
                process.stdout.write(JSON.stringify(errorResponse) + '\n');
            }
        }
    }
}
exports.ExtensionClient = ExtensionClient;

// Expose extension-lib exports globally for bundled extensions
for (const _key of Object.keys(exports)) { globalThis[_key] = exports[_key]; }


// ===== Extension: roliascan =====
"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.config = exports.client = void 0;
exports.handleCall = handleCall;
// roliascan/index.ts - TypeScript extension for WZREAD
// Uses @extension-lib ExtensionClient
const BASE_URL = 'https://roliascan.com';
const API_URL = 'https://roliascan.com/wp-json/manga/v1';
const AUTH_URL = 'https://roliascan.com/auth';
const TOKEN_T = '52e1c3e5cc3f1d07';
const TOKEN_TS = '1787211165';
const config = {
    id: 'roliascan',
    name: 'Roliascan',
    version: '1.0.0',
    description: 'Roliascan extension - Read comics from Roliascan',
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
function extractMangaIdFromHtml(html) {
    const re = /<meta[^>]*name=["']twitter:image["'][^>]*content=["']https:\/\/roliascan\.com\/content\/media\/manga-(\d+)-[^"']+["'][^>]*>/;
    let m = html.match(re);
    if (m)
        return m[1];
    const re2 = /<meta[^>]*property=["']og:image["'][^>]*content=["']https:\/\/roliascan\.com\/content\/media\/manga-(\d+)-[^"']+["'][^>]*>/;
    m = html.match(re2);
    if (m)
        return m[1];
    const re3 = /data-manga-id=["'](\d+)["']/;
    m = html.match(re3);
    if (m)
        return m[1];
    return '0';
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
    let description = '';
    const m3 = html.match(/<div[^>]*id="description-content-tab"[^>]*>([\s\S]*?)<\/div>/);
    if (m3) {
        description = m3[1].replace(/<[^>]*>/g, '').trim();
    }
    let cover = '';
    const m4 = html.match(/<img[^>]*src="([^"]+)"[^>]*alt="[^"]*cover[^"]*"[^>]*>/);
    if (m4)
        cover = m4[1];
    let author = '';
    const m5 = html.match(/<div[^>]*class="[^"]*text-neutral-200[^"]*"[^>]*>([^<]+)<\/div>/);
    if (m5)
        author = m5[1].trim();
    const typeMatch = html.match(/Manhwa|Manga|Manhua/);
    const type = typeMatch ? typeMatch[0] : 'Unknown';
    const statusMatch = html.match(/Ongoing|Completed|Hiatus|Cancelled/);
    const status = statusMatch ? statusMatch[0] : 'Unknown';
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
            slug: id,
            title: `Chapter ${chapterNum}`,
            date,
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
    const url = `${API_URL}/load`;
    const res = await fetch(url, {
        method: 'POST',
        headers: {
            'Content-Type': 'application/json',
            'User-Agent': userAgent,
        },
        body: JSON.stringify({
            page,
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
        page,
        per_page: 20,
        has_more: results.length === 20,
    };
}
async function getPopular(userAgent, page = 1) {
    const url = `${API_URL}/load`;
    const res = await fetch(url, {
        method: 'POST',
        headers: {
            'Content-Type': 'application/json',
            'User-Agent': userAgent,
        },
        body: JSON.stringify({
            page,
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
    let info = extractMangaInfoFromHtml(html, identifier);
    if (info.id !== '0') {
        const chaptersUrl = `${AUTH_URL}/manga-chapters?manga_id=${info.id}&offset=0&limit=500&order=DESC&_t=${TOKEN_T}&_ts=${TOKEN_TS}`;
        try {
            const chaptersResponse = await fetchJson(chaptersUrl, userAgent);
            if (chaptersResponse.success) {
                info.chapters = chaptersResponse.chapters.map((item) => {
                    const chapterNum = parseFloat(item.chapter) || 0;
                    const idMatch = item.url.match(/\/ch(\d+)-|\/ch(\d+)\//);
                    const id = idMatch ? (idMatch[1] || idMatch[2]) : '0';
                    return {
                        number: chapterNum,
                        slug: id,
                        title: item.title !== 'N/A'
                            ? item.title
                            : `Chapter ${chapterNum}`,
                        date: item.date,
                        url: item.url,
                    };
                });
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
async function getChapterImages(chapterId, userAgent, page = 1, perPage = 5) {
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
// Run as JSON-RPC server when executed directly
if (require.main === module) {
    client.runRpcServer().catch((err) => {
        console.error('RPC server error:', err);
        process.exit(1);
    });
}
