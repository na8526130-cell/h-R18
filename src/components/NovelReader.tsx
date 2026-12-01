import JSZip from 'jszip';
import {
  ArrowLeft,
  BookOpenText,
  Check,
  Copy,
  Download,
  FileText,
  Loader2,
} from 'lucide-react';
import { useState } from 'react';
import type { NovelDetail } from '../types';
import { dataUrlToBytes, extFromMime, sanitizeMangaFilename } from '../utils/mangaExporter';
import { triggerBlobDownload } from '../utils/mp4Downloader';

const SAFE_BASE64_IMAGE_RE =
  /^data:image\/(jpeg|jpg|png|webp|gif|avif);base64,[A-Za-z0-9+/=]+$/i;

interface NovelReaderProps {
  novel: NovelDetail | null;
  loading: boolean;
  onBackToList: () => void;
}

function escapeHtml(str: string): string {
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function escapeXml(str: string): string {
  return escapeHtml(str).replace(/'/g, '&apos;');
}

export function NovelReader({ novel, loading, onBackToList }: NovelReaderProps) {
  const [fontSize, setFontSize] = useState<'sm' | 'md' | 'lg'>('md');
  const [lineSpacing, setLineSpacing] = useState<'normal' | 'relaxed'>('relaxed');
  const [copied, setCopied] = useState(false);
  const [exporting, setExporting] = useState<string | null>(null);

  if (loading) {
    return (
      <div className="py-24 flex flex-col items-center justify-center gap-3 text-zinc-400">
        <Loader2 className="w-7 h-7 animate-spin text-rose-500" />
        <span className="text-sm">小説本文と画像を読み込み・Base64変換中...</span>
      </div>
    );
  }

  if (!novel) {
    return (
      <section className="rounded-xl border border-zinc-800/80 bg-[#111520] p-12 text-center space-y-4">
        <BookOpenText className="w-9 h-9 text-zinc-600 mx-auto" />
        <div className="space-y-1">
          <h2 className="text-base font-semibold text-white">小説が選択されていません</h2>
          <p className="text-sm text-zinc-400">
            作品一覧から小説や体験談を選ぶと、全文とBase64画像を表示・保存できます。
          </p>
        </div>
        <button
          type="button"
          onClick={onBackToList}
          className="inline-flex items-center gap-1.5 rounded-lg bg-rose-600 px-4 py-2 text-xs font-semibold text-white hover:bg-rose-500 transition-colors"
        >
          <ArrowLeft className="w-3.5 h-3.5" />
          一覧へ戻る
        </button>
      </section>
    );
  }

  const baseName = sanitizeMangaFilename(novel.title || novel.id);

  const buildPlainText = () => {
    const header = [
      novel.title,
      novel.author ? `作者: ${novel.author}` : '',
      novel.category ? `カテゴリ: ${novel.category}` : '',
      novel.date ? `日付: ${novel.date}` : '',
      novel.tags.length > 0 ? `タグ: ${novel.tags.join(', ')}` : '',
      `出典: ${novel.url}`,
      '',
      '----------------------------------------',
      '',
    ]
      .filter(Boolean)
      .join('\n');
    const body = novel.blocks
      .map((b, i) => (b.type === 'text' ? b.text || '' : `[挿絵 ${i + 1}]`))
      .filter(Boolean)
      .join('\n\n');
    return `${header}${body}\n`;
  };

  const handleCopyText = async () => {
    try {
      await navigator.clipboard.writeText(buildPlainText());
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      // ignore clipboard errors
    }
  };

  const handleExportTxt = () => {
    const blob = new Blob([buildPlainText()], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    triggerBlobDownload(url, `${baseName}.txt`);
    setTimeout(() => URL.revokeObjectURL(url), 5000);
  };

  const handleExportMarkdown = () => {
    const lines: string[] = [`# ${novel.title}`, ''];
    if (novel.author) lines.push(`- 作者: ${novel.author}`);
    if (novel.category) lines.push(`- カテゴリ: ${novel.category}`);
    if (novel.date) lines.push(`- 日付: ${novel.date}`);
    if (novel.tags.length > 0) lines.push(`- タグ: ${novel.tags.join(', ')}`);
    lines.push('', '---', '');
    for (const blk of novel.blocks) {
      if (blk.type === 'text' && blk.text) {
        lines.push(blk.text, '');
      } else if (blk.type === 'image') {
        const src = blk.base64 && SAFE_BASE64_IMAGE_RE.test(blk.base64) ? blk.base64 : blk.url || '';
        if (src) lines.push(`![挿絵](${src})`, '');
      }
    }
    const blob = new Blob([lines.join('\n')], { type: 'text/markdown;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    triggerBlobDownload(url, `${baseName}.md`);
    setTimeout(() => URL.revokeObjectURL(url), 5000);
  };

  const handleExportHtml = () => {
    const bodyHtml = novel.blocks
      .map((blk) => {
        if (blk.type === 'text' && blk.text) {
          return `<p>${escapeHtml(blk.text).replace(/\n/g, '<br/>')}</p>`;
        }
        if (blk.type === 'image') {
          const src = blk.base64 && SAFE_BASE64_IMAGE_RE.test(blk.base64) ? blk.base64 : '';
          if (src) {
            return `<figure><img src="${src}" alt="挿絵" /></figure>`;
          }
        }
        return '';
      })
      .filter(Boolean)
      .join('\n');

    const htmlDoc = `<!DOCTYPE html>
<html lang="ja">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width,initial-scale=1" />
<title>${escapeHtml(novel.title)}</title>
<style>
  body { background:#0a0d14; color:#e4e4e7; font-family: system-ui, sans-serif; line-height:1.85; max-width:760px; margin:0 auto; padding:2rem 1.25rem; }
  h1 { color:#fff; font-size:1.5rem; margin-bottom:0.5rem; }
  .meta { color:#a1a1aa; font-size:0.85rem; margin-bottom:2rem; border-bottom:1px solid #27272a; padding-bottom:1rem; }
  p { margin:0 0 1.25rem; }
  figure { margin:1.5rem 0; text-align:center; }
  img { max-width:100%; height:auto; border-radius:8px; }
</style>
</head>
<body>
<h1>${escapeHtml(novel.title)}</h1>
<div class="meta">
${novel.author ? `<div>作者: ${escapeHtml(novel.author)}</div>` : ''}
${novel.category ? `<div>カテゴリ: ${escapeHtml(novel.category)}</div>` : ''}
${novel.date ? `<div>日付: ${escapeHtml(novel.date)}</div>` : ''}
</div>
${bodyHtml}
</body>
</html>`;

    const blob = new Blob([htmlDoc], { type: 'text/html;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    triggerBlobDownload(url, `${baseName}.html`);
    setTimeout(() => URL.revokeObjectURL(url), 5000);
  };

  const handleExportEpub = async () => {
    setExporting('epub');
    try {
      const zip = new JSZip();
      zip.file('mimetype', 'application/epub+zip', { compression: 'STORE' });
      zip.folder('META-INF')!.file(
        'container.xml',
        `<?xml version="1.0" encoding="UTF-8"?>
<container version="1.0" xmlns="urn:oasis:names:tc:opendocument:xmlns:container">
  <rootfiles>
    <rootfile full-path="OEBPS/content.opf" media-type="application/oebps-package+xml"/>
  </rootfiles>
</container>`,
      );

      const oebps = zip.folder('OEBPS')!;
      const imgFolder = oebps.folder('images')!;
      const imgManifestItems: string[] = [];
      let imgCounter = 0;

      const xhtmlBlocks: string[] = [];
      for (const blk of novel.blocks) {
        if (blk.type === 'text' && blk.text) {
          xhtmlBlocks.push(
            `<p>${escapeXml(blk.text).replace(/\n/g, '<br/>')}</p>`,
          );
        } else if (blk.type === 'image' && blk.base64 && SAFE_BASE64_IMAGE_RE.test(blk.base64)) {
          try {
            const decoded = dataUrlToBytes(blk.base64);
            const ext = extFromMime(decoded.mimeType);
            imgCounter++;
            const fname = `img_${String(imgCounter).padStart(3, '0')}.${ext}`;
            imgFolder.file(fname, decoded.bytes);
            imgManifestItems.push(
              `    <item id="img${imgCounter}" href="images/${fname}" media-type="${escapeXml(decoded.mimeType)}"/>`,
            );
            xhtmlBlocks.push(
              `<div class="imgbox"><img src="images/${fname}" alt="illustration"/></div>`,
            );
          } catch {
            // skip undecodable image
          }
        }
      }

      const bookId = `urn:uuid:${novel.site}-${novel.id}`;
      oebps.file(
        'story.xhtml',
        `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE html>
<html xmlns="http://www.w3.org/1999/xhtml" xml:lang="ja" lang="ja">
<head>
  <meta charset="UTF-8"/>
  <title>${escapeXml(novel.title)}</title>
  <style>
    body { font-family: serif; line-height: 1.8; margin: 1.2em; }
    h1 { font-size: 1.4em; margin-bottom: 0.6em; }
    p { margin: 0 0 1em; text-indent: 1em; }
    .imgbox { text-align: center; margin: 1.2em 0; }
    img { max-width: 100%; height: auto; }
  </style>
</head>
<body>
  <h1>${escapeXml(novel.title)}</h1>
  ${xhtmlBlocks.join('\n  ')}
</body>
</html>`,
      );

      oebps.file(
        'toc.ncx',
        `<?xml version="1.0" encoding="UTF-8"?>
<ncx xmlns="http://www.daisy.org/z3986/2005/ncx/" version="2005-1">
  <head><meta name="dtb:uid" content="${escapeXml(bookId)}"/></head>
  <docTitle><text>${escapeXml(novel.title)}</text></docTitle>
  <navMap>
    <navPoint id="nav1" playOrder="1">
      <navLabel><text>${escapeXml(novel.title)}</text></navLabel>
      <content src="story.xhtml"/>
    </navPoint>
  </navMap>
</ncx>`,
      );

      oebps.file(
        'content.opf',
        `<?xml version="1.0" encoding="UTF-8"?>
<package xmlns="http://www.idpf.org/2007/opf" version="2.0" unique-identifier="BookId">
  <metadata xmlns:dc="http://purl.org/dc/elements/1.1/">
    <dc:title>${escapeXml(novel.title)}</dc:title>
    <dc:creator>${escapeXml(novel.author || novel.site)}</dc:creator>
    <dc:language>ja</dc:language>
    <dc:identifier id="BookId">${escapeXml(bookId)}</dc:identifier>
  </metadata>
  <manifest>
    <item id="ncx" href="toc.ncx" media-type="application/x-dtbncx+xml"/>
    <item id="story" href="story.xhtml" media-type="application/xhtml+xml"/>
${imgManifestItems.join('\n')}
  </manifest>
  <spine toc="ncx">
    <itemref idref="story"/>
  </spine>
</package>`,
      );

      const blob = await zip.generateAsync({ type: 'blob' });
      const url = URL.createObjectURL(blob);
      triggerBlobDownload(url, `${baseName}.epub`);
      setTimeout(() => URL.revokeObjectURL(url), 5000);
    } finally {
      setExporting(null);
    }
  };

  const textSizeClass =
    fontSize === 'sm' ? 'text-sm' : fontSize === 'lg' ? 'text-lg' : 'text-base';
  const lineHeightClass =
    lineSpacing === 'normal' ? 'leading-relaxed' : 'leading-[2]';

  return (
    <section className="mx-auto max-w-4xl space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4 border-b border-zinc-800/80 pb-4">
        <button
          type="button"
          onClick={onBackToList}
          className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-800 bg-[#111520] px-3.5 py-2 text-xs font-medium text-zinc-200 hover:bg-zinc-800 transition-colors whitespace-nowrap"
        >
          <ArrowLeft className="w-3.5 h-3.5" />
          一覧へ戻る
        </button>

        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex items-center rounded-lg border border-zinc-800 bg-[#111520] p-0.5 text-xs">
            {(['sm', 'md', 'lg'] as const).map((sz) => (
              <button
                key={sz}
                type="button"
                onClick={() => setFontSize(sz)}
                className={`rounded-md px-2.5 py-1 font-medium transition-colors ${
                  fontSize === sz ? 'bg-rose-600 text-white' : 'text-zinc-400 hover:text-white'
                }`}
              >
                {sz === 'sm' ? '小' : sz === 'md' ? '中' : '大'}
              </button>
            ))}
          </div>

          <button
            type="button"
            onClick={() =>
              setLineSpacing((prev) => (prev === 'normal' ? 'relaxed' : 'normal'))
            }
            className="rounded-lg border border-zinc-800 bg-[#111520] px-3 py-1.5 text-xs font-medium text-zinc-300 hover:text-white whitespace-nowrap"
          >
            行間: {lineSpacing === 'relaxed' ? '広め' : '標準'}
          </button>

          <button
            type="button"
            onClick={() => void handleCopyText()}
            className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-800 bg-[#111520] px-3 py-1.5 text-xs font-medium text-zinc-200 hover:bg-zinc-800 whitespace-nowrap"
          >
            {copied ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Copy className="w-3.5 h-3.5" />}
            {copied ? 'コピー済み' : '本文コピー'}
          </button>
        </div>
      </div>

      {/* Download Bar */}
      <div className="rounded-xl border border-zinc-800/80 bg-[#111520] p-4 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2 text-xs text-zinc-300">
          <FileText className="w-4 h-4 text-rose-400 shrink-0" />
          <span>保存形式を選択してダウンロード（画像は Base64 埋込対応）</span>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={handleExportTxt}
            className="inline-flex items-center gap-1 rounded-lg border border-zinc-700 bg-zinc-900 px-3 py-1.5 text-xs font-medium text-zinc-200 hover:bg-zinc-800"
          >
            <Download className="w-3 h-3" />
            TXT
          </button>
          <button
            type="button"
            onClick={handleExportHtml}
            className="inline-flex items-center gap-1 rounded-lg bg-rose-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-rose-500"
          >
            <Download className="w-3 h-3" />
            HTML (Base64画像入)
          </button>
          <button
            type="button"
            disabled={exporting === 'epub'}
            onClick={() => void handleExportEpub()}
            className="inline-flex items-center gap-1 rounded-lg border border-zinc-700 bg-zinc-900 px-3 py-1.5 text-xs font-medium text-zinc-200 hover:bg-zinc-800 disabled:opacity-50"
          >
            {exporting === 'epub' ? (
              <Loader2 className="w-3 h-3 animate-spin" />
            ) : (
              <Download className="w-3 h-3" />
            )}
            EPUB
          </button>
          <button
            type="button"
            onClick={handleExportMarkdown}
            className="inline-flex items-center gap-1 rounded-lg border border-zinc-700 bg-zinc-900 px-3 py-1.5 text-xs font-medium text-zinc-200 hover:bg-zinc-800"
          >
            <Download className="w-3 h-3" />
            Markdown
          </button>
        </div>
      </div>

      {/* Article Container */}
      <article className="rounded-xl border border-zinc-800/80 bg-[#111520] p-6 sm:p-8 space-y-6">
        <header className="space-y-3 border-b border-zinc-800/80 pb-5">
          <div className="flex flex-wrap items-center gap-2 text-xs text-zinc-400 font-mono">
            <span className="text-rose-400 font-semibold">
              {novel.site === 'hken' ? 'エチケン' : 'みんなのエッチ体験'}
            </span>
            {novel.category && (
              <>
                <span aria-hidden="true">·</span>
                <span>{novel.category}</span>
              </>
            )}
            {novel.author && (
              <>
                <span aria-hidden="true">·</span>
                <span>作者: {novel.author}</span>
              </>
            )}
            {novel.date && (
              <>
                <span aria-hidden="true">·</span>
                <span>{novel.date}</span>
              </>
            )}
          </div>
          <h1 className="text-xl sm:text-2xl font-bold text-white leading-snug">
            {novel.title}
          </h1>
          {novel.tags.length > 0 && (
            <div className="flex flex-wrap gap-1.5">
              {novel.tags.map((t) => (
                <span
                  key={t}
                  className="rounded-md border border-zinc-800 bg-[#0A0D14] px-2 py-0.5 text-[11px] text-zinc-300"
                >
                  {t}
                </span>
              ))}
            </div>
          )}
        </header>

        <div className={`space-y-5 text-zinc-200 ${textSizeClass} ${lineHeightClass}`}>
          {novel.blocks.length === 0 ? (
            <p className="text-sm text-zinc-400">本文を抽出できませんでした。</p>
          ) : (
            novel.blocks.map((blk, idx) => {
              if (blk.type === 'text' && blk.text) {
                return (
                  <p key={`txt-${idx}`} className="whitespace-pre-line">
                    {blk.text}
                  </p>
                );
              }
              if (blk.type === 'image') {
                const src =
                  blk.base64 && SAFE_BASE64_IMAGE_RE.test(blk.base64) ? blk.base64 : '';
                if (!src) return null;
                return (
                  <figure key={`img-${idx}`} className="my-4 flex justify-center">
                    <img
                      src={src}
                      alt={`${novel.title} 挿絵 ${idx + 1}`}
                      loading="lazy"
                      className="max-w-full rounded-lg border border-zinc-800/80"
                    />
                  </figure>
                );
              }
              return null;
            })
          )}
        </div>
      </article>
    </section>
  );
}
