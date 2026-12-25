import { expect } from 'chai';
import { ExtensionClient, ExtensionConfig } from '../../../extension-lib/index';
import { client, config } from '../../../extensions/comic/toonily/index';

const USER_AGENT =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Safari/537.36';

describe('Toonily Extension', () => {
  describe('extension_info', () => {
    it('should advertise comic kind', async () => {
      const result = await client.call('extension_info', []);
      expect(result).to.be.an('object');
      expect(result).to.have.property('id').that.equals('toonily');
      expect(result).to.have.property('kind').that.equals('comic');
      expect(result).to.have.property('name').that.equals('Toonily');
    });

    it('should have valid site configuration', async () => {
      const result = await client.call('extension_info', []);
      expect(result).to.have.property('id').that.equals('toonily');
      expect(result).to.have.property('kind').that.equals('comic');
    });
  });

  describe('getChapterImages', () => {
    it('should return chapter images structure', async () => {
      const result = await client.call('get_chapter_images', ['a-magical-kiss-9c26e1be', '1', 1, 5]);
      expect(result).to.be.an('object');
      expect(result).to.have.property('images').that.is.an('array');
      expect(result).to.have.property('total').that.is.a('number');
      expect(result).to.have.property('page').that.is.a('number');
      expect(result).to.have.property('per_page').that.is.a('number');
      expect(result).to.have.property('has_more').that.is.a('boolean');
    });
  });

  describe('search', () => {
    it('should search for comics', async () => {
      const result = await client.call('search', ['solo', USER_AGENT]);
      expect(result).to.be.an('object');
      expect(result).to.have.property('data').that.is.an('array');
      expect(result).to.have.property('total').that.is.a('number');
      expect(result).to.have.property('page').that.is.a('number');
      expect(result).to.have.property('per_page').that.is.a('number');
      expect(result).to.have.property('has_more').that.is.a('boolean');
    });
  });

  describe('getPopular', () => {
    it('should return popular comics', async () => {
      const result = await client.call('getPopular', [USER_AGENT, 1]);
      expect(result).to.be.an('object');
      expect(result).to.have.property('data').that.is.an('array');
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
    it('should return manga info structure', async () => {
      const result = await client.call('manga_info', ['a-magical-kiss-9c26e1be', USER_AGENT]);
      expect(result).to.be.an('object');
      expect(result).to.have.property('id');
      expect(result).to.have.property('title');
      expect(result).to.have.property('author');
      expect(result).to.have.property('status');
      expect(result).to.have.property('type');
      expect(result).to.have.property('genres').that.is.an('array');
      expect(result).to.have.property('chapters').that.is.an('array');
    });
  });
});
