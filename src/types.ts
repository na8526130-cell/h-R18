export type SourceSite = 'njavtv' | 'missav';

export interface GenreItem {
  slug: string;
  name: string;
  count?: string;
  url: string;
  site?: SourceSite;
}

export interface VideoCardItem {
  slug: string;
  code: string;
  title: string;
  thumbnail: string;
  duration: string;
  url: string;
  badge?: string;
  site?: SourceSite;
}

export interface MangaCardItem {
  id: string;
  title: string;
  thumbnail: string;
  url: string;
  date?: string;
  likes?: string;
  label?: string;
  countText?: string;
  isCollection?: boolean;
}

export interface MangaPageImage {
  url: string;
  base64: string;
}

export interface MangaDetail {
  title: string;
  url: string;
  artist?: string;
  tags: string[];
  pageUrls: string[];
  initialImages: MangaPageImage[];
  referer?: string;
}

export interface NovelBlock {
  type: 'text' | 'image';
  text?: string;
  url?: string;
  base64?: string;
}

export interface NovelCardItem {
  id: string;
  site: 'hken' | 'minh';
  title: string;
  author?: string;
  category?: string;
  excerpt?: string;
  date?: string;
  thumbnail?: string;
  url: string;
  readTime?: string;
}

export interface NovelDetail {
  id: string;
  site: 'hken' | 'minh';
  title: string;
  author?: string;
  category?: string;
  date?: string;
  url: string;
  tags: string[];
  blocks: NovelBlock[];
}

export interface PaginationInfo {
  currentPage: number;
  hasNext: boolean;
  hasPrev: boolean;
  totalPages?: number;
}

export interface ExtractedStream {
  label: string;
  quality: string;
  url: string;
  type: 'hls' | 'mp4';
  sourceType: 'master' | 'variant' | 'direct';
  referer?: string;
}

export interface ExtractedVideoDetail {
  slug: string;
  code: string;
  title: string;
  poster: string;
  duration: string;
  releaseDate: string;
  actresses: string[];
  genres: GenreItem[];
  maker: string;
  description: string;
  sourceUrl: string;
  streams: ExtractedStream[];
  site?: SourceSite;
}

export interface ConnectionConfig {
  apiBaseUrl: string;
  flareSolverrUrl: string;
  userAgent: string;
}

export type SiteId =
  | 'missav'
  | 'xvideos'
  | 'jable'
  | 'xszav'
  | 'twrank'
  | 'momonga'
  | 'hitomi'
  | 'nukibooks'
  | 'pashalism'
  | 'eropuru'
  | 'nijigazo'
  | 'hken'
  | 'minh'
  | 'pornhub'
  | 'njavtv';

export type ActiveTab =
  | 'portal'
  | 'browse'
  | 'manga'
  | 'novel'
  | 'player'
  | 'downloads'
  | 'settings';

export type DownloadStatus =
  | 'queued'
  | 'resolving'
  | 'preparing'
  | 'downloading'
  | 'finalizing'
  | 'completed'
  | 'error'
  | 'cancelled';

export interface DownloadQueueItem {
  id: string;
  title: string;
  code: string;
  slug?: string;
  site?: SourceSite;
  pageUrl?: string;
  thumbnail?: string;
  m3u8Url: string;
  qualityLabel: string;
  filename: string;
  status: DownloadStatus;
  completedSegments: number;
  totalSegments: number;
  downloadedBytes: number;
  bytesPerSec: number;
  sizeBytes?: number;
  blobUrl?: string;
  error?: string;
  createdAt: number;
  completedAt?: number;
}

export interface DownloadHistoryItem {
  id: string;
  title: string;
  code: string;
  slug?: string;
  site?: SourceSite;
  pageUrl?: string;
  m3u8Url: string;
  qualityLabel: string;
  filename: string;
  sizeBytes: number;
  status: 'completed' | 'error' | 'cancelled';
  error?: string;
  createdAt: number;
  completedAt: number;
}
