import { load as cheerioLoad } from 'cheerio';
import type { CheerioAPI, Cheerio } from 'cheerio';
import type { AnyNode } from 'domhandler';
export type { CheerioAPI, Cheerio, AnyNode };
export const DEFAULT_USER_AGENT = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Safari/537.36';
export interface RequestOptions {
    userAgent?: string;
    headers?: Record<string, string>;
    method?: string;
    body?: string;
    timeoutMs?: number;
}
export class HttpError extends Error {
    status: number;
    url: string;
    constructor(status: number, url: string) {
        super(`HTTP error! status: ${status}`);
        this.name = 'HttpError';
        this.status = status;
        this.url = url;
    }
}
export function isNotFound(err: unknown): boolean {
    const e = err as {
        status?: number;
        message?: string;
    } | null | undefined;
    return e?.status === 404 || String(e?.message ?? err).includes('404');
}
function normalizeOptions(uaOrOpts?: string | RequestOptions): RequestOptions {
    if (!uaOrOpts)
        return {};
    if (typeof uaOrOpts === 'string')
        return { userAgent: uaOrOpts };
    return uaOrOpts;
}
function buildHeaders(accept: string, opts: RequestOptions): Record<string, string> {
    return {
        'User-Agent': (opts.userAgent || '').trim() || DEFAULT_USER_AGENT,
        Accept: accept,
        'Accept-Language': 'en-US,en;q=0.9',
        ...opts.headers,
    };
}
export async function request(url: string, uaOrOpts?: string | RequestOptions, accept = 'text/html,application/xhtml+xml'): Promise<Response> {
    const opts = normalizeOptions(uaOrOpts);
    const init: RequestInit & {
        timeoutMs?: number;
    } = {
        method: (opts.method || 'GET').toUpperCase(),
        headers: buildHeaders(accept, opts),
    };
    if (opts.body !== undefined && opts.body !== null)
        init.body = opts.body;
    if (typeof opts.timeoutMs === 'number')
        init.timeoutMs = opts.timeoutMs;
    const res = await (fetch as any)(url, init);
    if (!res.ok)
        throw new HttpError(res.status, url);
    return res;
}
export async function fetchText(url: string, uaOrOpts?: string | RequestOptions): Promise<string> {
    return (await request(url, uaOrOpts)).text();
}
export async function fetchHtml(url: string, uaOrOpts?: string | RequestOptions): Promise<string> {
    return (await request(url, uaOrOpts)).text();
}
export async function fetchJson<T = any>(url: string, uaOrOpts?: string | RequestOptions): Promise<T> {
    const res = await request(url, uaOrOpts, 'application/json');
    return (await res.json()) as T;
}
export async function fetchPost<T = any>(url: string, body: unknown, uaOrOpts?: string | RequestOptions): Promise<T> {
    const opts = normalizeOptions(uaOrOpts);
    const isString = typeof body === 'string';
    const merged: RequestOptions = {
        ...opts,
        method: 'POST',
        headers: {
            ...(isString ? {} : { 'Content-Type': 'application/json' }),
            ...opts.headers,
        },
        body: isString ? (body as string) : JSON.stringify(body),
    };
    const res = await request(url, merged, 'application/json');
    return (await res.json()) as T;
}
export async function fetchForm<T = any>(url: string, fields: Record<string, string | number | boolean | null | undefined>, uaOrOpts?: string | RequestOptions): Promise<T> {
    const opts = normalizeOptions(uaOrOpts);
    const params = new URLSearchParams();
    for (const [key, value] of Object.entries(fields)) {
        if (value === undefined || value === null)
            continue;
        params.append(key, String(value));
    }
    const merged: RequestOptions = {
        ...opts,
        method: 'POST',
        headers: {
            'Content-Type': 'application/x-www-form-urlencoded; charset=UTF-8',
            ...opts.headers,
        },
        body: params.toString(),
    };
    const res = await request(url, merged, 'application/json');
    return (await res.json()) as T;
}
export function loadHtml(html: string, options?: Parameters<typeof cheerioLoad>[1]): CheerioAPI {
    return cheerioLoad(html, options);
}
export function htmlText(sel: Cheerio<AnyNode> | undefined | null): string {
    if (!sel || typeof sel.text !== 'function')
        return '';
    const node = typeof sel.first === 'function' ? sel.first() : sel;
    return node.text().replace(/\s+/g, ' ').trim();
}
export function firstAttr(sel: Cheerio<AnyNode> | undefined | null, ...names: string[]): string {
    if (!sel || typeof sel.attr !== 'function')
        return '';
    for (const name of names) {
        const value = sel.attr(name);
        if (value)
            return value;
    }
    return '';
}
export function imageSrc(sel: Cheerio<AnyNode> | undefined | null): string {
    if (!sel || typeof sel.attr !== 'function')
        return '';
    const candidates = ['data-src', 'data-lazy-src', 'data-lzl-src', 'data-manga-src', 'data-cfsrc', 'src']
        .map((name) => sel.attr(name) || '')
        .filter(Boolean);
    return candidates.find((value) => !value.startsWith('data:')) || candidates[0] || '';
}
export function absUrl(url: string, base: string): string {
    const raw = decodeHtmlEntities(String(url || '')).trim();
    if (!raw)
        return '';
    try {
        return new URL(raw, base).toString();
    }
    catch {
        if (raw.startsWith('//'))
            return `https:${raw}`;
        return raw;
    }
}
export function pick($: CheerioAPI, ...selectors: string[]): Cheerio<AnyNode> | null {
    for (const selector of selectors) {
        const node = $(selector).first();
        if (node.length)
            return node;
    }
    return null;
}
export function pickText($: CheerioAPI, ...selectors: string[]): string {
    const node = pick($, ...selectors);
    return node ? htmlText(node) : '';
}
export function decodeHtmlEntities(value: string): string {
    return String(value)
        .replace(/&#x([0-9a-fA-F]+);/g, (_m, hex) => String.fromCharCode(parseInt(hex, 16)))
        .replace(/&#(\d+);/g, (_m, dec) => String.fromCharCode(parseInt(dec, 10)))
        .replace(/&amp;/g, '&')
        .replace(/&lt;/g, '<')
        .replace(/&gt;/g, '>')
        .replace(/&quot;/g, '"')
        .replace(/&apos;/g, "'")
        .replace(/&#39;/g, "'")
        .replace(/&nbsp;/g, ' ');
}
export function stripTags(value: string): string {
    return decodeHtmlEntities(String(value).replace(/<[^>]+>/g, ' ')).replace(/\s+/g, ' ').trim();
}
export function matchAll(re: RegExp, html: string): RegExpMatchArray[] {
    return Array.from(String(html).matchAll(re));
}
export function dedupe<T extends {
    id: string;
}>(items: T[]): T[] {
    const seen = new Set<string>();
    return items.filter((item) => {
        if (seen.has(item.id))
            return false;
        seen.add(item.id);
        return true;
    });
}
export interface PageResult<T> {
    data: T[];
    total: number;
    page: number;
    per_page: number;
    has_more: boolean;
}
export function paginate<T>(items: T[], page = 1, perPage = 20): PageResult<T> {
    const current = Number.isFinite(page) && page >= 1 ? Math.floor(page) : 1;
    const size = Number.isFinite(perPage) && perPage >= 1 ? Math.floor(perPage) : 20;
    const start = (current - 1) * size;
    const data = items.slice(start, start + size);
    return {
        data,
        total: items.length,
        page: current,
        per_page: size,
        has_more: start + data.length < items.length,
    };
}
const globalApi: Record<string, unknown> = {
    request,
    fetchText,
    fetchHtml,
    fetchJson,
    fetchPost,
    fetchForm,
    loadHtml,
    htmlText,
    firstAttr,
    imageSrc,
    pick,
    pickText,
    absUrl,
    decodeHtmlEntities,
    stripTags,
    matchAll,
    dedupe,
    paginate,
    isNotFound,
    DEFAULT_USER_AGENT,
};
for (const [key, value] of Object.entries(globalApi)) {
    (globalThis as unknown as Record<string, unknown>)[key] = value;
}
declare global {
    const DEFAULT_USER_AGENT: string;
    function request(url: string, uaOrOpts?: string | RequestOptions): Promise<Response>;
    function fetchText(url: string, uaOrOpts?: string | RequestOptions): Promise<string>;
    function fetchHtml(url: string, uaOrOpts?: string | RequestOptions): Promise<string>;
    function fetchJson<T = any>(url: string, uaOrOpts?: string | RequestOptions): Promise<T>;
    function fetchPost<T = any>(url: string, body: unknown, uaOrOpts?: string | RequestOptions): Promise<T>;
    function fetchForm<T = any>(url: string, fields: Record<string, string | number | boolean | null | undefined>, uaOrOpts?: string | RequestOptions): Promise<T>;
    function loadHtml(html: string, options?: Parameters<typeof cheerioLoad>[1]): CheerioAPI;
    function htmlText(sel: Cheerio<AnyNode> | undefined | null): string;
    function firstAttr(sel: Cheerio<AnyNode> | undefined | null, ...names: string[]): string;
    function imageSrc(sel: Cheerio<AnyNode> | undefined | null): string;
    function pick($: CheerioAPI, ...selectors: string[]): Cheerio<AnyNode> | null;
    function pickText($: CheerioAPI, ...selectors: string[]): string;
    function absUrl(url: string, base: string): string;
    function decodeHtmlEntities(value: string): string;
    function stripTags(value: string): string;
    function matchAll(re: RegExp, html: string): RegExpMatchArray[];
    function dedupe<T extends {
        id: string;
    }>(items: T[]): T[];
    function paginate<T>(items: T[], page?: number, perPage?: number): PageResult<T>;
    function isNotFound(err: unknown): boolean;
}
