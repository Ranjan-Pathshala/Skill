/**
 * Reliable Top-of-Every-Page Watermarking Engine for PDFs & Images.
 *
 * Fixes all common watermarking failure modes:
 * 1. Leftover PDF graphics state / transformed CTM (Google Docs, Chrome, Word, Canva, CamScanner):
 *    Wraps existing page content streams in `q ... Q` before appending the top header watermark.
 * 2. Non-zero CropBox offsets & 90°/180°/270° rotated PDF pages:
 *    Computes visual top-center coordinates from CropBox + Rotation so the watermark always
 *    appears visibly at the top of every page.
 * 3. Permission-locked / encrypted PDFs:
 *    Never bypasses PDF encryption flags (which corrupts encrypted streams). Instead falls back
 *    to rendering pages via PDF.js onto canvas with a crisp top header watermark and packing a
 *    clean uncorrupted PDF via pdf-lib.
 * 4. Image materials (PNG/JPG/WebP):
 *    Stamps a crisp top-of-page watermark banner onto downloaded raster images via <canvas>.
 */

import { ensurePdfJs, ensurePdfLib } from './lazyScripts.ts';

export interface PdfBox {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface TopWatermarkPlacement {
  rotationDeg: 0 | 90 | 180 | 270;
  fontSize: number;
  barX: number;
  barY: number;
  barWidth: number;
  barHeight: number;
  textX: number;
  textY: number;
  textRotateDeg: number;
  visualWidth: number;
  visualHeight: number;
}

export interface StampPdfWatermarkOptions {
  includeDiagonal?: boolean;
  maxPdfJsFallbackPages?: number;
  onProgress?: (stage: string, pct: number) => void;
}

export interface StampPdfWatermarkResult {
  bytes: Uint8Array;
  watermarked: boolean;
  pageCount: number;
  method: 'pdf-lib' | 'pdfjs-canvas' | 'raw-fallback';
}

export function sanitizeWatermarkAscii(rawText: string, fallback = 'RP Skill Portal'): string {
  const cleaned = String(rawText || '')
    .replace(/[^\x20-\x7E]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  return cleaned || fallback;
}

export function normalizePdfRotation(deg: number): 0 | 90 | 180 | 270 {
  const raw = Number.isFinite(deg) ? Math.round(deg / 90) * 90 : 0;
  const mod = ((raw % 360) + 360) % 360;
  if (mod === 90 || mod === 180 || mod === 270) return mod;
  return 0;
}

/**
 * Pure geometry calculator for placing a centered top-of-page watermark banner
 * that respects CropBox origin offsets AND PDF /Rotate (0°, 90°, 180°, 270°).
 */
export function computeTopWatermarkPlacement(
  box: PdfBox,
  rotationDeg: number,
  measuredTextWidthAtBaseSize: number,
  baseFontSize = 10,
): TopWatermarkPlacement {
  const rot = normalizePdfRotation(rotationDeg);
  const rawX = Number.isFinite(box.x) ? box.x : 0;
  const rawY = Number.isFinite(box.y) ? box.y : 0;
  const rawW = Number.isFinite(box.width) ? box.width : 595;
  const rawH = Number.isFinite(box.height) ? box.height : 842;
  // Normalize inverted/negative CropBox or MediaBox coordinates (common in scanner & .gov.in PDFs)
  const bx = rawW < 0 ? rawX + rawW : rawX;
  const by = rawH < 0 ? rawY + rawH : rawY;
  const bw = Math.max(40, Math.abs(rawW) || 595);
  const bh = Math.max(40, Math.abs(rawH) || 842);

  const visualWidth = rot === 90 || rot === 270 ? bh : bw;
  const visualHeight = rot === 90 || rot === 270 ? bw : bh;

  const sideMargin = Math.min(12, Math.max(4, visualWidth * 0.02));
  const topMargin = Math.min(6, Math.max(3, visualHeight * 0.008));
  const maxTextWidth = Math.max(30, visualWidth - sideMargin * 2 - 12);

  let fontSize = Math.max(6.5, baseFontSize);
  let textWidth = Math.max(1, Number.isFinite(measuredTextWidthAtBaseSize) ? measuredTextWidthAtBaseSize : 120);
  if (textWidth > maxTextWidth) {
    const scale = maxTextWidth / textWidth;
    fontSize = Math.max(6, Math.min(baseFontSize, baseFontSize * scale));
    textWidth = textWidth * (fontSize / baseFontSize);
  }

  const barHeight = Math.max(15, fontSize + 7);
  const baselineOffsetFromTopOfBar = (barHeight + fontSize * 0.72) / 2;

  if (rot === 90) {
    // Page rotated 90° CW: visual top edge is PDF left edge (x = bx), text reads upward (+90° CCW in PDF space).
    const barX = bx + topMargin;
    const barY = by + sideMargin;
    const barW = barHeight;
    const barH = Math.max(20, bh - sideMargin * 2);
    return {
      rotationDeg: rot,
      fontSize,
      barX,
      barY,
      barWidth: barW,
      barHeight: barH,
      textX: barX + baselineOffsetFromTopOfBar,
      textY: by + Math.max(sideMargin, (bh - textWidth) / 2),
      textRotateDeg: 90,
      visualWidth,
      visualHeight,
    };
  }

  if (rot === 180) {
    // Page rotated 180°: visual top edge is PDF bottom edge (y = by), text reads right-to-left (180°).
    const barX = bx + sideMargin;
    const barY = by + topMargin;
    const barW = Math.max(20, bw - sideMargin * 2);
    const barH = barHeight;
    return {
      rotationDeg: rot,
      fontSize,
      barX,
      barY,
      barWidth: barW,
      barHeight: barH,
      textX: bx + Math.min(bw - sideMargin, (bw + textWidth) / 2),
      textY: barY + baselineOffsetFromTopOfBar,
      textRotateDeg: 180,
      visualWidth,
      visualHeight,
    };
  }

  if (rot === 270) {
    // Page rotated 270° CW: visual top edge is PDF right edge (x = bx + bw), text reads downward (270° / -90°).
    const barX = bx + bw - topMargin - barHeight;
    const barY = by + sideMargin;
    const barW = barHeight;
    const barH = Math.max(20, bh - sideMargin * 2);
    return {
      rotationDeg: rot,
      fontSize,
      barX,
      barY,
      barWidth: barW,
      barHeight: barH,
      textX: bx + bw - topMargin - baselineOffsetFromTopOfBar,
      textY: by + Math.min(bh - sideMargin, (bh + textWidth) / 2),
      textRotateDeg: 270,
      visualWidth,
      visualHeight,
    };
  }

  // Standard 0° upright page: visual top edge is PDF top edge (y = by + bh).
  const barX = bx + sideMargin;
  const barY = by + bh - topMargin - barHeight;
  const barW = Math.max(20, bw - sideMargin * 2);
  const barH = barHeight;
  return {
    rotationDeg: 0,
    fontSize,
    barX,
    barY,
    barWidth: barW,
    barHeight: barH,
    textX: bx + Math.max(sideMargin, (bw - textWidth) / 2),
    textY: by + bh - topMargin - baselineOffsetFromTopOfBar,
    textRotateDeg: 0,
    visualWidth,
    visualHeight,
  };
}

export function hasPdfMagic(bytes: Uint8Array): boolean {
  if (!bytes || bytes.byteLength < 5) return false;
  const limit = Math.min(bytes.byteLength - 4, 4096);
  for (let i = 0; i <= limit; i += 1) {
    if (
      bytes[i] === 0x25 && // %
      bytes[i + 1] === 0x50 && // P
      bytes[i + 2] === 0x44 && // D
      bytes[i + 3] === 0x46 && // F
      bytes[i + 4] === 0x2d // -
    ) {
      return true;
    }
  }
  return false;
}

function normalizeBoxRect(raw: PdfBox | null | undefined): PdfBox | null {
  if (!raw || !Number.isFinite(raw.width) || !Number.isFinite(raw.height)) return null;
  const absW = Math.abs(raw.width);
  const absH = Math.abs(raw.height);
  if (absW <= 20 || absH <= 20) return null;
  const rx = Number.isFinite(raw.x) ? raw.x : 0;
  const ry = Number.isFinite(raw.y) ? raw.y : 0;
  return {
    x: raw.width < 0 ? rx + raw.width : rx,
    y: raw.height < 0 ? ry + raw.height : ry,
    width: absW,
    height: absH,
  };
}

function getEffectivePageBox(page: Record<string, unknown>): PdfBox {
  try {
    if (typeof page.getCropBox === 'function') {
      const cb = normalizeBoxRect((page.getCropBox as () => PdfBox)());
      if (cb) return cb;
    }
  } catch {
    // fall through
  }
  try {
    if (typeof page.getMediaBox === 'function') {
      const mb = normalizeBoxRect((page.getMediaBox as () => PdfBox)());
      if (mb) return mb;
    }
  } catch {
    // fall through
  }
  const size = typeof page.getSize === 'function' ? (page.getSize as () => { width: number; height: number })() : { width: 595, height: 842 };
  return { x: 0, y: 0, width: Math.abs(size.width) || 595, height: Math.abs(size.height) || 842 };
}

function isolateExistingPageGraphicsState(pdfDoc: Record<string, unknown>, page: Record<string, unknown>): void {
  try {
    const context = pdfDoc.context as {
      register?: (obj: unknown) => unknown;
      flateStream?: (data: string) => unknown;
    } | undefined;
    const node = page.node as {
      normalize?: () => void;
      wrapContentStreams?: (startStream: unknown, endStream: unknown) => boolean;
    } | undefined;
    if (typeof node?.normalize === 'function') {
      node.normalize();
    }
    if (context?.register && context?.flateStream && node?.wrapContentStreams) {
      const startRef = context.register(context.flateStream('q\n'));
      const endRef = context.register(context.flateStream('\nQ\n'));
      node.wrapContentStreams(startRef, endRef);
    }
  } catch {
    // Ignore if page has no existing content stream
  }
}

async function renderWatermarkedPdfViaPdfJs(
  rawBytes: Uint8Array,
  watermarkText: string,
  options: StampPdfWatermarkOptions,
): Promise<StampPdfWatermarkResult | null> {
  if (typeof window === 'undefined' || typeof document === 'undefined') return null;
  const [pdfJsOk, pdfLibOk] = await Promise.all([ensurePdfJs(), ensurePdfLib()]);
  const pdfjsLib = (window as unknown as Record<string, unknown>).pdfjsLib as {
    getDocument?: (src: unknown) => { promise: Promise<{ numPages: number; getPage: (n: number) => Promise<unknown>; destroy?: () => Promise<void> }> };
  } | undefined;
  const pdfLib = (window as unknown as Record<string, unknown>).PDFLib as {
    PDFDocument?: { create: () => Promise<Record<string, unknown>> };
  } | undefined;

  if (!pdfJsOk || !pdfLibOk || !pdfjsLib?.getDocument || !pdfLib?.PDFDocument) {
    return null;
  }

  let pdfJsDoc: { numPages: number; getPage: (n: number) => Promise<unknown>; destroy?: () => Promise<void> } | null = null;
  try {
    pdfJsDoc = await pdfjsLib.getDocument({ data: rawBytes.slice() }).promise;
    const numPages = pdfJsDoc.numPages || 0;
    const maxPages = options.maxPdfJsFallbackPages ?? 200;
    if (numPages <= 0 || numPages > maxPages) return null;

    const outDoc = await pdfLib.PDFDocument.create();
    const safeWm = sanitizeWatermarkAscii(watermarkText);
    const scaleCap = numPages <= 40 ? 1.5 : (numPages <= 100 ? 1.2 : 1.0);
    const jpegQuality = numPages <= 60 ? 0.86 : 0.78;

    for (let pageNum = 1; pageNum <= numPages; pageNum += 1) {
      options.onProgress?.(
        `Applying top-of-page watermark (${pageNum}/${numPages})...`,
        Math.min(96, 86 + Math.round((pageNum / numPages) * 10)),
      );
      const pg = (await pdfJsDoc.getPage(pageNum)) as {
        getViewport: (opts: { scale: number }) => { width: number; height: number };
        render: (opts: { canvasContext: CanvasRenderingContext2D; viewport: { width: number; height: number } }) => { promise: Promise<void> };
        cleanup?: () => void;
      };
      const baseVp = pg.getViewport({ scale: 1 });
      const maxEdge = Math.max(baseVp.width, baseVp.height, 1);
      const renderScale = Math.min(scaleCap, Math.max(0.9, 1350 / maxEdge));
      const vp = pg.getViewport({ scale: renderScale });

      const canvas = document.createElement('canvas');
      canvas.width = Math.max(1, Math.round(vp.width));
      canvas.height = Math.max(1, Math.round(vp.height));
      const ctx = canvas.getContext('2d');
      if (!ctx) return null;

      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      await pg.render({ canvasContext: ctx, viewport: vp }).promise;

      drawCanvasTopWatermark(ctx, canvas.width, canvas.height, safeWm, Boolean(options.includeDiagonal));

      const dataUrl = canvas.toDataURL('image/jpeg', jpegQuality);
      canvas.width = 1;
      canvas.height = 1;
      try { pg.cleanup?.(); } catch { /* ignore */ }
      const b64 = dataUrl.split(',')[1] || '';
      const binStr = atob(b64);
      const jpgBytes = new Uint8Array(binStr.length);
      for (let i = 0; i < binStr.length; i += 1) jpgBytes[i] = binStr.charCodeAt(i);

      const embeddedImg = await (outDoc.embedJpg as (bytes: Uint8Array) => Promise<unknown>)(jpgBytes);
      const outPage = (outDoc.addPage as (dims: [number, number]) => Record<string, unknown>)([baseVp.width, baseVp.height]);
      (outPage.drawImage as (img: unknown, opts: Record<string, unknown>) => void)(embeddedImg, {
        x: 0,
        y: 0,
        width: baseVp.width,
        height: baseVp.height,
      });
    }

    const saved = await (outDoc.save as () => Promise<Uint8Array>)();
    if (saved && saved.byteLength >= 256 && hasPdfMagic(saved)) {
      return {
        bytes: saved,
        watermarked: true,
        pageCount: numPages,
        method: 'pdfjs-canvas',
      };
    }
    return null;
  } catch {
    return null;
  } finally {
    try {
      await pdfJsDoc?.destroy?.();
    } catch {
      // ignore cleanup error
    }
  }
}

export function drawCanvasTopWatermark(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  watermarkText: string,
  includeDiagonal = false,
): void {
  const safeWm = sanitizeWatermarkAscii(watermarkText);
  const sideMargin = Math.max(8, Math.round(width * 0.015));
  const topMargin = Math.max(4, Math.round(height * 0.006));
  const maxTextW = Math.max(60, width - sideMargin * 2 - 20);

  let fontPx = Math.max(11, Math.min(20, Math.round(width * 0.0165)));
  ctx.save();
  ctx.font = `700 ${fontPx}px Helvetica, Arial, sans-serif`;
  let measured = ctx.measureText(safeWm).width;
  if (measured > maxTextW) {
    fontPx = Math.max(9, Math.floor(fontPx * (maxTextW / Math.max(1, measured))));
    ctx.font = `700 ${fontPx}px Helvetica, Arial, sans-serif`;
    measured = ctx.measureText(safeWm).width;
  }

  const barH = Math.max(22, fontPx + 12);
  ctx.fillStyle = 'rgba(255, 255, 255, 0.9)';
  ctx.fillRect(sideMargin, topMargin, width - sideMargin * 2, barH);
  ctx.strokeStyle = 'rgba(217, 38, 38, 0.25)';
  ctx.lineWidth = Math.max(1, Math.round(width / 1000));
  ctx.strokeRect(sideMargin, topMargin, width - sideMargin * 2, barH);

  ctx.fillStyle = 'rgba(210, 24, 24, 0.94)';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(safeWm, width / 2, topMargin + barH / 2 + 0.5);

  if (includeDiagonal) {
    ctx.translate(width / 2, height / 2);
    ctx.rotate((-32 * Math.PI) / 180);
    const diagPx = Math.max(18, Math.min(34, Math.round(width * 0.026)));
    ctx.font = `700 ${diagPx}px Helvetica, Arial, sans-serif`;
    ctx.fillStyle = 'rgba(115, 128, 153, 0.16)';
    ctx.fillText(safeWm.slice(0, 72), 0, 0);
  }
  ctx.restore();
}

/**
 * Stamps a crisp, guaranteed-visible watermark at the visual top of EVERY page of a PDF.
 * Never bypasses encryption in pdf-lib; falls back to PDF.js raster stamping
 * when a PDF is permission-locked or uses an unsupported xref structure.
 */
export async function stampTopWatermarkOnPdfBytes(
  rawBytes: Uint8Array,
  watermarkText: string,
  options: StampPdfWatermarkOptions = {},
): Promise<StampPdfWatermarkResult> {
  if (!rawBytes || !hasPdfMagic(rawBytes)) {
    return { bytes: rawBytes, watermarked: false, pageCount: 0, method: 'raw-fallback' };
  }

  let pdfLib =
    typeof window !== 'undefined'
      ? ((window as unknown as Record<string, unknown>).PDFLib as Record<string, unknown> | undefined)
      : undefined;

  if (!pdfLib?.PDFDocument) {
    await ensurePdfLib();
    pdfLib =
      typeof window !== 'undefined'
        ? ((window as unknown as Record<string, unknown>).PDFLib as Record<string, unknown> | undefined)
        : undefined;
  }

  const safeAsciiWm = sanitizeWatermarkAscii(watermarkText);

  if (pdfLib?.PDFDocument) {
    try {
      const PDFDocument = pdfLib.PDFDocument as {
        load: (bytes: Uint8Array, opts?: Record<string, unknown>) => Promise<Record<string, unknown>>;
      };
      const StandardFonts = pdfLib.StandardFonts as { HelveticaBold: string };
      const rgb = pdfLib.rgb as (r: number, g: number, b: number) => unknown;
      const degrees = pdfLib.degrees as (angle: number) => unknown;

      // Load strictly without bypassing encryption flags; tolerate minor non-standard xref objects in scanned/gov PDFs
      const pdfDoc = await PDFDocument.load(rawBytes, {
        updateMetadata: false,
        throwOnInvalidObject: false,
      });
      const pages = (pdfDoc.getPages as () => Array<Record<string, unknown>>)();
      if (!pdfDoc.isEncrypted && Array.isArray(pages) && pages.length > 0) {
        const helveticaFont = await (pdfDoc.embedFont as (font: string) => Promise<{
          widthOfTextAtSize: (text: string, size: number) => number;
        }>)(StandardFonts.HelveticaBold);

        const baseFontSize = 10;
        const baseTextWidth = helveticaFont.widthOfTextAtSize(safeAsciiWm, baseFontSize);
        const totalPages = pages.length;

        for (let i = 0; i < totalPages; i += 1) {
          const page = pages[i];
          isolateExistingPageGraphicsState(pdfDoc, page);
          const box = getEffectivePageBox(page);
          const rotAngle =
            typeof page.getRotation === 'function'
              ? ((page.getRotation as () => { angle?: number })()?.angle ?? 0)
              : 0;

          const placement = computeTopWatermarkPlacement(box, rotAngle, baseTextWidth, baseFontSize);

          // Crisp semi-opaque light header strip so watermark stays legible over dark/scanned PDF tops
          if (typeof page.drawRectangle === 'function') {
            (page.drawRectangle as (opts: Record<string, unknown>) => void)({
              x: placement.barX,
              y: placement.barY,
              width: placement.barWidth,
              height: placement.barHeight,
              color: rgb(1, 1, 1),
              opacity: 0.88,
              borderColor: rgb(0.85, 0.15, 0.15),
              borderWidth: 0.5,
              borderOpacity: 0.3,
            });
          }

          (page.drawText as (text: string, opts: Record<string, unknown>) => void)(safeAsciiWm, {
            x: placement.textX,
            y: placement.textY,
            size: placement.fontSize,
            font: helveticaFont,
            color: rgb(0.84, 0.1, 0.1),
            opacity: 0.94,
            rotate: placement.textRotateDeg ? degrees(placement.textRotateDeg) : undefined,
          });

          if (options.includeDiagonal) {
            const diagText = safeAsciiWm.slice(0, 70);
            (page.drawText as (text: string, opts: Record<string, unknown>) => void)(diagText, {
              x: box.x + Math.max(24, box.width * 0.14),
              y: box.y + box.height * 0.48,
              size: 15,
              font: helveticaFont,
              color: rgb(0.45, 0.5, 0.6),
              opacity: 0.15,
              rotate: degrees(32),
            });
          }

          if (totalPages >= 30 && i > 0 && i % 25 === 0) {
            options.onProgress?.(
              `Stamping top watermark (${i + 1}/${totalPages} pages)...`,
              Math.min(96, 88 + Math.round(((i + 1) / totalPages) * 8)),
            );
            await new Promise<void>((resolve) => setTimeout(resolve, 0));
          }
        }

        options.onProgress?.(`Saving watermarked PDF (${totalPages} pages)...`, 97);
        const savedBytes = await (pdfDoc.save as (opts?: Record<string, unknown>) => Promise<Uint8Array>)({
          useObjectStreams: false,
        });
        if (
          savedBytes &&
          savedBytes.byteLength >= Math.min(256, rawBytes.byteLength) &&
          hasPdfMagic(savedBytes)
        ) {
          return {
            bytes: savedBytes,
            watermarked: true,
            pageCount: totalPages,
            method: 'pdf-lib',
          };
        }
      }
    } catch {
      // Permission-locked or non-standard xref PDF — try clean PDF.js canvas fallback below
    }
  }

  // Fallback for permission-locked / encrypted / non-standard PDFs
  const pdfJsResult = await renderWatermarkedPdfViaPdfJs(rawBytes, safeAsciiWm, options);
  if (pdfJsResult) return pdfJsResult;

  return { bytes: rawBytes, watermarked: false, pageCount: 0, method: 'raw-fallback' };
}

/**
 * Stamps a crisp top-of-page watermark banner onto PNG/JPEG/WebP image materials.
 */
export async function stampTopWatermarkOnImageBytes(
  rawBytes: Uint8Array,
  mimeType: string,
  watermarkText: string,
): Promise<{ bytes: Uint8Array; mime: string; watermarked: boolean }> {
  const safeMime = /^image\/(png|jpeg|jpg|webp)$/i.test(String(mimeType || ''))
    ? String(mimeType).toLowerCase()
    : 'image/png';
  if (typeof window === 'undefined' || typeof document === 'undefined' || !rawBytes || rawBytes.byteLength < 16) {
    return { bytes: rawBytes, mime: safeMime, watermarked: false };
  }

  let objectUrl = '';
  try {
    const srcBlob = new Blob([rawBytes.slice()], { type: safeMime });
    objectUrl = URL.createObjectURL(srcBlob);
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('Image decode failed'));
      el.src = objectUrl;
    });

    const w = img.naturalWidth || img.width;
    const h = img.naturalHeight || img.height;
    if (w < 20 || h < 20) {
      return { bytes: rawBytes, mime: safeMime, watermarked: false };
    }

    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext('2d');
    if (!ctx) return { bytes: rawBytes, mime: safeMime, watermarked: false };

    ctx.drawImage(img, 0, 0, w, h);
    drawCanvasTopWatermark(ctx, w, h, watermarkText, false);

    const outMime = safeMime === 'image/jpeg' || safeMime === 'image/jpg' ? 'image/jpeg' : 'image/png';
    const outBlob = await new Promise<Blob | null>((resolve) =>
      canvas.toBlob((b) => resolve(b), outMime, outMime === 'image/jpeg' ? 0.92 : undefined),
    );
    if (!outBlob) return { bytes: rawBytes, mime: safeMime, watermarked: false };
    const outBuf = new Uint8Array(await outBlob.arrayBuffer());
    return { bytes: outBuf, mime: outMime, watermarked: true };
  } catch {
    return { bytes: rawBytes, mime: safeMime, watermarked: false };
  } finally {
    if (objectUrl) {
      try {
        URL.revokeObjectURL(objectUrl);
      } catch {
        // ignore
      }
    }
  }
}
