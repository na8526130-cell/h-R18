import crypto from 'node:crypto';
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import muxjs from 'mux.js';
import { extractStreamsFromHtml } from './extractor.ts';
import {
  bridgeFetchBinary,
  DEFAULT_USER_AGENT,
  fetchTargetPage,
} from './fetcher.ts';
import type { FetchPageOptions } from './fetcher.ts';
import {
  parseHlsMasterVariants,
  parseMediaPlaylist,
  patchInitSegmentDuration,
  sequenceToIv,
} from './hls_downloader.ts';
import { sanitizeSlug, validateExternalUrl } from './security.ts';

const JOBS_DIR = path.join(os.tmpdir(), 'streamlens_jobs');
const MAX_COMPLETED_FILES = 6;
const MAX_TOTAL_DISK_BYTES = 6 * 1024 * 1024 * 1024; // 6 GB
const JOB_ID_RE = /^[a-zA-Z0-9_-]{8,64}$/;

export type ServerJobStatus =
  | 'queued'
  | 'resolving'
  | 'preparing'
  | 'downloading'
  | 'finalizing'
  | 'completed'
  | 'error'
  | 'cancelled';

export interface PublicDownloadJob {
  id: string;
  title: string;
  code: string;
  slug?: string;
  m3u8Url: string;
  qualityLabel: string;
  filename: string;
  status: ServerJobStatus;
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

interface InternalDownloadJob extends PublicDownloadJob {
  filePath?: string;
  abortController?: AbortController;
  fetchOpts: FetchPageOptions;
}

export interface CreateDownloadJobInput {
  m3u8Url?: string;
  slug?: string;
  title?: string;
  code?: string;
  qualityLabel?: string;
  filenameBase?: string;
  fetchOpts: FetchPageOptions;
}

function sanitizeMp4Filename(raw: string): string {
  const cleaned = raw
    .replace(/[\r\n"/\\<>:*?|]+/g, '_')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 90)
    .replace(/\.(mp4|ts|m3u8)$/i, '');
  return `${cleaned || 'video'}.mp4`;
}

async function ensureJobsDirClean(): Promise<void> {
  await fsp.mkdir(JOBS_DIR, { recursive: true });
  try {
    const entries = await fsp.readdir(JOBS_DIR);
    for (const entry of entries) {
      await fsp.unlink(path.join(JOBS_DIR, entry)).catch(() => {});
    }
  } catch {
    // Ignore initial cleanup errors
  }
}

void ensureJobsDirClean();

function writeChunkToStream(stream: fs.WriteStream, chunk: Buffer): Promise<void> {
  if (chunk.length === 0) return Promise.resolve();
  return new Promise((resolve, reject) => {
    const onError = (err: Error) => {
      stream.off('drain', onDrain);
      reject(err);
    };
    const onDrain = () => {
      stream.off('error', onError);
      resolve();
    };
    const canContinue = stream.write(chunk);
    if (canContinue) {
      stream.off('error', onError);
      resolve();
    } else {
      stream.once('error', onError);
      stream.once('drain', onDrain);
    }
  });
}

function closeStream(stream: fs.WriteStream): Promise<void> {
  return new Promise((resolve, reject) => {
    stream.once('error', reject);
    stream.end(() => {
      stream.off('error', reject);
      resolve();
    });
  });
}

const jobs: InternalDownloadJob[] = [];
let processing = false;

function toPublicJob(job: InternalDownloadJob): PublicDownloadJob {
  const fileReady = Boolean(job.status === 'completed' && job.filePath);
  return {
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
    fileReady,
    fileUrl: fileReady ? `/api/download-jobs/${encodeURIComponent(job.id)}/file` : undefined,
    error: job.error,
    createdAt: job.createdAt,
    completedAt: job.completedAt,
  };
}

async function pruneOldCompletedFiles(): Promise<void> {
  const withFiles = jobs
    .filter((j) => j.status === 'completed' && j.filePath)
    .sort((a, b) => (a.completedAt ?? a.createdAt) - (b.completedAt ?? b.createdAt));

  let totalSize = withFiles.reduce((acc, j) => acc + (j.sizeBytes ?? 0), 0);

  while (
    withFiles.length > MAX_COMPLETED_FILES ||
    (totalSize > MAX_TOTAL_DISK_BYTES && withFiles.length > 1)
  ) {
    const oldest = withFiles.shift();
    if (!oldest?.filePath) break;
    await fsp.unlink(oldest.filePath).catch(() => {});
    totalSize -= oldest.sizeBytes ?? 0;
    oldest.filePath = undefined;
  }
}

async function runJob(job: InternalDownloadJob): Promise<void> {
  const controller = new AbortController();
  job.abortController = controller;
  const signal = controller.signal;

  const ua = job.fetchOpts.userAgent?.trim() || DEFAULT_USER_AGENT;
  const reqHeaders = {
    'User-Agent': ua,
    Referer: 'https://njavtv.com/',
    Origin: 'https://njavtv.com',
    Accept: '*/*',
  };

  await fsp.mkdir(JOBS_DIR, { recursive: true });
  const partPath = path.join(JOBS_DIR, `${job.id}.mp4.part`);
  const finalPath = path.join(JOBS_DIR, `${job.id}.mp4`);
  let writeStream: fs.WriteStream | null = null;

  try {
    let targetUrl = job.m3u8Url;

    if (!targetUrl) {
      if (!job.slug) {
        throw new Error('ストリームURLまたは動画スラッグが指定されていません');
      }
      job.status = 'resolving';
      const slug = sanitizeSlug(job.slug);
      const pageRes = await fetchTargetPage(`https://njavtv.com/ja/${slug}`, job.fetchOpts);
      if (!pageRes.ok) {
        throw new Error(pageRes.error || '動画ページの取得に失敗しました');
      }
      const detail = extractStreamsFromHtml(pageRes.html, pageRes.finalUrl);
      const primary = detail.streams[0];
      if (!primary?.url) {
        throw new Error('抽出可能な .m3u8 ストリームが見つかりませんでした');
      }
      targetUrl = primary.url;
      job.m3u8Url = targetUrl;
      if (detail.title) job.title = detail.title;
      if (detail.code) job.code = detail.code;
      job.qualityLabel = primary.label || primary.quality || job.qualityLabel;
      job.filename = sanitizeMp4Filename(job.code || job.title);
    }

    if (signal.aborted) throw new DOMException('Aborted', 'AbortError');

    job.status = 'preparing';
    const validated = await validateExternalUrl(targetUrl);
    targetUrl = validated.toString();

    // Direct MP4 case
    if (/\.mp4(\?|$)/i.test(validated.pathname)) {
      const startTime = performance.now();
      const mp4Res = await bridgeFetchBinary(targetUrl, reqHeaders, {
        timeoutSec: 30,
        maxBytes: 25 * 1024 * 1024,
      });
      if (!mp4Res.ok) {
        throw new Error(`MP4取得失敗: HTTP ${mp4Res.status}`);
      }
      await fsp.writeFile(finalPath, mp4Res.buffer);
      const elapsed = Math.max(0.05, (performance.now() - startTime) / 1000);
      job.totalSegments = 1;
      job.completedSegments = 1;
      job.downloadedBytes = mp4Res.buffer.length;
      job.bytesPerSec = Math.round(mp4Res.buffer.length / elapsed);
      job.sizeBytes = mp4Res.buffer.length;
      job.filePath = finalPath;
      job.status = 'completed';
      job.completedAt = Date.now();
      await pruneOldCompletedFiles();
      return;
    }

    let playlistRes = await bridgeFetchBinary(targetUrl, reqHeaders, {
      timeoutSec: 15,
      maxBytes: 4 * 1024 * 1024,
    });
    if (!playlistRes.ok) {
      throw new Error(`プレイリスト取得失敗: HTTP ${playlistRes.status}`);
    }

    let playlistText = playlistRes.buffer.toString('utf8');
    if (playlistText.includes('#EXT-X-STREAM-INF')) {
      const variants = parseHlsMasterVariants(playlistText, playlistRes.finalUrl);
      if (variants.length === 0) {
        throw new Error('有効なストリームバリアントが見つかりませんでした');
      }
      targetUrl = variants[0].url;
      job.m3u8Url = targetUrl;
      job.qualityLabel = variants[0].label;

      playlistRes = await bridgeFetchBinary(targetUrl, reqHeaders, {
        timeoutSec: 15,
        maxBytes: 4 * 1024 * 1024,
      });
      if (!playlistRes.ok) {
        throw new Error(`バリアント取得失敗: HTTP ${playlistRes.status}`);
      }
      playlistText = playlistRes.buffer.toString('utf8');
    }

    const parsed = parseMediaPlaylist(playlistText, playlistRes.finalUrl);
    if (parsed.segments.length === 0) {
      throw new Error('ダウンロード可能な動画セグメントが見つかりませんでした');
    }

    job.totalSegments = parsed.segments.length;
    job.status = 'downloading';

    const keyCache = new Map<string, Promise<Buffer>>();
    const getAesKey = (keyUri: string): Promise<Buffer> => {
      const cached = keyCache.get(keyUri);
      if (cached) return cached;
      const promise = (async () => {
        const keyRes = await bridgeFetchBinary(keyUri, reqHeaders, {
          timeoutSec: 10,
          maxBytes: 1024,
        });
        if (!keyRes.ok || keyRes.buffer.length !== 16) {
          throw new Error('AES-128 復号鍵の取得に失敗しました');
        }
        return keyRes.buffer;
      })();
      keyCache.set(keyUri, promise);
      return promise;
    };

    const fetchSegmentBuffer = async (idx: number): Promise<Buffer> => {
      const seg = parsed.segments[idx];
      let lastErr: unknown;
      for (let attempt = 0; attempt < 2; attempt++) {
        if (signal.aborted) throw new DOMException('Aborted', 'AbortError');
        try {
          const segRes = await bridgeFetchBinary(seg.url, reqHeaders, {
            timeoutSec: 20,
            maxBytes: 20 * 1024 * 1024,
          });
          if (!segRes.ok || segRes.buffer.length === 0) {
            throw new Error(`セグメント取得失敗 (${seg.sequence + 1}): HTTP ${segRes.status}`);
          }
          let data = segRes.buffer;
          if (seg.key) {
            const keyBuf = await getAesKey(seg.key.uri);
            const iv = seg.key.iv ?? sequenceToIv(seg.sequence);
            const decipher = crypto.createDecipheriv('aes-128-cbc', keyBuf, iv);
            data = Buffer.concat([decipher.update(data), decipher.final()]);
          }
          return data;
        } catch (err) {
          if (err instanceof DOMException && err.name === 'AbortError') throw err;
          lastErr = err;
        }
      }
      throw lastErr instanceof Error
        ? lastErr
        : new Error(`セグメント取得失敗 (${seg.sequence + 1})`);
    };

    writeStream = fs.createWriteStream(partPath);
    let writeChain: Promise<void> = Promise.resolve();
    let writtenBytes = 0;

    const enqueueWrite = (buf: Buffer) => {
      if (buf.length === 0) return;
      writtenBytes += buf.length;
      const activeStream = writeStream!;
      writeChain = writeChain.then(() => writeChunkToStream(activeStream, buf));
    };

    if (parsed.initMapUrl) {
      const mapRes = await bridgeFetchBinary(parsed.initMapUrl, reqHeaders, {
        timeoutSec: 15,
        maxBytes: 4 * 1024 * 1024,
      });
      if (!mapRes.ok) {
        throw new Error('fMP4 初期化セグメントの取得に失敗しました');
      }
      enqueueWrite(patchInitSegmentDuration(mapRes.buffer, parsed.totalDuration));
    }

    const transmuxer = parsed.initMapUrl
      ? null
      : new muxjs.mp4.Transmuxer({ keepOriginalTimestamps: false });

    if (transmuxer) {
      let wroteInit = false;
      transmuxer.on('data', (segment) => {
        if (signal.aborted) return;
        if (!wroteInit && segment.initSegment) {
          enqueueWrite(
            patchInitSegmentDuration(segment.initSegment, parsed.totalDuration),
          );
          wroteInit = true;
        }
        if (segment.data.length > 0) {
          enqueueWrite(Buffer.from(segment.data));
        }
      });
    }

    const CONCURRENCY = Math.min(12, parsed.segments.length);
    const MAX_READ_AHEAD = 24;
    const pendingResults = new Map<number, Buffer>();
    const flushWaiters: Array<() => void> = [];
    let nextIndex = 0;
    let nextToFlush = 0;
    let completedCount = 0;
    let fetchedBytes = 0;
    const startTime = performance.now();

    const wakeWaiters = () => {
      while (flushWaiters.length > 0) {
        flushWaiters.shift()?.();
      }
    };

    const onAbort = () => wakeWaiters();
    signal.addEventListener('abort', onAbort, { once: true });

    const flushOrdered = () => {
      let advanced = false;
      while (pendingResults.has(nextToFlush)) {
        const buf = pendingResults.get(nextToFlush)!;
        pendingResults.delete(nextToFlush);
        nextToFlush++;
        advanced = true;

        if (transmuxer) {
          transmuxer.push(new Uint8Array(buf));
          transmuxer.flush();
        } else {
          enqueueWrite(buf);
        }
      }
      if (advanced) {
        wakeWaiters();
      }
    };

    const worker = async () => {
      while (true) {
        if (signal.aborted) throw new DOMException('Aborted', 'AbortError');
        if (
          nextIndex < parsed.segments.length &&
          nextIndex - nextToFlush >= MAX_READ_AHEAD
        ) {
          await new Promise<void>((resolve) => flushWaiters.push(resolve));
          continue;
        }

        const idx = nextIndex++;
        if (idx >= parsed.segments.length) return;

        const buf = await fetchSegmentBuffer(idx);
        pendingResults.set(idx, buf);
        completedCount++;
        fetchedBytes += buf.length;

        flushOrdered();

        const elapsedSec = (performance.now() - startTime) / 1000;
        job.completedSegments = completedCount;
        job.downloadedBytes = Math.max(writtenBytes, fetchedBytes);
        job.bytesPerSec = elapsedSec > 0.15 ? Math.round(fetchedBytes / elapsedSec) : 0;
      }
    };

    try {
      await Promise.all(Array.from({ length: CONCURRENCY }, () => worker()));
    } finally {
      signal.removeEventListener('abort', onAbort);
      pendingResults.clear();
      wakeWaiters();
      transmuxer?.dispose?.();
    }

    if (signal.aborted) throw new DOMException('Aborted', 'AbortError');

    job.status = 'finalizing';
    await writeChain;
    await closeStream(writeStream);
    writeStream = null;

    await fsp.rename(partPath, finalPath);
    const stat = await fsp.stat(finalPath);

    const finalElapsed = Math.max(0.1, (performance.now() - startTime) / 1000);
    job.completedSegments = parsed.segments.length;
    job.downloadedBytes = stat.size;
    job.sizeBytes = stat.size;
    job.bytesPerSec = Math.round(fetchedBytes / finalElapsed);
    job.filePath = finalPath;
    job.status = 'completed';
    job.completedAt = Date.now();

    await pruneOldCompletedFiles();
  } catch (err) {
    if (writeStream) {
      writeStream.destroy();
      writeStream = null;
    }
    await fsp.unlink(partPath).catch(() => {});
    await fsp.unlink(finalPath).catch(() => {});

    const isAborted =
      signal.aborted || (err instanceof DOMException && err.name === 'AbortError');
    job.status = isAborted ? 'cancelled' : 'error';
    job.error = isAborted
      ? undefined
      : err instanceof Error
        ? err.message
        : 'MP4 ダウンロードに失敗しました';
    job.completedAt = Date.now();
  } finally {
    job.abortController = undefined;
  }
}

async function processNextJob(): Promise<void> {
  if (processing) return;
  const nextJob = jobs.find((j) => j.status === 'queued');
  if (!nextJob) return;

  processing = true;
  try {
    await runJob(nextJob);
  } finally {
    processing = false;
    if (jobs.some((j) => j.status === 'queued')) {
      queueMicrotask(() => {
        void processNextJob();
      });
    }
  }
}

export async function createDownloadJob(
  input: CreateDownloadJobInput,
): Promise<{ added: boolean; job: PublicDownloadJob }> {
  const trimmedUrl = (input.m3u8Url ?? '').trim();
  const trimmedSlug = (input.slug ?? '').trim();

  if (trimmedUrl) {
    await validateExternalUrl(trimmedUrl);
  } else if (trimmedSlug) {
    sanitizeSlug(trimmedSlug);
  } else {
    throw new Error('url または slug を指定してください');
  }

  const existing = jobs.find((j) => {
    const isActive =
      j.status === 'queued' ||
      j.status === 'resolving' ||
      j.status === 'preparing' ||
      j.status === 'downloading' ||
      j.status === 'finalizing';
    if (!isActive) return false;
    if (trimmedUrl && j.m3u8Url === trimmedUrl) return true;
    if (!trimmedUrl && trimmedSlug && j.slug === trimmedSlug) return true;
    return false;
  });

  if (existing) {
    return { added: false, job: toPublicJob(existing) };
  }

  const id = crypto.randomUUID();
  const filename = sanitizeMp4Filename(
    input.filenameBase || input.code || input.title || 'video',
  );

  const newJob: InternalDownloadJob = {
    id,
    title: input.title?.trim() || input.code?.trim() || '動画',
    code: input.code?.trim() || 'VIDEO',
    slug: trimmedSlug || undefined,
    m3u8Url: trimmedUrl,
    qualityLabel: input.qualityLabel?.trim() || '最高画質',
    filename,
    status: 'queued',
    completedSegments: 0,
    totalSegments: 0,
    downloadedBytes: 0,
    bytesPerSec: 0,
    fileReady: false,
    createdAt: Date.now(),
    fetchOpts: input.fetchOpts,
  };

  jobs.unshift(newJob);
  // Keep job list bounded in memory
  if (jobs.length > 80) {
    const removed = jobs.splice(80);
    for (const old of removed) {
      if (old.filePath) {
        void fsp.unlink(old.filePath).catch(() => {});
      }
    }
  }

  queueMicrotask(() => {
    void processNextJob();
  });

  return { added: true, job: toPublicJob(newJob) };
}

export function listDownloadJobs(): PublicDownloadJob[] {
  // Return queued/active jobs in FIFO order, finished jobs in reverse chronological order
  const activeOrQueued = jobs
    .filter(
      (j) =>
        j.status === 'queued' ||
        j.status === 'resolving' ||
        j.status === 'preparing' ||
        j.status === 'downloading' ||
        j.status === 'finalizing',
    )
    .sort((a, b) => a.createdAt - b.createdAt);

  const finished = jobs
    .filter(
      (j) =>
        j.status === 'completed' ||
        j.status === 'error' ||
        j.status === 'cancelled',
    )
    .sort((a, b) => (b.completedAt ?? b.createdAt) - (a.completedAt ?? a.createdAt));

  return [...activeOrQueued, ...finished].map(toPublicJob);
}

export async function cancelOrDeleteDownloadJob(id: string): Promise<boolean> {
  if (!JOB_ID_RE.test(id)) return false;
  const idx = jobs.findIndex((j) => j.id === id);
  if (idx === -1) return false;
  const job = jobs[idx];

  if (job.abortController) {
    job.abortController.abort();
    return true;
  }

  if (job.filePath) {
    await fsp.unlink(job.filePath).catch(() => {});
    job.filePath = undefined;
  }
  jobs.splice(idx, 1);
  return true;
}

export async function clearFinishedDownloadJobs(): Promise<void> {
  for (let i = jobs.length - 1; i >= 0; i--) {
    const job = jobs[i];
    if (
      job.status === 'completed' ||
      job.status === 'error' ||
      job.status === 'cancelled'
    ) {
      if (job.filePath) {
        await fsp.unlink(job.filePath).catch(() => {});
        job.filePath = undefined;
      }
      jobs.splice(i, 1);
    }
  }
}

export function getCompletedJobFile(
  id: string,
): { filePath: string; filename: string; sizeBytes: number } | null {
  if (!JOB_ID_RE.test(id)) return null;
  const job = jobs.find((j) => j.id === id);
  if (!job || job.status !== 'completed' || !job.filePath) return null;
  if (!fs.existsSync(job.filePath)) {
    job.filePath = undefined;
    return null;
  }
  const stat = fs.statSync(job.filePath);
  return {
    filePath: job.filePath,
    filename: job.filename,
    sizeBytes: stat.size,
  };
}
