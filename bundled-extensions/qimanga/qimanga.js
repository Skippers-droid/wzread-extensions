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
}
exports.ExtensionClient = ExtensionClient;


// ===== Extension: qimanga =====
"use strict";
// qimanga/index.ts - TypeScript extension for WZREAD
// Uses @extension-lib ExtensionClient
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.config = exports.client = void 0;
exports.handleCall = handleCall;
const index_1 = require("../../extension-lib/index");
const node_fetch_1 = __importDefault(require("node-fetch"));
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
const client = new index_1.ExtensionClient(config);
exports.client = client;
async function fetchJson(url, userAgent) {
    const res = await (0, node_fetch_1.default)(url, {
        headers: { 'User-Agent': userAgent },
    });
    if (!res.ok) {
        throw new Error(`HTTP error! status: ${res.status}`);
    }
    return res.json();
}
async function fetchHtml(url, userAgent) {
    const res = await (0, node_fetch_1.default)(url, {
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
