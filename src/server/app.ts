import 'dotenv/config';
import crypto from 'node:crypto';
import express from 'express';
import type { NextFunction, Request, Response } from 'express';
import fs from 'node:fs';
import {
  extractStreamsFromHtml,
  parseGenresFromHtml,
  parseVideosFromHtml,
} from './extractor.ts';
import {
  attachBase64Thumbnails,
  bridgeFetchBinary,
  DEFAULT_USER_AGENT,
  fetchHkenPage,
  fetchImageAsBase64,
  fetchImagesAsBase64Batch,
  fetchTargetPage,
} from './fetcher.ts';
import type { FetchPageOptions } from './fetcher.ts';
import type { ExtractedStream, ExtractedVideoDetail } from '../types.ts';
import {
  parseEropuruDetailFromHtml,
  parseEropuruPageFromHtml,
  parseHkenDetailPageFromHtml,
  parseHkenListFromHtml,
  parseJableDetailFromHtml,
  parseJableListFromHtml,
  parseJableRssFromXml,
  parseMinhDetailFromHtml,
  parseMinhListFromHtml,
  parseMomongaDetailFromHtml,
  parseMomongaListFromHtml,
  parseNijigazoDetailFromHtml,
  parseNijigazoListFromHtml,
  parseNukibooksDetailFromHtml,
  parseNukibooksListFromHtml,
  parsePashalismDetailFromHtml,
  parsePashalismListFromHtml,
  parsePornhubDetailFromHtml,
  parsePornhubListFromHtml,
  parseTwrankDetailFromHtml,
  parseTwrankListFromHtml,
  parseXszavDetailFromHtml,
  parseXszavListFromHtml,
  parseXvideosDetailFromHtml,
  parseXvideosListFromHtml,
} from './site_parsers.ts';
import {
  cancelOrDeleteDownloadJob,
  clearFinishedDownloadJobs,
  createDownloadJob,
  getCompletedJobFile,
  listDownloadJobs,
} from './download_jobs.ts';
import {
  parseHlsMasterVariants,
  streamHlsDownload,
} from './hls_downloader.ts';
import { sanitizeSlug, validateExternalUrl } from './security.ts';
import {
  browseMissavViaRecombee,
  extractVideoCode,
  lookupMissavMetaViaRecombee,
  MISSAV_CURATED_GENRES,
  parse123avDetailFromHtml,
  parse123avGenresFromHtml,
  parse123avListFromHtml,
  parseJavggGenresFromHtml,
  parseJavggListFromHtml,
  resolve123avGenreSlug,
  resolve123avSort,
  resolveStreamsVia123av,
  resolveStreamsViaJavgg,
  stripDisguisedPngHeader,
} from './missav_resolver.ts';
import {
  browseHitomi,
  fetchHitomiDetail,
  HITOMI_REFERER,
} from './hitomi_resolver.ts';

const DEFAULT_PASSWORD_HASH =
  'pbkdf2$10000$0f7087c41865c3fd0a1f2cc71db094c8$e36f11398ad5e3153e16e6e6d0485cf3c4c37a93f7d612c64afe8a992058a02a';
const ACTIVE_PASSWORD_HASH =
  (process.env.APP_PASSWORD_HASH || '').trim() || DEFAULT_PASSWORD_HASH;
const SESSION_SECRET =
  (process.env.SESSION_SECRET || '').trim() || crypto.randomBytes(32).toString('hex');

const LOGIN_WINDOW_MS = 5 * 60 * 1000;
const MAX_LOGIN_ATTEMPTS_PER_WINDOW = 12;
const loginAttempts = new Map<string, number[]>();

function pruneLoginAttempts(now: number): void {
  if (loginAttempts.size <= 2000) return;
  for (const [key, timestamps] of loginAttempts.entries()) {
    const active = timestamps.filter((ts) => now - ts < LOGIN_WINDOW_MS);
    if (active.length === 0) {
      loginAttempts.delete(key);
    } else {
      loginAttempts.set(key, active);
    }
  }
}

function isRateLimited(ip: string): boolean {
  const now = Date.now();
  const recent = (loginAttempts.get(ip) ?? []).filter((ts) => now - ts < LOGIN_WINDOW_MS);
  if (recent.length > 0) {
    loginAttempts.set(ip, recent);
  } else {
    loginAttempts.delete(ip);
  }
  return recent.length >= MAX_LOGIN_ATTEMPTS_PER_WINDOW;
}

function recordFailedLogin(ip: string): void {
  const now = Date.now();
  pruneLoginAttempts(now);
  const recent = (loginAttempts.get(ip) ?? []).filter((ts) => now - ts < LOGIN_WINDOW_MS);
  recent.push(now);
  loginAttempts.set(ip, recent);
}

function verifyPasswordHash(password: string, storedHash: string): boolean {
  const parts = storedHash.split('$');
  if (parts.length !== 4 || parts[0] !== 'pbkdf2') return false;
  const iterations = Number.parseInt(parts[1], 10);
  const saltHex = parts[2];
  const expectedHex = parts[3];
  if (!Number.isFinite(iterations) || iterations < 1000 || !saltHex || !expectedHex) return false;
  try {
    const derived = crypto.pbkdf2Sync(
      password,
      Buffer.from(saltHex, 'hex'),
      iterations,
      32,
      'sha256',
    );
    const expected = Buffer.from(expectedHex, 'hex');
    return derived.length === expected.length && crypto.timingSafeEqual(derived, expected);
  } catch {
    return false;
  }
}

function issueAuthToken(): string {
  const exp = Date.now() + 7 * 24 * 60 * 60 * 1000;
  const nonce = crypto.randomBytes(8).toString('hex');
  const payload = Buffer.from(JSON.stringify({ exp, nonce }), 'utf8').toString('base64url');
  const sig = crypto.createHmac('sha256', SESSION_SECRET).update(payload).digest('base64url');
  return `${payload}.${sig}`;
}

function verifyAuthToken(token: string): boolean {
  const dot = token.indexOf('.');
  if (dot <= 0) return false;
  const payload = token.slice(0, dot);
  const sig = token.slice(dot + 1);
  if (!payload || !sig) return false;
  const expectedSig = crypto
    .createHmac('sha256', SESSION_SECRET)
    .update(payload)
    .digest('base64url');
  try {
    const a = Buffer.from(sig, 'utf8');
    const b = Buffer.from(expectedSig, 'utf8');
    if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return false;
    const parsed = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8')) as {
      exp?: number;
    };
    return typeof parsed.exp === 'number' && parsed.exp > Date.now();
  } catch {
    return false;
  }
}

function extractTokenFromReq(req: Request): string {
  const auth = req.header('authorization') ?? '';
  if (auth.toLowerCase().startsWith('bearer ')) {
    return auth.slice(7).trim();
  }
  return '';
}

function requireAuth(req: Request, res: Response, next: NextFunction): void {
  const token = extractTokenFromReq(req);
  if (!token || !verifyAuthToken(token)) {
    res.status(401).json({ ok: false, error: '認証が必要です' });
    return;
  }
  next();
}

function applyStreamHostHeaders(
  headers: Record<string, string>,
  rawUrl: string,
  explicitReferer?: string,
): void {
  try {
    if (explicitReferer) {
      const refUrl = new URL(explicitReferer);
      if (refUrl.protocol === 'http:' || refUrl.protocol === 'https:') {
        headers.Referer = `${refUrl.origin}/`;
        headers.Origin = refUrl.origin;
        return;
      }
    }
  } catch {
    // fallback to host detection
  }
  try {
    const targetHost = new URL(rawUrl).hostname.toLowerCase();
    if (
      targetHost.includes('surrit.com') ||
      targetHost.includes('nineyu.com') ||
      targetHost.includes('njavtv.com')
    ) {
      headers.Referer = 'https://njavtv.com/';
      headers.Origin = 'https://njavtv.com';
    } else if (targetHost.includes('missav')) {
      headers.Referer = 'https://missav.ws/';
      headers.Origin = 'https://missav.ws';
    } else if (targetHost.includes('xvideos')) {
      headers.Referer = 'https://www.xvideos.com/';
      headers.Origin = 'https://www.xvideos.com';
    } else if (targetHost.includes('jable.tv')) {
      headers.Referer = 'https://jable.tv/';
      headers.Origin = 'https://jable.tv';
    } else if (targetHost.includes('xsz-av.com')) {
      headers.Referer = 'https://jp.xsz-av.com/';
      headers.Origin = 'https://jp.xsz-av.com';
    } else if (targetHost.includes('niji-gazo.com')) {
      headers.Referer = 'https://niji-gazo.com/';
      headers.Origin = 'https://niji-gazo.com';
    } else if (
      targetHost.includes('f4splay') ||
      targetHost.includes('f4stream') ||
      targetHost.includes('f4jav') ||
      targetHost.includes('.f4s.') ||
      targetHost.endsWith('.f4s.top') ||
      targetHost === 'f4s.top'
    ) {
      headers.Referer = 'https://f4jav.xyz/';
      headers.Origin = 'https://f4jav.xyz';
    } else if (targetHost.includes('earnvid') || targetHost.includes('streamhg')) {
      headers.Referer = `https://${targetHost}/`;
      headers.Origin = `https://${targetHost}`;
    } else if (
      targetHost.includes('sadie-shop') ||
      targetHost.includes('skylar-shop') ||
      targetHost.includes('wildfreespirit') ||
      targetHost.includes('deepfreespace') ||
      targetHost.includes('parker-shop') ||
      targetHost.includes('hannah-store') ||
      targetHost.includes('strongtrueheart') ||
      /\/oo\d+\//i.test(rawUrl)
    ) {
      headers.Referer = 'https://sadie-shop.site/';
      headers.Origin = 'https://sadie-shop.site';
    }
  } catch {
    // ignore malformed URL
  }
}

async function bridgeFetchText(
  url: string,
  headers: Record<string, string> = {},
): Promise<{ ok: boolean; status: number; text: string; finalUrl?: string }> {
  const res = await bridgeFetchBinary(
    url,
    { 'User-Agent': DEFAULT_USER_AGENT, Accept: '*/*', ...headers },
    { timeoutSec: 12, maxBytes: 4 * 1024 * 1024 },
  );
  return {
    ok: res.ok,
    status: res.status,
    text: res.buffer.toString('utf8'),
    finalUrl: res.finalUrl,
  };
}


async function resolvePornhubDetailWithFallback(
  targetUrl: string,
  initialHtml: string,
  finalUrl: string,
  opts: FetchPageOptions,
) {
  let detail = parsePornhubDetailFromHtml(initialHtml, finalUrl);
  for (let attempt = 0; attempt < 6; attempt++) {
    const primary = detail.streams[0];
    if (!primary) break;
    if (!primary.url.includes('hv-h.phncdn.com')) break;
    const probe = await bridgeFetchBinary(
      primary.url,
      { 'User-Agent': opts.userAgent?.trim() || DEFAULT_USER_AGENT, Accept: '*/*' },
      { timeoutSec: 6, maxBytes: 512 * 1024 },
    );
    if (probe.ok) break;
    const retryRes = await fetchTargetPage(targetUrl, opts);
    if (!retryRes.ok) break;
    detail = parsePornhubDetailFromHtml(retryRes.html, retryRes.finalUrl);
  }
  return detail;
}

const twrankVideoCache = new Map<
  string,
  { detail: ReturnType<typeof parseTwrankDetailFromHtml>; expiresAt: number }
>();

function readFetcherOptions(req: Request): FetchPageOptions {
  const flareSolverrUrl = req.header('x-flaresolverr-url') ?? undefined;
  const cookie = req.header('x-custom-cookie') ?? undefined;
  const userAgent = req.header('x-custom-ua') ?? undefined;
  return { flareSolverrUrl, cookie, userAgent };
}

function rewriteM3u8Manifest(
  manifestText: string,
  baseUrl: string,
  explicitReferer?: string,
): string {
  const refSuffix = explicitReferer ? `&ref=${encodeURIComponent(explicitReferer)}` : '';
  const toProxyUrl = (rawRef: string, isAttributeUri = false): string => {
    try {
      const abs = new URL(rawRef.trim(), baseUrl).toString();
      const lower = abs.toLowerCase();
      const extHint = isAttributeUri
        ? ''
        : lower.includes('.m3u8')
          ? '&ext=.m3u8'
          : '&ext=.ts';
      return `/api/hls-proxy?url=${encodeURIComponent(abs)}${extHint}${refSuffix}`;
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

function sanitizeDownloadFilename(
  raw: string,
  ext: 'mp4' | 'ts',
): { ascii: string; utf8: string } {
  const base =
    raw
      .replace(/[\r\n"/\\<>:*?|]+/g, '_')
      .replace(/\s+/g, ' ')
      .trim()
      .slice(0, 90) || 'stream_video';

  const stripped = base.replace(/\.(mp4|ts|m3u8)$/i, '');
  const full = `${stripped}.${ext}`;
  const asciiFallback = `${stripped.replace(/[^\x20-\x7E]/g, '_') || 'video'}.${ext}`;
  return { ascii: asciiFallback, utf8: full };
}

export function createApiApp(): express.Express {
  const app = express();
  app.set('trust proxy', 1);
  app.use(express.json({ limit: '5mb' }));

  app.get('/api/health', (_req: Request, res: Response) => {
    res.json({
      ok: true,
      hasServerFlareSolverr: Boolean(process.env.FLARESOLVERR_URL?.trim()),
    });
  });

  app.post('/api/auth/login', (req: Request, res: Response) => {
    const ip = req.ip || 'unknown';
    if (isRateLimited(ip)) {
      res
        .status(429)
        .json({ ok: false, error: '試行回数が上限に達しました。しばらくしてからお試しください。' });
      return;
    }
    const password =
      typeof (req.body as { password?: unknown })?.password === 'string'
        ? (req.body as { password: string }).password
        : '';
    if (!password || !verifyPasswordHash(password, ACTIVE_PASSWORD_HASH)) {
      recordFailedLogin(ip);
      res.status(401).json({ ok: false, error: 'パスワードが正しくありません。' });
      return;
    }
    const token = issueAuthToken();
    res.json({ ok: true, token });
  });

  app.get('/api/auth/verify', (req: Request, res: Response) => {
    const token = extractTokenFromReq(req);
    const valid = Boolean(token && verifyAuthToken(token));
    if (!valid) {
      res.status(401).json({ ok: false });
      return;
    }
    res.json({ ok: true });
  });

  // Protect API routes with Bearer token authentication while allowing media tags & file links
  app.use('/api', (req: Request, res: Response, next: NextFunction) => {
    if (
      req.path === '/health' ||
      req.path.startsWith('/auth/') ||
      req.path === '/hls-proxy' ||
      req.path === '/image-proxy' ||
      /^\/download-jobs\/[^/]+\/file$/.test(req.path)
    ) {
      next();
      return;
    }
    requireAuth(req, res, next);
  });

  app.get('/api/genres', async (req: Request, res: Response) => {
    try {
      const opts = readFetcherOptions(req);
      const result = await fetchTargetPage('https://njavtv.com/ja/genres', opts);

      if (!result.ok) {
        const avRes = await fetchTargetPage('https://123av.com/ja/genres', {
          ...opts,
          allowedHosts: ['123av.com', 'www.123av.com'],
        });
        if (avRes.ok) {
          const genres = parse123avGenresFromHtml(avRes.html);
          if (genres.length > 0) {
            res.json({ ok: true, viaFlareSolverr: false, genres });
            return;
          }
        }
        const javggRes = await fetchTargetPage('https://javgg.net/jav/', {
          ...opts,
          allowedHosts: ['javgg.net', 'www.javgg.net'],
        });
        if (javggRes.ok) {
          const genres = parseJavggGenresFromHtml(javggRes.html);
          res.json({ ok: true, viaFlareSolverr: false, genres });
          return;
        }
        res.json({ ok: true, viaFlareSolverr: false, genres: MISSAV_CURATED_GENRES });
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
        const avSlug = resolve123avGenreSlug(slug);
        const avUrl = new URL(`https://123av.com/ja/genres/${encodeURIComponent(avSlug)}`);
        if (page > 1) avUrl.searchParams.set('page', String(page));
        const avSort = resolve123avSort(sort);
        if (avSort && /^[a-zA-Z0-9_-]{1,32}$/.test(avSort)) {
          avUrl.searchParams.set('sort', avSort);
        }
        const avRes = await fetchTargetPage(avUrl.toString(), {
          ...opts,
          allowedHosts: ['123av.com', 'www.123av.com'],
        });
        if (avRes.ok) {
          const parsedAv = parse123avListFromHtml(avRes.html, page);
          if (parsedAv.videos.length > 0) {
            const videosWithBase64 = await attachBase64Thumbnails(
              parsedAv.videos,
              8,
              'https://123av.com/',
            );
            res.json({
              ok: true,
              viaFlareSolverr: false,
              viaFallback: true,
              videos: videosWithBase64,
              pagination: parsedAv.pagination,
            });
            return;
          }
        }

        const recombeeGenre = await browseMissavViaRecombee({
          mode: 'genre',
          slug,
          page,
          sort,
        });
        if (recombeeGenre.videos.length > 0) {
          const videosWithBase64 = await attachBase64Thumbnails(
            recombeeGenre.videos,
            8,
            'https://njavtv.com/',
          );
          res.json({
            ok: true,
            viaFlareSolverr: false,
            viaRecombee: true,
            videos: videosWithBase64,
            pagination: recombeeGenre.pagination,
          });
          return;
        }

        res.status(200).json({
          ok: false,
          cloudflareBlocked: result.cloudflareBlocked,
          error: result.error,
          targetUrl: target.toString(),
        });
        return;
      }

      const parsed = parseVideosFromHtml(result.html, page);
      const videosWithBase64 = await attachBase64Thumbnails(
        parsed.videos,
        8,
        'https://njavtv.com/',
      );
      res.json({
        ok: true,
        viaFlareSolverr: result.viaFlareSolverr,
        videos: videosWithBase64,
        pagination: parsed.pagination,
      });
    } catch (err) {
      res.status(400).json({
        ok: false,
        error: err instanceof Error ? err.message : '動画一覧の取得に失敗しました',
      });
    }
  });

  app.get('/api/search', async (req: Request, res: Response) => {
    try {
      const q = String(req.query.q ?? '').trim();
      const page = Math.max(1, Number.parseInt(String(req.query.page ?? '1'), 10) || 1);
      const sort = String(req.query.sort ?? '').trim();

      if (!q) {
        res.status(400).json({ ok: false, error: '検索キーワードを入力してください' });
        return;
      }

      const target = new URL(`https://njavtv.com/ja/search/${encodeURIComponent(q)}`);
      if (page > 1) target.searchParams.set('page', String(page));
      if (sort && /^[a-zA-Z0-9_-]{1,32}$/.test(sort)) {
        target.searchParams.set('sort', sort);
      }

      const opts = readFetcherOptions(req);
      const hasSolver = Boolean(opts.flareSolverrUrl?.trim() || process.env.FLARESOLVERR_URL?.trim());
      if (hasSolver) {
        const result = await fetchTargetPage(target.toString(), opts);
        if (result.ok) {
          const parsed = parseVideosFromHtml(result.html, page);
          const videosWithBase64 = await attachBase64Thumbnails(
            parsed.videos,
            8,
            'https://njavtv.com/',
          );
          res.json({
            ok: true,
            viaFlareSolverr: result.viaFlareSolverr,
            videos: videosWithBase64,
            pagination: parsed.pagination,
          });
          return;
        }
      }

      const recombeeSearch = await browseMissavViaRecombee({
        mode: 'search',
        q,
        page,
        sort,
      });
      if (recombeeSearch.videos.length > 0) {
        const videosWithBase64 = await attachBase64Thumbnails(
          recombeeSearch.videos,
          8,
          'https://missav.ws/',
        );
        res.json({
          ok: true,
          viaFlareSolverr: false,
          viaRecombee: true,
          videos: videosWithBase64,
          pagination: recombeeSearch.pagination,
        });
        return;
      }

      const avSearchUrl = new URL('https://123av.com/ja/search');
      avSearchUrl.searchParams.set('keyword', q);
      if (page > 1) avSearchUrl.searchParams.set('page', String(page));
      const avRes = await fetchTargetPage(avSearchUrl.toString(), {
        ...opts,
        allowedHosts: ['123av.com', 'www.123av.com'],
      });
      if (avRes.ok) {
        const parsedAv = parse123avListFromHtml(avRes.html, page);
        if (parsedAv.videos.length > 0) {
          const videosWithBase64 = await attachBase64Thumbnails(
            parsedAv.videos,
            8,
            'https://123av.com/',
          );
          res.json({
            ok: true,
            viaFlareSolverr: false,
            viaFallback: true,
            videos: videosWithBase64,
            pagination: parsedAv.pagination,
          });
          return;
        }
      }

      const javggSearchUrl = new URL('https://javgg.net/');
      javggSearchUrl.searchParams.set('s', q);
      if (page > 1) {
        javggSearchUrl.pathname = `/page/${page}/`;
      }
      const javggRes = await fetchTargetPage(javggSearchUrl.toString(), {
        ...opts,
        allowedHosts: ['javgg.net', 'www.javgg.net'],
      });
      if (javggRes.ok) {
        const parsedJavgg = parseJavggListFromHtml(javggRes.html, page);
        const videosWithBase64 = await attachBase64Thumbnails(
          parsedJavgg.videos,
          8,
          'https://javgg.net/',
        );
        res.json({
          ok: true,
          viaFlareSolverr: false,
          viaFallback: true,
          videos: videosWithBase64,
          pagination: parsedJavgg.pagination,
        });
        return;
      }

      res.json({
        ok: true,
        viaFlareSolverr: false,
        videos: [],
        pagination: { currentPage: page, hasNext: false, hasPrev: page > 1 },
      });
    } catch (err) {
      res.status(400).json({
        ok: false,
        error: err instanceof Error ? err.message : '検索に失敗しました',
      });
    }
  });

  // 1. MissAV
  app.get('/api/sites/missav/browse', async (req: Request, res: Response) => {
    try {
      const mode = String(req.query.mode ?? 'genres').trim();
      const rawSlug = String(req.query.slug ?? '').trim();
      const q = String(req.query.q ?? '').trim();
      const sort = String(req.query.sort ?? '').trim();
      const page = Math.max(1, Number.parseInt(String(req.query.page ?? '1'), 10) || 1);

      let targetUrl = `https://missav.ws/ja/genres?page=${page}`;
      if (mode === 'search' && q) {
        const u = new URL(`https://missav.ws/ja/search/${encodeURIComponent(q)}`);
        if (page > 1) u.searchParams.set('page', String(page));
        if (sort && /^[a-zA-Z0-9_-]{1,32}$/.test(sort)) u.searchParams.set('sort', sort);
        targetUrl = u.toString();
      } else if (mode === 'genre' && rawSlug) {
        const slug = sanitizeSlug(rawSlug);
        const u = new URL(`https://missav.ws/ja/genres/${encodeURIComponent(slug)}`);
        if (page > 1) u.searchParams.set('page', String(page));
        if (sort && /^[a-zA-Z0-9_-]{1,32}$/.test(sort)) u.searchParams.set('sort', sort);
        targetUrl = u.toString();
      } else {
        const u = new URL('https://missav.ws/ja/genres');
        u.searchParams.set('page', String(page));
        if (sort && /^[a-zA-Z0-9_-]{1,32}$/.test(sort)) u.searchParams.set('sort', sort);
        targetUrl = u.toString();
      }

      const opts = readFetcherOptions(req);
      const hasSolver = Boolean(opts.flareSolverrUrl?.trim() || process.env.FLARESOLVERR_URL?.trim());
      if (hasSolver) {
        const result = await fetchTargetPage(targetUrl, {
          ...opts,
          allowedHosts: [
            'missav.ws',
            'www.missav.ws',
            'missav.ai',
            'www.missav.ai',
            'missav.com',
            'www.missav.com',
          ],
        });
        if (result.ok) {
          const genres = parseGenresFromHtml(result.html, 'https://missav.ws');
          const parsed = parseVideosFromHtml(result.html, page, 'https://missav.ws');
          const videosWithBase64 = await attachBase64Thumbnails(
            parsed.videos,
            8,
            'https://missav.ws/',
          );
          res.json({
            ok: true,
            viaFlareSolverr: result.viaFlareSolverr,
            genres,
            videos: videosWithBase64,
            pagination: parsed.pagination,
            targetUrl: result.finalUrl,
          });
          return;
        }
      }

      const recombeeData = await browseMissavViaRecombee({
        mode,
        slug: rawSlug,
        q,
        page,
        sort,
      });
      const videosWithBase64 = await attachBase64Thumbnails(
        recombeeData.videos,
        8,
        'https://missav.ws/',
      );

      res.json({
        ok: true,
        viaFlareSolverr: false,
        viaRecombee: true,
        genres: recombeeData.genres,
        videos: videosWithBase64,
        pagination: recombeeData.pagination,
        targetUrl,
      });
    } catch (err) {
      res.status(400).json({
        ok: false,
        error: err instanceof Error ? err.message : 'MissAV の取得に失敗しました',
      });
    }
  });

  // 2. Twrank
  app.get('/api/sites/twrank/list', async (req: Request, res: Response) => {
    try {
      const period = String(req.query.period ?? 'daily').trim();
      const page = Math.max(1, Number.parseInt(String(req.query.page ?? '1'), 10) || 1);

      let target: URL;
      if (period === 'new') {
        target = new URL('https://twrank.net/new');
      } else {
        target = new URL('https://twrank.net/');
        if (period === 'weekly' || period === 'monthly' || period === 'daily') {
          target.searchParams.set('period', period);
        }
      }
      if (page > 1) {
        target.searchParams.set('page', String(page));
      }

      const opts = readFetcherOptions(req);
      const result = await fetchTargetPage(target.toString(), {
        ...opts,
        allowedHosts: ['twrank.net', 'www.twrank.net'],
      });

      if (!result.ok) {
        res.status(200).json({
          ok: false,
          cloudflareBlocked: result.cloudflareBlocked,
          error: result.error,
          targetUrl: target.toString(),
        });
        return;
      }

      const parsed = parseTwrankListFromHtml(result.html, page);
      const videosWithBase64 = await attachBase64Thumbnails(
        parsed.videos,
        8,
        'https://twrank.net/',
      );
      res.json({
        ok: true,
        videos: videosWithBase64,
        pagination: parsed.pagination,
      });
    } catch (err) {
      res.status(400).json({
        ok: false,
        error: err instanceof Error ? err.message : 'twrank.net の取得に失敗しました',
      });
    }
  });

  // 3. Pornhub JP
  app.get('/api/sites/pornhub/list', async (req: Request, res: Response) => {
    try {
      const q = String(req.query.q ?? '').trim();
      const sort = String(req.query.sort ?? '').trim();
      const page = Math.max(1, Number.parseInt(String(req.query.page ?? '1'), 10) || 1);

      let target: URL;
      if (q) {
        target = new URL('https://jp.pornhub.com/video/search');
        target.searchParams.set('search', q);
        if (sort && /^[a-zA-Z]{1,10}$/.test(sort)) target.searchParams.set('o', sort);
        if (page > 1) target.searchParams.set('page', String(page));
      } else if (sort && /^[a-zA-Z]{1,10}$/.test(sort)) {
        target = new URL('https://jp.pornhub.com/video');
        target.searchParams.set('o', sort);
        if (page > 1) target.searchParams.set('page', String(page));
      } else {
        target = new URL(page > 1 ? 'https://jp.pornhub.com/video' : 'https://jp.pornhub.com/');
        if (page > 1) target.searchParams.set('page', String(page));
      }

      const opts = readFetcherOptions(req);
      const result = await fetchTargetPage(target.toString(), {
        ...opts,
        allowedHosts: ['jp.pornhub.com', 'www.pornhub.com', 'pornhub.com'],
      });

      if (!result.ok) {
        res.status(200).json({
          ok: false,
          cloudflareBlocked: result.cloudflareBlocked,
          error: result.error,
          targetUrl: target.toString(),
        });
        return;
      }

      const parsed = parsePornhubListFromHtml(result.html, page);
      const videosWithBase64 = await attachBase64Thumbnails(
        parsed.videos,
        8,
        'https://jp.pornhub.com/',
      );
      res.json({
        ok: true,
        videos: videosWithBase64,
        pagination: parsed.pagination,
      });
    } catch (err) {
      res.status(400).json({
        ok: false,
        error: err instanceof Error ? err.message : 'Pornhub の取得に失敗しました',
      });
    }
  });

  // 4. momon-ga
  app.get('/api/sites/momon-ga/list', async (req: Request, res: Response) => {
    try {
      const category = String(req.query.category ?? 'chin').trim();
      const q = String(req.query.q ?? '').trim();
      const page = Math.max(1, Number.parseInt(String(req.query.page ?? '1'), 10) || 1);

      let basePath = '/cartoonist/chin/';
      if (category === 'fanzine') basePath = '/fanzine/';
      else if (category === 'magazine') basePath = '/magazine/';
      else if (category === 'trend') basePath = '/trend/';
      else if (category === 'popularity') basePath = '/popularity/';
      else if (category === 'rated') basePath = '/rated/';

      let targetUrl: string;
      if (q) {
        const u = new URL('https://momon-ga.com/');
        u.searchParams.set('s', q);
        if (page > 1) u.searchParams.set('paged', String(page));
        targetUrl = u.toString();
      } else {
        targetUrl =
          page > 1
            ? `https://momon-ga.com${basePath}page/${page}/`
            : `https://momon-ga.com${basePath}`;
      }

      const opts = readFetcherOptions(req);
      const result = await fetchTargetPage(targetUrl, {
        ...opts,
        allowedHosts: ['momon-ga.com', 'www.momon-ga.com'],
      });

      if (!result.ok) {
        res.status(200).json({
          ok: false,
          cloudflareBlocked: result.cloudflareBlocked,
          error: result.error,
          targetUrl,
        });
        return;
      }

      const parsed = parseMomongaListFromHtml(result.html, page);
      const itemsWithBase64 = await attachBase64Thumbnails(
        parsed.items,
        8,
        'https://momon-ga.com/',
      );
      res.json({
        ok: true,
        items: itemsWithBase64,
        pagination: parsed.pagination,
      });
    } catch (err) {
      res.status(400).json({
        ok: false,
        error: err instanceof Error ? err.message : 'momon-ga の取得に失敗しました',
      });
    }
  });

  app.get('/api/sites/momon-ga/detail', async (req: Request, res: Response) => {
    try {
      const rawUrl = String(req.query.url ?? '').trim();
      if (!rawUrl) {
        res.status(400).json({ ok: false, error: '漫画ページの URL を指定してください' });
        return;
      }

      const validated = await validateExternalUrl(rawUrl, {
        allowedHosts: ['momon-ga.com', 'www.momon-ga.com'],
        requireHttps: true,
      });

      const opts = readFetcherOptions(req);
      const result = await fetchTargetPage(validated.toString(), {
        ...opts,
        allowedHosts: ['momon-ga.com', 'www.momon-ga.com'],
      });

      if (!result.ok) {
        res.status(200).json({
          ok: false,
          cloudflareBlocked: result.cloudflareBlocked,
          error: result.error,
          targetUrl: validated.toString(),
        });
        return;
      }

      const detail = parseMomongaDetailFromHtml(result.html, result.finalUrl);
      const initialImages = await fetchImagesAsBase64Batch(
        detail.pageUrls.slice(0, 18),
        'https://momon-ga.com/',
        8,
      );

      res.json({
        ok: true,
        manga: {
          ...detail,
          referer: 'https://momon-ga.com/',
          initialImages,
        },
      });
    } catch (err) {
      res.status(400).json({
        ok: false,
        error: err instanceof Error ? err.message : '漫画ページの解析に失敗しました',
      });
    }
  });

  // 5. Pashalism
  app.get('/api/sites/pashalism/list', async (req: Request, res: Response) => {
    try {
      const category = String(req.query.category ?? '').trim();
      const q = String(req.query.q ?? '').trim();
      const page = Math.max(1, Number.parseInt(String(req.query.page ?? '1'), 10) || 1);

      let targetUrl = 'https://pashalism.com/';
      if (q) {
        const u = new URL(
          page > 1 ? `https://pashalism.com/page/${page}/` : 'https://pashalism.com/',
        );
        u.searchParams.set('s', q);
        targetUrl = u.toString();
      } else if (category && /^[a-zA-Z0-9_/-]{1,80}$/.test(category)) {
        const cleanCat = category.replace(/^\/+|\/+$/g, '');
        targetUrl =
          page > 1
            ? `https://pashalism.com/category/${cleanCat}/page/${page}/`
            : `https://pashalism.com/category/${cleanCat}/`;
      } else if (page > 1) {
        targetUrl = `https://pashalism.com/page/${page}/`;
      }

      const opts = readFetcherOptions(req);
      const result = await fetchTargetPage(targetUrl, {
        ...opts,
        allowedHosts: ['pashalism.com', 'www.pashalism.com'],
      });

      if (!result.ok) {
        res.status(200).json({
          ok: false,
          cloudflareBlocked: result.cloudflareBlocked,
          error: result.error,
          targetUrl,
        });
        return;
      }

      const parsed = parsePashalismListFromHtml(result.html, page);
      const itemsWithBase64 = await attachBase64Thumbnails(
        parsed.items,
        8,
        'https://pashalism.com/',
      );
      res.json({
        ok: true,
        items: itemsWithBase64,
        pagination: parsed.pagination,
      });
    } catch (err) {
      res.status(400).json({
        ok: false,
        error: err instanceof Error ? err.message : 'ぱしゃりずむの取得に失敗しました',
      });
    }
  });

  app.get('/api/sites/pashalism/detail', async (req: Request, res: Response) => {
    try {
      const rawUrl = String(req.query.url ?? '').trim();
      if (!rawUrl) {
        res.status(400).json({ ok: false, error: '記事 URL を指定してください' });
        return;
      }

      const validated = await validateExternalUrl(rawUrl, {
        allowedHosts: ['pashalism.com', 'www.pashalism.com'],
        requireHttps: true,
      });

      const opts = readFetcherOptions(req);
      const result = await fetchTargetPage(validated.toString(), {
        ...opts,
        allowedHosts: ['pashalism.com', 'www.pashalism.com'],
      });

      if (!result.ok) {
        res.status(200).json({
          ok: false,
          cloudflareBlocked: result.cloudflareBlocked,
          error: result.error,
          targetUrl: validated.toString(),
        });
        return;
      }

      const detail = parsePashalismDetailFromHtml(result.html, result.finalUrl);
      const initialImages = await fetchImagesAsBase64Batch(
        detail.pageUrls.slice(0, 18),
        'https://pashalism.com/',
        8,
      );

      res.json({
        ok: true,
        manga: {
          ...detail,
          referer: 'https://pashalism.com/',
          initialImages,
        },
      });
    } catch (err) {
      res.status(400).json({
        ok: false,
        error: err instanceof Error ? err.message : '記事画像の解析に失敗しました',
      });
    }
  });

  // 6. Eropuru
  app.get('/api/sites/eropuru/list', async (req: Request, res: Response) => {
    try {
      const rawPath = String(req.query.path ?? '/').trim();
      const page = Math.max(1, Number.parseInt(String(req.query.p ?? '1'), 10) || 1);
      const sort = String(req.query.s ?? '').trim();

      const safePath = rawPath.startsWith('https://')
        ? rawPath
        : `https://www.eropuru.com${rawPath.startsWith('/') ? rawPath : `/${rawPath}`}`;
      const validated = await validateExternalUrl(safePath, {
        allowedHosts: ['www.eropuru.com', 'eropuru.com'],
        requireHttps: true,
      });
      if (page > 1) validated.searchParams.set('p', String(page));
      if (sort && /^[1-4]$/.test(sort)) validated.searchParams.set('s', sort);

      const opts = readFetcherOptions(req);
      const result = await fetchTargetPage(validated.toString(), {
        ...opts,
        allowedHosts: ['www.eropuru.com', 'eropuru.com'],
      });

      if (!result.ok) {
        res.status(200).json({
          ok: false,
          cloudflareBlocked: result.cloudflareBlocked,
          error: result.error,
          targetUrl: validated.toString(),
        });
        return;
      }

      const parsed = parseEropuruPageFromHtml(result.html, result.finalUrl, page);
      const [collectionsWithB64, itemsWithB64] = await Promise.all([
        attachBase64Thumbnails(parsed.collections.slice(0, 36), 8, 'https://www.eropuru.com/'),
        attachBase64Thumbnails(parsed.items, 8, 'https://www.eropuru.com/'),
      ]);

      res.json({
        ok: true,
        pageTitle: parsed.pageTitle,
        currentPath: new URL(result.finalUrl).pathname,
        collections: collectionsWithB64,
        items: itemsWithB64,
        pagination: parsed.pagination,
      });
    } catch (err) {
      res.status(400).json({
        ok: false,
        error: err instanceof Error ? err.message : 'エロプルの取得に失敗しました',
      });
    }
  });

  app.get('/api/sites/eropuru/detail', async (req: Request, res: Response) => {
    try {
      const rawUrl = String(req.query.url ?? '').trim();
      if (!rawUrl) {
        res.status(400).json({ ok: false, error: '作品ページ URL を指定してください' });
        return;
      }

      const validated = await validateExternalUrl(rawUrl, {
        allowedHosts: ['www.eropuru.com', 'eropuru.com'],
        requireHttps: true,
      });

      const opts = readFetcherOptions(req);
      const result = await fetchTargetPage(validated.toString(), {
        ...opts,
        allowedHosts: ['www.eropuru.com', 'eropuru.com'],
      });

      if (!result.ok) {
        res.status(200).json({
          ok: false,
          cloudflareBlocked: result.cloudflareBlocked,
          error: result.error,
          targetUrl: validated.toString(),
        });
        return;
      }

      const detail = parseEropuruDetailFromHtml(result.html, result.finalUrl);
      const initialImages = await fetchImagesAsBase64Batch(
        detail.pageUrls.slice(0, 18),
        'https://www.eropuru.com/',
        8,
      );

      res.json({
        ok: true,
        manga: {
          ...detail,
          referer: 'https://www.eropuru.com/',
          initialImages,
        },
      });
    } catch (err) {
      res.status(400).json({
        ok: false,
        error: err instanceof Error ? err.message : 'エロプル画像の解析に失敗しました',
      });
    }
  });

  // 7. Hitomi.la
  app.get('/api/sites/hitomi/list', async (req: Request, res: Response) => {
    try {
      const category = String(req.query.category ?? 'index').trim();
      const q = String(req.query.q ?? '').trim();
      const page = Math.max(1, Number.parseInt(String(req.query.page ?? '1'), 10) || 1);

      const hitomiBinary = (
        targetUrl: string,
        headers: Record<string, string> = {},
        options: { timeoutSec?: number; maxBytes?: number } = {},
      ) =>
        bridgeFetchBinary(
          targetUrl,
          { 'User-Agent': DEFAULT_USER_AGENT, Accept: '*/*', ...headers },
          options,
        );

      const parsed = await browseHitomi({ category, q, page }, bridgeFetchText, hitomiBinary);
      const itemsWithBase64 = await attachBase64Thumbnails(parsed.items, 8, HITOMI_REFERER);
      res.json({
        ok: true,
        items: itemsWithBase64,
        pagination: parsed.pagination,
      });
    } catch (err) {
      res.status(400).json({
        ok: false,
        error: err instanceof Error ? err.message : 'Hitomi.la の取得に失敗しました',
      });
    }
  });

  app.get('/api/sites/hitomi/detail', async (req: Request, res: Response) => {
    try {
      const rawUrl = String(req.query.url ?? req.query.id ?? '').trim();
      if (!rawUrl) {
        res.status(400).json({ ok: false, error: '作品ID または URL を指定してください' });
        return;
      }

      const detail = await fetchHitomiDetail(rawUrl, bridgeFetchText);
      const initialImages = await fetchImagesAsBase64Batch(
        detail.pageUrls.slice(0, 12),
        HITOMI_REFERER,
        8,
      );

      res.json({
        ok: true,
        manga: {
          ...detail,
          referer: HITOMI_REFERER,
          initialImages,
        },
      });
    } catch (err) {
      res.status(400).json({
        ok: false,
        error: err instanceof Error ? err.message : 'Hitomi.la 作品の解析に失敗しました',
      });
    }
  });

  // 8. NukiBooks
  app.get('/api/sites/nukibooks/list', async (req: Request, res: Response) => {
    try {
      const category = String(req.query.category ?? '').trim();
      const sortType = String(req.query.type ?? '').trim();
      const q = String(req.query.q ?? '').trim();
      const page = Math.max(1, Number.parseInt(String(req.query.page ?? '1'), 10) || 1);

      let targetUrl = 'https://nukibooks.com/';
      if (q) {
        const u = new URL('https://nukibooks.com/articles/search');
        u.searchParams.set('keyword', q);
        if (page > 1) u.searchParams.set('page', String(page));
        targetUrl = u.toString();
      } else if (category === 'trend') {
        targetUrl = 'https://nukibooks.com/articles/trend';
      } else if (category === 'rank') {
        targetUrl = 'https://nukibooks.com/articles/rank';
      } else if (/^[124]$/.test(category)) {
        const u = new URL(`https://nukibooks.com/categories/${category}`);
        if (sortType === 'popular') u.searchParams.set('type', 'popular');
        if (page > 1) u.searchParams.set('page', String(page));
        targetUrl = u.toString();
      }

      const opts = readFetcherOptions(req);
      const result = await fetchTargetPage(targetUrl, {
        ...opts,
        allowedHosts: ['nukibooks.com', 'www.nukibooks.com'],
      });

      if (!result.ok) {
        res.status(200).json({
          ok: false,
          cloudflareBlocked: result.cloudflareBlocked,
          error: result.error,
          targetUrl,
        });
        return;
      }

      const parsed = parseNukibooksListFromHtml(result.html, page);
      const itemsWithBase64 = await attachBase64Thumbnails(
        parsed.items,
        10,
        'https://nukibooks.com/',
      );

      res.json({
        ok: true,
        items: itemsWithBase64,
        pagination: parsed.pagination,
      });
    } catch (err) {
      res.status(400).json({
        ok: false,
        error: err instanceof Error ? err.message : 'NukiBooks の取得に失敗しました',
      });
    }
  });

  app.get('/api/sites/nukibooks/detail', async (req: Request, res: Response) => {
    try {
      const rawUrl = String(req.query.url ?? '').trim();
      const rawId = String(req.query.id ?? '').trim();
      const target = rawUrl || (/^\d+$/.test(rawId) ? `https://nukibooks.com/articles/${rawId}` : '');
      if (!target) {
        res.status(400).json({ ok: false, error: '作品ページ URL または ID を指定してください' });
        return;
      }

      const validated = await validateExternalUrl(target, {
        allowedHosts: ['nukibooks.com', 'www.nukibooks.com'],
        requireHttps: true,
      });

      const opts = readFetcherOptions(req);
      const result = await fetchTargetPage(validated.toString(), {
        ...opts,
        allowedHosts: ['nukibooks.com', 'www.nukibooks.com'],
      });

      if (!result.ok) {
        res.status(200).json({
          ok: false,
          cloudflareBlocked: result.cloudflareBlocked,
          error: result.error,
          targetUrl: validated.toString(),
        });
        return;
      }

      const detail = parseNukibooksDetailFromHtml(result.html, result.finalUrl);
      const initialImages = await fetchImagesAsBase64Batch(
        detail.pageUrls.slice(0, 18),
        'https://nukibooks.com/',
        8,
      );

      res.json({
        ok: true,
        manga: {
          ...detail,
          referer: 'https://nukibooks.com/',
          initialImages,
        },
      });
    } catch (err) {
      res.status(400).json({
        ok: false,
        error: err instanceof Error ? err.message : 'NukiBooks 作品の解析に失敗しました',
      });
    }
  });

  // 9. XVideos
  app.get('/api/sites/xvideos/list', async (req: Request, res: Response) => {
    try {
      const q = String(req.query.q ?? '').trim();
      const page = Math.max(1, Number.parseInt(String(req.query.page ?? '1'), 10) || 1);

      let targetUrl = page > 1 ? `https://www.xvideos.com/new/${page}` : 'https://www.xvideos.com/';
      if (q) {
        const u = new URL('https://www.xvideos.com/');
        u.searchParams.set('k', q);
        if (page > 1) u.searchParams.set('p', String(page - 1));
        targetUrl = u.toString();
      }

      const opts = readFetcherOptions(req);
      const result = await fetchTargetPage(targetUrl, {
        ...opts,
        allowedHosts: ['www.xvideos.com', 'xvideos.com'],
      });

      if (!result.ok) {
        res.status(200).json({
          ok: false,
          cloudflareBlocked: result.cloudflareBlocked,
          error: result.error,
          targetUrl,
        });
        return;
      }

      const parsed = parseXvideosListFromHtml(result.html, page);
      const videosWithB64 = await attachBase64Thumbnails(
        parsed.videos,
        8,
        'https://www.xvideos.com/',
      );
      res.json({
        ok: true,
        videos: videosWithB64,
        pagination: parsed.pagination,
      });
    } catch (err) {
      res.status(400).json({
        ok: false,
        error: err instanceof Error ? err.message : 'XVideos の取得に失敗しました',
      });
    }
  });

  // 10. Jable.tv
  app.get('/api/sites/jable/list', async (req: Request, res: Response) => {
    try {
      const q = String(req.query.q ?? '').trim();
      const page = Math.max(1, Number.parseInt(String(req.query.page ?? '1'), 10) || 1);

      let targetUrl =
        page > 1
          ? `https://jable.tv/latest-updates/${page}/?lang=jp`
          : 'https://jable.tv/latest-updates/?lang=jp';
      if (q) {
        targetUrl =
          page > 1
            ? `https://jable.tv/search/${encodeURIComponent(q)}/${page}/?lang=jp`
            : `https://jable.tv/search/${encodeURIComponent(q)}/?lang=jp`;
      }

      const opts = readFetcherOptions(req);
      const hasSolver = Boolean(opts.flareSolverrUrl?.trim() || process.env.FLARESOLVERR_URL?.trim());
      if (hasSolver) {
        const result = await fetchTargetPage(targetUrl, {
          ...opts,
          allowedHosts: ['jable.tv', 'www.jable.tv'],
        });
        if (result.ok) {
          const parsed = parseJableListFromHtml(result.html, page);
          const videosWithB64 = await attachBase64Thumbnails(parsed.videos, 8, 'https://jable.tv/');
          res.json({
            ok: true,
            viaFlareSolverr: true,
            videos: videosWithB64,
            pagination: parsed.pagination,
          });
          return;
        }
      }

      const rssRes = await bridgeFetchBinary('https://jable.tv/rss/', {
        'User-Agent': opts.userAgent?.trim() || DEFAULT_USER_AGENT,
        Accept: 'application/rss+xml,application/xml,text/xml,*/*',
      });
      if (rssRes.ok) {
        const parsedRss = parseJableRssFromXml(rssRes.buffer.toString('utf8'), page);
        const filtered = q
          ? parsedRss.videos.filter(
              (v) =>
                v.title.toLowerCase().includes(q.toLowerCase()) ||
                v.code.toLowerCase().includes(q.toLowerCase()),
            )
          : parsedRss.videos;
        const videosWithB64 = await attachBase64Thumbnails(filtered, 8, 'https://jable.tv/');
        res.json({
          ok: true,
          viaFlareSolverr: false,
          viaRssFallback: true,
          videos: videosWithB64,
          pagination: parsedRss.pagination,
        });
        return;
      }

      res.status(200).json({
        ok: false,
        cloudflareBlocked: true,
        error: 'jable.tv の取得に失敗しました',
        targetUrl,
      });
    } catch (err) {
      res.status(400).json({
        ok: false,
        error: err instanceof Error ? err.message : 'Jable.tv の取得に失敗しました',
      });
    }
  });

  // 11. jp.xsz-av.com
  app.get('/api/sites/xszav/list', async (req: Request, res: Response) => {
    try {
      const q = String(req.query.q ?? '').trim();
      const page = Math.max(1, Number.parseInt(String(req.query.page ?? '1'), 10) || 1);

      let targetUrl =
        page > 1 ? `https://jp.xsz-av.com/page/${page}/` : 'https://jp.xsz-av.com/';
      if (q) {
        const u = new URL(
          page > 1 ? `https://jp.xsz-av.com/page/${page}/` : 'https://jp.xsz-av.com/',
        );
        u.searchParams.set('s', q);
        targetUrl = u.toString();
      }

      const opts = readFetcherOptions(req);
      const directRes = await fetchTargetPage(targetUrl, {
        ...opts,
        allowedHosts: ['jp.xsz-av.com', 'xsz-av.com', 'www.xsz-av.com'],
      });

      if (directRes.ok) {
        const parsed = parseXszavListFromHtml(directRes.html, page);
        if (parsed.videos.length > 0) {
          const videosWithB64 = await attachBase64Thumbnails(
            parsed.videos,
            8,
            'https://jp.xsz-av.com/',
          );
          res.json({
            ok: true,
            viaFlareSolverr: directRes.viaFlareSolverr,
            videos: videosWithB64,
            pagination: parsed.pagination,
          });
          return;
        }
      }

      const fallbackUrl = q
        ? `https://123av.com/ja/search?keyword=${encodeURIComponent(q)}${page > 1 ? `&page=${page}` : ''}`
        : `https://123av.com/ja/uncensored${page > 1 ? `?page=${page}` : ''}`;
      const avRes = await fetchTargetPage(fallbackUrl, {
        ...opts,
        allowedHosts: ['123av.com', 'www.123av.com'],
      });
      if (avRes.ok) {
        const parsedAv = parse123avListFromHtml(avRes.html, page);
        const videosWithB64 = await attachBase64Thumbnails(
          parsedAv.videos,
          8,
          'https://123av.com/',
        );
        res.json({
          ok: true,
          viaFallback: true,
          videos: videosWithB64,
          pagination: parsedAv.pagination,
        });
        return;
      }

      res.status(200).json({
        ok: false,
        cloudflareBlocked: directRes.cloudflareBlocked,
        error: directRes.error || 'jp.xsz-av.com の取得に失敗しました',
        targetUrl,
      });
    } catch (err) {
      res.status(400).json({
        ok: false,
        error: err instanceof Error ? err.message : 'XSZ-AV の取得に失敗しました',
      });
    }
  });

  // 12. 虹画像 (https://niji-gazo.com/)
  app.get('/api/sites/nijigazo/list', async (req: Request, res: Response) => {
    try {
      const q = String(req.query.q ?? '').trim();
      const page = Math.max(1, Number.parseInt(String(req.query.page ?? '1'), 10) || 1);

      let targetUrl =
        page > 1 ? `https://niji-gazo.com/page/${page}/` : 'https://niji-gazo.com/';
      if (q) {
        const u = new URL(
          page > 1 ? `https://niji-gazo.com/page/${page}/` : 'https://niji-gazo.com/',
        );
        u.searchParams.set('s', q);
        targetUrl = u.toString();
      }

      const opts = readFetcherOptions(req);
      const result = await fetchTargetPage(targetUrl, {
        ...opts,
        allowedHosts: ['niji-gazo.com', 'www.niji-gazo.com'],
      });

      if (result.ok) {
        const parsed = parseNijigazoListFromHtml(result.html, page);
        const itemsWithB64 = await attachBase64Thumbnails(
          parsed.items,
          8,
          'https://niji-gazo.com/',
        );
        res.json({
          ok: true,
          viaFlareSolverr: result.viaFlareSolverr,
          items: itemsWithB64,
          pagination: parsed.pagination,
        });
        return;
      }

      res.status(200).json({
        ok: false,
        cloudflareBlocked: result.cloudflareBlocked,
        error: result.error,
        targetUrl,
      });
    } catch (err) {
      res.status(400).json({
        ok: false,
        error: err instanceof Error ? err.message : '虹画像の取得に失敗しました',
      });
    }
  });

  app.get('/api/sites/nijigazo/detail', async (req: Request, res: Response) => {
    try {
      const rawUrl = String(req.query.url ?? '').trim();
      if (!rawUrl) {
        res.status(400).json({ ok: false, error: '記事 URL を指定してください' });
        return;
      }
      const validated = await validateExternalUrl(rawUrl, {
        allowedHosts: ['niji-gazo.com', 'www.niji-gazo.com'],
        requireHttps: true,
      });
      const opts = readFetcherOptions(req);
      const result = await fetchTargetPage(validated.toString(), {
        ...opts,
        allowedHosts: ['niji-gazo.com', 'www.niji-gazo.com'],
      });

      if (!result.ok) {
        res.status(200).json({
          ok: false,
          cloudflareBlocked: result.cloudflareBlocked,
          error: result.error,
          targetUrl: validated.toString(),
        });
        return;
      }

      const detail = parseNijigazoDetailFromHtml(result.html, result.finalUrl);
      if (detail.video.poster) {
        const posterB64 = await fetchImageAsBase64(detail.video.poster, 'https://niji-gazo.com/');
        if (posterB64) detail.video.poster = posterB64;
      }
      const initialImages = await fetchImagesAsBase64Batch(
        detail.manga.pageUrls.slice(0, 18),
        'https://niji-gazo.com/',
        8,
      );

      res.json({
        ok: true,
        mode: detail.mode,
        video: detail.video,
        manga: {
          ...detail.manga,
          referer: 'https://niji-gazo.com/',
          initialImages,
        },
      });
    } catch (err) {
      res.status(400).json({
        ok: false,
        error: err instanceof Error ? err.message : '虹画像ページの解析に失敗しました',
      });
    }
  });

  // 13. エチケン (https://www.h-ken.net/txt/)
  app.get('/api/sites/hken/list', async (req: Request, res: Response) => {
    try {
      const mode = String(req.query.mode ?? 'new').trim();
      const q = String(req.query.q ?? '').trim();
      const page = Math.max(1, Number.parseInt(String(req.query.page ?? '1'), 10) || 1);
      const opts = readFetcherOptions(req);

      let result;
      if (q) {
        const form = new URLSearchParams({
          searchTitle: q,
          searchStart: String(page),
          searchMatchTitle: 'and',
        });
        result = await fetchHkenPage('https://www.h-ken.net/txt/search/', {
          ...opts,
          method: 'POST',
          body: form.toString(),
        });
      } else {
        let targetUrl = 'https://www.h-ken.net/txt/';
        if (mode === 'ranking') targetUrl = 'https://www.h-ken.net/txt/ranking/';
        else if (mode === 'yesterday') targetUrl = 'https://www.h-ken.net/txt/ranking/score/yesterday/';
        result = await fetchHkenPage(targetUrl, opts);
      }

      if (!result.ok) {
        res.status(200).json({
          ok: false,
          error: result.error || 'エチケンの取得に失敗しました',
          targetUrl: result.finalUrl,
        });
        return;
      }

      const parsed = parseHkenListFromHtml(result.html, page);
      for (const item of parsed.items) {
        if (item.thumbnail) {
          const b64 = await fetchImageAsBase64(item.thumbnail, 'https://www.h-ken.net/');
          if (b64) item.thumbnail = b64;
        }
      }
      res.json({
        ok: true,
        items: parsed.items,
        pagination: parsed.pagination,
      });
    } catch (err) {
      res.status(400).json({
        ok: false,
        error: err instanceof Error ? err.message : 'エチケンの取得に失敗しました',
      });
    }
  });

  app.get('/api/sites/hken/detail', async (req: Request, res: Response) => {
    try {
      const rawUrl = String(req.query.url ?? '').trim();
      const rawId = String(req.query.id ?? '').trim();
      const target =
        rawUrl ||
        (/^\d+$/.test(rawId) ? `https://www.h-ken.net/txt/contents/${rawId}/` : '');
      if (!target) {
        res.status(400).json({ ok: false, error: '作品 URL または ID を指定してください' });
        return;
      }

      const validated = await validateExternalUrl(target, {
        allowedHosts: ['www.h-ken.net', 'h-ken.net'],
        requireHttps: true,
      });
      const opts = readFetcherOptions(req);
      const firstPage = await fetchHkenPage(validated.toString(), opts);
      if (!firstPage.ok) {
        res.status(200).json({
          ok: false,
          error: firstPage.error || '小説ページの取得に失敗しました',
          targetUrl: validated.toString(),
        });
        return;
      }

      const parsed = parseHkenDetailPageFromHtml(firstPage.html, firstPage.finalUrl);
      const allBlocks = [...parsed.blocks];
      const maxPagesToFetch = Math.min(parsed.maxPage, 8);
      for (let p = 2; p <= maxPagesToFetch; p++) {
        const nextUrl = `https://www.h-ken.net/txt/contents/${parsed.id}/page_${p}/`;
        const nextPage = await fetchHkenPage(nextUrl, opts);
        if (!nextPage.ok) break;
        const nextParsed = parseHkenDetailPageFromHtml(nextPage.html, nextUrl);
        allBlocks.push(...nextParsed.blocks);
      }

      const imgUrls = allBlocks
        .filter((b) => b.type === 'image' && b.url)
        .map((b) => b.url!);
      if (imgUrls.length > 0) {
        const b64List = await fetchImagesAsBase64Batch(imgUrls, 'https://www.h-ken.net/', 6);
        const map = new Map(b64List.map((r) => [r.url, r.base64]));
        for (const blk of allBlocks) {
          if (blk.type === 'image' && blk.url) {
            const b64 = map.get(blk.url);
            if (b64) blk.base64 = b64;
          }
        }
      }

      res.json({
        ok: true,
        novel: {
          id: parsed.id,
          site: 'hken' as const,
          title: parsed.title,
          author: parsed.author,
          category: parsed.category,
          url: parsed.url,
          tags: parsed.tags,
          blocks: allBlocks,
        },
      });
    } catch (err) {
      res.status(400).json({
        ok: false,
        error: err instanceof Error ? err.message : 'エチケン作品の解析に失敗しました',
      });
    }
  });

  // 14. みんなのエッチ体験 (https://min-h.com/)
  app.get('/api/sites/minh/list', async (req: Request, res: Response) => {
    try {
      const category = String(req.query.category ?? '').trim();
      const q = String(req.query.q ?? '').trim();
      const page = Math.max(1, Number.parseInt(String(req.query.page ?? '1'), 10) || 1);

      let targetUrl = page > 1 ? `https://min-h.com/page/${page}/` : 'https://min-h.com/';
      if (q) {
        const u = new URL(page > 1 ? `https://min-h.com/page/${page}/` : 'https://min-h.com/');
        u.searchParams.set('s', q);
        targetUrl = u.toString();
      } else if (category && /^[a-zA-Z0-9_/-]{1,80}$/.test(category)) {
        const cleanCat = category.replace(/^\/+|\/+$/g, '');
        targetUrl =
          page > 1
            ? `https://min-h.com/category/${cleanCat}/page/${page}/`
            : `https://min-h.com/category/${cleanCat}/`;
      }

      const opts = readFetcherOptions(req);
      const result = await fetchTargetPage(targetUrl, {
        ...opts,
        allowedHosts: ['min-h.com', 'www.min-h.com'],
      });

      if (!result.ok) {
        res.status(200).json({
          ok: false,
          cloudflareBlocked: result.cloudflareBlocked,
          error: result.error,
          targetUrl,
        });
        return;
      }

      const parsed = parseMinhListFromHtml(result.html, page);
      for (const item of parsed.items) {
        if (item.thumbnail) {
          const b64 = await fetchImageAsBase64(item.thumbnail, 'https://min-h.com/');
          if (b64) item.thumbnail = b64;
        }
      }

      res.json({
        ok: true,
        items: parsed.items,
        pagination: parsed.pagination,
      });
    } catch (err) {
      res.status(400).json({
        ok: false,
        error: err instanceof Error ? err.message : 'min-h.com の取得に失敗しました',
      });
    }
  });

  app.get('/api/sites/minh/detail', async (req: Request, res: Response) => {
    try {
      const rawUrl = String(req.query.url ?? '').trim();
      if (!rawUrl) {
        res.status(400).json({ ok: false, error: '記事 URL を指定してください' });
        return;
      }
      const validated = await validateExternalUrl(rawUrl, {
        allowedHosts: ['min-h.com', 'www.min-h.com'],
        requireHttps: true,
      });

      const opts = readFetcherOptions(req);
      const result = await fetchTargetPage(validated.toString(), {
        ...opts,
        allowedHosts: ['min-h.com', 'www.min-h.com'],
      });

      if (!result.ok) {
        res.status(200).json({
          ok: false,
          cloudflareBlocked: result.cloudflareBlocked,
          error: result.error,
          targetUrl: validated.toString(),
        });
        return;
      }

      const detail = parseMinhDetailFromHtml(result.html, result.finalUrl);
      const imgUrls = detail.blocks
        .filter((b) => b.type === 'image' && b.url)
        .map((b) => b.url!);
      if (imgUrls.length > 0) {
        const b64List = await fetchImagesAsBase64Batch(imgUrls, 'https://min-h.com/', 6);
        const map = new Map(b64List.map((r) => [r.url, r.base64]));
        for (const blk of detail.blocks) {
          if (blk.type === 'image' && blk.url) {
            const b64 = map.get(blk.url);
            if (b64) blk.base64 = b64;
          }
        }
      }

      res.json({
        ok: true,
        novel: detail,
      });
    } catch (err) {
      res.status(400).json({
        ok: false,
        error: err instanceof Error ? err.message : '記事の解析に失敗しました',
      });
    }
  });

  // Batch Base64 converter for remaining manga pages
  app.post('/api/manga/pages', async (req: Request, res: Response) => {
    try {
      const body = (req.body ?? {}) as { urls?: unknown; referer?: unknown };
      const rawUrls = Array.isArray(body.urls) ? body.urls : [];
      let referer = 'https://momon-ga.com/';
      if (typeof body.referer === 'string' && body.referer.trim()) {
        const validRef = await validateExternalUrl(body.referer.trim(), { requireHttps: true });
        referer = `${validRef.origin}/`;
      }

      const safeUrls: string[] = [];
      for (const item of rawUrls.slice(0, 20)) {
        if (typeof item !== 'string' || !item.trim()) continue;
        const validated = await validateExternalUrl(item.trim(), { requireHttps: true });
        safeUrls.push(validated.toString());
      }

      const images = await fetchImagesAsBase64Batch(safeUrls, referer, 8);
      res.json({ ok: true, images });
    } catch (err) {
      res.status(400).json({
        ok: false,
        error: err instanceof Error ? err.message : '漫画画像のBase64変換に失敗しました',
      });
    }
  });

  app.get('/api/video', async (req: Request, res: Response) => {
    try {
      const site = String(req.query.site ?? '').trim().toLowerCase();
      const rawSlug = String(req.query.slug ?? '').trim();
      const rawUrl = String(req.query.url ?? '').trim();

      let targetUrl = '';
      if (rawUrl) {
        const validated = await validateExternalUrl(rawUrl, {
          requireHttps: true,
        });
        targetUrl = validated.toString();
      } else if (rawSlug) {
        const slug = sanitizeSlug(rawSlug);
        if (site === 'missav') {
          targetUrl = `https://missav.ws/ja/${encodeURIComponent(slug)}`;
        } else if (site === 'jable') {
          targetUrl = `https://jable.tv/videos/${encodeURIComponent(slug)}/`;
        } else if (site === 'xvideos') {
          targetUrl = `https://www.xvideos.com/video.${encodeURIComponent(slug)}/video`;
        } else if (site === 'twrank') {
          targetUrl = `https://twrank.net/videos/${encodeURIComponent(slug)}`;
        } else if (site === 'pornhub') {
          targetUrl = `https://jp.pornhub.com/view_video.php?viewkey=${encodeURIComponent(slug)}`;
        } else {
          targetUrl = `https://njavtv.com/ja/${encodeURIComponent(slug)}`;
        }
      } else {
        res.status(400).json({ ok: false, error: 'slug または url を指定してください' });
        return;
      }

      const cachedTwrank = twrankVideoCache.get(targetUrl);
      if (cachedTwrank && cachedTwrank.expiresAt > Date.now()) {
        res.json({
          ok: true,
          viaFlareSolverr: false,
          video: cachedTwrank.detail,
        });
        return;
      }

      const opts = readFetcherOptions(req);
      const hasSolver = Boolean(opts.flareSolverrUrl?.trim() || process.env.FLARESOLVERR_URL?.trim());
      const isMissavTarget = site === 'missav' || targetUrl.includes('missav.');
      const isNjavTarget = site === 'njavtv' || targetUrl.includes('njavtv.');
      const isJableTarget = site === 'jable' || targetUrl.includes('jable.tv');
      const isXszavTarget = site === 'xszav' || targetUrl.includes('xsz-av.com');

      const result =
        (isMissavTarget || isJableTarget) && !hasSolver
          ? {
              ok: false,
              status: 403,
              html: '',
              finalUrl: targetUrl,
              cloudflareBlocked: true,
              viaFlareSolverr: false,
              error: `${new URL(targetUrl).hostname} blocked`,
            }
          : await fetchTargetPage(targetUrl, opts);

      if (!result.ok) {
        if (isMissavTarget || isNjavTarget || isJableTarget || isXszavTarget) {
          const slugCandidate = rawSlug || targetUrl.split('/').filter(Boolean).pop() || '';
          const code = extractVideoCode(slugCandidate);

          const njavMirrorUrl = `https://njavtv.com/ja/${encodeURIComponent(code.toLowerCase())}`;
          const [meta, avRes, njavMirrorRes, javggRes] = await Promise.all([
            lookupMissavMetaViaRecombee(slugCandidate),
            resolveStreamsVia123av(slugCandidate, bridgeFetchText),
            isMissavTarget ? fetchTargetPage(njavMirrorUrl, opts) : Promise.resolve(null),
            resolveStreamsViaJavgg(slugCandidate, bridgeFetchText),
          ]);

          const mergedStreams: ExtractedStream[] = [];
          for (const s of avRes.streams) {
            if (!mergedStreams.some((existing) => existing.url === s.url)) {
              mergedStreams.push(s);
            }
          }
          let mirrorDetail: ExtractedVideoDetail | null = null;
          if (njavMirrorRes && njavMirrorRes.ok) {
            mirrorDetail = extractStreamsFromHtml(njavMirrorRes.html, njavMirrorRes.finalUrl);
            for (const s of mirrorDetail.streams) {
              if (!mergedStreams.some((existing) => existing.url === s.url)) {
                mergedStreams.push(s);
              }
            }
          }
          for (const s of javggRes.streams) {
            if (!mergedStreams.some((existing) => existing.url === s.url)) {
              mergedStreams.push(s);
            }
          }

          if (mergedStreams.length > 0) {
            const avDetail = avRes.detailFrom123av;
            let poster =
              meta?.poster ||
              avDetail.poster ||
              mirrorDetail?.poster ||
              javggRes.detailFromJavgg.poster ||
              '';
            if (poster) {
              const posterRef = poster.includes('123av.')
                ? 'https://123av.com/'
                : 'https://missav.ws/';
              const posterB64 = await fetchImageAsBase64(poster, posterRef);
              if (posterB64) poster = posterB64;
            }
            res.json({
              ok: true,
              viaFlareSolverr: false,
              viaFallback: true,
              video: {
                slug: slugCandidate || code.toLowerCase(),
                code,
                title:
                  meta?.title ||
                  avDetail.title ||
                  mirrorDetail?.title ||
                  javggRes.detailFromJavgg.title ||
                  code,
                poster,
                duration: meta?.duration || avDetail.duration || mirrorDetail?.duration || '',
                releaseDate:
                  meta?.releaseDate || avDetail.releaseDate || mirrorDetail?.releaseDate || '',
                actresses:
                  (meta?.actresses?.length
                    ? meta.actresses
                    : avDetail.actresses?.length
                      ? avDetail.actresses
                      : mirrorDetail?.actresses) ?? [],
                genres:
                  (meta?.genres?.length
                    ? meta.genres
                    : avDetail.genres?.length
                      ? avDetail.genres
                      : mirrorDetail?.genres?.length
                        ? mirrorDetail.genres
                        : javggRes.detailFromJavgg.genres) ?? [],
                maker: meta?.maker || avDetail.maker || mirrorDetail?.maker || '',
                description: avDetail.description || mirrorDetail?.description || '',
                sourceUrl: targetUrl,
                streams: mergedStreams,
              },
            });
            return;
          }
        }

        const isTwrank503 = targetUrl.includes('twrank.net') && result.status === 503;
        res.status(200).json({
          ok: false,
          cloudflareBlocked: result.cloudflareBlocked,
          error: isTwrank503
            ? 'twrank.net 側が一時的なアクセス制限 (HTTP 503) を返しています。10秒ほどおいて再度お試しください。'
            : result.error,
          targetUrl,
        });
        return;
      }

      const finalHost = new URL(result.finalUrl).hostname.toLowerCase();
      let detail;
      let imgReferer = 'https://njavtv.com/';
      if (finalHost.includes('123av.')) {
        detail = await parse123avDetailFromHtml(result.html, result.finalUrl, bridgeFetchText);
        imgReferer = 'https://123av.com/';
      } else if (finalHost.includes('xvideos.com')) {
        detail = parseXvideosDetailFromHtml(result.html, result.finalUrl);
        imgReferer = 'https://www.xvideos.com/';
      } else if (finalHost.includes('jable.tv')) {
        detail = parseJableDetailFromHtml(result.html, result.finalUrl);
        imgReferer = 'https://jable.tv/';
      } else if (finalHost.includes('xsz-av.com')) {
        detail = parseXszavDetailFromHtml(result.html, result.finalUrl);
        imgReferer = 'https://jp.xsz-av.com/';
      } else if (finalHost.includes('niji-gazo.com')) {
        detail = parseNijigazoDetailFromHtml(result.html, result.finalUrl).video;
        imgReferer = 'https://niji-gazo.com/';
      } else if (finalHost.includes('twrank.net')) {
        detail = parseTwrankDetailFromHtml(result.html, result.finalUrl);
        imgReferer = 'https://twrank.net/';
        if (detail.streams.length > 0) {
          twrankVideoCache.set(targetUrl, {
            detail,
            expiresAt: Date.now() + 5 * 60 * 1000,
          });
        }
      } else if (finalHost.includes('pornhub.com')) {
        detail = await resolvePornhubDetailWithFallback(
          targetUrl,
          result.html,
          result.finalUrl,
          opts,
        );
        imgReferer = 'https://jp.pornhub.com/';
      } else {
        detail = extractStreamsFromHtml(result.html, result.finalUrl);
        if (finalHost.includes('missav')) imgReferer = 'https://missav.ws/';
      }

      if (detail.poster) {
        const posterB64 = await fetchImageAsBase64(detail.poster, imgReferer);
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

  // HLS (.m3u8 & segment) CORS + Referer Proxy via Python bridge
  app.get('/api/hls-proxy', async (req: Request, res: Response) => {
    try {
      const targetRaw = String(req.query.url ?? '').trim();
      const refRaw = String(req.query.ref ?? '').trim();
      if (!targetRaw) {
        res.status(400).send('Missing url parameter');
        return;
      }

      const validatedRef = refRaw
        ? (await validateExternalUrl(refRaw)).origin + '/'
        : undefined;
      const ua = req.header('x-custom-ua') || DEFAULT_USER_AGENT;
      const reqHeaders: Record<string, string> = {
        'User-Agent': ua,
        Accept: '*/*',
      };
      applyStreamHostHeaders(reqHeaders, targetRaw, validatedRef);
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
      res.setHeader(
        'Access-Control-Expose-Headers',
        'Content-Length, Content-Type, Content-Range',
      );

      if (looksLikeM3u8) {
        const text = upstream.buffer.toString('utf8');
        if (text.length > 5 * 1024 * 1024) {
          res.status(413).send('Playlist too large');
          return;
        }
        const rewritten = rewriteM3u8Manifest(text, upstream.finalUrl, validatedRef);
        res.setHeader('Content-Type', 'application/vnd.apple.mpegurl; charset=utf-8');
        res.setHeader('Cache-Control', 'no-cache');
        res.send(rewritten);
        return;
      }

      const strippedPng = stripDisguisedPngHeader(upstream.buffer);
      const buffer = strippedPng.buffer;
      if (
        strippedPng.stripped ||
        ((lowerUrl.includes('.jpeg') ||
          lowerUrl.includes('.jpg') ||
          lowerUrl.includes('.png') ||
          contentType.startsWith('image/')) &&
          buffer.length > 0 &&
          buffer[0] === 0x47)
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
      const refRaw = String(req.query.ref ?? '').trim();
      if (!targetRaw) {
        res.status(400).json({ ok: false, error: 'URLが指定されていません' });
        return;
      }

      const validated = await validateExternalUrl(targetRaw);
      const validatedRef = refRaw
        ? (await validateExternalUrl(refRaw)).origin + '/'
        : undefined;
      const ua = req.header('x-custom-ua') || DEFAULT_USER_AGENT;
      const variantHeaders: Record<string, string> = { 'User-Agent': ua };
      applyStreamHostHeaders(variantHeaders, validated.toString(), validatedRef);
      const upstream = await bridgeFetchBinary(validated.toString(), variantHeaders, {
        timeoutSec: 12,
        maxBytes: 2 * 1024 * 1024,
      });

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

  // Pure-JS Streaming HLS -> MP4 / TS download
  app.get('/api/download', async (req: Request, res: Response) => {
    let aborted = false;
    res.on('close', () => {
      aborted = true;
    });

    try {
      const targetRaw = String(req.query.url ?? '').trim();
      const refRaw = String(req.query.ref ?? '').trim();
      const formatParam = String(req.query.format ?? 'mp4').toLowerCase();
      const format: 'mp4' | 'ts' = formatParam === 'ts' ? 'ts' : 'mp4';
      const rawName = String(req.query.filename ?? 'video');

      if (!targetRaw) {
        res.status(400).send('Missing url parameter');
        return;
      }

      const validatedRef = refRaw
        ? (await validateExternalUrl(refRaw)).origin + '/'
        : undefined;
      const names = sanitizeDownloadFilename(rawName, format);
      const ua = req.header('x-custom-ua') || DEFAULT_USER_AGENT;

      res.setHeader('Content-Type', format === 'ts' ? 'video/mp2t' : 'video/mp4');
      res.setHeader(
        'Content-Disposition',
        `attachment; filename="${names.ascii}"; filename*=UTF-8''${encodeURIComponent(names.utf8)}`,
      );
      res.setHeader('Cache-Control', 'no-store');

      await streamHlsDownload({
        m3u8Url: targetRaw,
        explicitReferer: validatedRef,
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
        site?: unknown;
        pageUrl?: unknown;
        title?: unknown;
        code?: unknown;
        qualityLabel?: unknown;
        filenameBase?: unknown;
      };

      const rawSite = typeof body.site === 'string' ? body.site.trim() : undefined;
      const site = rawSite === 'missav' || rawSite === 'njavtv' ? rawSite : undefined;

      const result = await createDownloadJob({
        m3u8Url: typeof body.m3u8Url === 'string' ? body.m3u8Url : undefined,
        slug: typeof body.slug === 'string' ? body.slug : undefined,
        site,
        pageUrl: typeof body.pageUrl === 'string' ? body.pageUrl : undefined,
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
    if (totalSize <= 0) {
      res.status(404).send('Download file is empty');
      return;
    }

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
          end =
            endStr !== ''
              ? Math.min(Number.parseInt(endStr, 10), totalSize - 1)
              : totalSize - 1;
        } else if (endStr !== '') {
          const suffix = Number.parseInt(endStr, 10);
          start = Math.max(0, totalSize - suffix);
          end = totalSize - 1;
        }
        if (
          !Number.isFinite(start) ||
          !Number.isFinite(end) ||
          start < 0 ||
          start >= totalSize ||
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

      let referer = 'https://njavtv.com/';
      try {
        const h = new URL(targetRaw).hostname.toLowerCase();
        if (h.includes('momon-ga')) referer = 'https://momon-ga.com/';
        else if (h.includes('gold-usergeneratedcontent.net') || h.includes('hitomi.la'))
          referer = 'https://hitomi.la/';
        else if (h.includes('pashalism')) referer = 'https://pashalism.com/';
        else if (h.includes('eropuru')) referer = 'https://www.eropuru.com/';
        else if (h.includes('nukibooks')) referer = 'https://nukibooks.com/';
        else if (h.includes('xvideos')) referer = 'https://www.xvideos.com/';
        else if (h.includes('jable')) referer = 'https://jable.tv/';
        else if (h.includes('xsz-av')) referer = 'https://jp.xsz-av.com/';
        else if (h.includes('niji-gazo')) referer = 'https://niji-gazo.com/';
        else if (h.includes('h-ken.net')) referer = 'https://www.h-ken.net/';
        else if (h.includes('min-h.com')) referer = 'https://min-h.com/';
        else if (h.includes('phncdn') || h.includes('pornhub'))
          referer = 'https://jp.pornhub.com/';
        else if (h.includes('twimg') || h.includes('twrank')) referer = 'https://twrank.net/';
        else if (h.includes('missav')) referer = 'https://missav.ws/';
      } catch {
        // default referer
      }

      const upstream = await bridgeFetchBinary(
        targetRaw,
        {
          'User-Agent': DEFAULT_USER_AGENT,
          Referer: referer,
          Accept: 'image/avif,image/webp,image/apng,image/*,*/*;q=0.8',
        },
        { timeoutSec: 12, maxBytes: 8 * 1024 * 1024 },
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

  return app;
}
