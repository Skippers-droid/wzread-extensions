import Madara from '../../../template/madara/madara';

class AquaManga extends Madara {
  constructor() {
    super('https://aquamanga.io');
    this.searchAction = 'aqua_search_manga';
    this.searchNonce = '98821e9dd0';
    this.mangaDetailsSelectorTitle = 'h1.aqua-series-info__title';
    this.mangaDetailsSelectorThumbnail = 'img.aqua-series-cover__img';
    this.mangaDetailsSelectorDescription = 'div.aqua-series-synopsis';
    this.mangaDetailsSelectorGenre = 'a.aqua-series-genre-pill';
    this.chapterListSelector = 'a.aqua-ch-item';
    this.chapterUrlSelector = 'a.aqua-ch-item';
    this.pageListParseSelector = '.reading-content img.wp-manga-chapter-img';
  }

  async search(query: string) {
    return this.searchManga(query);
  }

  async mangaInfo(url: string) {
    return this.getMangaDetails(url);
  }

  async chapters(url: string) {
    return this.getChapters(url);
  }

  async chapterImages(url: string) {
    return this.getChapterImages(url);
  }
}

export default AquaManga;
