import { useCallback, useEffect, useRef, useState } from 'react';
import type { DownloadHistoryItem, DownloadQueueItem, SourceSite } from '../types';
import { buildApiUrl, DEFAULT_WORKER_API_BASE } from '../utils/apiBase';
import {
  isAppleMobileBrowser,
  sanitizeMp4Filename,
  triggerBlobDownload,
} from '../utils/mp4Downloader';

const HISTORY_STORAGE_KEY = 'streamlens_download_history_v1';
const MAX_HISTORY_ITEMS = 80;
const SAVE_CHUNK_BYTES = 8 * 1024 * 1024; // 8 MB chunks stay well under proxy/Cloud Run limits

export interface EnqueueDownloadInput {
  title: string;
  code: string;
  slug?: string;
  site?: SourceSite;
  pageUrl?: string;
  thumbnail?: string;
  m3u8Url?: string;
  qualityLabel?: string;
  filenameBase?: string;
}

export interface ReadyFileEntry {
  id: string;
  fileUrl: string;
  filename: string;
  sizeBytes: number;
}

export interface SaveFileState {
  status: 'saving' | 'ready' | 'done' | 'error';
  progress: number;
  blobUrl?: string;
  error?: string;
}

interface ServerJobDto {
  id: string;
  title: string;
  code: string;
  slug?: string;
  site?: SourceSite;
  pageUrl?: string;
  m3u8Url: string;
  qualityLabel: string;
  filename: string;
  status: DownloadQueueItem['status'];
  completedSegments: number;
  totalSegments: number;
  downloadedBytes: number;
  bytesPerSec: number;
  sizeBytes?: number;
  fileReady: boolean;
  fileUrl?: string;
  error?: string;
  createdAt: number;
  completedAt?: number;
}

function loadInitialHistory(): DownloadHistoryItem[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = window.localStorage.getItem(HISTORY_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter(
        (item): item is DownloadHistoryItem =>
          Boolean(item) &&
          typeof item === 'object' &&
          typeof item.id === 'string' &&
          typeof item.title === 'string',
      )
      .slice(0, MAX_HISTORY_ITEMS);
  } catch {
    return [];
  }
}

function saveHistoryToStorage(items: DownloadHistoryItem[]): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(
      HISTORY_STORAGE_KEY,
      JSON.stringify(items.slice(0, MAX_HISTORY_ITEMS)),
    );
  } catch {
    // Ignore storage quota errors
  }
}

function isActiveJobStatus(status: DownloadQueueItem['status']): boolean {
  return (
    status === 'queued' ||
    status === 'resolving' ||
    status === 'preparing' ||
    status === 'downloading' ||
    status === 'finalizing'
  );
}

function triggerHttpFileDownload(fileUrl: string, filename: string): void {
  const a = document.createElement('a');
  a.href = fileUrl;
  a.download = filename;
  a.rel = 'noopener';
  a.style.display = 'none';
  document.body.appendChild(a);
  a.click();
  setTimeout(() => {
    a.remove();
  }, 5000);
}

export function useDownloadManager(
  buildHeaders: () => Record<string, string>,
  enabled = true,
  apiBaseUrl: string = DEFAULT_WORKER_API_BASE,
) {
  const [queue, setQueue] = useState<DownloadQueueItem[]>([]);
  const [history, setHistory] = useState<DownloadHistoryItem[]>(loadInitialHistory);
  const [readyFiles, setReadyFiles] = useState<Record<string, ReadyFileEntry>>({});
  const [savingStates, setSavingStates] = useState<Record<string, SaveFileState>>({});
  const [latestReadyId, setLatestReadyId] = useState<string | null>(null);

  const buildHeadersRef = useRef(buildHeaders);
  buildHeadersRef.current = buildHeaders;

  const apiBaseRef = useRef(apiBaseUrl);
  apiBaseRef.current = apiBaseUrl;

  const enabledRef = useRef(enabled);
  enabledRef.current = enabled;

  const seenFinishedIdsRef = useRef<Set<string>>(new Set());
  const autoTriggeredIdsRef = useRef<Set<string>>(new Set());
  const blobUrlsRef = useRef<Record<string, string>>({});

  useEffect(() => {
    const urlsMap = blobUrlsRef.current;
    return () => {
      for (const url of Object.values(urlsMap)) {
        URL.revokeObjectURL(url);
      }
    };
  }, []);

  const syncServerJobs = useCallback(async () => {
    if (!enabledRef.current) return;
    const base = apiBaseRef.current;
    try {
      const res = await fetch(buildApiUrl('/api/download-jobs', base), {
        headers: buildHeadersRef.current(),
      });
      if (!res.ok) return;
      const data = (await res.json()) as { ok?: boolean; jobs?: ServerJobDto[] };
      if (!data.ok || !Array.isArray(data.jobs)) return;

      const nextQueue: DownloadQueueItem[] = [];
      const nextReadyFiles: Record<string, ReadyFileEntry> = {};
      const newlyFinished: DownloadHistoryItem[] = [];
      let newestCompletedId: string | null = null;

      for (const job of data.jobs) {
        if (isActiveJobStatus(job.status)) {
          nextQueue.push({
            id: job.id,
            title: job.title,
            code: job.code,
            slug: job.slug,
            site: job.site,
            pageUrl: job.pageUrl,
            m3u8Url: job.m3u8Url,
            qualityLabel: job.qualityLabel,
            filename: job.filename,
            status: job.status,
            completedSegments: job.completedSegments,
            totalSegments: job.totalSegments,
            downloadedBytes: job.downloadedBytes,
            bytesPerSec: job.bytesPerSec,
            sizeBytes: job.sizeBytes,
            error: job.error,
            createdAt: job.createdAt,
            completedAt: job.completedAt,
          });
          continue;
        }

        const resolvedFileUrl = job.fileUrl ? buildApiUrl(job.fileUrl, base) : undefined;
        if (job.status === 'completed' && job.fileReady && resolvedFileUrl) {
          nextReadyFiles[job.id] = {
            id: job.id,
            fileUrl: resolvedFileUrl,
            filename: job.filename,
            sizeBytes: job.sizeBytes ?? job.downloadedBytes,
          };
        }

        if (!seenFinishedIdsRef.current.has(job.id)) {
          seenFinishedIdsRef.current.add(job.id);
          const finishedStatus: DownloadHistoryItem['status'] =
            job.status === 'completed'
              ? 'completed'
              : job.status === 'cancelled'
                ? 'cancelled'
                : 'error';

          newlyFinished.push({
            id: job.id,
            title: job.title,
            code: job.code,
            slug: job.slug,
            site: job.site,
            pageUrl: job.pageUrl,
            m3u8Url: job.m3u8Url,
            qualityLabel: job.qualityLabel,
            filename: job.filename,
            sizeBytes: job.sizeBytes ?? job.downloadedBytes,
            status: finishedStatus,
            error: job.error,
            createdAt: job.createdAt,
            completedAt: job.completedAt ?? Date.now(),
          });

          if (job.status === 'completed' && job.fileReady && resolvedFileUrl) {
            newestCompletedId = job.id;
            if (!isAppleMobileBrowser() && !autoTriggeredIdsRef.current.has(job.id)) {
              autoTriggeredIdsRef.current.add(job.id);
              try {
                triggerHttpFileDownload(resolvedFileUrl, job.filename);
              } catch {
                // Manual save buttons remain available
              }
            }
          }
        }
      }

      setQueue(nextQueue);
      setReadyFiles(nextReadyFiles);

      if (newlyFinished.length > 0) {
        setHistory((prev) => {
          const existingIds = new Set(prev.map((h) => h.id));
          const uniqueNew = newlyFinished.filter((item) => !existingIds.has(item.id));
          if (uniqueNew.length === 0) return prev;
          const merged = [...uniqueNew, ...prev].slice(0, MAX_HISTORY_ITEMS);
          saveHistoryToStorage(merged);
          return merged;
        });
      }

      if (newestCompletedId) {
        setLatestReadyId(newestCompletedId);
      }
    } catch {
      // Ignore transient polling error
    }
  }, []);

  useEffect(() => {
    if (!enabled) return;
    void syncServerJobs();
  }, [syncServerJobs, enabled, apiBaseUrl]);

  useEffect(() => {
    if (!enabled || queue.length === 0) return;
    const timer = window.setInterval(() => {
      void syncServerJobs();
    }, 450);
    return () => {
      window.clearInterval(timer);
    };
  }, [enabled, queue.length, syncServerJobs]);

  const enqueueDownload = useCallback(
    (input: EnqueueDownloadInput): { added: boolean; id: string } => {
      const trimmedUrl = (input.m3u8Url || '').trim();
      const trimmedSlug = (input.slug || '').trim();
      const trimmedPageUrl = (input.pageUrl || '').trim();

      const tempId =
        typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
          ? crypto.randomUUID()
          : `dl_${Date.now()}`;

      const optimisticItem: DownloadQueueItem = {
        id: tempId,
        title: input.title || input.code || '動画',
        code: input.code || 'VIDEO',
        slug: trimmedSlug || undefined,
        site: input.site,
        pageUrl: trimmedPageUrl || undefined,
        thumbnail: input.thumbnail,
        m3u8Url: trimmedUrl,
        qualityLabel: input.qualityLabel || '最高画質',
        filename: sanitizeMp4Filename(
          input.filenameBase || input.code || input.title || 'video',
        ),
        status: 'queued',
        completedSegments: 0,
        totalSegments: 0,
        downloadedBytes: 0,
        bytesPerSec: 0,
        createdAt: Date.now(),
      };

      setQueue((prev) => {
        const dup = prev.some(
          (item) =>
            (trimmedUrl && item.m3u8Url === trimmedUrl) ||
            (!trimmedUrl && trimmedPageUrl && item.pageUrl === trimmedPageUrl) ||
            (!trimmedUrl &&
              !trimmedPageUrl &&
              trimmedSlug &&
              item.slug === trimmedSlug &&
              (item.site ?? 'njavtv') === (input.site ?? 'njavtv')),
        );
        return dup ? prev : [...prev, optimisticItem];
      });

      void (async () => {
        try {
          const res = await fetch(buildApiUrl('/api/download-jobs', apiBaseRef.current), {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              ...buildHeadersRef.current(),
            },
            body: JSON.stringify({
              m3u8Url: trimmedUrl || undefined,
              slug: trimmedSlug || undefined,
              site: input.site,
              pageUrl: trimmedPageUrl || undefined,
              title: input.title,
              code: input.code,
              qualityLabel: input.qualityLabel,
              filenameBase: input.filenameBase,
            }),
          });
          if (!res.ok) {
            const errJson = (await res.json().catch(() => ({}))) as { error?: string };
            throw new Error(errJson.error || 'ダウンロードキューへの追加に失敗しました');
          }
          await syncServerJobs();
        } catch (err) {
          setQueue((prev) => prev.filter((item) => item.id !== tempId));
          setHistory((prev) => {
            const failedEntry: DownloadHistoryItem = {
              id: tempId,
              title: optimisticItem.title,
              code: optimisticItem.code,
              slug: optimisticItem.slug,
              site: optimisticItem.site,
              pageUrl: optimisticItem.pageUrl,
              m3u8Url: optimisticItem.m3u8Url,
              qualityLabel: optimisticItem.qualityLabel,
              filename: optimisticItem.filename,
              sizeBytes: 0,
              status: 'error',
              error: err instanceof Error ? err.message : '追加エラー',
              createdAt: optimisticItem.createdAt,
              completedAt: Date.now(),
            };
            const next = [failedEntry, ...prev].slice(0, MAX_HISTORY_ITEMS);
            saveHistoryToStorage(next);
            return next;
          });
        }
      })();

      return { added: true, id: tempId };
    },
    [syncServerJobs],
  );

  const cancelDownload = useCallback(
    (id: string) => {
      setQueue((prev) => prev.filter((item) => item.id !== id));
      void fetch(
        buildApiUrl(`/api/download-jobs/${encodeURIComponent(id)}`, apiBaseRef.current),
        {
          method: 'DELETE',
          headers: buildHeadersRef.current(),
        },
      ).then(() => syncServerJobs());
    },
    [syncServerJobs],
  );

  const retryHistoryItem = useCallback(
    (entry: DownloadHistoryItem) => {
      enqueueDownload({
        title: entry.title,
        code: entry.code,
        slug: entry.slug,
        site: entry.site,
        pageUrl: entry.pageUrl,
        m3u8Url: entry.m3u8Url,
        qualityLabel: entry.qualityLabel,
        filenameBase: entry.filename,
      });
    },
    [enqueueDownload],
  );

  const removeHistoryItem = useCallback((id: string) => {
    setLatestReadyId((prev) => (prev === id ? null : prev));
    setReadyFiles((prev) => {
      if (!prev[id]) return prev;
      const copy = { ...prev };
      delete copy[id];
      return copy;
    });
    if (blobUrlsRef.current[id]) {
      URL.revokeObjectURL(blobUrlsRef.current[id]);
      delete blobUrlsRef.current[id];
    }
    setSavingStates((prev) => {
      if (!prev[id]) return prev;
      const copy = { ...prev };
      delete copy[id];
      return copy;
    });
    setHistory((prev) => {
      const next = prev.filter((item) => item.id !== id);
      saveHistoryToStorage(next);
      return next;
    });
    void fetch(
      buildApiUrl(`/api/download-jobs/${encodeURIComponent(id)}`, apiBaseRef.current),
      {
        method: 'DELETE',
        headers: buildHeadersRef.current(),
      },
    );
  }, []);

  const clearHistory = useCallback(() => {
    setLatestReadyId(null);
    setReadyFiles({});
    for (const url of Object.values(blobUrlsRef.current)) {
      URL.revokeObjectURL(url);
    }
    blobUrlsRef.current = {};
    setSavingStates({});
    setHistory([]);
    saveHistoryToStorage([]);
    void fetch(buildApiUrl('/api/download-jobs', apiBaseRef.current), {
      method: 'DELETE',
      headers: buildHeadersRef.current(),
    });
  }, []);

  const dismissLatestReady = useCallback(() => {
    setLatestReadyId(null);
  }, []);

  const saveReadyFile = useCallback(
    async (readyFile: ReadyFileEntry) => {
      const id = readyFile.id;
      const existingBlob = blobUrlsRef.current[id];
      if (existingBlob) {
        triggerBlobDownload(existingBlob, readyFile.filename);
        return;
      }

      setSavingStates((prev) => {
        if (prev[id]?.status === 'saving') return prev;
        return { ...prev, [id]: { status: 'saving', progress: 0 } };
      });

      try {
        const headRes = await fetch(readyFile.fileUrl, { method: 'HEAD' });
        if (!headRes.ok) {
          setReadyFiles((prev) => {
            if (!prev[id]) return prev;
            const copy = { ...prev };
            delete copy[id];
            return copy;
          });
          void syncServerJobs();
          setSavingStates((prev) => ({
            ...prev,
            [id]: {
              status: 'error',
              progress: 0,
              error: '保存ファイルが期限切れまたは削除されています。「再キュー」から再取得してください。',
            },
          }));
          return;
        }

        const headerLen = Number.parseInt(headRes.headers.get('content-length') ?? '0', 10);
        const totalSize = Number.isFinite(headerLen) && headerLen > 0 ? headerLen : readyFile.sizeBytes;
        if (!totalSize || totalSize <= 0) {
          throw new Error('ファイルサイズを取得できませんでした');
        }

        type PickerFn = (opts?: unknown) => Promise<{
          createWritable: () => Promise<{
            write: (data: Blob) => Promise<void>;
            close: () => Promise<void>;
            abort: () => Promise<void>;
          }>;
        }>;
        const showPicker = (window as unknown as { showSaveFilePicker?: PickerFn }).showSaveFilePicker;
        let writable: Awaited<ReturnType<Awaited<ReturnType<PickerFn>>['createWritable']>> | null = null;

        if (typeof showPicker === 'function' && window.self === window.top) {
          try {
            const handle = await showPicker({
              suggestedName: readyFile.filename,
              types: [{ description: 'MP4 Video', accept: { 'video/mp4': ['.mp4'] } }],
            });
            writable = await handle.createWritable();
          } catch (pickerErr) {
            if (pickerErr instanceof DOMException && pickerErr.name === 'AbortError') {
              setSavingStates((prev) => {
                const copy = { ...prev };
                delete copy[id];
                return copy;
              });
              return;
            }
            writable = null;
          }
        }

        const maxBlobBytes = isAppleMobileBrowser()
          ? 550 * 1024 * 1024
          : 1500 * 1024 * 1024;
        if (!writable && totalSize > maxBlobBytes) {
          setSavingStates((prev) => ({
            ...prev,
            [id]: {
              status: 'error',
              progress: 0,
              error: 'ファイルサイズが大きいため、右側の「別タブ保存」から直接保存してください。',
            },
          }));
          return;
        }

        const chunks: Blob[] = [];
        let offset = 0;

        try {
          while (offset < totalSize) {
            const end = Math.min(offset + SAVE_CHUNK_BYTES - 1, totalSize - 1);
            const chunkRes = await fetch(readyFile.fileUrl, {
              headers: { Range: `bytes=${offset}-${end}` },
            });
            if (!chunkRes.ok) {
              throw new Error(`データ取得エラー (HTTP ${chunkRes.status})`);
            }
            const chunkBlob = await chunkRes.blob();
            if (chunkBlob.size === 0) {
              throw new Error('空のデータチャンクを受信しました');
            }

            if (writable) {
              await writable.write(chunkBlob);
            } else {
              chunks.push(chunkBlob);
            }

            offset += chunkBlob.size;
            const pct = Math.min(99, Math.round((offset / totalSize) * 100));
            setSavingStates((prev) => ({
              ...prev,
              [id]: { status: 'saving', progress: pct },
            }));
          }

          if (writable) {
            await writable.close();
            setSavingStates((prev) => ({
              ...prev,
              [id]: { status: 'done', progress: 100 },
            }));
            return;
          }
        } catch (streamErr) {
          if (writable) {
            await writable.abort().catch(() => {});
          }
          throw streamErr;
        }

        const fullBlob = new Blob(chunks, { type: 'video/mp4' });
        chunks.length = 0;
        const blobUrl = URL.createObjectURL(fullBlob);
        blobUrlsRef.current[id] = blobUrl;

        setSavingStates((prev) => ({
          ...prev,
          [id]: { status: 'ready', progress: 100, blobUrl },
        }));

        triggerBlobDownload(blobUrl, readyFile.filename);
      } catch (err) {
        setSavingStates((prev) => ({
          ...prev,
          [id]: {
            status: 'error',
            progress: 0,
            error: err instanceof Error ? err.message : 'ファイルの保存に失敗しました',
          },
        }));
      }
    },
    [syncServerJobs],
  );

  const activeItem =
    queue.find(
      (item) =>
        item.status === 'resolving' ||
        item.status === 'preparing' ||
        item.status === 'downloading' ||
        item.status === 'finalizing',
    ) ?? null;

  const queuedItems = queue.filter((item) => item.status === 'queued');
  const latestReadyHistoryItem = latestReadyId
    ? history.find((h) => h.id === latestReadyId) ?? null
    : null;
  const latestReadyFile = latestReadyId ? readyFiles[latestReadyId] ?? null : null;

  return {
    queue,
    activeItem,
    queuedItems,
    history,
    readyFiles,
    savingStates,
    latestReadyHistoryItem,
    latestReadyFile,
    enqueueDownload,
    cancelDownload,
    retryHistoryItem,
    removeHistoryItem,
    clearHistory,
    dismissLatestReady,
    saveReadyFile,
  };
}
