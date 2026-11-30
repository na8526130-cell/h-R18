import muxjs from 'mux.js';

export interface Mp4DownloadProgress {
  phase: 'preparing' | 'downloading' | 'finalizing';
  completedSegments: number;
  totalSegments: number;
  downloadedBytes: number;
  bytesPerSec: number;
}

export interface Mp4DownloadResult {
  blob: Blob;
  filename: string;
  sizeBytes: number;
}

interface ParsedSegment {
  proxyUrl: string;
  duration: number;
  sequence: number;
  keyProxyUrl?: string;
  iv?: Uint8Array;
}

function patchInitSegmentDurationBrowser(
  initRaw: Uint8Array,
  totalDurationSec: number,
): Uint8Array {
  const copy = new Uint8Array(initRaw);
  if (!Number.isFinite(totalDurationSec) || totalDurationSec <= 0) {
    return copy;
  }

  const view = new DataView(copy.buffer, copy.byteOffset, copy.byteLength);
  let movieTimescale = 90000;

  const readType = (offset: number): string =>
    String.fromCharCode(
      copy[offset],
      copy[offset + 1],
      copy[offset + 2],
      copy[offset + 3],
    );

  const patchBox = (start: number, end: number) => {
    let off = start;
    while (off + 8 <= end) {
      const size = view.getUint32(off, false);
      if (size < 8 || off + size > end) break;
      const type = readType(off + 4);

      if (type === 'moov' || type === 'trak' || type === 'mdia' || type === 'mvex') {
        patchBox(off + 8, off + size);
      } else if (type === 'mvhd' && size >= 28) {
        if (copy[off + 8] === 0) {
          movieTimescale = view.getUint32(off + 20, false) || 90000;
          const dur = Math.min(0xfffffffe, Math.round(totalDurationSec * movieTimescale));
          view.setUint32(off + 24, dur, false);
        }
      } else if (type === 'tkhd' && size >= 32) {
        if (copy[off + 8] === 0) {
          const dur = Math.min(0xfffffffe, Math.round(totalDurationSec * movieTimescale));
          view.setUint32(off + 28, dur, false);
        }
      } else if (type === 'mdhd' && size >= 28) {
        if (copy[off + 8] === 0) {
          const mediaTimescale = view.getUint32(off + 20, false) || 90000;
          const dur = Math.min(0xfffffffe, Math.round(totalDurationSec * mediaTimescale));
          view.setUint32(off + 24, dur, false);
        }
      }

      off += size;
    }
  };

  patchBox(0, copy.length);
  return copy;
}

function parseHexIv(hexRaw: string): Uint8Array {
  const hex = hexRaw.padStart(32, '0').slice(-32);
  const out = new Uint8Array(16);
  for (let i = 0; i < 16; i++) {
    out[i] = Number.parseInt(hex.slice(i * 2, i * 2 + 2), 16);
  }
  return out;
}

function sequenceToIv(seq: number): Uint8Array {
  const out = new Uint8Array(16);
  const view = new DataView(out.buffer);
  view.setUint32(12, seq >>> 0, false);
  return out;
}

function pickBestVariantProxyUrl(masterText: string): string | null {
  const lines = masterText.split(/\r?\n/);
  let bestBw = -1;
  let bestUrl: string | null = null;

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i].trim();
    if (!line.startsWith('#EXT-X-STREAM-INF:')) continue;
    const bwMatch = line.match(/BANDWIDTH=(\d+)/i);
    const bw = bwMatch ? Number.parseInt(bwMatch[1], 10) : 0;

    for (let j = i + 1; j < lines.length; j++) {
      const candidate = lines[j].trim();
      if (!candidate || candidate.startsWith('#')) continue;
      if (bw > bestBw) {
        bestBw = bw;
        bestUrl = candidate;
      }
      break;
    }
  }

  return bestUrl;
}

function parseRewrittenMediaPlaylist(manifestText: string): {
  totalDuration: number;
  initMapProxyUrl?: string;
  segments: ParsedSegment[];
} {
  const lines = manifestText.split(/\r?\n/);
  const segments: ParsedSegment[] = [];
  let mediaSequence = 0;
  let totalDuration = 0;
  let currentDuration = 0;
  let initMapProxyUrl: string | undefined;
  let currentKeyProxyUrl: string | undefined;
  let currentIv: Uint8Array | undefined;

  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line) continue;

    if (line.startsWith('#EXT-X-MEDIA-SEQUENCE:')) {
      const seq = Number.parseInt(line.split(':')[1] ?? '0', 10);
      if (Number.isFinite(seq)) mediaSequence = seq;
      continue;
    }

    if (line.startsWith('#EXT-X-MAP:')) {
      const uriMatch = line.match(/URI="([^"]+)"/i);
      if (uriMatch) initMapProxyUrl = uriMatch[1];
      continue;
    }

    if (line.startsWith('#EXT-X-KEY:')) {
      const methodMatch = line.match(/METHOD=([^,]+)/i);
      const method = (methodMatch?.[1] ?? 'NONE').trim().toUpperCase();
      if (method === 'NONE') {
        currentKeyProxyUrl = undefined;
        currentIv = undefined;
      } else if (method === 'AES-128') {
        const uriMatch = line.match(/URI="([^"]+)"/i);
        const ivMatch = line.match(/IV=0x([0-9a-fA-F]+)/i);
        currentKeyProxyUrl = uriMatch?.[1];
        currentIv = ivMatch ? parseHexIv(ivMatch[1]) : undefined;
      }
      continue;
    }

    if (line.startsWith('#EXTINF:')) {
      const dur = Number.parseFloat(line.slice(8).split(',')[0] ?? '0');
      currentDuration = Number.isFinite(dur) ? dur : 0;
      continue;
    }

    if (line.startsWith('#')) continue;

    segments.push({
      proxyUrl: line,
      duration: currentDuration,
      sequence: mediaSequence + segments.length,
      keyProxyUrl: currentKeyProxyUrl,
      iv: currentIv,
    });
    totalDuration += currentDuration;
    currentDuration = 0;
  }

  return { totalDuration, initMapProxyUrl, segments };
}

export function sanitizeMp4Filename(raw: string): string {
  const cleaned = raw
    .replace(/[\r\n"/\\<>:*?|]+/g, '_')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 90)
    .replace(/\.(mp4|ts|m3u8)$/i, '');
  return `${cleaned || 'video'}.mp4`;
}

export function isAppleMobileBrowser(): boolean {
  if (typeof navigator === 'undefined') return false;
  return (
    /iP(hone|ad|od)/i.test(navigator.userAgent) ||
    (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1)
  );
}

export function triggerBlobDownload(blobUrl: string, filename: string): void {
  const a = document.createElement('a');
  a.href = blobUrl;
  a.download = filename;
  a.rel = 'noopener';
  a.style.display = 'none';
  document.body.appendChild(a);
  a.click();
  setTimeout(() => {
    a.remove();
  }, 5000);
}

export async function downloadHlsAsMp4(options: {
  m3u8Url: string;
  filename: string;
  signal: AbortSignal;
  onProgress: (progress: Mp4DownloadProgress) => void;
}): Promise<Mp4DownloadResult> {
  const safeName = sanitizeMp4Filename(options.filename);

  options.onProgress({
    phase: 'preparing',
    completedSegments: 0,
    totalSegments: 0,
    downloadedBytes: 0,
    bytesPerSec: 0,
  });

  // Direct MP4 link case
  if (/\.mp4(\?|$)/i.test(options.m3u8Url)) {
    const startTime = performance.now();
    const res = await fetch(`/api/hls-proxy?url=${encodeURIComponent(options.m3u8Url)}`, {
      signal: options.signal,
    });
    if (!res.ok) throw new Error(`MP4取得エラー (HTTP ${res.status})`);
    const blob = await res.blob();
    const elapsedSec = Math.max(0.05, (performance.now() - startTime) / 1000);
    options.onProgress({
      phase: 'finalizing',
      completedSegments: 1,
      totalSegments: 1,
      downloadedBytes: blob.size,
      bytesPerSec: Math.round(blob.size / elapsedSec),
    });
    const mp4Blob =
      blob.type === 'video/mp4' ? blob : new Blob([blob], { type: 'video/mp4' });
    return { blob: mp4Blob, filename: safeName, sizeBytes: mp4Blob.size };
  }

  let playlistRes = await fetch(
    `/api/hls-proxy?url=${encodeURIComponent(options.m3u8Url)}`,
    { signal: options.signal },
  );
  if (!playlistRes.ok) {
    throw new Error(`プレイリスト取得失敗 (HTTP ${playlistRes.status})`);
  }

  let playlistText = await playlistRes.text();
  if (playlistText.includes('#EXT-X-STREAM-INF')) {
    const bestVariantProxy = pickBestVariantProxyUrl(playlistText);
    if (!bestVariantProxy) {
      throw new Error('有効な画質プレイリストが見つかりませんでした');
    }
    playlistRes = await fetch(bestVariantProxy, { signal: options.signal });
    if (!playlistRes.ok) {
      throw new Error(`バリアント取得失敗 (HTTP ${playlistRes.status})`);
    }
    playlistText = await playlistRes.text();
  }

  const parsed = parseRewrittenMediaPlaylist(playlistText);
  if (parsed.segments.length === 0) {
    throw new Error('ダウンロード可能な動画セグメントが見つかりませんでした');
  }

  const keyCache = new Map<string, Promise<CryptoKey>>();
  const getAesKey = (keyProxyUrl: string): Promise<CryptoKey> => {
    const cached = keyCache.get(keyProxyUrl);
    if (cached) return cached;

    const keyPromise = (async () => {
      const res = await fetch(keyProxyUrl, { signal: options.signal });
      if (!res.ok) throw new Error('復号鍵の取得に失敗しました');
      const rawKey = await res.arrayBuffer();
      return crypto.subtle.importKey(
        'raw',
        rawKey,
        { name: 'AES-CBC' },
        false,
        ['decrypt'],
      );
    })();

    keyCache.set(keyProxyUrl, keyPromise);
    return keyPromise;
  };

  const fetchSegmentBytes = async (seg: ParsedSegment): Promise<Uint8Array> => {
    let lastError: unknown;
    for (let attempt = 0; attempt < 2; attempt++) {
      if (options.signal.aborted) {
        throw new DOMException('Aborted', 'AbortError');
      }
      try {
        const res = await fetch(seg.proxyUrl, { signal: options.signal });
        if (!res.ok) {
          throw new Error(`セグメント取得失敗 (${seg.sequence + 1}): HTTP ${res.status}`);
        }
        const raw = await res.arrayBuffer();
        if (seg.keyProxyUrl) {
          const key = await getAesKey(seg.keyProxyUrl);
          const iv = seg.iv ?? sequenceToIv(seg.sequence);
          const ivCopy = new Uint8Array(iv);
          const decrypted = await crypto.subtle.decrypt(
            { name: 'AES-CBC', iv: ivCopy },
            key,
            raw,
          );
          return new Uint8Array(decrypted);
        }
        return new Uint8Array(raw);
      } catch (err) {
        if (err instanceof DOMException && err.name === 'AbortError') {
          throw err;
        }
        lastError = err;
      }
    }
    throw lastError instanceof Error
      ? lastError
      : new Error(`セグメント取得失敗 (${seg.sequence + 1})`);
  };

  // Incrementally compact raw Uint8Array chunks into 8 MB Blobs so JS heap
  // never accumulates hundreds of MBs and never spikes 2x at final Blob assembly.
  const COMPACT_THRESHOLD_BYTES = 8 * 1024 * 1024;
  const compactedBlobs: Blob[] = [];
  const pendingRawChunks: Uint8Array<ArrayBuffer>[] = [];
  let pendingRawBytes = 0;
  let totalBytes = 0;

  const flushRawToBlob = () => {
    if (pendingRawChunks.length === 0) return;
    compactedBlobs.push(new Blob(pendingRawChunks, { type: 'video/mp4' }));
    pendingRawChunks.length = 0;
    pendingRawBytes = 0;
  };

  const appendOutputChunk = (chunk: Uint8Array) => {
    if (chunk.byteLength === 0) return;
    const owned = new Uint8Array(chunk);
    pendingRawChunks.push(owned);
    pendingRawBytes += owned.byteLength;
    totalBytes += owned.byteLength;
    if (pendingRawBytes >= COMPACT_THRESHOLD_BYTES) {
      flushRawToBlob();
    }
  };

  if (parsed.initMapProxyUrl) {
    const mapRes = await fetch(parsed.initMapProxyUrl, { signal: options.signal });
    if (!mapRes.ok) throw new Error('初期化セグメント取得失敗');
    const mapBytes = new Uint8Array(await mapRes.arrayBuffer());
    const patched = patchInitSegmentDurationBrowser(mapBytes, parsed.totalDuration);
    appendOutputChunk(patched);
  }

  const transmuxer = parsed.initMapProxyUrl
    ? null
    : new muxjs.mp4.Transmuxer({ keepOriginalTimestamps: false });

  if (transmuxer) {
    let wroteInit = false;
    transmuxer.on('data', (segment) => {
      if (!wroteInit && segment.initSegment) {
        const patched = patchInitSegmentDurationBrowser(
          segment.initSegment,
          parsed.totalDuration,
        );
        appendOutputChunk(patched);
        wroteInit = true;
      }
      if (segment.data.length > 0) {
        appendOutputChunk(segment.data);
      }
    });
  }

  // Sliding worker pool with bounded read-ahead to prevent out-of-order memory growth
  const CONCURRENCY = Math.min(isAppleMobileBrowser() ? 6 : 10, parsed.segments.length);
  const MAX_READ_AHEAD = 18;
  const pendingResults = new Map<number, Uint8Array>();
  const flushWaiters: Array<() => void> = [];
  let nextIndex = 0;
  let nextToFlush = 0;
  let completedCount = 0;
  let fetchedBytes = 0;
  let lastProgressAt = 0;
  const startTime = performance.now();

  const wakeWaiters = () => {
    while (flushWaiters.length > 0) {
      flushWaiters.shift()?.();
    }
  };

  const handleAbort = () => wakeWaiters();
  options.signal.addEventListener('abort', handleAbort, { once: true });

  const flushOrdered = () => {
    let advanced = false;
    while (pendingResults.has(nextToFlush)) {
      const buf = pendingResults.get(nextToFlush)!;
      pendingResults.delete(nextToFlush);
      nextToFlush++;
      advanced = true;

      if (transmuxer) {
        transmuxer.push(buf);
        transmuxer.flush();
      } else {
        appendOutputChunk(buf);
      }
    }
    if (advanced) {
      wakeWaiters();
    }
  };

  const emitProgress = (force = false) => {
    const now = performance.now();
    if (!force && now - lastProgressAt < 90) return;
    lastProgressAt = now;
    const elapsedSec = (now - startTime) / 1000;
    const bytesPerSec = elapsedSec > 0.15 ? Math.round(fetchedBytes / elapsedSec) : 0;
    options.onProgress({
      phase: 'downloading',
      completedSegments: completedCount,
      totalSegments: parsed.segments.length,
      downloadedBytes: Math.max(totalBytes, fetchedBytes),
      bytesPerSec,
    });
  };

  const worker = async () => {
    while (true) {
      if (options.signal.aborted) {
        throw new DOMException('Aborted', 'AbortError');
      }
      if (
        nextIndex < parsed.segments.length &&
        nextIndex - nextToFlush >= MAX_READ_AHEAD
      ) {
        await new Promise<void>((resolve) => flushWaiters.push(resolve));
        continue;
      }

      const idx = nextIndex++;
      if (idx >= parsed.segments.length) return;

      const buf = await fetchSegmentBytes(parsed.segments[idx]);
      pendingResults.set(idx, buf);
      completedCount++;
      fetchedBytes += buf.byteLength;

      flushOrdered();
      emitProgress(completedCount === parsed.segments.length);
    }
  };

  try {
    await Promise.all(Array.from({ length: CONCURRENCY }, () => worker()));
  } finally {
    options.signal.removeEventListener('abort', handleAbort);
    pendingResults.clear();
    wakeWaiters();
    if (transmuxer) {
      transmuxer.dispose?.();
    }
  }

  const finalElapsedSec = Math.max(0.1, (performance.now() - startTime) / 1000);
  options.onProgress({
    phase: 'finalizing',
    completedSegments: parsed.segments.length,
    totalSegments: parsed.segments.length,
    downloadedBytes: totalBytes || fetchedBytes,
    bytesPerSec: Math.round(fetchedBytes / finalElapsedSec),
  });

  flushRawToBlob();
  const blob = new Blob(compactedBlobs, { type: 'video/mp4' });
  compactedBlobs.length = 0;

  return { blob, filename: safeName, sizeBytes: blob.size };
}
