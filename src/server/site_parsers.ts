import * as cheerio from 'cheerio';
import type {
  ExtractedStream,
  ExtractedVideoDetail,
  MangaCardItem,
  NovelBlock,
  NovelCardItem,
  PaginationInfo,
  VideoCardItem,
} from '../types.ts';
import { extractStreamsFromHtml } from './extractor.ts';
import { isSafeHttpUrl } from './security.ts';

export type { MangaCardItem, NovelBlock, NovelCardItem };

export interface MangaDetailResult {
  title: string;
  url: string;
  artist?: string;
  tags: string[];
  pageUrls: string[];
  referer?: string;
}

export interface NovelDetailResult {
  id: string;
  site: 'hken' | 'minh';
  title: string;
  author?: string;
  category?: string;
  date?: string;
  url: string;
  tags: string[];
  blocks: NovelBlock[];
}

export interface NijigazoDetailResult {
  mode: 'video' | 'gallery';
  video: ExtractedVideoDetail;
  manga: MangaDetailResult;
}

function toAbsoluteUrl(raw: string, origin: string): string {
  const trimmed = raw.trim();
  if (!trimmed) return '';
  try {
    return new URL(trimmed, origin).toString();
  } catch {
    return '';
  }
}

export function parseTwrankListFromHtml(
  html: string,
  currentPage = 1,
): { videos: VideoCardItem[]; pagination: PaginationInfo } {
  const $ = cheerio.load(html);
  const seen = new Set<string>();
  const videos: VideoCardItem[] = [];

  $('a[href*="/videos/"]').each((idx, el) => {
    const $a = $(el);
    const href = $a.attr('href') ?? '';
    const m = href.match(/\/videos\/(\d+)/);
    if (!m) return;

    const id = m[1];
    if (seen.has(id)) return;

    const $img = $a.find('img').first();
    const rawThumb =
      $img.attr('data-orig') ||
      $img.attr('data-src') ||
      $img.attr('src') ||
      '';
    const thumbnail = toAbsoluteUrl(rawThumb, 'https://twrank.net');
    const validThumb = thumbnail && isSafeHttpUrl(thumbnail) ? thumbnail : '';

    const rawText = $a.text().replace(/\s+/g, ' ').trim();
    const altText = $img.attr('alt')?.trim() ?? '';
    const title = altText || rawText || `Twitter 動画 #${id}`;
    const durMatch = rawText.match(/\b(\d{1,2}:\d{2}(?::\d{2})?)\b/);
    const badge = `#${idx + 1}`;

    seen.add(id);
    videos.push({
      slug: id,
      code: `TW-${id}`,
      title: title.slice(0, 140),
      thumbnail: validThumb,
      duration: durMatch ? durMatch[1] : '',
      url: toAbsoluteUrl(href, 'https://twrank.net'),
      badge,
    });
  });

  let hasNext = false;
  let maxPage = currentPage;
  $('a[href*="page="]').each((_i, el) => {
    const href = $(el).attr('href') ?? '';
    const pm = href.match(/[?&]page=(\d+)/);
    if (pm) {
      const p = Number.parseInt(pm[1], 10);
      if (p > maxPage) maxPage = p;
      if (p > currentPage) hasNext = true;
    }
  });

  return {
    videos,
    pagination: {
      currentPage,
      hasNext,
      hasPrev: currentPage > 1,
      totalPages: maxPage > currentPage ? maxPage : undefined,
    },
  };
}

export function parseTwrankDetailFromHtml(
  html: string,
  sourceUrl: string,
): ExtractedVideoDetail {
  const $ = cheerio.load(html);
  const streams: ExtractedStream[] = [];
  const seenUrls = new Set<string>();

  const addStream = (
    rawUrl: string,
    label: string,
    quality: string,
    type: 'hls' | 'mp4',
  ) => {
    const clean = rawUrl.replace(/&amp;/g, '&').trim();
    if (!isSafeHttpUrl(clean) || seenUrls.has(clean)) return;
    seenUrls.add(clean);
    streams.push({
      label,
      quality,
      url: clean,
      type,
      sourceType: 'direct',
    });
  };

  // Match twrank's embedded video-link parameter or direct video.twimg.com URL
  const linkParamRegex = /url=(https%3A%2F%2F[^"'\s&<>]+)/gi;
  let match: RegExpExecArray | null;
  while ((match = linkParamRegex.exec(html)) !== null) {
    try {
      const decoded = decodeURIComponent(match[1]);
      if (decoded.includes('video.twimg.com') || /\.(mp4|m3u8)(\?|$)/i.test(decoded)) {
        const isHls = decoded.includes('.m3u8');
        addStream(decoded, isHls ? 'Twitter HLS (.m3u8)' : 'Twitter MP4', 'auto', isHls ? 'hls' : 'mp4');
      }
    } catch {
      // ignore invalid encoding
    }
  }

  $('video source, video').each((_i, el) => {
    const src = $(el).attr('src') ?? '';
    if (!src) return;
    const abs = toAbsoluteUrl(src, 'https://twrank.net');
    if (abs.includes('/media/video?')) {
      try {
        const inner = new URL(abs).searchParams.get('url');
        if (inner && isSafeHttpUrl(inner)) {
          addStream(inner, 'Twitter MP4', 'auto', inner.includes('.m3u8') ? 'hls' : 'mp4');
          return;
        }
      } catch {
        // fallback below
      }
    }
    addStream(abs, abs.includes('.m3u8') ? 'HLS Stream' : 'MP4 Video', 'auto', abs.includes('.m3u8') ? 'hls' : 'mp4');
  });

  const directRegex = /(https?:\/\/video\.twimg\.com\/[^\s"'<>\\]+)/gi;
  while ((match = directRegex.exec(html)) !== null) {
    const u = match[1].replace(/\\\//g, '/');
    addStream(u, u.includes('.m3u8') ? 'Twitter HLS' : 'Twitter MP4', 'auto', u.includes('.m3u8') ? 'hls' : 'mp4');
  }

  const idMatch = sourceUrl.match(/\/videos\/(\d+)/);
  const id = idMatch ? idMatch[1] : 'twrank';
  const title = (
    $('h1').first().text().trim() ||
    $('meta[property="og:title"]').attr('content')?.trim() ||
    $('title').text().trim() ||
    `Twitter 動画 #${id}`
  )
    .replace(/\s*\|\s*twrank.*$/i, '')
    .trim();

  const poster =
    $('video').attr('poster')?.trim() ||
    $('meta[property="og:image"]').attr('content')?.trim() ||
    '';

  return {
    slug: id,
    code: `TW-${id}`,
    title,
    poster: isSafeHttpUrl(poster) ? poster : '',
    duration: '',
    releaseDate: '',
    actresses: [],
    genres: [],
    maker: 'twrank.net',
    description: $('meta[name="description"]').attr('content')?.trim() ?? '',
    sourceUrl,
    streams,
  };
}

export function parsePornhubListFromHtml(
  html: string,
  currentPage = 1,
): { videos: VideoCardItem[]; pagination: PaginationInfo } {
  const $ = cheerio.load(html);
  const seen = new Set<string>();
  const videos: VideoCardItem[] = [];

  $('li.pcVideoListItem, .videoBox').each((_idx, el) => {
    const $card = $(el);
    const $link = $card.find('a[href*="/view_video.php?viewkey="]').first();
    const href = $link.attr('href') ?? '';
    const km = href.match(/viewkey=([a-zA-Z0-9]+)/);
    if (!km) return;

    const viewkey = km[1];
    if (seen.has(viewkey)) return;

    const $img = $card.find('img').first();
    const rawThumb =
      $img.attr('data-mediumthumb') ||
      $img.attr('data-thumb_url') ||
      $img.attr('data-src') ||
      $img.attr('src') ||
      '';
    const thumbnail = toAbsoluteUrl(rawThumb, 'https://jp.pornhub.com');
    const validThumb = thumbnail && isSafeHttpUrl(thumbnail) ? thumbnail : '';

    const title = (
      $card.find('.title a').first().text().trim() ||
      $link.attr('title')?.trim() ||
      $img.attr('alt')?.trim() ||
      viewkey
    )
      .replace(/\s+/g, ' ')
      .trim();

    const duration = $card.find('.duration, var.duration').first().text().trim();
    const isHd = $card.find('.hd-thumbnail').length > 0;

    seen.add(viewkey);
    videos.push({
      slug: viewkey,
      code: `PH-${viewkey.slice(0, 8).toUpperCase()}`,
      title,
      thumbnail: validThumb,
      duration,
      url: toAbsoluteUrl(href, 'https://jp.pornhub.com'),
      badge: isHd ? 'HD' : undefined,
    });
  });

  if (videos.length === 0) {
    $('a[href*="/view_video.php?viewkey="]').each((_idx, el) => {
      const $a = $(el);
      const href = $a.attr('href') ?? '';
      const km = href.match(/viewkey=([a-zA-Z0-9]+)/);
      if (!km) return;
      const viewkey = km[1];
      if (seen.has(viewkey)) return;

      const $img = $a.find('img').first();
      if ($img.length === 0) return;

      const rawThumb =
        $img.attr('data-mediumthumb') ||
        $img.attr('data-src') ||
        $img.attr('src') ||
        '';
      const thumbnail = toAbsoluteUrl(rawThumb, 'https://jp.pornhub.com');
      if (!thumbnail || !isSafeHttpUrl(thumbnail)) return;

      seen.add(viewkey);
      videos.push({
        slug: viewkey,
        code: `PH-${viewkey.slice(0, 8).toUpperCase()}`,
        title: ($a.attr('title') || $img.attr('alt') || viewkey).trim(),
        thumbnail,
        duration: '',
        url: toAbsoluteUrl(href, 'https://jp.pornhub.com'),
      });
    });
  }

  let hasNext = $('li.page_next a, a[rel="next"]').length > 0;
  let maxPage = currentPage;
  $('a[href*="page="]').each((_i, el) => {
    const href = $(el).attr('href') ?? '';
    const pm = href.match(/[?&]page=(\d+)/);
    if (pm) {
      const p = Number.parseInt(pm[1], 10);
      if (p > maxPage) maxPage = p;
      if (p > currentPage) hasNext = true;
    }
  });

  return {
    videos,
    pagination: {
      currentPage,
      hasNext,
      hasPrev: currentPage > 1,
      totalPages: maxPage > currentPage ? maxPage : undefined,
    },
  };
}

export function parsePornhubDetailFromHtml(
  html: string,
  sourceUrl: string,
): ExtractedVideoDetail {
  const $ = cheerio.load(html);
  const streamMap = new Map<string, ExtractedStream>();
  let flashTitle = '';
  let flashPoster = '';

  const fvMatch = html.match(/var\s+flashvars_\d+\s*=\s*(\{[\s\S]*?\});/);
  if (fvMatch) {
    try {
      const data = JSON.parse(fvMatch[1]) as {
        video_title?: string;
        image_url?: string;
        mediaDefinitions?: Array<{
          format?: string;
          videoUrl?: string;
          quality?: string | number | string[];
          height?: number;
        }>;
      };
      flashTitle = data.video_title ?? '';
      flashPoster = data.image_url ?? '';

      for (const def of data.mediaDefinitions ?? []) {
        const rawUrl = (def.videoUrl ?? '').trim();
        if (!rawUrl || rawUrl.includes('/video/get_media')) continue;
        if (!isSafeHttpUrl(rawUrl)) continue;

        const format = (def.format ?? '').toLowerCase();
        if (format !== 'hls' && format !== 'mp4' && !rawUrl.includes('.m3u8')) continue;

        const qStr = Array.isArray(def.quality)
          ? String(def.quality[0] ?? '')
          : String(def.quality ?? def.height ?? 'auto');
        const qLabel = /^\d+$/.test(qStr) ? `${qStr}p` : qStr || 'auto';
        const isHls = format === 'hls' || rawUrl.includes('.m3u8');

        if (!streamMap.has(rawUrl)) {
          streamMap.set(rawUrl, {
            label: `${qLabel} (${isHls ? 'HLS' : 'MP4'})`,
            quality: qLabel,
            url: rawUrl,
            type: isHls ? 'hls' : 'mp4',
            sourceType: rawUrl.includes('master.m3u8') ? 'master' : 'variant',
          });
        }
      }
    } catch {
      // Fallback to regex scan below
    }
  }

  const rawM3u8Regex = /(https?:\\?\/\\?\/[^"'\s<>]+\.m3u8[^"'\s<>]*)/gi;
  let m: RegExpExecArray | null;
  while ((m = rawM3u8Regex.exec(html)) !== null) {
    const clean = m[1].replace(/\\\//g, '/').trim();
    if (!isSafeHttpUrl(clean) || streamMap.has(clean)) continue;
    const qm = clean.match(/(\d{3,4}P)/i);
    const q = qm ? `${qm[1].toLowerCase()}` : 'auto';
    streamMap.set(clean, {
      label: `${q} (HLS)`,
      quality: q,
      url: clean,
      type: 'hls',
      sourceType: clean.includes('master.m3u8') ? 'master' : 'direct',
    });
  }

  const qualityScore = (s: ExtractedStream): number => {
    const num = Number.parseInt(s.quality.replace(/\D/g, ''), 10) || 0;
    const hostBonus = s.url.includes('ev-h.phncdn.com') ? 10000 : 0;
    return hostBonus + num;
  };

  const streams = Array.from(streamMap.values()).sort(
    (a, b) => qualityScore(b) - qualityScore(a),
  );

  const km = sourceUrl.match(/viewkey=([a-zA-Z0-9]+)/);
  const viewkey = km ? km[1] : 'pornhub';
  const title = (
    flashTitle ||
    $('h1').first().text().trim() ||
    $('meta[property="og:title"]').attr('content')?.trim() ||
    'Pornhub Video'
  )
    .replace(/\s*-\s*Pornhub.*$/i, '')
    .trim();

  const posterCandidate =
    flashPoster || $('meta[property="og:image"]').attr('content')?.trim() || '';

  return {
    slug: viewkey,
    code: `PH-${viewkey.slice(0, 8).toUpperCase()}`,
    title,
    poster: isSafeHttpUrl(posterCandidate) ? posterCandidate : '',
    duration: '',
    releaseDate: '',
    actresses: [],
    genres: [],
    maker: 'Pornhub',
    description: $('meta[name="description"]').attr('content')?.trim() ?? '',
    sourceUrl,
    streams,
  };
}

export function parseMomongaListFromHtml(
  html: string,
  currentPage = 1,
): { items: MangaCardItem[]; pagination: PaginationInfo } {
  const $ = cheerio.load(html);
  const seen = new Set<string>();
  const items: MangaCardItem[] = [];

  $('a[href*="/fanzine/"], a[href*="/magazine/"]').each((_idx, el) => {
    const $a = $(el);
    const href = $a.attr('href') ?? '';
    const m = href.match(/\/(?:fanzine|magazine)\/([^/?#]+)\/?$/);
    if (!m) return;

    const id = m[1];
    if (seen.has(id)) return;

    const $img = $a.find('img').first();
    if ($img.length === 0) return;

    const rawThumb =
      $img.attr('data-src') ||
      $img.attr('data-original') ||
      $img.attr('src') ||
      '';
    const thumbnail = toAbsoluteUrl(rawThumb, 'https://momon-ga.com');
    const validThumb = thumbnail && isSafeHttpUrl(thumbnail) ? thumbnail : '';

    const title = (
      $a.find('span').first().text().trim() ||
      $img.attr('alt')?.trim() ||
      id
    )
      .replace(/\s+/g, ' ')
      .trim();

    const date = $a.find('.post-list-time').first().text().trim() || undefined;
    const likes = $a.find('.post-list-wpulike').first().text().trim() || undefined;

    seen.add(id);
    items.push({
      id,
      title,
      thumbnail: validThumb,
      url: toAbsoluteUrl(href, 'https://momon-ga.com'),
      date,
      likes,
    });
  });

  let hasNext = $('a.next, .pagination a[rel="next"], .nav-links .next').length > 0;
  let maxPage = currentPage;
  $('a[href*="/page/"], a[href*="paged="]').each((_i, el) => {
    const href = $(el).attr('href') ?? '';
    const pm = href.match(/\/page\/(\d+)|[?&]paged=(\d+)/);
    if (pm) {
      const p = Number.parseInt(pm[1] || pm[2], 10);
      if (p > maxPage) maxPage = p;
      if (p > currentPage) hasNext = true;
    }
  });

  return {
    items,
    pagination: {
      currentPage,
      hasNext,
      hasPrev: currentPage > 1,
      totalPages: maxPage > currentPage ? maxPage : undefined,
    },
  };
}

export function parseMomongaDetailFromHtml(
  html: string,
  sourceUrl: string,
): MangaDetailResult {
  const $ = cheerio.load(html);
  const pageUrls: string[] = [];
  const seen = new Set<string>();

  const collectImg = ($img: cheerio.Cheerio<any>) => {
    const raw =
      $img.attr('data-src') ||
      $img.attr('data-original') ||
      $img.attr('src') ||
      '';
    const abs = toAbsoluteUrl(raw, 'https://momon-ga.com');
    if (abs && isSafeHttpUrl(abs) && !seen.has(abs)) {
      seen.add(abs);
      pageUrls.push(abs);
    }
  };

  $('#post-hentai img, .post-hentai img, .entry-content img').each((_i, el) => {
    const $img = $(el);
    const src = ($img.attr('src') ?? '') + ($img.attr('data-src') ?? '');
    if (src.includes('galleries/') || src.includes('momon-ga.me')) {
      collectImg($img);
    }
  });

  if (pageUrls.length === 0) {
    $('img[src*="galleries/"], img[data-src*="galleries/"]').each((_i, el) => {
      collectImg($(el));
    });
  }

  const title = (
    $('h1').first().text().trim() ||
    $('meta[property="og:title"]').attr('content')?.trim() ||
    $('title').text().trim() ||
    '漫画'
  )
    .replace(/\s*\|\s*モモンガッ!!.*$/i, '')
    .trim();

  const artist = $('a[href*="/cartoonist/"]').first().text().trim() || undefined;
  const tags: string[] = [];
  $('a[href*="/tag/"], a[href*="/genre/"]').each((_i, el) => {
    const t = $(el).text().trim();
    if (t && !tags.includes(t)) tags.push(t);
  });

  return {
    title,
    url: sourceUrl,
    artist,
    tags,
    pageUrls,
  };
}

export function parsePashalismListFromHtml(
  html: string,
  currentPage = 1,
): { items: MangaCardItem[]; pagination: PaginationInfo } {
  const $ = cheerio.load(html);
  const seen = new Set<string>();
  const items: MangaCardItem[] = [];

  $('article').each((_idx, el) => {
    const $art = $(el);
    const $box = $art.find('[data-href]').first();
    const $titleLink = $art.find('.post-title a, h2 a, h3 a').first();
    const href = $box.attr('data-href') || $titleLink.attr('href') || '';
    const absUrl = toAbsoluteUrl(href, 'https://pashalism.com');
    if (!absUrl || !isSafeHttpUrl(absUrl) || seen.has(absUrl)) return;

    const $img = $art.find('img').first();
    const rawThumb =
      $img.attr('data-src') ||
      $img.attr('data-lazy-src') ||
      $img.attr('data-original') ||
      $img.attr('src') ||
      '';
    const thumbAbs = rawThumb.startsWith('data:')
      ? ''
      : toAbsoluteUrl(rawThumb, 'https://pashalism.com');
    const validThumb = thumbAbs && isSafeHttpUrl(thumbAbs) ? thumbAbs : '';

    const title = (
      $titleLink.attr('title')?.trim() ||
      $titleLink.text().trim() ||
      $img.attr('alt')?.trim() ||
      '記事'
    )
      .replace(/\s+/g, ' ')
      .trim();

    const category = $art.find('.post-cat a, .post-cat').first().text().trim() || undefined;
    const idMatch = absUrl.match(/pashalism\.com\/([^/?#]+)\/?$/);
    const id = idMatch ? idMatch[1] : `ps-${items.length + 1}`;

    seen.add(absUrl);
    items.push({
      id,
      title,
      thumbnail: validThumb,
      url: absUrl,
      label: category,
    });
  });

  let hasNext = $('a.next, link[rel="next"], .pagination .next a').length > 0;
  let maxPage = currentPage;
  $('a[href*="/page/"]').each((_i, el) => {
    const href = $(el).attr('href') ?? '';
    const pm = href.match(/\/page\/(\d+)/);
    if (pm) {
      const p = Number.parseInt(pm[1], 10);
      if (p > maxPage) maxPage = p;
      if (p > currentPage) hasNext = true;
    }
  });

  return {
    items,
    pagination: {
      currentPage,
      hasNext,
      hasPrev: currentPage > 1,
      totalPages: maxPage > currentPage ? maxPage : undefined,
    },
  };
}

export function parsePashalismDetailFromHtml(
  html: string,
  sourceUrl: string,
): MangaDetailResult {
  const $ = cheerio.load(html);
  const pageUrls: string[] = [];
  const seen = new Set<string>();

  const $scope = $('.single-post-main, .post-content, .entry-content, article').first();
  const $imgs = $scope.length > 0 ? $scope.find('img') : $('img');

  $imgs.each((_i, el) => {
    const $img = $(el);
    const raw =
      $img.attr('data-src') ||
      $img.attr('data-lazy-src') ||
      $img.attr('data-original') ||
      $img.attr('src') ||
      '';
    if (!raw || raw.startsWith('data:')) return;

    const abs = toAbsoluteUrl(raw, 'https://pashalism.com');
    if (!abs || !isSafeHttpUrl(abs)) return;

    const lower = abs.toLowerCase();
    if (!lower.includes('/wp-content/uploads/')) return;
    if (
      lower.includes('logopashari') ||
      lower.includes('freefont_logo') ||
      lower.includes('pasyaa-') ||
      /\/\d+-\d+\.png$/i.test(lower)
    ) {
      return;
    }

    if (!seen.has(abs)) {
      seen.add(abs);
      pageUrls.push(abs);
    }
  });

  const title = (
    $('h1').first().text().trim() ||
    $('meta[property="og:title"]').attr('content')?.trim() ||
    $('title').text().trim() ||
    'ぱしゃりずむ'
  )
    .replace(/\s*[-|]\s*エロ画像ぱしゃりずむ.*$/i, '')
    .trim();

  const tags: string[] = [];
  $('a[href*="/category/"], a[href*="/tag/"]').each((_i, el) => {
    const t = $(el).text().trim();
    if (t && !tags.includes(t) && tags.length < 12) tags.push(t);
  });

  return {
    title,
    url: sourceUrl,
    artist: tags[0],
    tags,
    pageUrls,
    referer: 'https://pashalism.com/',
  };
}

export function parseEropuruPageFromHtml(
  html: string,
  _sourceUrl: string,
  currentPage = 1,
): {
  pageTitle: string;
  collections: MangaCardItem[];
  items: MangaCardItem[];
  pagination: PaginationInfo;
} {
  const $ = cheerio.load(html);
  const collections: MangaCardItem[] = [];
  const seenColl = new Set<string>();

  $('ul.collect-box li.collect-box__item').each((_idx, el) => {
    const $li = $(el);
    const $link = $li.find('a.collect-box__link').first();
    const href = $link.attr('href') ?? '';
    const absUrl = toAbsoluteUrl(href, 'https://www.eropuru.com');
    if (!absUrl || !isSafeHttpUrl(absUrl) || seenColl.has(absUrl)) return;

    const $img = $link.find('img').first();
    const rawThumb = $img.attr('data-src') || $img.attr('src') || '';
    const thumbAbs = toAbsoluteUrl(rawThumb, 'https://www.eropuru.com');
    const validThumb = thumbAbs && isSafeHttpUrl(thumbAbs) ? thumbAbs : '';

    const label = $link.find('.collect-box__label').first().text().trim() || undefined;
    const name = $link.find('.collect-box__name').first().text().trim() || absUrl;
    const countText =
      $li
        .find('.collect-box__count')
        .first()
        .text()
        .replace(/\s+/g, ' ')
        .trim() || undefined;

    seenColl.add(absUrl);
    collections.push({
      id: href || `coll-${collections.length + 1}`,
      title: name,
      thumbnail: validThumb,
      url: absUrl,
      label,
      countText,
      isCollection: true,
    });
  });

  const items: MangaCardItem[] = [];
  const seenItems = new Set<string>();
  $('article.dmm-box').each((_idx, el) => {
    const $art = $(el);
    const $btn = $art.find('[data-dmm-link]').first();
    const pkgId = ($btn.attr('data-dmm-link') ?? '').trim();
    if (!pkgId || seenItems.has(pkgId)) return;

    const title = (
      $art.find('.dmm-box__title').first().text().trim() || `作品 #${pkgId}`
    )
      .replace(/\s+/g, ' ')
      .trim();

    const $imgs = $art.find('ul.photo-grid img.photo-grid__img');
    const firstImg = $imgs.first();
    const rawThumb = firstImg.attr('data-src') || firstImg.attr('src') || '';
    const thumbAbs = toAbsoluteUrl(rawThumb, 'https://www.eropuru.com');
    const validThumb = thumbAbs && isSafeHttpUrl(thumbAbs) ? thumbAbs : '';

    seenItems.add(pkgId);
    items.push({
      id: pkgId,
      title,
      thumbnail: validThumb,
      url: `https://www.eropuru.com/package/${encodeURIComponent(pkgId)}`,
      countText: $imgs.length > 0 ? `${$imgs.length}枚プレビュー` : undefined,
      label: '作品ギャラリー',
    });
  });

  let hasNext = false;
  let maxPage = currentPage;
  $('nav.pagenavi a').each((_i, el) => {
    const $a = $(el);
    const href = $a.attr('href') ?? '';
    const txt = $a.text().trim();
    if (txt.includes('次')) hasNext = true;
    const pm = href.match(/[?&]p=(\d+)/);
    if (pm) {
      const p = Number.parseInt(pm[1], 10);
      if (p > maxPage) maxPage = p;
      if (p > currentPage) hasNext = true;
    }
  });

  const pageTitle = (
    $('h1').first().text().trim() ||
    $('h2.section-title').first().text().trim() ||
    $('title').text().trim() ||
    'エロプル'
  )
    .replace(/\s*[-|]\s*エロ画像専門データベース.*$/i, '')
    .trim();

  return {
    pageTitle,
    collections,
    items,
    pagination: {
      currentPage,
      hasNext,
      hasPrev: currentPage > 1,
      totalPages: maxPage > currentPage ? maxPage : undefined,
    },
  };
}

export function parseEropuruDetailFromHtml(
  html: string,
  sourceUrl: string,
): MangaDetailResult {
  const $ = cheerio.load(html);
  const pageUrls: string[] = [];
  const seen = new Set<string>();

  $('ul.photo-grid img.photo-grid__img, main img').each((_i, el) => {
    const $img = $(el);
    const raw = $img.attr('data-src') || $img.attr('src') || '';
    if (!raw || raw.startsWith('data:')) return;
    const abs = toAbsoluteUrl(raw, 'https://www.eropuru.com');
    if (!abs || !isSafeHttpUrl(abs)) return;
    if (!/eropuru\.com\//i.test(abs)) return;
    if (abs.includes('-0ps.jpg')) return;
    if (!seen.has(abs)) {
      seen.add(abs);
      pageUrls.push(abs);
    }
  });

  const title = (
    $('.dmm-box__title').first().text().trim() ||
    $('h1').first().text().trim() ||
    $('meta[property="og:title"]').attr('content')?.trim() ||
    'エロプル ギャラリー'
  )
    .replace(/\s+/g, ' ')
    .trim();

  const tags: string[] = [];
  $('a[href*="/tag/"], a[href*="/zyoyu/"], a[href*="/janru/"]').each((_i, el) => {
    const t = $(el).text().trim();
    if (t && !tags.includes(t) && tags.length < 12) tags.push(t);
  });

  return {
    title,
    url: sourceUrl,
    artist: tags[0],
    tags,
    pageUrls,
    referer: 'https://www.eropuru.com/',
  };
}

export function parseNukibooksListFromHtml(
  html: string,
  currentPage = 1,
): { items: MangaCardItem[]; pagination: PaginationInfo } {
  const $ = cheerio.load(html);
  const items: MangaCardItem[] = [];
  const seen = new Set<string>();

  $('a.gallery-item').each((_i, el) => {
    const $el = $(el);
    const rawHref = $el.attr('href') ?? '';
    const absUrl = toAbsoluteUrl(rawHref, 'https://nukibooks.com');
    if (!absUrl || !isSafeHttpUrl(absUrl)) return;

    const idMatch = absUrl.match(/\/articles\/(\d+)/);
    const id = idMatch ? idMatch[1] : `nuki-${items.length + 1}`;
    if (seen.has(id)) return;

    const $img = $el.find('.gallery-item-figure img, img').first();
    const rawThumb = $img.attr('data-src') || $img.attr('src') || '';
    const thumbAbs = toAbsoluteUrl(rawThumb, 'https://nukibooks.com');
    const validThumb = thumbAbs && isSafeHttpUrl(thumbAbs) ? thumbAbs : '';

    const title = (
      $el.find('.gallery-item-ttl').first().text().trim() ||
      $img.attr('alt')?.trim() ||
      `作品 #${id}`
    )
      .replace(/\s+/g, ' ')
      .trim();

    seen.add(id);
    items.push({
      id,
      title,
      thumbnail: validThumb,
      url: absUrl,
      label: `#${id}`,
    });
  });

  let hasNext = $('.pagination a.next').length > 0;
  let maxPage = currentPage;
  $('.pagination a[href*="page="]').each((_i, el) => {
    const href = $(el).attr('href') ?? '';
    const pm = href.match(/[?&]page=(\d+)/);
    if (pm) {
      const p = Number.parseInt(pm[1], 10);
      if (p > maxPage) maxPage = p;
      if (p > currentPage) hasNext = true;
    }
  });

  return {
    items,
    pagination: {
      currentPage,
      hasNext,
      hasPrev: currentPage > 1,
      totalPages: maxPage > currentPage ? maxPage : undefined,
    },
  };
}

export function parseNukibooksDetailFromHtml(
  html: string,
  sourceUrl: string,
): MangaDetailResult {
  const $ = cheerio.load(html);
  const pageUrls: string[] = [];
  const seen = new Set<string>();

  $('.article-page-list img').each((_i, el) => {
    const $img = $(el);
    const raw = $img.attr('data-src') || $img.attr('src') || '';
    if (!raw || raw.startsWith('data:')) return;
    const abs = toAbsoluteUrl(raw, 'https://nukibooks.com');
    if (!abs || !isSafeHttpUrl(abs)) return;
    if (abs.toLowerCase().includes('nukibooks.png')) return;
    if (!seen.has(abs)) {
      seen.add(abs);
      pageUrls.push(abs);
    }
  });

  const title = (
    $('h1.detail-ttl, h1').first().text().trim() ||
    $('meta[property="og:title"]').attr('content')?.trim() ||
    'NukiBooks'
  )
    .replace(/\s*[-|]\s*NukiBooks.*$/i, '')
    .replace(/\s+/g, ' ')
    .trim();

  const artists: string[] = [];
  $('.detail-tags a[href*="/artists/"] .name, .detail-tags a[href*="/circles/"] .name').each(
    (_i, el) => {
      const name = $(el).text().trim();
      if (name && name !== 'N/A' && !artists.includes(name)) {
        artists.push(name);
      }
    },
  );

  const tags: string[] = [];
  $('.detail-tags a.tag .name').each((_i, el) => {
    const t = $(el).text().trim();
    if (t && t !== 'N/A' && !tags.includes(t) && tags.length < 24) {
      tags.push(t);
    }
  });

  return {
    title,
    url: sourceUrl,
    artist: artists.length > 0 ? artists.slice(0, 4).join(', ') : undefined,
    tags,
    pageUrls,
    referer: 'https://nukibooks.com/',
  };
}

// --- XVideos (https://www.xvideos.com/) ---

export function parseXvideosListFromHtml(
  html: string,
  currentPage = 1,
): { videos: VideoCardItem[]; pagination: PaginationInfo } {
  const $ = cheerio.load(html);
  const videos: VideoCardItem[] = [];
  const seen = new Set<string>();

  $('div.thumb-block, div[id^="video_"]').each((_i, el) => {
    const $card = $(el);
    if ($card.hasClass('thumb-ad')) return;
    const $link = $card.find('p.title a, .thumb a').first();
    const rawHref = $link.attr('href') ?? '';
    if (!rawHref || rawHref.includes('/channels/') || rawHref.includes('/pornstars/')) return;
    const absUrl = toAbsoluteUrl(rawHref, 'https://www.xvideos.com');
    if (!absUrl || !isSafeHttpUrl(absUrl)) return;

    const idMatch =
      ($card.attr('data-eid') ?? '').trim() ||
      absUrl.match(/\/video\.([a-z0-9]+)/i)?.[1] ||
      absUrl.match(/\/video(\d+)\//i)?.[1] ||
      '';
    const slug = idMatch || `xv-${videos.length + 1}`;
    if (seen.has(slug)) return;

    const $img = $card.find('.thumb img, img').first();
    const rawThumb =
      $img.attr('data-src') ||
      $img.attr('data-lazy') ||
      $img.attr('src') ||
      '';
    const thumbAbs = rawThumb.startsWith('data:')
      ? ''
      : toAbsoluteUrl(rawThumb, 'https://www.xvideos.com');
    const validThumb = thumbAbs && isSafeHttpUrl(thumbAbs) ? thumbAbs : '';

    const title = (
      $card.find('p.title a').first().attr('title')?.trim() ||
      $card.find('p.title a').first().text().trim() ||
      $img.attr('alt')?.trim() ||
      slug
    )
      .replace(/\s+/g, ' ')
      .trim();

    const duration = $card.find('.duration').first().text().trim();
    const hdMark = $card.find('.video-hd-mark').first().text().trim();

    seen.add(slug);
    videos.push({
      slug,
      code: `XV-${slug.toUpperCase().slice(0, 10)}`,
      title,
      thumbnail: validThumb,
      duration,
      url: absUrl,
      badge: hdMark || undefined,
    });
  });

  const hasNext = $('.pagination a.next-page, .pagination li.active + li a').length > 0;
  let maxPage = currentPage;
  $('.pagination ul li a').each((_i, el) => {
    const num = Number.parseInt($(el).text().trim(), 10);
    if (Number.isFinite(num) && num > maxPage) maxPage = num;
  });

  return {
    videos,
    pagination: {
      currentPage,
      hasNext,
      hasPrev: currentPage > 1,
      totalPages: maxPage > currentPage ? maxPage : undefined,
    },
  };
}

export function parseXvideosDetailFromHtml(
  html: string,
  sourceUrl: string,
): ExtractedVideoDetail {
  const $ = cheerio.load(html);
  const streams: ExtractedStream[] = [];
  const seenUrls = new Set<string>();

  const addStream = (
    rawUrl: string,
    label: string,
    quality: string,
    type: 'hls' | 'mp4',
    sourceType: 'master' | 'direct',
  ) => {
    const clean = rawUrl.replace(/\\u002F/gi, '/').replace(/\\\//g, '/').trim();
    if (!clean || !isSafeHttpUrl(clean) || seenUrls.has(clean)) return;
    seenUrls.add(clean);
    streams.push({ label, quality, url: clean, type, sourceType });
  };

  const hlsM = html.match(/html5player\.setVideoHLS\s*\(\s*['"]([^'"]+)['"]\s*\)/);
  if (hlsM?.[1]) {
    addStream(hlsM[1], 'HLS (自動画質)', 'HLS', 'hls', 'master');
  }
  const highM = html.match(/html5player\.setVideoUrlHigh\s*\(\s*['"]([^'"]+)['"]\s*\)/);
  if (highM?.[1]) {
    addStream(highM[1], 'MP4 (高画質)', 'High', 'mp4', 'direct');
  }
  const lowM = html.match(/html5player\.setVideoUrlLow\s*\(\s*['"]([^'"]+)['"]\s*\)/);
  if (lowM?.[1]) {
    addStream(lowM[1], 'MP4 (標準画質)', 'Low', 'mp4', 'direct');
  }

  const m3u8Scan = /(https?:\/\/[^\s"'<>]+\.m3u8[^\s"'<>]*)/gi;
  let mm: RegExpExecArray | null;
  while ((mm = m3u8Scan.exec(html)) !== null) {
    addStream(mm[1], 'HLS Stream', 'HLS', 'hls', 'master');
  }

  const titleM = html.match(/html5player\.setVideoTitle\s*\(\s*['"]([^'"]+)['"]\s*\)/);
  const title = (
    titleM?.[1] ||
    $('meta[property="og:title"]').attr('content')?.trim() ||
    $('h2.page-title').first().text().trim() ||
    'XVideos'
  )
    .replace(/\s*-\s*XVIDEOS\.COM.*$/i, '')
    .trim();

  const posterM =
    html.match(/html5player\.setThumbUrl169\s*\(\s*['"]([^'"]+)['"]\s*\)/) ||
    html.match(/html5player\.setThumbUrl\s*\(\s*['"]([^'"]+)['"]\s*\)/);
  const posterCandidate = posterM?.[1] || $('meta[property="og:image"]').attr('content')?.trim() || '';

  const slugMatch = sourceUrl.match(/\/video\.([a-z0-9]+)/i) || sourceUrl.match(/\/video(\d+)/i);
  const slug = slugMatch?.[1] || 'xvideos';

  const genres: ExtractedVideoDetail['genres'] = [];
  $('.video-tags-list a[href*="/tags/"]').each((_i, el) => {
    const name = $(el).text().trim();
    const href = $(el).attr('href') ?? '';
    if (name && name !== '+' && genres.length < 16) {
      genres.push({
        slug: href.split('/').filter(Boolean).pop() || name,
        name,
        url: toAbsoluteUrl(href, 'https://www.xvideos.com'),
      });
    }
  });

  return {
    slug,
    code: `XV-${slug.toUpperCase().slice(0, 10)}`,
    title,
    poster: isSafeHttpUrl(posterCandidate) ? posterCandidate : '',
    duration: $('.duration').first().text().trim(),
    releaseDate: '',
    actresses: [],
    genres,
    maker: 'XVideos',
    description: $('meta[name="description"]').attr('content')?.trim() ?? '',
    sourceUrl,
    streams,
  };
}

// --- Jable.tv (https://jable.tv/) ---

export function parseJableRssFromXml(
  xml: string,
  currentPage = 1,
): { videos: VideoCardItem[]; pagination: PaginationInfo } {
  const $ = cheerio.load(xml, { xmlMode: true });
  const videos: VideoCardItem[] = [];
  const seen = new Set<string>();

  $('item').each((_i, el) => {
    const $item = $(el);
    const rawTitle = $item.find('title').first().text().trim();
    const link = $item.find('link').first().text().trim();
    const desc = $item.find('description').first().text();
    const absUrl = toAbsoluteUrl(link, 'https://jable.tv');
    if (!absUrl || !isSafeHttpUrl(absUrl)) return;

    const slugM = absUrl.match(/\/videos\/([^/?#]+)/);
    const slug = slugM?.[1] || `jb-${videos.length + 1}`;
    if (seen.has(slug)) return;

    const imgM = desc.match(/src=["']([^"']+)["']/i);
    const thumb = imgM?.[1] && isSafeHttpUrl(imgM[1]) ? imgM[1] : '';

    const codeM = rawTitle.match(/^([A-Z]{2,8}-?\d{2,6})/i) || slug.match(/([a-z]{2,8}-\d{2,6})/i);
    const code = codeM ? codeM[1].toUpperCase() : slug.toUpperCase();

    seen.add(slug);
    videos.push({
      slug,
      code,
      title: rawTitle || code,
      thumbnail: thumb,
      duration: '',
      url: absUrl,
      badge: 'RSS',
    });
  });

  const perPage = 24;
  const start = (currentPage - 1) * perPage;
  const paged = videos.slice(start, start + perPage);
  const totalPages = Math.max(1, Math.ceil(videos.length / perPage));

  return {
    videos: paged.length > 0 ? paged : videos,
    pagination: {
      currentPage,
      hasNext: currentPage < totalPages,
      hasPrev: currentPage > 1,
      totalPages,
    },
  };
}

export function parseJableListFromHtml(
  html: string,
  currentPage = 1,
): { videos: VideoCardItem[]; pagination: PaginationInfo } {
  const $ = cheerio.load(html);
  const videos: VideoCardItem[] = [];
  const seen = new Set<string>();

  $('.video-img-box, .img-box').each((_i, el) => {
    const $box = $(el);
    const $link = $box.find('a[href*="/videos/"]').first();
    const rawHref = $link.attr('href') ?? '';
    const absUrl = toAbsoluteUrl(rawHref, 'https://jable.tv');
    if (!absUrl || !isSafeHttpUrl(absUrl)) return;

    const slugM = absUrl.match(/\/videos\/([^/?#]+)/);
    const slug = slugM?.[1];
    if (!slug || seen.has(slug)) return;

    const $img = $box.find('img').first();
    const rawThumb = $img.attr('data-src') || $img.attr('src') || '';
    const thumbAbs = toAbsoluteUrl(rawThumb, 'https://jable.tv');
    const validThumb = thumbAbs && isSafeHttpUrl(thumbAbs) ? thumbAbs : '';

    const title = (
      $box.find('.title a, h6 a').first().text().trim() ||
      $img.attr('alt')?.trim() ||
      slug.toUpperCase()
    )
      .replace(/\s+/g, ' ')
      .trim();
    const duration = $box.find('.label').first().text().trim();
    const codeM = slug.match(/([a-z]{2,8}-?\d{2,6})/i) || title.match(/([A-Z]{2,8}-?\d{2,6})/i);
    const code = codeM ? codeM[1].toUpperCase() : slug.toUpperCase();

    seen.add(slug);
    videos.push({
      slug,
      code,
      title,
      thumbnail: validThumb,
      duration,
      url: absUrl,
    });
  });

  let hasNext =
    $('.pagination a:contains("次のページ"), .pagination a.next, .pagination li.active + li a')
      .length > 0;
  let maxPage = currentPage;
  $('.pagination a').each((_i, el) => {
    const num = Number.parseInt($(el).text().trim(), 10);
    if (Number.isFinite(num) && num > maxPage) {
      maxPage = num;
      if (num > currentPage) hasNext = true;
    }
  });

  return {
    videos,
    pagination: {
      currentPage,
      hasNext,
      hasPrev: currentPage > 1,
      totalPages: maxPage > currentPage ? maxPage : undefined,
    },
  };
}

export function parseJableDetailFromHtml(
  html: string,
  sourceUrl: string,
): ExtractedVideoDetail {
  const $ = cheerio.load(html);
  const streams: ExtractedStream[] = [];
  const seenUrls = new Set<string>();

  const addStream = (rawUrl: string, label: string) => {
    const clean = rawUrl.trim();
    if (!clean || !isSafeHttpUrl(clean) || seenUrls.has(clean)) return;
    seenUrls.add(clean);
    streams.push({
      label,
      quality: 'HLS',
      url: clean,
      type: 'hls',
      sourceType: 'master',
      referer: 'https://jable.tv/',
    });
  };

  const hlsM = html.match(/var\s+hlsUrl\s*=\s*['"]([^'"]+)['"]/);
  if (hlsM?.[1]) addStream(hlsM[1], 'Jable HLS (master)');

  const scanRe = /(https?:\/\/[^\s"'<>]+\.m3u8[^\s"'<>]*)/gi;
  let m: RegExpExecArray | null;
  while ((m = scanRe.exec(html)) !== null) {
    addStream(m[1], 'HLS Stream');
  }

  const slugM = sourceUrl.match(/\/videos\/([^/?#]+)/);
  const slug = slugM?.[1] || 'jable';
  const codeM = slug.match(/([a-z]{2,8}-?\d{2,6})/i);
  const code = codeM ? codeM[1].toUpperCase() : slug.toUpperCase();

  const title = (
    $('.info-header h4').first().text().trim() ||
    $('meta[property="og:title"]').attr('content')?.trim() ||
    $('title').text().trim() ||
    code
  )
    .replace(/\s*-\s*Jable\.TV.*$/i, '')
    .trim();

  const posterCandidate = $('meta[property="og:image"]').attr('content')?.trim() || '';
  const actresses: string[] = [];
  $('.models a, a[href*="/models/"]').each((_i, el) => {
    const name = $(el).text().trim();
    if (name && !actresses.includes(name)) actresses.push(name);
  });
  const genres: ExtractedVideoDetail['genres'] = [];
  $('.tags a, a[href*="/tags/"]').each((_i, el) => {
    const name = $(el).text().trim();
    const href = $(el).attr('href') ?? '';
    if (name && genres.length < 16) {
      genres.push({
        slug: href.split('/').filter(Boolean).pop() || name,
        name,
        url: toAbsoluteUrl(href, 'https://jable.tv'),
      });
    }
  });

  return {
    slug,
    code,
    title,
    poster: isSafeHttpUrl(posterCandidate) ? posterCandidate : '',
    duration: $('.info-header .mr-3').first().text().trim(),
    releaseDate: '',
    actresses,
    genres,
    maker: 'Jable.tv',
    description: $('meta[name="description"]').attr('content')?.trim() ?? '',
    sourceUrl,
    streams,
  };
}

// --- jp.xsz-av.com ---

export function parseXszavListFromHtml(
  html: string,
  currentPage = 1,
): { videos: VideoCardItem[]; pagination: PaginationInfo } {
  const $ = cheerio.load(html);
  const videos: VideoCardItem[] = [];
  const seen = new Set<string>();

  $('article, .video-item, .loop-video, .thumb-block, .video-block, .item').each((_i, el) => {
    const $card = $(el);
    const $link = $card.find('a[href]').first();
    const rawHref = $link.attr('href') ?? '';
    const absUrl = toAbsoluteUrl(rawHref, 'https://jp.xsz-av.com');
    if (!absUrl || !isSafeHttpUrl(absUrl)) return;
    if (/\/(category|tag|actor|page)\//i.test(absUrl)) return;

    const slug = absUrl.split('/').filter(Boolean).pop() || `xsz-${videos.length + 1}`;
    if (seen.has(slug)) return;

    const $img = $card.find('img').first();
    const rawThumb =
      $img.attr('data-src') || $img.attr('data-lazy-src') || $img.attr('src') || '';
    const thumbAbs = rawThumb.startsWith('data:')
      ? ''
      : toAbsoluteUrl(rawThumb, 'https://jp.xsz-av.com');
    const validThumb = thumbAbs && isSafeHttpUrl(thumbAbs) ? thumbAbs : '';

    const title = (
      $card.find('.entry-title a, .title a, h2, h3').first().text().trim() ||
      $link.attr('title')?.trim() ||
      $img.attr('alt')?.trim() ||
      slug
    )
      .replace(/\s+/g, ' ')
      .trim();

    const duration = $card.find('.duration, .time').first().text().trim();
    const codeM = title.match(/([A-Z]{2,8}-?\d{2,6})/i) || slug.match(/([a-z]{2,8}-?\d{2,6})/i);

    seen.add(slug);
    videos.push({
      slug,
      code: codeM ? codeM[1].toUpperCase() : `XSZ-${videos.length + 1}`,
      title,
      thumbnail: validThumb,
      duration,
      url: absUrl,
    });
  });

  const hasNext = $('a.next, .pagination a[rel="next"], .nav-links .next').length > 0;
  return {
    videos,
    pagination: {
      currentPage,
      hasNext,
      hasPrev: currentPage > 1,
    },
  };
}

export function parseXszavDetailFromHtml(
  html: string,
  sourceUrl: string,
): ExtractedVideoDetail {
  const base = extractStreamsFromHtml(html, sourceUrl);
  return {
    ...base,
    maker: base.maker || 'jp.xsz-av.com',
  };
}

// --- niji-gazo.com (Video stream + Base64 gallery hybrid) ---

export function parseNijigazoListFromHtml(
  html: string,
  currentPage = 1,
): { items: MangaCardItem[]; pagination: PaginationInfo } {
  const $ = cheerio.load(html);
  const items: MangaCardItem[] = [];
  const seen = new Set<string>();

  $('article, .entry-card, .post, .post-list .item').each((_i, el) => {
    const $art = $(el);
    const $link = $art.find('h2 a, h3 a, .entry-title a, a[href]').first();
    const rawHref = $link.attr('href') ?? '';
    const absUrl = toAbsoluteUrl(rawHref, 'https://niji-gazo.com');
    if (!absUrl || !isSafeHttpUrl(absUrl) || seen.has(absUrl)) return;
    if (/\/(category|tag|page)\//i.test(absUrl)) return;

    const $img = $art.find('img').first();
    const rawThumb =
      $img.attr('data-src') ||
      $img.attr('data-lazy-src') ||
      $img.attr('data-original') ||
      $img.attr('src') ||
      '';
    const thumbAbs = rawThumb.startsWith('data:')
      ? ''
      : toAbsoluteUrl(rawThumb, 'https://niji-gazo.com');
    const validThumb = thumbAbs && isSafeHttpUrl(thumbAbs) ? thumbAbs : '';

    const title = (
      $link.attr('title')?.trim() ||
      $link.text().trim() ||
      $img.attr('alt')?.trim() ||
      '記事'
    )
      .replace(/\s+/g, ' ')
      .trim();

    const date = $art.find('time').first().text().trim() || undefined;
    const label =
      $art.find('.cat-links a, .category a, .post-categories a').first().text().trim() || undefined;
    const id = absUrl.split('/').filter(Boolean).pop() || `njg-${items.length + 1}`;

    seen.add(absUrl);
    items.push({
      id,
      title,
      thumbnail: validThumb,
      url: absUrl,
      date,
      label,
    });
  });

  let hasNext = $('a.next, a[rel="next"], .nav-links .next').length > 0;
  let maxPage = currentPage;
  $('a[href*="/page/"]').each((_i, el) => {
    const href = $(el).attr('href') ?? '';
    const pm = href.match(/\/page\/(\d+)/);
    if (pm) {
      const p = Number.parseInt(pm[1], 10);
      if (p > maxPage) maxPage = p;
      if (p > currentPage) hasNext = true;
    }
  });

  return {
    items,
    pagination: {
      currentPage,
      hasNext,
      hasPrev: currentPage > 1,
      totalPages: maxPage > currentPage ? maxPage : undefined,
    },
  };
}

export function parseNijigazoDetailFromHtml(
  html: string,
  sourceUrl: string,
): NijigazoDetailResult {
  const $ = cheerio.load(html);
  const streams: ExtractedStream[] = [];
  const seenStreams = new Set<string>();

  const addStream = (rawUrl: string, label: string, type: 'hls' | 'mp4') => {
    const clean = toAbsoluteUrl(rawUrl.replace(/\\\//g, '/').trim(), 'https://niji-gazo.com');
    if (!clean || !isSafeHttpUrl(clean) || seenStreams.has(clean)) return;
    seenStreams.add(clean);
    streams.push({
      label,
      quality: type === 'hls' ? 'HLS' : 'MP4',
      url: clean,
      type,
      sourceType: type === 'hls' ? 'master' : 'direct',
      referer: 'https://niji-gazo.com/',
    });
  };

  $('video source, video').each((_i, el) => {
    const src = $(el).attr('src') || $(el).attr('data-src') || '';
    if (src) {
      addStream(
        src,
        src.includes('.m3u8') ? 'HLS Stream' : 'MP4 Video',
        src.includes('.m3u8') ? 'hls' : 'mp4',
      );
    }
  });

  const mediaRe = /(https?:\/\/[^\s"'<>]+\.(?:m3u8|mp4)(?:\?[^\s"'<>]*)?)/gi;
  let mm: RegExpExecArray | null;
  while ((mm = mediaRe.exec(html)) !== null) {
    const u = mm[1];
    addStream(u, u.includes('.m3u8') ? 'HLS Stream' : 'MP4 Video', u.includes('.m3u8') ? 'hls' : 'mp4');
  }

  const pageUrls: string[] = [];
  const seenImgs = new Set<string>();
  const $scope = $('.entry-content, .post-content, article, main').first();
  ($scope.length > 0 ? $scope.find('img') : $('img')).each((_i, el) => {
    const $img = $(el);
    const raw =
      $img.attr('data-src') ||
      $img.attr('data-lazy-src') ||
      $img.attr('data-original') ||
      $img.attr('src') ||
      '';
    if (!raw || raw.startsWith('data:')) return;
    const abs = toAbsoluteUrl(raw, 'https://niji-gazo.com');
    if (!abs || !isSafeHttpUrl(abs)) return;
    const lower = abs.toLowerCase();
    if (
      lower.includes('logo') ||
      lower.includes('icon') ||
      lower.includes('banner') ||
      lower.includes('fam-8') ||
      lower.includes('i-mobile')
    ) {
      return;
    }
    if (!seenImgs.has(abs)) {
      seenImgs.add(abs);
      pageUrls.push(abs);
    }
  });

  const title = (
    $('h1').first().text().trim() ||
    $('meta[property="og:title"]').attr('content')?.trim() ||
    $('title').text().trim() ||
    '虹画像'
  )
    .replace(/\s*[-|｜]\s*虹.*$/i, '')
    .trim();

  const poster = $('meta[property="og:image"]').attr('content')?.trim() || pageUrls[0] || '';
  const tags: string[] = [];
  $('a[href*="/tag/"], a[href*="/category/"]').each((_i, el) => {
    const t = $(el).text().trim();
    if (t && !tags.includes(t) && tags.length < 16) tags.push(t);
  });

  const slug = sourceUrl.split('/').filter(Boolean).pop() || 'nijigazo';

  return {
    mode: streams.length > 0 ? 'video' : 'gallery',
    video: {
      slug,
      code: `NJG-${slug.slice(0, 8).toUpperCase()}`,
      title,
      poster: isSafeHttpUrl(poster) ? poster : '',
      duration: '',
      releaseDate: '',
      actresses: [],
      genres: tags.map((t) => ({ slug: t, name: t, url: sourceUrl })),
      maker: 'niji-gazo.com',
      description: $('meta[name="description"]').attr('content')?.trim() ?? '',
      sourceUrl,
      streams,
    },
    manga: {
      title,
      url: sourceUrl,
      artist: tags[0],
      tags,
      pageUrls,
      referer: 'https://niji-gazo.com/',
    },
  };
}

// --- エチケン (https://www.h-ken.net/txt/) ---

export function parseHkenListFromHtml(
  html: string,
  currentPage = 1,
): { items: NovelCardItem[]; pagination: PaginationInfo } {
  const $ = cheerio.load(html);
  const items: NovelCardItem[] = [];
  const seen = new Set<string>();

  const pushItem = (
    href: string,
    title: string,
    opts: {
      author?: string;
      category?: string;
      excerpt?: string;
      date?: string;
      readTime?: string;
      thumbnail?: string;
    } = {},
  ) => {
    const absUrl = toAbsoluteUrl(href, 'https://www.h-ken.net');
    const idMatch = absUrl.match(/\/txt\/contents\/(\d+)/);
    if (!idMatch) return;
    const id = idMatch[1];
    if (seen.has(id)) return;
    const cleanTitle = title.replace(/\s+/g, ' ').trim();
    if (!cleanTitle || cleanTitle === '続きを読む' || cleanTitle === 'もっと見る') return;

    seen.add(id);
    items.push({
      id,
      site: 'hken',
      title: cleanTitle,
      author: opts.author?.replace(/\s+/g, ' ').trim() || undefined,
      category: opts.category?.replace(/\s+/g, ' ').trim() || undefined,
      excerpt: opts.excerpt?.replace(/\s+/g, ' ').trim() || undefined,
      date: opts.date?.replace(/\s+/g, ' ').trim() || undefined,
      thumbnail: opts.thumbnail || undefined,
      url: `https://www.h-ken.net/txt/contents/${id}/`,
      readTime: opts.readTime?.replace(/\s+/g, ' ').trim() || undefined,
    });
  };

  $('li.searchRow').each((_i, el) => {
    const $li = $(el);
    const $a = $li.find('a[href*="/txt/contents/"]').first();
    pushItem($a.attr('href') ?? '', $a.text(), {
      author: $li.find('a[href*="/txt/user/"], .searchAuthor').first().text(),
      category: $li.find('a[href*="/txt/search/"], .searchCate').first().text(),
      excerpt: $li.find('.searchOutline, .contentsLead, p').not(':has(a)').first().text(),
      date: $li.find('.searchDate').first().text(),
    });
  });

  $('a.rankTitle[href*="/txt/contents/"]').each((_i, el) => {
    const $a = $(el);
    const $row = $a.closest('li, .rankBox, tr, div');
    const $img = $row.find('img').first();
    const rawThumb = $img.attr('data-src') || $img.attr('src') || '';
    const thumbAbs =
      rawThumb && !rawThumb.startsWith('data:') ? toAbsoluteUrl(rawThumb, 'https://www.h-ken.net') : '';
    pushItem($a.attr('href') ?? '', $a.text(), {
      author: $row.find('a[href*="/txt/user/"], .rankAuthor').first().text(),
      category: $row.find('.rankCate, .contentsCate').first().text(),
      excerpt: $row.find('.rankLead, .rankText, .contentsLead').first().text(),
      thumbnail: thumbAbs && isSafeHttpUrl(thumbAbs) ? thumbAbs : undefined,
    });
  });

  $('p.contentsListTitle a[href*="/txt/contents/"], a[href*="/txt/contents/"]').each((_i, el) => {
    const $a = $(el);
    const href = $a.attr('href') ?? '';
    if (!/\/txt\/contents\/\d+\/?$/.test(href) && !/\/txt\/contents\/\d+\//.test(href)) return;
    const $row = $a.closest('li, .ydBestMain, .contentsBox, div');
    const $img = $row.find('img').first();
    const rawThumb = $img.attr('data-src') || $img.attr('src') || '';
    const thumbAbs =
      rawThumb && !rawThumb.startsWith('data:') ? toAbsoluteUrl(rawThumb, 'https://www.h-ken.net') : '';
    pushItem(href, $a.text(), {
      author: $row.find('a[href*="/txt/user/"], .contentsListAuthor').first().text(),
      category: $row.find('.contentsListCate').first().text(),
      excerpt: $row.find('.contentsListOutline, .ydBestTxt').first().text(),
      thumbnail: thumbAbs && isSafeHttpUrl(thumbAbs) ? thumbAbs : undefined,
    });
  });

  const hasNext =
    items.length >= 20 &&
    $('a:contains("次"), .pager a[href*="page"], a[href*="ranking/"]').length > 0;

  return {
    items,
    pagination: {
      currentPage,
      hasNext,
      hasPrev: currentPage > 1,
    },
  };
}

export function parseHkenDetailPageFromHtml(
  html: string,
  sourceUrl: string,
): NovelDetailResult & { maxPage: number } {
  const $ = cheerio.load(html);
  const idMatch = sourceUrl.match(/\/txt\/contents\/(\d+)/);
  const id = idMatch ? idMatch[1] : 'hken';

  const title = (
    $('h1.contentsTitle, h1, .contentsName').first().text().trim() ||
    $('meta[property="og:title"]').attr('content')?.trim() ||
    $('title').text().trim() ||
    `作品 #${id}`
  )
    .replace(/\s*[|｜-]\s*エチケン.*$/i, '')
    .replace(/\s+/g, ' ')
    .trim();

  const author = $('a[href*="/txt/user/"]').first().text().trim() || undefined;
  const category =
    $('.contentsCategory a, a[href*="/txt/category/"]').first().text().trim() || undefined;
  const tags: string[] = [];
  $('.contentsTag a, a[href*="searchTag="]').each((_i, el) => {
    const t = $(el).text().trim();
    if (t && !tags.includes(t) && tags.length < 20) tags.push(t);
  });

  let maxPage = 1;
  const maxPageM = html.match(/maxPage\s*:\s*(\d+)/);
  if (maxPageM) {
    maxPage = Math.max(1, Math.min(12, Number.parseInt(maxPageM[1], 10) || 1));
  }
  $(`a[href*="/txt/contents/${id}/page_"]`).each((_i, el) => {
    const href = $(el).attr('href') ?? '';
    const pm = href.match(/page_(\d+)/);
    if (pm) {
      const p = Number.parseInt(pm[1], 10);
      if (p > maxPage && p <= 12) maxPage = p;
    }
  });

  const blocks: NovelBlock[] = [];
  const $box = $('.sentenceBox, #contentsBody, .novelBody').first().clone();
  $box
    .find('script, noscript, style, .adFrame, .hosokuBox, .sdSwBox, #sdFloat, #readPositionBar, .ad')
    .remove();

  const walkNode = (el: Parameters<typeof $>[0]) => {
    const $el = $(el);
    const tag = String((el as { tagName?: string })?.tagName || '').toLowerCase();
    if (tag === 'img') {
      const raw = $el.attr('data-src') || $el.attr('src') || '';
      if (!raw || raw.startsWith('data:')) return;
      const abs = toAbsoluteUrl(raw, 'https://www.h-ken.net');
      if (abs && isSafeHttpUrl(abs) && !/fam-8|i-mobile|ad\.|doubleclick|banner/i.test(abs)) {
        blocks.push({ type: 'image', url: abs });
      }
      return;
    }

    if (tag === 'p' || tag === 'h2' || tag === 'h3' || tag === 'h4' || tag === 'blockquote') {
      $el.find('img').each((_idx, imgEl) => {
        const raw = $(imgEl).attr('data-src') || $(imgEl).attr('src') || '';
        if (!raw || raw.startsWith('data:')) return;
        const abs = toAbsoluteUrl(raw, 'https://www.h-ken.net');
        if (abs && isSafeHttpUrl(abs) && !/fam-8|i-mobile|ad\.|doubleclick|banner/i.test(abs)) {
          blocks.push({ type: 'image', url: abs });
        }
      });
      $el.find('br').replaceWith('\n');
      const txt = $el.text().replace(/\r/g, '').trim();
      if (txt) blocks.push({ type: 'text', text: txt });
      return;
    }

    $el.children().each((_idx, child) => {
      walkNode(child);
    });
  };

  if ($box.length > 0) {
    $box.children().each((_idx, child) => {
      walkNode(child);
    });
  }

  return {
    id,
    site: 'hken',
    title,
    author,
    category,
    url: `https://www.h-ken.net/txt/contents/${id}/`,
    tags,
    blocks,
    maxPage,
  };
}

// --- みんなのエッチ体験 (https://min-h.com/) ---

export function parseMinhListFromHtml(
  html: string,
  currentPage = 1,
): { items: NovelCardItem[]; pagination: PaginationInfo } {
  const $ = cheerio.load(html);
  const items: NovelCardItem[] = [];
  const seen = new Set<string>();

  $('li.p-postList__item, article').each((_i, el) => {
    const $item = $(el);
    const $link = $item.find('a.p-postList__link, h2 a, h3 a').first();
    const rawHref = $link.attr('href') ?? '';
    const absUrl = toAbsoluteUrl(rawHref, 'https://min-h.com');
    if (!absUrl || !isSafeHttpUrl(absUrl) || seen.has(absUrl)) return;

    const $img = $item.find('.c-postThumb__img, img').first();
    const rawThumb =
      $img.attr('data-src') ||
      $img.attr('data-lazy-src') ||
      $img.attr('src') ||
      '';
    const thumbAbs = rawThumb.startsWith('data:') ? '' : toAbsoluteUrl(rawThumb, 'https://min-h.com');
    const validThumb = thumbAbs && isSafeHttpUrl(thumbAbs) ? thumbAbs : undefined;

    const title = (
      $item.find('.c-postTitle__ttl, h2, h3').first().text().trim() ||
      $link.attr('title')?.trim() ||
      '体験談'
    )
      .replace(/\s+/g, ' ')
      .trim();

    const date =
      $item.find('time').first().attr('datetime')?.slice(0, 10) ||
      $item.find('time').first().text().trim() ||
      undefined;
    const category =
      $item.find('.p-postList__cat, .c-categoryList__link').first().text().trim() || undefined;
    const excerpt =
      $item.find('.p-postList__excerpt').first().text().replace(/\s+/g, ' ').trim() || undefined;
    const id = absUrl.split('/').filter(Boolean).pop() || `minh-${items.length + 1}`;

    seen.add(absUrl);
    items.push({
      id,
      site: 'minh',
      title,
      category,
      excerpt,
      date,
      thumbnail: validThumb,
      url: absUrl,
    });
  });

  let hasNext = $('.c-pagination a.next, a[rel="next"]').length > 0;
  let maxPage = currentPage;
  $('.c-pagination a, a[href*="/page/"]').each((_i, el) => {
    const href = $(el).attr('href') ?? '';
    const pm = href.match(/\/page\/(\d+)/);
    if (pm) {
      const p = Number.parseInt(pm[1], 10);
      if (p > maxPage) maxPage = p;
      if (p > currentPage) hasNext = true;
    }
  });

  return {
    items,
    pagination: {
      currentPage,
      hasNext,
      hasPrev: currentPage > 1,
      totalPages: maxPage > currentPage ? maxPage : undefined,
    },
  };
}

export function parseMinhDetailFromHtml(
  html: string,
  sourceUrl: string,
): NovelDetailResult {
  const $ = cheerio.load(html);
  const id = sourceUrl.split('/').filter(Boolean).pop() || 'minh';

  const title = (
    $('h1.c-postTitle__ttl, h1').first().text().trim() ||
    $('meta[property="og:title"]').attr('content')?.trim() ||
    $('title').text().trim() ||
    '体験談'
  )
    .replace(/\s*[|｜-]\s*みんなのエッチ体験.*$/i, '')
    .replace(/\s+/g, ' ')
    .trim();

  const category = $('.c-categoryList__link, .p-breadcrumb a').last().text().trim() || undefined;
  const date =
    $('time').first().attr('datetime')?.slice(0, 10) || $('time').first().text().trim() || undefined;
  const tags: string[] = [];
  $('.c-tagList__link, a[href*="/tag/"]').each((_i, el) => {
    const t = $(el).text().replace(/^#/, '').trim();
    if (t && !tags.includes(t) && tags.length < 20) tags.push(t);
  });

  const blocks: NovelBlock[] = [];
  const $content = $('.post_content, .entry-content, article .p-entry__body').first().clone();
  $content
    .find('script, style, noscript, .ad_info, .swell-block-ad, .p-toc, .c-shareBtns, .p-authorBox, .p-relatedPosts')
    .remove();

  const isAdOrTracker = (imgUrl: string, wAttr?: string, hAttr?: string): boolean => {
    const w = Number.parseInt(wAttr ?? '', 10);
    const h = Number.parseInt(hAttr ?? '', 10);
    if ((w > 0 && w <= 4) || (h > 0 && h <= 4)) return true;
    return /fam-8\.net|i-mobile|accesstrade|a8\.net|dmm\.co\.jp|x\.min-h\.com|doubleclick|googlesyndication/i.test(
      imgUrl,
    );
  };

  const pushImage = (imgEl: Parameters<typeof $>[0]) => {
    const $img = $(imgEl);
    const raw =
      $img.attr('data-src') ||
      $img.attr('data-lazy-src') ||
      $img.attr('src') ||
      '';
    if (!raw || raw.startsWith('data:')) return;
    const abs = toAbsoluteUrl(raw, 'https://min-h.com');
    if (!abs || !isSafeHttpUrl(abs) || isAdOrTracker(abs, $img.attr('width'), $img.attr('height'))) {
      return;
    }
    blocks.push({ type: 'image', url: abs });
  };

  $content.children().each((_idx, el) => {
    const $el = $(el);
    const tag = (el.tagName || '').toLowerCase();
    if (tag === 'img') {
      pushImage(el);
      return;
    }
    if (
      tag === 'figure' ||
      tag === 'div' ||
      tag === 'p' ||
      tag === 'blockquote' ||
      tag === 'h2' ||
      tag === 'h3' ||
      tag === 'h4'
    ) {
      $el.find('img').each((_j, imgEl) => pushImage(imgEl));
      $el.find('br').replaceWith('\n');
      const txt = $el.text().replace(/\r/g, '').trim();
      if (txt) {
        blocks.push({ type: 'text', text: txt });
      }
    }
  });

  return {
    id,
    site: 'minh',
    title,
    category,
    date,
    url: sourceUrl,
    tags,
    blocks,
  };
}
