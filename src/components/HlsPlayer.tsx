import Hls from 'hls.js';
import {
  Check,
  Clock,
  Copy,
  Download,
  ExternalLink,
  ListChecks,
  Loader2,
  Maximize2,
  Play,
  RefreshCw,
  ShieldCheck,
  X,
} from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import type {
  EnqueueDownloadInput,
  ReadyFileEntry,
  SaveFileState,
} from '../hooks/useDownloadManager';
import type { DownloadQueueItem, ExtractedStream, SourceSite } from '../types';
import { buildApiUrl, DEFAULT_WORKER_API_BASE } from '../utils/apiBase';

interface HlsPlayerProps {
  streams: ExtractedStream[];
  poster?: string;
  title?: string;
  code?: string;
  slug?: string;
  site?: SourceSite;
  pageUrl?: string;
  filenameBase?: string;
  apiBaseUrl?: string;
  buildHeaders?: () => Record<string, string>;
  queue: DownloadQueueItem[];
  readyFileForCurrent?: ReadyFileEntry | null;
  savingStateForCurrent?: SaveFileState | null;
  onEnqueueDownload: (input: EnqueueDownloadInput) => void;
  onCancelDownload: (id: string) => void;
  onSaveReadyFile: (readyFile: ReadyFileEntry) => void;
  onOpenDownloadsTab: () => void;
}

interface HlsLevelOption {
  index: number;
  label: string;
  bitrate: number;
}

type PlayerEngine = 'hls' | 'html5';

const SAFE_BASE64_IMAGE_RE =
  /^data:image\/(jpeg|jpg|png|webp|gif|avif);base64,[A-Za-z0-9+/=]+$/i;

function resolvePosterSrc(poster?: string, apiBaseUrl = ''): string | undefined {
  if (!poster) return undefined;
  if (SAFE_BASE64_IMAGE_RE.test(poster)) return poster;
  if (poster.startsWith('https://') || poster.startsWith('http://')) {
    return buildApiUrl(`/api/image-proxy?url=${encodeURIComponent(poster)}`, apiBaseUrl);
  }
  return undefined;
}

interface HlsVariantOption {
  label: string;
  resolution: string;
  bandwidth: number;
  url: string;
}

function formatBytes(bytes: number): string {
  if (bytes < 1024 * 1024) {
    return `${(bytes / 1024).toFixed(0)} KB`;
  }
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function formatSpeed(bytesPerSec: number): string {
  if (bytesPerSec <= 0) return '';
  if (bytesPerSec < 1024 * 1024) {
    return `${(bytesPerSec / 1024).toFixed(0)} KB/s`;
  }
  return `${(bytesPerSec / (1024 * 1024)).toFixed(1)} MB/s`;
}

export function HlsPlayer({
  streams,
  poster,
  title,
  code,
  slug,
  site,
  pageUrl,
  filenameBase,
  apiBaseUrl = DEFAULT_WORKER_API_BASE,
  buildHeaders,
  queue,
  readyFileForCurrent,
  savingStateForCurrent,
  onEnqueueDownload,
  onCancelDownload,
  onSaveReadyFile,
  onOpenDownloadsTab,
}: HlsPlayerProps) {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const hlsRef = useRef<Hls | null>(null);

  const [engine, setEngine] = useState<PlayerEngine>('hls');
  const [selectedStreamIndex, setSelectedStreamIndex] = useState(0);
  const [useProxy, setUseProxy] = useState(true);
  const [levels, setLevels] = useState<HlsLevelOption[]>([]);
  const [activeLevel, setActiveLevel] = useState(-1); // -1 = Auto
  const [playbackRate, setPlaybackRate] = useState(1);
  const [statusMessage, setStatusMessage] = useState<string>('');
  const [errorMessage, setErrorMessage] = useState<string>('');
  const [copiedUrl, setCopiedUrl] = useState(false);

  // MP4 download target quality selector
  const [variants, setVariants] = useState<HlsVariantOption[]>([]);
  const [downloadTargetUrl, setDownloadTargetUrl] = useState('');

  const activeStream = streams[selectedStreamIndex] ?? null;

  const playbackUrl = useMemo(() => {
    if (!activeStream) return '';
    if (!useProxy) return activeStream.url;
    const refParam = activeStream.referer ? `&ref=${encodeURIComponent(activeStream.referer)}` : '';
    return buildApiUrl(
      `/api/hls-proxy?url=${encodeURIComponent(activeStream.url)}${refParam}`,
      apiBaseUrl,
    );
  }, [activeStream, useProxy, apiBaseUrl]);

  const safePoster = useMemo(
    () => resolvePosterSrc(poster, apiBaseUrl),
    [poster, apiBaseUrl],
  );

  useEffect(() => {
    setSelectedStreamIndex(0);
    setEngine(streams[0]?.type === 'mp4' ? 'html5' : 'hls');
  }, [streams]);

  useEffect(() => {
    if (!activeStream) {
      setVariants([]);
      setDownloadTargetUrl('');
      return;
    }

    setDownloadTargetUrl(activeStream.url);
    if (activeStream.type === 'mp4') {
      setVariants([]);
      setEngine('html5');
      return;
    }

    let cancelled = false;
    const refParam = activeStream.referer ? `&ref=${encodeURIComponent(activeStream.referer)}` : '';
    fetch(
      buildApiUrl(
        `/api/hls-variants?url=${encodeURIComponent(activeStream.url)}${refParam}`,
        apiBaseUrl,
      ),
      { headers: buildHeaders?.() },
    )
      .then((r) => r.json())
      .then((data: { ok?: boolean; variants?: HlsVariantOption[] }) => {
        if (cancelled) return;
        const list = data.variants ?? [];
        setVariants(list);
        if (list.length > 0) {
          setDownloadTargetUrl(list[0].url);
        }
      })
      .catch(() => {
        if (!cancelled) setVariants([]);
      });

    return () => {
      cancelled = true;
    };
  }, [activeStream, apiBaseUrl, buildHeaders]);

  useEffect(() => {
    const video = videoRef.current;
    if (!video || !playbackUrl) return;

    setErrorMessage('');
    setLevels([]);
    setActiveLevel(-1);

    if (hlsRef.current) {
      hlsRef.current.destroy();
      hlsRef.current = null;
    }

    const useNativeHtml5 =
      engine === 'html5' || activeStream?.type === 'mp4' || !Hls.isSupported();

    if (!useNativeHtml5 && Hls.isSupported()) {
      setStatusMessage('HLSマニフェストを読み込み中...');
      const hls = new Hls({
        enableWorker: true,
        lowLatencyMode: false,
        backBufferLength: 90,
      });

      hlsRef.current = hls;
      hls.loadSource(playbackUrl);
      hls.attachMedia(video);

      hls.on(Hls.Events.MANIFEST_PARSED, (_event, data) => {
        setStatusMessage('');
        const parsedLevels: HlsLevelOption[] = data.levels.map((lvl, idx) => ({
          index: idx,
          label: lvl.height ? `${lvl.height}p` : `Track ${idx + 1}`,
          bitrate: lvl.bitrate,
        }));
        setLevels(parsedLevels);
        video.playbackRate = playbackRate;
      });

      hls.on(Hls.Events.LEVEL_SWITCHED, (_event, data) => {
        if (hls.autoLevelEnabled) {
          setActiveLevel(-1);
        } else {
          setActiveLevel(data.level);
        }
      });

      hls.on(Hls.Events.ERROR, (_event, data) => {
        if (data.fatal) {
          switch (data.type) {
            case Hls.ErrorTypes.NETWORK_ERROR:
              setErrorMessage(
                `ストリーム通信エラー (${data.details})。HTML5モードへの切替またはプロキシ設定をお試しください。`,
              );
              setStatusMessage('');
              break;
            case Hls.ErrorTypes.MEDIA_ERROR:
              setErrorMessage('メディアデコードエラーが発生しました。復旧を試行しています...');
              hls.recoverMediaError();
              break;
            default:
              setErrorMessage(`再生エラー: ${data.details}`);
              setStatusMessage('');
              hls.destroy();
              break;
          }
        }
      });

      return () => {
        hls.destroy();
        hlsRef.current = null;
      };
    }

    // Native HTML5 <video> playback mode
    setStatusMessage('');
    video.src = playbackUrl;
    video.playbackRate = playbackRate;

    const handleVideoError = () => {
      setErrorMessage(
        'HTML5プレイヤーで再生できませんでした。非Safariブラウザの .m3u8 再生には HLS モードをご利用ください。',
      );
    };

    video.addEventListener('error', handleVideoError);
    return () => {
      video.removeEventListener('error', handleVideoError);
      video.removeAttribute('src');
      video.load();
    };
  }, [playbackUrl, engine, activeStream?.type]);

  useEffect(() => {
    if (videoRef.current) {
      videoRef.current.playbackRate = playbackRate;
    }
  }, [playbackRate]);

  const effectiveTargetUrl = downloadTargetUrl || activeStream?.url || '';
  const selectedVariant = variants.find((v) => v.url === effectiveTargetUrl);
  const matchingQueueItem = effectiveTargetUrl
    ? queue.find((item) => item.m3u8Url === effectiveTargetUrl) ?? null
    : null;
  const matchingQueueIndex = matchingQueueItem
    ? queue.filter((q) => q.status === 'queued').findIndex((q) => q.id === matchingQueueItem.id)
    : -1;

  const handleEnqueueCurrent = () => {
    if (!effectiveTargetUrl) return;
    const qualityLabel =
      selectedVariant?.label || activeStream?.label || activeStream?.quality || 'MP4';
    onEnqueueDownload({
      title: title || filenameBase || '動画',
      code: code || filenameBase || 'VIDEO',
      slug,
      site,
      pageUrl,
      thumbnail: poster,
      m3u8Url: effectiveTargetUrl,
      qualityLabel,
      filenameBase: filenameBase || title || 'video',
    });
  };

  const handleLevelChange = (levelIndex: number) => {
    if (!hlsRef.current) return;
    hlsRef.current.currentLevel = levelIndex;
    setActiveLevel(levelIndex);
  };

  const handleReload = () => {
    setErrorMessage('');
    if (engine === 'hls' && activeStream?.type !== 'mp4' && hlsRef.current && playbackUrl) {
      setStatusMessage('再接続中...');
      hlsRef.current.loadSource(playbackUrl);
    } else if (videoRef.current && playbackUrl) {
      videoRef.current.src = playbackUrl;
      videoRef.current.load();
    }
  };

  const handleCopy = async () => {
    if (!activeStream) return;
    try {
      await navigator.clipboard.writeText(activeStream.url);
      setCopiedUrl(true);
      setTimeout(() => setCopiedUrl(false), 1800);
    } catch {
      // Clipboard API unavailable
    }
  };

  const handleFullscreen = () => {
    const video = videoRef.current;
    if (!video) return;
    if (document.fullscreenElement) {
      void document.exitFullscreen();
    } else if (video.requestFullscreen) {
      void video.requestFullscreen();
    }
  };

  if (!activeStream) {
    return (
      <div className="aspect-video w-full rounded-xl border border-zinc-800/80 bg-[#111520] flex flex-col items-center justify-center p-8 text-center">
        <Play className="w-10 h-10 text-zinc-600 mb-3" />
        <p className="text-base font-medium text-zinc-200">再生可能なストリームが未選択です</p>
        <p className="text-sm text-zinc-500 mt-1 max-w-md">
          動画一覧・検索から動画を選ぶか、上部の入力欄から .m3u8 / .mp4 URL を読み込んでください。
        </p>
      </div>
    );
  }

  const progressPct =
    matchingQueueItem && matchingQueueItem.totalSegments > 0
      ? Math.round(
          (matchingQueueItem.completedSegments / matchingQueueItem.totalSegments) * 100,
        )
      : 0;

  return (
    <div className="space-y-4">
      <div className="relative aspect-video w-full overflow-hidden rounded-xl border border-zinc-800/80 bg-black">
        <video
          ref={videoRef}
          controls
          playsInline
          poster={safePoster}
          className="h-full w-full object-contain bg-black"
          aria-label={title || 'Video Player'}
        />

        {statusMessage && !errorMessage && (
          <div className="pointer-events-none absolute top-3 left-3 rounded-md bg-black/75 px-3 py-1.5 text-xs text-zinc-200 backdrop-blur-sm border border-white/10">
            {statusMessage}
          </div>
        )}
      </div>

      {errorMessage && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-rose-500/30 bg-rose-950/30 px-4 py-3 text-sm text-rose-200">
          <span>{errorMessage}</span>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setEngine((prev) => (prev === 'hls' ? 'html5' : 'hls'))}
              className="px-3 py-1.5 rounded-md bg-zinc-900 border border-zinc-700 text-xs font-medium text-zinc-200 hover:bg-zinc-800 transition-colors whitespace-nowrap shrink-0"
            >
              {engine === 'hls' ? 'HTML5に切替' : 'HLSに切替'}
            </button>
            <button
              type="button"
              onClick={() => setUseProxy((prev) => !prev)}
              className="px-3 py-1.5 rounded-md bg-zinc-900 border border-zinc-700 text-xs font-medium text-zinc-200 hover:bg-zinc-800 transition-colors whitespace-nowrap shrink-0"
            >
              {useProxy ? '直接再生に切替' : 'プロキシ経由に切替'}
            </button>
            <button
              type="button"
              onClick={handleReload}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md bg-rose-600 text-xs font-medium text-white hover:bg-rose-500 transition-colors whitespace-nowrap shrink-0"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              再読み込み
            </button>
          </div>
        </div>
      )}

      {/* Player Control Strip */}
      <div className="flex flex-wrap items-center justify-between gap-4 rounded-xl border border-zinc-800/80 bg-[#111520] px-4 py-3">
        <div className="flex flex-wrap items-center gap-3">
          {/* Playback Engine Selector: HLS or HTML5 */}
          <div
            className="inline-flex items-center rounded-lg border border-zinc-700/80 bg-[#0A0D14] p-0.5"
            role="group"
            aria-label="再生エンジン選択"
          >
            <button
              type="button"
              onClick={() => setEngine('hls')}
              className={`rounded-md px-3 py-1 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                engine === 'hls'
                  ? 'bg-rose-600 text-white'
                  : 'text-zinc-400 hover:text-zinc-100'
              }`}
            >
              HLS
            </button>
            <button
              type="button"
              onClick={() => setEngine('html5')}
              className={`rounded-md px-3 py-1 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                engine === 'html5'
                  ? 'bg-rose-600 text-white'
                  : 'text-zinc-400 hover:text-zinc-100'
              }`}
            >
              HTML5
            </button>
          </div>

          {streams.length > 1 && (
            <div className="flex items-center gap-2">
              <label htmlFor="stream-select" className="text-xs text-zinc-400 whitespace-nowrap">
                ソース
              </label>
              <select
                id="stream-select"
                value={selectedStreamIndex}
                onChange={(e) => setSelectedStreamIndex(Number(e.target.value))}
                className="rounded-md border border-zinc-700 bg-zinc-900 px-2.5 py-1.5 text-xs text-zinc-100 focus:outline-none focus-visible:ring-2 focus-visible:ring-rose-500"
              >
                {streams.map((s, idx) => (
                  <option key={s.url} value={idx}>
                    {s.label}
                  </option>
                ))}
              </select>
            </div>
          )}

          {engine === 'hls' && levels.length > 0 && (
            <div className="flex items-center gap-2">
              <label htmlFor="quality-select" className="text-xs text-zinc-400 whitespace-nowrap">
                画質
              </label>
              <select
                id="quality-select"
                value={activeLevel}
                onChange={(e) => handleLevelChange(Number(e.target.value))}
                className="rounded-md border border-zinc-700 bg-zinc-900 px-2.5 py-1.5 text-xs text-zinc-100 tabular-nums focus:outline-none focus-visible:ring-2 focus-visible:ring-rose-500"
              >
                <option value={-1}>自動 (ABR)</option>
                {levels.map((lvl) => (
                  <option key={lvl.index} value={lvl.index}>
                    {lvl.label} ({Math.round(lvl.bitrate / 1000)} kbps)
                  </option>
                ))}
              </select>
            </div>
          )}

          <div className="flex items-center gap-2">
            <label htmlFor="speed-select" className="text-xs text-zinc-400 whitespace-nowrap">
              速度
            </label>
            <select
              id="speed-select"
              value={playbackRate}
              onChange={(e) => setPlaybackRate(Number(e.target.value))}
              className="rounded-md border border-zinc-700 bg-zinc-900 px-2.5 py-1.5 text-xs text-zinc-100 tabular-nums focus:outline-none focus-visible:ring-2 focus-visible:ring-rose-500"
            >
              {[0.75, 1, 1.25, 1.5, 2].map((rate) => (
                <option key={rate} value={rate}>
                  {rate}x
                </option>
              ))}
            </select>
          </div>

          <button
            type="button"
            onClick={() => setUseProxy((p) => !p)}
            className={`inline-flex items-center gap-1.5 rounded-md border px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
              useProxy
                ? 'border-emerald-500/40 bg-emerald-950/30 text-emerald-300'
                : 'border-zinc-700 bg-zinc-900 text-zinc-300 hover:text-white'
            }`}
          >
            <ShieldCheck className="w-3.5 h-3.5" />
            {useProxy ? 'CORSプロキシ有効' : 'プロキシ無効'}
          </button>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={handleCopy}
            className="inline-flex items-center gap-1.5 rounded-md border border-zinc-700 bg-zinc-900 px-3 py-1.5 text-xs font-medium text-zinc-200 hover:bg-zinc-800 transition-colors whitespace-nowrap shrink-0"
          >
            {copiedUrl ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Copy className="w-3.5 h-3.5" />}
            {copiedUrl ? 'コピー済み' : 'URLコピー'}
          </button>

          <a
            href={activeStream.url}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1.5 rounded-md border border-zinc-700 bg-zinc-900 px-3 py-1.5 text-xs font-medium text-zinc-200 hover:bg-zinc-800 transition-colors whitespace-nowrap shrink-0"
          >
            <ExternalLink className="w-3.5 h-3.5" />
            元URL
          </a>

          <button
            type="button"
            onClick={handleFullscreen}
            className="inline-flex items-center gap-1.5 rounded-md border border-zinc-700 bg-zinc-900 px-3 py-1.5 text-xs font-medium text-zinc-200 hover:bg-zinc-800 transition-colors whitespace-nowrap shrink-0"
            aria-label="フルスクリーン"
          >
            <Maximize2 className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      {/* MP4 Background Queue & Download Strip */}
      <div className="rounded-xl border border-zinc-800/80 bg-[#111520] p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2.5">
            <span className="text-xs font-medium text-zinc-300 whitespace-nowrap">
              MP4 ダウンロード
            </span>

            {variants.length > 0 && (
              <select
                aria-label="ダウンロード画質"
                value={effectiveTargetUrl}
                onChange={(e) => setDownloadTargetUrl(e.target.value)}
                className="rounded-md border border-zinc-700 bg-zinc-900 px-2.5 py-1.5 text-xs text-zinc-100 tabular-nums focus:outline-none focus-visible:ring-2 focus-visible:ring-rose-500"
              >
                {variants.map((v) => (
                  <option key={v.url} value={v.url}>
                    {v.label}
                  </option>
                ))}
              </select>
            )}

            {matchingQueueItem ? (
              <button
                type="button"
                onClick={() => onCancelDownload(matchingQueueItem.id)}
                className="inline-flex items-center gap-1.5 rounded-md border border-zinc-700 bg-zinc-900 px-3.5 py-1.5 text-xs font-medium text-zinc-200 hover:bg-zinc-800 transition-colors whitespace-nowrap shrink-0"
              >
                <X className="w-3.5 h-3.5" />
                {matchingQueueItem.status === 'queued' ? 'キュー解除' : 'キャンセル'}
              </button>
            ) : (
              <button
                type="button"
                onClick={handleEnqueueCurrent}
                className="inline-flex items-center gap-1.5 rounded-md bg-rose-600 px-4 py-1.5 text-xs font-semibold text-white hover:bg-rose-500 transition-colors whitespace-nowrap shrink-0"
              >
                <Download className="w-3.5 h-3.5" />
                {queue.length > 0 ? 'キューに追加' : 'MP4 ダウンロード'}
              </button>
            )}

            {queue.length > 0 && (
              <button
                type="button"
                onClick={onOpenDownloadsTab}
                className="inline-flex items-center gap-1.5 rounded-md border border-zinc-700 bg-zinc-900 px-3 py-1.5 text-xs font-medium text-zinc-200 hover:bg-zinc-800 transition-colors whitespace-nowrap shrink-0"
              >
                <ListChecks className="w-3.5 h-3.5 text-rose-400" />
                キュー ({queue.length})
              </button>
            )}
          </div>

          <div className="flex items-center gap-2 min-w-0 max-w-full">
            <span className="text-xs text-zinc-500 whitespace-nowrap shrink-0">
              {engine === 'hls' ? 'HLS 再生中' : 'HTML5 再生中'}
            </span>
            <code className="text-xs font-mono text-zinc-400 truncate max-w-[260px] sm:max-w-[340px]">
              {activeStream.url}
            </code>
          </div>
        </div>

        {/* Live Progress for Current Stream */}
        {matchingQueueItem && matchingQueueItem.status !== 'queued' && (
          <div className="space-y-2 pt-2 border-t border-zinc-800/80">
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-zinc-300 font-mono tabular-nums">
              <span className="inline-flex items-center gap-2">
                <Loader2 className="w-3.5 h-3.5 animate-spin text-rose-500" />
                {matchingQueueItem.status === 'preparing' ||
                matchingQueueItem.status === 'resolving'
                  ? 'MP4変換を準備中...'
                  : matchingQueueItem.status === 'finalizing'
                    ? 'MP4ファイルを生成中...'
                    : `取得中 ${matchingQueueItem.completedSegments} / ${matchingQueueItem.totalSegments} (${progressPct}%)`}
              </span>
              <span className="inline-flex items-center gap-2">
                <span>{formatBytes(matchingQueueItem.downloadedBytes)}</span>
                {matchingQueueItem.bytesPerSec > 0 && (
                  <span className="text-zinc-400">
                    • {formatSpeed(matchingQueueItem.bytesPerSec)}
                  </span>
                )}
              </span>
            </div>
            <div className="h-1.5 w-full overflow-hidden rounded-full bg-zinc-800">
              <div
                className="h-full bg-rose-600 transition-all duration-150"
                style={{
                  width: `${
                    matchingQueueItem.status === 'preparing' ||
                    matchingQueueItem.status === 'resolving'
                      ? 5
                      : Math.max(4, progressPct)
                  }%`,
                }}
              />
            </div>
            <p className="text-[11px] text-zinc-400">
              別タブで検索やサイト閲覧、他の動画の再生をしてもバックグラウンドでダウンロードを継続します。
            </p>
          </div>
        )}

        {matchingQueueItem && matchingQueueItem.status === 'queued' && (
          <div className="flex items-center gap-2 rounded-lg border border-zinc-800 bg-zinc-900/70 px-3.5 py-2 text-xs text-zinc-300">
            <Clock className="w-3.5 h-3.5 text-zinc-400 shrink-0" />
            <span>
              ダウンロードキューで待機中です（順番 #{matchingQueueIndex + 1}）。このまま別の操作を続けられます。
            </span>
          </div>
        )}

        {/* Ready-to-save MP4 button for current video */}
        {readyFileForCurrent && !matchingQueueItem && (
          <div className="space-y-2 rounded-lg border border-emerald-500/30 bg-emerald-950/25 px-3.5 py-2.5 text-xs">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <span className="text-emerald-200">
                MP4の準備が完了しました（{formatBytes(readyFileForCurrent.sizeBytes)}）
              </span>
              <div className="flex flex-wrap items-center gap-2 shrink-0">
                {savingStateForCurrent?.status === 'saving' ? (
                  <button
                    type="button"
                    disabled
                    className="inline-flex items-center gap-1.5 rounded-md bg-emerald-700/80 px-3 py-1.5 text-xs font-semibold text-white cursor-wait whitespace-nowrap shrink-0"
                  >
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    保存中 {savingStateForCurrent.progress}%
                  </button>
                ) : savingStateForCurrent?.status === 'ready' && savingStateForCurrent.blobUrl ? (
                  <a
                    href={savingStateForCurrent.blobUrl}
                    download={readyFileForCurrent.filename}
                    className="inline-flex items-center gap-1.5 rounded-md bg-emerald-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-emerald-500 transition-colors whitespace-nowrap shrink-0"
                  >
                    <Download className="w-3.5 h-3.5" />
                    {readyFileForCurrent.filename} を保存（再実行）
                  </a>
                ) : (
                  <button
                    type="button"
                    onClick={() => onSaveReadyFile(readyFileForCurrent)}
                    className="inline-flex items-center gap-1.5 rounded-md bg-emerald-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-emerald-500 transition-colors whitespace-nowrap shrink-0"
                  >
                    <Download className="w-3.5 h-3.5" />
                    {savingStateForCurrent?.status === 'done'
                      ? `${readyFileForCurrent.filename} 保存済み`
                      : `${readyFileForCurrent.filename} を保存`}
                  </button>
                )}

                <a
                  href={readyFileForCurrent.fileUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1 rounded-md border border-emerald-500/40 bg-emerald-950/40 px-2.5 py-1.5 text-xs font-medium text-emerald-200 hover:bg-emerald-900/40 transition-colors whitespace-nowrap shrink-0"
                >
                  <ExternalLink className="w-3 h-3" />
                  別タブ保存
                </a>
              </div>
            </div>

            {savingStateForCurrent?.status === 'ready' && (
              <p className="text-[11px] text-emerald-300/90">
                自動保存が始まらない場合は「{readyFileForCurrent.filename} を保存（再実行）」または「別タブ保存」を押してください。
              </p>
            )}
            {savingStateForCurrent?.status === 'error' && savingStateForCurrent.error && (
              <p className="text-[11px] text-rose-300">{savingStateForCurrent.error}</p>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
