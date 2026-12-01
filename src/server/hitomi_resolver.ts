import crypto from 'node:crypto';
import type { MangaCardItem, MangaDetail, PaginationInfo } from '../types.ts';

export type HitomiFetchTextFn = (
  url: string,
  headers?: Record<string, string>,
) => Promise<{ ok: boolean; status: number; text: string; finalUrl?: string }>;

export type HitomiFetchBinaryFn = (
  url: string,
  headers?: Record<string, string>,
  options?: { timeoutSec?: number; maxBytes?: number },
) => Promise<{
  ok: boolean;
  status: number;
  buffer: Buffer;
  contentType?: string;
  contentRange?: string;
}>;

export interface HitomiGg {
  defaultO: number;
  altO: number;
  b: string;
  cases: Set<number>;
  fetchedAt: number;
}

export interface HitomiFileEntry {
  hash: string;
  name: string;
  haswebp?: number;
  hasavif?: number;
  width?: number;
  height?: number;
}

export interface HitomiGalleryInfo {
  id: number | string;
  title: string;
  japanese_title?: string | null;
  type?: string;
  language?: string;
  date?: string;
  artists?: Array<{ artist: string }>;
  groups?: Array<{ group: string }>;
  tags?: Array<{ tag: string; female?: string | number; male?: string | number }>;
  files?: HitomiFileEntry[];
}

export const HITOMI_REFERER = 'https://hitomi.la/';
const HITOMI_LTN_BASE = 'https://ltn.gold-usergeneratedcontent.net';
const HITOMI_PAGE_SIZE = 12;

const CATEGORY_TO_NOZOMI: Record<string, string> = {
  index: 'index-japanese.nozomi',
  popular_today: 'popular/today-japanese.nozomi',
  popular_week: 'popular/week-japanese.nozomi',
  popular_month: 'popular/month-japanese.nozomi',
  doujinshi: 'type/doujinshi-japanese.nozomi',
  manga: 'type/manga-japanese.nozomi',
  artistcg: 'type/artistcg-japanese.nozomi',
};

let ggCache: HitomiGg | null = null;
let versionCache: { version: string; fetchedAt: number } | null = null;

function parseGgScript(js: string): HitomiGg {
  const defaultMatch = js.match(/var\s+o\s*=\s*(\d+)/);
  const altMatch = js.match(/o\s*=\s*(\d+)\s*;\s*break/);
  const bMatch = js.match(/b:\s*['"]([^'"]+)['"]/);

  const cases = new Set<number>();
  const caseRegex = /case\s+(\d+)\s*:/g;
  let m: RegExpExecArray | null;
  while ((m = caseRegex.exec(js)) !== null) {
    const val = Number.parseInt(m[1], 10);
    if (Number.isFinite(val)) cases.add(val);
  }

  let b = bMatch?.[1]?.trim() || '';
  if (b && !b.endsWith('/')) b += '/';

  return {
    defaultO: defaultMatch ? Number.parseInt(defaultMatch[1], 10) : 0,
    altO: altMatch ? Number.parseInt(altMatch[1], 10) : 1,
    b,
    cases,
    fetchedAt: Date.now(),
  };
}

export async function fetchHitomiGg(fetchText: HitomiFetchTextFn): Promise<HitomiGg> {
  if (ggCache && Date.now() - ggCache.fetchedAt < 10 * 60 * 1000) {
    return ggCache;
  }
  const res = await fetchText(`${HITOMI_LTN_BASE}/gg.js`, {
    Referer: HITOMI_REFERER,
  });
  if (!res.ok || !res.text) {
    if (ggCache) return ggCache;
    throw new Error(`Hitomi gg.js 取得に失敗しました (HTTP ${res.status})`);
  }
  ggCache = parseGgScript(res.text);
  return ggCache;
}

function ggM(gg: HitomiGg, g: number): number {
  return gg.cases.has(g) ? gg.altO : gg.defaultO;
}

function ggS(hash: string): string {
  const m = /(..)(.)$/.exec(hash);
  if (!m) return '0';
  return String(Number.parseInt(m[2] + m[1], 16));
}

export function buildHitomiThumbUrl(hash: string, gg: HitomiGg): string {
  if (!hash || hash.length < 3) return '';
  const s = ggS(hash);
  const g = Number.parseInt(s, 10);
  const sub = ggM(gg, g) === 0 ? 'a' : 'b';
  return `https://${sub}tn.gold-usergeneratedcontent.net/webpbigtn/${hash.slice(-1)}/${hash.slice(-3, -1)}/${hash}.webp`;
}

export function buildHitomiPageUrl(file: HitomiFileEntry, gg: HitomiGg): string {
  if (!file.hash || file.hash.length < 3) return '';
  const m = /(..)(.)$/.exec(file.hash);
  if (!m) return '';
  const g = Number.parseInt(m[2] + m[1], 16);
  const o = ggM(gg, g);
  const s = ggS(file.hash);
  const b = gg.b.endsWith('/') ? gg.b : `${gg.b}/`;

  if (file.haswebp) {
    return `https://w${1 + o}.gold-usergeneratedcontent.net/${b}${s}/${file.hash}.webp`;
  }
  if (file.hasavif) {
    return `https://a${1 + o}.gold-usergeneratedcontent.net/${b}${s}/${file.hash}.avif`;
  }
  const ext = (file.name.split('.').pop() || 'jpg').toLowerCase();
  return `https://${String.fromCharCode(97 + o)}a.gold-usergeneratedcontent.net/images/${b}${s}/${file.hash}.${ext}`;
}

function parseInt32ArrayBigEndian(buf: Buffer): number[] {
  const count = Math.floor(buf.length / 4);
  const ids: number[] = [];
  for (let i = 0; i < count; i++) {
    ids.push(buf.readInt32BE(i * 4));
  }
  return ids;
}

function parseTotalFromContentRange(contentRange?: string): number | undefined {
  if (!contentRange) return undefined;
  const m = contentRange.match(/\/(\d+)\s*$/);
  if (!m) return undefined;
  const totalBytes = Number.parseInt(m[1], 10);
  if (!Number.isFinite(totalBytes) || totalBytes <= 0) return undefined;
  return Math.floor(totalBytes / 4);
}

export function extractHitomiId(input: string): number | null {
  const trimmed = input.trim();
  if (/^\d{4,9}$/.test(trimmed)) {
    return Number.parseInt(trimmed, 10);
  }
  const match =
    trimmed.match(
      /hitomi\.la\/(?:doujinshi|manga|cg|gamecg|anime|imageset|reader)\/[^\s?#]*?-(\d{4,9})\.html/i,
    ) ||
    trimmed.match(/hitomi\.la\/(?:galleries|reader)\/(\d{4,9})(?:\.html)?/i);
  if (match?.[1]) {
    return Number.parseInt(match[1], 10);
  }
  return null;
}

async function fetchGalleriesIndexVersion(fetchText: HitomiFetchTextFn): Promise<string> {
  if (versionCache && Date.now() - versionCache.fetchedAt < 5 * 60 * 1000) {
    return versionCache.version;
  }
  const res = await fetchText(`${HITOMI_LTN_BASE}/galleriesindex/version`, {
    Referer: HITOMI_REFERER,
  });
  if (!res.ok || !res.text.trim()) {
    throw new Error('Hitomi 検索インデックスバージョンの取得に失敗しました');
  }
  const version = res.text.trim();
  versionCache = { version, fetchedAt: Date.now() };
  return version;
}

interface BTreeNode {
  keys: Uint8Array[];
  datas: Array<{ offset: number; length: number }>;
  subnodeAddresses: number[];
}

function decodeBTreeNode(buf: Buffer): BTreeNode | null {
  if (buf.length < 8) return null;
  let pos = 0;
  const numKeys = buf.readInt32BE(pos);
  pos += 4;
  if (numKeys < 0 || numKeys > 32) return null;

  const keys: Uint8Array[] = [];
  for (let i = 0; i < numKeys; i++) {
    if (pos + 4 > buf.length) return null;
    const keySize = buf.readInt32BE(pos);
    pos += 4;
    if (keySize <= 0 || keySize > 64 || pos + keySize > buf.length) return null;
    keys.push(new Uint8Array(buf.subarray(pos, pos + keySize)));
    pos += keySize;
  }

  if (pos + 4 > buf.length) return null;
  const numDatas = buf.readInt32BE(pos);
  pos += 4;
  if (numDatas < 0 || numDatas > 32) return null;

  const datas: Array<{ offset: number; length: number }> = [];
  for (let i = 0; i < numDatas; i++) {
    if (pos + 12 > buf.length) return null;
    const offset = Number(buf.readBigUInt64BE(pos));
    pos += 8;
    const length = buf.readInt32BE(pos);
    pos += 4;
    datas.push({ offset, length });
  }

  const subnodeAddresses: number[] = [];
  for (let i = 0; i < 17; i++) {
    if (pos + 8 > buf.length) {
      subnodeAddresses.push(0);
    } else {
      subnodeAddresses.push(Number(buf.readBigUInt64BE(pos)));
      pos += 8;
    }
  }

  return { keys, datas, subnodeAddresses };
}

function compareKeys(target: Uint8Array, nodeKey: Uint8Array): number {
  const len = Math.min(target.length, nodeKey.length);
  for (let i = 0; i < len; i++) {
    if (target[i] < nodeKey[i]) return -1;
    if (target[i] > nodeKey[i]) return 1;
  }
  if (target.length < nodeKey.length) return -1;
  if (target.length > nodeKey.length) return 1;
  return 0;
}

async function lookupTermInBTree(
  term: string,
  version: string,
  fetchBinary: HitomiFetchBinaryFn,
): Promise<number[]> {
  const normalized = term.trim().replace(/_/g, ' ').toLowerCase();
  if (!normalized) return [];

  const digest = crypto.createHash('sha256').update(normalized, 'utf8').digest();
  const targetKey = new Uint8Array(digest.subarray(0, 4));
  const indexUrl = `${HITOMI_LTN_BASE}/galleriesindex/galleries.${version}.index`;
  const dataUrl = `${HITOMI_LTN_BASE}/galleriesindex/galleries.${version}.data`;

  let address = 0;
  let matchedData: { offset: number; length: number } | null = null;

  for (let depth = 0; depth < 12; depth++) {
    const nodeRes = await fetchBinary(
      indexUrl,
      {
        Referer: HITOMI_REFERER,
        Range: `bytes=${address}-${address + 463}`,
      },
      { timeoutSec: 10, maxBytes: 1024 },
    );
    if (!nodeRes.ok || nodeRes.buffer.length === 0) break;

    const node = decodeBTreeNode(nodeRes.buffer);
    if (!node || node.keys.length === 0) break;

    let nextAddr = 0;
    let decided = false;

    for (let i = 0; i < node.keys.length; i++) {
      const cmp = compareKeys(targetKey, node.keys[i]);
      if (cmp === 0) {
        matchedData = node.datas[i] ?? null;
        decided = true;
        break;
      }
      if (cmp < 0) {
        nextAddr = node.subnodeAddresses[i] ?? 0;
        decided = true;
        break;
      }
    }

    if (matchedData) break;
    if (!decided) {
      nextAddr = node.subnodeAddresses[node.keys.length] ?? 0;
    }
    if (!nextAddr) break;
    address = nextAddr;
  }

  if (!matchedData || matchedData.length <= 4 || matchedData.length > 4 * 1024 * 1024) {
    return [];
  }

  const dataRes = await fetchBinary(
    dataUrl,
    {
      Referer: HITOMI_REFERER,
      Range: `bytes=${matchedData.offset}-${matchedData.offset + matchedData.length - 1}`,
    },
    { timeoutSec: 12, maxBytes: 5 * 1024 * 1024 },
  );
  if (!dataRes.ok || dataRes.buffer.length < 4) return [];

  const count = dataRes.buffer.readInt32BE(0);
  const available = Math.floor((dataRes.buffer.length - 4) / 4);
  const n = Math.min(Math.max(0, count), available);
  const ids: number[] = [];
  for (let i = 0; i < n; i++) {
    ids.push(dataRes.buffer.readInt32BE(4 + i * 4));
  }
  return ids;
}

async function lookupNamespaceNozomi(
  token: string,
  fetchBinary: HitomiFetchBinaryFn,
): Promise<number[] | null> {
  const colonIdx = token.indexOf(':');
  if (colonIdx <= 0) return null;
  const ns = token.slice(0, colonIdx).toLowerCase();
  const rawVal = token.slice(colonIdx + 1).replace(/_/g, ' ').trim().toLowerCase();
  if (!rawVal) return null;

  let nozomiPath = '';
  if (ns === 'female' || ns === 'male') {
    nozomiPath = `tag/${encodeURIComponent(`${ns}:${rawVal}`)}-japanese.nozomi`;
  } else if (ns === 'tag') {
    nozomiPath = `tag/${encodeURIComponent(rawVal)}-japanese.nozomi`;
  } else if (
    ns === 'artist' ||
    ns === 'series' ||
    ns === 'group' ||
    ns === 'character' ||
    ns === 'type'
  ) {
    nozomiPath = `${ns}/${encodeURIComponent(rawVal)}-japanese.nozomi`;
  } else if (ns === 'language') {
    nozomiPath = `index-${encodeURIComponent(rawVal)}.nozomi`;
  } else {
    return null;
  }

  const res = await fetchBinary(
    `${HITOMI_LTN_BASE}/${nozomiPath}`,
    {
      Referer: HITOMI_REFERER,
      Range: 'bytes=0-199999',
    },
    { timeoutSec: 12, maxBytes: 2 * 1024 * 1024 },
  );
  if (!res.ok || res.buffer.length < 4) return [];
  return parseInt32ArrayBigEndian(res.buffer);
}

async function searchHitomiIds(
  query: string,
  fetchText: HitomiFetchTextFn,
  fetchBinary: HitomiFetchBinaryFn,
): Promise<number[]> {
  const directId = extractHitomiId(query);
  if (directId !== null) {
    return [directId];
  }

  const tokens = query
    .trim()
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 4);
  if (tokens.length === 0) return [];

  let version: string | null = null;
  const termSets: number[][] = [];

  for (const token of tokens) {
    const nsResult = await lookupNamespaceNozomi(token, fetchBinary);
    if (nsResult !== null) {
      termSets.push(nsResult);
      continue;
    }
    if (!version) {
      version = await fetchGalleriesIndexVersion(fetchText);
    }
    const ids = await lookupTermInBTree(token, version, fetchBinary);
    termSets.push(ids);
  }

  if (termSets.length === 0) return [];

  let common = new Set<number>(termSets[0]);
  for (let i = 1; i < termSets.length; i++) {
    const next = new Set<number>();
    for (const id of termSets[i]) {
      if (common.has(id)) next.add(id);
    }
    common = next;
  }

  return Array.from(common).sort((a, b) => b - a);
}

async function listHitomiIdsByCategory(
  category: string,
  page: number,
  perPage: number,
  fetchBinary: HitomiFetchBinaryFn,
): Promise<{ ids: number[]; totalCount?: number }> {
  const path = CATEGORY_TO_NOZOMI[category] ?? CATEGORY_TO_NOZOMI.index;
  const startByte = (page - 1) * perPage * 4;
  const endByte = page * perPage * 4 - 1;

  const res = await fetchBinary(
    `${HITOMI_LTN_BASE}/${path}`,
    {
      Referer: HITOMI_REFERER,
      Range: `bytes=${startByte}-${endByte}`,
    },
    { timeoutSec: 12, maxBytes: 512 * 1024 },
  );
  if (!res.ok || res.buffer.length < 4) {
    return { ids: [] };
  }
  return {
    ids: parseInt32ArrayBigEndian(res.buffer),
    totalCount: parseTotalFromContentRange(res.contentRange),
  };
}

export async function fetchHitomiGalleryInfo(
  id: number,
  fetchText: HitomiFetchTextFn,
): Promise<HitomiGalleryInfo | null> {
  const res = await fetchText(`${HITOMI_LTN_BASE}/galleries/${id}.js`, {
    Referer: HITOMI_REFERER,
  });
  if (!res.ok || !res.text) return null;
  const jsonStr = res.text.replace(/^\s*var\s+galleryinfo\s*=\s*/, '').trim();
  try {
    return JSON.parse(jsonStr) as HitomiGalleryInfo;
  } catch {
    return null;
  }
}

async function fetchGalleriesIndexSafe(
  id: number,
  fetchText: HitomiFetchTextFn,
): Promise<HitomiGalleryInfo | null> {
  try {
    return await fetchHitomiGalleryInfo(id, fetchText);
  } catch {
    return null;
  }
}

export async function browseHitomi(
  opts: { category?: string; q?: string; page?: number },
  fetchText: HitomiFetchTextFn,
  fetchBinary: HitomiFetchBinaryFn,
): Promise<{ items: MangaCardItem[]; pagination: PaginationInfo }> {
  const category = (opts.category ?? 'index').trim() || 'index';
  const q = (opts.q ?? '').trim();
  const page = Math.max(1, opts.page ?? 1);

  const gg = await fetchHitomiGg(fetchText);
  let pageIds: number[] = [];
  let totalCount: number | undefined;

  if (q) {
    const allIds = await searchHitomiIds(q, fetchText, fetchBinary);
    totalCount = allIds.length;
    const offset = (page - 1) * HITOMI_PAGE_SIZE;
    pageIds = allIds.slice(offset, offset + HITOMI_PAGE_SIZE);
  } else {
    const listed = await listHitomiIdsByCategory(
      category,
      page,
      HITOMI_PAGE_SIZE,
      fetchBinary,
    );
    pageIds = listed.ids;
    totalCount = listed.totalCount;
  }

  const infos = await Promise.all(pageIds.map((id) => fetchGalleriesIndexSafe(id, fetchText)));
  const items: MangaCardItem[] = [];

  for (let i = 0; i < pageIds.length; i++) {
    const id = pageIds[i];
    const info = infos[i];
    if (!info) continue;

    const firstFile = info.files?.[0];
    const thumbUrl = firstFile ? buildHitomiThumbUrl(firstFile.hash, gg) : '';
    const title = (info.japanese_title || info.title || `Gallery #${id}`).trim();
    const artist = info.artists?.map((a) => a.artist).filter(Boolean).join(', ');
    const pageCount = info.files?.length ?? 0;
    const typeLabel = info.type ? info.type.toUpperCase() : '';

    items.push({
      id: String(id),
      title,
      thumbnail: thumbUrl,
      url: `https://hitomi.la/reader/${id}.html`,
      date: info.date ? info.date.slice(0, 10) : undefined,
      likes: pageCount > 0 ? `${pageCount}P` : undefined,
      label: artist || typeLabel || undefined,
    });
  }

  const totalPages =
    typeof totalCount === 'number'
      ? Math.max(1, Math.ceil(totalCount / HITOMI_PAGE_SIZE))
      : undefined;
  const hasNext =
    typeof totalPages === 'number'
      ? page < totalPages
      : pageIds.length >= HITOMI_PAGE_SIZE;

  return {
    items,
    pagination: {
      currentPage: page,
      hasPrev: page > 1,
      hasNext,
      totalPages,
    },
  };
}

export async function fetchHitomiDetail(
  idOrUrl: string,
  fetchText: HitomiFetchTextFn,
): Promise<MangaDetail> {
  const id = extractHitomiId(idOrUrl);
  if (!id) {
    throw new Error('有効な Hitomi.la の作品ID または URL を指定してください');
  }
  const [gg, info] = await Promise.all([
    fetchHitomiGg(fetchText),
    fetchHitomiGalleryInfo(id, fetchText),
  ]);
  if (!info) {
    throw new Error(`Hitomi.la 作品 #${id} のメタデータ取得に失敗しました`);
  }

  const files = info.files ?? [];
  const pageUrls = files
    .map((f) => buildHitomiPageUrl(f, gg))
    .filter((u) => Boolean(u));

  const tags = (info.tags ?? []).map((t) => {
    if (t.female) return `♀ ${t.tag}`;
    if (t.male) return `♂ ${t.tag}`;
    return t.tag;
  });

  const artist =
    info.artists?.map((a) => a.artist).filter(Boolean).join(', ') ||
    info.groups?.map((g) => g.group).filter(Boolean).join(', ') ||
    undefined;

  return {
    title: (info.japanese_title || info.title || `Gallery #${id}`).trim(),
    url: `https://hitomi.la/reader/${id}.html`,
    artist,
    tags,
    pageUrls,
    initialImages: [],
    referer: HITOMI_REFERER,
  };
}
