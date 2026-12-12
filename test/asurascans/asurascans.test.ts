import { expect } from 'chai';
import { ExtensionClient, ExtensionConfig } from '../../extension-lib/index';
import { client, config } from '../../extensions/asurascans/index';

const USER_AGENT = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36';
const BOOK_ID = 'reincarnation-of-the-suicidal-battle-god';
const CHAPTER = '105';
const NOVEL_ID = 'novel__the-regressor-and-the-blind-saint';
const NOVEL_CHAPTER = '182';

describe('Asura Scans Extension', () => {
  describe('extension_info', () => {
    it('should advertise novel support', async () => {
      const result = await client.call('extension_info', []);
      expect(result).to.be.an('object');
      expect(result).to.have.property('id').that.equals('asurascans');
      expect(result).to.have.property('has_novels').that.equals(true);
    });
  });

  describe('getChapterImages', () => {
    it('should return chapter images', async () => {
      const result = await client.call('get_chapter_images', [BOOK_ID, CHAPTER, 1, 50]);
      expect(result).to.be.an('object');
      expect(result).to.have.property('images').that.is.an('array');
      expect(result.images.length).to.be.greaterThan(0);
      expect(result).to.have.property('total').that.is.a('number');
      expect(result.total).to.be.greaterThan(0);
      expect(result).to.have.property('page').that.equals(1);
      expect(result).to.have.property('per_page').that.equals(50);
      expect(result).to.have.property('has_more').that.is.a('boolean');
    });

    it('should return empty images array when no images found', async () => {
      const result = await client.call('get_chapter_images', [BOOK_ID, 'nonexistent-chapter', 1, 50]);
      expect(result).to.be.an('object');
      expect(result.images).to.be.an('array');
      expect(result.images.length).to.equal(0);
      expect(result.total).to.equal(0);
    });
  });

  describe('search', () => {
    it('should search for comics by default', async () => {
      const result = await client.call('search', ['solo', USER_AGENT]);
      expect(result).to.be.an('object');
      expect(result).to.have.property('data').that.is.an('array');
      expect(result.data.length).to.be.greaterThan(0);
      expect(result.data[0]).to.have.property('kind').that.equals('comic');
      expect(result).to.have.property('total').that.is.a('number');
      expect(result).to.have.property('page');
      expect(result).to.have.property('per_page');
      expect(result).to.have.property('has_more');
    });

    it('should search for novels only when is_novel is true', async () => {
      const result = await client.call('search', ['the regressor and the', USER_AGENT, true]);
      expect(result).to.be.an('object');
      expect(result).to.have.property('data').that.is.an('array');
      expect(result.data.length).to.be.greaterThan(0);
      expect(result.data[0]).to.have.property('kind').that.equals('novel');
      expect(result.data[0].id).to.match(/^novel__/);
      expect(result).to.have.property('total').that.is.a('number');
    });

    it('should search for comics only when is_novel is false', async () => {
      const result = await client.call('search', ['solo', USER_AGENT, false]);
      expect(result).to.be.an('object');
      expect(result).to.have.property('data').that.is.an('array');
      expect(result.data.length).to.be.greaterThan(0);
      expect(result.data[0]).to.have.property('kind').that.equals('comic');
    });
  });

  describe('getPopular', () => {
    it('should return trending comics', async () => {
      const result = await client.call('getPopular', [USER_AGENT, 1]);
      expect(result).to.be.an('object');
      expect(result).to.have.property('data').that.is.an('array');
      expect(result.data.length).to.be.greaterThan(0);
      expect(result).to.have.property('total').that.is.a('number');
      expect(result).to.have.property('page').that.equals(1);
      expect(result).to.have.property('per_page');
      expect(result).to.have.property('has_more');
    });
  });

  describe('getLatest', () => {
    it('should return latest comics', async () => {
      const result = await client.call('getLatest', [USER_AGENT, 1]);
      expect(result).to.be.an('object');
      expect(result).to.have.property('data').that.is.an('array');
      expect(result.data.length).to.be.greaterThan(0);
      expect(result).to.have.property('total').that.is.a('number');
      expect(result).to.have.property('page').that.equals(1);
      expect(result).to.have.property('per_page');
      expect(result).to.have.property('has_more');
    });

    it('should not return duplicate comics', async () => {
      const result = await client.call('getLatest', [USER_AGENT, 1]);
      const ids = result.data.map((item: any) => item.id);
      const uniqueIds = [...new Set(ids)];
      expect(ids.length).to.equal(uniqueIds.length);
    });
  });

  describe('getPagination', () => {
    it('should return popular comics', async () => {
      const result = await client.call('getPagination', [USER_AGENT, 1]);
      expect(result).to.be.an('object');
      expect(result).to.have.property('data').that.is.an('array');
      expect(result.data.length).to.be.greaterThan(0);
      expect(result).to.have.property('total').that.is.a('number');
      expect(result).to.have.property('page').that.equals(1);
      expect(result).to.have.property('per_page');
      expect(result).to.have.property('has_more');
    });
  });

  describe('getFiltered', () => {
    it('should return filtered comics', async () => {
      const result = await client.call('getFiltered', ['action', USER_AGENT, 1]);
      expect(result).to.be.an('object');
      expect(result).to.have.property('data').that.is.an('array');
      expect(result).to.have.property('total').that.is.a('number');
      expect(result).to.have.property('page').that.equals(1);
      expect(result).to.have.property('per_page');
      expect(result).to.have.property('has_more');
    });
  });

  describe('mangaInfo', () => {
    it('should return manga info', async () => {
      const result = await client.call('manga_info', [BOOK_ID, USER_AGENT]);
      expect(result).to.be.an('object');
      expect(result).to.have.property('id').that.equals(BOOK_ID);
      expect(result).to.have.property('slug').that.equals(BOOK_ID);
      expect(result).to.have.property('title');
      expect(result).to.have.property('author');
      expect(result).to.have.property('status');
      expect(result).to.have.property('type');
      expect(result).to.have.property('genres').that.is.an('array');
      expect(result).to.have.property('chapters').that.is.an('array');
      expect(result.chapters.length).to.be.greaterThan(0);
      expect(result.chapters[0].slug).to.match(/^\d+(\.\d+)?$/);
    });
  });

  describe('novelInfo', () => {
    it('should return novel info', async () => {
      const result = await client.call('novel_info', [NOVEL_ID, USER_AGENT]);
      expect(result).to.be.an('object');
      expect(result).to.have.property('id').that.equals(NOVEL_ID);
      expect(result).to.have.property('slug').that.equals(NOVEL_ID);
      expect(result).to.have.property('title');
      expect(result).to.have.property('author');
      expect(result).to.have.property('status');
      expect(result).to.have.property('type').that.equals('Novel');
      expect(result).to.have.property('genres').that.is.an('array');
      expect(result.genres.length).to.be.greaterThan(0);
      expect(result).to.have.property('chapters').that.is.an('array');
      expect(result.chapters.length).to.be.greaterThan(0);
      expect(result.chapters[0].number).to.equal(0);
      expect(result.chapters[0].slug).to.equal('0');
    });
  });

  describe('getNovelChapter', () => {
    it('should return novel chapter text', async () => {
      const result = await client.call('get_novel_chapter', [NOVEL_ID, NOVEL_CHAPTER]);
      expect(result).to.be.an('object');
      expect(result).to.have.property('number').that.equals(182);
      expect(result).to.have.property('paragraphs').that.is.an('array');
      expect(result.paragraphs.length).to.be.greaterThan(0);
      expect(result).to.have.property('text').that.is.a('string');
      expect(result.text.length).to.be.greaterThan(0);
      expect(result).to.have.property('is_locked').that.equals(false);
    });
  });
});
