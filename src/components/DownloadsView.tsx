import {
  CheckCircle2,
  Clock,
  Download,
  ExternalLink,
  History,
  Loader2,
  Play,
  RefreshCw,
  Trash2,
  X,
  XCircle,
} from 'lucide-react';
import { useMemo, useState } from 'react';
import type { ReadyFileEntry, SaveFileState } from '../hooks/useDownloadManager';
import type { DownloadHistoryItem, DownloadQueueItem } from '../types';

interface DownloadsViewProps {
  queue: DownloadQueueItem[];
  history: DownloadHistoryItem[];
  readyFiles: Record<string, ReadyFileEntry>;
  savingStates: Record<string, SaveFileState>;
  onCancel: (id: string) => void;
  onRetry: (item: DownloadHistoryItem) => void;
  onPlayHistory: (item: DownloadHistoryItem) => void;
  onSaveReadyFile: (readyFile: ReadyFileEntry) => void;
  onRemoveHistory: (id: string) => void;
  onClearHistory: () => void;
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

function formatTimestamp(ts: number): string {
  try {
    return new Intl.DateTimeFormat('ja-JP', {
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
    }).format(new Date(ts));
  } catch {
    return '';
  }
}

function getPhaseLabel(item: DownloadQueueItem): string {
  switch (item.status) {
    case 'resolving':
      return 'ストリームURLを抽出中...';
    case 'preparing':
      return 'MP4変換を準備中...';
    case 'finalizing':
      return 'MP4ファイルを生成中...';
    case 'downloading': {
      const pct =
        item.totalSegments > 0
          ? Math.round((item.completedSegments / item.totalSegments) * 100)
          : 0;
      return `取得中 ${item.completedSegments} / ${item.totalSegments} (${pct}%)`;
    }
    case 'queued':
      return '待機中';
    default:
      return '';
  }
}

export function DownloadsView({
  queue,
  history,
  readyFiles,
  savingStates,
  onCancel,
  onRetry,
  onPlayHistory,
  onSaveReadyFile,
  onRemoveHistory,
  onClearHistory,
}: DownloadsViewProps) {
  const [historyFilter, setHistoryFilter] = useState('');

  const activeItem = queue.find((item) => item.status !== 'queued') ?? null;
  const queuedItems = queue.filter((item) => item.status === 'queued');

  const filteredHistory = useMemo(() => {
    const q = historyFilter.trim().toLowerCase();
    if (!q) return history;
    return history.filter(
      (h) =>
        h.title.toLowerCase().includes(q) ||
        h.code.toLowerCase().includes(q) ||
        h.filename.toLowerCase().includes(q),
    );
  }, [history, historyFilter]);

  const activePct =
    activeItem && activeItem.totalSegments > 0
      ? Math.round((activeItem.completedSegments / activeItem.totalSegments) * 100)
      : 0;

  return (
    <section className="space-y-8">
      <div className="space-y-1.5 border-b border-zinc-800/80 pb-6">
        <h1 className="text-2xl font-bold tracking-tight text-white">
          ダウンロードキュー・履歴
        </h1>
        <p className="text-sm text-zinc-400">
          キューに追加した MP4 ダウンロードはバックグラウンドで順次処理されます。ジャンル閲覧や検索、別動画の再生をそのまま続けられます。
        </p>
      </div>

      {/* Queue Section */}
      <div className="space-y-4">
        <div className="flex items-center justify-between gap-4">
          <div className="flex items-center gap-2.5">
            <Download className="w-4 h-4 text-rose-500" />
            <h2 className="text-base font-semibold text-white">ダウンロードキュー</h2>
            <span className="text-xs font-mono tabular-nums text-zinc-400">
              {queue.length} 件
            </span>
          </div>
        </div>

        {queue.length === 0 ? (
          <div className="rounded-xl border border-zinc-800/80 bg-[#141418] p-8 text-center space-y-2">
            <Clock className="w-7 h-7 text-zinc-600 mx-auto" />
            <p className="text-sm text-zinc-300">現在キューに入っているダウンロードはありません</p>
            <p className="text-xs text-zinc-500">
              ジャンル・検索一覧の「MP4キュー」ボタン、またはプレイヤー画面の「キューに追加 / MP4 ダウンロード」から追加できます。
            </p>
          </div>
        ) : (
          <div className="space-y-3">
            {activeItem && (
              <div className="rounded-xl border border-rose-500/40 bg-[#141418] p-4 space-y-3">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="min-w-0 flex-1 space-y-1">
                    <div className="flex flex-wrap items-center gap-2 text-xs font-mono tabular-nums">
                      <span className="text-rose-400 font-semibold">{activeItem.code}</span>
                      <span className="text-zinc-600" aria-hidden="true">
                        ·
                      </span>
                      <span className="text-zinc-300">{activeItem.qualityLabel}</span>
                      <span className="text-zinc-600" aria-hidden="true">
                        ·
                      </span>
                      <span className="text-zinc-400 truncate max-w-[260px]">
                        {activeItem.filename}
                      </span>
                    </div>
                    <p className="text-sm font-medium text-white line-clamp-1">
                      {activeItem.title}
                    </p>
                  </div>

                  <button
                    type="button"
                    onClick={() => onCancel(activeItem.id)}
                    className="inline-flex items-center gap-1.5 rounded-md border border-zinc-700 bg-zinc-900 px-3 py-1.5 text-xs font-medium text-zinc-200 hover:bg-zinc-800 transition-colors whitespace-nowrap shrink-0"
                  >
                    <X className="w-3.5 h-3.5" />
                    キャンセル
                  </button>
                </div>

                <div className="space-y-2">
                  <div className="flex flex-wrap items-center justify-between gap-2 text-xs font-mono tabular-nums text-zinc-300">
                    <span className="inline-flex items-center gap-2">
                      <Loader2 className="w-3.5 h-3.5 animate-spin text-rose-500" />
                      {getPhaseLabel(activeItem)}
                    </span>
                    <span className="inline-flex items-center gap-2">
                      <span>{formatBytes(activeItem.downloadedBytes)}</span>
                      {activeItem.bytesPerSec > 0 && (
                        <span className="text-zinc-400">
                          • {formatSpeed(activeItem.bytesPerSec)}
                        </span>
                      )}
                    </span>
                  </div>

                  <div className="h-1.5 w-full overflow-hidden rounded-full bg-zinc-800">
                    <div
                      className="h-full bg-rose-600 transition-all duration-150"
                      style={{
                        width: `${
                          activeItem.status === 'resolving' || activeItem.status === 'preparing'
                            ? 6
                            : Math.max(4, activePct)
                        }%`,
                      }}
                    />
                  </div>
                </div>
              </div>
            )}

            {queuedItems.length > 0 && (
              <div className="divide-y divide-zinc-800/80 rounded-xl border border-zinc-800/80 bg-[#141418]">
                {queuedItems.map((item, idx) => (
                  <div
                    key={item.id}
                    className="flex flex-wrap items-center justify-between gap-3 px-4 py-3"
                  >
                    <div className="min-w-0 flex-1 space-y-0.5">
                      <div className="flex flex-wrap items-center gap-2 text-xs font-mono tabular-nums">
                        <span className="text-zinc-500">#{idx + 1}</span>
                        <span className="text-rose-400 font-medium">{item.code}</span>
                        <span className="text-zinc-600" aria-hidden="true">
                          ·
                        </span>
                        <span className="text-zinc-400">{item.qualityLabel}</span>
                        <span className="text-zinc-600" aria-hidden="true">
                          ·
                        </span>
                        <span className="text-zinc-500">待機中</span>
                      </div>
                      <p className="text-sm text-zinc-200 line-clamp-1">{item.title}</p>
                    </div>

                    <button
                      type="button"
                      onClick={() => onCancel(item.id)}
                      className="inline-flex items-center gap-1 rounded-md border border-zinc-700 bg-zinc-900 px-2.5 py-1 text-xs text-zinc-300 hover:bg-zinc-800 hover:text-white transition-colors whitespace-nowrap shrink-0"
                    >
                      <X className="w-3.5 h-3.5" />
                      解除
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}
      </div>

      {/* History Section */}
      <div className="space-y-4 pt-4 border-t border-zinc-800/80">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <History className="w-4 h-4 text-zinc-400" />
            <h2 className="text-base font-semibold text-white">ダウンロード履歴</h2>
            <span className="text-xs font-mono tabular-nums text-zinc-400">
              {history.length} 件
            </span>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            {history.length > 0 && (
              <>
                <input
                  type="text"
                  value={historyFilter}
                  onChange={(e) => setHistoryFilter(e.target.value)}
                  placeholder="履歴を絞り込み..."
                  className="w-44 sm:w-56 rounded-lg border border-zinc-800 bg-[#141418] px-3 py-1.5 text-xs text-zinc-100 placeholder:text-zinc-500 focus:outline-none focus-visible:ring-2 focus-visible:ring-rose-500"
                />
                <button
                  type="button"
                  onClick={onClearHistory}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-800 bg-[#141418] px-3 py-1.5 text-xs font-medium text-zinc-300 hover:bg-zinc-800 hover:text-white transition-colors whitespace-nowrap shrink-0"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  履歴をクリア
                </button>
              </>
            )}
          </div>
        </div>

        {filteredHistory.length === 0 ? (
          <div className="rounded-xl border border-zinc-800/80 bg-[#141418] p-8 text-center">
            <p className="text-sm text-zinc-400">
              {history.length === 0
                ? 'まだダウンロード履歴はありません'
                : '条件に一致する履歴が見つかりませんでした'}
            </p>
          </div>
        ) : (
          <div className="divide-y divide-zinc-800/80 rounded-xl border border-zinc-800/80 bg-[#141418]">
            {filteredHistory.map((item) => {
              const readyFile = readyFiles[item.id];
              const savingState = savingStates[item.id];
              const canRetry = Boolean(item.m3u8Url || item.slug);
              const canPlay = Boolean(item.m3u8Url || item.slug);

              return (
                <div
                  key={item.id}
                  className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 px-4 py-3.5"
                >
                  <div className="min-w-0 flex-1 space-y-1">
                    <div className="flex flex-wrap items-center gap-2 text-xs font-mono tabular-nums">
                      {item.status === 'completed' ? (
                        <span className="inline-flex items-center gap-1 text-emerald-400 font-medium">
                          <CheckCircle2 className="w-3.5 h-3.5" />
                          完了
                        </span>
                      ) : item.status === 'cancelled' ? (
                        <span className="inline-flex items-center gap-1 text-zinc-400">
                          <XCircle className="w-3.5 h-3.5" />
                          キャンセル
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1 text-rose-400">
                          <XCircle className="w-3.5 h-3.5" />
                          失敗
                        </span>
                      )}

                      <span className="text-zinc-600" aria-hidden="true">
                        ·
                      </span>
                      <span className="text-rose-400 font-medium">{item.code}</span>
                      <span className="text-zinc-600" aria-hidden="true">
                        ·
                      </span>
                      <span className="text-zinc-400">{item.qualityLabel}</span>

                      {item.sizeBytes > 0 && (
                        <>
                          <span className="text-zinc-600" aria-hidden="true">
                            ·
                          </span>
                          <span className="text-zinc-300">{formatBytes(item.sizeBytes)}</span>
                        </>
                      )}

                      <span className="text-zinc-600" aria-hidden="true">
                        ·
                      </span>
                      <span className="text-zinc-500">
                        {formatTimestamp(item.completedAt)}
                      </span>
                    </div>

                    <p className="text-sm font-medium text-zinc-100 line-clamp-1">
                      {item.title}
                    </p>

                    {item.error && (
                      <p className="text-xs text-rose-300">{item.error}</p>
                    )}
                    {savingState?.status === 'error' && savingState.error && (
                      <p className="text-xs text-rose-300">{savingState.error}</p>
                    )}
                  </div>

                  <div className="flex flex-wrap items-center gap-2 shrink-0">
                    {readyFile && item.status === 'completed' && (
                      <>
                        {savingState?.status === 'saving' ? (
                          <button
                            type="button"
                            disabled
                            className="inline-flex items-center gap-1.5 rounded-md bg-emerald-700/80 px-3 py-1.5 text-xs font-semibold text-white cursor-wait whitespace-nowrap shrink-0"
                          >
                            <Loader2 className="w-3.5 h-3.5 animate-spin" />
                            保存中 {savingState.progress}%
                          </button>
                        ) : savingState?.status === 'ready' && savingState.blobUrl ? (
                          <a
                            href={savingState.blobUrl}
                            download={readyFile.filename}
                            className="inline-flex items-center gap-1.5 rounded-md bg-emerald-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-emerald-500 transition-colors whitespace-nowrap shrink-0"
                          >
                            <Download className="w-3.5 h-3.5" />
                            再保存
                          </a>
                        ) : (
                          <button
                            type="button"
                            onClick={() => onSaveReadyFile(readyFile)}
                            className="inline-flex items-center gap-1.5 rounded-md bg-emerald-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-emerald-500 transition-colors whitespace-nowrap shrink-0"
                          >
                            <Download className="w-3.5 h-3.5" />
                            {savingState?.status === 'done' ? '保存済み' : '保存'}
                          </button>
                        )}
                        <a
                          href={readyFile.fileUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-1 rounded-md border border-emerald-500/40 bg-emerald-950/30 px-2.5 py-1.5 text-xs font-medium text-emerald-200 hover:bg-emerald-900/40 transition-colors whitespace-nowrap shrink-0"
                        >
                          <ExternalLink className="w-3 h-3" />
                          別タブ保存
                        </a>
                      </>
                    )}

                    {canPlay && (
                      <button
                        type="button"
                        onClick={() => onPlayHistory(item)}
                        className="inline-flex items-center gap-1 rounded-md border border-zinc-700 bg-zinc-900 px-2.5 py-1.5 text-xs font-medium text-zinc-200 hover:bg-zinc-800 transition-colors whitespace-nowrap shrink-0"
                      >
                        <Play className="w-3 h-3 fill-current" />
                        再生
                      </button>
                    )}

                    {canRetry && (
                      <button
                        type="button"
                        onClick={() => onRetry(item)}
                        className="inline-flex items-center gap-1 rounded-md border border-zinc-700 bg-zinc-900 px-2.5 py-1.5 text-xs font-medium text-zinc-200 hover:bg-zinc-800 transition-colors whitespace-nowrap shrink-0"
                      >
                        <RefreshCw className="w-3 h-3" />
                        再キュー
                      </button>
                    )}

                    <button
                      type="button"
                      onClick={() => onRemoveHistory(item.id)}
                      aria-label="履歴から削除"
                      className="inline-flex items-center justify-center rounded-md border border-zinc-800 bg-zinc-900/60 p-1.5 text-zinc-400 hover:text-white hover:bg-zinc-800 transition-colors shrink-0"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </section>
  );
}
