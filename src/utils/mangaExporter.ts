import JSZip from 'jszip';
import type { MangaDetail } from '../types';
import { triggerBlobDownload } from './mp4Downloader';

export type MangaExportFormat = 'cbz' | 'zip' | 'pdf' | 'epub' | 'html' | 'images';
export type MangaImageFormat = 'original' | 'jpeg' | 'png' | 'webp';

export interface MangaExportProgress {
  phase: 'fetching' | 'converting' | 'packaging';
  completed: number;
  total: number;
  detailText: string;
}

export interface DecodedPageAsset {
  index: number;
  ext: string;
  mimeType: string;
  bytes: Uint8Array;
  dataUrl: string;
  width: number;
  height: number;
}

export function sanitizeMangaFilename(raw: string): string {
  const cleaned = raw
    .replace(/[\r\n"/\\<>:*?|]+/g, '_')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 90);
  return cleaned || 'manga';
}

function escapeXml(str: string): string {
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function escapeHtml(str: string): string {
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

export function dataUrlToBytes(dataUrl: string): { mimeType: string; bytes: Uint8Array } {
  const commaIdx = dataUrl.indexOf(',');
  if (commaIdx === -1) {
    throw new Error('無効な画像データです');
  }
  const header = dataUrl.slice(0, commaIdx);
  const b64 = dataUrl.slice(commaIdx + 1);
  const mimeMatch = header.match(/^data:([^;]+);base64$/i);
  const mimeType = (mimeMatch?.[1] || 'image/jpeg').toLowerCase();
  const binary = atob(b64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return { mimeType, bytes };
}

function bytesToDataUrl(bytes: Uint8Array, mimeType: string): string {
  const CHUNK = 0x8000;
  let binary = '';
  for (let i = 0; i < bytes.length; i += CHUNK) {
    binary += String.fromCharCode(...bytes.subarray(i, i + CHUNK));
  }
  return `data:${mimeType};base64,${btoa(binary)}`;
}

export function extFromMime(mimeType: string): string {
  const m = mimeType.toLowerCase();
  if (m.includes('png')) return 'png';
  if (m.includes('webp')) return 'webp';
  if (m.includes('avif')) return 'avif';
  if (m.includes('gif')) return 'gif';
  return 'jpg';
}

async function decodeImageDimensions(
  blob: Blob,
): Promise<{ width: number; height: number; drawSource: CanvasImageSource; cleanup: () => void }> {
  if (typeof createImageBitmap === 'function') {
    try {
      const bitmap = await createImageBitmap(blob);
      return {
        width: bitmap.width || 800,
        height: bitmap.height || 1130,
        drawSource: bitmap,
        cleanup: () => bitmap.close(),
      };
    } catch {
      // Fallback to HTMLImageElement below
    }
  }

  const url = URL.createObjectURL(blob);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('画像のデコードに失敗しました'));
      el.src = url;
    });
    return {
      width: img.naturalWidth || 800,
      height: img.naturalHeight || 1130,
      drawSource: img,
      cleanup: () => URL.revokeObjectURL(url),
    };
  } catch (err) {
    URL.revokeObjectURL(url);
    throw err;
  }
}

export async function convertImageDataUrl(
  dataUrl: string,
  targetFormat: MangaImageFormat,
  needDimensions = false,
): Promise<{
  mimeType: string;
  ext: string;
  bytes: Uint8Array;
  dataUrl: string;
  width: number;
  height: number;
}> {
  const orig = dataUrlToBytes(dataUrl);

  if (targetFormat === 'original' && !needDimensions) {
    return {
      mimeType: orig.mimeType,
      ext: extFromMime(orig.mimeType),
      bytes: orig.bytes,
      dataUrl,
      width: 0,
      height: 0,
    };
  }

  const origBuf = orig.bytes.buffer.slice(
    orig.bytes.byteOffset,
    orig.bytes.byteOffset + orig.bytes.byteLength,
  ) as ArrayBuffer;
  const origBlob = new Blob([origBuf], { type: orig.mimeType });
  const decoded = await decodeImageDimensions(origBlob);

  try {
    const targetMime =
      targetFormat === 'jpeg'
        ? 'image/jpeg'
        : targetFormat === 'png'
          ? 'image/png'
          : targetFormat === 'webp'
            ? 'image/webp'
            : orig.mimeType;

    // If keeping original format and we only needed dimensions, skip canvas re-encode
    if (targetFormat === 'original' || targetMime === orig.mimeType) {
      return {
        mimeType: orig.mimeType,
        ext: extFromMime(orig.mimeType),
        bytes: orig.bytes,
        dataUrl,
        width: decoded.width,
        height: decoded.height,
      };
    }

    const canvas = document.createElement('canvas');
    canvas.width = decoded.width;
    canvas.height = decoded.height;
    const ctx = canvas.getContext('2d');
    if (!ctx) {
      throw new Error('Canvas コンテキストを初期化できませんでした');
    }
    if (targetMime === 'image/jpeg') {
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, canvas.width, canvas.height);
    }
    ctx.drawImage(decoded.drawSource, 0, 0, canvas.width, canvas.height);

    const convertedBlob = await new Promise<Blob>((resolve, reject) => {
      canvas.toBlob(
        (b) => {
          if (b) resolve(b);
          else reject(new Error(`${targetMime} への変換に失敗しました`));
        },
        targetMime,
        targetMime === 'image/png' ? undefined : 0.92,
      );
    });

    const convertedBytes = new Uint8Array(await convertedBlob.arrayBuffer());
    const convertedDataUrl = bytesToDataUrl(convertedBytes, targetMime);

    return {
      mimeType: targetMime,
      ext: extFromMime(targetMime),
      bytes: convertedBytes,
      dataUrl: convertedDataUrl,
      width: decoded.width,
      height: decoded.height,
    };
  } finally {
    decoded.cleanup();
  }
}

export function buildPdfFromJpegs(
  pages: Array<{ bytes: Uint8Array; width: number; height: number }>,
): Blob {
  const encoder = new TextEncoder();
  const chunks: Uint8Array[] = [];
  const offsets: number[] = [0]; // 1-based object offset table
  let byteLength = 0;

  const pushBytes = (arr: Uint8Array) => {
    chunks.push(arr);
    byteLength += arr.byteLength;
  };
  const pushStr = (str: string) => {
    pushBytes(encoder.encode(str));
  };

  pushStr('%PDF-1.4\n%\xFF\xFF\xFF\xFF\n');

  const kidsRefs = pages.map((_, idx) => `${3 + idx * 3} 0 R`).join(' ');

  // Obj 1: Catalog
  offsets[1] = byteLength;
  pushStr('1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n');

  // Obj 2: Pages
  offsets[2] = byteLength;
  pushStr(`2 0 obj\n<< /Type /Pages /Kids [${kidsRefs}] /Count ${pages.length} >>\nendobj\n`);

  for (let i = 0; i < pages.length; i++) {
    const p = pages[i];
    const pageObjId = 3 + i * 3;
    const contentObjId = pageObjId + 1;
    const imgObjId = pageObjId + 2;

    const wPx = Math.max(1, p.width || 800);
    const hPx = Math.max(1, p.height || 1130);
    const wPt = Number((wPx * 0.75).toFixed(2));
    const hPt = Number((hPx * 0.75).toFixed(2));

    offsets[pageObjId] = byteLength;
    pushStr(
      `${pageObjId} 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${wPt} ${hPt}] /Resources << /XObject << /Im0 ${imgObjId} 0 R >> >> /Contents ${contentObjId} 0 R >>\nendobj\n`,
    );

    const contentStream = `q\n${wPt} 0 0 ${hPt} 0 0 cm\n/Im0 Do\nQ\n`;
    const contentBytes = encoder.encode(contentStream);
    offsets[contentObjId] = byteLength;
    pushStr(
      `${contentObjId} 0 obj\n<< /Length ${contentBytes.byteLength} >>\nstream\n`,
    );
    pushBytes(contentBytes);
    pushStr('\nendstream\nendobj\n');

    offsets[imgObjId] = byteLength;
    pushStr(
      `${imgObjId} 0 obj\n<< /Type /XObject /Subtype /Image /Width ${wPx} /Height ${hPx} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${p.bytes.byteLength} >>\nstream\n`,
    );
    pushBytes(p.bytes);
    pushStr('\nendstream\nendobj\n');
  }

  const totalObjs = 3 + pages.length * 3;
  const xrefOffset = byteLength;
  pushStr(`xref\n0 ${totalObjs}\n`);
  pushStr('0000000000 65535 f \n');
  for (let id = 1; id < totalObjs; id++) {
    const offStr = String(offsets[id] ?? 0).padStart(10, '0');
    pushStr(`${offStr} 00000 n \n`);
  }

  pushStr(
    `trailer\n<< /Size ${totalObjs} /Root 1 0 R >>\nstartxref\n${xrefOffset}\n%%EOF\n`,
  );

  const blobParts = chunks.map(
    (c) => c.buffer.slice(c.byteOffset, c.byteOffset + c.byteLength) as ArrayBuffer,
  );
  return new Blob(blobParts, { type: 'application/pdf' });
}

function buildComicInfoXml(manga: MangaDetail, pageCount: number): string {
  const tagsStr = manga.tags.join(', ');
  return [
    '<?xml version="1.0" encoding="utf-8"?>',
    '<ComicInfo xmlns:xsd="http://www.w3.org/2001/XMLSchema" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance">',
    `  <Title>${escapeXml(manga.title)}</Title>`,
    manga.artist ? `  <Writer>${escapeXml(manga.artist)}</Writer>` : '',
    tagsStr ? `  <Tags>${escapeXml(tagsStr)}</Tags>` : '',
    `  <Web>${escapeXml(manga.url)}</Web>`,
    `  <PageCount>${pageCount}</PageCount>`,
    '  <Manga>YesAndRightToLeft</Manga>',
    '</ComicInfo>',
  ]
    .filter(Boolean)
    .join('\n');
}

async function buildEpubBlob(
  manga: MangaDetail,
  assets: DecodedPageAsset[],
): Promise<Blob> {
  const zip = new JSZip();

  // EPUB spec requires mimetype to be the very first entry and uncompressed
  zip.file('mimetype', 'application/epub+zip', { compression: 'STORE' });

  zip.file(
    'META-INF/container.xml',
    `<?xml version="1.0" encoding="UTF-8"?>
<container version="1.0" xmlns="urn:oasis:names:tc:opendocument:xmlns:container">
  <rootfiles>
    <rootfile full-path="OEBPS/content.opf" media-type="application/oebps-package+xml"/>
  </rootfiles>
</container>`,
  );

  zip.file(
    'OEBPS/style.css',
    `html, body {
  margin: 0;
  padding: 0;
  width: 100%;
  height: 100%;
  background: #000000;
  overflow: hidden;
}
.page-wrap {
  width: 100%;
  height: 100%;
  display: flex;
  align-items: center;
  justify-content: center;
}
img {
  max-width: 100%;
  max-height: 100%;
  width: 100%;
  height: 100%;
  object-fit: contain;
  display: block;
}`,
  );

  const padLen = Math.max(3, String(assets.length).length);
  const manifestItems: string[] = [
    '    <item id="nav" href="nav.xhtml" media-type="application/xhtml+xml" properties="nav"/>',
    '    <item id="css" href="style.css" media-type="text/css"/>',
  ];
  const spineItems: string[] = [];
  const navEntries: string[] = [];

  for (let i = 0; i < assets.length; i++) {
    const asset = assets[i];
    const num = String(i + 1).padStart(padLen, '0');
    const imgFilename = `images/${num}.${asset.ext}`;
    const pageFilename = `page-${num}.xhtml`;
    const w = Math.max(1, asset.width || 800);
    const h = Math.max(1, asset.height || 1130);

    zip.file(`OEBPS/${imgFilename}`, asset.bytes, { compression: 'STORE' });
    zip.file(
      `OEBPS/${pageFilename}`,
      `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE html>
<html xmlns="http://www.w3.org/1999/xhtml" xml:lang="ja" lang="ja">
<head>
  <meta charset="UTF-8"/>
  <title>${escapeXml(manga.title)} - ${i + 1}</title>
  <meta name="viewport" content="width=${w}, height=${h}"/>
  <link rel="stylesheet" type="text/css" href="style.css"/>
</head>
<body>
  <div class="page-wrap">
    <img src="${imgFilename}" alt="Page ${i + 1}"/>
  </div>
</body>
</html>`,
    );

    const coverProp = i === 0 ? ' properties="cover-image"' : '';
    manifestItems.push(
      `    <item id="img-${num}" href="${imgFilename}" media-type="${asset.mimeType}"${coverProp}/>`,
    );
    manifestItems.push(
      `    <item id="page-${num}" href="${pageFilename}" media-type="application/xhtml+xml"/>`,
    );
    spineItems.push(`    <itemref idref="page-${num}"/>`);
    navEntries.push(`      <li><a href="${pageFilename}">Page ${i + 1}</a></li>`);
  }

  zip.file(
    'OEBPS/nav.xhtml',
    `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE html>
<html xmlns="http://www.w3.org/1999/xhtml" xmlns:epub="http://www.idpf.org/2007/ops" xml:lang="ja" lang="ja">
<head>
  <meta charset="UTF-8"/>
  <title>目次</title>
</head>
<body>
  <nav epub:type="toc" id="toc">
    <h1>${escapeXml(manga.title)}</h1>
    <ol>
${navEntries.join('\n')}
    </ol>
  </nav>
</body>
</html>`,
  );

  const bookUuid = `urn:uuid:${
    typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
      ? crypto.randomUUID()
      : `${Date.now()}-${Math.random().toString(16).slice(2)}`
  }`;

  zip.file(
    'OEBPS/content.opf',
    `<?xml version="1.0" encoding="UTF-8"?>
<package xmlns="http://www.idpf.org/2007/opf" version="3.0" unique-identifier="bookid" prefix="rendition: http://www.idpf.org/vocab/rendition/#">
  <metadata xmlns:dc="http://purl.org/dc/elements/1.1/">
    <dc:identifier id="bookid">${bookUuid}</dc:identifier>
    <dc:title>${escapeXml(manga.title)}</dc:title>
    <dc:language>ja</dc:language>
    ${manga.artist ? `<dc:creator>${escapeXml(manga.artist)}</dc:creator>` : ''}
    <meta property="dcterms:modified">${new Date().toISOString().replace(/\.\d+Z$/, 'Z')}</meta>
    <meta property="rendition:layout">pre-paginated</meta>
    <meta property="rendition:orientation">auto</meta>
    <meta property="rendition:spread">auto</meta>
  </metadata>
  <manifest>
${manifestItems.join('\n')}
  </manifest>
  <spine page-progression-direction="rtl">
${spineItems.join('\n')}
  </spine>
</package>`,
  );

  return zip.generateAsync({
    type: 'blob',
    mimeType: 'application/epub+zip',
  });
}

function buildStandaloneHtmlBlob(
  manga: MangaDetail,
  assets: DecodedPageAsset[],
): Blob {
  const imgsHtml = assets
    .map(
      (a, idx) =>
        `<figure class="page" data-index="${idx}"><img src="${a.dataUrl}" alt="Page ${idx + 1}" loading="lazy"/></figure>`,
    )
    .join('\n      ');

  const metaParts: string[] = [];
  if (manga.artist) metaParts.push(escapeHtml(manga.artist));
  metaParts.push(`${assets.length} ページ`);
  if (manga.tags.length > 0) metaParts.push(escapeHtml(manga.tags.slice(0, 12).join(' · ')));

  const html = `<!DOCTYPE html>
<html lang="ja">
<head>
  <meta charset="UTF-8"/>
  <meta name="viewport" content="width=device-width, initial-scale=1.0"/>
  <title>${escapeHtml(manga.title)}</title>
  <style>
    :root { color-scheme: dark; }
    body { margin: 0; background: #0a0d14; color: #f4f4f5; font-family: system-ui, -apple-system, sans-serif; }
    header { position: sticky; top: 0; z-index: 10; background: rgba(10,13,20,0.92); backdrop-filter: blur(8px); border-bottom: 1px solid #27272a; padding: 12px 20px; display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 12px; }
    h1 { margin: 0; font-size: 16px; line-height: 1.4; }
    .meta { font-size: 12px; color: #a1a1aa; margin-top: 2px; }
    .controls { display: flex; gap: 8px; }
    button { cursor: pointer; border: 1px solid #3f3f46; background: #18181b; color: #f4f4f5; border-radius: 8px; padding: 6px 12px; font-size: 12px; font-weight: 600; }
    button.active { background: #e11d48; border-color: #e11d48; color: #fff; }
    main { max-width: 900px; margin: 20px auto; padding: 0 12px 48px; }
    figure.page { margin: 0 0 12px; background: #111520; border: 1px solid #27272a; border-radius: 8px; overflow: hidden; }
    figure.page img { display: block; width: 100%; height: auto; }
    body.single figure.page { display: none; }
    body.single figure.page.current { display: block; }
    .pager { display: none; justify-content: center; align-items: center; gap: 12px; margin-bottom: 14px; }
    body.single .pager { display: flex; }
  </style>
</head>
<body>
  <header>
    <div>
      <h1>${escapeHtml(manga.title)}</h1>
      <div class="meta">${metaParts.join(' · ')}</div>
    </div>
    <div class="controls">
      <button id="btn-scroll" class="active" onclick="setMode('scroll')">縦スクロール</button>
      <button id="btn-single" onclick="setMode('single')">1ページ表示</button>
    </div>
  </header>
  <main>
    <div class="pager">
      <button onclick="move(-1)">← 前へ</button>
      <span id="counter">1 / ${assets.length}</span>
      <button onclick="move(1)">次へ →</button>
    </div>
    ${imgsHtml}
  </main>
  <script>
    let idx = 0;
    const pages = Array.from(document.querySelectorAll('figure.page'));
    function render() {
      pages.forEach((el, i) => el.classList.toggle('current', i === idx));
      document.getElementById('counter').textContent = (idx + 1) + ' / ' + pages.length;
    }
    function setMode(mode) {
      document.body.classList.toggle('single', mode === 'single');
      document.getElementById('btn-scroll').classList.toggle('active', mode === 'scroll');
      document.getElementById('btn-single').classList.toggle('active', mode === 'single');
      render();
    }
    function move(d) {
      idx = Math.max(0, Math.min(pages.length - 1, idx + d));
      render();
      window.scrollTo({ top: 0 });
    }
    window.addEventListener('keydown', (e) => {
      if (!document.body.classList.contains('single')) return;
      if (e.key === 'ArrowRight') move(1);
      if (e.key === 'ArrowLeft') move(-1);
    });
  </script>
</body>
</html>`;

  return new Blob([html], { type: 'text/html; charset=utf-8' });
}

export async function exportMangaPackage(options: {
  manga: MangaDetail;
  orderedDataUrls: string[];
  exportFormat: MangaExportFormat;
  imageFormat: MangaImageFormat;
  signal: AbortSignal;
  onProgress: (p: MangaExportProgress) => void;
}): Promise<{ filename: string; sizeBytes: number }> {
  const { manga, orderedDataUrls, exportFormat, imageFormat, signal, onProgress } = options;
  if (orderedDataUrls.length === 0) {
    throw new Error('ダウンロード可能なページ画像がありません');
  }

  const baseName = sanitizeMangaFilename(manga.title);
  const padLen = Math.max(3, String(orderedDataUrls.length).length);

  let targetImgFormat: MangaImageFormat = imageFormat;
  let needDimensions = false;

  if (exportFormat === 'pdf') {
    targetImgFormat = 'jpeg';
    needDimensions = true;
  } else if (exportFormat === 'epub') {
    targetImgFormat = imageFormat === 'png' ? 'png' : 'jpeg';
    needDimensions = true;
  } else if (exportFormat === 'html') {
    targetImgFormat = imageFormat;
  }

  const assets: DecodedPageAsset[] = [];
  for (let i = 0; i < orderedDataUrls.length; i++) {
    if (signal.aborted) {
      throw new DOMException('Aborted', 'AbortError');
    }

    onProgress({
      phase: 'converting',
      completed: i,
      total: orderedDataUrls.length,
      detailText: `ページ ${i + 1} / ${orderedDataUrls.length} を処理中...`,
    });

    const converted = await convertImageDataUrl(
      orderedDataUrls[i],
      targetImgFormat,
      needDimensions,
    );

    assets.push({
      index: i,
      ext: converted.ext,
      mimeType: converted.mimeType,
      bytes: converted.bytes,
      dataUrl: converted.dataUrl,
      width: converted.width,
      height: converted.height,
    });
  }

  if (signal.aborted) {
    throw new DOMException('Aborted', 'AbortError');
  }

  onProgress({
    phase: 'packaging',
    completed: assets.length,
    total: assets.length,
    detailText: `${exportFormat.toUpperCase()} ファイルを生成中...`,
  });

  if (exportFormat === 'images') {
    let totalBytes = 0;
    for (let i = 0; i < assets.length; i++) {
      if (signal.aborted) {
        throw new DOMException('Aborted', 'AbortError');
      }
      const asset = assets[i];
      const num = String(i + 1).padStart(padLen, '0');
      const buf = asset.bytes.buffer.slice(
        asset.bytes.byteOffset,
        asset.bytes.byteOffset + asset.bytes.byteLength,
      ) as ArrayBuffer;
      const blob = new Blob([buf], { type: asset.mimeType });
      totalBytes += blob.size;
      const url = URL.createObjectURL(blob);
      triggerBlobDownload(url, `${baseName}_${num}.${asset.ext}`);
      setTimeout(() => URL.revokeObjectURL(url), 15000);
      await new Promise((r) => setTimeout(r, 120));
    }
    return {
      filename: `${baseName}_001.${assets[0]?.ext || 'jpg'} (${assets.length}枚)`,
      sizeBytes: totalBytes,
    };
  }

  let outBlob: Blob;
  let outFilename: string;

  if (exportFormat === 'cbz' || exportFormat === 'zip') {
    const zip = new JSZip();
    for (let i = 0; i < assets.length; i++) {
      const a = assets[i];
      const num = String(i + 1).padStart(padLen, '0');
      zip.file(`${num}.${a.ext}`, a.bytes, { compression: 'STORE' });
    }
    if (exportFormat === 'cbz') {
      zip.file('ComicInfo.xml', buildComicInfoXml(manga, assets.length));
    }
    outBlob = await zip.generateAsync({
      type: 'blob',
      mimeType:
        exportFormat === 'cbz'
          ? 'application/vnd.comicbook+zip'
          : 'application/zip',
    });
    outFilename = `${baseName}.${exportFormat}`;
  } else if (exportFormat === 'pdf') {
    outBlob = buildPdfFromJpegs(
      assets.map((a) => ({ bytes: a.bytes, width: a.width, height: a.height })),
    );
    outFilename = `${baseName}.pdf`;
  } else if (exportFormat === 'epub') {
    outBlob = await buildEpubBlob(manga, assets);
    outFilename = `${baseName}.epub`;
  } else {
    outBlob = buildStandaloneHtmlBlob(manga, assets);
    outFilename = `${baseName}.html`;
  }

  const blobUrl = URL.createObjectURL(outBlob);
  triggerBlobDownload(blobUrl, outFilename);
  setTimeout(() => URL.revokeObjectURL(blobUrl), 60000);

  return {
    filename: outFilename,
    sizeBytes: outBlob.size,
  };
}

export async function downloadSingleMangaPage(options: {
  title: string;
  pageNumber: number;
  totalPages: number;
  dataUrl: string;
  imageFormat: MangaImageFormat;
}): Promise<string> {
  const padLen = Math.max(3, String(options.totalPages).length);
  const num = String(options.pageNumber).padStart(padLen, '0');
  const baseName = sanitizeMangaFilename(options.title);

  const converted = await convertImageDataUrl(options.dataUrl, options.imageFormat, false);
  const buf = converted.bytes.buffer.slice(
    converted.bytes.byteOffset,
    converted.bytes.byteOffset + converted.bytes.byteLength,
  ) as ArrayBuffer;
  const blob = new Blob([buf], { type: converted.mimeType });
  const filename = `${baseName}_${num}.${converted.ext}`;
  const url = URL.createObjectURL(blob);
  triggerBlobDownload(url, filename);
  setTimeout(() => URL.revokeObjectURL(url), 15000);
  return filename;
}
