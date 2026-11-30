import { useCallback, useEffect, useRef, useState } from 'react';
import type { DownloadHistoryItem, DownloadQueueItem } from '../types';
import { isAppleMobileBrowser, sanitizeMp4Filename } from '../utils/mp4Downloader';

const HISTORY_STORAGE_KEY = 'streamlens_download_history_v1';
const MAX_HISTORY_ITEMS = 80;

export interface EnqueueDownloadInput {
  title: string;
  code: string;
  slug?: string;
  thumbnail?: string;
  m3u8Url?: string;
  qualityLabel?: string;
  filenameBase?: string;
}

export interface ReadyFileEntry {
  fileUrl: string;
  filename: string;
  sizeBytes: number;
}

interface ServerJobDto {
  id: string;
  title: string;
  code: string;
  slug?: string;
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

export function useDownloadManager(buildHeaders: () => Record<string, string>) {
  const [queue, setQueue] = useState<DownloadQueueItem[]>([]);
  const [history, setHistory] = useState<DownloadHistoryItem[]>(loadInitialHistory);
  const [readyFiles, setReadyFiles] = useState<Record<string, ReadyFileEntry>>({});
  const [latestReadyId, setLatestReadyId] = useState<string | null>(null);

  const buildHeadersRef = useRef(buildHeaders);
  buildHeadersRef.current = buildHeaders;

  const seenFinishedIdsRef = useRef<Set<string>>(new Set());
  const autoTriggeredIdsRef = useRef<Set<string>>(new Set());

  const syncServerJobs = useCallback(async () => {
    try {
      const res = await fetch('/api/download-jobs');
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

        if (job.status === 'completed' && job.fileReady && job.fileUrl) {
          nextReadyFiles[job.id] = {
            fileUrl: job.fileUrl,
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
            m3u8Url: job.m3u8Url,
            qualityLabel: job.qualityLabel,
            filename: job.filename,
            sizeBytes: job.sizeBytes ?? job.downloadedBytes,
            status: finishedStatus,
            error: job.error,
            createdAt: job.createdAt,
            completedAt: job.completedAt ?? Date.now(),
          });

          if (job.status === 'completed' && job.fileReady && job.fileUrl) {
            newestCompletedId = job.id;
            if (!isAppleMobileBrowser() && !autoTriggeredIdsRef.current.has(job.id)) {
              autoTriggeredIdsRef.current.add(job.id);
              try {
                triggerHttpFileDownload(job.fileUrl, job.filename);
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

  // Initial sync on mount
  useEffect(() => {
    void syncServerJobs();
  }, [syncServerJobs]);

  // Poll rapidly only while active/queued jobs exist
  useEffect(() => {
    if (queue.length === 0) return;
    const timer = window.setInterval(() => {
      void syncServerJobs();
    }, 450);
    return () => {
      window.clearInterval(timer);
    };
  }, [queue.length, syncServerJobs]);

  const enqueueDownload = useCallback(
    (input: EnqueueDownloadInput): { added: boolean; id: string } => {
      const trimmedUrl = (input.m3u8Url || '').trim();
      const trimmedSlug = (input.slug || '').trim();

      const tempId =
        typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
          ? crypto.randomUUID()
          : `dl_${Date.now()}`;

      const optimisticItem: DownloadQueueItem = {
        id: tempId,
        title: input.title || input.code || '動画',
        code: input.code || 'VIDEO',
        slug: trimmedSlug || undefined,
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
            (!trimmedUrl && trimmedSlug && item.slug === trimmedSlug),
        );
        return dup ? prev : [...prev, optimisticItem];
      });

      void (async () => {
        try {
          const res = await fetch('/api/download-jobs', {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              ...buildHeadersRef.current(),
            },
            body: JSON.stringify({
              m3u8Url: trimmedUrl || undefined,
              slug: trimmedSlug || undefined,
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
      void fetch(`/api/download-jobs/${encodeURIComponent(id)}`, {
        method: 'DELETE',
      }).then(() => syncServerJobs());
    },
    [syncServerJobs],
  );

  const retryHistoryItem = useCallback(
    (entry: DownloadHistoryItem) => {
      enqueueDownload({
        title: entry.title,
        code: entry.code,
        slug: entry.slug,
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
    setHistory((prev) => {
      const next = prev.filter((item) => item.id !== id);
      saveHistoryToStorage(next);
      return next;
    });
    void fetch(`/api/download-jobs/${encodeURIComponent(id)}`, {
      method: 'DELETE',
    });
  }, []);

  const clearHistory = useCallback(() => {
    setLatestReadyId(null);
    setReadyFiles({});
    setHistory([]);
    saveHistoryToStorage([]);
    void fetch('/api/download-jobs', { method: 'DELETE' });
  }, []);

  const dismissLatestReady = useCallback(() => {
    setLatestReadyId(null);
  }, []);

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
    latestReadyHistoryItem,
    latestReadyFile,
    enqueueDownload,
    cancelDownload,
    retryHistoryItem,
    removeHistoryItem,
    clearHistory,
    dismissLatestReady,
  };
}
