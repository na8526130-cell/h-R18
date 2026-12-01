import crypto from 'node:crypto';
import type { Response } from 'express';
import muxjs from 'mux.js';
import { bridgeFetchBinary, DEFAULT_USER_AGENT } from './fetcher.ts';
import { stripDisguisedPngHeader } from './missav_resolver.ts';
import { isSafeHttpUrl, validateExternalUrl } from './security.ts';

export interface ParsedHlsVariant {
  label: string;
  resolution: string;
  bandwidth: number;
  url: string;
}

interface SegmentKeyInfo {
  uri: string;
  iv?: Buffer;
}

interface ParsedSegment {
  url: string;
  duration: number;
  sequence: number;
  key?: SegmentKeyInfo;
}

interface ParsedMediaPlaylist {
  totalDuration: number;
  initMapUrl?: string;
  segments: ParsedSegment[];
}

export function parseHlsMasterVariants(
  manifestText: string,
  baseUrl: string,
): ParsedHlsVariant[] {
  const lines = manifestText.split(/\r?\n/);
  const variants: ParsedHlsVariant[] = [];

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i].trim();
    if (!line.startsWith('#EXT-X-STREAM-INF:')) continue;

    const bwMatch = line.match(/BANDWIDTH=(\d+)/i);
    const resMatch = line.match(/RESOLUTION=(\d+x\d+)/i);
    const bandwidth = bwMatch ? Number.parseInt(bwMatch[1], 10) : 0;
    const resolution = resMatch ? resMatch[1] : '';

    let nextUri = '';
    for (let j = i + 1; j < lines.length; j++) {
      const candidate = lines[j].trim();
      if (!candidate || candidate.startsWith('#')) continue;
      nextUri = candidate;
      break;
    }

    if (!nextUri) continue;
    try {
      const absUrl = new URL(nextUri, baseUrl).toString();
      const height = resolution.includes('x') ? `${resolution.split('x')[1]}p` : '';
      const label = height
        ? `${height} (${resolution})`
        : bandwidth > 0
          ? `${Math.round(bandwidth / 1000)} kbps`
          : 'Stream';
      variants.push({ label, resolution, bandwidth, url: absUrl });
    } catch {
      // Ignore malformed URI
    }
  }

  return variants.sort((a, b) => b.bandwidth - a.bandwidth);
}

export function parseMediaPlaylist(
  manifestText: string,
  baseUrl: string,
): ParsedMediaPlaylist {
  const lines = manifestText.split(/\r?\n/);
  const segments: ParsedSegment[] = [];
  let mediaSequence = 0;
  let totalDuration = 0;
  let currentDuration = 0;
  let initMapUrl: string | undefined;
  let currentKey: SegmentKeyInfo | undefined;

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
      if (uriMatch) {
        initMapUrl = new URL(uriMatch[1], baseUrl).toString();
      }
      continue;
    }

    if (line.startsWith('#EXT-X-KEY:')) {
      const methodMatch = line.match(/METHOD=([^,]+)/i);
      const method = (methodMatch?.[1] ?? 'NONE').trim().toUpperCase();
      if (method === 'NONE') {
        currentKey = undefined;
      } else if (method === 'AES-128') {
        const uriMatch = line.match(/URI="([^"]+)"/i);
        const ivMatch = line.match(/IV=0x([0-9a-fA-F]+)/i);
        if (uriMatch) {
          let iv: Buffer | undefined;
          if (ivMatch) {
            const hex = ivMatch[1].padStart(32, '0').slice(-32);
            iv = Buffer.from(hex, 'hex');
          }
          currentKey = {
            uri: new URL(uriMatch[1], baseUrl).toString(),
            iv,
          };
        }
      }
      continue;
    }

    if (line.startsWith('#EXTINF:')) {
      const dur = Number.parseFloat(line.slice(8).split(',')[0] ?? '0');
      currentDuration = Number.isFinite(dur) ? dur : 0;
      continue;
    }

    if (line.startsWith('#')) {
      continue;
    }

    try {
      const segUrl = new URL(line, baseUrl).toString();
      segments.push({
        url: segUrl,
        duration: currentDuration,
        sequence: mediaSequence + segments.length,
        key: currentKey,
      });
      totalDuration += currentDuration;
      currentDuration = 0;
    } catch {
      // Ignore invalid segment line
    }
  }

  return { totalDuration, initMapUrl, segments };
}

/**
 * Patch mvhd / tkhd / mdhd 32-bit durations inside mux.js initSegment
 * so players display exact VOD duration instead of 0xFFFFFFFF (~24h).
 */
export function patchInitSegmentDuration(
  initRaw: Uint8Array,
  totalDurationSec: number,
): Buffer {
  const buf = Buffer.from(initRaw);
  if (!Number.isFinite(totalDurationSec) || totalDurationSec <= 0) {
    return buf;
  }

  let movieTimescale = 90000;

  const patchBox = (start: number, end: number) => {
    let off = start;
    while (off + 8 <= end) {
      const size = buf.readUInt32BE(off);
      if (size < 8 || off + size > end) break;
      const type = buf.subarray(off + 4, off + 8).toString('ascii');

      if (type === 'moov' || type === 'trak' || type === 'mdia' || type === 'mvex') {
        patchBox(off + 8, off + size);
      } else if (type === 'mvhd' && size >= 28) {
        const version = buf[off + 8];
        if (version === 0) {
          movieTimescale = buf.readUInt32BE(off + 20) || 90000;
          const dur = Math.min(0xfffffffe, Math.round(totalDurationSec * movieTimescale));
          buf.writeUInt32BE(dur, off + 24);
        }
      } else if (type === 'tkhd' && size >= 32) {
        const version = buf[off + 8];
        if (version === 0) {
          const dur = Math.min(0xfffffffe, Math.round(totalDurationSec * movieTimescale));
          buf.writeUInt32BE(dur, off + 28);
        }
      } else if (type === 'mdhd' && size >= 28) {
        const version = buf[off + 8];
        if (version === 0) {
          const mediaTimescale = buf.readUInt32BE(off + 20) || 90000;
          const dur = Math.min(0xfffffffe, Math.round(totalDurationSec * mediaTimescale));
          buf.writeUInt32BE(dur, off + 24);
        }
      }

      off += size;
    }
  };

  patchBox(0, buf.length);
  return buf;
}

export function sequenceToIv(sequence: number): Buffer {
  const iv = Buffer.alloc(16, 0);
  iv.writeUInt32BE(sequence >>> 0, 12);
  return iv;
}

export async function streamHlsDownload(options: {
  m3u8Url: string;
  format: 'mp4' | 'ts';
  userAgent?: string;
  explicitReferer?: string;
  res: Response;
  isAborted: () => boolean;
}): Promise<void> {
  const ua = options.userAgent?.trim() || DEFAULT_USER_AGENT;
  const validated = await validateExternalUrl(options.m3u8Url);
  let targetUrl = validated.toString();

  const reqHeaders: Record<string, string> = {
    'User-Agent': ua,
    Accept: '*/*',
  };

  let explicitRefApplied = false;
  if (options.explicitReferer && options.explicitReferer.trim() && isSafeHttpUrl(options.explicitReferer.trim())) {
    try {
      const refUrl = new URL(options.explicitReferer.trim());
      if (refUrl.protocol === 'https:' || refUrl.protocol === 'http:') {
        reqHeaders.Referer = refUrl.toString();
        reqHeaders.Origin = refUrl.origin;
        explicitRefApplied = true;
      }
    } catch {
      // ignore invalid explicitReferer
    }
  }

  if (!explicitRefApplied) {
    const targetHost = validated.hostname.toLowerCase();
    if (
      targetHost.includes('surrit.com') ||
      targetHost.includes('nineyu.com') ||
      targetHost.includes('njavtv.com')
    ) {
      reqHeaders.Referer = 'https://njavtv.com/';
      reqHeaders.Origin = 'https://njavtv.com';
    } else if (targetHost.includes('missav')) {
      reqHeaders.Referer = 'https://missav.ws/';
      reqHeaders.Origin = 'https://missav.ws';
    } else if (
      targetHost.includes('f4splay') ||
      targetHost.includes('f4stream') ||
      targetHost.includes('f4jav') ||
      targetHost.includes('.f4s.') ||
      targetHost.endsWith('.f4s.top') ||
      targetHost === 'f4s.top'
    ) {
      reqHeaders.Referer = 'https://f4jav.xyz/';
      reqHeaders.Origin = 'https://f4jav.xyz';
    } else if (
      targetHost.includes('earnvid') ||
      targetHost.includes('streamhg')
    ) {
      reqHeaders.Referer = `https://${targetHost}/`;
      reqHeaders.Origin = `https://${targetHost}`;
    } else if (
      targetHost.includes('sadie-shop') ||
      targetHost.includes('skylar-shop') ||
      targetHost.includes('wildfreespirit') ||
      targetHost.includes('deepfreespace') ||
      targetHost.includes('parker-shop') ||
      targetHost.includes('hannah-store') ||
      targetHost.includes('strongtrueheart') ||
      /\/oo\d+\//i.test(targetUrl)
    ) {
      reqHeaders.Referer = 'https://sadie-shop.site/';
      reqHeaders.Origin = 'https://sadie-shop.site';
    }
  }

  // 1. Fetch playlist (resolve master -> highest quality variant if needed)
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
      throw new Error('有効なストリームバリアントが見つかりません');
    }
    targetUrl = variants[0].url;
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
    throw new Error('プレイリストにセグメントが含まれていません');
  }

  const keyCache = new Map<string, Buffer>();
  const fetchSegmentBytes = async (seg: ParsedSegment): Promise<Buffer> => {
    const segRes = await bridgeFetchBinary(seg.url, reqHeaders, {
      timeoutSec: 20,
      maxBytes: 20 * 1024 * 1024,
    });
    if (!segRes.ok || segRes.buffer.length === 0) {
      throw new Error(`セグメント取得失敗 (${seg.sequence}): HTTP ${segRes.status}`);
    }

    let data = stripDisguisedPngHeader(segRes.buffer).buffer;
    if (seg.key) {
      let keyBuf = keyCache.get(seg.key.uri);
      if (!keyBuf) {
        const keyRes = await bridgeFetchBinary(seg.key.uri, reqHeaders, {
          timeoutSec: 10,
          maxBytes: 1024,
        });
        if (!keyRes.ok || keyRes.buffer.length !== 16) {
          throw new Error('AES-128 復号鍵の取得に失敗しました');
        }
        keyBuf = keyRes.buffer;
        keyCache.set(seg.key.uri, keyBuf);
      }
      const iv = seg.key.iv ?? sequenceToIv(seg.sequence);
      const decipher = crypto.createDecipheriv('aes-128-cbc', keyBuf, iv);
      data = Buffer.concat([decipher.update(data), decipher.final()]);
      data = stripDisguisedPngHeader(data).buffer;
    }
    return data;
  };

  // If playlist already uses fMP4 init segment (#EXT-X-MAP), stream init + .m4s directly
  if (parsed.initMapUrl) {
    const mapRes = await bridgeFetchBinary(parsed.initMapUrl, reqHeaders, {
      timeoutSec: 15,
      maxBytes: 4 * 1024 * 1024,
    });
    if (!mapRes.ok) {
      throw new Error('fMP4 初期化セグメントの取得に失敗しました');
    }
    options.res.write(patchInitSegmentDuration(mapRes.buffer, parsed.totalDuration));

    const BATCH_SIZE = 3;
    for (let i = 0; i < parsed.segments.length; i += BATCH_SIZE) {
      if (options.isAborted()) break;
      const batch = parsed.segments.slice(i, i + BATCH_SIZE);
      const buffers = await Promise.all(batch.map((s) => fetchSegmentBytes(s)));
      for (const buf of buffers) {
        if (options.isAborted()) break;
        options.res.write(buf);
      }
    }
    options.res.end();
    return;
  }

  // Pure JS MPEG-TS -> MP4 transmuxer (zero ffmpeg dependency) or raw TS stream
  const transmuxer =
    options.format === 'mp4'
      ? new muxjs.mp4.Transmuxer({ keepOriginalTimestamps: false })
      : null;

  if (transmuxer) {
    let wroteInit = false;
    transmuxer.on('data', (segment) => {
      if (options.isAborted()) return;
      if (!wroteInit && segment.initSegment) {
        const patchedInit = patchInitSegmentDuration(
          segment.initSegment,
          parsed.totalDuration,
        );
        options.res.write(patchedInit);
        wroteInit = true;
      }
      if (segment.data.length > 0) {
        options.res.write(Buffer.from(segment.data));
      }
    });
  }

  // Fetch segments in small ordered batches of 3 for fast throughput & low RAM
  const BATCH_SIZE = 3;
  for (let i = 0; i < parsed.segments.length; i += BATCH_SIZE) {
    if (options.isAborted()) break;
    const batch = parsed.segments.slice(i, i + BATCH_SIZE);
    const buffers = await Promise.all(batch.map((s) => fetchSegmentBytes(s)));

    for (const buf of buffers) {
      if (options.isAborted()) break;
      if (transmuxer) {
        transmuxer.push(new Uint8Array(buf));
        transmuxer.flush();
      } else {
        options.res.write(buf);
      }
    }
  }

  if (!options.isAborted()) {
    options.res.end();
  }
}
