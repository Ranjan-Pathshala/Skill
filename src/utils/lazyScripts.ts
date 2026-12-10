/**
 * On-demand CDN script loader with promise deduplication.
 * Keeps ~1.3 MB of heavy libraries (pdf-lib, pdf.js, d3, chart.js) off the
 * critical startup path and loads each library only when a feature needs it.
 */

const CDN_SCRIPTS = {
  pdfLib: 'https://cdnjs.cloudflare.com/ajax/libs/pdf-lib/1.17.1/pdf-lib.min.js',
  pdfJs: 'https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.min.js',
  pdfJsWorker: 'https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.worker.min.js',
  d3: 'https://d3js.org/d3.v7.min.js',
  chartJs: 'https://cdn.jsdelivr.net/npm/chart.js',
} as const;

const inFlightLoads = new Map<string, Promise<boolean>>();

function loadExternalScriptOnce(
  cacheKey: string,
  src: string,
  isAvailable: () => boolean,
): Promise<boolean> {
  if (isAvailable()) return Promise.resolve(true);
  if (typeof document === 'undefined') return Promise.resolve(false);

  const existing = inFlightLoads.get(cacheKey);
  if (existing) return existing;

  const promise = new Promise<boolean>((resolve) => {
    const existingTag = document.querySelector(`script[data-rp-lazy-lib="${cacheKey}"]`) as HTMLScriptElement | null;
    if (existingTag) {
      if (isAvailable()) {
        resolve(true);
        return;
      }
      existingTag.addEventListener('load', () => resolve(isAvailable()), { once: true });
      existingTag.addEventListener('error', () => resolve(false), { once: true });
      return;
    }

    const script = document.createElement('script');
    script.src = src;
    script.async = true;
    script.crossOrigin = 'anonymous';
    script.dataset.rpLazyLib = cacheKey;
    script.onload = () => resolve(isAvailable());
    script.onerror = () => {
      try { script.remove(); } catch { /* ignore */ }
      resolve(false);
    };
    document.head.appendChild(script);
  }).finally(() => {
    // Allow retry if a transient network error prevented loading
    if (!isAvailable()) {
      inFlightLoads.delete(cacheKey);
    }
  });

  inFlightLoads.set(cacheKey, promise);
  return promise;
}

export async function ensurePdfLib(): Promise<boolean> {
  return loadExternalScriptOnce(
    'pdfLib',
    CDN_SCRIPTS.pdfLib,
    () => typeof window !== 'undefined' && Boolean((window as unknown as Record<string, unknown>).PDFLib),
  );
}

export async function ensurePdfJs(): Promise<boolean> {
  const ok = await loadExternalScriptOnce(
    'pdfJs',
    CDN_SCRIPTS.pdfJs,
    () => typeof window !== 'undefined' && Boolean((window as unknown as Record<string, unknown>).pdfjsLib),
  );
  if (ok && typeof window !== 'undefined') {
    const pdfjsLib = (window as unknown as { pdfjsLib?: { GlobalWorkerOptions?: { workerSrc?: string } } }).pdfjsLib;
    if (pdfjsLib?.GlobalWorkerOptions && !pdfjsLib.GlobalWorkerOptions.workerSrc) {
      pdfjsLib.GlobalWorkerOptions.workerSrc = CDN_SCRIPTS.pdfJsWorker;
    }
  }
  return ok;
}

export async function ensureD3(): Promise<boolean> {
  return loadExternalScriptOnce(
    'd3',
    CDN_SCRIPTS.d3,
    () => typeof window !== 'undefined' && Boolean((window as unknown as Record<string, unknown>).d3),
  );
}

export async function ensureChartJs(): Promise<boolean> {
  return loadExternalScriptOnce(
    'chartJs',
    CDN_SCRIPTS.chartJs,
    () => typeof window !== 'undefined' && Boolean((window as unknown as Record<string, unknown>).Chart),
  );
}
