/**
 * On-demand CDN script loader with promise deduplication.
 * Keeps ~1.3 MB of heavy libraries (pdf-lib, pdf.js, d3, chart.js) off the
 * critical startup path and loads each library only when a feature needs it.
 */

const CDN_SCRIPTS = {
  pdfLib: 'https://cdnjs.cloudflare.com/ajax/libs/pdf-lib/1.17.1/pdf-lib.min.js',
  pdfLibMirror: 'https://cdn.jsdelivr.net/npm/pdf-lib@1.17.1/dist/pdf-lib.min.js',
  pdfJs: 'https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.min.js',
  pdfJsMirror: 'https://cdn.jsdelivr.net/npm/pdfjs-dist@3.11.174/build/pdf.min.js',
  pdfJsWorker: 'https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.worker.min.js',
  pdfJsWorkerMirror: 'https://cdn.jsdelivr.net/npm/pdfjs-dist@3.11.174/build/pdf.worker.min.js',
  d3: 'https://d3js.org/d3.v7.min.js',
  d3Mirror: 'https://cdnjs.cloudflare.com/ajax/libs/d3/7.9.0/d3.min.js',
  chartJs: 'https://cdn.jsdelivr.net/npm/chart.js@4.4.4/dist/chart.umd.min.js',
  chartJsMirror: 'https://cdnjs.cloudflare.com/ajax/libs/Chart.js/4.4.4/chart.umd.min.js',
  razorpay: 'https://checkout.razorpay.com/v1/checkout.js',
} as const;

const inFlightLoads = new Map<string, Promise<boolean>>();
let cachedPdfWorkerBlobUrl = '';
let pdfWorkerBlobPromise: Promise<string> | null = null;

function loadExternalScriptOnce(
  cacheKey: string,
  src: string,
  isAvailable: () => boolean,
  fallbackSrc?: string,
): Promise<boolean> {
  if (isAvailable()) return Promise.resolve(true);
  if (typeof document === 'undefined') return Promise.resolve(false);

  const existing = inFlightLoads.get(cacheKey);
  if (existing) return existing;

  const trySingleUrl = (url: string, tagKey: string): Promise<boolean> =>
    new Promise<boolean>((resolve) => {
      const existingTag = document.querySelector(`script[data-rp-lazy-lib="${tagKey}"]`) as HTMLScriptElement | null;
      if (existingTag) {
        if (isAvailable()) {
          resolve(true);
          return;
        }
        const timer = setTimeout(() => resolve(isAvailable()), 10000);
        existingTag.addEventListener('load', () => { clearTimeout(timer); resolve(isAvailable()); }, { once: true });
        existingTag.addEventListener('error', () => { clearTimeout(timer); resolve(false); }, { once: true });
        return;
      }

      const script = document.createElement('script');
      script.src = url;
      script.async = true;
      script.crossOrigin = 'anonymous';
      script.dataset.rpLazyLib = tagKey;
      const timer = setTimeout(() => {
        try { script.remove(); } catch { /* ignore */ }
        resolve(isAvailable());
      }, 10000);
      script.onload = () => {
        clearTimeout(timer);
        resolve(isAvailable());
      };
      script.onerror = () => {
        clearTimeout(timer);
        try { script.remove(); } catch { /* ignore */ }
        resolve(false);
      };
      document.head.appendChild(script);
    });

  const promise = (async () => {
    const primaryOk = await trySingleUrl(src, cacheKey);
    if (primaryOk) return true;
    if (fallbackSrc) {
      return await trySingleUrl(fallbackSrc, `${cacheKey}-mirror`);
    }
    return false;
  })().finally(() => {
    if (!isAvailable()) {
      inFlightLoads.delete(cacheKey);
    }
  });

  inFlightLoads.set(cacheKey, promise);
  return promise;
}

async function resolveFastPdfWorkerSrc(): Promise<string> {
  if (cachedPdfWorkerBlobUrl) return cachedPdfWorkerBlobUrl;
  if (pdfWorkerBlobPromise) return pdfWorkerBlobPromise;
  pdfWorkerBlobPromise = (async () => {
    for (const url of [CDN_SCRIPTS.pdfJsWorker, CDN_SCRIPTS.pdfJsWorkerMirror]) {
      try {
        const ctrl = new AbortController();
        const timer = setTimeout(() => ctrl.abort(), 5000);
        const resp = await fetch(url, { mode: 'cors', signal: ctrl.signal });
        clearTimeout(timer);
        if (resp.ok) {
          const code = await resp.text();
          if (code && code.length > 5000) {
            cachedPdfWorkerBlobUrl = URL.createObjectURL(new Blob([code], { type: 'application/javascript' }));
            return cachedPdfWorkerBlobUrl;
          }
        }
      } catch {
        // try mirror
      }
    }
    return CDN_SCRIPTS.pdfJsWorker;
  })().finally(() => {
    if (!cachedPdfWorkerBlobUrl) {
      pdfWorkerBlobPromise = null;
    }
  });
  return pdfWorkerBlobPromise;
}

let localPdfLibPromise: Promise<boolean> | null = null;

export async function ensurePdfLib(): Promise<boolean> {
  if (typeof window !== 'undefined' && (window as unknown as Record<string, unknown>).PDFLib) {
    return true;
  }
  if (!localPdfLibPromise) {
    localPdfLibPromise = (async () => {
      try {
        const mod = await import('pdf-lib');
        if (mod && mod.PDFDocument) {
          if (typeof window !== 'undefined') {
            (window as unknown as Record<string, unknown>).PDFLib = mod;
          }
          return true;
        }
      } catch {
        // Fall through to CDN mirror fallback below
      }
      localPdfLibPromise = null;
      return false;
    })();
  }
  const localOk = await localPdfLibPromise;
  if (localOk) return true;
  return loadExternalScriptOnce(
    'pdfLib',
    CDN_SCRIPTS.pdfLib,
    () => typeof window !== 'undefined' && Boolean((window as unknown as Record<string, unknown>).PDFLib),
    CDN_SCRIPTS.pdfLibMirror,
  );
}

export async function ensurePdfJs(): Promise<boolean> {
  const [ok, workerSrc] = await Promise.all([
    loadExternalScriptOnce(
      'pdfJs',
      CDN_SCRIPTS.pdfJs,
      () => typeof window !== 'undefined' && Boolean((window as unknown as Record<string, unknown>).pdfjsLib),
      CDN_SCRIPTS.pdfJsMirror,
    ),
    resolveFastPdfWorkerSrc().catch(() => CDN_SCRIPTS.pdfJsWorker),
  ]);
  if (ok && typeof window !== 'undefined') {
    const pdfjsLib = (window as unknown as { pdfjsLib?: { GlobalWorkerOptions?: { workerSrc?: string } } }).pdfjsLib;
    if (pdfjsLib?.GlobalWorkerOptions) {
      pdfjsLib.GlobalWorkerOptions.workerSrc = workerSrc || CDN_SCRIPTS.pdfJsWorker;
    }
  }
  return ok;
}

export function prewarmPdfJs(): void {
  if (typeof window === 'undefined') return;
  void ensurePdfJs().catch(() => {});
}

export async function ensureD3(): Promise<boolean> {
  return loadExternalScriptOnce(
    'd3',
    CDN_SCRIPTS.d3,
    () => typeof window !== 'undefined' && Boolean((window as unknown as Record<string, unknown>).d3),
    CDN_SCRIPTS.d3Mirror,
  );
}

export async function ensureChartJs(): Promise<boolean> {
  return loadExternalScriptOnce(
    'chartJs',
    CDN_SCRIPTS.chartJs,
    () => typeof window !== 'undefined' && Boolean((window as unknown as Record<string, unknown>).Chart),
    CDN_SCRIPTS.chartJsMirror,
  );
}

export async function ensureRazorpay(): Promise<boolean> {
  return loadExternalScriptOnce(
    'razorpay',
    CDN_SCRIPTS.razorpay,
    () => typeof window !== 'undefined' && typeof (window as unknown as Record<string, unknown>).Razorpay === 'function',
  );
}
