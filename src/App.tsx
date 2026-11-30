import {
  Check,
  ChevronLeft,
  ChevronRight,
  Code2,
  Download,
  ExternalLink,
  Film,
  FolderSearch,
  ListChecks,
  Loader2,
  Play,
  RefreshCw,
  Search,
  SlidersHorizontal,
  X,
} from 'lucide-react';
import { useCallback, useEffect, useMemo, useState } from 'react';
import type { FormEvent } from 'react';
import { CloudflareNotice } from './components/CloudflareNotice';
import { DownloadsView } from './components/DownloadsView';
import { HlsPlayer } from './components/HlsPlayer';
import { useDownloadManager } from './hooks/useDownloadManager';
import type {
  ActiveTab,
  ConnectionConfig,
  DownloadHistoryItem,
  ExtractedVideoDetail,
  GenreItem,
  PaginationInfo,
  VideoCardItem,
} from './types';

const SORT_OPTIONS = [
  { value: '', label: '標準 / 新着' },
  { value: 'released_at', label: '配信日順' },
  { value: 'today_views', label: '今日の人気' },
  { value: 'weekly_views', label: '週間人気' },
  { value: 'monthly_views', label: '月間人気' },
  { value: 'saved', label: 'お気に入り数' },
];

const SAFE_BASE64_IMAGE_RE =
  /^data:image\/(jpeg|jpg|png|webp|gif|avif);base64,[A-Za-z0-9+/=]+$/i;

function resolveThumbnailSrc(src: string): string {
  if (!src) return '';
  if (SAFE_BASE64_IMAGE_RE.test(src)) return src;
  if (src.startsWith('https://') || src.startsWith('http://')) {
    return `/api/image-proxy?url=${encodeURIComponent(src)}`;
  }
  return '';
}

function VideoThumbnail({
  src,
  alt,
  code,
}: {
  src: string;
  alt: string;
  code: string;
}) {
  const [failed, setFailed] = useState(false);
  const resolvedSrc = resolveThumbnailSrc(src);

  if (!resolvedSrc || failed) {
    return (
      <div className="aspect-video w-full rounded-lg bg-[#16161C] border border-zinc-800/80 flex flex-col items-center justify-center p-4 text-center">
        <Film className="w-7 h-7 text-zinc-600 mb-2" />
        <span className="text-xs font-mono text-zinc-400">{code}</span>
      </div>
    );
  }

  return (
    <div className="aspect-video w-full overflow-hidden rounded-lg bg-[#121216] border border-zinc-800/80">
      <img
        src={resolvedSrc}
        alt={alt}
        loading="lazy"
        referrerPolicy="no-referrer"
        onError={() => setFailed(true)}
        className="h-full w-full object-cover transition-transform duration-200 group-hover:scale-[1.03]"
      />
    </div>
  );
}

export default function App() {
  const [activeTab, setActiveTab] = useState<ActiveTab>('genres');

  // Connection settings held strictly in React state (no localStorage credentials)
  const [config, setConfig] = useState<ConnectionConfig>({
    flareSolverrUrl: '',
    userAgent: '',
  });
  const [serverHasSolver, setServerHasSolver] = useState(false);

  // Genres state
  const [genres, setGenres] = useState<GenreItem[]>([]);
  const [genreFilter, setGenreFilter] = useState('');
  const [selectedGenre, setSelectedGenre] = useState<GenreItem | null>(null);
  const [genreVideos, setGenreVideos] = useState<VideoCardItem[]>([]);
  const [genrePagination, setGenrePagination] = useState<PaginationInfo>({
    currentPage: 1,
    hasNext: false,
    hasPrev: false,
  });
  const [genreSort, setGenreSort] = useState('');
  const [loadingGenres, setLoadingGenres] = useState(false);
  const [loadingGenreVideos, setLoadingGenreVideos] = useState(false);

  // Search state
  const [searchInput, setSearchInput] = useState('');
  const [activeQuery, setActiveQuery] = useState('');
  const [searchSort, setSearchSort] = useState('');
  const [searchVideos, setSearchVideos] = useState<VideoCardItem[]>([]);
  const [searchPagination, setSearchPagination] = useState<PaginationInfo>({
    currentPage: 1,
    hasNext: false,
    hasPrev: false,
  });
  const [loadingSearch, setLoadingSearch] = useState(false);

  // Extract state
  const [extractUrlInput, setExtractUrlInput] = useState('');
  const [extractHtmlInput, setExtractHtmlInput] = useState('');
  const [loadingExtract, setLoadingExtract] = useState(false);
  const [extractNotice, setExtractNotice] = useState('');

  // Player state
  const [activeVideo, setActiveVideo] = useState<ExtractedVideoDetail | null>(null);
  const [loadingVideoDetail, setLoadingVideoDetail] = useState(false);
  const [directM3u8Input, setDirectM3u8Input] = useState('');

  // Shared error / Cloudflare block state
  const [cfBlock, setCfBlock] = useState<{ message: string; targetUrl?: string } | null>(null);
  const [errorMessage, setErrorMessage] = useState('');

  const buildHeaders = useCallback((): Record<string, string> => {
    const headers: Record<string, string> = {};
    if (config.flareSolverrUrl.trim()) {
      headers['x-flaresolverr-url'] = config.flareSolverrUrl.trim();
    }
    if (config.userAgent.trim()) {
      headers['x-custom-ua'] = config.userAgent.trim();
    }
    return headers;
  }, [config]);

  const downloadManager = useDownloadManager(buildHeaders);

  useEffect(() => {
    fetch('/api/health')
      .then((r) => r.json())
      .then((data: { hasServerFlareSolverr?: boolean }) => {
        setServerHasSolver(Boolean(data.hasServerFlareSolverr));
      })
      .catch(() => {
        // Ignore initial health check failure
      });
  }, []);

  const readApiJson = async (res: Response) => {
    const rawText = await res.text();
    try {
      return JSON.parse(rawText);
    } catch {
      throw new Error(`HTTP ${res.status}: サーバー応答を解析できませんでした`);
    }
  };

  const loadGenres = useCallback(async () => {
    setLoadingGenres(true);
    setCfBlock(null);
    setErrorMessage('');

    try {
      const res = await fetch('/api/genres', { headers: buildHeaders() });
      const data = await readApiJson(res);

      if (!res.ok || !data.ok) {
        if (data.cloudflareBlocked) {
          setCfBlock({ message: data.error, targetUrl: data.targetUrl });
        } else {
          setErrorMessage(data.error || 'ジャンル一覧の取得に失敗しました');
        }
        return;
      }

      setGenres(data.genres ?? []);
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : 'サーバーとの通信に失敗しました');
    } finally {
      setLoadingGenres(false);
    }
  }, [buildHeaders]);

  useEffect(() => {
    void loadGenres();
  }, [loadGenres]);

  const loadGenreVideos = useCallback(
    async (genre: GenreItem, page = 1, sort = genreSort) => {
      setSelectedGenre(genre);
      setLoadingGenreVideos(true);
      setCfBlock(null);
      setErrorMessage('');

      try {
        const params = new URLSearchParams();
        if (page > 1) params.set('page', String(page));
        if (sort) params.set('sort', sort);

        const res = await fetch(
          `/api/genres/${encodeURIComponent(genre.slug)}?${params.toString()}`,
          { headers: buildHeaders() },
        );
        const data = await res.json();

        if (!res.ok || !data.ok) {
          if (data.cloudflareBlocked) {
            setCfBlock({ message: data.error, targetUrl: data.targetUrl });
          } else {
            setErrorMessage(data.error || '動画一覧の取得に失敗しました');
          }
          return;
        }

        setGenreVideos(data.videos ?? []);
        setGenrePagination(
          data.pagination ?? { currentPage: page, hasNext: false, hasPrev: page > 1 },
        );
      } catch {
        setErrorMessage('動画一覧の通信に失敗しました');
      } finally {
        setLoadingGenreVideos(false);
      }
    },
    [buildHeaders, genreSort],
  );

  const runSearch = useCallback(
    async (query: string, page = 1, sort = searchSort) => {
      const trimmed = query.trim();
      if (!trimmed) return;

      setActiveQuery(trimmed);
      setLoadingSearch(true);
      setCfBlock(null);
      setErrorMessage('');

      try {
        const params = new URLSearchParams({ q: trimmed });
        if (page > 1) params.set('page', String(page));
        if (sort) params.set('sort', sort);

        const res = await fetch(`/api/search?${params.toString()}`, {
          headers: buildHeaders(),
        });
        const data = await res.json();

        if (!res.ok || !data.ok) {
          if (data.cloudflareBlocked) {
            setCfBlock({ message: data.error, targetUrl: data.targetUrl });
          } else {
            setErrorMessage(data.error || '検索に失敗しました');
          }
          return;
        }

        setSearchVideos(data.videos ?? []);
        setSearchPagination(
          data.pagination ?? { currentPage: page, hasNext: false, hasPrev: page > 1 },
        );
      } catch {
        setErrorMessage('検索リクエストの通信に失敗しました');
      } finally {
        setLoadingSearch(false);
      }
    },
    [buildHeaders, searchSort],
  );

  const openVideoForPlayback = async (video: VideoCardItem) => {
    setLoadingVideoDetail(true);
    setCfBlock(null);
    setErrorMessage('');
    setActiveTab('player');

    try {
      const params = new URLSearchParams({ slug: video.slug });
      const res = await fetch(`/api/video?${params.toString()}`, {
        headers: buildHeaders(),
      });
      const data = await res.json();

      if (!res.ok || !data.ok) {
        if (data.cloudflareBlocked) {
          setCfBlock({ message: data.error, targetUrl: data.targetUrl });
        } else {
          setErrorMessage(data.error || 'ストリームの抽出に失敗しました');
        }
        return;
      }

      const detail = data.video as ExtractedVideoDetail;
      if (!detail.poster && video.thumbnail) {
        detail.poster = video.thumbnail;
      }
      setActiveVideo(detail);
    } catch {
      setErrorMessage('動画ページの解析通信に失敗しました');
    } finally {
      setLoadingVideoDetail(false);
    }
  };

  const enqueueVideoCardDownload = (video: VideoCardItem) => {
    downloadManager.enqueueDownload({
      title: video.title,
      code: video.code,
      slug: video.slug,
      thumbnail: video.thumbnail,
      qualityLabel: '最高画質',
      filenameBase: video.code || video.slug,
    });
  };

  const handlePlayHistoryItem = (item: DownloadHistoryItem) => {
    if (item.slug) {
      void openVideoForPlayback({
        slug: item.slug,
        code: item.code,
        title: item.title,
        thumbnail: '',
        duration: '',
        url: `https://njavtv.com/ja/${item.slug}`,
      });
      return;
    }

    if (item.m3u8Url) {
      setErrorMessage('');
      setActiveVideo({
        slug: item.slug || 'history-hls',
        code: item.code || 'HLS',
        title: item.title || item.filename,
        poster: '',
        duration: '',
        releaseDate: '',
        actresses: [],
        genres: [],
        maker: '',
        description: '',
        sourceUrl: item.m3u8Url,
        streams: [
          {
            label: item.qualityLabel || 'HLS (.m3u8)',
            quality: item.qualityLabel || 'auto',
            url: item.m3u8Url,
            type: 'hls',
            sourceType: 'direct',
          },
        ],
      });
      setActiveTab('player');
    }
  };

  const handleExtractSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setLoadingExtract(true);
    setCfBlock(null);
    setErrorMessage('');
    setExtractNotice('');

    try {
      const res = await fetch('/api/extract', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...buildHeaders(),
        },
        body: JSON.stringify({
          url: extractUrlInput.trim(),
          html: extractHtmlInput,
        }),
      });
      const data = await res.json();

      if (!res.ok || !data.ok) {
        if (data.cloudflareBlocked) {
          setCfBlock({ message: data.error, targetUrl: data.targetUrl });
        } else {
          setErrorMessage(data.error || '抽出に失敗しました');
        }
        return;
      }

      const detail = data.video as ExtractedVideoDetail | undefined;
      const extractedGenres = (data.genres as GenreItem[]) ?? [];
      const extractedVideos = (data.videos as VideoCardItem[]) ?? [];

      if (extractedGenres.length > 0) {
        setGenres(extractedGenres);
      }

      if (detail && detail.streams.length > 0) {
        setActiveVideo(detail);
        setActiveTab('player');
        return;
      }

      if (extractedVideos.length > 0) {
        setSearchVideos(extractedVideos);
        setActiveQuery('HTML抽出一覧');
        setActiveTab('search');
        return;
      }

      if (extractedGenres.length > 0) {
        setActiveTab('genres');
        return;
      }

      setExtractNotice(
        'HTML内に .m3u8 ストリームまたはジャンル・動画一覧を検出できませんでした。動画再生ページの完全なHTMLソースまたは .m3u8 URL を入力してください。',
      );
    } catch {
      setErrorMessage('抽出リクエストに失敗しました');
    } finally {
      setLoadingExtract(false);
    }
  };

  const handleDirectM3u8Play = (e: FormEvent) => {
    e.preventDefault();
    const url = directM3u8Input.trim();
    if (!url) return;

    setErrorMessage('');
    setActiveVideo({
      slug: 'direct-hls',
      code: 'DIRECT-HLS',
      title: url.split('/').slice(-2).join('/') || 'Direct HLS Stream',
      poster: '',
      duration: '',
      releaseDate: '',
      actresses: [],
      genres: [],
      maker: '',
      description: '直接指定された .m3u8 ストリームURL',
      sourceUrl: url,
      streams: [
        {
          label: 'Direct HLS (.m3u8)',
          quality: 'auto',
          url,
          type: 'hls',
          sourceType: 'direct',
        },
      ],
    });
  };

  const filteredGenres = useMemo(() => {
    const q = genreFilter.trim().toLowerCase();
    if (!q) return genres;
    return genres.filter(
      (g) => g.name.toLowerCase().includes(q) || g.slug.toLowerCase().includes(q),
    );
  }, [genres, genreFilter]);

  const navItems: Array<{ id: ActiveTab; label: string; count?: number }> = [
    { id: 'genres', label: 'ジャンル' },
    { id: 'search', label: '検索' },
    { id: 'extract', label: 'URL・HTML抽出' },
    { id: 'downloads', label: 'キュー・履歴', count: downloadManager.queue.length },
    { id: 'settings', label: '接続設定' },
  ];

  return (
    <div className="min-h-screen bg-[#0A0A0C] text-zinc-100 flex flex-col">
      {/* 3-Zone Top Bar Contract (Desktop) + Clean Scrollable Mobile Nav */}
      <header className="md:sticky md:top-0 z-30 border-b border-zinc-800/80 bg-[#0A0A0C]/95 backdrop-blur-md">
        <div className="mx-auto max-w-[1440px] flex items-center justify-between gap-4 md:gap-8 px-4 md:px-6 py-3">
          {/* Zone 1: Single-element Brand Wordmark */}
          <button
            type="button"
            onClick={() => setActiveTab('genres')}
            className="text-lg font-bold tracking-tight text-white whitespace-nowrap shrink-0 focus:outline-none focus-visible:ring-2 focus-visible:ring-rose-500 rounded"
          >
            StreamLens
          </button>

          {/* Zone 2: Desktop single-line text nav links */}
          <nav className="hidden md:flex items-center gap-6" aria-label="メインナビゲーション">
            {navItems.map((item) => {
              const isActive = activeTab === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => {
                    setActiveTab(item.id);
                    setErrorMessage('');
                  }}
                  className={`inline-flex items-center gap-1.5 py-1 text-sm font-medium transition-colors whitespace-nowrap shrink-0 border-b-2 ${
                    isActive
                      ? 'border-rose-500 text-white'
                      : 'border-transparent text-zinc-400 hover:text-zinc-100'
                  }`}
                >
                  <span>{item.label}</span>
                  {typeof item.count === 'number' && item.count > 0 && (
                    <span className="font-mono text-xs tabular-nums text-rose-400">
                      ({item.count})
                    </span>
                  )}
                </button>
              );
            })}
          </nav>

          {/* Zone 3: 1 Primary Action */}
          <div className="shrink-0">
            <button
              type="button"
              onClick={() => setActiveTab('player')}
              className="inline-flex items-center gap-2 rounded-lg bg-rose-600 px-3.5 md:px-4 py-2 text-xs font-semibold text-white hover:bg-rose-500 transition-colors whitespace-nowrap shrink-0"
            >
              <Play className="w-3.5 h-3.5 fill-current" />
              HLSプレイヤー
            </button>
          </div>
        </div>

        {/* Mobile Nav Row (unclipped, full touch targets) */}
        <nav
          className="flex md:hidden items-center gap-5 overflow-x-auto px-4 border-t border-zinc-800/60"
          aria-label="モバイルナビゲーション"
        >
          {navItems.map((item) => {
            const isActive = activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => {
                  setActiveTab(item.id);
                  setErrorMessage('');
                }}
                className={`inline-flex items-center gap-1 min-h-[42px] py-2 text-xs font-medium transition-colors whitespace-nowrap shrink-0 border-b-2 ${
                  isActive
                    ? 'border-rose-500 text-white'
                    : 'border-transparent text-zinc-400 hover:text-zinc-100'
                }`}
              >
                <span>{item.label}</span>
                {typeof item.count === 'number' && item.count > 0 && (
                  <span className="font-mono text-[11px] tabular-nums text-rose-400">
                    ({item.count})
                  </span>
                )}
              </button>
            );
          })}
        </nav>
      </header>

      <main className="mx-auto w-full max-w-[1440px] flex-1 px-6 py-8 space-y-8">
        {/* Global Error / Cloudflare Banner */}
        {cfBlock && (
          <CloudflareNotice
            message={cfBlock.message}
            targetUrl={cfBlock.targetUrl}
            onNavigate={(tab) => setActiveTab(tab)}
          />
        )}

        {errorMessage && (
          <div className="rounded-xl border border-rose-500/30 bg-rose-950/25 px-5 py-3.5 text-sm text-rose-200 flex items-center justify-between gap-4">
            <span>{errorMessage}</span>
            <button
              type="button"
              onClick={() => setErrorMessage('')}
              className="text-xs text-rose-300 hover:text-white whitespace-nowrap shrink-0"
            >
              閉じる
            </button>
          </div>
        )}

        {/* GENRES TAB */}
        {activeTab === 'genres' && (
          <section className="space-y-8">
            <div className="flex flex-col md:flex-row md:items-end justify-between gap-4 border-b border-zinc-800/80 pb-6">
              <div className="space-y-1.5">
                <h1 className="text-2xl font-bold tracking-tight text-white">
                  ジャンル一覧
                </h1>
                <p className="text-sm text-zinc-400">
                  njavtv.com/ja/genres からカテゴリを取得し、作品検索とHLSストリーム抽出を行います。
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-3">
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    if (!searchInput.trim()) return;
                    setActiveTab('search');
                    void runSearch(searchInput, 1, searchSort);
                  }}
                  className="flex items-center gap-2"
                >
                  <div className="relative">
                    <Search className="w-4 h-4 text-zinc-500 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                    <input
                      type="text"
                      value={searchInput}
                      onChange={(e) => setSearchInput(e.target.value)}
                      placeholder="作品を検索（品番・女優名）..."
                      className="w-56 sm:w-64 rounded-lg border border-zinc-800 bg-[#141418] pl-9 pr-3 py-2 text-sm text-zinc-100 placeholder:text-zinc-500 focus:outline-none focus-visible:ring-2 focus-visible:ring-rose-500"
                    />
                  </div>
                  <button
                    type="submit"
                    disabled={!searchInput.trim()}
                    className="rounded-lg bg-rose-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-rose-500 transition-colors disabled:opacity-50 whitespace-nowrap shrink-0"
                  >
                    検索
                  </button>
                </form>

                <input
                  type="text"
                  value={genreFilter}
                  onChange={(e) => setGenreFilter(e.target.value)}
                  placeholder="ジャンル絞り込み..."
                  className="w-44 rounded-lg border border-zinc-800 bg-[#141418] px-3 py-2 text-sm text-zinc-100 placeholder:text-zinc-500 focus:outline-none focus-visible:ring-2 focus-visible:ring-rose-500"
                />

                <button
                  type="button"
                  onClick={() => void loadGenres()}
                  disabled={loadingGenres}
                  className="inline-flex items-center gap-2 rounded-lg border border-zinc-800 bg-[#141418] px-4 py-2 text-xs font-medium text-zinc-200 hover:bg-zinc-800 transition-colors whitespace-nowrap shrink-0 disabled:opacity-50"
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${loadingGenres ? 'animate-spin' : ''}`} />
                  再取得
                </button>
              </div>
            </div>

            {loadingGenres ? (
              <div className="py-16 flex flex-col items-center justify-center gap-3 text-zinc-400">
                <Loader2 className="w-6 h-6 animate-spin text-rose-500" />
                <span className="text-sm">ジャンル一覧を取得中...</span>
              </div>
            ) : filteredGenres.length > 0 ? (
              <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-6 gap-2.5">
                {filteredGenres.map((genre) => {
                  const isSelected = selectedGenre?.slug === genre.slug;
                  return (
                    <button
                      key={genre.slug}
                      type="button"
                      onClick={() => void loadGenreVideos(genre, 1, genreSort)}
                      className={`flex items-center justify-between gap-2 rounded-lg border px-3.5 py-2.5 text-left transition-colors ${
                        isSelected
                          ? 'border-rose-500 bg-rose-600/15 text-white'
                          : 'border-zinc-800/90 bg-[#141418] text-zinc-300 hover:border-zinc-700 hover:text-white'
                      }`}
                    >
                      <span className="text-sm font-medium truncate">{genre.name}</span>
                      {genre.count && (
                        <span className="text-xs font-mono tabular-nums text-zinc-500 shrink-0">
                          {genre.count}
                        </span>
                      )}
                    </button>
                  );
                })}
              </div>
            ) : (
              <div className="rounded-xl border border-zinc-800/80 bg-[#141418] p-8 text-center space-y-3">
                <FolderSearch className="w-8 h-8 text-zinc-600 mx-auto" />
                <p className="text-sm text-zinc-300">
                  表示できるジャンルがありません。上の「再取得」または「URL・HTML抽出」から /ja/genres のHTMLを読み込めます。
                </p>
              </div>
            )}

            {/* Selected Genre Video Grid */}
            {selectedGenre && (
              <div className="space-y-5 pt-4 border-t border-zinc-800/80">
                <div className="flex flex-wrap items-center justify-between gap-4">
                  <div className="flex items-center gap-3">
                    <h2 className="text-lg font-semibold text-white">{selectedGenre.name}</h2>
                    <span className="text-xs text-zinc-500 font-mono">
                      Page {genrePagination.currentPage}
                    </span>
                  </div>

                  <div className="flex items-center gap-2">
                    <SlidersHorizontal className="w-4 h-4 text-zinc-500" />
                    <select
                      value={genreSort}
                      onChange={(e) => {
                        const nextSort = e.target.value;
                        setGenreSort(nextSort);
                        void loadGenreVideos(selectedGenre, 1, nextSort);
                      }}
                      className="rounded-lg border border-zinc-800 bg-[#141418] px-3 py-1.5 text-xs text-zinc-200 focus:outline-none focus-visible:ring-2 focus-visible:ring-rose-500"
                    >
                      {SORT_OPTIONS.map((opt) => (
                        <option key={opt.value} value={opt.value}>
                          {opt.label}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>

                {loadingGenreVideos ? (
                  <div className="py-16 flex flex-col items-center justify-center gap-3 text-zinc-400">
                    <Loader2 className="w-6 h-6 animate-spin text-rose-500" />
                    <span className="text-sm">動画リストを読み込み中...</span>
                  </div>
                ) : (
                  <>
                    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-5">
                      {genreVideos.map((video) => {
                        const queuedItem = downloadManager.queue.find(
                          (q) => q.slug === video.slug,
                        );
                        return (
                          <div key={video.slug} className="group space-y-2">
                            <button
                              type="button"
                              onClick={() => void openVideoForPlayback(video)}
                              className="w-full text-left space-y-2.5 focus:outline-none focus-visible:ring-2 focus-visible:ring-rose-500 rounded-lg"
                            >
                              <VideoThumbnail
                                src={video.thumbnail}
                                alt={video.title}
                                code={video.code}
                              />
                              <h3 className="px-0.5 text-sm font-medium text-zinc-200 group-hover:text-white line-clamp-2 leading-snug">
                                {video.title}
                              </h3>
                            </button>
                            <div className="flex items-center justify-between gap-2 px-0.5 text-xs font-mono tabular-nums">
                              <div className="flex items-center gap-1.5 text-zinc-400 min-w-0 truncate">
                                <span className="text-rose-400 font-medium">{video.code}</span>
                                {video.duration && (
                                  <>
                                    <span aria-hidden="true">·</span>
                                    <span>{video.duration}</span>
                                  </>
                                )}
                                {video.badge && (
                                  <>
                                    <span aria-hidden="true">·</span>
                                    <span>{video.badge}</span>
                                  </>
                                )}
                              </div>
                              <button
                                type="button"
                                disabled={Boolean(queuedItem)}
                                onClick={() => enqueueVideoCardDownload(video)}
                                className={`inline-flex items-center gap-1 font-sans text-[11px] font-medium whitespace-nowrap shrink-0 transition-colors ${
                                  queuedItem
                                    ? 'text-emerald-400 cursor-default'
                                    : 'text-zinc-400 hover:text-rose-400'
                                }`}
                              >
                                {queuedItem ? (
                                  <>
                                    <Check className="w-3 h-3" />
                                    {queuedItem.status === 'queued'
                                      ? '待機中'
                                      : `${queuedItem.totalSegments > 0 ? Math.round((queuedItem.completedSegments / queuedItem.totalSegments) * 100) : 0}%`}
                                  </>
                                ) : (
                                  <>
                                    <Download className="w-3 h-3" />
                                    MP4キュー
                                  </>
                                )}
                              </button>
                            </div>
                          </div>
                        );
                      })}
                    </div>

                    {/* Pagination */}
                    <div className="flex items-center justify-center gap-3 pt-4">
                      <button
                        type="button"
                        disabled={!genrePagination.hasPrev}
                        onClick={() =>
                          void loadGenreVideos(
                            selectedGenre,
                            Math.max(1, genrePagination.currentPage - 1),
                            genreSort,
                          )
                        }
                        className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-800 bg-[#141418] px-4 py-2 text-xs font-medium text-zinc-200 hover:bg-zinc-800 disabled:opacity-40 whitespace-nowrap shrink-0"
                      >
                        <ChevronLeft className="w-4 h-4" />
                        前へ
                      </button>
                      <span className="text-xs font-mono tabular-nums text-zinc-400">
                        {genrePagination.currentPage}
                        {genrePagination.totalPages ? ` / ${genrePagination.totalPages}` : ''}
                      </span>
                      <button
                        type="button"
                        disabled={!genrePagination.hasNext}
                        onClick={() =>
                          void loadGenreVideos(
                            selectedGenre,
                            genrePagination.currentPage + 1,
                            genreSort,
                          )
                        }
                        className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-800 bg-[#141418] px-4 py-2 text-xs font-medium text-zinc-200 hover:bg-zinc-800 disabled:opacity-40 whitespace-nowrap shrink-0"
                      >
                        次へ
                        <ChevronRight className="w-4 h-4" />
                      </button>
                    </div>
                  </>
                )}
              </div>
            )}
          </section>
        )}

        {/* SEARCH TAB */}
        {activeTab === 'search' && (
          <section className="space-y-8">
            <div className="space-y-4 border-b border-zinc-800/80 pb-6">
              <div className="space-y-1.5">
                <h1 className="text-2xl font-bold tracking-tight text-white">作品検索</h1>
                <p className="text-sm text-zinc-400">
                  品番（例: SSIS-001）、タイトル、女優名で njavtv.com を検索し、クリックでHLS再生します。
                </p>
              </div>

              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  void runSearch(searchInput, 1, searchSort);
                }}
                className="flex flex-wrap items-center gap-3"
              >
                <div className="relative flex-1 min-w-[260px]">
                  <Search className="w-4 h-4 text-zinc-500 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    type="text"
                    value={searchInput}
                    onChange={(e) => setSearchInput(e.target.value)}
                    placeholder="検索キーワード・品番・女優名を入力..."
                    className="w-full rounded-lg border border-zinc-800 bg-[#141418] pl-10 pr-4 py-2.5 text-sm text-zinc-100 placeholder:text-zinc-500 focus:outline-none focus-visible:ring-2 focus-visible:ring-rose-500"
                  />
                </div>

                <select
                  value={searchSort}
                  onChange={(e) => {
                    const next = e.target.value;
                    setSearchSort(next);
                    if (activeQuery) {
                      void runSearch(activeQuery, 1, next);
                    }
                  }}
                  className="rounded-lg border border-zinc-800 bg-[#141418] px-3.5 py-2.5 text-sm text-zinc-200 focus:outline-none focus-visible:ring-2 focus-visible:ring-rose-500"
                >
                  {SORT_OPTIONS.map((opt) => (
                    <option key={opt.value} value={opt.value}>
                      {opt.label}
                    </option>
                  ))}
                </select>

                <button
                  type="submit"
                  disabled={loadingSearch || !searchInput.trim()}
                  className="inline-flex items-center gap-2 rounded-lg bg-rose-600 px-5 py-2.5 text-sm font-semibold text-white hover:bg-rose-500 transition-colors disabled:opacity-50 whitespace-nowrap shrink-0"
                >
                  {loadingSearch ? (
                    <Loader2 className="w-4 h-4 animate-spin" />
                  ) : (
                    <Search className="w-4 h-4" />
                  )}
                  検索
                </button>
              </form>
            </div>

            {loadingSearch ? (
              <div className="py-16 flex flex-col items-center justify-center gap-3 text-zinc-400">
                <Loader2 className="w-6 h-6 animate-spin text-rose-500" />
                <span className="text-sm">「{activeQuery}」を検索中...</span>
              </div>
            ) : searchVideos.length > 0 ? (
              <div className="space-y-6">
                <div className="flex items-center justify-between text-xs text-zinc-400">
                  <span>
                    検索結果: <strong className="text-zinc-200">{activeQuery}</strong>
                  </span>
                  <span className="font-mono tabular-nums">{searchVideos.length} 件表示</span>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-5">
                  {searchVideos.map((video) => {
                    const queuedItem = downloadManager.queue.find(
                      (q) => q.slug === video.slug,
                    );
                    return (
                      <div key={video.slug} className="group space-y-2">
                        <button
                          type="button"
                          onClick={() => void openVideoForPlayback(video)}
                          className="w-full text-left space-y-2.5 focus:outline-none focus-visible:ring-2 focus-visible:ring-rose-500 rounded-lg"
                        >
                          <VideoThumbnail
                            src={video.thumbnail}
                            alt={video.title}
                            code={video.code}
                          />
                          <h3 className="px-0.5 text-sm font-medium text-zinc-200 group-hover:text-white line-clamp-2 leading-snug">
                            {video.title}
                          </h3>
                        </button>
                        <div className="flex items-center justify-between gap-2 px-0.5 text-xs font-mono tabular-nums">
                          <div className="flex items-center gap-1.5 text-zinc-400 min-w-0 truncate">
                            <span className="text-rose-400 font-medium">{video.code}</span>
                            {video.duration && (
                              <>
                                <span aria-hidden="true">·</span>
                                <span>{video.duration}</span>
                              </>
                            )}
                          </div>
                          <button
                            type="button"
                            disabled={Boolean(queuedItem)}
                            onClick={() => enqueueVideoCardDownload(video)}
                            className={`inline-flex items-center gap-1 font-sans text-[11px] font-medium whitespace-nowrap shrink-0 transition-colors ${
                              queuedItem
                                ? 'text-emerald-400 cursor-default'
                                : 'text-zinc-400 hover:text-rose-400'
                            }`}
                          >
                            {queuedItem ? (
                              <>
                                <Check className="w-3 h-3" />
                                {queuedItem.status === 'queued'
                                  ? '待機中'
                                  : `${queuedItem.totalSegments > 0 ? Math.round((queuedItem.completedSegments / queuedItem.totalSegments) * 100) : 0}%`}
                              </>
                            ) : (
                              <>
                                <Download className="w-3 h-3" />
                                MP4キュー
                              </>
                            )}
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>

                {(searchPagination.hasPrev || searchPagination.hasNext) && (
                  <div className="flex items-center justify-center gap-3 pt-4">
                    <button
                      type="button"
                      disabled={!searchPagination.hasPrev}
                      onClick={() =>
                        void runSearch(
                          activeQuery,
                          Math.max(1, searchPagination.currentPage - 1),
                          searchSort,
                        )
                      }
                      className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-800 bg-[#141418] px-4 py-2 text-xs font-medium text-zinc-200 hover:bg-zinc-800 disabled:opacity-40 whitespace-nowrap shrink-0"
                    >
                      <ChevronLeft className="w-4 h-4" />
                      前へ
                    </button>
                    <span className="text-xs font-mono tabular-nums text-zinc-400">
                      {searchPagination.currentPage}
                    </span>
                    <button
                      type="button"
                      disabled={!searchPagination.hasNext}
                      onClick={() =>
                        void runSearch(
                          activeQuery,
                          searchPagination.currentPage + 1,
                          searchSort,
                        )
                      }
                      className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-800 bg-[#141418] px-4 py-2 text-xs font-medium text-zinc-200 hover:bg-zinc-800 disabled:opacity-40 whitespace-nowrap shrink-0"
                    >
                      次へ
                      <ChevronRight className="w-4 h-4" />
                    </button>
                  </div>
                )}
              </div>
            ) : (
              <div className="rounded-xl border border-zinc-800/80 bg-[#141418] p-10 text-center space-y-2">
                <Search className="w-8 h-8 text-zinc-600 mx-auto" />
                <p className="text-sm text-zinc-300">
                  {activeQuery
                    ? `「${activeQuery}」に一致する動画が見つかりませんでした`
                    : '上の検索ボックスから作品を検索してください'}
                </p>
              </div>
            )}
          </section>
        )}

        {/* EXTRACT TAB */}
        {activeTab === 'extract' && (
          <section className="max-w-4xl space-y-6">
            <div className="space-y-1.5 border-b border-zinc-800/80 pb-6">
              <h1 className="text-2xl font-bold tracking-tight text-white">
                URL・HTMLソースから HLS 抽出
              </h1>
              <p className="text-sm text-zinc-400 leading-relaxed">
                動画ページURL、直接の <code className="font-mono text-zinc-200">.m3u8</code> URL、またはブラウザで開いたページの HTMLソース（<code className="font-mono text-zinc-200">eval(function(p,a,c,k,e,d)...)</code> を含む）を貼り付けてストリームやジャンル一覧を抽出できます。
              </p>
            </div>

            <form onSubmit={handleExtractSubmit} className="space-y-5">
              <div className="space-y-2">
                <label htmlFor="extract-url" className="block text-sm font-medium text-zinc-200">
                  対象URL（njavtv.com ページURL または .m3u8 URL）
                </label>
                <input
                  id="extract-url"
                  type="url"
                  value={extractUrlInput}
                  onChange={(e) => setExtractUrlInput(e.target.value)}
                  placeholder="https://njavtv.com/ja/... または https://surrit.com/.../playlist.m3u8"
                  className="w-full rounded-lg border border-zinc-800 bg-[#141418] px-4 py-2.5 text-sm font-mono text-zinc-100 placeholder:text-zinc-600 focus:outline-none focus-visible:ring-2 focus-visible:ring-rose-500"
                />
              </div>

              <div className="space-y-2">
                <label htmlFor="extract-html" className="block text-sm font-medium text-zinc-200">
                  HTMLソース / スクリプト貼り付け（Cloudflare通過後のブラウザソース用・任意）
                </label>
                <textarea
                  id="extract-html"
                  rows={9}
                  value={extractHtmlInput}
                  onChange={(e) => setExtractHtmlInput(e.target.value)}
                  placeholder="ブラウザで対象ページを開き「ページのソースを表示 (Ctrl+U)」した内容をそのまま貼り付けると、難読化された HLS (.m3u8) やジャンル・動画一覧を安全に解析・抽出します..."
                  className="w-full rounded-lg border border-zinc-800 bg-[#141418] p-4 text-xs font-mono text-zinc-200 placeholder:text-zinc-600 focus:outline-none focus-visible:ring-2 focus-visible:ring-rose-500"
                />
              </div>

              {extractNotice && (
                <div className="rounded-lg border border-zinc-700 bg-zinc-900 px-4 py-3 text-sm text-zinc-300">
                  {extractNotice}
                </div>
              )}

              <div className="flex flex-wrap items-center gap-3">
                <button
                  type="submit"
                  disabled={loadingExtract || (!extractUrlInput.trim() && !extractHtmlInput.trim())}
                  className="inline-flex items-center gap-2 rounded-lg bg-rose-600 px-5 py-2.5 text-sm font-semibold text-white hover:bg-rose-500 transition-colors disabled:opacity-50 whitespace-nowrap shrink-0"
                >
                  {loadingExtract ? (
                    <Loader2 className="w-4 h-4 animate-spin" />
                  ) : (
                    <Code2 className="w-4 h-4" />
                  )}
                  抽出して再生 / 表示
                </button>

                <button
                  type="button"
                  onClick={() => {
                    setExtractUrlInput('');
                    setExtractHtmlInput('');
                    setExtractNotice('');
                  }}
                  className="rounded-lg border border-zinc-800 bg-[#141418] px-4 py-2.5 text-sm font-medium text-zinc-300 hover:bg-zinc-800 transition-colors whitespace-nowrap shrink-0"
                >
                  クリア
                </button>
              </div>
            </form>
          </section>
        )}

        {/* PLAYER TAB */}
        {activeTab === 'player' && (
          <section className="space-y-8">
            {/* Quick Direct M3U8 Loader */}
            <form
              onSubmit={handleDirectM3u8Play}
              className="flex flex-wrap items-center gap-3 rounded-xl border border-zinc-800/80 bg-[#141418] p-3.5"
            >
              <input
                type="url"
                value={directM3u8Input}
                onChange={(e) => setDirectM3u8Input(e.target.value)}
                placeholder="抽出した .m3u8 URL を直接入力して再生 (例: https://surrit.com/.../playlist.m3u8)"
                className="flex-1 min-w-[260px] rounded-lg border border-zinc-800 bg-[#0A0A0C] px-3.5 py-2 text-xs font-mono text-zinc-100 placeholder:text-zinc-600 focus:outline-none focus-visible:ring-2 focus-visible:ring-rose-500"
              />
              <button
                type="submit"
                disabled={!directM3u8Input.trim()}
                className="inline-flex items-center gap-1.5 rounded-lg bg-rose-600 px-4 py-2 text-xs font-semibold text-white hover:bg-rose-500 transition-colors disabled:opacity-50 whitespace-nowrap shrink-0"
              >
                <Play className="w-3.5 h-3.5 fill-current" />
                ストリーム読込
              </button>
            </form>

            {loadingVideoDetail ? (
              <div className="aspect-video w-full rounded-xl border border-zinc-800/80 bg-[#111115] flex flex-col items-center justify-center gap-3 text-zinc-400">
                <Loader2 className="w-7 h-7 animate-spin text-rose-500" />
                <span className="text-sm">動画ページから HLS (.m3u8) を抽出中...</span>
              </div>
            ) : (
              <div className="grid grid-cols-1 lg:grid-cols-3 gap-8 items-start">
                {/* Main 16:9 Player Column */}
                <div className="lg:col-span-2 space-y-5">
                  <HlsPlayer
                    streams={activeVideo?.streams ?? []}
                    poster={activeVideo?.poster}
                    title={activeVideo?.title}
                    code={activeVideo?.code}
                    slug={activeVideo?.slug}
                    filenameBase={activeVideo?.code || activeVideo?.slug}
                    queue={downloadManager.queue}
                    readyFileForCurrent={
                      activeVideo
                        ? (() => {
                            const match = downloadManager.history.find(
                              (h) =>
                                h.status === 'completed' &&
                                ((activeVideo.slug && h.slug === activeVideo.slug) ||
                                  activeVideo.streams.some((s) => s.url === h.m3u8Url)) &&
                                Boolean(downloadManager.readyFiles[h.id]),
                            );
                            return match ? downloadManager.readyFiles[match.id] : null;
                          })()
                        : null
                    }
                    onEnqueueDownload={(input) => {
                      downloadManager.enqueueDownload(input);
                    }}
                    onCancelDownload={downloadManager.cancelDownload}
                    onOpenDownloadsTab={() => setActiveTab('downloads')}
                  />

                  {activeVideo && (
                    <div className="space-y-3 pt-2">
                      <div className="flex flex-wrap items-center gap-2 text-xs text-zinc-400 font-mono tabular-nums">
                        <span className="text-rose-400 font-semibold">{activeVideo.code}</span>
                        {activeVideo.releaseDate && (
                          <>
                            <span aria-hidden="true">·</span>
                            <span>{activeVideo.releaseDate}</span>
                          </>
                        )}
                        {activeVideo.duration && (
                          <>
                            <span aria-hidden="true">·</span>
                            <span>{activeVideo.duration}</span>
                          </>
                        )}
                        {activeVideo.maker && (
                          <>
                            <span aria-hidden="true">·</span>
                            <span>{activeVideo.maker}</span>
                          </>
                        )}
                      </div>

                      <h1 className="text-xl font-bold tracking-tight text-white leading-snug">
                        {activeVideo.title}
                      </h1>

                      {activeVideo.description && (
                        <p className="text-sm text-zinc-400 leading-relaxed">
                          {activeVideo.description}
                        </p>
                      )}
                    </div>
                  )}
                </div>

                {/* Right Metadata & Extracted Streams Panel */}
                <aside className="space-y-6 rounded-xl border border-zinc-800/80 bg-[#141418] p-5">
                  <div className="space-y-3">
                    <h2 className="text-sm font-semibold text-white">抽出された HLS ストリーム</h2>
                    {activeVideo && activeVideo.streams.length > 0 ? (
                      <div className="divide-y divide-zinc-800/80">
                        {activeVideo.streams.map((s) => {
                          const queuedStream = downloadManager.queue.find(
                            (q) => q.m3u8Url === s.url,
                          );
                          return (
                            <div key={s.url} className="py-2.5 space-y-1.5">
                              <div className="flex items-center justify-between gap-2 text-xs">
                                <span className="font-medium text-zinc-200">{s.label}</span>
                                <button
                                  type="button"
                                  disabled={Boolean(queuedStream)}
                                  onClick={() =>
                                    downloadManager.enqueueDownload({
                                      title: activeVideo.title,
                                      code: activeVideo.code,
                                      slug: activeVideo.slug,
                                      thumbnail: activeVideo.poster,
                                      m3u8Url: s.url,
                                      qualityLabel: s.label || s.quality,
                                      filenameBase: `${activeVideo.code || 'video'}_${s.quality}`,
                                    })
                                  }
                                  className={`inline-flex items-center gap-1 font-medium whitespace-nowrap shrink-0 transition-colors ${
                                    queuedStream
                                      ? 'text-emerald-400 cursor-default'
                                      : 'text-rose-400 hover:text-rose-300'
                                  }`}
                                >
                                  {queuedStream ? (
                                    <>
                                      <Check className="w-3 h-3" />
                                      キュー済み
                                    </>
                                  ) : (
                                    <>
                                      <Download className="w-3 h-3" />
                                      MP4キュー
                                    </>
                                  )}
                                </button>
                              </div>
                              <p className="text-[11px] font-mono text-zinc-400 break-all">
                                {s.url}
                              </p>
                            </div>
                          );
                        })}
                      </div>
                    ) : (
                      <p className="text-xs text-zinc-500">
                        {activeVideo
                          ? 'このページからは .m3u8 URL を検出できませんでした。HTMLソース抽出をお試しください。'
                          : '動画を選択すると抽出された .m3u8 一覧が表示されます。'}
                      </p>
                    )}
                  </div>

                  {activeVideo && activeVideo.actresses.length > 0 && (
                    <div className="border-t border-zinc-800/80 pt-4 space-y-2">
                      <h3 className="text-xs font-semibold text-zinc-400">出演</h3>
                      <div className="flex flex-wrap gap-2">
                        {activeVideo.actresses.map((name) => (
                          <button
                            key={name}
                            type="button"
                            onClick={() => {
                              setSearchInput(name);
                              setActiveTab('search');
                              void runSearch(name, 1, searchSort);
                            }}
                            className="text-xs text-zinc-200 hover:text-rose-400 underline underline-offset-4 transition-colors"
                          >
                            {name}
                          </button>
                        ))}
                      </div>
                    </div>
                  )}

                  {activeVideo && activeVideo.genres.length > 0 && (
                    <div className="border-t border-zinc-800/80 pt-4 space-y-2">
                      <h3 className="text-xs font-semibold text-zinc-400">ジャンル</h3>
                      <div className="flex flex-wrap gap-2">
                        {activeVideo.genres.map((g) => (
                          <button
                            key={g.slug}
                            type="button"
                            onClick={() => {
                              setActiveTab('genres');
                              void loadGenreVideos(g, 1, genreSort);
                            }}
                            className="rounded-md border border-zinc-800 bg-[#0A0A0C] px-2.5 py-1 text-xs text-zinc-300 hover:border-rose-500/60 hover:text-white transition-colors"
                          >
                            {g.name}
                          </button>
                        ))}
                      </div>
                    </div>
                  )}
                </aside>
              </div>
            )}
          </section>
        )}

        {/* DOWNLOADS TAB */}
        {activeTab === 'downloads' && (
          <DownloadsView
            queue={downloadManager.queue}
            history={downloadManager.history}
            readyFiles={downloadManager.readyFiles}
            onCancel={downloadManager.cancelDownload}
            onRetry={downloadManager.retryHistoryItem}
            onPlayHistory={handlePlayHistoryItem}
            onRemoveHistory={downloadManager.removeHistoryItem}
            onClearHistory={downloadManager.clearHistory}
          />
        )}

        {/* SETTINGS TAB */}
        {activeTab === 'settings' && (
          <section className="max-w-2xl space-y-6">
            <div className="space-y-1.5 border-b border-zinc-800/80 pb-6">
              <h1 className="text-2xl font-bold tracking-tight text-white">接続設定</h1>
              <p className="text-sm text-zinc-400 leading-relaxed">
                njavtv.com 側の Cloudflare Managed Challenge を通過するために、外部公開済みの FlareSolverr エンドポイントや User-Agent を指定できます。
              </p>
            </div>

            <div className="rounded-xl border border-zinc-800/80 bg-[#141418] p-5 space-y-4">
              <div className="flex items-center justify-between text-sm">
                <span className="text-zinc-300">サーバー環境変数 FLARESOLVERR_URL</span>
                <span className="font-mono text-xs text-zinc-400">
                  {serverHasSolver ? '設定済み' : '未設定'}
                </span>
              </div>

              <div className="space-y-2">
                <label htmlFor="flaresolverr-url" className="block text-sm font-medium text-zinc-200">
                  FlareSolverr API URL（公開 HTTPS トンネルURL）
                </label>
                <input
                  id="flaresolverr-url"
                  type="url"
                  value={config.flareSolverrUrl}
                  onChange={(e) =>
                    setConfig((prev) => ({ ...prev, flareSolverrUrl: e.target.value }))
                  }
                  placeholder="https://your-flaresolverr-tunnel.example.com/v1"
                  className="w-full rounded-lg border border-zinc-800 bg-[#0A0A0C] px-4 py-2.5 text-sm font-mono text-zinc-100 placeholder:text-zinc-600 focus:outline-none focus-visible:ring-2 focus-visible:ring-rose-500"
                />
                <p className="text-xs text-zinc-500 leading-relaxed">
                  ローカル環境で実行する場合は <code className="font-mono text-zinc-300">.env</code> に <code className="font-mono text-zinc-300">FLARESOLVERR_URL=http://localhost:8191/v1</code> を設定して起動できます。
                </p>
              </div>

              <div className="space-y-2">
                <label htmlFor="custom-ua" className="block text-sm font-medium text-zinc-200">
                  User-Agent 上書き（任意）
                </label>
                <input
                  id="custom-ua"
                  type="text"
                  value={config.userAgent}
                  onChange={(e) =>
                    setConfig((prev) => ({ ...prev, userAgent: e.target.value }))
                  }
                  placeholder="Mozilla/5.0 (Windows NT 10.0; Win64; x64)..."
                  className="w-full rounded-lg border border-zinc-800 bg-[#0A0A0C] px-4 py-2.5 text-xs font-mono text-zinc-100 placeholder:text-zinc-600 focus:outline-none focus-visible:ring-2 focus-visible:ring-rose-500"
                />
              </div>

              <div className="pt-2 flex items-center gap-3">
                <button
                  type="button"
                  onClick={() => {
                    setActiveTab('genres');
                    void loadGenres();
                  }}
                  className="rounded-lg bg-rose-600 px-4 py-2 text-xs font-semibold text-white hover:bg-rose-500 transition-colors whitespace-nowrap shrink-0"
                >
                  設定を適用してジャンルを再取得
                </button>
                <button
                  type="button"
                  onClick={() => setConfig({ flareSolverrUrl: '', userAgent: '' })}
                  className="rounded-lg border border-zinc-700 bg-zinc-900 px-4 py-2 text-xs font-medium text-zinc-300 hover:text-white transition-colors whitespace-nowrap shrink-0"
                >
                  リセット
                </button>
              </div>
            </div>
          </section>
        )}
      </main>

      {/* Background Download Mini Dock (visible across all other tabs) */}
      {activeTab !== 'downloads' &&
        (downloadManager.activeItem ||
          (downloadManager.latestReadyHistoryItem && downloadManager.latestReadyFile)) && (
          <div className="sticky bottom-3 z-30 mx-auto w-full max-w-[1440px] px-4 md:px-6 pointer-events-none">
            <div className="pointer-events-auto ml-auto max-w-xl rounded-xl border border-zinc-800 bg-[#141418]/95 backdrop-blur-md p-3.5 shadow-2xl space-y-2">
              {downloadManager.activeItem ? (
                <>
                  <div className="flex items-center justify-between gap-3 text-xs">
                    <div className="flex items-center gap-2 min-w-0">
                      <Loader2 className="w-3.5 h-3.5 animate-spin text-rose-500 shrink-0" />
                      <span className="font-mono text-rose-400 font-semibold shrink-0">
                        {downloadManager.activeItem.code}
                      </span>
                      <span className="text-zinc-200 truncate">
                        {downloadManager.activeItem.title}
                      </span>
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      <button
                        type="button"
                        onClick={() => setActiveTab('downloads')}
                        className="inline-flex items-center gap-1 rounded-md border border-zinc-700 bg-zinc-900 px-2.5 py-1 text-[11px] font-medium text-zinc-200 hover:bg-zinc-800 transition-colors whitespace-nowrap"
                      >
                        <ListChecks className="w-3 h-3 text-rose-400" />
                        キュー ({downloadManager.queue.length})
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          downloadManager.cancelDownload(downloadManager.activeItem!.id)
                        }
                        aria-label="ダウンロードをキャンセル"
                        className="rounded-md border border-zinc-700 bg-zinc-900 p-1 text-zinc-400 hover:text-white hover:bg-zinc-800 transition-colors"
                      >
                        <X className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                  <div className="flex items-center justify-between gap-2 text-[11px] font-mono tabular-nums text-zinc-400">
                    <span>
                      {downloadManager.activeItem.status === 'resolving' ||
                      downloadManager.activeItem.status === 'preparing'
                        ? '準備中...'
                        : downloadManager.activeItem.status === 'finalizing'
                          ? 'MP4生成中...'
                          : `${downloadManager.activeItem.completedSegments}/${downloadManager.activeItem.totalSegments} (${
                              downloadManager.activeItem.totalSegments > 0
                                ? Math.round(
                                    (downloadManager.activeItem.completedSegments /
                                      downloadManager.activeItem.totalSegments) *
                                      100,
                                  )
                                : 0
                            }%)`}
                    </span>
                    <span>
                      {(downloadManager.activeItem.downloadedBytes / (1024 * 1024)).toFixed(1)} MB
                      {downloadManager.activeItem.bytesPerSec > 0 &&
                        ` • ${(downloadManager.activeItem.bytesPerSec / (1024 * 1024)).toFixed(1)} MB/s`}
                    </span>
                  </div>
                  <div className="h-1 w-full overflow-hidden rounded-full bg-zinc-800">
                    <div
                      className="h-full bg-rose-600 transition-all duration-150"
                      style={{
                        width: `${
                          downloadManager.activeItem.totalSegments > 0
                            ? Math.max(
                                4,
                                Math.round(
                                  (downloadManager.activeItem.completedSegments /
                                    downloadManager.activeItem.totalSegments) *
                                    100,
                                ),
                              )
                            : 6
                        }%`,
                      }}
                    />
                  </div>
                </>
              ) : (
                downloadManager.latestReadyHistoryItem &&
                downloadManager.latestReadyFile && (
                  <div className="flex flex-wrap items-center justify-between gap-2.5 text-xs">
                    <div className="min-w-0 flex-1">
                      <span className="text-emerald-300 font-medium">MP4完了: </span>
                      <span className="text-zinc-200 font-mono truncate">
                        {downloadManager.latestReadyFile.filename}
                      </span>
                    </div>
                    <div className="flex flex-wrap items-center gap-2 shrink-0">
                      <a
                        href={downloadManager.latestReadyFile.fileUrl}
                        download={downloadManager.latestReadyFile.filename}
                        className="inline-flex items-center gap-1 rounded-md bg-emerald-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-emerald-500 transition-colors whitespace-nowrap"
                      >
                        <Download className="w-3.5 h-3.5" />
                        保存
                      </a>
                      <a
                        href={downloadManager.latestReadyFile.fileUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1 rounded-md border border-emerald-500/40 bg-emerald-950/30 px-2.5 py-1.5 text-xs font-medium text-emerald-200 hover:bg-emerald-900/40 transition-colors whitespace-nowrap"
                      >
                        <ExternalLink className="w-3 h-3" />
                        別タブ保存
                      </a>
                      <button
                        type="button"
                        onClick={() => setActiveTab('downloads')}
                        className="rounded-md border border-zinc-700 bg-zinc-900 px-2.5 py-1.5 text-xs text-zinc-200 hover:bg-zinc-800 transition-colors whitespace-nowrap"
                      >
                        履歴
                      </button>
                      <button
                        type="button"
                        onClick={downloadManager.dismissLatestReady}
                        aria-label="閉じる"
                        className="rounded-md p-1 text-zinc-400 hover:text-white transition-colors"
                      >
                        <X className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                )
              )}
            </div>
          </div>
        )}
    </div>
  );
}
