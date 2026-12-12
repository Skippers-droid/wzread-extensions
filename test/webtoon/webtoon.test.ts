import { expect } from 'chai';
import { ExtensionClient, ExtensionConfig } from '../../extension-lib/index';
import { client, config } from '../../extensions/webtoon/index';

const USER_AGENT = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36';


const BOOK_ID = 'action__omniscient-reader__2154';


const CHAPTER = '314';

describe('WEBTOON Extension', () => {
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
    it('should search for comics', async () => {
      const result = await client.call('search', ['solo', USER_AGENT]);
      expect(result).to.be.an('object');
      expect(result).to.have.property('data').that.is.an('array');
      expect(result.data.length).to.be.greaterThan(0);
      expect(result).to.have.property('total').that.is.a('number');
      expect(result).to.have.property('page');
      expect(result).to.have.property('per_page');
      expect(result).to.have.property('has_more');
    });
  });

  describe('getPopular', () => {
    it('should return popular comics', async () => {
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

  describe('getFiltered', () => {
    it('should return filtered comics', async () => {
      const result = await client.call('getFiltered', ['action', USER_AGENT, 1]);
      expect(result).to.be.an('object');
      expect(result).to.have.property('data').that.is.an('array');
      expect(result.data.length).to.be.greaterThan(0);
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
    });
  });
});
