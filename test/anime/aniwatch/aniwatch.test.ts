import { expect } from 'chai';
import { ExtensionClient, ExtensionConfig } from '../../../extension-lib/index';
import { client, config } from '../../../extensions/anime/aniwatch/index';

describe('AniDream AniWatch Extension', () => {
  it('should advertise anime kind', async () => {
    const result = await client.call('extension_info', []);
    expect(result).to.have.property('id').that.equals('aniwatch');
    expect(result).to.have.property('kind').that.equals('anime');
    expect(result).to.not.have.property('has_novels');
  });

  it('should return search results', async () => {
    const result = await client.call('search', ['Mozilla/5.0', 'frieren']);
    expect(result).to.have.property('results').that.is.an('array');
    if (result.results.length > 0) {
      expect(result.results[0]).to.have.property('id');
      expect(result.results[0]).to.have.property('kind').that.equals('anime');
    }
  });

  it('mangaInfo should return chapters', async () => {
    const result = await client.call('manga_info', ['aniwatch__frieren']);
    expect(result).to.have.property('chapters').that.is.an('array');
  });

  it('get_episode_streams should return mp4 URLs', async () => {
    const result = await client.call('get_episode_streams', ['aniwatch__frieren', 1]);
    expect(result).to.have.property('streams').that.is.an('array');
    if (result.streams.length > 0) {
      expect(result.streams[0]).to.have.property('url').that.startsWith('https://');
      expect(result.streams[0]).to.have.property('label');
    }
  });
});
