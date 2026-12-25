import { expect } from 'chai';
import { client, config } from '../../../extensions/novel/asurascans-novel/index';

const USER_AGENT = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36';
const NOVEL_ID = 'the-regressor-and-the-blind-saint';
const NOVEL_CHAPTER = '182';

describe('Asura Scans (Novel) Extension', () => {
  describe('extension_info', () => {
    it('should advertise novel kind', async () => {
      const result = await client.call('extension_info', []);
      expect(result).to.be.an('object');
      expect(result).to.have.property('id').that.equals('asurascans-novel');
      expect(result).to.have.property('kind').that.equals('novel');
    });
  });

  describe('search', () => {
    it('should search for novels with plain slug ids', async () => {
      const result = await client.call('search', ['the regressor and the', USER_AGENT]);
      expect(result).to.be.an('object');
      expect(result).to.have.property('data').that.is.an('array');
      expect(result.data.length).to.be.greaterThan(0);
      expect(result.data[0]).to.have.property('kind').that.equals('novel');
      expect(result.data[0].id).to.not.match(/^novel__/);
      expect(result).to.have.property('total').that.is.a('number');
    });
  });

  describe('mangaInfo', () => {
    it('should return novel info with plain slug id', async () => {
      const result = await client.call('manga_info', [NOVEL_ID, USER_AGENT]);
      expect(result).to.be.an('object');
      expect(result).to.have.property('id').that.equals(NOVEL_ID);
      expect(result).to.have.property('slug').that.equals(NOVEL_ID);
      expect(result).to.have.property('title');
      expect(result).to.have.property('type').that.equals('Novel');
      expect(result).to.have.property('genres').that.is.an('array');
      expect(result).to.have.property('chapters').that.is.an('array');
      expect(result.chapters.length).to.be.greaterThan(0);
    });
  });

  describe('getNovelChapter', () => {
    it('should return novel chapter text', async () => {
      const result = await client.call('get_novel_chapter', [NOVEL_ID, NOVEL_CHAPTER]);
      expect(result).to.be.an('object');
      expect(result).to.have.property('number').that.equals(182);
      expect(result).to.have.property('text').that.is.a('string');
      expect(result.text.length).to.be.greaterThan(0);
      expect(result).to.have.property('is_locked').that.equals(false);
    });
  });
});

