import { expect } from 'chai';
import { client, config } from '../../../extensions/anime/aniwatch/index';

const USER_AGENT = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36';

describe('Aniwatch Extension', () => {
  describe('extension_info', () => {
    it('should advertise anime kind', async () => {
      const result = await client.call('extension_info', []);
      expect(result).to.be.an('object');
      expect(result).to.have.property('id').that.equals('aniwatch');
      expect(result).to.have.property('kind').that.equals('anime');
    });
  });

  describe('search', () => {
    it('should return slug ids', async () => {
      const result = await client.call('search', ['frieren', USER_AGENT]);
      expect(result).to.be.an('object');
      expect(result).to.have.property('data').that.is.an('array');
      expect(result.data.length).to.be.greaterThan(0);
      for (const item of result.data) {
        expect(item.id).to.not.include('/anime/');
        expect(item.id).to.not.match(/-episode-\d+/);
      }
    });
  });

  describe('getPopular', () => {
    it('should return popular anime with slug ids', async () => {
      const result = await client.call('getPopular', [USER_AGENT, 1]);
      expect(result).to.be.an('object');
      expect(result).to.have.property('data').that.is.an('array');
      expect(result.data.length).to.be.greaterThan(0);
      expect(result.data[0].id).to.not.include('/');
    });
  });

  describe('getLatest', () => {
    it('should return latest anime with slug ids', async () => {
      const result = await client.call('getLatest', [USER_AGENT, 1]);
      expect(result).to.be.an('object');
      expect(result).to.have.property('data').that.is.an('array');
      expect(result.data.length).to.be.greaterThan(0);
      expect(result.data[0].id).to.not.match(/-episode-\d+/);
    });
  });

  describe('mangaInfo', () => {
    it('should return details with at least one episode', async () => {
      const popular = await client.call('getPopular', [USER_AGENT, 1]);
      const id = popular.data[0].id;
      const result = await client.call('manga_info', [id, USER_AGENT]);
      expect(result).to.be.an('object');
      expect(result).to.have.property('id').that.equals(id);
      expect(result).to.have.property('title');
      expect(result).to.have.property('chapters').that.is.an('array');
      expect(result.chapters.length).to.be.greaterThan(0);
    });
  });

  describe('get_episode_streams', () => {
    it('should return https stream urls for episode 1', async () => {
      const popular = await client.call('getPopular', [USER_AGENT, 1]);
      const id = popular.data[0].id;
      const result = await client.call('get_episode_streams', [id, '1']);
      expect(result).to.be.an('object');
      expect(result).to.have.property('streams').that.is.an('array');
      expect(result.streams.length).to.be.greaterThan(0);
      expect(result.streams[0].url).to.match(/^https:\/\//);
      // Direct .mp4 files and megaplay embed pages are both acceptable.
      expect(result.streams[0].url).to.satisfy((u: string) => u.includes('.mp4') || u.includes('megaplay') || u.includes('/stream/'));
    });
  });
});
