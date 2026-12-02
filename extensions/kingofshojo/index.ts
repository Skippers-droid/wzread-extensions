import {
  ExtensionClient,
  ExtensionConfig,
  SearchResult,
  MangaInfo,
  ChapterInfo,
} from '../../extension-lib/index';
import { MangaReaderExtension } from '../../extension-lib/mangareader';

const BASE_URL = 'https://kingofshojo.com';

const config: ExtensionConfig = {
  id: 'kingofshojo',
  name: 'Kingofshojo',
  version: '1.0.0',
  description: 'Kingofshojo extension - Read shoujo and romance manga',
  author: 'wzread',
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
  chapterUrl: (bookId: string, chapter: string) => `${BASE_URL}/${bookId}-chapter-${chapter}/`,
};

class KingofshojoExtension extends MangaReaderExtension {
  private client: ExtensionClient;
  private config: typeof mangaReaderConfig;
  private defaultUA: string;

  constructor() {
    const extConfig: ExtensionConfig = {
      id: 'kingofshojo',
      name: 'Kingofshojo',
      version: '1.0.0',
      description: 'Kingofshojo extension - Read shoujo and romance manga',
      author: 'wzread',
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

  async getLatest(userAgent: string, page = 1) {
    const normalizedPage = this.normalizePage(page);
    const url = this.config.latestBaseUrl || `${this.config.baseUrl}/page/1/`;
    const fullUrl = normalizedPage <= 1 ? url : `${this.config.baseUrl}/page/${normalizedPage}/`;
    const html = await this.fetchHtml(fullUrl, userAgent);
    return { data: this.parseCard(html, this.config.cardClass), total: 0, page: normalizedPage, per_page: 0, has_more: true };
  }
}

const extension = new KingofshojoExtension();
const client = extension.getClient();

export async function handleCall(method: string, params: any[]): Promise<any> {
  return client.call(method, params);
}

export { client, config };
export default client;

if (require.main === module) {
  client.runRpcServer().catch((err: any) => { console.error('RPC server error:', err); process.exit(1); });
}