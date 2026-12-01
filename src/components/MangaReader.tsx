import {
  ArrowLeft,
  Check,
  ChevronLeft,
  ChevronRight,
  Columns2,
  Download,
  ImageOff,
  Loader2,
  RefreshCw,
  Rows3,
  X,
} from 'lucide-react';
import { useCallback, useEffect, useRef, useState } from 'react';
import type { MangaDetail } from '../types';
import { buildApiUrl } from '../utils/apiBase';
import {
  downloadSingleMangaPage,
  exportMangaPackage,
  type MangaExportFormat,
  type MangaExportProgress,
  type MangaImageFormat,
} from '../utils/mangaExporter';

interface MangaReaderProps {
  manga: MangaDetail | null;
  loading: boolean;
  onBackToList: () => void;
  buildHeaders: () => Record<string, string>;
  apiBaseUrl: string;
}

const SAFE_BASE64_IMAGE_RE =
  /^data:image\/(jpeg|jpg|png|webp|gif|avif);base64,[A-Za-z0-9+/=]+$/i;

const EXPORT_FORMAT_OPTIONS: Array<{ value: MangaExportFormat; label: string }> = [
  { value: 'cbz', label: 'CBZ (.cbz)' },
  { value: 'zip', label: 'ZIP (.zip)' },
  { value: 'pdf', label: 'PDF (.pdf)' },
  { value: 'epub', label: 'EPUB (.epub)' },
  { value: 'html', label: 'HTML (.html)' },
  { value: 'images', label: '連番画像 (1枚ずつ)' },
];

const IMAGE_FORMAT_OPTIONS: Array<{ value: MangaImageFormat; label: string }> = [
  { value: 'original', label: '画質: 元形式' },
  { value: 'jpeg', label: '画質: JPG' },
  { value: 'png', label: '画質: PNG' },
  { value: 'webp', label: '画質: WebP' },
];

export function MangaReader({
  manga,
  loading,
  onBackToList,
  buildHeaders,
  apiBaseUrl,
}: MangaReaderProps) {
  const [pageImages, setPageImages] = useState<Record<string, string>>({});
  const pageImagesRef = useRef<Record<string, string>>({});
  pageImagesRef.current = pageImages;

  const [loadingRemaining, setLoadingRemaining] = useState(false);
  const [viewMode, setViewMode] = useState<'scroll' | 'single'>('scroll');
  const [currentPageIndex, setCurrentPageIndex] = useState(0);
  const [widthMode, setWidthMode] = useState<'fit' | 'wide'>('fit');

  // Multi-format download state
  const [exportFormat, setExportFormat] = useState<MangaExportFormat>('cbz');
  const [imageFormat, setImageFormat] = useState<MangaImageFormat>('original');
  const [exporting, setExporting] = useState(false);
  const [exportProgress, setExportProgress] = useState<MangaExportProgress | null>(null);
  const [exportResultMsg, setExportResultMsg] = useState('');
  const [exportErrorMsg, setExportErrorMsg] = useState('');
  const exportAbortRef = useRef<AbortController | null>(null);

  const fetchPagesBatch = useCallback(
    async (urls: string[], referer: string, signal?: AbortSignal) => {
      const init: RequestInit = {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...buildHeaders(),
        },
        body: JSON.stringify({ urls, referer }),
        signal,
      };
      const primaryUrl = buildApiUrl('/api/manga/pages', apiBaseUrl);
      let res = await fetch(primaryUrl, init);
      if (res.status === 404 && apiBaseUrl.trim() && primaryUrl !== '/api/manga/pages') {
        res = await fetch('/api/manga/pages', init);
      }
      if (!res.ok) return [];
      const data = (await res.json()) as {
        ok?: boolean;
        images?: Array<{ url: string; base64: string }>;
      };
      if (!data.ok || !Array.isArray(data.images)) return [];
      return data.images.filter(
        (img) => Boolean(img.base64) && SAFE_BASE64_IMAGE_RE.test(img.base64),
      );
    },
    [apiBaseUrl, buildHeaders],
  );

  useEffect(() => {
    exportAbortRef.current?.abort();
    setExporting(false);
    setExportProgress(null);
    setExportResultMsg('');
    setExportErrorMsg('');

    if (!manga) {
      setPageImages({});
      pageImagesRef.current = {};
      setCurrentPageIndex(0);
      return;
    }

    const initialMap: Record<string, string> = {};
    for (const item of manga.initialImages) {
      if (item.base64 && SAFE_BASE64_IMAGE_RE.test(item.base64)) {
        initialMap[item.url] = item.base64;
      }
    }
    setPageImages(initialMap);
    pageImagesRef.current = initialMap;
    setCurrentPageIndex(0);

    const remainingUrls = manga.pageUrls.filter((u) => !initialMap[u]);
    if (remainingUrls.length === 0) {
      setLoadingRemaining(false);
      return;
    }

    let cancelled = false;
    setLoadingRemaining(true);

    const loadBatches = async () => {
      const BATCH_SIZE = 10;
      for (let i = 0; i < remainingUrls.length; i += BATCH_SIZE) {
        if (cancelled) return;
        const batch = remainingUrls.slice(i, i + BATCH_SIZE);
        try {
          const validImages = await fetchPagesBatch(
            batch,
            manga.referer || 'https://momon-ga.com/',
          );
          if (!cancelled && validImages.length > 0) {
            setPageImages((prev) => {
              const next = { ...prev };
              for (const img of validImages) {
                next[img.url] = img.base64;
              }
              pageImagesRef.current = next;
              return next;
            });
          }
        } catch {
          // Individual failed pages can be retried manually or during export
        }
      }
      if (!cancelled) {
        setLoadingRemaining(false);
      }
    };

    void loadBatches();

    return () => {
      cancelled = true;
    };
  }, [manga, fetchPagesBatch]);

  useEffect(() => {
    return () => {
      exportAbortRef.current?.abort();
    };
  }, []);

  const retrySinglePage = useCallback(
    async (pageUrl: string) => {
      try {
        const validImages = await fetchPagesBatch(
          [pageUrl],
          manga?.referer || 'https://momon-ga.com/',
        );
        const found = validImages[0];
        if (found) {
          setPageImages((prev) => {
            const next = { ...prev, [found.url]: found.base64 };
            pageImagesRef.current = next;
            return next;
          });
        }
      } catch {
        // ignore retry error
      }
    },
    [fetchPagesBatch, manga],
  );

  const handleExportDownload = async () => {
    if (!manga || exporting || manga.pageUrls.length === 0) return;

    const controller = new AbortController();
    exportAbortRef.current = controller;
    setExporting(true);
    setExportResultMsg('');
    setExportErrorMsg('');

    try {
      const currentMap: Record<string, string> = { ...pageImagesRef.current };
      const missing = manga.pageUrls.filter((u) => !currentMap[u]);
      const referer = manga.referer || 'https://momon-ga.com/';

      if (missing.length > 0) {
        const totalAll = manga.pageUrls.length;
        const BATCH_SIZE = 10;
        for (let i = 0; i < missing.length; i += BATCH_SIZE) {
          if (controller.signal.aborted) {
            throw new DOMException('Aborted', 'AbortError');
          }
          const loadedSoFar = manga.pageUrls.filter((u) => Boolean(currentMap[u])).length;
          setExportProgress({
            phase: 'fetching',
            completed: loadedSoFar,
            total: totalAll,
            detailText: `未読込ページを取得中 (${loadedSoFar}/${totalAll})...`,
          });

          const batch = missing.slice(i, i + BATCH_SIZE);
          const fetched = await fetchPagesBatch(batch, referer, controller.signal);
          if (fetched.length > 0) {
            for (const img of fetched) {
              currentMap[img.url] = img.base64;
            }
            setPageImages((prev) => {
              const next = { ...prev };
              for (const img of fetched) {
                next[img.url] = img.base64;
              }
              pageImagesRef.current = next;
              return next;
            });
          }
        }
      }

      const orderedDataUrls = manga.pageUrls
        .map((u) => currentMap[u])
        .filter((b64): b64 is string => Boolean(b64) && SAFE_BASE64_IMAGE_RE.test(b64));

      if (orderedDataUrls.length === 0) {
        throw new Error('保存できる画像ページが取得できませんでした');
      }

      const result = await exportMangaPackage({
        manga,
        orderedDataUrls,
        exportFormat,
        imageFormat,
        signal: controller.signal,
        onProgress: (p) => setExportProgress(p),
      });

      const sizeMb = (result.sizeBytes / (1024 * 1024)).toFixed(2);
      setExportResultMsg(`保存完了: ${result.filename} (${sizeMb} MB)`);
    } catch (err) {
      if (!(err instanceof DOMException && err.name === 'AbortError')) {
        setExportErrorMsg(
          err instanceof Error ? err.message : 'ダウンロードファイルの作成に失敗しました',
        );
      }
    } finally {
      setExporting(false);
      setExportProgress(null);
      if (exportAbortRef.current === controller) {
        exportAbortRef.current = null;
      }
    }
  };

  const handleSaveSinglePage = async (pageIndex: number) => {
    if (!manga) return;
    const url = manga.pageUrls[pageIndex];
    const b64 = pageImages[url];
    if (!b64) return;
    try {
      setExportErrorMsg('');
      const savedName = await downloadSingleMangaPage({
        title: manga.title,
        pageNumber: pageIndex + 1,
        totalPages: manga.pageUrls.length,
        dataUrl: b64,
        imageFormat,
      });
      setExportResultMsg(`ページ保存: ${savedName}`);
    } catch (err) {
      setExportErrorMsg(err instanceof Error ? err.message : 'ページ保存に失敗しました');
    }
  };

  useEffect(() => {
    if (viewMode !== 'single' || !manga) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'ArrowRight') {
        setCurrentPageIndex((p) => Math.min(manga.pageUrls.length - 1, p + 1));
      } else if (e.key === 'ArrowLeft') {
        setCurrentPageIndex((p) => Math.max(0, p - 1));
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [viewMode, manga]);

  if (loading) {
    return (
      <div className="py-24 flex flex-col items-center justify-center gap-3 text-zinc-400">
        <Loader2 className="w-7 h-7 animate-spin text-rose-500" />
        <span className="text-sm">画像ページを取得し Base64 へ変換中...</span>
      </div>
    );
  }

  if (!manga) {
    return (
      <div className="rounded-xl border border-zinc-800/80 bg-[#111520] p-10 text-center space-y-4">
        <p className="text-sm text-zinc-300">表示する作品・ギャラリーが選択されていません。</p>
        <button
          type="button"
          onClick={onBackToList}
          className="inline-flex items-center gap-1.5 rounded-lg bg-rose-600 px-4 py-2 text-xs font-semibold text-white hover:bg-rose-500 transition-colors"
        >
          <ArrowLeft className="w-3.5 h-3.5" />
          一覧に戻る
        </button>
      </div>
    );
  }

  const totalPages = manga.pageUrls.length;
  const loadedCount = manga.pageUrls.filter((u) => Boolean(pageImages[u])).length;
  const activeSingleUrl = manga.pageUrls[currentPageIndex] ?? '';
  const imageFormatDisabled = exportFormat === 'pdf';

  return (
    <section className="space-y-6">
      <div className="space-y-4 border-b border-zinc-800/80 pb-5">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
          <div className="space-y-1.5 min-w-0">
            <button
              type="button"
              onClick={onBackToList}
              className="inline-flex items-center gap-1.5 text-xs text-zinc-400 hover:text-white transition-colors"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              作品一覧へ戻る
            </button>
            <h1 className="text-xl sm:text-2xl font-bold tracking-tight text-white leading-snug">
              {manga.title}
            </h1>
            <div className="flex flex-wrap items-center gap-2 text-xs text-zinc-400 font-mono tabular-nums">
              {manga.artist && <span>{manga.artist}</span>}
              {manga.artist && <span aria-hidden="true">·</span>}
              <span>
                Base64読込: {loadedCount} / {totalPages} ページ
              </span>
              {loadingRemaining && (
                <>
                  <span aria-hidden="true">·</span>
                  <span className="inline-flex items-center gap-1 text-rose-400">
                    <Loader2 className="w-3 h-3 animate-spin" />
                    残りのページを変換中...
                  </span>
                </>
              )}
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <div className="inline-flex items-center rounded-lg border border-zinc-800 bg-[#111520] p-0.5">
              <button
                type="button"
                onClick={() => setViewMode('scroll')}
                className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
                  viewMode === 'scroll'
                    ? 'bg-rose-600 text-white'
                    : 'text-zinc-400 hover:text-white'
                }`}
              >
                <Rows3 className="w-3.5 h-3.5" />
                縦スクロール
              </button>
              <button
                type="button"
                onClick={() => setViewMode('single')}
                className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
                  viewMode === 'single'
                    ? 'bg-rose-600 text-white'
                    : 'text-zinc-400 hover:text-white'
                }`}
              >
                <Columns2 className="w-3.5 h-3.5" />
                1ページ表示
              </button>
            </div>

            <button
              type="button"
              onClick={() => setWidthMode((w) => (w === 'fit' ? 'wide' : 'fit'))}
              className="rounded-lg border border-zinc-800 bg-[#111520] px-3 py-1.5 text-xs font-medium text-zinc-200 hover:bg-zinc-800 transition-colors whitespace-nowrap"
            >
              {widthMode === 'fit' ? '幅: 標準' : '幅: ワイド'}
            </button>
          </div>
        </div>

        {/* Multi-Format Manga Download Toolbar */}
        {totalPages > 0 && (
          <div className="rounded-xl border border-zinc-800/90 bg-[#111520] p-3.5 space-y-2.5">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-xs font-medium text-zinc-300 whitespace-nowrap">
                  形式を選んで保存:
                </span>
                <select
                  aria-label="ダウンロードファイル形式"
                  value={exportFormat}
                  disabled={exporting}
                  onChange={(e) => {
                    setExportFormat(e.target.value as MangaExportFormat);
                    setExportResultMsg('');
                    setExportErrorMsg('');
                  }}
                  className="rounded-lg border border-zinc-700 bg-[#0A0D14] px-3 py-1.5 text-xs font-medium text-zinc-100 focus:outline-none focus-visible:ring-2 focus-visible:ring-rose-500 disabled:opacity-50"
                >
                  {EXPORT_FORMAT_OPTIONS.map((opt) => (
                    <option key={opt.value} value={opt.value}>
                      {opt.label}
                    </option>
                  ))}
                </select>

                <select
                  aria-label="画像エンコード形式"
                  value={imageFormatDisabled ? 'jpeg' : imageFormat}
                  disabled={exporting || imageFormatDisabled}
                  onChange={(e) => setImageFormat(e.target.value as MangaImageFormat)}
                  className="rounded-lg border border-zinc-700 bg-[#0A0D14] px-3 py-1.5 text-xs text-zinc-200 focus:outline-none focus-visible:ring-2 focus-visible:ring-rose-500 disabled:opacity-50"
                >
                  {imageFormatDisabled ? (
                    <option value="jpeg">画像: JPEG自動変換</option>
                  ) : (
                    IMAGE_FORMAT_OPTIONS.map((opt) => (
                      <option key={opt.value} value={opt.value}>
                        {opt.label}
                      </option>
                    ))
                  )}
                </select>
              </div>

              <div className="flex items-center gap-2">
                {exporting ? (
                  <button
                    type="button"
                    onClick={() => exportAbortRef.current?.abort()}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-700 bg-zinc-900 px-3.5 py-1.5 text-xs font-medium text-zinc-200 hover:bg-zinc-800 transition-colors whitespace-nowrap"
                  >
                    <X className="w-3.5 h-3.5" />
                    中止
                  </button>
                ) : null}

                <button
                  type="button"
                  disabled={exporting}
                  onClick={() => void handleExportDownload()}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-rose-600 px-4 py-1.5 text-xs font-semibold text-white hover:bg-rose-500 transition-colors disabled:opacity-60 whitespace-nowrap"
                >
                  {exporting ? (
                    <>
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      作成中...
                    </>
                  ) : (
                    <>
                      <Download className="w-3.5 h-3.5" />
                      全{totalPages}P ダウンロード
                    </>
                  )}
                </button>
              </div>
            </div>

            {exporting && exportProgress && (
              <div className="space-y-1.5 pt-1">
                <div className="flex items-center justify-between text-[11px] font-mono tabular-nums text-zinc-400">
                  <span>{exportProgress.detailText}</span>
                  <span>
                    {exportProgress.total > 0
                      ? `${Math.round((exportProgress.completed / exportProgress.total) * 100)}%`
                      : ''}
                  </span>
                </div>
                <div className="h-1.5 w-full overflow-hidden rounded-full bg-zinc-800">
                  <div
                    className="h-full bg-rose-600 transition-all duration-150"
                    style={{
                      width: `${
                        exportProgress.total > 0
                          ? Math.max(
                              5,
                              Math.round((exportProgress.completed / exportProgress.total) * 100),
                            )
                          : 15
                      }%`,
                    }}
                  />
                </div>
              </div>
            )}

            {exportResultMsg && (
              <div className="flex items-center gap-1.5 text-xs text-emerald-400">
                <Check className="w-3.5 h-3.5 shrink-0" />
                <span className="truncate">{exportResultMsg}</span>
              </div>
            )}

            {exportErrorMsg && (
              <p className="text-xs text-rose-400">{exportErrorMsg}</p>
            )}
          </div>
        )}
      </div>

      {totalPages === 0 ? (
        <div className="rounded-xl border border-zinc-800/80 bg-[#111520] p-10 text-center text-sm text-zinc-400">
          このページから画像を検出できませんでした。
        </div>
      ) : viewMode === 'scroll' ? (
        <div
          className={`mx-auto space-y-2 ${
            widthMode === 'fit' ? 'max-w-3xl' : 'max-w-5xl'
          }`}
        >
          {manga.pageUrls.map((pageUrl, idx) => {
            const b64 = pageImages[pageUrl];
            return (
              <div
                key={pageUrl}
                className="overflow-hidden rounded-lg border border-zinc-800/70 bg-[#111520]"
              >
                {b64 ? (
                  <div className="relative group">
                    <img
                      src={b64}
                      alt={`${manga.title} ${idx + 1}ページ`}
                      className="w-full h-auto block select-none"
                    />
                    <button
                      type="button"
                      onClick={() => void handleSaveSinglePage(idx)}
                      title={`Page ${idx + 1} を保存`}
                      className="opacity-0 group-hover:opacity-100 focus:opacity-100 transition-opacity absolute bottom-3 right-3 inline-flex items-center gap-1 rounded-lg border border-zinc-700 bg-[#0A0D14]/90 px-2.5 py-1.5 text-[11px] font-medium text-zinc-100 hover:bg-rose-600 hover:border-rose-500"
                    >
                      <Download className="w-3 h-3" />
                      P{idx + 1} 保存
                    </button>
                  </div>
                ) : (
                  <div className="py-20 flex flex-col items-center justify-center gap-2 text-zinc-400">
                    {loadingRemaining ? (
                      <>
                        <Loader2 className="w-5 h-5 animate-spin text-rose-500" />
                        <span className="text-xs font-mono">
                          Page {idx + 1} Base64変換中...
                        </span>
                      </>
                    ) : (
                      <>
                        <ImageOff className="w-5 h-5 text-zinc-500" />
                        <span className="text-xs font-mono">
                          Page {idx + 1} 読込失敗
                        </span>
                        <button
                          type="button"
                          onClick={() => void retrySinglePage(pageUrl)}
                          className="inline-flex items-center gap-1 rounded-md border border-zinc-700 bg-zinc-900 px-3 py-1 text-xs text-zinc-200 hover:bg-zinc-800"
                        >
                          <RefreshCw className="w-3 h-3" />
                          再読込
                        </button>
                      </>
                    )}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      ) : (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-center gap-3">
            <button
              type="button"
              disabled={currentPageIndex <= 0}
              onClick={() => setCurrentPageIndex((p) => Math.max(0, p - 1))}
              className="inline-flex items-center gap-1 rounded-lg border border-zinc-800 bg-[#111520] px-4 py-2 text-xs font-medium text-zinc-200 hover:bg-zinc-800 disabled:opacity-40 whitespace-nowrap"
            >
              <ChevronLeft className="w-4 h-4" />
              前のページ
            </button>
            <span className="text-xs font-mono tabular-nums text-zinc-300">
              {currentPageIndex + 1} / {totalPages}
            </span>
            <button
              type="button"
              disabled={currentPageIndex >= totalPages - 1}
              onClick={() =>
                setCurrentPageIndex((p) => Math.min(totalPages - 1, p + 1))
              }
              className="inline-flex items-center gap-1 rounded-lg border border-zinc-800 bg-[#111520] px-4 py-2 text-xs font-medium text-zinc-200 hover:bg-zinc-800 disabled:opacity-40 whitespace-nowrap"
            >
              次のページ
              <ChevronRight className="w-4 h-4" />
            </button>
            {pageImages[activeSingleUrl] && (
              <button
                type="button"
                onClick={() => void handleSaveSinglePage(currentPageIndex)}
                className="inline-flex items-center gap-1 rounded-lg border border-zinc-800 bg-[#111520] px-3 py-2 text-xs font-medium text-zinc-200 hover:bg-zinc-800 whitespace-nowrap"
              >
                <Download className="w-3.5 h-3.5" />
                このページを保存
              </button>
            )}
          </div>

          <div
            className={`mx-auto rounded-lg border border-zinc-800/80 bg-[#111520] overflow-hidden ${
              widthMode === 'fit' ? 'max-w-3xl' : 'max-w-5xl'
            }`}
          >
            {pageImages[activeSingleUrl] ? (
              <img
                src={pageImages[activeSingleUrl]}
                alt={`${manga.title} ${currentPageIndex + 1}ページ`}
                className="w-full h-auto block mx-auto select-none"
              />
            ) : (
              <div className="py-24 flex flex-col items-center justify-center gap-2 text-zinc-400">
                {loadingRemaining ? (
                  <>
                    <Loader2 className="w-6 h-6 animate-spin text-rose-500" />
                    <span className="text-xs font-mono">
                      Page {currentPageIndex + 1} Base64変換中...
                    </span>
                  </>
                ) : (
                  <>
                    <ImageOff className="w-6 h-6 text-zinc-500" />
                    <span className="text-xs font-mono">
                      Page {currentPageIndex + 1} 読込失敗
                    </span>
                    {activeSingleUrl && (
                      <button
                        type="button"
                        onClick={() => void retrySinglePage(activeSingleUrl)}
                        className="inline-flex items-center gap-1 rounded-md border border-zinc-700 bg-zinc-900 px-3 py-1 text-xs text-zinc-200 hover:bg-zinc-800"
                      >
                        <RefreshCw className="w-3 h-3" />
                        再読込
                      </button>
                    )}
                  </>
                )}
              </div>
            )}
          </div>
        </div>
      )}
    </section>
  );
}
