import { expect } from 'chai';
import { ExtensionClient, ExtensionConfig } from '../../extension-lib/index';
import {
  getChapterImages,
  search,
  getPopular,
  getLatest,
  getFiltered,
  mangaInfo,
} from '../../extension/thunderscans/index';

const USER_AGENT =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36';

const config: ExtensionConfig = {
  id: 'thunderscans',
  name: 'ThunderScans',
  version: '1.0.0',
  description: 'ThunderScans EN extension - Read comics from ThunderScans',
  author: 'wzread',
  cover: '../../extension/thunderscans/extension_cover.png',
};

const client = new ExtensionClient(config, USER_AGENT);

client.setSearch(search);
client.setGetPopular(getPopular);
client.setGetLatest(getLatest);
client.setGetFiltered(getFiltered);
client.setMangaInfo(mangaInfo);
client.setChapterImages(getChapterImages);

const BOOK_ID = 'return-of-the-devourer';
const CHAPTER = 'chapter-56';

describe('ThunderScans Extension', () => {
  describe('getChapterImages', () => {
    it('should return chapter images for return-of-the-devourer chapter-56', async () => {
      const result = await client.call('get_chapter_images', [
        BOOK_ID,
        CHAPTER,
        1,
        50,
      ]);

      expect(result).to.be.an('object');
      expect(result).to.have.property('images');
      expect(result.images).to.be.an('array');
      expect(result).to.have.property('total');
      expect(result.total).to.be.a('number');
      expect(result).to.have.property('page');
      expect(result.page).to.equal(1);
      expect(result).to.have.property('per_page');
      expect(result.per_page).to.equal(50);
      expect(result).to.have.property('has_more');
      expect(result.has_more).to.be.a('boolean');

      console.log(
        `Chapter ${CHAPTER} of ${BOOK_ID}: ${result.images.length} images (total: ${result.total})`,
      );
    });

    it('should return empty images array when no images found', async () => {
      const result = await client.call('get_chapter_images', [
        BOOK_ID,
        'nonexistent-chapter',
        1,
        50,
      ]);

      expect(result).to.be.an('object');
      expect(result.images).to.be.an('array');
      expect(result.images.length).to.equal(0);
      expect(result.total).to.equal(0);
    });
  });

  describe('search', () => {
    it('should search for comics', async () => {
      const result = await client.call('search', ['manga', USER_AGENT]);

      expect(result).to.be.an('object');
      expect(result).to.have.property('data');
      expect(result.data).to.be.an('array');
      expect(result).to.have.property('total');
      expect(result.total).to.be.a('number');
      expect(result).to.have.property('page');
      expect(result).to.have.property('per_page');
      expect(result).to.have.property('has_more');
    });
  });

  describe('getPopular', () => {
    it('should return popular comics', async () => {
      const result = await client.call('getPopular', [USER_AGENT, 1]);

      expect(result).to.be.an('object');
      expect(result).to.have.property('data');
      expect(result.data).to.be.an('array');
      expect(result).to.have.property('total');
      expect(result.total).to.be.a('number');
      expect(result).to.have.property('page');
      expect(result.page).to.equal(1);
      expect(result).to.have.property('per_page');
      expect(result).to.have.property('has_more');
    });
  });

  describe('getLatest', () => {
    it('should return latest comics', async () => {
      const result = await client.call('getLatest', [USER_AGENT, 1]);

      expect(result).to.be.an('object');
      expect(result).to.have.property('data');
      expect(result.data).to.be.an('array');
      expect(result).to.have.property('total');
      expect(result.total).to.be.a('number');
      expect(result).to.have.property('page');
      expect(result.page).to.equal(1);
      expect(result).to.have.property('per_page');
      expect(result).to.have.property('has_more');
    });
  });

  describe('getFiltered', () => {
    it('should return filtered comics', async () => {
      const result = await client.call('getFiltered', [
        'action',
        USER_AGENT,
        1,
      ]);

      expect(result).to.be.an('object');
      expect(result).to.have.property('data');
      expect(result.data).to.be.an('array');
      expect(result).to.have.property('total');
      expect(result.total).to.be.a('number');
      expect(result).to.have.property('page');
      expect(result.page).to.equal(1);
      expect(result).to.have.property('per_page');
      expect(result).to.have.property('has_more');
    });
  });

  describe('mangaInfo', () => {
    it('should return manga info for return-of-the-devourer', async () => {
      const result = await client.call('manga_info', [BOOK_ID, USER_AGENT]);

      expect(result).to.be.an('object');
      expect(result).to.have.property('id');
      expect(result.id).to.equal(BOOK_ID);
      expect(result).to.have.property('slug');
      expect(result.slug).to.equal(BOOK_ID);
      expect(result).to.have.property('title');
      expect(result).to.have.property('author');
      expect(result).to.have.property('status');
      expect(result).to.have.property('type');
      expect(result).to.have.property('genres');
      expect(result.genres).to.be.an('array');
      expect(result).to.have.property('chapters');
      expect(result.chapters).to.be.an('array');
    });
  });
});
