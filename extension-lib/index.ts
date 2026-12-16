export {
  ExtensionConfig,
  SearchResult,
  ChapterInfo,
  MangaInfo,
  ChapterImages,
  EpisodeStream,
  EpisodeStreamsResult,
  NovelInfo,
  NovelChapterContent,
  SeriesFunc,
  PaginatedFunc,
  GetSeriesFunc,
  NovelInfoFunc,
  NovelChapterFunc,
  ChapterImagesFunc,
  EpisodeStreamsFunc,
  GetFilteredFunc,
  GetPaginationFunc,
  ExtensionFunctions,
  ExtensionClient,
} from './lib';

export {
  MangaReaderConfig,
  MangaReaderExtension,
  createMangaReaderExtension,
} from './mangareader';
export {
  AnimeConfig,
  EpisodeStream as AnimeEpisodeStream,
  EpisodeStreamsResult as AnimeEpisodeStreamsResult,
  decodeHtmlEntities,
  stripTags,
  slugFromUrl,
  parseFlwItem,
  parseEpisodeList,
  parseEpisodeServers,
} from './anime';
