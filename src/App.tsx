import {
  Check,
  Download,
  ExternalLink,
  ListChecks,
  Loader2,
  Play,
  X,
} from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import type { FormEvent } from 'react';
import { AgeGate } from './components/AgeGate';
import { CloudflareNotice } from './components/CloudflareNotice';
import { DownloadsView } from './components/DownloadsView';
import { HlsPlayer } from './components/HlsPlayer';
import { MangaReader } from './components/MangaReader';
import { NovelReader } from './components/NovelReader';
import { PortalView } from './components/PortalView';
import { SiteBrowserView } from './components/SiteBrowserView';
import { StudyPortal } from './components/StudyPortal';
import { TermsGate } from './components/TermsGate';
import { useDownloadManager } from './hooks/useDownloadManager';
import type {
  ActiveTab,
  ConnectionConfig,
  DownloadHistoryItem,
  ExtractedVideoDetail,
  GenreItem,
  MangaCardItem,
  MangaDetail,
  NovelCardItem,
  NovelDetail,
  PaginationInfo,
  SiteId,
  SourceSite,
  VideoCardItem,
} from './types';
import { buildApiUrl, DEFAULT_WORKER_API_BASE } from './utils/apiBase';

const AGE_STORAGE_KEY = 'streamlens_age_verified_v1';
const TERMS_STORAGE_KEY = 'streamlens_terms_accepted_v1';

const EMPTY_PAGINATION: PaginationInfo = {
  currentPage: 1,
  hasNext: false,
  hasPrev: false,
};

function readSessionFlag(key: string): boolean {
  if (typeof window === 'undefined') return false;
  try {
    return window.sessionStorage.getItem(key) === 'true';
  } catch {
    return false;
  }
}

export default function App() {
  // Authentication session token strictly held in React memory (cleared on reload)
  const [authToken, setAuthToken] = useState('');

  const [ageVerified, setAgeVerified] = useState<boolean>(() =>
    readSessionFlag(AGE_STORAGE_KEY),
  );
  const [termsAccepted, setTermsAccepted] = useState<boolean>(() =>
    readSessionFlag(TERMS_STORAGE_KEY),
  );

  const [activeTab, setActiveTab] = useState<ActiveTab>('portal');
  const [activeSite, setActiveSite] = useState<SiteId>('missav');

  // Connection settings held strictly in React state (no localStorage credentials)
  const [config, setConfig] = useState<ConnectionConfig>({
    apiBaseUrl: DEFAULT_WORKER_API_BASE,
    flareSolverrUrl: '',
    userAgent: '',
  });
  const [serverHasSolver, setServerHasSolver] = useState(false);

  // MissAV state
  const [missavLoaded, setMissavLoaded] = useState(false);
  const [missavGenres, setMissavGenres] = useState<GenreItem[]>([]);
  const [missavSelectedGenre, setMissavSelectedGenre] = useState<GenreItem | null>(null);
  const [missavVideos, setMissavVideos] = useState<VideoCardItem[]>([]);
  const [missavPagination, setMissavPagination] = useState<PaginationInfo>({
    currentPage: 2,
    hasNext: false,
    hasPrev: true,
  });
  const [missavSort, setMissavSort] = useState('');
  const [missavQuery, setMissavQuery] = useState('');
  const [loadingMissav, setLoadingMissav] = useState(false);

  // njavtv state
  const [njavLoaded, setNjavLoaded] = useState(false);
  const [njavGenres, setNjavGenres] = useState<GenreItem[]>([]);
  const [njavSelectedGenre, setNjavSelectedGenre] = useState<GenreItem | null>(null);
  const [njavVideos, setNjavVideos] = useState<VideoCardItem[]>([]);
  const [njavPagination, setNjavPagination] = useState<PaginationInfo>(EMPTY_PAGINATION);
  const [njavSort, setNjavSort] = useState('');
  const [njavQuery, setNjavQuery] = useState('');
  const [loadingNjavGenres, setLoadingNjavGenres] = useState(false);
  const [loadingNjavVideos, setLoadingNjavVideos] = useState(false);

  // XVideos state
  const [xvideosLoaded, setXvideosLoaded] = useState(false);
  const [xvideosQuery, setXvideosQuery] = useState('');
  const [xvideosVideos, setXvideosVideos] = useState<VideoCardItem[]>([]);
  const [xvideosPagination, setXvideosPagination] = useState<PaginationInfo>(EMPTY_PAGINATION);
  const [loadingXvideos, setLoadingXvideos] = useState(false);

  // Jable.tv state
  const [jableLoaded, setJableLoaded] = useState(false);
  const [jableQuery, setJableQuery] = useState('');
  const [jableVideos, setJableVideos] = useState<VideoCardItem[]>([]);
  const [jablePagination, setJablePagination] = useState<PaginationInfo>(EMPTY_PAGINATION);
  const [loadingJable, setLoadingJable] = useState(false);

  // XSZ-AV state
  const [xszavLoaded, setXszavLoaded] = useState(false);
  const [xszavQuery, setXszavQuery] = useState('');
  const [xszavVideos, setXszavVideos] = useState<VideoCardItem[]>([]);
  const [xszavPagination, setXszavPagination] = useState<PaginationInfo>(EMPTY_PAGINATION);
  const [loadingXszav, setLoadingXszav] = useState(false);

  // Twrank state
  const [twrankLoaded, setTwrankLoaded] = useState(false);
  const [twrankPeriod, setTwrankPeriod] = useState('daily');
  const [twrankVideos, setTwrankVideos] = useState<VideoCardItem[]>([]);
  const [twrankPagination, setTwrankPagination] = useState<PaginationInfo>(EMPTY_PAGINATION);
  const [loadingTwrank, setLoadingTwrank] = useState(false);

  // Pornhub state
  const [pornhubLoaded, setPornhubLoaded] = useState(false);
  const [pornhubSort, setPornhubSort] = useState('');
  const [pornhubQuery, setPornhubQuery] = useState('');
  const [pornhubVideos, setPornhubVideos] = useState<VideoCardItem[]>([]);
  const [pornhubPagination, setPornhubPagination] = useState<PaginationInfo>(EMPTY_PAGINATION);
  const [loadingPornhub, setLoadingPornhub] = useState(false);

  // momon-ga state
  const [momongaLoaded, setMomongaLoaded] = useState(false);
  const [momongaCategory, setMomongaCategory] = useState('chin');
  const [momongaQuery, setMomongaQuery] = useState('');
  const [momongaItems, setMomongaItems] = useState<MangaCardItem[]>([]);
  const [momongaPagination, setMomongaPagination] = useState<PaginationInfo>(EMPTY_PAGINATION);
  const [loadingMomonga, setLoadingMomonga] = useState(false);

  // Hitomi.la state
  const [hitomiLoaded, setHitomiLoaded] = useState(false);
  const [hitomiCategory, setHitomiCategory] = useState('index');
  const [hitomiQuery, setHitomiQuery] = useState('');
  const [hitomiItems, setHitomiItems] = useState<MangaCardItem[]>([]);
  const [hitomiPagination, setHitomiPagination] = useState<PaginationInfo>(EMPTY_PAGINATION);
  const [loadingHitomi, setLoadingHitomi] = useState(false);

  // NukiBooks state
  const [nukibooksLoaded, setNukibooksLoaded] = useState(false);
  const [nukibooksCategory, setNukibooksCategory] = useState('');
  const [nukibooksType, setNukibooksType] = useState('');
  const [nukibooksQuery, setNukibooksQuery] = useState('');
  const [nukibooksItems, setNukibooksItems] = useState<MangaCardItem[]>([]);
  const [nukibooksPagination, setNukibooksPagination] = useState<PaginationInfo>(EMPTY_PAGINATION);
  const [loadingNukibooks, setLoadingNukibooks] = useState(false);

  // pashalism state
  const [pashalismLoaded, setPashalismLoaded] = useState(false);
  const [pashalismCategory, setPashalismCategory] = useState('');
  const [pashalismQuery, setPashalismQuery] = useState('');
  const [pashalismItems, setPashalismItems] = useState<MangaCardItem[]>([]);
  const [pashalismPagination, setPashalismPagination] = useState<PaginationInfo>(EMPTY_PAGINATION);
  const [loadingPashalism, setLoadingPashalism] = useState(false);

  // eropuru state
  const [eropuruLoaded, setEropuruLoaded] = useState(false);
  const [eropuruPath, setEropuruPath] = useState('/');
  const [eropuruTitle, setEropuruTitle] = useState('');
  const [eropuruSort, setEropuruSort] = useState('');
  const [eropuruCollections, setEropuruCollections] = useState<MangaCardItem[]>([]);
  const [eropuruItems, setEropuruItems] = useState<MangaCardItem[]>([]);
  const [eropuruPagination, setEropuruPagination] = useState<PaginationInfo>(EMPTY_PAGINATION);
  const [loadingEropuru, setLoadingEropuru] = useState(false);

  // nijigazo state (hybrid video or gallery)
  const [nijigazoLoaded, setNijigazoLoaded] = useState(false);
  const [nijigazoQuery, setNijigazoQuery] = useState('');
  const [nijigazoItems, setNijigazoItems] = useState<MangaCardItem[]>([]);
  const [nijigazoPagination, setNijigazoPagination] = useState<PaginationInfo>(EMPTY_PAGINATION);
  const [loadingNijigazo, setLoadingNijigazo] = useState(false);

  // h-ken.net/txt state
  const [hkenLoaded, setHkenLoaded] = useState(false);
  const [hkenMode, setHkenMode] = useState('new');
  const [hkenQuery, setHkenQuery] = useState('');
  const [hkenItems, setHkenItems] = useState<NovelCardItem[]>([]);
  const [hkenPagination, setHkenPagination] = useState<PaginationInfo>(EMPTY_PAGINATION);
  const [loadingHken, setLoadingHken] = useState(false);

  // min-h.com state
  const [minhLoaded, setMinhLoaded] = useState(false);
  const [minhCategory, setMinhCategory] = useState('');
  const [minhQuery, setMinhQuery] = useState('');
  const [minhItems, setMinhItems] = useState<NovelCardItem[]>([]);
  const [minhPagination, setMinhPagination] = useState<PaginationInfo>(EMPTY_PAGINATION);
  const [loadingMinh, setLoadingMinh] = useState(false);

  // Shared Base64 gallery reader state
  const [lastGallerySite, setLastGallerySite] = useState<
    'momonga' | 'hitomi' | 'nukibooks' | 'pashalism' | 'eropuru' | 'nijigazo'
  >('momonga');
  const [activeManga, setActiveManga] = useState<MangaDetail | null>(null);
  const [loadingMangaDetail, setLoadingMangaDetail] = useState(false);

  // Shared Novel reader state
  const [lastNovelSite, setLastNovelSite] = useState<'hken' | 'minh'>('hken');
  const [activeNovel, setActiveNovel] = useState<NovelDetail | null>(null);
  const [loadingNovelDetail, setLoadingNovelDetail] = useState(false);

  // Player state
  const [activeVideo, setActiveVideo] = useState<ExtractedVideoDetail | null>(null);
  const [loadingVideoDetail, setLoadingVideoDetail] = useState(false);
  const [directM3u8Input, setDirectM3u8Input] = useState('');

  // Shared error / Cloudflare block state
  const [cfBlock, setCfBlock] = useState<{ message: string; targetUrl?: string } | null>(null);
  const [errorMessage, setErrorMessage] = useState('');

  const buildHeaders = useCallback((): Record<string, string> => {
    const headers: Record<string, string> = {};
    if (authToken) {
      headers.Authorization = `Bearer ${authToken}`;
    }
    if (config.flareSolverrUrl.trim()) {
      headers['x-flaresolverr-url'] = config.flareSolverrUrl.trim();
    }
    if (config.userAgent.trim()) {
      headers['x-custom-ua'] = config.userAgent.trim();
    }
    return headers;
  }, [authToken, config.flareSolverrUrl, config.userAgent]);

  const apiUrl = useCallback(
    (path: string) => buildApiUrl(path, config.apiBaseUrl),
    [config.apiBaseUrl],
  );

  const downloadManager = useDownloadManager(
    buildHeaders,
    Boolean(authToken),
    config.apiBaseUrl,
  );

  useEffect(() => {
    if (typeof document !== 'undefined') {
      document.title = authToken ? 'MIST' : '中学・学習サイト';
    }
  }, [authToken]);

  useEffect(() => {
    if (!authToken) return;
    fetch(apiUrl('/api/health'))
      .then((r) => r.json())
      .then((data: { hasServerFlareSolverr?: boolean }) => {
        setServerHasSolver(Boolean(data.hasServerFlareSolverr));
      })
      .catch(() => {
        // Ignore initial health check failure
      });
  }, [apiUrl, authToken]);

  const readApiJson = useCallback(async (res: Response) => {
    if (res.status === 401) {
      setAuthToken('');
      throw new Error('認証セッションが無効になりました。再度ログインしてください。');
    }
    const rawText = await res.text();
    try {
      return JSON.parse(rawText);
    } catch {
      throw new Error(`HTTP ${res.status}: サーバー応答を解析できませんでした`);
    }
  }, []);

  const handleConfirmAge = () => {
    setAgeVerified(true);
    try {
      window.sessionStorage.setItem(AGE_STORAGE_KEY, 'true');
    } catch {
      // Ignore storage error
    }
  };

  const handleAcceptTerms = () => {
    setTermsAccepted(true);
    try {
      window.sessionStorage.setItem(TERMS_STORAGE_KEY, 'true');
    } catch {
      // Ignore storage error
    }
  };

  const handleDeclineTerms = () => {
    setAgeVerified(false);
    setTermsAccepted(false);
    try {
      window.sessionStorage.removeItem(AGE_STORAGE_KEY);
      window.sessionStorage.removeItem(TERMS_STORAGE_KEY);
    } catch {
      // Ignore storage error
    }
  };

  // --- Site Loaders ---

  const loadMissav = useCallback(
    async (opts: {
      mode?: 'genres' | 'genre' | 'search';
      genre?: GenreItem | null;
      q?: string;
      page?: number;
      sort?: string;
    }) => {
      const mode = opts.mode ?? 'genres';
      const page = opts.page ?? (mode === 'genres' ? 2 : 1);
      const sort = opts.sort ?? missavSort;
      const q = (opts.q ?? '').trim();

      setMissavLoaded(true);
      setMissavSort(sort);
      setMissavQuery(mode === 'search' ? q : '');
      setMissavSelectedGenre(mode === 'genre' ? opts.genre ?? null : null);
      setLoadingMissav(true);
      setCfBlock(null);
      setErrorMessage('');

      try {
        const params = new URLSearchParams({ mode, page: String(page) });
        if (mode === 'genre' && opts.genre?.slug) params.set('slug', opts.genre.slug);
        if (mode === 'search' && q) params.set('q', q);
        if (sort) params.set('sort', sort);

        const res = await fetch(apiUrl(`/api/sites/missav/browse?${params.toString()}`), {
          headers: buildHeaders(),
        });
        const data = await readApiJson(res);

        if (!res.ok || !data.ok) {
          if (data.cloudflareBlocked) {
            setCfBlock({ message: data.error, targetUrl: data.targetUrl });
          } else {
            setErrorMessage(data.error || 'MissAV の取得に失敗しました');
          }
          return;
        }

        if (Array.isArray(data.genres) && data.genres.length > 0) {
          setMissavGenres(data.genres);
        }
        setMissavVideos(data.videos ?? []);
        setMissavPagination(
          data.pagination ?? { currentPage: page, hasNext: false, hasPrev: page > 1 },
        );
      } catch (err) {
        setErrorMessage(err instanceof Error ? err.message : 'MissAV の通信に失敗しました');
      } finally {
        setLoadingMissav(false);
      }
    },
    [apiUrl, buildHeaders, missavSort, readApiJson],
  );

  const loadNjavGenres = useCallback(async () => {
    setNjavLoaded(true);
    setLoadingNjavGenres(true);
    setCfBlock(null);
    setErrorMessage('');

    try {
      const res = await fetch(apiUrl('/api/genres?site=njavtv'), {
        headers: buildHeaders(),
      });
      const data = await readApiJson(res);
      if (!res.ok || !data.ok) {
        if (data.cloudflareBlocked) {
          setCfBlock({ message: data.error, targetUrl: data.targetUrl });
        } else {
          setErrorMessage(data.error || 'ジャンル一覧の取得に失敗しました');
        }
        return;
      }
      setNjavGenres(data.genres ?? []);
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : 'サーバーとの通信に失敗しました');
    } finally {
      setLoadingNjavGenres(false);
    }
  }, [apiUrl, buildHeaders, readApiJson]);

  const loadNjavGenreVideos = useCallback(
    async (genre: GenreItem, page = 1, sort = njavSort) => {
      setNjavSelectedGenre(genre);
      setNjavQuery('');
      setNjavSort(sort);
      setLoadingNjavVideos(true);
      setCfBlock(null);
      setErrorMessage('');

      try {
        const params = new URLSearchParams({ site: 'njavtv' });
        if (page > 1) params.set('page', String(page));
        if (sort) params.set('sort', sort);
        const res = await fetch(
          apiUrl(`/api/genres/${encodeURIComponent(genre.slug)}?${params.toString()}`),
          { headers: buildHeaders() },
        );
        const data = await readApiJson(res);
        if (!res.ok || !data.ok) {
          if (data.cloudflareBlocked) {
            setCfBlock({ message: data.error, targetUrl: data.targetUrl });
          } else {
            setErrorMessage(data.error || '動画一覧の取得に失敗しました');
          }
          return;
        }
        setNjavVideos(data.videos ?? []);
        setNjavPagination(
          data.pagination ?? { currentPage: page, hasNext: false, hasPrev: page > 1 },
        );
      } catch (err) {
        setErrorMessage(err instanceof Error ? err.message : '動画一覧の通信に失敗しました');
      } finally {
        setLoadingNjavVideos(false);
      }
    },
    [apiUrl, buildHeaders, njavSort, readApiJson],
  );

  const searchNjav = useCallback(
    async (query: string, page = 1, sort = njavSort) => {
      const trimmed = query.trim();
      if (!trimmed) {
        setNjavQuery('');
        setNjavSelectedGenre(null);
        setNjavVideos([]);
        return;
      }

      setNjavSelectedGenre(null);
      setNjavQuery(trimmed);
      setNjavSort(sort);
      setLoadingNjavVideos(true);
      setCfBlock(null);
      setErrorMessage('');

      try {
        const params = new URLSearchParams({ q: trimmed, site: 'njavtv' });
        if (page > 1) params.set('page', String(page));
        if (sort) params.set('sort', sort);

        const res = await fetch(apiUrl(`/api/search?${params.toString()}`), {
          headers: buildHeaders(),
        });
        const data = await readApiJson(res);
        if (!res.ok || !data.ok) {
          if (data.cloudflareBlocked) {
            setCfBlock({ message: data.error, targetUrl: data.targetUrl });
          } else {
            setErrorMessage(data.error || '検索に失敗しました');
          }
          return;
        }
        setNjavVideos(data.videos ?? []);
        setNjavPagination(
          data.pagination ?? { currentPage: page, hasNext: false, hasPrev: page > 1 },
        );
      } catch (err) {
        setErrorMessage(err instanceof Error ? err.message : '検索リクエストの通信に失敗しました');
      } finally {
        setLoadingNjavVideos(false);
      }
    },
    [apiUrl, buildHeaders, njavSort, readApiJson],
  );

  const loadXvideos = useCallback(
    async (opts: { q?: string; page?: number }) => {
      const q = (opts.q ?? '').trim();
      const page = opts.page ?? 1;
      setXvideosLoaded(true);
      setXvideosQuery(q);
      setLoadingXvideos(true);
      setCfBlock(null);
      setErrorMessage('');

      try {
        const params = new URLSearchParams({ page: String(page) });
        if (q) params.set('q', q);
        const res = await fetch(apiUrl(`/api/sites/xvideos/list?${params.toString()}`), {
          headers: buildHeaders(),
        });
        const data = await readApiJson(res);
        if (!res.ok || !data.ok) {
          if (data.cloudflareBlocked) {
            setCfBlock({ message: data.error, targetUrl: data.targetUrl });
          } else {
            setErrorMessage(data.error || 'XVideos の取得に失敗しました');
          }
          return;
        }
        setXvideosVideos(data.videos ?? []);
        setXvideosPagination(
          data.pagination ?? { currentPage: page, hasNext: false, hasPrev: page > 1 },
        );
      } catch (err) {
        setErrorMessage(err instanceof Error ? err.message : 'XVideos の通信に失敗しました');
      } finally {
        setLoadingXvideos(false);
      }
    },
    [apiUrl, buildHeaders, readApiJson],
  );

  const loadJable = useCallback(
    async (opts: { q?: string; page?: number }) => {
      const q = (opts.q ?? '').trim();
      const page = opts.page ?? 1;
      setJableLoaded(true);
      setJableQuery(q);
      setLoadingJable(true);
      setCfBlock(null);
      setErrorMessage('');

      try {
        const params = new URLSearchParams({ page: String(page) });
        if (q) params.set('q', q);
        const res = await fetch(apiUrl(`/api/sites/jable/list?${params.toString()}`), {
          headers: buildHeaders(),
        });
        const data = await readApiJson(res);
        if (!res.ok || !data.ok) {
          if (data.cloudflareBlocked) {
            setCfBlock({ message: data.error, targetUrl: data.targetUrl });
          } else {
            setErrorMessage(data.error || 'Jable.tv の取得に失敗しました');
          }
          return;
        }
        setJableVideos(data.videos ?? []);
        setJablePagination(
          data.pagination ?? { currentPage: page, hasNext: false, hasPrev: page > 1 },
        );
      } catch (err) {
        setErrorMessage(err instanceof Error ? err.message : 'Jable.tv の通信に失敗しました');
      } finally {
        setLoadingJable(false);
      }
    },
    [apiUrl, buildHeaders, readApiJson],
  );

  const loadXszav = useCallback(
    async (opts: { q?: string; page?: number }) => {
      const q = (opts.q ?? '').trim();
      const page = opts.page ?? 1;
      setXszavLoaded(true);
      setXszavQuery(q);
      setLoadingXszav(true);
      setCfBlock(null);
      setErrorMessage('');

      try {
        const params = new URLSearchParams({ page: String(page) });
        if (q) params.set('q', q);
        const res = await fetch(apiUrl(`/api/sites/xszav/list?${params.toString()}`), {
          headers: buildHeaders(),
        });
        const data = await readApiJson(res);
        if (!res.ok || !data.ok) {
          if (data.cloudflareBlocked) {
            setCfBlock({ message: data.error, targetUrl: data.targetUrl });
          } else {
            setErrorMessage(data.error || 'XSZ-AV の取得に失敗しました');
          }
          return;
        }
        setXszavVideos(data.videos ?? []);
        setXszavPagination(
          data.pagination ?? { currentPage: page, hasNext: false, hasPrev: page > 1 },
        );
      } catch (err) {
        setErrorMessage(err instanceof Error ? err.message : 'XSZ-AV の通信に失敗しました');
      } finally {
        setLoadingXszav(false);
      }
    },
    [apiUrl, buildHeaders, readApiJson],
  );

  const loadTwrank = useCallback(
    async (period = 'daily', page = 1) => {
      setTwrankLoaded(true);
      setTwrankPeriod(period);
      setLoadingTwrank(true);
      setCfBlock(null);
      setErrorMessage('');

      try {
        const params = new URLSearchParams({ period, page: String(page) });
        const res = await fetch(apiUrl(`/api/sites/twrank/list?${params.toString()}`), {
          headers: buildHeaders(),
        });
        const data = await readApiJson(res);
        if (!res.ok || !data.ok) {
          if (data.cloudflareBlocked) {
            setCfBlock({ message: data.error, targetUrl: data.targetUrl });
          } else {
            setErrorMessage(data.error || 'Twrank の取得に失敗しました');
          }
          return;
        }
        setTwrankVideos(data.videos ?? []);
        setTwrankPagination(
          data.pagination ?? { currentPage: page, hasNext: false, hasPrev: page > 1 },
        );
      } catch (err) {
        setErrorMessage(err instanceof Error ? err.message : 'Twrank の通信に失敗しました');
      } finally {
        setLoadingTwrank(false);
      }
    },
    [apiUrl, buildHeaders, readApiJson],
  );

  const loadPornhub = useCallback(
    async (opts: { q?: string; sort?: string; page?: number }) => {
      const q = (opts.q ?? '').trim();
      const sort = opts.sort ?? '';
      const page = opts.page ?? 1;
      setPornhubLoaded(true);
      setPornhubQuery(q);
      setPornhubSort(sort);
      setLoadingPornhub(true);
      setCfBlock(null);
      setErrorMessage('');

      try {
        const params = new URLSearchParams({ page: String(page) });
        if (q) params.set('q', q);
        if (sort) params.set('sort', sort);
        const res = await fetch(apiUrl(`/api/sites/pornhub/list?${params.toString()}`), {
          headers: buildHeaders(),
        });
        const data = await readApiJson(res);
        if (!res.ok || !data.ok) {
          if (data.cloudflareBlocked) {
            setCfBlock({ message: data.error, targetUrl: data.targetUrl });
          } else {
            setErrorMessage(data.error || 'Pornhub の取得に失敗しました');
          }
          return;
        }
        setPornhubVideos(data.videos ?? []);
        setPornhubPagination(
          data.pagination ?? { currentPage: page, hasNext: false, hasPrev: page > 1 },
        );
      } catch (err) {
        setErrorMessage(err instanceof Error ? err.message : 'Pornhub の通信に失敗しました');
      } finally {
        setLoadingPornhub(false);
      }
    },
    [apiUrl, buildHeaders, readApiJson],
  );

  const loadMomonga = useCallback(
    async (opts: { category?: string; q?: string; page?: number }) => {
      const category = opts.category ?? 'chin';
      const q = (opts.q ?? '').trim();
      const page = opts.page ?? 1;
      setMomongaLoaded(true);
      setMomongaCategory(category);
      setMomongaQuery(q);
      setLoadingMomonga(true);
      setCfBlock(null);
      setErrorMessage('');

      try {
        const params = new URLSearchParams({ category, page: String(page) });
        if (q) params.set('q', q);
        const res = await fetch(apiUrl(`/api/sites/momon-ga/list?${params.toString()}`), {
          headers: buildHeaders(),
        });
        const data = await readApiJson(res);
        if (!res.ok || !data.ok) {
          if (data.cloudflareBlocked) {
            setCfBlock({ message: data.error, targetUrl: data.targetUrl });
          } else {
            setErrorMessage(data.error || 'momon-ga の取得に失敗しました');
          }
          return;
        }
        setMomongaItems(data.items ?? []);
        setMomongaPagination(
          data.pagination ?? { currentPage: page, hasNext: false, hasPrev: page > 1 },
        );
      } catch (err) {
        setErrorMessage(err instanceof Error ? err.message : 'momon-ga の通信に失敗しました');
      } finally {
        setLoadingMomonga(false);
      }
    },
    [apiUrl, buildHeaders, readApiJson],
  );

  const loadHitomi = useCallback(
    async (opts: { category?: string; q?: string; page?: number }) => {
      const category = opts.category ?? 'index';
      const q = (opts.q ?? '').trim();
      const page = opts.page ?? 1;
      setHitomiLoaded(true);
      setHitomiCategory(category);
      setHitomiQuery(q);
      setLoadingHitomi(true);
      setCfBlock(null);
      setErrorMessage('');

      try {
        const params = new URLSearchParams({ category, page: String(page) });
        if (q) params.set('q', q);
        const res = await fetch(apiUrl(`/api/sites/hitomi/list?${params.toString()}`), {
          headers: buildHeaders(),
        });
        const data = await readApiJson(res);
        if (!res.ok || !data.ok) {
          if (data.cloudflareBlocked) {
            setCfBlock({ message: data.error, targetUrl: data.targetUrl });
          } else {
            setErrorMessage(data.error || 'Hitomi.la の取得に失敗しました');
          }
          return;
        }
        setHitomiItems(data.items ?? []);
        setHitomiPagination(
          data.pagination ?? { currentPage: page, hasNext: false, hasPrev: page > 1 },
        );
      } catch (err) {
        setErrorMessage(err instanceof Error ? err.message : 'Hitomi.la の通信に失敗しました');
      } finally {
        setLoadingHitomi(false);
      }
    },
    [apiUrl, buildHeaders, readApiJson],
  );

  const loadNukibooks = useCallback(
    async (opts: { category?: string; type?: string; q?: string; page?: number }) => {
      const category = opts.category ?? '';
      const type = opts.type ?? '';
      const q = (opts.q ?? '').trim();
      const page = opts.page ?? 1;
      setNukibooksLoaded(true);
      setNukibooksCategory(category);
      setNukibooksType(type);
      setNukibooksQuery(q);
      setLoadingNukibooks(true);
      setCfBlock(null);
      setErrorMessage('');

      try {
        const params = new URLSearchParams({ page: String(page) });
        if (category) params.set('category', category);
        if (type) params.set('type', type);
        if (q) params.set('q', q);
        const res = await fetch(apiUrl(`/api/sites/nukibooks/list?${params.toString()}`), {
          headers: buildHeaders(),
        });
        const data = await readApiJson(res);
        if (!res.ok || !data.ok) {
          if (data.cloudflareBlocked) {
            setCfBlock({ message: data.error, targetUrl: data.targetUrl });
          } else {
            setErrorMessage(data.error || 'NukiBooks の取得に失敗しました');
          }
          return;
        }
        setNukibooksItems(data.items ?? []);
        setNukibooksPagination(
          data.pagination ?? { currentPage: page, hasNext: false, hasPrev: page > 1 },
        );
      } catch (err) {
        setErrorMessage(err instanceof Error ? err.message : 'NukiBooks の通信に失敗しました');
      } finally {
        setLoadingNukibooks(false);
      }
    },
    [apiUrl, buildHeaders, readApiJson],
  );

  const loadPashalism = useCallback(
    async (opts: { category?: string; q?: string; page?: number }) => {
      const category = opts.category ?? '';
      const q = (opts.q ?? '').trim();
      const page = opts.page ?? 1;
      setPashalismLoaded(true);
      setPashalismCategory(category);
      setPashalismQuery(q);
      setLoadingPashalism(true);
      setCfBlock(null);
      setErrorMessage('');

      try {
        const params = new URLSearchParams({ page: String(page) });
        if (category) params.set('category', category);
        if (q) params.set('q', q);
        const res = await fetch(apiUrl(`/api/sites/pashalism/list?${params.toString()}`), {
          headers: buildHeaders(),
        });
        const data = await readApiJson(res);
        if (!res.ok || !data.ok) {
          if (data.cloudflareBlocked) {
            setCfBlock({ message: data.error, targetUrl: data.targetUrl });
          } else {
            setErrorMessage(data.error || 'ぱしゃりずむの取得に失敗しました');
          }
          return;
        }
        setPashalismItems(data.items ?? []);
        setPashalismPagination(
          data.pagination ?? { currentPage: page, hasNext: false, hasPrev: page > 1 },
        );
      } catch (err) {
        setErrorMessage(
          err instanceof Error ? err.message : 'ぱしゃりずむの通信に失敗しました',
        );
      } finally {
        setLoadingPashalism(false);
      }
    },
    [apiUrl, buildHeaders, readApiJson],
  );

  const loadEropuru = useCallback(
    async (opts: { path?: string; p?: number; s?: string }) => {
      const path = opts.path ?? '/';
      const p = opts.p ?? 1;
      const s = opts.s ?? '';
      setEropuruLoaded(true);
      setEropuruPath(path);
      setEropuruSort(s);
      setLoadingEropuru(true);
      setCfBlock(null);
      setErrorMessage('');

      try {
        const params = new URLSearchParams({ path, p: String(p) });
        if (s) params.set('s', s);
        const res = await fetch(apiUrl(`/api/sites/eropuru/list?${params.toString()}`), {
          headers: buildHeaders(),
        });
        const data = await readApiJson(res);
        if (!res.ok || !data.ok) {
          if (data.cloudflareBlocked) {
            setCfBlock({ message: data.error, targetUrl: data.targetUrl });
          } else {
            setErrorMessage(data.error || 'エロプルの取得に失敗しました');
          }
          return;
        }
        setEropuruTitle(data.pageTitle ?? '');
        setEropuruCollections(data.collections ?? []);
        setEropuruItems(data.items ?? []);
        setEropuruPagination(
          data.pagination ?? { currentPage: p, hasNext: false, hasPrev: p > 1 },
        );
      } catch (err) {
        setErrorMessage(err instanceof Error ? err.message : 'エロプルの通信に失敗しました');
      } finally {
        setLoadingEropuru(false);
      }
    },
    [apiUrl, buildHeaders, readApiJson],
  );

  const loadNijigazo = useCallback(
    async (opts: { q?: string; page?: number }) => {
      const q = (opts.q ?? '').trim();
      const page = opts.page ?? 1;
      setNijigazoLoaded(true);
      setNijigazoQuery(q);
      setLoadingNijigazo(true);
      setCfBlock(null);
      setErrorMessage('');

      try {
        const params = new URLSearchParams({ page: String(page) });
        if (q) params.set('q', q);
        const res = await fetch(apiUrl(`/api/sites/nijigazo/list?${params.toString()}`), {
          headers: buildHeaders(),
        });
        const data = await readApiJson(res);
        if (!res.ok || !data.ok) {
          if (data.cloudflareBlocked) {
            setCfBlock({ message: data.error, targetUrl: data.targetUrl });
          } else {
            setErrorMessage(data.error || '虹画像の取得に失敗しました');
          }
          return;
        }
        setNijigazoItems(data.items ?? []);
        setNijigazoPagination(
          data.pagination ?? { currentPage: page, hasNext: false, hasPrev: page > 1 },
        );
      } catch (err) {
        setErrorMessage(err instanceof Error ? err.message : '虹画像の通信に失敗しました');
      } finally {
        setLoadingNijigazo(false);
      }
    },
    [apiUrl, buildHeaders, readApiJson],
  );

  const loadHken = useCallback(
    async (opts: { mode?: string; q?: string; page?: number }) => {
      const mode = opts.mode ?? 'new';
      const q = (opts.q ?? '').trim();
      const page = opts.page ?? 1;
      setHkenLoaded(true);
      setHkenMode(mode);
      setHkenQuery(q);
      setLoadingHken(true);
      setCfBlock(null);
      setErrorMessage('');

      try {
        const params = new URLSearchParams({ mode, page: String(page) });
        if (q) params.set('q', q);
        const res = await fetch(apiUrl(`/api/sites/hken/list?${params.toString()}`), {
          headers: buildHeaders(),
        });
        const data = await readApiJson(res);
        if (!res.ok || !data.ok) {
          setErrorMessage(data.error || 'エチケンの取得に失敗しました');
          return;
        }
        setHkenItems(data.items ?? []);
        setHkenPagination(
          data.pagination ?? { currentPage: page, hasNext: false, hasPrev: page > 1 },
        );
      } catch (err) {
        setErrorMessage(err instanceof Error ? err.message : 'エチケンの通信に失敗しました');
      } finally {
        setLoadingHken(false);
      }
    },
    [apiUrl, buildHeaders, readApiJson],
  );

  const loadMinh = useCallback(
    async (opts: { category?: string; q?: string; page?: number }) => {
      const category = opts.category ?? '';
      const q = (opts.q ?? '').trim();
      const page = opts.page ?? 1;
      setMinhLoaded(true);
      setMinhCategory(category);
      setMinhQuery(q);
      setLoadingMinh(true);
      setCfBlock(null);
      setErrorMessage('');

      try {
        const params = new URLSearchParams({ page: String(page) });
        if (category) params.set('category', category);
        if (q) params.set('q', q);
        const res = await fetch(apiUrl(`/api/sites/minh/list?${params.toString()}`), {
          headers: buildHeaders(),
        });
        const data = await readApiJson(res);
        if (!res.ok || !data.ok) {
          if (data.cloudflareBlocked) {
            setCfBlock({ message: data.error, targetUrl: data.targetUrl });
          } else {
            setErrorMessage(data.error || 'min-h.com の取得に失敗しました');
          }
          return;
        }
        setMinhItems(data.items ?? []);
        setMinhPagination(
          data.pagination ?? { currentPage: page, hasNext: false, hasPrev: page > 1 },
        );
      } catch (err) {
        setErrorMessage(err instanceof Error ? err.message : 'min-h.com の通信に失敗しました');
      } finally {
        setLoadingMinh(false);
      }
    },
    [apiUrl, buildHeaders, readApiJson],
  );

  const ensureSiteLoaded = useCallback(
    (site: SiteId) => {
      if (site === 'missav' && !missavLoaded) {
        void loadMissav({ mode: 'genres', page: 2 });
      } else if (site === 'xvideos' && !xvideosLoaded) {
        void loadXvideos({ page: 1 });
      } else if (site === 'jable' && !jableLoaded) {
        void loadJable({ page: 1 });
      } else if (site === 'xszav' && !xszavLoaded) {
        void loadXszav({ page: 1 });
      } else if (site === 'twrank' && !twrankLoaded) {
        void loadTwrank('daily', 1);
      } else if (site === 'pornhub' && !pornhubLoaded) {
        void loadPornhub({ page: 1 });
      } else if (site === 'momonga' && !momongaLoaded) {
        void loadMomonga({ category: 'chin', page: 1 });
      } else if (site === 'hitomi' && !hitomiLoaded) {
        void loadHitomi({ category: 'index', page: 1 });
      } else if (site === 'nukibooks' && !nukibooksLoaded) {
        void loadNukibooks({ category: '', type: '', page: 1 });
      } else if (site === 'pashalism' && !pashalismLoaded) {
        void loadPashalism({ category: '', page: 1 });
      } else if (site === 'eropuru' && !eropuruLoaded) {
        void loadEropuru({ path: '/', p: 1, s: '' });
      } else if (site === 'nijigazo' && !nijigazoLoaded) {
        void loadNijigazo({ page: 1 });
      } else if (site === 'hken' && !hkenLoaded) {
        void loadHken({ mode: 'new', page: 1 });
      } else if (site === 'minh' && !minhLoaded) {
        void loadMinh({ category: '', page: 1 });
      } else if (site === 'njavtv' && !njavLoaded) {
        void loadNjavGenres();
      }
    },
    [
      missavLoaded,
      xvideosLoaded,
      jableLoaded,
      xszavLoaded,
      twrankLoaded,
      pornhubLoaded,
      momongaLoaded,
      hitomiLoaded,
      nukibooksLoaded,
      pashalismLoaded,
      eropuruLoaded,
      nijigazoLoaded,
      hkenLoaded,
      minhLoaded,
      njavLoaded,
      loadMissav,
      loadXvideos,
      loadJable,
      loadXszav,
      loadTwrank,
      loadPornhub,
      loadMomonga,
      loadHitomi,
      loadNukibooks,
      loadPashalism,
      loadEropuru,
      loadNijigazo,
      loadHken,
      loadMinh,
      loadNjavGenres,
    ],
  );

  const handleSelectSite = (site: SiteId) => {
    setActiveSite(site);
    setActiveTab('browse');
    setErrorMessage('');
    setCfBlock(null);
    ensureSiteLoaded(site);
  };

  // --- Video, Gallery & Novel Openers ---

  const openVideoForPlayback = async (site: SiteId, video: VideoCardItem) => {
    setLoadingVideoDetail(true);
    setCfBlock(null);
    setErrorMessage('');
    setActiveTab('player');

    try {
      const params = new URLSearchParams({ site });
      if (video.url && video.url.startsWith('https://')) {
        params.set('url', video.url);
      }
      if (video.slug) {
        params.set('slug', video.slug);
      }
      const res = await fetch(apiUrl(`/api/video?${params.toString()}`), {
        headers: buildHeaders(),
      });
      const data = await readApiJson(res);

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
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : '動画ページの解析通信に失敗しました');
    } finally {
      setLoadingVideoDetail(false);
    }
  };

  const openGallery = async (
    site: 'momonga' | 'hitomi' | 'nukibooks' | 'pashalism' | 'eropuru',
    item: MangaCardItem,
  ) => {
    setLastGallerySite(site);
    setLoadingMangaDetail(true);
    setCfBlock(null);
    setErrorMessage('');
    setActiveTab('manga');

    const routeSite = site === 'momonga' ? 'momon-ga' : site;
    try {
      const params = new URLSearchParams({ url: item.url });
      if (item.id) params.set('id', item.id);
      const res = await fetch(apiUrl(`/api/sites/${routeSite}/detail?${params.toString()}`), {
        headers: buildHeaders(),
      });
      const data = await readApiJson(res);

      if (!res.ok || !data.ok) {
        if (data.cloudflareBlocked) {
          setCfBlock({ message: data.error, targetUrl: data.targetUrl });
        } else {
          setErrorMessage(data.error || '画像の読み込みに失敗しました');
        }
        return;
      }

      setActiveManga(data.manga as MangaDetail);
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : 'ギャラリーページの解析通信に失敗しました');
    } finally {
      setLoadingMangaDetail(false);
    }
  };

  const openNijigazo = async (item: MangaCardItem) => {
    setLoadingMangaDetail(true);
    setCfBlock(null);
    setErrorMessage('');
    setActiveTab('manga');

    try {
      const params = new URLSearchParams({ url: item.url });
      const res = await fetch(apiUrl(`/api/sites/nijigazo/detail?${params.toString()}`), {
        headers: buildHeaders(),
      });
      const data = await readApiJson(res);

      if (!res.ok || !data.ok) {
        if (data.cloudflareBlocked) {
          setCfBlock({ message: data.error, targetUrl: data.targetUrl });
        } else {
          setErrorMessage(data.error || '虹画像ページの読み込みに失敗しました');
        }
        return;
      }

      if (data.mode === 'video' && data.video?.streams?.length > 0) {
        const detail = data.video as ExtractedVideoDetail;
        if (!detail.poster && item.thumbnail) {
          detail.poster = item.thumbnail;
        }
        setActiveVideo(detail);
        setActiveTab('player');
      } else {
        setLastGallerySite('nijigazo');
        setActiveManga(data.manga as MangaDetail);
        setActiveTab('manga');
      }
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : '虹画像ページの解析通信に失敗しました');
    } finally {
      setLoadingMangaDetail(false);
    }
  };

  const openNovel = async (site: 'hken' | 'minh', item: NovelCardItem) => {
    setLastNovelSite(site);
    setLoadingNovelDetail(true);
    setCfBlock(null);
    setErrorMessage('');
    setActiveTab('novel');

    try {
      const params = new URLSearchParams({ url: item.url });
      if (item.id) params.set('id', item.id);
      const res = await fetch(apiUrl(`/api/sites/${site}/detail?${params.toString()}`), {
        headers: buildHeaders(),
      });
      const data = await readApiJson(res);

      if (!res.ok || !data.ok) {
        if (data.cloudflareBlocked) {
          setCfBlock({ message: data.error, targetUrl: data.targetUrl });
        } else {
          setErrorMessage(data.error || '小説ページの読み込みに失敗しました');
        }
        return;
      }

      setActiveNovel(data.novel as NovelDetail);
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : '小説ページの解析通信に失敗しました');
    } finally {
      setLoadingNovelDetail(false);
    }
  };

  const enqueueVideoCardDownload = (site: SiteId, video: VideoCardItem) => {
    const sourceSite: SourceSite | undefined =
      video.site ?? (site === 'missav' || site === 'njavtv' ? site : undefined);

    downloadManager.enqueueDownload({
      title: video.title,
      code: video.code,
      slug: video.slug,
      site: sourceSite,
      pageUrl: video.url || undefined,
      thumbnail: video.thumbnail,
      qualityLabel:
        site === 'twrank' || site === 'xvideos' || site === 'nijigazo'
          ? 'HTML5 MP4'
          : '最高画質',
      filenameBase: video.code || video.slug,
    });
  };

  const handlePlayHistoryItem = (item: DownloadHistoryItem) => {
    if (item.m3u8Url) {
      setErrorMessage('');
      const isMp4 = /\.mp4(\?|$)/i.test(item.m3u8Url);
      setActiveVideo({
        slug: item.slug || 'history-hls',
        code: item.code || (isMp4 ? 'MP4' : 'HLS'),
        title: item.title || item.filename,
        poster: '',
        duration: '',
        releaseDate: '',
        actresses: [],
        genres: [],
        maker: '',
        description: '',
        sourceUrl: item.pageUrl || item.m3u8Url,
        site: item.site,
        streams: [
          {
            label: item.qualityLabel || (isMp4 ? 'Direct MP4' : 'HLS (.m3u8)'),
            quality: item.qualityLabel || 'auto',
            url: item.m3u8Url,
            type: isMp4 ? 'mp4' : 'hls',
            sourceType: 'direct',
          },
        ],
      });
      setActiveTab('player');
      return;
    }

    if (item.slug || item.pageUrl) {
      let siteGuess: SiteId = item.site ?? 'njavtv';
      let urlGuess =
        item.pageUrl ||
        `https://${siteGuess === 'missav' ? 'missav.ws' : 'njavtv.com'}/ja/${item.slug}`;
      if (item.pageUrl?.includes('twrank.net') || item.code.startsWith('TW-')) {
        siteGuess = 'twrank';
        urlGuess = item.pageUrl || `https://twrank.net/videos/${encodeURIComponent(item.slug || '')}`;
      } else if (item.pageUrl?.includes('pornhub.com') || item.code.startsWith('PH-')) {
        siteGuess = 'pornhub';
        urlGuess =
          item.pageUrl ||
          `https://jp.pornhub.com/view_video.php?viewkey=${encodeURIComponent(item.slug || '')}`;
      } else if (item.pageUrl?.includes('xvideos.com') || item.code.startsWith('XV-')) {
        siteGuess = 'xvideos';
        urlGuess =
          item.pageUrl ||
          `https://www.xvideos.com/video.${encodeURIComponent(item.slug || '')}/video`;
      } else if (item.pageUrl?.includes('jable.tv')) {
        siteGuess = 'jable';
        urlGuess =
          item.pageUrl || `https://jable.tv/videos/${encodeURIComponent(item.slug || '')}/`;
      } else if (item.pageUrl?.includes('xsz-av.com')) {
        siteGuess = 'xszav';
        urlGuess = item.pageUrl || '';
      } else if (item.pageUrl?.includes('niji-gazo.com')) {
        siteGuess = 'nijigazo';
        urlGuess = item.pageUrl || '';
      }
      void openVideoForPlayback(siteGuess, {
        slug: item.slug || 'video',
        code: item.code,
        title: item.title,
        thumbnail: '',
        duration: '',
        url: urlGuess,
        site: item.site,
      });
    }
  };

  const handleDirectM3u8Play = (e: FormEvent) => {
    e.preventDefault();
    const url = directM3u8Input.trim();
    if (!url) return;

    setErrorMessage('');
    const isMp4 = /\.mp4(\?|$)/i.test(url);
    setActiveVideo({
      slug: isMp4 ? 'direct-mp4' : 'direct-hls',
      code: isMp4 ? 'DIRECT-MP4' : 'DIRECT-HLS',
      title: url.split('/').slice(-2).join('/') || 'Direct Stream',
      poster: '',
      duration: '',
      releaseDate: '',
      actresses: [],
      genres: [],
      maker: '',
      description: '直接指定されたストリームURL',
      sourceUrl: url,
      streams: [
        {
          label: isMp4 ? 'Direct MP4 (HTML5)' : 'Direct HLS (.m3u8)',
          quality: 'auto',
          url,
          type: isMp4 ? 'mp4' : 'hls',
          sourceType: 'direct',
        },
      ],
    });
  };

  // Initial Study Portal Gate (renders normally as study portal until unlocked via Login)
  if (!authToken) {
    return (
      <StudyPortal
        apiBaseUrl={config.apiBaseUrl}
        onLoginSuccess={(token: string) => setAuthToken(token)}
      />
    );
  }

  if (!ageVerified) {
    return <AgeGate onConfirm={handleConfirmAge} />;
  }

  if (!termsAccepted) {
    return <TermsGate onAccept={handleAcceptTerms} onDecline={handleDeclineTerms} />;
  }

  const navItems: Array<{ id: ActiveTab; label: string; count?: number }> = [
    { id: 'portal', label: 'サイト一覧' },
    { id: 'browse', label: '動画・漫画・小説' },
    { id: 'downloads', label: 'キュー・履歴', count: downloadManager.queue.length },
    { id: 'settings', label: '接続設定' },
  ];

  const handleNavClick = (tab: ActiveTab) => {
    setActiveTab(tab);
    setErrorMessage('');
    setCfBlock(null);
    if (tab === 'browse') {
      ensureSiteLoaded(activeSite);
    }
  };

  const latestReadyFile = downloadManager.latestReadyFile;
  const latestSavingState = latestReadyFile
    ? downloadManager.savingStates[latestReadyFile.id]
    : undefined;

  return (
    <div className="min-h-screen bg-[#0A0D14] text-zinc-100 flex flex-col">
      {/* 3-Zone Top Bar Contract (Desktop) + Clean Scrollable Mobile Nav */}
      <header className="md:sticky md:top-0 z-30 border-b border-zinc-800/80 bg-[#0A0D14]/95 backdrop-blur-md">
        <div className="mx-auto max-w-[1440px] flex items-center justify-between gap-4 md:gap-8 px-4 md:px-6 py-3">
          {/* Zone 1: Single-element Brand Wordmark */}
          <button
            type="button"
            onClick={() => handleNavClick('portal')}
            className="text-lg font-bold tracking-widest text-white whitespace-nowrap shrink-0 focus:outline-none focus-visible:ring-2 focus-visible:ring-rose-500 rounded"
          >
            MIST
          </button>

          {/* Zone 2: Desktop single-line text nav links */}
          <nav className="hidden md:flex items-center gap-6" aria-label="メインナビゲーション">
            {navItems.map((item) => {
              const isActive =
                activeTab === item.id ||
                ((activeTab === 'manga' || activeTab === 'novel') && item.id === 'browse');
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => handleNavClick(item.id)}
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
            const isActive =
              activeTab === item.id ||
              ((activeTab === 'manga' || activeTab === 'novel') && item.id === 'browse');
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => handleNavClick(item.id)}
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

        {/* PORTAL TAB */}
        {activeTab === 'portal' && (
          <PortalView
            onSelectSite={handleSelectSite}
            onSelectTab={(tab) => handleNavClick(tab)}
          />
        )}

        {/* BROWSE TAB (Multi-Site) */}
        {activeTab === 'browse' && (
          <SiteBrowserView
            activeSite={activeSite}
            onSelectSite={handleSelectSite}
            apiBaseUrl={config.apiBaseUrl}
            queue={downloadManager.queue}
            onPlayVideo={(site, video) => void openVideoForPlayback(site, video)}
            onEnqueueVideo={enqueueVideoCardDownload}
            missavGenres={missavGenres}
            missavSelectedGenre={missavSelectedGenre}
            missavVideos={missavVideos}
            missavPagination={missavPagination}
            missavSort={missavSort}
            missavQuery={missavQuery}
            loadingMissav={loadingMissav}
            onLoadMissav={(opts) => void loadMissav(opts)}
            njavGenres={njavGenres}
            njavSelectedGenre={njavSelectedGenre}
            njavVideos={njavVideos}
            njavPagination={njavPagination}
            njavSort={njavSort}
            njavQuery={njavQuery}
            loadingNjavGenres={loadingNjavGenres}
            loadingNjavVideos={loadingNjavVideos}
            onRefreshNjavGenres={() => void loadNjavGenres()}
            onLoadNjavGenreVideos={(genre, page, sort) =>
              void loadNjavGenreVideos(genre, page, sort)
            }
            onSearchNjav={(q, page, sort) => void searchNjav(q, page, sort)}
            twrankPeriod={twrankPeriod}
            twrankVideos={twrankVideos}
            twrankPagination={twrankPagination}
            loadingTwrank={loadingTwrank}
            onLoadTwrank={(period, page) => void loadTwrank(period, page)}
            pornhubSort={pornhubSort}
            pornhubQuery={pornhubQuery}
            pornhubVideos={pornhubVideos}
            pornhubPagination={pornhubPagination}
            loadingPornhub={loadingPornhub}
            onLoadPornhub={(opts) => void loadPornhub(opts)}
            momongaCategory={momongaCategory}
            momongaQuery={momongaQuery}
            momongaItems={momongaItems}
            momongaPagination={momongaPagination}
            loadingMomonga={loadingMomonga}
            onLoadMomonga={(opts) => void loadMomonga(opts)}
            hitomiCategory={hitomiCategory}
            hitomiQuery={hitomiQuery}
            hitomiItems={hitomiItems}
            hitomiPagination={hitomiPagination}
            loadingHitomi={loadingHitomi}
            onLoadHitomi={(opts) => void loadHitomi(opts)}
            nukibooksCategory={nukibooksCategory}
            nukibooksType={nukibooksType}
            nukibooksQuery={nukibooksQuery}
            nukibooksItems={nukibooksItems}
            nukibooksPagination={nukibooksPagination}
            loadingNukibooks={loadingNukibooks}
            onLoadNukibooks={(opts) => void loadNukibooks(opts)}
            pashalismCategory={pashalismCategory}
            pashalismQuery={pashalismQuery}
            pashalismItems={pashalismItems}
            pashalismPagination={pashalismPagination}
            loadingPashalism={loadingPashalism}
            onLoadPashalism={(opts) => void loadPashalism(opts)}
            eropuruPath={eropuruPath}
            eropuruTitle={eropuruTitle}
            eropuruSort={eropuruSort}
            eropuruCollections={eropuruCollections}
            eropuruItems={eropuruItems}
            eropuruPagination={eropuruPagination}
            loadingEropuru={loadingEropuru}
            onLoadEropuru={(opts) => void loadEropuru(opts)}
            onOpenGallery={(site, item) => void openGallery(site, item)}
            xvideosQuery={xvideosQuery}
            xvideosVideos={xvideosVideos}
            xvideosPagination={xvideosPagination}
            loadingXvideos={loadingXvideos}
            onLoadXvideos={(opts) => void loadXvideos(opts)}
            jableQuery={jableQuery}
            jableVideos={jableVideos}
            jablePagination={jablePagination}
            loadingJable={loadingJable}
            onLoadJable={(opts) => void loadJable(opts)}
            xszavQuery={xszavQuery}
            xszavVideos={xszavVideos}
            xszavPagination={xszavPagination}
            loadingXszav={loadingXszav}
            onLoadXszav={(opts) => void loadXszav(opts)}
            nijigazoQuery={nijigazoQuery}
            nijigazoItems={nijigazoItems}
            nijigazoPagination={nijigazoPagination}
            loadingNijigazo={loadingNijigazo}
            onLoadNijigazo={(opts) => void loadNijigazo(opts)}
            onOpenNijigazo={(item) => void openNijigazo(item)}
            hkenMode={hkenMode}
            hkenQuery={hkenQuery}
            hkenItems={hkenItems}
            hkenPagination={hkenPagination}
            loadingHken={loadingHken}
            onLoadHken={(opts) => void loadHken(opts)}
            minhCategory={minhCategory}
            minhQuery={minhQuery}
            minhItems={minhItems}
            minhPagination={minhPagination}
            loadingMinh={loadingMinh}
            onLoadMinh={(opts) => void loadMinh(opts)}
            onOpenNovel={(site, item) => void openNovel(site, item)}
          />
        )}

        {/* MANGA & IMAGE GALLERY READER TAB */}
        {activeTab === 'manga' && (
          <MangaReader
            manga={activeManga}
            loading={loadingMangaDetail}
            onBackToList={() => {
              setActiveSite(lastGallerySite);
              setActiveTab('browse');
              ensureSiteLoaded(lastGallerySite);
            }}
            buildHeaders={buildHeaders}
            apiBaseUrl={config.apiBaseUrl}
          />
        )}

        {/* NOVEL READER TAB */}
        {activeTab === 'novel' && (
          <NovelReader
            novel={activeNovel}
            loading={loadingNovelDetail}
            onBackToList={() => {
              setActiveSite(lastNovelSite);
              setActiveTab('browse');
              ensureSiteLoaded(lastNovelSite);
            }}
          />
        )}

        {/* PLAYER TAB */}
        {activeTab === 'player' && (
          <section className="space-y-8">
            {/* Quick Direct M3U8 / MP4 Loader */}
            <form
              onSubmit={handleDirectM3u8Play}
              className="flex flex-wrap items-center gap-3 rounded-xl border border-zinc-800/80 bg-[#111520] p-3.5"
            >
              <input
                type="url"
                value={directM3u8Input}
                onChange={(e) => setDirectM3u8Input(e.target.value)}
                placeholder="抽出した .m3u8 または .mp4 URL を直接入力して再生..."
                className="flex-1 min-w-[260px] rounded-lg border border-zinc-800 bg-[#0A0D14] px-3.5 py-2 text-xs font-mono text-zinc-100 placeholder:text-zinc-600 focus:outline-none focus-visible:ring-2 focus-visible:ring-rose-500"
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
              <div className="aspect-video w-full rounded-xl border border-zinc-800/80 bg-[#111520] flex flex-col items-center justify-center gap-3 text-zinc-400">
                <Loader2 className="w-7 h-7 animate-spin text-rose-500" />
                <span className="text-sm">動画ページからストリームを抽出中...</span>
              </div>
            ) : (
              <div className="grid grid-cols-1 lg:grid-cols-3 gap-8 items-start">
                {/* Main 16:9 Player Column */}
                <div className="lg:col-span-2 space-y-5">
                  {(() => {
                    const readyFileForCurrent = activeVideo
                      ? (() => {
                          const match = downloadManager.history.find(
                            (h) =>
                              h.status === 'completed' &&
                              ((activeVideo.slug && h.slug === activeVideo.slug) ||
                                (activeVideo.sourceUrl && h.pageUrl === activeVideo.sourceUrl) ||
                                activeVideo.streams.some((s) => s.url === h.m3u8Url)) &&
                              Boolean(downloadManager.readyFiles[h.id]),
                          );
                          return match ? downloadManager.readyFiles[match.id] : null;
                        })()
                      : null;

                    return (
                      <HlsPlayer
                        streams={activeVideo?.streams ?? []}
                        poster={activeVideo?.poster}
                        title={activeVideo?.title}
                        code={activeVideo?.code}
                        slug={activeVideo?.slug}
                        site={activeVideo?.site}
                        pageUrl={activeVideo?.sourceUrl}
                        filenameBase={activeVideo?.code || activeVideo?.slug}
                        apiBaseUrl={config.apiBaseUrl}
                        buildHeaders={buildHeaders}
                        queue={downloadManager.queue}
                        readyFileForCurrent={readyFileForCurrent}
                        savingStateForCurrent={
                          readyFileForCurrent
                            ? downloadManager.savingStates[readyFileForCurrent.id] ?? null
                            : null
                        }
                        onEnqueueDownload={(input) => {
                          downloadManager.enqueueDownload({
                            ...input,
                            pageUrl: input.pageUrl || activeVideo?.sourceUrl,
                          });
                        }}
                        onCancelDownload={downloadManager.cancelDownload}
                        onSaveReadyFile={(rf) => void downloadManager.saveReadyFile(rf)}
                        onOpenDownloadsTab={() => setActiveTab('downloads')}
                      />
                    );
                  })()}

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
                <aside className="space-y-6 rounded-xl border border-zinc-800/80 bg-[#111520] p-5">
                  <div className="space-y-3">
                    <h2 className="text-sm font-semibold text-white">抽出されたストリーム</h2>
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
                                      site: activeVideo.site,
                                      pageUrl: activeVideo.sourceUrl,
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
                          ? 'このページからはストリーム URL を検出できませんでした。'
                          : '動画を選択すると抽出されたストリーム一覧が表示されます。'}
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
                              const targetSite = activeVideo.site === 'missav' ? 'missav' : 'njavtv';
                              setActiveSite(targetSite);
                              setActiveTab('browse');
                              if (targetSite === 'missav') {
                                void loadMissav({ mode: 'search', q: name, page: 1 });
                              } else {
                                void searchNjav(name, 1, njavSort);
                              }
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
                              const targetSite = g.site ?? (activeVideo.site === 'missav' ? 'missav' : 'njavtv');
                              setActiveSite(targetSite);
                              setActiveTab('browse');
                              if (targetSite === 'missav') {
                                void loadMissav({ mode: 'genre', genre: g, page: 1 });
                              } else {
                                void loadNjavGenreVideos(g, 1, njavSort);
                              }
                            }}
                            className="rounded-md border border-zinc-800 bg-[#0A0D14] px-2.5 py-1 text-xs text-zinc-300 hover:border-rose-500/60 hover:text-white transition-colors"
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
            savingStates={downloadManager.savingStates}
            onCancel={downloadManager.cancelDownload}
            onRetry={downloadManager.retryHistoryItem}
            onPlayHistory={handlePlayHistoryItem}
            onSaveReadyFile={(rf) => void downloadManager.saveReadyFile(rf)}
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
                外部APIベースURL（任意）や、MissAV / Jable.tv / njavtv 側の Cloudflare Managed Challenge を通過するための FlareSolverr エンドポイント・User-Agent を指定できます。
              </p>
            </div>

            <div className="rounded-xl border border-zinc-800/80 bg-[#111520] p-5 space-y-4">
              <div className="space-y-2">
                <label htmlFor="api-base-url" className="block text-sm font-medium text-zinc-200">
                  外部プロキシAPIベースURL（空欄でローカルサーバーを使用）
                </label>
                <div className="flex flex-wrap gap-2">
                  <input
                    id="api-base-url"
                    type="url"
                    value={config.apiBaseUrl}
                    onChange={(e) =>
                      setConfig((prev) => ({ ...prev, apiBaseUrl: e.target.value }))
                    }
                    placeholder="http://localhost:3000 (空欄時は同一オリジン)"
                    className="flex-1 min-w-[240px] rounded-lg border border-zinc-800 bg-[#0A0D14] px-4 py-2.5 text-sm font-mono text-zinc-100 placeholder:text-zinc-600 focus:outline-none focus-visible:ring-2 focus-visible:ring-rose-500"
                  />
                  <button
                    type="button"
                    onClick={() => setConfig((prev) => ({ ...prev, apiBaseUrl: '' }))}
                    className="rounded-lg border border-zinc-700 bg-zinc-900 px-3 py-2 text-xs font-medium text-zinc-200 hover:bg-zinc-800 whitespace-nowrap"
                  >
                    ローカルAPIを使用
                  </button>
                </div>
              </div>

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
                  className="w-full rounded-lg border border-zinc-800 bg-[#0A0D14] px-4 py-2.5 text-sm font-mono text-zinc-100 placeholder:text-zinc-600 focus:outline-none focus-visible:ring-2 focus-visible:ring-rose-500"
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
                  className="w-full rounded-lg border border-zinc-800 bg-[#0A0D14] px-4 py-2.5 text-xs font-mono text-zinc-100 placeholder:text-zinc-600 focus:outline-none focus-visible:ring-2 focus-visible:ring-rose-500"
                />
              </div>

              <div className="pt-2 flex items-center gap-3">
                <button
                  type="button"
                  onClick={() => {
                    setActiveTab('browse');
                    ensureSiteLoaded(activeSite);
                  }}
                  className="rounded-lg bg-rose-600 px-4 py-2 text-xs font-semibold text-white hover:bg-rose-500 transition-colors whitespace-nowrap shrink-0"
                >
                  設定を適用して一覧へ戻る
                </button>
                <button
                  type="button"
                  onClick={() =>
                    setConfig({
                      apiBaseUrl: DEFAULT_WORKER_API_BASE,
                      flareSolverrUrl: '',
                      userAgent: '',
                    })
                  }
                  className="rounded-lg border border-zinc-700 bg-zinc-900 px-4 py-2 text-xs font-medium text-zinc-300 hover:text-white transition-colors whitespace-nowrap shrink-0"
                >
                  リセット
                </button>
              </div>
            </div>
          </section>
        )}
      </main>

      {/* Background Download Mini Dock */}
      {activeTab !== 'downloads' &&
        (downloadManager.activeItem ||
          (downloadManager.latestReadyHistoryItem && latestReadyFile)) && (
          <div className="sticky bottom-3 z-30 mx-auto w-full max-w-[1440px] px-4 md:px-6 pointer-events-none">
            <div className="pointer-events-auto ml-auto max-w-xl rounded-xl border border-zinc-800 bg-[#111520]/95 backdrop-blur-md p-3.5 shadow-2xl space-y-2">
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
                latestReadyFile && (
                  <div className="flex flex-wrap items-center justify-between gap-2.5 text-xs">
                    <div className="min-w-0 flex-1">
                      <span className="text-emerald-300 font-medium">MP4完了: </span>
                      <span className="text-zinc-200 font-mono truncate">
                        {latestReadyFile.filename}
                      </span>
                    </div>
                    <div className="flex flex-wrap items-center gap-2 shrink-0">
                      {latestSavingState?.status === 'saving' ? (
                        <button
                          type="button"
                          disabled
                          className="inline-flex items-center gap-1 rounded-md bg-emerald-700/80 px-3 py-1.5 text-xs font-semibold text-white cursor-wait whitespace-nowrap"
                        >
                          <Loader2 className="w-3.5 h-3.5 animate-spin" />
                          保存中 {latestSavingState.progress}%
                        </button>
                      ) : latestSavingState?.status === 'ready' && latestSavingState.blobUrl ? (
                        <a
                          href={latestSavingState.blobUrl}
                          download={latestReadyFile.filename}
                          className="inline-flex items-center gap-1 rounded-md bg-emerald-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-emerald-500 transition-colors whitespace-nowrap"
                        >
                          <Download className="w-3.5 h-3.5" />
                          保存（再実行）
                        </a>
                      ) : (
                        <button
                          type="button"
                          onClick={() => void downloadManager.saveReadyFile(latestReadyFile)}
                          className="inline-flex items-center gap-1 rounded-md bg-emerald-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-emerald-500 transition-colors whitespace-nowrap"
                        >
                          <Download className="w-3.5 h-3.5" />
                          {latestSavingState?.status === 'done' ? '保存済み' : '保存'}
                        </button>
                      )}
                      <a
                        href={latestReadyFile.fileUrl}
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
