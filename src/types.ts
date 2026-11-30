export interface GenreItem {
  slug: string;
  name: string;
  count?: string;
  url: string;
}

export interface VideoCardItem {
  slug: string;
  code: string;
  title: string;
  thumbnail: string;
  duration: string;
  url: string;
  badge?: string;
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
}

export interface ConnectionConfig {
  flareSolverrUrl: string;
  userAgent: string;
}

export type ActiveTab =
  | 'genres'
  | 'search'
  | 'extract'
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
  m3u8Url: string;
  qualityLabel: string;
  filename: string;
  sizeBytes: number;
  status: 'completed' | 'error' | 'cancelled';
  error?: string;
  createdAt: number;
  completedAt: number;
}
