import {
  ExtensionClient,
  ExtensionConfig,
  MangaReaderExtension
} from '@extension-lib';
import { parseMangaInfo as parseMangaInfoHtml, parseChapterImages as parseChapterImagesHtml, } from '@extension-lib';

const BASE_URL = 'https://kingofshojo.com';

const config: ExtensionConfig = {
  id: 'kingofshojo',
  kind: 'comic',
  name: 'Kingofshojo',
  version: '1.0.0',
  description: 'Kingofshojo extension - Read shoujo and romance manga',
  author: 'wzread',
  icon: './extension_icon.png',
  site: 'kingofshojo.com',
};

const mangaReaderConfig = {
  baseUrl: BASE_URL,
  cardClass: 'bs',
  latestBaseUrl: `${BASE_URL}/page/1/`,
  popularBaseUrl: BASE_URL,
  filterBaseUrl: `${BASE_URL}/manga/`,
  paginationBaseUrl: `${BASE_URL}/page/1/`,
  searchUrl: (query: string) => `${BASE_URL}/?s=${encodeURIComponent(query)}`,
  mangaUrl: (id: string) => `${BASE_URL}/manga/${id}/`,
  chapterUrl: (id: string, chapter: string) => `${BASE_URL}/${id}-chapter-${chapter}/`,
};

class KingofshojoExtension extends MangaReaderExtension {

  constructor() {
    const extConfig: ExtensionConfig = {
      id: 'kingofshojo',
      kind: 'comic',
      name: 'Kingofshojo',
      version: '1.0.0',
      description: 'Kingofshojo extension - Read shoujo and romance manga',
      author: 'wzread',
      icon: './extension_icon.png',
    };
    super(extConfig, mangaReaderConfig, '');
    this.config = mangaReaderConfig;
    this.defaultUA = '';
    this.client = new ExtensionClient(extConfig);
    this.client.setSearch(this.search.bind(this));
    this.client.setGetPopular(this.getPopular.bind(this));
    this.client.setGetLatest(this.getLatest.bind(this));
    this.client.setGetPagination(this.getPagination.bind(this));
    this.client.setGetFiltered(this.getFiltered.bind(this));
    this.client.setMangaInfo(this.mangaInfo.bind(this));
    this.client.setChapterImages(this.getChapterImages.bind(this));
  }

  protected parseMangaInfo(html: string, identifier: string) {
    return parseMangaInfoHtml(html, identifier);
  }

  protected parseChapterImages(html: string): string[] {
    return parseChapterImagesHtml(html);
  }

  private normalizePage(page: any): number {
    if (typeof page === 'string' && page.includes('Mozilla/')) {
      return 1;
    }
    const parsed = parseInt(String(page), 10);
    return isNaN(parsed) ? 1 : parsed;
  }

  async getPopular(userAgent: string, page = 1) {
    const normalizedPage = this.normalizePage(page);
    const url = this.config.popularBaseUrl || this.config.baseUrl;
    const fullUrl = normalizedPage <= 1 ? url : `${url}/page/${normalizedPage}/`;
    const html = await this.fetchHtml(fullUrl, userAgent);
    return { data: this.parseCard(html, this.config.cardClass), total: 0, page: normalizedPage, per_page: 0, has_more: false };
  }

  async search(query: string, userAgent: string) {
    const url = typeof this.config.searchUrl === 'function' ? this.config.searchUrl(query) : this.config.searchUrl ? `${this.config.searchUrl}${encodeURIComponent(query)}` : `${this.config.baseUrl}/?s=${encodeURIComponent(query)}`;
    const html = await this.fetchHtml(url, userAgent);
    return { data: this.parseCard(html, this.config.cardClass), total: 0, page: 1, per_page: 0, has_more: false };
  }

  async getLatest(userAgent: string, page = 1) {
    const normalizedPage = this.normalizePage(page);
    const url = this.config.latestBaseUrl || `${this.config.baseUrl}/page/1/`;
    const fullUrl = normalizedPage <= 1 ? url : `${this.config.baseUrl}/page/${normalizedPage}/`;
    const html = await this.fetchHtml(fullUrl, userAgent);
    return { data: this.parseCard(html, this.config.cardClass), total: 0, page: normalizedPage, per_page: 0, has_more: true };
  }

  async getFiltered(filter: string, userAgent: string, page = 1) {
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

  async getPagination(userAgent: string, page = 1) {
    const normalizedPage = this.normalizePage(page);
    const url = this.config.paginationBaseUrl || `${this.config.baseUrl}/page/1/`;
    const fullUrl = normalizedPage <= 1 ? url : url.replace('/page/1/', `/page/${normalizedPage}/`);
    const html = await this.fetchHtml(fullUrl, userAgent);
    return { data: this.parseCard(html, this.config.cardClass), total: 0, page: normalizedPage, per_page: 0, has_more: true };
  }

  async mangaInfo(identifier: string, userAgent: string) {
    const url = this.config.mangaUrl ? this.config.mangaUrl(identifier) : `${this.config.baseUrl}/manga/${identifier}/`;
    const html = await this.fetchHtml(url, userAgent);
    return this.parseMangaInfo(html, identifier);
  }

  async getChapterImages(id: string, userAgent: string, chapter = '1', page = 1, perPage = 5) {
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

}

const extension = new KingofshojoExtension();
const client = extension.getClient();

export async function handleCall(method: string, params: any[]): Promise<any> {
  return client.call(method, params);
}

export { client, config };
export default client;

client.startBrowserHost();