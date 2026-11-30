import 'dotenv/config';
import express from 'express';
import type { Request, Response } from 'express';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  extractStreamsFromHtml,
  parseGenresFromHtml,
  parseVideosFromHtml,
} from './src/server/extractor.ts';
import {
  attachBase64Thumbnails,
  bridgeFetchBinary,
  DEFAULT_USER_AGENT,
  fetchImageAsBase64,
  fetchTargetPage,
} from './src/server/fetcher.ts';
import type { FetchPageOptions } from './src/server/fetcher.ts';
import {
  cancelOrDeleteDownloadJob,
  clearFinishedDownloadJobs,
  createDownloadJob,
  getCompletedJobFile,
  listDownloadJobs,
} from './src/server/download_jobs.ts';
import {
  parseHlsMasterVariants,
  streamHlsDownload,
} from './src/server/hls_downloader.ts';
import { sanitizeSlug, validateExternalUrl } from './src/server/security.ts';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PORT = 3000;

function readFetcherOptions(req: Request): FetchPageOptions {
  const flareSolverrUrl = req.header('x-flaresolverr-url') ?? undefined;
  const cookie = req.header('x-custom-cookie') ?? undefined;
  const userAgent = req.header('x-custom-ua') ?? undefined;
  return { flareSolverrUrl, cookie, userAgent };
}

function rewriteM3u8Manifest(manifestText: string, baseUrl: string): string {
  const toProxyUrl = (rawRef: string, isAttributeUri = false): string => {
    try {
      const abs = new URL(rawRef.trim(), baseUrl).toString();
      const lower = abs.toLowerCase();
      const extHint = isAttributeUri
        ? ''
        : lower.includes('.m3u8')
          ? '&ext=.m3u8'
          : '&ext=.ts';
      return `/api/hls-proxy?url=${encodeURIComponent(abs)}${extHint}`;
    } catch {
      return rawRef;
    }
  };

  return manifestText
    .split(/\r?\n/)
    .map((line) => {
      const trimmed = line.trim();
      if (!trimmed) return line;

      if (trimmed.startsWith('#')) {
        return line.replace(/URI="([^"]+)"/gi, (_m, uriValue: string) => {
          return `URI="${toProxyUrl(uriValue, true)}"`;
        });
      }

      return toProxyUrl(trimmed, false);
    })
    .join('\n');
}

function sanitizeDownloadFilename(raw: string, ext: 'mp4' | 'ts'): { ascii: string; utf8: string } {
  const base = raw
    .replace(/[\r\n"/\\<>:*?|]+/g, '_')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 90) || 'stream_video';

  const stripped = base.replace(/\.(mp4|ts|m3u8)$/i, '');
  const full = `${stripped}.${ext}`;
  const asciiFallback = `${stripped.replace(/[^\x20-\x7E]/g, '_') || 'video'}.${ext}`;
  return { ascii: asciiFallback, utf8: full };
}

async function startServer() {
  const app = express();
  app.use(express.json({ limit: '5mb' }));

  app.get('/api/health', (_req: Request, res: Response) => {
    res.json({
      ok: true,
      hasServerFlareSolverr: Boolean(process.env.FLARESOLVERR_URL?.trim()),
    });
  });

  app.get('/api/genres', async (req: Request, res: Response) => {
    try {
      const opts = readFetcherOptions(req);
      const result = await fetchTargetPage('https://njavtv.com/ja/genres', opts);

      if (!result.ok) {
        res.status(200).json({
          ok: false,
          cloudflareBlocked: result.cloudflareBlocked,
          error: result.error,
          targetUrl: 'https://njavtv.com/ja/genres',
        });
        return;
      }

      const genres = parseGenresFromHtml(result.html);
      res.json({
        ok: true,
        viaFlareSolverr: result.viaFlareSolverr,
        genres,
      });
    } catch (err) {
      res.status(400).json({
        ok: false,
        error: err instanceof Error ? err.message : 'ジャンルの取得に失敗しました',
      });
    }
  });

  app.get('/api/genres/:slug', async (req: Request, res: Response) => {
    try {
      const rawSlug = String(req.params.slug ?? '');
      const slug = sanitizeSlug(rawSlug);
      const page = Math.max(1, Number.parseInt(String(req.query.page ?? '1'), 10) || 1);
      const sort = String(req.query.sort ?? '').trim();

      const target = new URL(`https://njavtv.com/ja/genres/${encodeURIComponent(slug)}`);
      if (page > 1) target.searchParams.set('page', String(page));
      if (sort && /^[a-zA-Z0-9_-]{1,32}$/.test(sort)) {
        target.searchParams.set('sort', sort);
      }

      const opts = readFetcherOptions(req);
      const result = await fetchTargetPage(target.toString(), opts);

      if (!result.ok) {
        res.status(200).json({
          ok: false,
          cloudflareBlocked: result.cloudflareBlocked,
          error: result.error,
          targetUrl: target.toString(),
        });
        return;
      }

      const parsed = parseVideosFromHtml(result.html, page);
      const videosWithBase64 = await attachBase64Thumbnails(parsed.videos);
      res.json({
        ok: true,
        slug,
        viaFlareSolverr: result.viaFlareSolverr,
        videos: videosWithBase64,
        pagination: parsed.pagination,
      });
    } catch (err) {
      res.status(400).json({
        ok: false,
        error: err instanceof Error ? err.message : 'ジャンル動画一覧の取得に失敗しました',
      });
    }
  });

  app.get('/api/search', async (req: Request, res: Response) => {
    try {
      const query = String(req.query.q ?? '').trim();
      if (!query || query.length > 120) {
        res.status(400).json({ ok: false, error: '検索キーワードを入力してください' });
        return;
      }

      const page = Math.max(1, Number.parseInt(String(req.query.page ?? '1'), 10) || 1);
      const sort = String(req.query.sort ?? '').trim();

      const target = new URL(
        `https://njavtv.com/ja/search/${encodeURIComponent(query)}`,
      );
      if (page > 1) target.searchParams.set('page', String(page));
      if (sort && /^[a-zA-Z0-9_-]{1,32}$/.test(sort)) {
        target.searchParams.set('sort', sort);
      }

      const opts = readFetcherOptions(req);
      const result = await fetchTargetPage(target.toString(), opts);

      if (!result.ok) {
        res.status(200).json({
          ok: false,
          cloudflareBlocked: result.cloudflareBlocked,
          error: result.error,
          targetUrl: target.toString(),
        });
        return;
      }

      const parsed = parseVideosFromHtml(result.html, page);
      const videosWithBase64 = await attachBase64Thumbnails(parsed.videos);
      res.json({
        ok: true,
        query,
        viaFlareSolverr: result.viaFlareSolverr,
        videos: videosWithBase64,
        pagination: parsed.pagination,
      });
    } catch (err) {
      res.status(400).json({
        ok: false,
        error: err instanceof Error ? err.message : '検索に失敗しました',
      });
    }
  });

  app.get('/api/video', async (req: Request, res: Response) => {
    try {
      const rawSlug = String(req.query.slug ?? '').trim();
      const rawUrl = String(req.query.url ?? '').trim();

      let targetUrl = '';
      if (rawUrl) {
        const validated = await validateExternalUrl(rawUrl, {
          allowedHosts: ['njavtv.com', 'www.njavtv.com'],
          requireHttps: true,
        });
        targetUrl = validated.toString();
      } else if (rawSlug) {
        const slug = sanitizeSlug(rawSlug);
        targetUrl = `https://njavtv.com/ja/${encodeURIComponent(slug)}`;
      } else {
        res.status(400).json({ ok: false, error: 'slug または url を指定してください' });
        return;
      }

      const opts = readFetcherOptions(req);
      const result = await fetchTargetPage(targetUrl, opts);

      if (!result.ok) {
        res.status(200).json({
          ok: false,
          cloudflareBlocked: result.cloudflareBlocked,
          error: result.error,
          targetUrl,
        });
        return;
      }

      const detail = extractStreamsFromHtml(result.html, result.finalUrl);
      if (detail.poster) {
        const posterB64 = await fetchImageAsBase64(detail.poster);
        if (posterB64) detail.poster = posterB64;
      }
      res.json({
        ok: true,
        viaFlareSolverr: result.viaFlareSolverr,
        video: detail,
      });
    } catch (err) {
      res.status(400).json({
        ok: false,
        error: err instanceof Error ? err.message : '動画ページの解析に失敗しました',
      });
    }
  });

  app.post('/api/extract', async (req: Request, res: Response) => {
    try {
      const body = (req.body ?? {}) as { url?: unknown; html?: unknown };
      const rawUrl = typeof body.url === 'string' ? body.url.trim() : '';
      const rawHtml = typeof body.html === 'string' ? body.html : '';

      if (rawHtml.trim()) {
        const detail = extractStreamsFromHtml(
          rawHtml,
          rawUrl && rawUrl.startsWith('http') ? rawUrl : 'https://njavtv.com/',
        );
        if (detail.poster) {
          const posterB64 = await fetchImageAsBase64(detail.poster);
          if (posterB64) detail.poster = posterB64;
        }
        const genres = parseGenresFromHtml(rawHtml);
        const videoList = parseVideosFromHtml(rawHtml, 1);
        const videosWithBase64 = await attachBase64Thumbnails(videoList.videos);

        res.json({
          ok: true,
          mode: 'html',
          video: detail,
          genres,
          videos: videosWithBase64,
        });
        return;
      }

      if (!rawUrl) {
        res.status(400).json({
          ok: false,
          error: 'URL または HTMLソースを指定してください',
        });
        return;
      }

      const validated = await validateExternalUrl(rawUrl);
      if (validated.pathname.toLowerCase().includes('.m3u8')) {
        res.json({
          ok: true,
          mode: 'direct_m3u8',
          video: {
            slug: 'direct-hls',
            code: 'HLS-DIRECT',
            title: validated.hostname + validated.pathname.split('/').slice(-2).join('/'),
            poster: '',
            duration: '',
            releaseDate: '',
            actresses: [],
            genres: [],
            maker: '',
            description: '直接指定された HLS (.m3u8) ストリーム',
            sourceUrl: validated.toString(),
            streams: [
              {
                label: 'Direct HLS (.m3u8)',
                quality: 'auto',
                url: validated.toString(),
                type: 'hls',
                sourceType: 'direct',
              },
            ],
          },
          genres: [],
          videos: [],
        });
        return;
      }

      const opts = readFetcherOptions(req);
      const result = await fetchTargetPage(validated.toString(), opts);

      if (!result.ok) {
        res.status(200).json({
          ok: false,
          cloudflareBlocked: result.cloudflareBlocked,
          error: result.error,
          targetUrl: validated.toString(),
        });
        return;
      }

      const detail = extractStreamsFromHtml(result.html, result.finalUrl);
      if (detail.poster) {
        const posterB64 = await fetchImageAsBase64(detail.poster);
        if (posterB64) detail.poster = posterB64;
      }
      const genres = parseGenresFromHtml(result.html);
      const videoList = parseVideosFromHtml(result.html, 1);
      const videosWithBase64 = await attachBase64Thumbnails(videoList.videos);

      res.json({
        ok: true,
        mode: 'url',
        viaFlareSolverr: result.viaFlareSolverr,
        video: detail,
        genres,
        videos: videosWithBase64,
      });
    } catch (err) {
      res.status(400).json({
        ok: false,
        error: err instanceof Error ? err.message : '抽出処理に失敗しました',
      });
    }
  });

  // HLS (.m3u8 & segment) CORS + Referer Proxy via Python bridge
  app.get('/api/hls-proxy', async (req: Request, res: Response) => {
    try {
      const targetRaw = String(req.query.url ?? '').trim();
      if (!targetRaw) {
        res.status(400).send('Missing url parameter');
        return;
      }

      const ua = req.header('x-custom-ua') || DEFAULT_USER_AGENT;
      const reqHeaders: Record<string, string> = {
        'User-Agent': ua,
        Referer: 'https://njavtv.com/',
        Origin: 'https://njavtv.com',
        Accept: '*/*',
      };
      const rangeHeader = req.header('range');
      if (rangeHeader) {
        reqHeaders.Range = rangeHeader;
      }

      const upstream = await bridgeFetchBinary(targetRaw, reqHeaders, {
        timeoutSec: 20,
        maxBytes: 20 * 1024 * 1024,
      });

      if (!upstream.ok) {
        res.status(upstream.status || 502).send(`Upstream error: HTTP ${upstream.status}`);
        return;
      }

      const contentType = upstream.contentType.toLowerCase();
      const lowerUrl = upstream.finalUrl.toLowerCase();
      const bodyPrefix = upstream.buffer.subarray(0, 16).toString('utf8');
      const looksLikeM3u8 =
        contentType.includes('mpegurl') ||
        contentType.includes('m3u') ||
        lowerUrl.includes('.m3u8') ||
        bodyPrefix.startsWith('#EXTM3U');

      res.setHeader('Access-Control-Allow-Origin', '*');
      res.setHeader('Access-Control-Expose-Headers', 'Content-Length, Content-Type, Content-Range');

      if (looksLikeM3u8) {
        const text = upstream.buffer.toString('utf8');
        if (text.length > 5 * 1024 * 1024) {
          res.status(413).send('Playlist too large');
          return;
        }
        const rewritten = rewriteM3u8Manifest(text, upstream.finalUrl);
        res.setHeader('Content-Type', 'application/vnd.apple.mpegurl; charset=utf-8');
        res.setHeader('Cache-Control', 'no-cache');
        res.send(rewritten);
        return;
      }

      const buffer = upstream.buffer;
      if (
        (lowerUrl.includes('.jpeg') || lowerUrl.includes('.jpg') || contentType.startsWith('image/')) &&
        buffer.length > 0 &&
        buffer[0] === 0x47
      ) {
        res.setHeader('Content-Type', 'video/mp2t');
      } else if (contentType) {
        res.setHeader('Content-Type', contentType);
      } else {
        res.setHeader('Content-Type', 'application/octet-stream');
      }

      if (upstream.contentRange) {
        res.setHeader('Content-Range', upstream.contentRange);
      }
      if (upstream.acceptRanges) {
        res.setHeader('Accept-Ranges', upstream.acceptRanges);
      }
      res.setHeader('Cache-Control', 'public, max-age=3600');
      res.status(upstream.status === 206 ? 206 : 200).send(buffer);
    } catch (err) {
      res.status(400).send(err instanceof Error ? err.message : 'HLS proxy error');
    }
  });

  // Inspect HLS master playlist variants for quality-selectable downloads
  app.get('/api/hls-variants', async (req: Request, res: Response) => {
    try {
      const targetRaw = String(req.query.url ?? '').trim();
      if (!targetRaw) {
        res.status(400).json({ ok: false, error: 'URLが指定されていません' });
        return;
      }

      const validated = await validateExternalUrl(targetRaw);
      const ua = req.header('x-custom-ua') || DEFAULT_USER_AGENT;
      const upstream = await bridgeFetchBinary(
        validated.toString(),
        {
          'User-Agent': ua,
          Referer: 'https://njavtv.com/',
          Origin: 'https://njavtv.com',
        },
        { timeoutSec: 12, maxBytes: 2 * 1024 * 1024 },
      );

      if (!upstream.ok) {
        res.status(200).json({ ok: false, variants: [] });
        return;
      }

      const text = upstream.buffer.toString('utf8');
      const variants = parseHlsMasterVariants(text, upstream.finalUrl);
      res.json({ ok: true, variants });
    } catch (err) {
      res.status(400).json({
        ok: false,
        error: err instanceof Error ? err.message : 'バリアント取得エラー',
      });
    }
  });

  // Pure-JS Streaming HLS -> MP4 / TS download (zero ffmpeg binary required)
  app.get('/api/download', async (req: Request, res: Response) => {
    let aborted = false;
    res.on('close', () => {
      aborted = true;
    });

    try {
      const targetRaw = String(req.query.url ?? '').trim();
      const formatParam = String(req.query.format ?? 'mp4').toLowerCase();
      const format: 'mp4' | 'ts' = formatParam === 'ts' ? 'ts' : 'mp4';
      const rawName = String(req.query.filename ?? 'video');

      if (!targetRaw) {
        res.status(400).send('Missing url parameter');
        return;
      }

      const names = sanitizeDownloadFilename(rawName, format);
      const ua = req.header('x-custom-ua') || DEFAULT_USER_AGENT;

      res.setHeader(
        'Content-Type',
        format === 'ts' ? 'video/mp2t' : 'video/mp4',
      );
      res.setHeader(
        'Content-Disposition',
        `attachment; filename="${names.ascii}"; filename*=UTF-8''${encodeURIComponent(names.utf8)}`,
      );
      res.setHeader('Cache-Control', 'no-store');

      await streamHlsDownload({
        m3u8Url: targetRaw,
        format,
        userAgent: ua,
        res,
        isAborted: () => aborted || res.writableEnded,
      });
    } catch (err) {
      if (!res.headersSent) {
        res.status(400).send(err instanceof Error ? err.message : 'Download error');
      } else if (!res.writableEnded) {
        res.end();
      }
    }
  });

  // Server-backed background download queue & MP4 file serving
  app.get('/api/download-jobs', (_req: Request, res: Response) => {
    res.json({ ok: true, jobs: listDownloadJobs() });
  });

  app.post('/api/download-jobs', async (req: Request, res: Response) => {
    try {
      const body = (req.body ?? {}) as {
        m3u8Url?: unknown;
        slug?: unknown;
        title?: unknown;
        code?: unknown;
        qualityLabel?: unknown;
        filenameBase?: unknown;
      };

      const result = await createDownloadJob({
        m3u8Url: typeof body.m3u8Url === 'string' ? body.m3u8Url : undefined,
        slug: typeof body.slug === 'string' ? body.slug : undefined,
        title: typeof body.title === 'string' ? body.title : undefined,
        code: typeof body.code === 'string' ? body.code : undefined,
        qualityLabel: typeof body.qualityLabel === 'string' ? body.qualityLabel : undefined,
        filenameBase: typeof body.filenameBase === 'string' ? body.filenameBase : undefined,
        fetchOpts: readFetcherOptions(req),
      });

      res.json({ ok: true, added: result.added, job: result.job });
    } catch (err) {
      res.status(400).json({
        ok: false,
        error: err instanceof Error ? err.message : 'ダウンロードキューへの追加に失敗しました',
      });
    }
  });

  app.delete('/api/download-jobs/:id', async (req: Request, res: Response) => {
    const ok = await cancelOrDeleteDownloadJob(String(req.params.id ?? ''));
    res.json({ ok });
  });

  app.delete('/api/download-jobs', async (_req: Request, res: Response) => {
    await clearFinishedDownloadJobs();
    res.json({ ok: true });
  });

  app.get('/api/download-jobs/:id/file', (req: Request, res: Response) => {
    const fileInfo = getCompletedJobFile(String(req.params.id ?? ''));
    if (!fileInfo) {
      res.status(404).send('Download file expired or not found');
      return;
    }

    const names = sanitizeDownloadFilename(fileInfo.filename, 'mp4');
    res.setHeader('Content-Type', 'video/mp4');
    res.setHeader(
      'Content-Disposition',
      `attachment; filename="${names.ascii}"; filename*=UTF-8''${encodeURIComponent(names.utf8)}`,
    );
    res.setHeader('Accept-Ranges', 'bytes');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Cache-Control', 'private, max-age=3600');

    const totalSize = fileInfo.sizeBytes;
    const rangeHeader = req.header('range');
    let start = 0;
    let end = totalSize - 1;
    let isPartial = false;

    if (rangeHeader) {
      const match = rangeHeader.match(/^bytes=(\d*)-(\d*)$/i);
      if (match) {
        const startStr = match[1];
        const endStr = match[2];
        if (startStr !== '') {
          start = Number.parseInt(startStr, 10);
          end = endStr !== '' ? Number.parseInt(endStr, 10) : totalSize - 1;
        } else if (endStr !== '') {
          const suffix = Number.parseInt(endStr, 10);
          start = Math.max(0, totalSize - suffix);
          end = totalSize - 1;
        }
        if (
          !Number.isFinite(start) ||
          !Number.isFinite(end) ||
          start < 0 ||
          end >= totalSize ||
          start > end
        ) {
          res.status(416).setHeader('Content-Range', `bytes */${totalSize}`).end();
          return;
        }
        isPartial = true;
      }
    }

    const chunkSize = end - start + 1;
    res.setHeader('Content-Length', String(chunkSize));
    if (isPartial) {
      res.status(206);
      res.setHeader('Content-Range', `bytes ${start}-${end}/${totalSize}`);
    } else {
      res.status(200);
    }

    if (req.method === 'HEAD') {
      res.end();
      return;
    }

    const stream = fs.createReadStream(fileInfo.filePath, { start, end });
    stream.on('error', () => {
      if (!res.headersSent) {
        res.status(500).end();
      } else if (!res.writableEnded) {
        res.destroy();
      }
    });
    res.on('close', () => {
      stream.destroy();
    });
    stream.pipe(res);
  });

  // Thumbnail proxy via Python bridge
  app.get('/api/image-proxy', async (req: Request, res: Response) => {
    try {
      const targetRaw = String(req.query.url ?? '').trim();
      if (!targetRaw) {
        res.status(400).send('Missing url');
        return;
      }

      const upstream = await bridgeFetchBinary(
        targetRaw,
        {
          'User-Agent': DEFAULT_USER_AGENT,
          Referer: 'https://njavtv.com/',
          Accept: 'image/avif,image/webp,image/apng,image/*,*/*;q=0.8',
        },
        { timeoutSec: 12, maxBytes: 5 * 1024 * 1024 },
      );

      if (!upstream.ok) {
        res.status(upstream.status || 502).send('Image fetch failed');
        return;
      }

      const contentType = upstream.contentType || 'image/jpeg';
      if (!contentType.toLowerCase().startsWith('image/')) {
        res.status(415).send('Unsupported content type');
        return;
      }

      res.setHeader('Content-Type', contentType);
      res.setHeader('Cache-Control', 'public, max-age=86400');
      res.send(upstream.buffer);
    } catch {
      res.status(400).send('Invalid image URL');
    }
  });

  if (process.env.NODE_ENV !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req: Request, res: Response) => {
      const indexHtml = path.join(distDir, 'index.html');
      if (fs.existsSync(indexHtml)) {
        res.sendFile(indexHtml);
      } else {
        res.status(404).send('Build not found. Run npm run build first.');
      }
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`StreamLens server listening on http://0.0.0.0:${PORT}`);
  });
}

startServer();
