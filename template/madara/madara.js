class Madara {
  constructor(baseUrl) {
    this.baseUrl = baseUrl;
    this.ajaxUrl = baseUrl + '/wp-admin/admin-ajax.php';
    this.searchAction = 'madara_load_more';
    this.searchNonce = '';
    this.mangaSubString = 'manga';
    this.archivePathFromHome = false;
    this.genreDirectory = 'manga-genre';
    this.filterNonMangaItems = true;
    this.sendViewCount = true;
    this.chapterMode = 'MangaPage';
    this.archiveSelector = 'div.page-item-detail, .manga__item, .c-tabs-item__content';
    this.searchCardSelector = '.c-tabs-item__content';
    this.archiveUrlSelector = '.post-title a';
    this.mangaDetailsSelectorTitle = 'div.post-title h3, div.post-title h1, #manga-title > h1';
    this.mangaDetailsSelectorAuthor = 'div.author-content > a, div.manga-authors > a';
    this.mangaDetailsSelectorArtist = 'div.artist-content > a';
    this.mangaDetailsSelectorStatus = 'div.summary-content, div.summary-heading:contains(Status) + div';
    this.mangaDetailsSelectorDescription = 'div.description-summary div.summary__content, div.summary_content div.post-content_item > h5 + div, div.summary_content div.manga-excerpt';
    this.mangaDetailsSelectorThumbnail = 'div.summary_image img';
    this.mangaDetailsSelectorGenre = 'div.genres-content a';
    this.mangaDetailsSelectorTag = 'div.tags-content a';
    this.seriesTypeSelector = '.post-content_item:contains(Type) .summary-content';
    this.altNameSelector = '.post-content_item:contains(Alt) .summary-content';
    this.updatingRegex = /Updating|Atualizando/i;
    this.chapterListSelector = 'li.wp-manga-chapter';
    this.chapterNameSelector = null;
    this.chapterUrlSelector = 'a';
    this.chapterDateSelector = 'span.chapter-release-date';
    this.pageListParseSelector = 'div.page-break, li.blocks-gallery-item, .reading-content .text-left:not(:has(.blocks-gallery-item))';
    this.filterGenresSelector = 'div.genres';
    this.titleHasTypeSuffix = false;
    this.chapterDatesWithoutYear = false;
    this.completedStatus = ['completed'];
    this.ongoingStatus = ['ongoing', 'on going', 'updating'];
    this.hiatusStatus = ['on hold', 'hiatus'];
    this.cancelledStatus = ['canceled', 'cancelled'];
  }

  async fetchText(url, init = {}) {
    const res = await fetch(url, {
      credentials: 'same-origin',
      headers: { 'X-Requested-With': 'XMLHttpRequest', ...(init.headers || {}) },
      ...init
    });
    if (!res.ok) throw new Error('HTTP ' + res.status + ' for ' + url);
    return res.text();
  }

  parseHTML(html) {
    return new DOMParser().parseFromString(html, 'text/html');
  }

  $text(root, sel) {
    const el = root.querySelector(sel);
    return el ? el.textContent.trim() : '';
  }

  $attr(root, sel, attr) {
    const el = root.querySelector(sel);
    return el ? el.getAttribute(attr) : '';
  }

  $all(root, sel) {
    return Array.from(root.querySelectorAll(sel));
  }

  toStatus(value) {
    const v = value.toLowerCase();
    if (this.completedStatus.some(s => v.includes(s))) return 'completed';
    if (this.ongoingStatus.some(s => v.includes(s))) return 'ongoing';
    if (this.hiatusStatus.some(s => v.includes(s))) return 'on_hiatus';
    if (this.cancelledStatus.some(s => v.includes(s))) return 'cancelled';
    return 'unknown';
  }

  isUpdating(value) {
    return this.updatingRegex.test(value);
  }

  parseChapterDate(date) {
    if (!date) return 0;
    const today = new Date();
    today.setHours(0, 0, 0, 0);
    const v = date.toLowerCase();
    if (['today'].some(s => v.startsWith(s))) return today.getTime();
    if (['yesterday'].some(s => v.startsWith(s))) return today.getTime() - 86400000;
    const amount = v.match(/\d+/);
    if (amount) {
      const n = parseInt(amount[0], 10);
      let unit = null;
      if (/(year|years)/.test(v)) unit = 'year';
      else if (/(month|months)/.test(v)) unit = 'month';
      else if (/(week|weeks)/.test(v)) unit = 'week';
      else if (/(day|days)/.test(v)) unit = 'day';
      else if (/(hour|hours)/.test(v)) unit = 'hour';
      else if (/(minute|minutes)/.test(v)) unit = 'minute';
      else if (/(second|seconds)/.test(v)) unit = 'second';
      if (unit) {
        const d = new Date();
        const mult = { year: 31536000000, month: 2592000000, week: 604800000, day: 86400000, hour: 3600000, minute: 60000, second: 1000 };
        return d.getTime() - n * mult[unit];
      }
    }
    return new Date(date).getTime();
  }

  async searchManga(query) {
    const formData = new FormData();
    formData.append('action', this.searchAction);
    if (this.searchNonce) formData.append('nonce', this.searchNonce);
    formData.append('title', query);
    const res = await fetch(this.ajaxUrl, {
      method: 'POST',
      body: formData,
      credentials: 'same-origin',
      headers: { 'X-Requested-With': 'XMLHttpRequest' }
    });
    if (!res.ok) throw new Error('Search request failed: ' + res.status);
    const json = await res.json();
    if (!json || !json.success) return [];
    return (json.data || []).map(item => ({
      title: item.title || '',
      url: item.url || '',
      thumb: item.thumb || '',
      type: item.type || '',
      rating: item.rating != null ? Number(item.rating) : 0
    }));
  }

  async getMangaDetails(url) {
    const html = await this.fetchText(url);
    const doc = this.parseHTML(html);

    let title = this.$text(doc, this.mangaDetailsSelectorTitle) || this.$text(doc, 'h1');
    if (this.titleHasTypeSuffix) {
      title = title.replace(/\s*>>(?:\s*\S+)?$/, '');
    }

    const cover = this.$attr(doc, this.mangaDetailsSelectorThumbnail, 'src') ||
      this.$attr(doc, 'meta[property="og:image"]', 'content');

    const description = this.$text(doc, this.mangaDetailsSelectorDescription) || this.$text(doc, '.entry-content');

    const ratingEl = doc.querySelector('.rating b') || doc.querySelector('.aqua-sp-stat--rating b');
    const rating = ratingEl ? parseFloat(ratingEl.textContent) : 0;

    const bmEl = doc.querySelector('.bookmarks b') || doc.querySelector('.aqua-sp-stat--bm b');
    const bookmarks = bmEl ? parseInt(bmEl.textContent.replace(/\D/g, ''), 10) : 0;

    const viewsEl = doc.querySelector('.views b') || doc.querySelector('.aqua-sp-stat--views b');
    const viewsRaw = viewsEl ? (viewsEl.getAttribute('title') || viewsEl.textContent) : '';
    const views = viewsRaw ? parseInt(viewsRaw.replace(/[^0-9]/g, ''), 10) : 0;

    const facts = {};
    let author = '';
    let artist = '';
    doc.querySelectorAll('.aqua-sp-fact, .post-content_item, .summary-content').forEach(el => {
      const dtEl = el.querySelector('dt');
      const ddEl = el.querySelector('dd');
      if (!dtEl || !ddEl) return;
      const dt = dtEl.textContent.trim();
      const dd = ddEl.textContent.trim();
      facts[dt.toLowerCase().replace(/\s+/g, '_')] = dd;
      const link = ddEl.querySelector('a');
      const ldt = dt.toLowerCase();
      if (ldt.includes('author') && link) author = link.textContent.trim();
      if (ldt.includes('artist') && link) artist = link.textContent.trim();
    });

    const genres = this.$all(doc, this.mangaDetailsSelectorGenre).map(el => el.textContent.trim());
    const tags = this.$all(doc, this.mangaDetailsSelectorTag).map(el => el.textContent.trim());

    const chaptersEl = doc.querySelector('.aqua-ch-count') || doc.querySelector('.chapters-count');
    const chaptersCount = chaptersEl ? parseInt(chaptersEl.textContent.replace(/\D/g, ''), 10) : 0;

    return {
      title,
      url,
      cover,
      description,
      rating,
      bookmarks,
      views,
      chapters: chaptersCount,
      status: facts.status ? this.toStatus(facts.status) : '',
      type: facts.type || '',
      author,
      artist,
      released: facts.released || '',
      last_update: facts.last_update || '',
      genres: [...new Set([...genres, ...tags])],
      facts
    };
  }

  async getChapters(url) {
    const html = await this.fetchText(url);
    const doc = this.parseHTML(html);
    return this.parseChapterList(doc, url);
  }

  parseChapterList(document, mangaPath) {
    const chapters = this.$all(document, this.chapterListSelector)
      .map(el => this.chapterFromElement(el, mangaPath))
      .filter(Boolean);
    chapters.sort((a, b) => b.num - a.num);
    return chapters;
  }

  chapterFromElement(element, mangaPath) {
    const link = element.querySelector(this.chapterUrlSelector);
    if (!link) return null;
    const href = link.getAttribute('href');
    if (!href || href.startsWith('#') || href.startsWith('javascript:')) return null;
    const numAttr = element.getAttribute('data-num');
    const nameEl = element.querySelector('.aqua-ch-item__name') ||
      element.querySelector(this.chapterNameSelector || '');
    const timeEl = element.querySelector('.aqua-ch-item__time') ||
      element.querySelector(this.chapterDateSelector);
    return {
      num: numAttr ? parseFloat(numAttr) : 0,
      name: nameEl ? nameEl.textContent.trim() : link.textContent.trim(),
      url: href,
      time: timeEl ? timeEl.textContent.trim() : ''
    };
  }

  async getChapterImages(url) {
    const html = await this.fetchText(url);
    const doc = this.parseHTML(html);
    return this.parsePages(doc);
  }

  parsePages(document) {
    const images = [];
    this.$all(document, this.pageListParseSelector).forEach(el => {
      const img = el.querySelector('img') || el;
      const src = this.imageFromElement(img);
      if (src) images.push(src);
    });
    return images;
  }

  imageFromElement(element) {
    if (!element) return null;
    return element.getAttribute('data-src') ||
      element.getAttribute('data-lazy-src') ||
      element.getAttribute('data-lzl-src') ||
      element.getAttribute('data-cfsrc') ||
      element.getAttribute('data-manga-src') ||
      element.getAttribute('src') ||
      null;
  }
}

if (typeof module !== 'undefined' && module.exports) {
  module.exports = Madara;
} else {
  window.Madara = Madara;
}
