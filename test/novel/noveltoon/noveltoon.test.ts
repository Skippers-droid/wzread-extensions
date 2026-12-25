import { expect } from 'chai';
import { client, config } from '../../../extensions/novel/noveltoon/index';

const USER_AGENT = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36';
const NOVEL_ID = '5801811|masters-lust';
const NOVEL_CHAPTER = '4157816';

describe('NovelToon Extension', () => {
  describe('extension_info', () => {
    it('should advertise novel kind', async () => {
      const result = await client.call('extension_info', []);
      expect(result).to.be.an('object');
      expect(result).to.have.property('id').that.equals('noveltoon');
      expect(result).to.have.property('kind').that.equals('novel');
    });
  });

  describe('search', () => {
    it('should search for novels', async () => {
      const result = await client.call('search', ['master', USER_AGENT]);
      expect(result).to.be.an('object');
      expect(result).to.have.property('data').that.is.an('array');
      expect(result).to.have.property('total').that.is.a('number');
      expect(result).to.have.property('page').that.is.a('number');
      expect(result).to.have.property('per_page').that.is.a('number');
      expect(result).to.have.property('has_more').that.is.a('boolean');
    });
  });

  describe('mangaInfo', () => {
    it('should return novel info', async () => {
      const result = await client.call('manga_info', [NOVEL_ID, USER_AGENT]);
      expect(result).to.be.an('object');
      expect(result).to.have.property('id').that.equals(NOVEL_ID);
      expect(result).to.have.property('slug').that.equals(NOVEL_ID);
      expect(result).to.have.property('title');
      expect(result).to.have.property('type').that.equals('Novel');
      expect(result).to.have.property('genres').that.is.an('array');
      expect(result).to.have.property('chapters').that.is.an('array');
    });
  });

  describe('getNovelChapter', () => {
    it('should return novel chapter text', async () => {
      const result = await client.call('get_novel_chapter', [NOVEL_ID, NOVEL_CHAPTER]);
      expect(result).to.be.an('object');
      expect(result).to.have.property('number').that.is.a('number');
      expect(result).to.have.property('title');
      expect(result).to.have.property('text').that.is.a('string');
      expect(result).to.have.property('is_locked').that.is.a('boolean');
    });
  });

  describe('getLatest', () => {
    it('should return latest novels', async () => {
      const result = await client.call('getLatest', [USER_AGENT, 1]);
      expect(result).to.be.an('object');
      expect(result).to.have.property('data').that.is.an('array');
      expect(result).to.have.property('total').that.is.a('number');
      expect(result).to.have.property('page').that.equals(1);
      expect(result).to.have.property('per_page');
      expect(result).to.have.property('has_more');
    });
  });

  describe('getPopular', () => {
    it('should return popular novels', async () => {
      const result = await client.call('getPopular', [USER_AGENT, 1]);
      expect(result).to.be.an('object');
      expect(result).to.have.property('data').that.is.an('array');
      expect(result).to.have.property('total').that.is.a('number');
      expect(result).to.have.property('page').that.equals(1);
      expect(result).to.have.property('per_page');
      expect(result).to.have.property('has_more');
    });
  });

  describe('getFiltered', () => {
    it('should return filtered novels', async () => {
      const result = await client.call('getFiltered', ['romance', USER_AGENT, 1]);
      expect(result).to.be.an('object');
      expect(result).to.have.property('data').that.is.an('array');
      expect(result).to.have.property('total').that.is.a('number');
      expect(result).to.have.property('page').that.equals(1);
      expect(result).to.have.property('per_page');
      expect(result).to.have.property('has_more');
    });
  });

  describe('getPagination', () => {
    it('should return paginated novels', async () => {
      const result = await client.call('getPagination', [USER_AGENT, 1]);
      expect(result).to.be.an('object');
      expect(result).to.have.property('data').that.is.an('array');
      expect(result).to.have.property('total').that.is.a('number');
      expect(result).to.have.property('page').that.equals(1);
      expect(result).to.have.property('per_page');
      expect(result).to.have.property('has_more');
    });
  });
});
