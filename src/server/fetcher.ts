import { spawn } from 'node:child_process';
import type { ChildProcess } from 'node:child_process';
import crypto from 'node:crypto';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { validateExternalUrl } from './security.ts';

export const DEFAULT_USER_AGENT =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const BRIDGE_SCRIPT = path.resolve(__dirname, 'http_bridge.py');
const SAFE_IMAGE_MIME = /^image\/(jpeg|jpg|png|webp|gif|avif)$/i;

export interface FetchPageOptions {
  flareSolverrUrl?: string;
  cookie?: string;
  userAgent?: string;
}

export interface FetchPageResult {
  ok: boolean;
  status: number;
  html: string;
  finalUrl: string;
  cloudflareBlocked: boolean;
  viaFlareSolverr: boolean;
  error?: string;
}

export interface BridgeBinaryResult {
  ok: boolean;
  status: number;
  finalUrl: string;
  contentType: string;
  contentRange?: string;
  acceptRanges?: string;
  cfMitigated: string;
  buffer: Buffer;
  error?: string;
}

interface BridgeDaemonState {
  child: ChildProcess;
  port: number;
  token: string;
}

let activeDaemon: BridgeDaemonState | null = null;
let startingDaemonPromise: Promise<BridgeDaemonState> | null = null;

function ensureBridgeDaemon(): Promise<BridgeDaemonState> {
  if (activeDaemon && activeDaemon.child.exitCode === null && !activeDaemon.child.killed) {
    return Promise.resolve(activeDaemon);
  }

  if (startingDaemonPromise) {
    return startingDaemonPromise;
  }

  startingDaemonPromise = new Promise<BridgeDaemonState>((resolve, reject) => {
    const token = crypto.randomBytes(32).toString('hex');
    const child = spawn('python3', [BRIDGE_SCRIPT, '--daemon'], {
      shell: false,
      stdio: ['pipe', 'pipe', 'pipe'],
    });

    let resolved = false;
    let stdoutBuf = '';
    let stderrBuf = '';

    const cleanup = () => {
      if (activeDaemon?.child === child) {
        activeDaemon = null;
      }
      startingDaemonPromise = null;
    };

    child.stdout.on('data', (chunk: Buffer) => {
      if (resolved) return;
      stdoutBuf += chunk.toString('utf8');
      const nlIdx = stdoutBuf.indexOf('\n');
      if (nlIdx !== -1) {
        try {
          const line = stdoutBuf.slice(0, nlIdx).trim();
          const info = JSON.parse(line) as { port?: number };
          if (!info.port) {
            throw new Error('Bridge port missing');
          }
          resolved = true;
          activeDaemon = { child, port: info.port, token };
          startingDaemonPromise = null;
          resolve(activeDaemon);
        } catch (err) {
          resolved = true;
          cleanup();
          child.kill('SIGTERM');
          reject(err);
        }
      }
    });

    child.stderr.on('data', (chunk: Buffer) => {
      if (stderrBuf.length < 2048) {
        stderrBuf += chunk.toString('utf8');
      }
    });

    child.on('error', (err) => {
      cleanup();
      if (!resolved) {
        resolved = true;
        reject(err);
      }
    });

    child.on('exit', () => {
      cleanup();
      if (!resolved) {
        resolved = true;
        reject(new Error(stderrBuf || 'Python bridge exited unexpectedly'));
      }
    });

    child.stdin.write(JSON.stringify({ token }) + '\n');
  });

  return startingDaemonPromise;
}

async function callPythonBridge(payload: {
  url: string;
  headers: Record<string, string>;
  timeout?: number;
  maxBytes?: number;
}): Promise<BridgeBinaryResult> {
  try {
    const daemon = await ensureBridgeDaemon();
    const res = await fetch(`http://127.0.0.1:${daemon.port}/fetch`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Bridge-Token': daemon.token,
      },
      body: JSON.stringify(payload),
      signal: AbortSignal.timeout(((payload.timeout ?? 15) + 5) * 1000),
    });

    const buf = Buffer.from(await res.arrayBuffer());
    return {
      ok: res.headers.get('x-bridge-ok') === '1',
      status: Number.parseInt(res.headers.get('x-upstream-status') ?? String(res.status), 10) || 502,
      finalUrl: res.headers.get('x-upstream-final-url') || payload.url,
      contentType: res.headers.get('x-upstream-content-type') || '',
      contentRange: res.headers.get('x-upstream-content-range') || '',
      acceptRanges: res.headers.get('x-upstream-accept-ranges') || '',
      cfMitigated: res.headers.get('x-upstream-cf-mitigated') || '',
      buffer: buf,
      error: res.headers.get('x-bridge-error') || undefined,
    };
  } catch (err) {
    return {
      ok: false,
      status: 502,
      finalUrl: payload.url,
      contentType: '',
      cfMitigated: '',
      buffer: Buffer.alloc(0),
      error: err instanceof Error ? err.message : 'Bridge communication failed',
    };
  }
}

export async function bridgeFetchBinary(
  targetUrl: string,
  headers: Record<string, string>,
  options: { timeoutSec?: number; maxBytes?: number } = {},
): Promise<BridgeBinaryResult> {
  const validated = await validateExternalUrl(targetUrl);
  return callPythonBridge({
    url: validated.toString(),
    headers,
    timeout: options.timeoutSec ?? 15,
    maxBytes: options.maxBytes ?? 20 * 1024 * 1024,
  });
}

export async function fetchImageAsBase64(imageUrl: string): Promise<string> {
  if (!imageUrl || imageUrl.startsWith('data:image/')) {
    return imageUrl;
  }

  try {
    const res = await bridgeFetchBinary(
      imageUrl,
      {
        'User-Agent': DEFAULT_USER_AGENT,
        Referer: 'https://njavtv.com/',
        Accept: 'image/avif,image/webp,image/apng,image/*,*/*;q=0.8',
      },
      { timeoutSec: 6, maxBytes: 1024 * 1024 },
    );

    if (!res.ok || res.buffer.length === 0) return '';

    const rawMime = res.contentType.split(';')[0].trim().toLowerCase() || 'image/jpeg';
    if (!SAFE_IMAGE_MIME.test(rawMime)) return '';

    return `data:${rawMime};base64,${res.buffer.toString('base64')}`;
  } catch {
    return '';
  }
}

export async function attachBase64Thumbnails<T extends { thumbnail: string }>(
  items: T[],
  concurrency = 8,
): Promise<T[]> {
  const results = items.map((item) => ({ ...item }));
  let cursor = 0;

  const workers = Array.from({ length: Math.min(concurrency, results.length) }, async () => {
    while (cursor < results.length) {
      const idx = cursor++;
      const current = results[idx];
      if (current.thumbnail) {
        const b64 = await fetchImageAsBase64(current.thumbnail);
        if (b64) {
          current.thumbnail = b64;
        }
      }
    }
  });

  await Promise.all(workers);
  return results;
}

function isCloudflareChallenge(
  status: number,
  cfMitigated: string,
  html: string,
): boolean {
  if (cfMitigated === 'challenge') return true;
  if (status === 403 || status === 503) {
    if (
      html.includes('Just a moment...') ||
      html.includes('challenges.cloudflare.com') ||
      html.includes('_cf_chl_opt')
    ) {
      return true;
    }
  }
  return false;
}

export async function fetchTargetPage(
  targetUrl: string,
  options: FetchPageOptions = {},
): Promise<FetchPageResult> {
  const validatedTarget = await validateExternalUrl(targetUrl, {
    allowedHosts: ['njavtv.com', 'www.njavtv.com'],
    requireHttps: true,
  });

  const userAgent = options.userAgent?.trim() || DEFAULT_USER_AGENT;

  let solverEndpoint = '';
  if (options.flareSolverrUrl && options.flareSolverrUrl.trim()) {
    const validatedSolver = await validateExternalUrl(options.flareSolverrUrl.trim());
    solverEndpoint = validatedSolver.toString();
  } else if (process.env.FLARESOLVERR_URL && process.env.FLARESOLVERR_URL.trim()) {
    solverEndpoint = process.env.FLARESOLVERR_URL.trim();
  }

  if (solverEndpoint) {
    try {
      const solverRes = await fetch(solverEndpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          cmd: 'request.get',
          url: validatedTarget.toString(),
          maxTimeout: 35000,
        }),
        signal: AbortSignal.timeout(40000),
      });

      if (solverRes.ok) {
        const data = (await solverRes.json()) as {
          status?: string;
          solution?: {
            url?: string;
            status?: number;
            response?: string;
          };
        };

        if (data.status === 'ok' && data.solution?.response) {
          return {
            ok: true,
            status: data.solution.status ?? 200,
            html: data.solution.response,
            finalUrl: data.solution.url ?? validatedTarget.toString(),
            cloudflareBlocked: false,
            viaFlareSolverr: true,
          };
        }
      }
    } catch (err) {
      return {
        ok: false,
        status: 502,
        html: '',
        finalUrl: validatedTarget.toString(),
        cloudflareBlocked: false,
        viaFlareSolverr: true,
        error: `FlareSolverr接続エラー: ${err instanceof Error ? err.message : '接続できませんでした'}`,
      };
    }
  }

  const headers: Record<string, string> = {
    'User-Agent': userAgent,
  };
  if (options.cookie && options.cookie.trim()) {
    headers.Cookie = options.cookie.trim();
  }

  const res = await callPythonBridge({
    url: validatedTarget.toString(),
    headers,
    timeout: 15,
    maxBytes: 8 * 1024 * 1024,
  });

  const html = res.buffer.toString('utf8');
  const cfBlocked = isCloudflareChallenge(res.status, res.cfMitigated, html);

  if (cfBlocked) {
    return {
      ok: false,
      status: res.status,
      html: '',
      finalUrl: res.finalUrl || validatedTarget.toString(),
      cloudflareBlocked: true,
      viaFlareSolverr: false,
      error:
        'njavtv.com が Cloudflare Managed Challenge (403) を返しました。接続設定から FlareSolverr を指定するか、HTMLソース抽出をご利用ください。',
    };
  }

  if (!res.ok) {
    return {
      ok: false,
      status: res.status,
      html: '',
      finalUrl: res.finalUrl || validatedTarget.toString(),
      cloudflareBlocked: false,
      viaFlareSolverr: false,
      error: res.error
        ? `対象サイト取得エラー: ${res.error}`
        : `対象サイトが HTTP ${res.status} を返しました`,
    };
  }

  return {
    ok: true,
    status: res.status,
    html,
    finalUrl: res.finalUrl || validatedTarget.toString(),
    cloudflareBlocked: false,
    viaFlareSolverr: false,
  };
}
