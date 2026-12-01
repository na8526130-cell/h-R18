import {
  ArrowLeft,
  BookOpen,
  BookOpenText,
  Check,
  ChevronLeft,
  ChevronRight,
  Download,
  Film,
  FolderSearch,
  ImageIcon,
  Loader2,
  RefreshCw,
  Search,
  SlidersHorizontal,
} from 'lucide-react';
import { useEffect, useState } from 'react';
import type { FormEvent } from 'react';
import type {
  DownloadQueueItem,
  GenreItem,
  MangaCardItem,
  NovelCardItem,
  PaginationInfo,
  SiteId,
  VideoCardItem,
} from '../types';
import { buildApiUrl } from '../utils/apiBase';

const SAFE_BASE64_IMAGE_RE =
  /^data:image\/(jpeg|jpg|png|webp|gif|avif);base64,[A-Za-z0-9+/=]+$/i;

function resolveThumbnailSrc(src: string, apiBaseUrl: string): string {
  if (!src) return '';
  if (SAFE_BASE64_IMAGE_RE.test(src)) return src;
  if (src.startsWith('https://') || src.startsWith('http://')) {
    return buildApiUrl(`/api/image-proxy?url=${encodeURIComponent(src)}`, apiBaseUrl);
  }
  return '';
}

function MediaThumbnail({
  src,
  alt,
  code,
  portrait = false,
  apiBaseUrl,
}: {
  src: string;
  alt: string;
  code: string;
  portrait?: boolean;
  apiBaseUrl: string;
}) {
  const [failed, setFailed] = useState(false);
  const resolvedSrc = resolveThumbnailSrc(src, apiBaseUrl);

  if (!resolvedSrc || failed) {
    return (
      <div
        className={`${
          portrait ? 'aspect-[3/4]' : 'aspect-video'
        } w-full rounded-lg bg-[#16161C] border border-zinc-800/80 flex flex-col items-center justify-center p-4 text-center`}
      >
        {portrait ? (
          <BookOpen className="w-7 h-7 text-zinc-600 mb-2" />
        ) : (
          <Film className="w-7 h-7 text-zinc-600 mb-2" />
        )}
        <span className="text-xs font-mono text-zinc-400">{code}</span>
      </div>
    );
  }

  return (
    <div
      className={`${
        portrait ? 'aspect-[3/4]' : 'aspect-video'
      } w-full overflow-hidden rounded-lg bg-[#121216] border border-zinc-800/80`}
    >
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

const NJAV_SORT_OPTIONS = [
  { value: '', label: '標準 / 新着' },
  { value: 'released_at', label: '配信日順' },
  { value: 'today_views', label: '今日の人気' },
  { value: 'weekly_views', label: '週間人気' },
  { value: 'monthly_views', label: '月間人気' },
  { value: 'saved', label: 'お気に入り数' },
];

const PORNHUB_SORT_OPTIONS = [
  { value: '', label: 'おすすめ / トップ' },
  { value: 'ht', label: '人気上昇' },
  { value: 'mv', label: '再生数順' },
  { value: 'tr', label: '高評価' },
  { value: 'cm', label: '最新' },
];

const TWRANK_PERIODS = [
  { value: 'daily', label: '日間ランキング' },
  { value: 'weekly', label: '週間ランキング' },
  { value: 'monthly', label: '月間ランキング' },
  { value: 'new', label: '新着動画' },
];

const MOMONGA_CATEGORIES = [
  { value: 'chin', label: '作家: chin' },
  { value: 'fanzine', label: '同人誌' },
  { value: 'magazine', label: '商業誌' },
  { value: 'trend', label: '急上昇' },
  { value: 'popularity', label: '人気' },
  { value: 'rated', label: '高評価' },
];

const HITOMI_CATEGORIES = [
  { value: 'index', label: '新着 (日本語)' },
  { value: 'popular_today', label: '今日人気' },
  { value: 'popular_week', label: '週間人気' },
  { value: 'popular_month', label: '月間人気' },
  { value: 'doujinshi', label: '同人誌' },
  { value: 'manga', label: '商業漫画' },
  { value: 'artistcg', label: 'CG集' },
];

const NUKIBOOKS_CATEGORIES = [
  { value: '', label: 'ホーム' },
  { value: '4', label: 'エロ漫画' },
  { value: '2', label: '同人誌' },
  { value: '1', label: 'アーティストCG' },
  { value: 'trend', label: 'トレンドTOP100' },
  { value: 'rank', label: '人気TOP100' },
];

const NUKIBOOKS_SORTS = [
  { value: '', label: '新着順' },
  { value: 'popular', label: '人気順' },
];

const PASHALISM_CATEGORIES = [
  { value: '', label: '新着' },
  { value: 'oppai', label: 'おっぱい' },
  { value: 'manko', label: 'まんこ' },
  { value: 'sirigazou', label: 'お尻' },
  { value: 'hutomomo', label: '太もも' },
  { value: 'tousatsugazou/munechira', label: '胸チラ' },
  { value: 'tousatsugazou/panchira', label: 'パンチラ' },
  { value: 'cosplay', label: 'コスプレ' },
];

const EROPURU_GENRES = [
  { path: '/', label: 'オススメ特集' },
  { path: '/janru/mature.html', label: '熟女' },
  { path: '/janru/boobs.html', label: '巨乳' },
  { path: '/janru/creampie.html', label: '中出し' },
  { path: '/janru/housewife.html', label: '人妻' },
  { path: '/janru/amateur.html', label: '素人' },
  { path: '/janru/lolita.html', label: '美少女' },
  { path: '/janru/jk.html', label: 'JK' },
  { path: '/janru/fetish.html', label: 'フェチ' },
  { path: '/janru/slender.html', label: 'スレンダー' },
  { path: '/janru/fellatio.html', label: 'フェラ' },
  { path: '/janru/sm.html', label: 'SM' },
];

const EROPURU_SORTS = [
  { value: '', label: 'おすすめ新着' },
  { value: '2', label: '月間ランキング' },
  { value: '3', label: '年間ランキング' },
  { value: '4', label: '全期間ランキング' },
];

const HKEN_MODES = [
  { value: 'new', label: '新着・TOP' },
  { value: 'ranking', label: '人気ランキング' },
  { value: 'yesterday', label: '昨日ランキング' },
];

const MINH_CATEGORIES = [
  { value: '', label: 'すべて' },
  { value: 'hitoduma', label: '人妻・熟女' },
  { value: 'hurin', label: '不倫・浮気' },
  { value: 'chikan', label: '痴漢・露出' },
  { value: 'jk', label: '学生・JK' },
  { value: 'lewd', label: '淫乱・ハード' },
];

const SITE_TABS: Array<{ id: SiteId; label: string }> = [
  { id: 'missav', label: 'MissAV' },
  { id: 'xvideos', label: 'XVideos' },
  { id: 'jable', label: 'Jable.tv' },
  { id: 'xszav', label: 'XSZ-AV' },
  { id: 'twrank', label: 'Twrank' },
  { id: 'momonga', label: 'momon-ga' },
  { id: 'hitomi', label: 'Hitomi.la' },
  { id: 'nukibooks', label: 'NukiBooks' },
  { id: 'pashalism', label: 'ぱしゃりずむ' },
  { id: 'eropuru', label: 'エロプル' },
  { id: 'nijigazo', label: '虹画像' },
  { id: 'hken', label: 'エチケン' },
  { id: 'minh', label: 'min-h' },
  { id: 'pornhub', label: 'Pornhub' },
  { id: 'njavtv', label: 'njavtv' },
];

interface SiteBrowserViewProps {
  activeSite: SiteId;
  onSelectSite: (site: SiteId) => void;
  apiBaseUrl: string;
  // Shared
  queue: DownloadQueueItem[];
  onPlayVideo: (site: SiteId, video: VideoCardItem) => void;
  onEnqueueVideo: (site: SiteId, video: VideoCardItem) => void;
  // MissAV
  missavGenres: GenreItem[];
  missavSelectedGenre: GenreItem | null;
  missavVideos: VideoCardItem[];
  missavPagination: PaginationInfo;
  missavSort: string;
  missavQuery: string;
  loadingMissav: boolean;
  onLoadMissav: (opts: {
    mode?: 'genres' | 'genre' | 'search';
    genre?: GenreItem | null;
    q?: string;
    page?: number;
    sort?: string;
  }) => void;
  // njavtv
  njavGenres: GenreItem[];
  njavSelectedGenre: GenreItem | null;
  njavVideos: VideoCardItem[];
  njavPagination: PaginationInfo;
  njavSort: string;
  njavQuery: string;
  loadingNjavGenres: boolean;
  loadingNjavVideos: boolean;
  onRefreshNjavGenres: () => void;
  onLoadNjavGenreVideos: (genre: GenreItem, page?: number, sort?: string) => void;
  onSearchNjav: (q: string, page?: number, sort?: string) => void;
  // Twrank
  twrankPeriod: string;
  twrankVideos: VideoCardItem[];
  twrankPagination: PaginationInfo;
  loadingTwrank: boolean;
  onLoadTwrank: (period: string, page?: number) => void;
  // Pornhub
  pornhubSort: string;
  pornhubQuery: string;
  pornhubVideos: VideoCardItem[];
  pornhubPagination: PaginationInfo;
  loadingPornhub: boolean;
  onLoadPornhub: (opts: { q?: string; sort?: string; page?: number }) => void;
  // momon-ga
  momongaCategory: string;
  momongaQuery: string;
  momongaItems: MangaCardItem[];
  momongaPagination: PaginationInfo;
  loadingMomonga: boolean;
  onLoadMomonga: (opts: { category?: string; q?: string; page?: number }) => void;
  // hitomi
  hitomiCategory: string;
  hitomiQuery: string;
  hitomiItems: MangaCardItem[];
  hitomiPagination: PaginationInfo;
  loadingHitomi: boolean;
  onLoadHitomi: (opts: { category?: string; q?: string; page?: number }) => void;
  // nukibooks
  nukibooksCategory: string;
  nukibooksType: string;
  nukibooksQuery: string;
  nukibooksItems: MangaCardItem[];
  nukibooksPagination: PaginationInfo;
  loadingNukibooks: boolean;
  onLoadNukibooks: (opts: {
    category?: string;
    type?: string;
    q?: string;
    page?: number;
  }) => void;
  // pashalism
  pashalismCategory: string;
  pashalismQuery: string;
  pashalismItems: MangaCardItem[];
  pashalismPagination: PaginationInfo;
  loadingPashalism: boolean;
  onLoadPashalism: (opts: { category?: string; q?: string; page?: number }) => void;
  // eropuru
  eropuruPath: string;
  eropuruTitle: string;
  eropuruSort: string;
  eropuruCollections: MangaCardItem[];
  eropuruItems: MangaCardItem[];
  eropuruPagination: PaginationInfo;
  loadingEropuru: boolean;
  onLoadEropuru: (opts: { path?: string; p?: number; s?: string }) => void;
  // Shared Base64 gallery opener
  onOpenGallery: (
    site: 'momonga' | 'hitomi' | 'nukibooks' | 'pashalism' | 'eropuru',
    item: MangaCardItem,
  ) => void;
  // xvideos
  xvideosQuery: string;
  xvideosVideos: VideoCardItem[];
  xvideosPagination: PaginationInfo;
  loadingXvideos: boolean;
  onLoadXvideos: (opts: { q?: string; page?: number }) => void;
  // jable
  jableQuery: string;
  jableVideos: VideoCardItem[];
  jablePagination: PaginationInfo;
  loadingJable: boolean;
  onLoadJable: (opts: { q?: string; page?: number }) => void;
  // xszav
  xszavQuery: string;
  xszavVideos: VideoCardItem[];
  xszavPagination: PaginationInfo;
  loadingXszav: boolean;
  onLoadXszav: (opts: { q?: string; page?: number }) => void;
  // nijigazo
  nijigazoQuery: string;
  nijigazoItems: MangaCardItem[];
  nijigazoPagination: PaginationInfo;
  loadingNijigazo: boolean;
  onLoadNijigazo: (opts: { q?: string; page?: number }) => void;
  onOpenNijigazo: (item: MangaCardItem) => void;
  // hken
  hkenMode: string;
  hkenQuery: string;
  hkenItems: NovelCardItem[];
  hkenPagination: PaginationInfo;
  loadingHken: boolean;
  onLoadHken: (opts: { mode?: string; q?: string; page?: number }) => void;
  // minh
  minhCategory: string;
  minhQuery: string;
  minhItems: NovelCardItem[];
  minhPagination: PaginationInfo;
  loadingMinh: boolean;
  onLoadMinh: (opts: { category?: string; q?: string; page?: number }) => void;
  // Shared Novel opener
  onOpenNovel: (site: 'hken' | 'minh', item: NovelCardItem) => void;
}

export function SiteBrowserView({
  activeSite,
  onSelectSite,
  apiBaseUrl,
  queue,
  onPlayVideo,
  onEnqueueVideo,
  missavGenres,
  missavSelectedGenre,
  missavVideos,
  missavPagination,
  missavSort,
  missavQuery,
  loadingMissav,
  onLoadMissav,
  njavGenres,
  njavSelectedGenre,
  njavVideos,
  njavPagination,
  njavSort,
  njavQuery,
  loadingNjavGenres,
  loadingNjavVideos,
  onRefreshNjavGenres,
  onLoadNjavGenreVideos,
  onSearchNjav,
  twrankPeriod,
  twrankVideos,
  twrankPagination,
  loadingTwrank,
  onLoadTwrank,
  pornhubSort,
  pornhubQuery,
  pornhubVideos,
  pornhubPagination,
  loadingPornhub,
  onLoadPornhub,
  momongaCategory,
  momongaQuery,
  momongaItems,
  momongaPagination,
  loadingMomonga,
  onLoadMomonga,
  hitomiCategory,
  hitomiQuery,
  hitomiItems,
  hitomiPagination,
  loadingHitomi,
  onLoadHitomi,
  nukibooksCategory,
  nukibooksType,
  nukibooksQuery,
  nukibooksItems,
  nukibooksPagination,
  loadingNukibooks,
  onLoadNukibooks,
  pashalismCategory,
  pashalismQuery,
  pashalismItems,
  pashalismPagination,
  loadingPashalism,
  onLoadPashalism,
  eropuruPath,
  eropuruTitle,
  eropuruSort,
  eropuruCollections,
  eropuruItems,
  eropuruPagination,
  loadingEropuru,
  onLoadEropuru,
  onOpenGallery,
  xvideosQuery,
  xvideosVideos,
  xvideosPagination,
  loadingXvideos,
  onLoadXvideos,
  jableQuery,
  jableVideos,
  jablePagination,
  loadingJable,
  onLoadJable,
  xszavQuery,
  xszavVideos,
  xszavPagination,
  loadingXszav,
  onLoadXszav,
  nijigazoQuery,
  nijigazoItems,
  nijigazoPagination,
  loadingNijigazo,
  onLoadNijigazo,
  onOpenNijigazo,
  hkenMode,
  hkenQuery,
  hkenItems,
  hkenPagination,
  loadingHken,
  onLoadHken,
  minhCategory,
  minhQuery,
  minhItems,
  minhPagination,
  loadingMinh,
  onLoadMinh,
  onOpenNovel,
}: SiteBrowserViewProps) {
  const [genreFilter, setGenreFilter] = useState('');
  const [searchDraft, setSearchDraft] = useState('');

  useEffect(() => {
    if (activeSite === 'missav') setSearchDraft(missavQuery);
    else if (activeSite === 'njavtv') setSearchDraft(njavQuery);
    else if (activeSite === 'xvideos') setSearchDraft(xvideosQuery);
    else if (activeSite === 'jable') setSearchDraft(jableQuery);
    else if (activeSite === 'xszav') setSearchDraft(xszavQuery);
    else if (activeSite === 'pornhub') setSearchDraft(pornhubQuery);
    else if (activeSite === 'momonga') setSearchDraft(momongaQuery);
    else if (activeSite === 'hitomi') setSearchDraft(hitomiQuery);
    else if (activeSite === 'nukibooks') setSearchDraft(nukibooksQuery);
    else if (activeSite === 'pashalism') setSearchDraft(pashalismQuery);
    else if (activeSite === 'nijigazo') setSearchDraft(nijigazoQuery);
    else if (activeSite === 'hken') setSearchDraft(hkenQuery);
    else if (activeSite === 'minh') setSearchDraft(minhQuery);
    else setSearchDraft('');
  }, [
    activeSite,
    missavQuery,
    njavQuery,
    xvideosQuery,
    jableQuery,
    xszavQuery,
    pornhubQuery,
    momongaQuery,
    hitomiQuery,
    nukibooksQuery,
    pashalismQuery,
    nijigazoQuery,
    hkenQuery,
    minhQuery,
  ]);

  const handleSearchSubmit = (e: FormEvent) => {
    e.preventDefault();
    const q = searchDraft.trim();
    if (activeSite === 'missav') {
      if (q) onLoadMissav({ mode: 'search', q, page: 1, sort: missavSort });
      else onLoadMissav({ mode: 'genres', page: 2, sort: missavSort });
    } else if (activeSite === 'njavtv') {
      onSearchNjav(q, 1, njavSort);
    } else if (activeSite === 'xvideos') {
      onLoadXvideos({ q, page: 1 });
    } else if (activeSite === 'jable') {
      onLoadJable({ q, page: 1 });
    } else if (activeSite === 'xszav') {
      onLoadXszav({ q, page: 1 });
    } else if (activeSite === 'pornhub') {
      onLoadPornhub({ q, sort: pornhubSort, page: 1 });
    } else if (activeSite === 'momonga') {
      onLoadMomonga({ category: momongaCategory, q, page: 1 });
    } else if (activeSite === 'hitomi') {
      onLoadHitomi({ category: hitomiCategory, q, page: 1 });
    } else if (activeSite === 'nukibooks') {
      onLoadNukibooks({ category: nukibooksCategory, type: nukibooksType, q, page: 1 });
    } else if (activeSite === 'pashalism') {
      onLoadPashalism({ category: pashalismCategory, q, page: 1 });
    } else if (activeSite === 'nijigazo') {
      onLoadNijigazo({ q, page: 1 });
    } else if (activeSite === 'hken') {
      onLoadHken({ mode: hkenMode, q, page: 1 });
    } else if (activeSite === 'minh') {
      onLoadMinh({ category: minhCategory, q, page: 1 });
    }
  };

  const renderPagination = (pagination: PaginationInfo, onPageChange: (nextPage: number) => void) => {
    if (!pagination.hasPrev && !pagination.hasNext) return null;
    return (
      <div className="flex items-center justify-center gap-3 pt-2">
        <button
          type="button"
          disabled={!pagination.hasPrev}
          onClick={() => onPageChange(Math.max(1, pagination.currentPage - 1))}
          className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-800 bg-[#111520] px-4 py-2 text-xs font-medium text-zinc-200 hover:bg-zinc-800 disabled:opacity-40 whitespace-nowrap shrink-0"
        >
          <ChevronLeft className="w-4 h-4" />
          前へ
        </button>
        <span className="text-xs font-mono tabular-nums text-zinc-400">
          {pagination.currentPage}
          {pagination.totalPages ? ` / ${pagination.totalPages}` : ''}
        </span>
        <button
          type="button"
          disabled={!pagination.hasNext}
          onClick={() => onPageChange(pagination.currentPage + 1)}
          className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-800 bg-[#111520] px-4 py-2 text-xs font-medium text-zinc-200 hover:bg-zinc-800 disabled:opacity-40 whitespace-nowrap shrink-0"
        >
          次へ
          <ChevronRight className="w-4 h-4" />
        </button>
      </div>
    );
  };

  const renderVideoGrid = (
    site: SiteId,
    videos: VideoCardItem[],
    loading: boolean,
    pagination: PaginationInfo,
    onPageChange: (nextPage: number) => void,
    emptyText: string,
  ) => {
    if (loading) {
      return (
        <div className="py-16 flex flex-col items-center justify-center gap-3 text-zinc-400">
          <Loader2 className="w-6 h-6 animate-spin text-rose-500" />
          <span className="text-sm">動画リストを取得中...</span>
        </div>
      );
    }
    if (videos.length === 0) {
      return (
        <div className="rounded-xl border border-zinc-800/80 bg-[#111520] p-10 text-center space-y-2">
          <FolderSearch className="w-8 h-8 text-zinc-600 mx-auto" />
          <p className="text-sm text-zinc-300">{emptyText}</p>
        </div>
      );
    }

    return (
      <div className="space-y-6">
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-5">
          {videos.map((video) => {
            const queuedItem = queue.find(
              (q) =>
                (video.url && q.pageUrl === video.url) ||
                q.slug === video.slug ||
                (video.code && q.code === video.code && q.slug === video.slug),
            );
            return (
              <div key={`${site}-${video.slug}-${video.url}`} className="group space-y-2">
                <button
                  type="button"
                  onClick={() => onPlayVideo(site, video)}
                  className="w-full text-left space-y-2.5 focus:outline-none focus-visible:ring-2 focus-visible:ring-rose-500 rounded-lg"
                >
                  <MediaThumbnail
                    src={video.thumbnail}
                    alt={video.title}
                    code={video.code}
                    apiBaseUrl={apiBaseUrl}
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
                    onClick={() => onEnqueueVideo(site, video)}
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

        {renderPagination(pagination, onPageChange)}
      </div>
    );
  };

  const renderNovelGrid = (
    site: 'hken' | 'minh',
    items: NovelCardItem[],
    loading: boolean,
    pagination: PaginationInfo,
    onPageChange: (nextPage: number) => void,
    emptyText: string,
  ) => {
    if (loading) {
      return (
        <div className="py-16 flex flex-col items-center justify-center gap-3 text-zinc-400">
          <Loader2 className="w-6 h-6 animate-spin text-rose-500" />
          <span className="text-sm">小説・体験談一覧を取得中...</span>
        </div>
      );
    }
    if (items.length === 0) {
      return (
        <div className="rounded-xl border border-zinc-800/80 bg-[#111520] p-10 text-center space-y-2">
          <BookOpenText className="w-8 h-8 text-zinc-600 mx-auto" />
          <p className="text-sm text-zinc-300">{emptyText}</p>
        </div>
      );
    }

    return (
      <div className="space-y-6">
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {items.map((item) => (
            <button
              key={`${site}-${item.id}-${item.url}`}
              type="button"
              onClick={() => onOpenNovel(site, item)}
              className="group text-left rounded-xl border border-zinc-800/80 bg-[#111520] p-5 flex flex-col justify-between gap-3 transition-colors hover:border-zinc-600 hover:bg-[#151A28] focus:outline-none focus-visible:ring-2 focus-visible:ring-rose-500"
            >
              <div className="space-y-2.5">
                {item.thumbnail && (
                  <MediaThumbnail
                    src={item.thumbnail}
                    alt={item.title}
                    code={item.id}
                    apiBaseUrl={apiBaseUrl}
                  />
                )}
                <div className="flex flex-wrap items-center gap-2 text-[11px] font-mono text-zinc-400">
                  {item.category && (
                    <span className="text-rose-400 font-medium">{item.category}</span>
                  )}
                  {item.date && <span>{item.date}</span>}
                  {item.readTime && <span>{item.readTime}</span>}
                </div>
                <h3 className="text-sm sm:text-base font-semibold text-zinc-100 group-hover:text-rose-300 line-clamp-2 leading-snug">
                  {item.title}
                </h3>
                {item.excerpt && (
                  <p className="text-xs text-zinc-400 line-clamp-3 leading-relaxed">
                    {item.excerpt}
                  </p>
                )}
              </div>

              <div className="flex items-center justify-between gap-2 border-t border-zinc-800/70 pt-2.5 text-xs text-zinc-400">
                <span className="truncate">{item.author ? `作者: ${item.author}` : site === 'hken' ? 'エチケン' : 'min-h'}</span>
                <span className="text-rose-400 font-medium shrink-0">本文を読む / DL</span>
              </div>
            </button>
          ))}
        </div>

        {renderPagination(pagination, onPageChange)}
      </div>
    );
  };

  return (
    <section className="space-y-6">
      {/* Site Switcher Strip */}
      <div className="flex flex-wrap items-center justify-between gap-4 border-b border-zinc-800/80 pb-5">
        <div className="inline-flex flex-wrap items-center gap-1.5 rounded-lg border border-zinc-800/90 bg-[#111520] p-1">
          {SITE_TABS.map((tab) => {
            const isActive = activeSite === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => {
                  setSearchDraft('');
                  onSelectSite(tab.id);
                }}
                className={`rounded-md px-3.5 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                  isActive
                    ? 'bg-rose-600 text-white'
                    : 'text-zinc-400 hover:text-zinc-100'
                }`}
              >
                {tab.label}
              </button>
            );
          })}
        </div>

        {activeSite !== 'twrank' && activeSite !== 'eropuru' && (
          <form onSubmit={handleSearchSubmit} className="flex items-center gap-2">
            <div className="relative">
              <Search className="w-4 h-4 text-zinc-500 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={searchDraft}
                onChange={(e) => setSearchDraft(e.target.value)}
                placeholder={
                  activeSite === 'momonga'
                    ? '漫画・作家を検索...'
                    : activeSite === 'hitomi'
                      ? 'Hitomi.la を検索 (タグ/作家)...'
                      : activeSite === 'nukibooks'
                        ? 'NukiBooks を検索...'
                        : activeSite === 'pashalism'
                          ? 'ぱしゃりずむを検索...'
                          : activeSite === 'nijigazo'
                            ? '虹画像を検索...'
                            : activeSite === 'hken' || activeSite === 'minh'
                              ? '小説・体験談を検索...'
                              : '動画を検索（キーワード・品番）...'
                }
                className="w-56 sm:w-64 rounded-lg border border-zinc-800 bg-[#111520] pl-9 pr-3 py-2 text-sm text-zinc-100 placeholder:text-zinc-500 focus:outline-none focus-visible:ring-2 focus-visible:ring-rose-500"
              />
            </div>
            <button
              type="submit"
              className="rounded-lg bg-rose-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-rose-500 transition-colors whitespace-nowrap shrink-0"
            >
              検索
            </button>
          </form>
        )}
      </div>

      {/* MISSAV VIEW */}
      {activeSite === 'missav' && (
        <div className="space-y-6">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="space-y-1">
              <div className="flex flex-wrap items-center gap-2.5">
                {missavQuery && (
                  <button
                    type="button"
                    onClick={() => {
                      setSearchDraft('');
                      onLoadMissav({ mode: 'genres', page: 2, sort: missavSort });
                    }}
                    className="inline-flex items-center gap-1 rounded-md border border-zinc-800 bg-[#111520] px-2.5 py-1 text-xs text-zinc-300 hover:text-white hover:bg-zinc-800 transition-colors whitespace-nowrap"
                  >
                    <ArrowLeft className="w-3.5 h-3.5" />
                    ジャンル一覧へ戻る
                  </button>
                )}
                <h1 className="text-xl font-bold text-white">
                  MissAV
                  {missavSelectedGenre ? ` · ${missavSelectedGenre.name}` : ''}
                  {missavQuery ? ` · 検索: ${missavQuery}` : ''}
                </h1>
              </div>
              <p className="text-xs text-zinc-400">
                MissAV（自動ミラー切替・Recombee検索対応）からジャンル・動画を取得してHLS/HTML5再生します。
              </p>
            </div>
            <div className="flex items-center gap-2">
              <SlidersHorizontal className="w-4 h-4 text-zinc-500" />
              <select
                value={missavSort}
                onChange={(e) => {
                  const nextSort = e.target.value;
                  onLoadMissav({
                    mode: missavQuery ? 'search' : missavSelectedGenre ? 'genre' : 'genres',
                    genre: missavSelectedGenre,
                    q: missavQuery,
                    page: 1,
                    sort: nextSort,
                  });
                }}
                className="rounded-lg border border-zinc-800 bg-[#111520] px-3 py-1.5 text-xs text-zinc-200 focus:outline-none focus-visible:ring-2 focus-visible:ring-rose-500"
              >
                {NJAV_SORT_OPTIONS.map((o) => (
                  <option key={o.value} value={o.value}>
                    {o.label}
                  </option>
                ))}
              </select>
              <button
                type="button"
                onClick={() =>
                  onLoadMissav({
                    mode: missavQuery ? 'search' : missavSelectedGenre ? 'genre' : 'genres',
                    genre: missavSelectedGenre,
                    q: missavQuery,
                    page: missavPagination.currentPage || (missavQuery ? 1 : 2),
                    sort: missavSort,
                  })
                }
                disabled={loadingMissav}
                className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-800 bg-[#111520] px-3 py-1.5 text-xs font-medium text-zinc-200 hover:bg-zinc-800 disabled:opacity-50 whitespace-nowrap"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${loadingMissav ? 'animate-spin' : ''}`} />
                再取得
              </button>
            </div>
          </div>

          {!missavQuery && missavGenres.length > 0 && (
            <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-6 gap-2.5">
              {missavGenres.slice(0, 36).map((genre) => {
                const isSelected = missavSelectedGenre?.slug === genre.slug;
                return (
                  <button
                    key={genre.slug}
                    type="button"
                    onClick={() =>
                      onLoadMissav({
                        mode: 'genre',
                        genre,
                        page: 1,
                        sort: missavSort,
                      })
                    }
                    className={`flex items-center justify-between gap-2 rounded-lg border px-3 py-2 text-left transition-colors ${
                      isSelected
                        ? 'border-rose-500 bg-rose-600/15 text-white'
                        : 'border-zinc-800/90 bg-[#111520] text-zinc-300 hover:border-zinc-700 hover:text-white'
                    }`}
                  >
                    <span className="text-xs font-medium truncate">{genre.name}</span>
                    {genre.count && (
                      <span className="text-[11px] font-mono tabular-nums text-zinc-500 shrink-0">
                        {genre.count}
                      </span>
                    )}
                  </button>
                );
              })}
            </div>
          )}

          {renderVideoGrid(
            'missav',
            missavVideos,
            loadingMissav,
            missavPagination,
            (nextPage) =>
              onLoadMissav({
                mode: missavQuery ? 'search' : missavSelectedGenre ? 'genre' : 'genres',
                genre: missavSelectedGenre,
                q: missavQuery,
                page: nextPage,
                sort: missavSort,
              }),
            missavQuery
              ? `「${missavQuery}」に一致する動画が見つかりませんでした。別のキーワードや品番でお試しください。`
              : '表示できる動画がありません。Cloudflare ブロック時は「接続設定」の FlareSolverr 設定をご確認ください。',
          )}
        </div>
      )}

      {/* XVIDEOS VIEW */}
      {activeSite === 'xvideos' && (
        <div className="space-y-6">
          <div className="flex flex-wrap items-center justify-between gap-4">
            <div className="space-y-1">
              <div className="flex flex-wrap items-center gap-2.5">
                {xvideosQuery && (
                  <button
                    type="button"
                    onClick={() => {
                      setSearchDraft('');
                      onLoadXvideos({ q: '', page: 1 });
                    }}
                    className="inline-flex items-center gap-1 rounded-md border border-zinc-800 bg-[#111520] px-2.5 py-1 text-xs text-zinc-300 hover:text-white hover:bg-zinc-800 transition-colors whitespace-nowrap"
                  >
                    <ArrowLeft className="w-3.5 h-3.5" />
                    トップへ戻る
                  </button>
                )}
                <h1 className="text-xl font-bold text-white">
                  XVideos
                  {xvideosQuery ? ` · 検索: ${xvideosQuery}` : ''}
                </h1>
              </div>
              <p className="text-xs text-zinc-400">
                xvideos.com の動画一覧・検索結果から HLS / 高画質 MP4 を抽出して再生・保存できます。
              </p>
            </div>
            <button
              type="button"
              onClick={() =>
                onLoadXvideos({ q: xvideosQuery, page: xvideosPagination.currentPage })
              }
              disabled={loadingXvideos}
              className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-800 bg-[#111520] px-3 py-1.5 text-xs font-medium text-zinc-200 hover:bg-zinc-800 disabled:opacity-50 whitespace-nowrap"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loadingXvideos ? 'animate-spin' : ''}`} />
              再取得
            </button>
          </div>

          {renderVideoGrid(
            'xvideos',
            xvideosVideos,
            loadingXvideos,
            xvideosPagination,
            (nextPage) => onLoadXvideos({ q: xvideosQuery, page: nextPage }),
            xvideosQuery
              ? `「${xvideosQuery}」に一致する動画が見つかりませんでした。`
              : '動画一覧を取得できませんでした。',
          )}
        </div>
      )}

      {/* JABLE.TV VIEW */}
      {activeSite === 'jable' && (
        <div className="space-y-6">
          <div className="flex flex-wrap items-center justify-between gap-4">
            <div className="space-y-1">
              <div className="flex flex-wrap items-center gap-2.5">
                {jableQuery && (
                  <button
                    type="button"
                    onClick={() => {
                      setSearchDraft('');
                      onLoadJable({ q: '', page: 1 });
                    }}
                    className="inline-flex items-center gap-1 rounded-md border border-zinc-800 bg-[#111520] px-2.5 py-1 text-xs text-zinc-300 hover:text-white hover:bg-zinc-800 transition-colors whitespace-nowrap"
                  >
                    <ArrowLeft className="w-3.5 h-3.5" />
                    最新へ戻る
                  </button>
                )}
                <h1 className="text-xl font-bold text-white">
                  Jable.tv
                  {jableQuery ? ` · 検索: ${jableQuery}` : ' · 最新アップデート'}
                </h1>
              </div>
              <p className="text-xs text-zinc-400">
                jable.tv の最新作品・検索から HLS ストリーム（およびミラーフォールバック）を再生・保存できます。
              </p>
            </div>
            <button
              type="button"
              onClick={() => onLoadJable({ q: jableQuery, page: jablePagination.currentPage })}
              disabled={loadingJable}
              className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-800 bg-[#111520] px-3 py-1.5 text-xs font-medium text-zinc-200 hover:bg-zinc-800 disabled:opacity-50 whitespace-nowrap"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loadingJable ? 'animate-spin' : ''}`} />
              再取得
            </button>
          </div>

          {renderVideoGrid(
            'jable',
            jableVideos,
            loadingJable,
            jablePagination,
            (nextPage) => onLoadJable({ q: jableQuery, page: nextPage }),
            jableQuery
              ? `「${jableQuery}」に一致する動画が見つかりませんでした。`
              : '動画一覧を取得できませんでした。',
          )}
        </div>
      )}

      {/* XSZ-AV VIEW */}
      {activeSite === 'xszav' && (
        <div className="space-y-6">
          <div className="flex flex-wrap items-center justify-between gap-4">
            <div className="space-y-1">
              <div className="flex flex-wrap items-center gap-2.5">
                {xszavQuery && (
                  <button
                    type="button"
                    onClick={() => {
                      setSearchDraft('');
                      onLoadXszav({ q: '', page: 1 });
                    }}
                    className="inline-flex items-center gap-1 rounded-md border border-zinc-800 bg-[#111520] px-2.5 py-1 text-xs text-zinc-300 hover:text-white hover:bg-zinc-800 transition-colors whitespace-nowrap"
                  >
                    <ArrowLeft className="w-3.5 h-3.5" />
                    一覧へ戻る
                  </button>
                )}
                <h1 className="text-xl font-bold text-white">
                  XSZ-AV (jp.xsz-av.com)
                  {xszavQuery ? ` · 検索: ${xszavQuery}` : ''}
                </h1>
              </div>
              <p className="text-xs text-zinc-400">
                jp.xsz-av.com の作品一覧・検索からストリームを抽出して HLS / MP4 再生・保存できます。
              </p>
            </div>
            <button
              type="button"
              onClick={() => onLoadXszav({ q: xszavQuery, page: xszavPagination.currentPage })}
              disabled={loadingXszav}
              className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-800 bg-[#111520] px-3 py-1.5 text-xs font-medium text-zinc-200 hover:bg-zinc-800 disabled:opacity-50 whitespace-nowrap"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loadingXszav ? 'animate-spin' : ''}`} />
              再取得
            </button>
          </div>

          {renderVideoGrid(
            'xszav',
            xszavVideos,
            loadingXszav,
            xszavPagination,
            (nextPage) => onLoadXszav({ q: xszavQuery, page: nextPage }),
            xszavQuery
              ? `「${xszavQuery}」に一致する動画が見つかりませんでした。`
              : '動画一覧を取得できませんでした。',
          )}
        </div>
      )}

      {/* TWRANK VIEW */}
      {activeSite === 'twrank' && (
        <div className="space-y-6">
          <div className="flex flex-wrap items-center justify-between gap-4">
            <div className="space-y-1">
              <h1 className="text-xl font-bold text-white">Twrank · Twitter動画保存ランキング</h1>
              <p className="text-xs text-zinc-400">
                twrank.net の動画をクリックすると HTML5 / プロキシ再生および MP4 保存ができます。
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <div className="inline-flex flex-wrap items-center gap-1 rounded-lg border border-zinc-800 bg-[#111520] p-1">
                {TWRANK_PERIODS.map((p) => (
                  <button
                    key={p.value}
                    type="button"
                    onClick={() => onLoadTwrank(p.value, 1)}
                    className={`rounded-md px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
                      twrankPeriod === p.value
                        ? 'bg-rose-600 text-white'
                        : 'text-zinc-400 hover:text-white'
                    }`}
                  >
                    {p.label}
                  </button>
                ))}
              </div>
              <button
                type="button"
                onClick={() => onLoadTwrank(twrankPeriod, twrankPagination.currentPage)}
                disabled={loadingTwrank}
                className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-800 bg-[#111520] px-3 py-1.5 text-xs font-medium text-zinc-200 hover:bg-zinc-800 disabled:opacity-50 whitespace-nowrap"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${loadingTwrank ? 'animate-spin' : ''}`} />
                再取得
              </button>
            </div>
          </div>

          {renderVideoGrid(
            'twrank',
            twrankVideos,
            loadingTwrank,
            twrankPagination,
            (nextPage) => onLoadTwrank(twrankPeriod, nextPage),
            '動画ランキングを取得できませんでした。',
          )}
        </div>
      )}

      {/* PORNHUB VIEW */}
      {activeSite === 'pornhub' && (
        <div className="space-y-6">
          <div className="flex flex-wrap items-center justify-between gap-4">
            <div className="space-y-1">
              <h1 className="text-xl font-bold text-white">
                Pornhub
                {pornhubQuery ? ` · 検索: ${pornhubQuery}` : ''}
              </h1>
              <p className="text-xs text-zinc-400">
                jp.pornhub.com の動画一覧・検索から HLS ストリームを抽出して再生できます。
              </p>
            </div>
            <div className="flex items-center gap-2">
              <SlidersHorizontal className="w-4 h-4 text-zinc-500" />
              <select
                value={pornhubSort}
                onChange={(e) =>
                  onLoadPornhub({ q: pornhubQuery, sort: e.target.value, page: 1 })
                }
                className="rounded-lg border border-zinc-800 bg-[#111520] px-3 py-1.5 text-xs text-zinc-200 focus:outline-none focus-visible:ring-2 focus-visible:ring-rose-500"
              >
                {PORNHUB_SORT_OPTIONS.map((o) => (
                  <option key={o.value} value={o.value}>
                    {o.label}
                  </option>
                ))}
              </select>
              <button
                type="button"
                onClick={() =>
                  onLoadPornhub({
                    q: pornhubQuery,
                    sort: pornhubSort,
                    page: pornhubPagination.currentPage,
                  })
                }
                disabled={loadingPornhub}
                className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-800 bg-[#111520] px-3 py-1.5 text-xs font-medium text-zinc-200 hover:bg-zinc-800 disabled:opacity-50 whitespace-nowrap"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${loadingPornhub ? 'animate-spin' : ''}`} />
                再取得
              </button>
            </div>
          </div>

          {renderVideoGrid(
            'pornhub',
            pornhubVideos,
            loadingPornhub,
            pornhubPagination,
            (nextPage) =>
              onLoadPornhub({ q: pornhubQuery, sort: pornhubSort, page: nextPage }),
            '動画一覧を取得できませんでした。',
          )}
        </div>
      )}

      {/* MOMON-GA MANGA VIEW */}
      {activeSite === 'momonga' && (
        <div className="space-y-6">
          <div className="flex flex-wrap items-center justify-between gap-4">
            <div className="space-y-1">
              <h1 className="text-xl font-bold text-white">
                momon-ga · 漫画リーダー（Base64変換）
                {momongaQuery ? ` · 検索: ${momongaQuery}` : ''}
              </h1>
              <p className="text-xs text-zinc-400">
                momon-ga.com のサムネイルと漫画ページ画像をサーバー側で Base64 に変換して表示・保存します。
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <div className="inline-flex flex-wrap items-center gap-1 rounded-lg border border-zinc-800 bg-[#111520] p-1">
                {MOMONGA_CATEGORIES.map((cat) => (
                  <button
                    key={cat.value}
                    type="button"
                    onClick={() =>
                      onLoadMomonga({ category: cat.value, q: '', page: 1 })
                    }
                    className={`rounded-md px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
                      !momongaQuery && momongaCategory === cat.value
                        ? 'bg-rose-600 text-white'
                        : 'text-zinc-400 hover:text-white'
                    }`}
                  >
                    {cat.label}
                  </button>
                ))}
              </div>
              <button
                type="button"
                onClick={() =>
                  onLoadMomonga({
                    category: momongaCategory,
                    q: momongaQuery,
                    page: momongaPagination.currentPage,
                  })
                }
                disabled={loadingMomonga}
                className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-800 bg-[#111520] px-3 py-1.5 text-xs font-medium text-zinc-200 hover:bg-zinc-800 disabled:opacity-50 whitespace-nowrap"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${loadingMomonga ? 'animate-spin' : ''}`} />
                再取得
              </button>
            </div>
          </div>

          {loadingMomonga ? (
            <div className="py-16 flex flex-col items-center justify-center gap-3 text-zinc-400">
              <Loader2 className="w-6 h-6 animate-spin text-rose-500" />
              <span className="text-sm">漫画一覧を取得しサムネイルを Base64 変換中...</span>
            </div>
          ) : momongaItems.length === 0 ? (
            <div className="rounded-xl border border-zinc-800/80 bg-[#111520] p-10 text-center space-y-2">
              <BookOpen className="w-8 h-8 text-zinc-600 mx-auto" />
              <p className="text-sm text-zinc-300">漫画作品が見つかりませんでした。</p>
            </div>
          ) : (
            <div className="space-y-6">
              <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 gap-5">
                {momongaItems.map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => onOpenGallery('momonga', item)}
                    className="group text-left space-y-2.5 focus:outline-none focus-visible:ring-2 focus-visible:ring-rose-500 rounded-lg"
                  >
                    <MediaThumbnail
                      src={item.thumbnail}
                      alt={item.title}
                      code={item.id}
                      portrait
                      apiBaseUrl={apiBaseUrl}
                    />
                    <div className="space-y-1 px-0.5">
                      <h3 className="text-sm font-medium text-zinc-200 group-hover:text-white line-clamp-2 leading-snug">
                        {item.title}
                      </h3>
                      {(item.date || item.likes) && (
                        <div className="flex items-center gap-2 text-xs font-mono tabular-nums text-zinc-500">
                          {item.date && <span>{item.date}</span>}
                          {item.date && item.likes && <span aria-hidden="true">·</span>}
                          {item.likes && <span>{item.likes}</span>}
                        </div>
                      )}
                    </div>
                  </button>
                ))}
              </div>

              {renderPagination(momongaPagination, (nextPage) =>
                onLoadMomonga({
                  category: momongaCategory,
                  q: momongaQuery,
                  page: nextPage,
                }),
              )}
            </div>
          )}
        </div>
      )}

      {/* HITOMI.LA MANGA VIEW */}
      {activeSite === 'hitomi' && (
        <div className="space-y-6">
          <div className="flex flex-wrap items-center justify-between gap-4">
            <div className="space-y-1">
              <h1 className="text-xl font-bold text-white">
                Hitomi.la · 日本語ギャラリー（Base64変換）
                {hitomiQuery ? ` · 検索: ${hitomiQuery}` : ''}
              </h1>
              <p className="text-xs text-zinc-400">
                hitomi.la の作品画像・サムネイルをサーバー経由で Base64 変換して安全に表示・CBZ/PDF/EPUB保存します。
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <div className="inline-flex flex-wrap items-center gap-1 rounded-lg border border-zinc-800 bg-[#111520] p-1">
                {HITOMI_CATEGORIES.map((cat) => (
                  <button
                    key={cat.value}
                    type="button"
                    onClick={() => onLoadHitomi({ category: cat.value, q: '', page: 1 })}
                    className={`rounded-md px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
                      !hitomiQuery && hitomiCategory === cat.value
                        ? 'bg-rose-600 text-white'
                        : 'text-zinc-400 hover:text-white'
                    }`}
                  >
                    {cat.label}
                  </button>
                ))}
              </div>
              <button
                type="button"
                onClick={() =>
                  onLoadHitomi({
                    category: hitomiCategory,
                    q: hitomiQuery,
                    page: hitomiPagination.currentPage,
                  })
                }
                disabled={loadingHitomi}
                className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-800 bg-[#111520] px-3 py-1.5 text-xs font-medium text-zinc-200 hover:bg-zinc-800 disabled:opacity-50 whitespace-nowrap"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${loadingHitomi ? 'animate-spin' : ''}`} />
                再取得
              </button>
            </div>
          </div>

          {loadingHitomi ? (
            <div className="py-16 flex flex-col items-center justify-center gap-3 text-zinc-400">
              <Loader2 className="w-6 h-6 animate-spin text-rose-500" />
              <span className="text-sm">Hitomi.la 一覧を取得しサムネイルを Base64 変換中...</span>
            </div>
          ) : hitomiItems.length === 0 ? (
            <div className="rounded-xl border border-zinc-800/80 bg-[#111520] p-10 text-center space-y-2">
              <BookOpen className="w-8 h-8 text-zinc-600 mx-auto" />
              <p className="text-sm text-zinc-300">作品が見つかりませんでした。</p>
            </div>
          ) : (
            <div className="space-y-6">
              <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 gap-5">
                {hitomiItems.map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => onOpenGallery('hitomi', item)}
                    className="group text-left space-y-2.5 focus:outline-none focus-visible:ring-2 focus-visible:ring-rose-500 rounded-lg"
                  >
                    <MediaThumbnail
                      src={item.thumbnail}
                      alt={item.title}
                      code={item.id}
                      portrait
                      apiBaseUrl={apiBaseUrl}
                    />
                    <div className="space-y-1 px-0.5">
                      <h3 className="text-sm font-medium text-zinc-200 group-hover:text-white line-clamp-2 leading-snug">
                        {item.title}
                      </h3>
                      {(item.label || item.date || item.countText) && (
                        <div className="flex flex-wrap items-center gap-1.5 text-xs font-mono tabular-nums text-zinc-500">
                          {item.label && <span className="text-rose-400 truncate max-w-[140px]">{item.label}</span>}
                          {item.countText && <span>{item.countText}</span>}
                          {item.date && <span>{item.date}</span>}
                        </div>
                      )}
                    </div>
                  </button>
                ))}
              </div>

              {renderPagination(hitomiPagination, (nextPage) =>
                onLoadHitomi({
                  category: hitomiCategory,
                  q: hitomiQuery,
                  page: nextPage,
                }),
              )}
            </div>
          )}
        </div>
      )}

      {/* NUKIBOOKS MANGA VIEW */}
      {activeSite === 'nukibooks' && (
        <div className="space-y-6">
          <div className="flex flex-wrap items-center justify-between gap-4">
            <div className="space-y-1">
              <h1 className="text-xl font-bold text-white">
                NukiBooks · 漫画リーダー（Base64変換）
                {nukibooksQuery ? ` · 検索: ${nukibooksQuery}` : ''}
              </h1>
              <p className="text-xs text-zinc-400">
                nukibooks.com の作品・ページ画像をすべて Base64 に変換して閲覧・保存できます。
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <div className="inline-flex flex-wrap items-center gap-1 rounded-lg border border-zinc-800 bg-[#111520] p-1">
                {NUKIBOOKS_CATEGORIES.map((cat) => (
                  <button
                    key={cat.value || 'home'}
                    type="button"
                    onClick={() =>
                      onLoadNukibooks({
                        category: cat.value,
                        type: nukibooksType,
                        q: '',
                        page: 1,
                      })
                    }
                    className={`rounded-md px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
                      !nukibooksQuery && nukibooksCategory === cat.value
                        ? 'bg-rose-600 text-white'
                        : 'text-zinc-400 hover:text-white'
                    }`}
                  >
                    {cat.label}
                  </button>
                ))}
              </div>
              {!nukibooksQuery && /^[124]$/.test(nukibooksCategory) && (
                <select
                  value={nukibooksType}
                  onChange={(e) =>
                    onLoadNukibooks({
                      category: nukibooksCategory,
                      type: e.target.value,
                      q: '',
                      page: 1,
                    })
                  }
                  className="rounded-lg border border-zinc-800 bg-[#111520] px-3 py-1.5 text-xs text-zinc-200 focus:outline-none focus-visible:ring-2 focus-visible:ring-rose-500"
                >
                  {NUKIBOOKS_SORTS.map((s) => (
                    <option key={s.value || 'latest'} value={s.value}>
                      {s.label}
                    </option>
                  ))}
                </select>
              )}
              <button
                type="button"
                onClick={() =>
                  onLoadNukibooks({
                    category: nukibooksCategory,
                    type: nukibooksType,
                    q: nukibooksQuery,
                    page: nukibooksPagination.currentPage,
                  })
                }
                disabled={loadingNukibooks}
                className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-800 bg-[#111520] px-3 py-1.5 text-xs font-medium text-zinc-200 hover:bg-zinc-800 disabled:opacity-50 whitespace-nowrap"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${loadingNukibooks ? 'animate-spin' : ''}`} />
                再取得
              </button>
            </div>
          </div>

          {loadingNukibooks ? (
            <div className="py-16 flex flex-col items-center justify-center gap-3 text-zinc-400">
              <Loader2 className="w-6 h-6 animate-spin text-rose-500" />
              <span className="text-sm">NukiBooks 一覧を取得しサムネイルを Base64 変換中...</span>
            </div>
          ) : nukibooksItems.length === 0 ? (
            <div className="rounded-xl border border-zinc-800/80 bg-[#111520] p-10 text-center space-y-2">
              <BookOpen className="w-8 h-8 text-zinc-600 mx-auto" />
              <p className="text-sm text-zinc-300">作品が見つかりませんでした。</p>
            </div>
          ) : (
            <div className="space-y-6">
              <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 gap-5">
                {nukibooksItems.map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => onOpenGallery('nukibooks', item)}
                    className="group text-left space-y-2.5 focus:outline-none focus-visible:ring-2 focus-visible:ring-rose-500 rounded-lg"
                  >
                    <MediaThumbnail
                      src={item.thumbnail}
                      alt={item.title}
                      code={item.id}
                      portrait
                      apiBaseUrl={apiBaseUrl}
                    />
                    <div className="space-y-1 px-0.5">
                      <h3 className="text-sm font-medium text-zinc-200 group-hover:text-white line-clamp-2 leading-snug">
                        {item.title}
                      </h3>
                      {(item.label || item.date || item.countText) && (
                        <div className="flex flex-wrap items-center gap-1.5 text-xs font-mono tabular-nums text-zinc-500">
                          {item.label && <span className="text-rose-400 truncate max-w-[140px]">{item.label}</span>}
                          {item.countText && <span>{item.countText}</span>}
                          {item.date && <span>{item.date}</span>}
                        </div>
                      )}
                    </div>
                  </button>
                ))}
              </div>

              {renderPagination(nukibooksPagination, (nextPage) =>
                onLoadNukibooks({
                  category: nukibooksCategory,
                  type: nukibooksType,
                  q: nukibooksQuery,
                  page: nextPage,
                }),
              )}
            </div>
          )}
        </div>
      )}

      {/* PASHALISM IMAGE VIEW */}
      {activeSite === 'pashalism' && (
        <div className="space-y-6">
          <div className="flex flex-wrap items-center justify-between gap-4">
            <div className="space-y-1">
              <h1 className="text-xl font-bold text-white">
                ぱしゃりずむ · 画像まとめ（Base64変換）
                {pashalismQuery ? ` · 検索: ${pashalismQuery}` : ''}
              </h1>
              <p className="text-xs text-zinc-400">
                pashalism.com のまとめ記事を開くと、すべての画像を Base64 に変換して表示します。
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <div className="inline-flex flex-wrap items-center gap-1 rounded-lg border border-zinc-800 bg-[#111520] p-1">
                {PASHALISM_CATEGORIES.map((cat) => (
                  <button
                    key={cat.value || 'all'}
                    type="button"
                    onClick={() =>
                      onLoadPashalism({ category: cat.value, q: '', page: 1 })
                    }
                    className={`rounded-md px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
                      !pashalismQuery && pashalismCategory === cat.value
                        ? 'bg-rose-600 text-white'
                        : 'text-zinc-400 hover:text-white'
                    }`}
                  >
                    {cat.label}
                  </button>
                ))}
              </div>
              <button
                type="button"
                onClick={() =>
                  onLoadPashalism({
                    category: pashalismCategory,
                    q: pashalismQuery,
                    page: pashalismPagination.currentPage,
                  })
                }
                disabled={loadingPashalism}
                className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-800 bg-[#111520] px-3 py-1.5 text-xs font-medium text-zinc-200 hover:bg-zinc-800 disabled:opacity-50 whitespace-nowrap"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${loadingPashalism ? 'animate-spin' : ''}`} />
                再取得
              </button>
            </div>
          </div>

          {loadingPashalism ? (
            <div className="py-16 flex flex-col items-center justify-center gap-3 text-zinc-400">
              <Loader2 className="w-6 h-6 animate-spin text-rose-500" />
              <span className="text-sm">記事一覧を取得しサムネイルを Base64 変換中...</span>
            </div>
          ) : pashalismItems.length === 0 ? (
            <div className="rounded-xl border border-zinc-800/80 bg-[#111520] p-10 text-center space-y-2">
              <ImageIcon className="w-8 h-8 text-zinc-600 mx-auto" />
              <p className="text-sm text-zinc-300">記事が見つかりませんでした。</p>
            </div>
          ) : (
            <div className="space-y-6">
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-5">
                {pashalismItems.map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => onOpenGallery('pashalism', item)}
                    className="group text-left space-y-2.5 focus:outline-none focus-visible:ring-2 focus-visible:ring-rose-500 rounded-lg"
                  >
                    <MediaThumbnail
                      src={item.thumbnail}
                      alt={item.title}
                      code={item.id}
                      apiBaseUrl={apiBaseUrl}
                    />
                    <div className="space-y-1 px-0.5">
                      <h3 className="text-sm font-medium text-zinc-200 group-hover:text-white line-clamp-2 leading-snug">
                        {item.title}
                      </h3>
                      {(item.label || item.date) && (
                        <div className="flex items-center gap-2 text-xs font-mono tabular-nums text-zinc-500">
                          {item.label && <span className="text-rose-400">{item.label}</span>}
                          {item.label && item.date && <span aria-hidden="true">·</span>}
                          {item.date && <span>{item.date}</span>}
                        </div>
                      )}
                    </div>
                  </button>
                ))}
              </div>

              {renderPagination(pashalismPagination, (nextPage) =>
                onLoadPashalism({
                  category: pashalismCategory,
                  q: pashalismQuery,
                  page: nextPage,
                }),
              )}
            </div>
          )}
        </div>
      )}

      {/* EROPURU IMAGE VIEW */}
      {activeSite === 'eropuru' && (
        <div className="space-y-6">
          <div className="flex flex-wrap items-center justify-between gap-4">
            <div className="space-y-1">
              <div className="flex flex-wrap items-center gap-2.5">
                {eropuruPath !== '/' && (
                  <button
                    type="button"
                    onClick={() => onLoadEropuru({ path: '/', p: 1, s: '' })}
                    className="inline-flex items-center gap-1 rounded-md border border-zinc-800 bg-[#111520] px-2.5 py-1 text-xs text-zinc-300 hover:text-white hover:bg-zinc-800 transition-colors whitespace-nowrap"
                  >
                    <ArrowLeft className="w-3.5 h-3.5" />
                    トップへ
                  </button>
                )}
                <h1 className="text-xl font-bold text-white">
                  {eropuruTitle || 'エロプル · 画像ギャラリー（Base64変換）'}
                </h1>
              </div>
              <p className="text-xs text-zinc-400">
                eropuru.com の特集・ジャンルから作品ギャラリーを開き、すべての画像を Base64 変換して表示します。
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {eropuruItems.length > 0 && (
                <div className="flex items-center gap-1.5">
                  <SlidersHorizontal className="w-4 h-4 text-zinc-500" />
                  <select
                    value={eropuruSort}
                    onChange={(e) =>
                      onLoadEropuru({ path: eropuruPath, p: 1, s: e.target.value })
                    }
                    className="rounded-lg border border-zinc-800 bg-[#111520] px-3 py-1.5 text-xs text-zinc-200 focus:outline-none focus-visible:ring-2 focus-visible:ring-rose-500"
                  >
                    {EROPURU_SORTS.map((o) => (
                      <option key={o.value || 'default'} value={o.value}>
                        {o.label}
                      </option>
                    ))}
                  </select>
                </div>
              )}
              <button
                type="button"
                onClick={() =>
                  onLoadEropuru({
                    path: eropuruPath,
                    p: eropuruPagination.currentPage,
                    s: eropuruSort,
                  })
                }
                disabled={loadingEropuru}
                className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-800 bg-[#111520] px-3 py-1.5 text-xs font-medium text-zinc-200 hover:bg-zinc-800 disabled:opacity-50 whitespace-nowrap"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${loadingEropuru ? 'animate-spin' : ''}`} />
                再取得
              </button>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            {EROPURU_GENRES.map((g) => {
              const isSelected = eropuruPath === g.path;
              return (
                <button
                  key={g.path}
                  type="button"
                  onClick={() => onLoadEropuru({ path: g.path, p: 1, s: '' })}
                  className={`rounded-md border px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
                    isSelected
                      ? 'border-rose-500 bg-rose-600/20 text-white'
                      : 'border-zinc-800 bg-[#111520] text-zinc-300 hover:border-zinc-700 hover:text-white'
                  }`}
                >
                  {g.label}
                </button>
              );
            })}
          </div>

          {loadingEropuru ? (
            <div className="py-16 flex flex-col items-center justify-center gap-3 text-zinc-400">
              <Loader2 className="w-6 h-6 animate-spin text-rose-500" />
              <span className="text-sm">エロプルを取得しサムネイルを Base64 変換中...</span>
            </div>
          ) : eropuruCollections.length === 0 && eropuruItems.length === 0 ? (
            <div className="rounded-xl border border-zinc-800/80 bg-[#111520] p-10 text-center space-y-2">
              <ImageIcon className="w-8 h-8 text-zinc-600 mx-auto" />
              <p className="text-sm text-zinc-300">ギャラリー項目を取得できませんでした。</p>
            </div>
          ) : (
            <div className="space-y-8">
              {eropuruCollections.length > 0 && (
                <div className="space-y-3">
                  <h2 className="text-sm font-semibold text-zinc-300">特集・ジャンル一覧</h2>
                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-5">
                    {eropuruCollections.map((col) => (
                      <button
                        key={col.url}
                        type="button"
                        onClick={() => {
                          try {
                            const pathname = new URL(col.url).pathname;
                            onLoadEropuru({ path: pathname, p: 1, s: '' });
                          } catch {
                            onLoadEropuru({ path: col.url, p: 1, s: '' });
                          }
                        }}
                        className="group text-left space-y-2 focus:outline-none focus-visible:ring-2 focus-visible:ring-rose-500 rounded-lg"
                      >
                        <MediaThumbnail
                          src={col.thumbnail}
                          alt={col.title}
                          code={col.id}
                          apiBaseUrl={apiBaseUrl}
                        />
                        <h3 className="px-0.5 text-sm font-medium text-zinc-200 group-hover:text-white line-clamp-2 leading-snug">
                          {col.title}
                        </h3>
                      </button>
                    ))}
                  </div>
                </div>
              )}

              {eropuruItems.length > 0 && (
                <div className="space-y-4">
                  <h2 className="text-sm font-semibold text-zinc-300">
                    作品ギャラリー（クリックでサンプル画像を Base64 表示）
                  </h2>
                  <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 gap-5">
                    {eropuruItems.map((item) => (
                      <button
                        key={item.url}
                        type="button"
                        onClick={() => onOpenGallery('eropuru', item)}
                        className="group text-left space-y-2.5 focus:outline-none focus-visible:ring-2 focus-visible:ring-rose-500 rounded-lg"
                      >
                        <MediaThumbnail
                          src={item.thumbnail}
                          alt={item.title}
                          code={item.id}
                          portrait
                          apiBaseUrl={apiBaseUrl}
                        />
                        <div className="space-y-1 px-0.5">
                          <h3 className="text-sm font-medium text-zinc-200 group-hover:text-white line-clamp-2 leading-snug">
                            {item.title}
                          </h3>
                          {(item.label || item.date) && (
                            <div className="flex items-center gap-2 text-xs font-mono tabular-nums text-zinc-500 truncate">
                              {item.label && <span className="truncate">{item.label}</span>}
                              {item.label && item.date && <span aria-hidden="true">·</span>}
                              {item.date && <span className="shrink-0">{item.date}</span>}
                            </div>
                          )}
                        </div>
                      </button>
                    ))}
                  </div>

                  {renderPagination(eropuruPagination, (nextPage) =>
                    onLoadEropuru({
                      path: eropuruPath,
                      p: nextPage,
                      s: eropuruSort,
                    }),
                  )}
                </div>
              )}
            </div>
          )}
        </div>
      )}

      {/* NIJIGAZO HYBRID VIEW */}
      {activeSite === 'nijigazo' && (
        <div className="space-y-6">
          <div className="flex flex-wrap items-center justify-between gap-4">
            <div className="space-y-1">
              <div className="flex flex-wrap items-center gap-2.5">
                {nijigazoQuery && (
                  <button
                    type="button"
                    onClick={() => {
                      setSearchDraft('');
                      onLoadNijigazo({ q: '', page: 1 });
                    }}
                    className="inline-flex items-center gap-1 rounded-md border border-zinc-800 bg-[#111520] px-2.5 py-1 text-xs text-zinc-300 hover:text-white hover:bg-zinc-800 transition-colors whitespace-nowrap"
                  >
                    <ArrowLeft className="w-3.5 h-3.5" />
                    トップへ戻る
                  </button>
                )}
                <h1 className="text-xl font-bold text-white">
                  虹画像 (niji-gazo.com) · 動画・画像Base64
                  {nijigazoQuery ? ` · 検索: ${nijigazoQuery}` : ''}
                </h1>
              </div>
              <p className="text-xs text-zinc-400">
                記事内に動画があればストリーム再生・MP4保存を、画像があれば Base64 ギャラリーを自動で開きます。
              </p>
            </div>
            <button
              type="button"
              onClick={() =>
                onLoadNijigazo({ q: nijigazoQuery, page: nijigazoPagination.currentPage })
              }
              disabled={loadingNijigazo}
              className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-800 bg-[#111520] px-3 py-1.5 text-xs font-medium text-zinc-200 hover:bg-zinc-800 disabled:opacity-50 whitespace-nowrap"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loadingNijigazo ? 'animate-spin' : ''}`} />
              再取得
            </button>
          </div>

          {loadingNijigazo ? (
            <div className="py-16 flex flex-col items-center justify-center gap-3 text-zinc-400">
              <Loader2 className="w-6 h-6 animate-spin text-rose-500" />
              <span className="text-sm">虹画像の一覧を取得しサムネイルを Base64 変換中...</span>
            </div>
          ) : nijigazoItems.length === 0 ? (
            <div className="rounded-xl border border-zinc-800/80 bg-[#111520] p-10 text-center space-y-2">
              <ImageIcon className="w-8 h-8 text-zinc-600 mx-auto" />
              <p className="text-sm text-zinc-300">記事が見つかりませんでした。</p>
            </div>
          ) : (
            <div className="space-y-6">
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-5">
                {nijigazoItems.map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => onOpenNijigazo(item)}
                    className="group text-left space-y-2.5 focus:outline-none focus-visible:ring-2 focus-visible:ring-rose-500 rounded-lg"
                  >
                    <MediaThumbnail
                      src={item.thumbnail}
                      alt={item.title}
                      code={item.id}
                      apiBaseUrl={apiBaseUrl}
                    />
                    <div className="space-y-1 px-0.5">
                      <h3 className="text-sm font-medium text-zinc-200 group-hover:text-white line-clamp-2 leading-snug">
                        {item.title}
                      </h3>
                      {(item.label || item.date) && (
                        <div className="flex items-center gap-2 text-xs font-mono tabular-nums text-zinc-500">
                          {item.label && <span className="text-rose-400">{item.label}</span>}
                          {item.label && item.date && <span aria-hidden="true">·</span>}
                          {item.date && <span>{item.date}</span>}
                        </div>
                      )}
                    </div>
                  </button>
                ))}
              </div>

              {renderPagination(nijigazoPagination, (nextPage) =>
                onLoadNijigazo({ q: nijigazoQuery, page: nextPage }),
              )}
            </div>
          )}
        </div>
      )}

      {/* HKEN NOVEL VIEW */}
      {activeSite === 'hken' && (
        <div className="space-y-6">
          <div className="flex flex-wrap items-center justify-between gap-4">
            <div className="space-y-1">
              <h1 className="text-xl font-bold text-white">
                エチケン (h-ken.net/txt) · 小説検索・保存
                {hkenQuery ? ` · 検索: ${hkenQuery}` : ''}
              </h1>
              <p className="text-xs text-zinc-400">
                官能小説を検索・全文読込（複数ページ連結・挿絵Base64対応）し、TXT / HTML / EPUB / Markdown で保存できます。
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <div className="inline-flex flex-wrap items-center gap-1 rounded-lg border border-zinc-800 bg-[#111520] p-1">
                {HKEN_MODES.map((m) => (
                  <button
                    key={m.value}
                    type="button"
                    onClick={() => onLoadHken({ mode: m.value, q: '', page: 1 })}
                    className={`rounded-md px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
                      !hkenQuery && hkenMode === m.value
                        ? 'bg-rose-600 text-white'
                        : 'text-zinc-400 hover:text-white'
                    }`}
                  >
                    {m.label}
                  </button>
                ))}
              </div>
              <button
                type="button"
                onClick={() =>
                  onLoadHken({ mode: hkenMode, q: hkenQuery, page: hkenPagination.currentPage })
                }
                disabled={loadingHken}
                className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-800 bg-[#111520] px-3 py-1.5 text-xs font-medium text-zinc-200 hover:bg-zinc-800 disabled:opacity-50 whitespace-nowrap"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${loadingHken ? 'animate-spin' : ''}`} />
                再取得
              </button>
            </div>
          </div>

          {renderNovelGrid(
            'hken',
            hkenItems,
            loadingHken,
            hkenPagination,
            (nextPage) => onLoadHken({ mode: hkenMode, q: hkenQuery, page: nextPage }),
            hkenQuery
              ? `「${hkenQuery}」に一致する作品が見つかりませんでした。`
              : '作品一覧を取得できませんでした。',
          )}
        </div>
      )}

      {/* MIN-H NOVEL VIEW */}
      {activeSite === 'minh' && (
        <div className="space-y-6">
          <div className="flex flex-wrap items-center justify-between gap-4">
            <div className="space-y-1">
              <h1 className="text-xl font-bold text-white">
                みんなのエッチ体験 (min-h.com) · 検索・保存
                {minhQuery ? ` · 検索: ${minhQuery}` : ''}
              </h1>
              <p className="text-xs text-zinc-400">
                体験談をカテゴリー・検索から開き、記事内画像を Base64 埋め込み済みで TXT / HTML / EPUB / Markdown 保存できます。
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <div className="inline-flex flex-wrap items-center gap-1 rounded-lg border border-zinc-800 bg-[#111520] p-1">
                {MINH_CATEGORIES.map((cat) => (
                  <button
                    key={cat.value || 'all'}
                    type="button"
                    onClick={() => onLoadMinh({ category: cat.value, q: '', page: 1 })}
                    className={`rounded-md px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
                      !minhQuery && minhCategory === cat.value
                        ? 'bg-rose-600 text-white'
                        : 'text-zinc-400 hover:text-white'
                    }`}
                  >
                    {cat.label}
                  </button>
                ))}
              </div>
              <button
                type="button"
                onClick={() =>
                  onLoadMinh({
                    category: minhCategory,
                    q: minhQuery,
                    page: minhPagination.currentPage,
                  })
                }
                disabled={loadingMinh}
                className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-800 bg-[#111520] px-3 py-1.5 text-xs font-medium text-zinc-200 hover:bg-zinc-800 disabled:opacity-50 whitespace-nowrap"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${loadingMinh ? 'animate-spin' : ''}`} />
                再取得
              </button>
            </div>
          </div>

          {renderNovelGrid(
            'minh',
            minhItems,
            loadingMinh,
            minhPagination,
            (nextPage) =>
              onLoadMinh({ category: minhCategory, q: minhQuery, page: nextPage }),
            minhQuery
              ? `「${minhQuery}」に一致する体験談が見つかりませんでした。`
              : '記事一覧を取得できませんでした。',
          )}
        </div>
      )}

      {/* NJAVTV VIEW */}
      {activeSite === 'njavtv' && (
        <div className="space-y-6">
          <div className="flex flex-wrap items-center justify-between gap-4">
            <div className="space-y-1">
              <div className="flex flex-wrap items-center gap-2.5">
                {njavQuery && (
                  <button
                    type="button"
                    onClick={() => {
                      setSearchDraft('');
                      onSearchNjav('', 1, njavSort);
                    }}
                    className="inline-flex items-center gap-1 rounded-md border border-zinc-800 bg-[#111520] px-2.5 py-1 text-xs text-zinc-300 hover:text-white hover:bg-zinc-800 transition-colors whitespace-nowrap"
                  >
                    <ArrowLeft className="w-3.5 h-3.5" />
                    ジャンル一覧へ戻る
                  </button>
                )}
                <h1 className="text-xl font-bold text-white">
                  njavtv
                  {njavSelectedGenre ? ` · ${njavSelectedGenre.name}` : ''}
                  {njavQuery ? ` · 検索: ${njavQuery}` : ''}
                </h1>
              </div>
              <p className="text-xs text-zinc-400">
                njavtv.com のジャンル一覧・作品検索から HLS ストリームを抽出して再生・MP4保存できます。
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              {!njavQuery && (
                <input
                  type="text"
                  value={genreFilter}
                  onChange={(e) => setGenreFilter(e.target.value)}
                  placeholder="ジャンル名で絞り込み..."
                  className="w-44 rounded-lg border border-zinc-800 bg-[#111520] px-3 py-1.5 text-xs text-zinc-100 placeholder:text-zinc-500 focus:outline-none focus-visible:ring-2 focus-visible:ring-rose-500"
                />
              )}
              <select
                value={njavSort}
                onChange={(e) => {
                  const nextSort = e.target.value;
                  if (njavQuery) onSearchNjav(njavQuery, 1, nextSort);
                  else if (njavSelectedGenre)
                    onLoadNjavGenreVideos(njavSelectedGenre, 1, nextSort);
                }}
                className="rounded-lg border border-zinc-800 bg-[#111520] px-3 py-1.5 text-xs text-zinc-200 focus:outline-none focus-visible:ring-2 focus-visible:ring-rose-500"
              >
                {NJAV_SORT_OPTIONS.map((o) => (
                  <option key={o.value} value={o.value}>
                    {o.label}
                  </option>
                ))}
              </select>
              <button
                type="button"
                onClick={() => {
                  if (njavQuery) onSearchNjav(njavQuery, njavPagination.currentPage, njavSort);
                  else onRefreshNjavGenres();
                }}
                disabled={loadingNjavGenres || loadingNjavVideos}
                className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-800 bg-[#111520] px-3 py-1.5 text-xs font-medium text-zinc-200 hover:bg-zinc-800 disabled:opacity-50 whitespace-nowrap"
              >
                <RefreshCw
                  className={`w-3.5 h-3.5 ${
                    loadingNjavGenres || loadingNjavVideos ? 'animate-spin' : ''
                  }`}
                />
                {njavQuery ? '再検索' : 'ジャンル再取得'}
              </button>
            </div>
          </div>

          {!njavQuery &&
            (loadingNjavGenres ? (
              <div className="py-12 flex flex-col items-center justify-center gap-3 text-zinc-400">
                <Loader2 className="w-6 h-6 animate-spin text-rose-500" />
                <span className="text-sm">ジャンル一覧を取得中...</span>
              </div>
            ) : njavGenres.length > 0 ? (
              <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-6 gap-2.5">
                {njavGenres
                  .filter((g) => {
                    const q = genreFilter.trim().toLowerCase();
                    return !q || g.name.toLowerCase().includes(q) || g.slug.toLowerCase().includes(q);
                  })
                  .map((genre) => {
                    const isSelected = njavSelectedGenre?.slug === genre.slug;
                    return (
                      <button
                        key={genre.slug}
                        type="button"
                        onClick={() => onLoadNjavGenreVideos(genre, 1, njavSort)}
                        className={`flex items-center justify-between gap-2 rounded-lg border px-3 py-2 text-left transition-colors ${
                          isSelected
                            ? 'border-rose-500 bg-rose-600/15 text-white'
                            : 'border-zinc-800/90 bg-[#111520] text-zinc-300 hover:border-zinc-700 hover:text-white'
                        }`}
                      >
                        <span className="text-xs font-medium truncate">{genre.name}</span>
                        {genre.count && (
                          <span className="text-[11px] font-mono tabular-nums text-zinc-500 shrink-0">
                            {genre.count}
                          </span>
                        )}
                      </button>
                    );
                  })}
              </div>
            ) : null)}

          {(njavSelectedGenre || njavQuery || njavVideos.length > 0) &&
            renderVideoGrid(
              'njavtv',
              njavVideos,
              loadingNjavVideos,
              njavPagination,
              (nextPage) => {
                if (njavQuery) onSearchNjav(njavQuery, nextPage, njavSort);
                else if (njavSelectedGenre)
                  onLoadNjavGenreVideos(njavSelectedGenre, nextPage, njavSort);
              },
              njavQuery
                ? `「${njavQuery}」に一致する動画が見つかりませんでした。別のキーワードや品番でお試しください。`
                : '表示できる動画がありません。',
            )}
        </div>
      )}
    </section>
  );
}
