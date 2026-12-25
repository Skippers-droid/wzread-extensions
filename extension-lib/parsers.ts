import type { SearchResult, MangaInfo, ChapterInfo } from './lib';
import { loadHtml, imageSrc, htmlText, stripTags, dedupe, matchAll } from './helpers';
import type { CheerioAPI, Cheerio } from 'cheerio';
import type { AnyNode } from 'domhandler';
function findCards($: CheerioAPI, cardClass: string): Cheerio<AnyNode>[] {
    const cards: Cheerio<AnyNode>[] = [];
    $('div').each((_i, el) => {
        const node = $(el);
        if (node.hasClass(cardClass))
            cards.push(node);
    });
    return cards;
}
function cardType($: CheerioAPI, node: Cheerio<AnyNode>): string {
    let type = '';
    node.find('span[class]').each((_i, el) => {
        const match = ($(el).attr('class') || '').match(/(?:^|\s)type\s+(.+)$/);
        if (match) {
            type = match[1].trim();
            return false;
        }
        return true;
    });
    return type;
}
export function parseCards(html: string, cardClass: string): SearchResult[] {
    const $ = loadHtml(html);
    const items: SearchResult[] = [];
    for (const node of findCards($, cardClass)) {
        const a = node.find('a[href]').first();
        const href = a.attr('href') || '';
        if (!href)
            continue;
        const img = node.find('img').first();
        const cover = imageSrc(img);
        const title = htmlText(node.find('.tt').first()) ||
            (a.attr('title') || '').trim() ||
            (img.attr('alt') || '').trim();
        if (!title)
            continue;
        const id = href.match(/\/manga\/([^/]+)\/?/)?.[1] || href;
        items.push({
            id,
            slug: id,
            title,
            cover,
            status: 'Ongoing',
            type: cardType($, node) || 'Unknown',
        });
    }
    return dedupe(items);
}
function extractChapters($: CheerioAPI): ChapterInfo[] {
    const chapters: ChapterInfo[] = [];
    $('li[data-num]').each((_i, el) => {
        const node = $(el);
        const number = parseInt(node.attr('data-num') || '', 10) || 0;
        const url = node.find('a').first().attr('href') || '';
        const title = htmlText(node.find('.chapternum').first()) || `Chapter ${number}`;
        const date = htmlText(node.find('.chapterdate').first());
        chapters.push({
            number,
            slug: String(number),
            title,
            date,
            url,
        });
    });
    chapters.sort((a, b) => a.number - b.number);
    return chapters;
}
function metaValue($: CheerioAPI, label: string): string {
    let value = '';
    $('td').each((_i, el) => {
        const cell = $(el);
        if (cell.text().trim() !== label)
            return false;
        const next = cell.next('td');
        if (next.length)
            value = next.text().trim();
        return false;
    });
    return value;
}
export function parseMangaInfo(html: string, identifier: string): MangaInfo {
    const $ = loadHtml(html);
    const title = htmlText($('h1.entry-title').first()) || identifier;
    const cover = imageSrc($('.thumb img').first());
    const description = htmlText($('.entry-content.entry-content-single p').first());
    const status = metaValue($, 'Status');
    const type = metaValue($, 'Type');
    const author = metaValue($, 'Author');
    const artist = metaValue($, 'Artist');
    const genres: string[] = [];
    $('a[href*="/genres/"][rel="tag"]').each((_i, el) => {
        const text = htmlText($(el));
        if (text)
            genres.push(text);
    });
    return {
        id: identifier,
        slug: identifier,
        title,
        alt_title: '',
        description,
        cover,
        author,
        artist,
        status: status || 'Unknown',
        type: type || 'Unknown',
        genres,
        chapters: extractChapters($),
    };
}
export function parseChapters(html: string): ChapterInfo[] {
    return extractChapters(loadHtml(html));
}
export function parseChapterImages(html: string): string[] {
    const $ = loadHtml(html);
    const images: string[] = [];
    $('#readerarea img').each((_i, el) => {
        const src = imageSrc($(el));
        if (!src)
            return;
        if (src.includes('data:') || src.includes('blank') || src.includes('loading'))
            return;
        if (!images.includes(src))
            images.push(src);
    });
    if (images.length === 0) {
        for (const cap of matchAll(/https:\/\/cdn\.[^"]+\.webp/g, html))
            images.push(cap[0]);
    }
    return images;
}
export function firstText(html: string, selector: string): string {
    return stripTags(htmlText(loadHtml(html)(selector).first()));
}
