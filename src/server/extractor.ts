import * as cheerio from 'cheerio';
import { isSafeHttpUrl } from './security.ts';

export interface GenreItem {
  slug: string;
  name: string;
  count?: string;
  url: string;
}

export interface VideoCardItem {
  slug: string;
  code: string;
  title: string;
  thumbnail: string;
  duration: string;
  url: string;
  badge?: string;
}

export interface PaginationInfo {
  currentPage: number;
  hasNext: boolean;
  hasPrev: boolean;
  totalPages?: number;
}

export interface ExtractedStream {
  label: string;
  quality: string;
  url: string;
  type: 'hls' | 'mp4';
  sourceType: 'master' | 'variant' | 'direct';
}

export interface ExtractedVideoDetail {
  slug: string;
  code: string;
  title: string;
  poster: string;
  duration: string;
  releaseDate: string;
  actresses: string[];
  genres: GenreItem[];
  maker: string;
  description: string;
  sourceUrl: string;
  streams: ExtractedStream[];
}

function unescapePackedString(raw: string, quote: string): string {
  let out = '';
  for (let i = 0; i < raw.length; i++) {
    const ch = raw[i];
    if (ch === '\\' && i + 1 < raw.length) {
      const next = raw[i + 1];
      if (next === quote || next === '\\' || next === '/') {
        out += next;
        i++;
        continue;
      }
      if (next === 'n') {
        out += '\n';
        i++;
        continue;
      }
      if (next === 'r') {
        out += '\r';
        i++;
        continue;
      }
      if (next === 't') {
        out += '\t';
        i++;
        continue;
      }
    }
    out += ch;
  }
  return out;
}

/**
 * Pure static Dean Edwards p,a,c,k,e,d decoder (NO eval / Function execution).
 * Supports escaped quotes inside payload and up to 3 nested passes.
 */
export function unpackDeanEdwards(packedCode: string): string[] {
  const allResults: string[] = [];

  const unpackPass = (input: string): string[] => {
    const results: string[] = [];
    const evalPattern =
      /eval\(function\(p,a,c,k,e,d\)\{[\s\S]*?\}\((['"])((?:\\.|(?!\1)[\s\S])*?)\1\s*,\s*(\d+)\s*,\s*(\d+)\s*,\s*(['"])((?:\\.|(?!\5)[\s\S])*?)\5\.split\((['"])\|\7\)/g;

    let match: RegExpExecArray | null;
    while ((match = evalPattern.exec(input)) !== null) {
      try {
        const quote1 = match[1];
        const payloadRaw = match[2];
        const radix = Number.parseInt(match[3], 10);
        const count = Number.parseInt(match[4], 10);
        const quote2 = match[5];
        const dictRaw = match[6];

        if (!Number.isFinite(radix) || !Number.isFinite(count) || radix < 2 || radix > 62) {
          continue;
        }

        const payload = unescapePackedString(payloadRaw, quote1);
        const dict = unescapePackedString(dictRaw, quote2).split('|');

        const encodeRadix = (num: number): string => {
          const prefix = num < radix ? '' : encodeRadix(Math.floor(num / radix));
          const rem = num % radix;
          const char =
            rem > 35 ? String.fromCharCode(rem + 29) : rem.toString(36);
          return prefix + char;
        };

        const tokenMap = new Map<string, string>();
        for (let i = count - 1; i >= 0; i--) {
          const word = dict[i];
          if (word) {
            tokenMap.set(encodeRadix(i), word);
          }
        }

        const unpacked = payload.replace(/\b[0-9a-zA-Z]+\b/g, (token) => {
          return tokenMap.get(token) ?? token;
        });
        results.push(unpacked);
      } catch {
        // Ignore malformed packed block
      }
    }
    return results;
  };

  let frontier = unpackPass(packedCode);
  for (let pass = 0; pass < 3 && frontier.length > 0; pass++) {
    allResults.push(...frontier);
    const nextFrontier: string[] = [];
    for (const block of frontier) {
      if (block.includes('function(p,a,c,k,e,d)')) {
        nextFrontier.push(...unpackPass(block));
      }
    }
    frontier = nextFrontier;
  }

  return allResults;
}

function normalizeUrl(raw: string, baseOrigin = 'https://njavtv.com'): string {
  const trimmed = raw.trim();
  if (!trimmed) return '';
  if (trimmed.startsWith('//')) return `https:${trimmed}`;
  if (trimmed.startsWith('/')) return `${baseOrigin}${trimmed}`;
  return trimmed;
}

function guessQualityLabel(url: string, varName?: string): { label: string; quality: string } {
  const lower = `${varName ?? ''} ${url}`.toLowerCase();
  if (lower.includes('1080') || lower.includes('source1280') || lower.includes('fhd')) {
    return { label: '1080p Full HD', quality: '1080p' };
  }
  if (lower.includes('720') || lower.includes('source842') || lower.includes('hd')) {
    return { label: '720p HD', quality: '720p' };
  }
  if (lower.includes('480') || lower.includes('sd')) {
    return { label: '480p SD', quality: '480p' };
  }
  if (lower.includes('360')) {
    return { label: '360p Low', quality: '360p' };
  }
  if (lower.includes('playlist.m3u8') || lower.includes('master.m3u8')) {
    return { label: '自動 (Master Playlist)', quality: 'auto' };
  }
  return { label: 'HLS Stream', quality: 'auto' };
}

function extractCodeFromSlug(slug: string, title = ''): string {
  const clean = slug.split('/').pop() ?? slug;
  const codeMatch = clean.match(/^([a-zA-Z0-9]+-\d+(?:-[a-zA-Z0-9]+)?)/);
  if (codeMatch) return codeMatch[1].toUpperCase();
  const titleMatch = title.match(/\b([A-Z]{2,8}-\d{2,6})\b/i);
  if (titleMatch) return titleMatch[1].toUpperCase();
  return clean.toUpperCase();
}

export function parseGenresFromHtml(html: string): GenreItem[] {
  const $ = cheerio.load(html);
  const genreMap = new Map<string, GenreItem>();

  $('a[href*="/genres/"]').each((_idx, el) => {
    const href = $(el).attr('href') ?? '';
    const match = href.match(/\/genres\/([^/?#]+)/);
    if (!match) return;

    const slug = decodeURIComponent(match[1]);
    if (!slug || slug === 'genres') return;

    const rawText = $(el).text().replace(/\s+/g, ' ').trim();
    if (!rawText) return;

    // Handle separate count link on njavtv.com: e.g. "294366 ビデオ"
    const countOnlyMatch = rawText.match(/^([\d,]+)\s*(?:ビデオ|videos?|本)?$/i);
    if (countOnlyMatch) {
      const existing = genreMap.get(slug);
      if (existing) {
        existing.count = countOnlyMatch[1];
      }
      return;
    }

    let count: string | undefined;
    let name = rawText;

    const childSpan = $(el).find('span, small, div').last();
    if (childSpan.length > 0) {
      const spanText = childSpan.text().trim();
      if (/^[\d,]+$/.test(spanText)) {
        count = spanText;
        name = rawText.replace(spanText, '').trim();
      }
    }

    if (!count) {
      const trailing = rawText.match(/^(.+?)\s+([\d,]+)$/);
      if (trailing) {
        name = trailing[1].trim();
        count = trailing[2];
      }
    }

    if (!name || name.length > 80) return;

    const existing = genreMap.get(slug);
    if (!existing) {
      genreMap.set(slug, {
        slug,
        name,
        count,
        url: normalizeUrl(href),
      });
    } else if (count && !existing.count) {
      existing.count = count;
    }
  });

  // Prefer genres with video counts first (or sort nicely keeping order)
  return Array.from(genreMap.values());
}

const RESERVED_SLUGS = new Set([
  'genres',
  'search',
  'actresses',
  'makers',
  'labels',
  'series',
  'release',
  'new',
  'popular',
  'today-hot',
  'weekly-hot',
  'monthly-hot',
  'uncensored-leak',
  'fc2',
  'login',
  'register',
  'saved',
  'history',
  'dmca',
  'contact',
  'ja',
  'en',
  'cn',
]);

export function parseVideosFromHtml(html: string, currentPage = 1): {
  videos: VideoCardItem[];
  pagination: PaginationInfo;
} {
  const $ = cheerio.load(html);
  const seenSlugs = new Set<string>();
  const videos: VideoCardItem[] = [];

  // 1. Prefer structured .thumbnail cards (njavtv.com / missav layout)
  $('.thumbnail').each((_idx, el) => {
    const $card = $(el);
    const $primaryLink = $card.find('a[href]').first();
    const href = $primaryLink.attr('href') ?? '';
    const urlMatch = href.match(
      /^(?:https?:\/\/[^/]+)?\/(?:dm\d+\/)?(?:ja|en|cn)?\/?([a-zA-Z0-9][a-zA-Z0-9_-]{2,80})(?:\?.*)?$/,
    );
    if (!urlMatch) return;

    const slug = urlMatch[1];
    if (RESERVED_SLUGS.has(slug.toLowerCase()) || seenSlugs.has(slug)) return;

    const $img = $card.find('img').first();
    const rawThumb =
      $img.attr('data-src') ||
      $img.attr('data-original') ||
      $img.attr('src') ||
      '';
    const thumbnail = normalizeUrl(rawThumb);
    const validThumb = thumbnail && isSafeHttpUrl(thumbnail) ? thumbnail : '';

    let title =
      $card.find('a.text-secondary').first().text().trim() ||
      $img.attr('alt')?.trim() ||
      $primaryLink.attr('title')?.trim() ||
      slug.toUpperCase();
    title = title.replace(/\s+/g, ' ').trim();

    let duration = '';
    const spanTexts = $card
      .find('span')
      .toArray()
      .map((s) => $(s).text().replace(/\s+/g, ' ').trim());

    for (const t of spanTexts) {
      const dm = t.match(/\b(\d{1,2}:\d{2}(?::\d{2})?)\b/);
      if (dm) {
        duration = dm[1];
        break;
      }
    }

    const badge = spanTexts.find((t) =>
      /^(無修正|英語字幕|中文字幕|UNCENSORED|4K|HD)$/i.test(t),
    );

    seenSlugs.add(slug);
    videos.push({
      slug,
      code: extractCodeFromSlug(slug, title),
      title,
      thumbnail: validThumb,
      duration,
      url: normalizeUrl(href),
      badge,
    });
  });

  // 2. Fallback generic scan if no .thumbnail cards matched
  if (videos.length === 0) {
    $('a[href]').each((_idx, el) => {
      const $a = $(el);
      const href = $a.attr('href') ?? '';
      const urlMatch = href.match(
        /^(?:https?:\/\/[^/]+)?\/(?:dm\d+\/)?(?:ja|en|cn)?\/?([a-zA-Z0-9][a-zA-Z0-9_-]{2,80})(?:\?.*)?$/,
      );
      if (!urlMatch) return;

      const slug = urlMatch[1];
      if (RESERVED_SLUGS.has(slug.toLowerCase()) || seenSlugs.has(slug)) return;

      const $img = $a.find('img').first();
      if ($img.length === 0) return;

      const rawThumb =
        $img.attr('data-src') ||
        $img.attr('data-original') ||
        $img.attr('src') ||
        '';
      const thumbnail = normalizeUrl(rawThumb);
      if (!thumbnail || !isSafeHttpUrl(thumbnail)) return;

      seenSlugs.add(slug);
      const $card = $a.parent().parent();
      const title = (
        $img.attr('alt')?.trim() ||
        $card.find('a.text-secondary, h2, h3').first().text().trim() ||
        slug.toUpperCase()
      )
        .replace(/\s+/g, ' ')
        .trim();

      const durMatch = $card.text().match(/\b(\d{1,2}:\d{2}(?::\d{2})?)\b/);

      videos.push({
        slug,
        code: extractCodeFromSlug(slug, title),
        title,
        thumbnail,
        duration: durMatch ? durMatch[1] : '',
        url: normalizeUrl(href),
      });
    });
  }

  let hasNext = false;
  const hasPrev = currentPage > 1;
  let maxPage = currentPage;

  $('a[href*="page="], nav[aria-label*="Pagination"] a, .pagination a').each(
    (_i, el) => {
      const href = $(el).attr('href') ?? '';
      const text = $(el).text().trim();
      const rel = $(el).attr('rel') ?? '';

      const pageMatch = href.match(/[?&]page=(\d+)/);
      if (pageMatch) {
        const p = Number.parseInt(pageMatch[1], 10);
        if (p > maxPage) maxPage = p;
        if (p > currentPage) hasNext = true;
      }
      if (rel === 'next' || text === '›' || text === '»' || text.includes('次')) {
        hasNext = true;
      }
    },
  );

  return {
    videos,
    pagination: {
      currentPage,
      hasNext,
      hasPrev,
      totalPages: maxPage > currentPage ? maxPage : undefined,
    },
  };
}

export function extractStreamsFromHtml(
  html: string,
  sourceUrl = 'https://njavtv.com/',
): ExtractedVideoDetail {
  const $ = cheerio.load(html);
  const unpackedBlocks = unpackDeanEdwards(html);
  const combinedCorpus = [html, ...unpackedBlocks].join('\n');

  const streamMap = new Map<string, ExtractedStream>();

  // 1. Named source variables (e.g. source='https://...m3u8', source1280='...', source842='...')
  const namedVarRegex =
    /\b(source\w*|hls\w*|m3u8\w*|stream\w*|playlist\w*|url\w*)\s*[:=]\s*['"]([^'"]+\.m3u8[^'"]*)['"]/gi;
  let m: RegExpExecArray | null;
  while ((m = namedVarRegex.exec(combinedCorpus)) !== null) {
    const varName = m[1];
    const url = normalizeUrl(m[2].replace(/\\\//g, '/'));
    if (!isSafeHttpUrl(url)) continue;
    const { label, quality } = guessQualityLabel(url, varName);
    if (!streamMap.has(url)) {
      streamMap.set(url, {
        label,
        quality,
        url,
        type: 'hls',
        sourceType:
          url.includes('playlist.m3u8') || url.includes('master')
            ? 'master'
            : 'variant',
      });
    }
  }

  // 2. Any direct .m3u8 URLs in HTML / unpacked scripts
  const rawM3u8Regex = /(https?:\/\/[^\s"'`<>\\]+\.m3u8(?:\?[^\s"'`<>\\]*)?)/gi;
  while ((m = rawM3u8Regex.exec(combinedCorpus)) !== null) {
    const url = m[1].replace(/\\\//g, '/');
    if (!isSafeHttpUrl(url)) continue;
    if (!streamMap.has(url)) {
      const { label, quality } = guessQualityLabel(url);
      streamMap.set(url, {
        label,
        quality,
        url,
        type: 'hls',
        sourceType:
          url.includes('playlist.m3u8') || url.includes('master')
            ? 'master'
            : 'direct',
      });
    }
  }

  // 3. surrit.com / nineyu.com UUID reconstruction if split across unpacked tokens
  const surritUuidRegex =
    /(?:surrit\.com|nineyu\.com)[\/\\'"]+([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})/gi;
  while ((m = surritUuidRegex.exec(combinedCorpus)) !== null) {
    const uuid = m[1];
    const masterUrl = `https://surrit.com/${uuid}/playlist.m3u8`;
    if (!streamMap.has(masterUrl)) {
      streamMap.set(masterUrl, {
        label: '自動 (Master Playlist)',
        quality: 'auto',
        url: masterUrl,
        type: 'hls',
        sourceType: 'master',
      });
    }
  }

  const ogTitle = $('meta[property="og:title"]').attr('content')?.trim() ?? '';
  const h1Title = $('h1').first().text().trim();
  const title = (h1Title || ogTitle || $('title').text().trim() || 'Extracted Stream')
    .replace(/\s*-\s*njavtv.*$/i, '')
    .trim();

  const ogImage = $('meta[property="og:image"]').attr('content')?.trim() ?? '';
  const videoPoster = $('video').attr('poster')?.trim() ?? '';
  const posterCandidate = normalizeUrl(videoPoster || ogImage);
  const poster = isSafeHttpUrl(posterCandidate) ? posterCandidate : '';

  const description = $('meta[name="description"]').attr('content')?.trim() ?? '';

  const canonical =
    $('link[rel="canonical"]').attr('href') ||
    $('meta[property="og:url"]').attr('content') ||
    sourceUrl;
  const slugMatch = canonical.match(/\/(?:dm\d+\/)?(?:ja|en|cn)\/([^/?#]+)/);
  const slug = slugMatch ? slugMatch[1] : 'stream';
  const code = extractCodeFromSlug(slug, title);

  const genres: GenreItem[] = [];
  const actresses: string[] = [];
  let releaseDate = '';
  let maker = '';
  let duration = '';

  $('a[href*="/genres/"]').each((_i, el) => {
    const href = $(el).attr('href') ?? '';
    const gm = href.match(/\/genres\/([^/?#]+)/);
    const name = $(el).text().trim();
    if (gm && name && !genres.some((g) => g.slug === gm[1])) {
      genres.push({
        slug: decodeURIComponent(gm[1]),
        name,
        url: normalizeUrl(href),
      });
    }
  });

  $('a[href*="/actresses/"]').each((_i, el) => {
    const name = $(el).text().trim();
    if (name && !actresses.includes(name)) {
      actresses.push(name);
    }
  });

  const makerEl = $('a[href*="/makers/"]').first();
  if (makerEl.length) {
    maker = makerEl.text().trim();
  }

  const bodyText = $('body').text();
  const dateMatch = bodyText.match(/\b(20\d{2}-\d{2}-\d{2})\b/);
  if (dateMatch) releaseDate = dateMatch[1];

  const durMatch = bodyText.match(/\b(\d{1,2}:\d{2}:\d{2})\b/);
  if (durMatch) duration = durMatch[1];

  const qualityOrder = new Map<string, number>([
    ['auto', 0],
    ['1080p', 1],
    ['720p', 2],
    ['480p', 3],
    ['360p', 4],
  ]);

  const streams = Array.from(streamMap.values()).sort((a, b) => {
    return (qualityOrder.get(a.quality) ?? 9) - (qualityOrder.get(b.quality) ?? 9);
  });

  return {
    slug,
    code,
    title,
    poster,
    duration,
    releaseDate,
    actresses,
    genres,
    maker,
    description,
    sourceUrl,
    streams,
  };
}
