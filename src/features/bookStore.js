import { portalState } from '../core/state.ts';
import {
  apiCall,
  rpWithActionLock,
  showToast,
  showLoader
} from './apiAndCore.js';
import { escapeHtml, formatHumanReadableDate, rpSanitizeUrl, formatLocalDate } from '../utils/formatting.ts';
import { formatInr, sanitizePdfText } from '../utils/portalStats.ts';
import {
  computeBookCouponDiscount,
  evaluateVirtualBookOrderValidity,
  filterEligibleBookCoupons,
  normalizeBookCouponTargetIds,
  normalizeBookCouponFormatScope
} from '../utils/feeMath.ts';
import {
  getResolvedFeeConfig,
  buildUpiPaymentLink,
  buildQrCodeImgSrc,
  registerPaymentProofForPreview
} from './feesAndBilling.js';
import { compressPaymentProofFile, extractPaymentProofUrlFromRecord } from '../utils/paymentProof.ts';
import {
  computeComboBundleDiscount,
  computeCouponUsageAnalytics,
  computeGstInvoiceBreakdown,
  findLowStockBooks,
  normalizeUniversalSourceUrl
} from '../utils/enterpriseHelpers.ts';
import { buildProtectedMediaProxyUrl } from '../utils/mediaProxy.ts';
import { ensurePdfLib } from '../utils/lazyScripts.ts';
import { findRestockedWatchedBooks, getBookRestockWatchIds, toggleBookRestockWatchId } from '../utils/featurePack2026.ts';
import { buildBookFormatComparison } from '../utils/featurePack2026B.ts';
import { stampTopWatermarkOnPdfBytes } from '../utils/pdfWatermark.ts';
import { buildWhatsAppChatUrl, sanitizeHttpsProofUrl } from '../utils/onlineOpsHelpers.ts';
import { registerCardBoundaryRetryHandler, renderCardBoundaryHtml, renderSectionBoundary } from '../utils/cardErrorBoundary.ts';
import {
  computeShippingSlabByPincode,
  buildItemizedCartInvoiceHtml,
  normalizeAndValidateUtr,
  checkImageSizeWarning,
  validateProofImageBytes
} from '../utils/masterOpsPack.ts';
import {
  lookupCityStateByPincode,
  computeBundleSavingsBadge
} from '../utils/finalOpsPack.ts';
import { compressImageFileToDataUrl } from '../utils/imageCompress.ts';
import {
  validateIndianPincode,
  computeBookShippingBreakdown,
  buildCourierPackingSlipHtml,
  parseBulkCourierTrackingCsv,
  buildCourierWhatsAppMessage,
  buildMonthlyBookDispatchReportCsv,
  escapeCsvCell,
  buildUpiPaymentUri,
  estimateDispatchEtaByPincode,
  detectBookOrderRiskFlags,
  buildCourierTrackingUrl,
  computeMultiBookCartSummary,
  estimateBookReorderInsights,
  buildBookBundlePresets
} from '../utils/bookShipping.ts';
import { escapeJsSingleQuoteArg } from '../utils/htmlSafe.ts';
import { computeBookOrderTimeline } from '../utils/uxEnhancements.ts';
import { slicePaginatedRows, validateUpiPaymentProofPrecheck } from '../utils/institutePack2026.ts';
import {
  saveTabFilterPref,
  loadTabFilterPref,
  computeEligibleCartCouponSubtotal,
  isBookRecommendedForBatch
} from '../utils/studentOpsPolish.ts';
import { attachModalFocusTrap } from '../core/modalFocusTrap.ts';

const BOOK_WISHLIST_STORAGE_KEY = 'rp_book_wishlist_v1';
let _bookCheckoutProofFileMeta = null;
let _adminBookOrdersPage = 1;
let _adminBookOrdersLastFilterSig = '';

let _bookStoreCatalogCache = [];
let _bookOrdersCache = [];
let _bookCouponsCache = [];
let _bookReviewsCacheMap = {};
let _activeBookFilter = 'all';
let _selectedCheckoutFormat = 'virtual';
let _activeBookCoupon = null;
let _feeConfigLoadedForBooks = false;
let _lastBookStoreFetchedAt = 0;
let _inFlightBookStoreFetch = null;
let _bookCheckoutProofDataUrl = '';

function readBookWishlistSet() {
  try {
    const raw = localStorage.getItem(BOOK_WISHLIST_STORAGE_KEY);
    const arr = raw ? JSON.parse(raw) : [];
    return new Set(Array.isArray(arr) ? arr.map(String) : []);
  } catch (_e) {
    return new Set();
  }
}

export function resetBookStoreFilters() {
  _activeBookFilter = 'all';
  const searchInp = document.getElementById('books-search-input');
  if (searchInp) searchInp.value = '';
  const catSel = document.getElementById('books-category-filter');
  if (catSel) {
    catSel.value = 'all';
    if (catSel.selectedIndex < 0 && catSel.options.length > 0) catSel.selectedIndex = 0;
  }
  const sortSel = document.getElementById('books-sort-select');
  if (sortSel) {
    sortSel.value = 'recommended';
    if (sortSel.selectedIndex < 0 && sortSel.options.length > 0) sortSel.selectedIndex = 0;
  }
  const allBtn = document.querySelector('#books-format-filter-bar .subtab-btn[data-book-filter="all"]') ||
    document.querySelector('#books-format-filter-bar .subtab-btn');
  document.querySelectorAll('#books-format-filter-bar .subtab-btn').forEach((b) => {
    b.classList.toggle('active', b === allBtn);
  });
  const catalogSec = document.getElementById('books-catalog-section');
  const ordersSec = document.getElementById('books-orders-section');
  if (catalogSec) catalogSec.style.display = 'block';
  if (ordersSec) ordersSec.style.display = 'none';
}
window.resetBookStoreFilters = resetBookStoreFilters;

function saveBookWishlistSet(setObj) {
  try {
    localStorage.setItem(BOOK_WISHLIST_STORAGE_KEY, JSON.stringify(Array.from(setObj).slice(-100)));
  } catch (_e) {}
  const badge = document.getElementById('books-wishlist-count');
  if (badge) badge.textContent = String(setObj.size);
  if (typeof window !== 'undefined' && typeof window.syncUserCloudStateToBackend === 'function') {
    window.syncUserCloudStateToBackend({}, false);
  }
}

export function toggleBookWishlist(bookId) {
  const cleanId = String(bookId || '').trim();
  if (!cleanId) return;
  const setObj = readBookWishlistSet();
  if (setObj.has(cleanId)) {
    setObj.delete(cleanId);
    showToast('Removed book from Saved Wishlist.');
  } else {
    setObj.add(cleanId);
    showToast('❤️ Saved book to your Wishlist!');
  }
  saveBookWishlistSet(setObj);
  renderBookStoreGrid();
}
window.toggleBookWishlist = toggleBookWishlist;

export function resolveBookCoverUrl(rawUrl) {
  const s = String(rawUrl || '').trim();
  if (!s || s === '-') return '';
  const driveIdMatch =
    s.match(/\/file\/d\/([a-zA-Z0-9_-]+)/) ||
    s.match(/[?&]id=([a-zA-Z0-9_-]+)/) ||
    s.match(/\/d\/([a-zA-Z0-9_-]+)/);
  if (/(?:drive\.google\.com|drive\.usercontent\.google\.com|docs\.google\.com)/i.test(s) && driveIdMatch && driveIdMatch[1]) {
    if (typeof window !== 'undefined' && window.__RP_MEDIA_PROXY_AVAILABLE__ !== false && typeof buildProtectedMediaProxyUrl === 'function') {
      return buildProtectedMediaProxyUrl(s, 'image');
    }
    return `https://lh3.googleusercontent.com/d/${driveIdMatch[1]}=s1200`;
  }
  return rpSanitizeUrl(s);
}

function getBookFormatLabel(formatType) {
  const f = String(formatType || 'both').toLowerCase().trim();
  if (f === 'physical') return 'Physical Book Only';
  if (f === 'virtual') return 'Virtual eBook (PDF) Only';
  return 'Physical + Virtual eBook';
}

export function normalizeBookRecord(raw = {}) {
  const formatTypeRaw = String(raw.formatType || raw.FormatType || 'both').toLowerCase().trim();
  const formatType = (formatTypeRaw === 'physical' || formatTypeRaw === 'virtual' || formatTypeRaw === 'both') ? formatTypeRaw : 'both';
  const physicalPrice = Math.max(0, Number(raw.physicalPrice ?? raw.PhysicalPrice ?? 0) || 0);
  const virtualPrice = Math.max(0, Number(raw.virtualPrice ?? raw.VirtualPrice ?? 0) || 0);
  const stockQty = Math.max(0, Number(raw.stockQty ?? raw.StockQty ?? 0) || 0);
  const rawAct = raw.active !== undefined ? raw.active : (raw.isActive ?? raw.IsActive ?? raw.Active ?? 'YES');
  const activeFlag = rawAct !== false && !['no', 'false', '0'].includes(String(rawAct).toLowerCase().trim());
  const rawVirtAvail = raw.virtualAvailable !== undefined
    ? raw.virtualAvailable
    : (raw.VirtualAvailable !== undefined ? raw.VirtualAvailable : 'YES');
  const virtualAvailable = rawVirtAvail !== false && !['no', 'false', '0', 'unavailable'].includes(String(rawVirtAvail).toLowerCase().trim());
  const rawVirtDl = raw.virtualDownloadable !== undefined
    ? raw.virtualDownloadable
    : (raw.VirtualDownloadable !== undefined ? raw.VirtualDownloadable : 'NO');
  const virtualDownloadable = rawVirtDl === true || ['yes', 'true', '1', 'allow', 'downloadable'].includes(String(rawVirtDl).toLowerCase().trim());
  const rawVirt = String(raw.virtualFileUrl || raw.virtualPdfUrl || raw.VirtualFileUrl || raw.VirtualPdfUrl || '').trim();
  const rawCov = String(raw.coverUrl || raw.CoverUrl || '').trim();
  const rawValMode = String(raw.virtualValidityMode ?? raw.VirtualValidityMode ?? 'LIFETIME').toUpperCase().trim();
  const virtualValidityMode = (rawValMode === 'DAYS' || rawValMode === 'DATE') ? rawValMode : 'LIFETIME';
  const virtualValidityDays = Math.max(0, parseInt(String(raw.virtualValidityDays ?? raw.VirtualValidityDays ?? 0), 10) || 0);
  const rawValDate = String(raw.virtualValidityDate ?? raw.VirtualValidityDate ?? '').trim();
  let virtualValidityDate = rawValDate === '-' ? '' : rawValDate;
  if (/^\d{4}-\d{2}-\d{2}/.test(virtualValidityDate)) {
    virtualValidityDate = virtualValidityDate.slice(0, 10);
  } else if (/^\d{1,2}[/-]\d{1,2}[/-]\d{4}$/.test(virtualValidityDate)) {
    const m = virtualValidityDate.match(/^(\d{1,2})[/-](\d{1,2})[/-](\d{4})$/);
    if (m) {
      virtualValidityDate = `${m[3]}-${String(Number(m[2])).padStart(2, '0')}-${String(Number(m[1])).padStart(2, '0')}`;
    }
  } else if (virtualValidityDate) {
    const dt = new Date(virtualValidityDate);
    if (!Number.isNaN(dt.getTime())) {
      virtualValidityDate = formatLocalDate(dt);
    }
  }

  const cleanedDesc = String(raw.description || raw.Description || '')
    .replace(/please\s+rate\s+the\s+book\s*[★☆⭐\s]*/gi, '')
    .trim();

  return {
    bookId: String(raw.bookId || raw.id || raw.BookID || '').trim(),
    title: String(raw.title || raw.Title || 'Untitled Book').trim(),
    author: String(raw.author || raw.Author || 'Ranjan Pathshala').trim(),
    category: String(raw.category || raw.Category || 'Shorthand & Skill').trim(),
    description: cleanedDesc,
    coverUrl: rawCov === '-' ? '' : rawCov,
    formatType,
    physicalPrice,
    virtualPrice,
    virtualFileUrl: rawVirt === '-' ? '' : rawVirt,
    virtualAvailable,
    virtualDownloadable,
    virtualValidityMode,
    virtualValidityDays: virtualValidityMode === 'DAYS' ? virtualValidityDays : 0,
    virtualValidityDate: virtualValidityMode === 'DATE' ? virtualValidityDate : '',
    stockQty,
    weightGrams: Math.max(0, Math.min(10000, parseInt(String(raw.weightGrams ?? raw.WeightGrams ?? 0), 10) || 0)),
    recommendedBatch: String(raw.recommendedBatch ?? raw.RecommendedBatch ?? '').trim() === '-' ? '' : String(raw.recommendedBatch ?? raw.RecommendedBatch ?? '').trim(),
    expectedRestockDate: String(raw.expectedRestockDate ?? raw.ExpectedRestockDate ?? '').trim() === '-' ? '' : String(raw.expectedRestockDate ?? raw.ExpectedRestockDate ?? '').trim(),
    avgRating: Math.max(0, Math.min(5, Number(raw.avgRating ?? raw.AvgRating ?? 0) || 0)),
    reviewCount: Math.max(0, parseInt(String(raw.reviewCount ?? raw.ReviewCount ?? 0), 10) || 0),
    isActive: activeFlag
  };
}

export function formatBookVirtualValidityLabel(book) {
  const b = book ? normalizeBookRecord(book) : null;
  if (!b) return 'Lifetime-Unlocked';
  if (b.virtualValidityMode === 'DAYS' && b.virtualValidityDays > 0) {
    return `${b.virtualValidityDays} Days Access After Purchase`;
  }
  if (b.virtualValidityMode === 'DATE' && b.virtualValidityDate) {
    return `Valid Till ${formatHumanReadableDate(b.virtualValidityDate) || b.virtualValidityDate}`;
  }
  return 'Lifetime-Unlocked';
}

export function normalizeBookCouponRecord(raw = {}) {
  const targetBookIds = normalizeBookCouponTargetIds(raw.targetBookIds ?? raw.TargetBookIds);
  const rawApplies = String(raw.appliesTo ?? raw.AppliesTo ?? '').toUpperCase().trim();
  const appliesTo = (rawApplies === 'SPECIFIC' || targetBookIds.length > 0) ? 'SPECIFIC' : 'ALL';
  const formatScope = normalizeBookCouponFormatScope(raw.formatScope ?? raw.FormatScope ?? 'BOTH');
  const rawAct = raw.active !== undefined ? raw.active : (raw.Active !== undefined ? raw.Active : 'YES');
  const active = rawAct !== false && !['no', 'false', '0'].includes(String(rawAct).toLowerCase().trim());
  const dType = String(raw.discountType ?? raw.DiscountType ?? 'FLAT').toUpperCase().trim() === 'PERCENT' ? 'PERCENT' : 'FLAT';
  const rawUntil = String(raw.validUntil ?? raw.ValidUntil ?? '').trim();
  let validUntil = rawUntil === '-' ? '' : rawUntil;
  if (validUntil && !/^\d{4}-\d{2}-\d{2}$/.test(validUntil)) {
    const parsedDt = new Date(validUntil);
    if (!Number.isNaN(parsedDt.getTime())) {
      validUntil = formatLocalDate(parsedDt);
    }
  }
  return {
    code: String(raw.code ?? raw.Code ?? '').trim().toUpperCase(),
    discountType: dType,
    value: Math.max(0, Number(raw.value ?? raw.Value ?? 0) || 0),
    appliesTo,
    targetBookIds,
    formatScope,
    minAmount: Math.max(0, Number(raw.minAmount ?? raw.MinAmount ?? 0) || 0),
    maxUses: Math.max(0, parseInt(String(raw.maxUses ?? raw.MaxUses ?? 0), 10) || 0),
    usedCount: Math.max(0, parseInt(String(raw.usedCount ?? raw.UsedCount ?? 0), 10) || 0),
    validUntil,
    active,
    note: String(raw.note ?? raw.Note ?? '').trim() === '-' ? '' : String(raw.note ?? raw.Note ?? '').trim()
  };
}

export function getBookAvailableFormats(book) {
  const b = normalizeBookRecord(book);
  const physP = Math.max(0, Number(b.physicalPrice || 0) || 0);
  const virtP = Math.max(0, Number(b.virtualPrice || 0) || 0);
  const out = [];
  if (b.formatType === 'physical' || b.formatType === 'both') {
    out.push({
      key: 'physical',
      label: 'Physical Printed Book',
      price: physP,
      mrpPrice: physP,
      available: b.stockQty > 0
    });
  }
  if (b.formatType === 'virtual' || b.formatType === 'both') {
    out.push({
      key: 'virtual',
      label: 'Virtual eBook (Instant PDF)',
      price: virtP,
      mrpPrice: virtP,
      available: b.virtualAvailable !== false
    });
  }
  if (b.formatType === 'both' && b.stockQty > 0 && b.virtualAvailable !== false && (physP > 0 || virtP > 0)) {
    const comboCalc = computeComboBundleDiscount({
      physicalPrice: physP,
      virtualPrice: virtP,
      includePhysical: true,
      includeVirtual: true
    });
    const finalCombo = Math.max(0, Number(comboCalc?.finalAmount ?? (physP + virtP)) || 0);
    const discPct = Math.max(0, Number(comboCalc?.discountPercent ?? 0) || 0);
    const comboSuffix = discPct > 0 ? ` (Save ${discPct}%)` : '';
    out.push({
      key: 'combo',
      label: `Physical + Virtual Combo${comboSuffix}`,
      price: finalCombo,
      mrpPrice: physP + virtP,
      discountPercent: discPct,
      available: true
    });
  }
  return out;
}

function findCatalogBookMeta(bookId) {
  const id = String(bookId || '').trim().toLowerCase();
  if (!id) return null;
  return _bookStoreCatalogCache.find((b) => String(b.bookId || '').trim().toLowerCase() === id)
    || (Array.isArray(portalState.booksCatalog)
      ? portalState.booksCatalog.find((b) => String(b.bookId || '').trim().toLowerCase() === id)
      : null)
    || null;
}

function getApprovedVirtualOrderForBook(bookId) {
  const id = String(bookId || '').trim().toLowerCase();
  if (!id) return null;
  const bookMeta = findCatalogBookMeta(id);
  const myEmail = String(portalState.currentUser?.email || '').toLowerCase().trim();
  const myUid = String(portalState.currentUser?.userId || '').toLowerCase().trim();
  return _bookOrdersCache.find((o) => {
    const oEmail = String(o.userEmail || o.UserEmail || '').toLowerCase().trim();
    const oUid = String(o.userId || o.UserID || '').toLowerCase().trim();
    const oBookId = String(o.bookId || o.BookID || '').trim().toLowerCase();
    const oFmt = String(o.formatType || o.formatChosen || o.FormatType || o.FormatChosen || '').toLowerCase().trim();
    const oStatus = String(o.status || o.Status || '').toLowerCase().trim();
    const ownerOk = (myEmail && oEmail === myEmail) || (myUid && oUid === myUid);
    const hasDigitalFormat = (oFmt === 'virtual' || oFmt === 'combo');
    if (!(oBookId === id && ownerOk && hasDigitalFormat && (oStatus === 'approved' || oStatus === 'delivered'))) {
      return false;
    }
    const validity = evaluateVirtualBookOrderValidity(o, portalState.currentUser, Date.now(), bookMeta);
    return validity.isValid;
  }) || null;
}

async function ensureBookStoreUpiFeeConfigLoaded() {
  const existingCfg = getResolvedFeeConfig();
  if (existingCfg.upiId || existingCfg.qrImageUrl || _feeConfigLoadedForBooks) {
    return existingCfg;
  }
  _feeConfigLoadedForBooks = true;
  try {
    const cfgRes = await apiCall('getFeeConfig', {}, true);
    if (cfgRes && cfgRes.success && cfgRes.feeConfig) {
      portalState.globalData = portalState.globalData || {};
      portalState.globalData.feeConfig = cfgRes.feeConfig;
    }
  } catch (_e) {}
  return getResolvedFeeConfig();
}

const BOOK_STORE_FAST_CACHE_KEY = 'rp_book_store_fast_cache_v1';

function buildBookStoreSkeletonCardsHtml(count = 4) {
  return Array.from({ length: count }).map(() => `
    <div class="rp-book-skeleton-card" aria-hidden="true">
      <div class="rp-skel rp-skel-cover"></div>
      <div class="rp-skel rp-skel-line is-short"></div>
      <div class="rp-skel rp-skel-line is-title"></div>
      <div class="rp-skel rp-skel-line"></div>
      <div class="rp-skel rp-skel-box"></div>
    </div>`).join('');
}

export async function loadAndRenderBookStore(silentBackground = false) {
  const grid = document.getElementById('books-catalog-grid');
  if (_bookStoreCatalogCache.length === 0) {
    try {
      const rawFast = localStorage.getItem(BOOK_STORE_FAST_CACHE_KEY);
      if (rawFast) {
        const parsed = JSON.parse(rawFast);
        if (parsed && Array.isArray(parsed.books) && parsed.books.length > 0) {
          _bookStoreCatalogCache = parsed.books.map(normalizeBookRecord).filter((b) => b.isActive);
          portalState.booksCatalog = _bookStoreCatalogCache;
          if (Array.isArray(parsed.coupons)) {
            _bookCouponsCache = parsed.coupons.map(normalizeBookCouponRecord).filter((c) => c.code);
          }
        }
      }
    } catch (_fcErr) {}
  }

  const isInitialLoad = _bookStoreCatalogCache.length === 0;
  if (grid && isInitialLoad) {
    grid.innerHTML = buildBookStoreSkeletonCardsHtml(4);
  } else if (!isInitialLoad) {
    syncBookStoreMetaControls();
    renderBookStoreGrid();
    renderMyBookOrdersList();
  }

  const nowMs = Date.now();
  const _isLowDataBooks = (() => {
    try {
      const conn = navigator && (navigator.connection || navigator.mozConnection || navigator.webkitConnection);
      if (!conn) return false;
      const eff = String(conn.effectiveType || '').toLowerCase();
      return Boolean(conn.saveData || eff === 'slow-2g' || eff === '2g' || eff === '3g');
    } catch (_cErr) {
      return false;
    }
  })();
  const booksCooldownMs = _isLowDataBooks ? 360000 : 180000;
  if (!silentBackground && !isInitialLoad && _lastBookStoreFetchedAt > 0 && (nowMs - _lastBookStoreFetchedAt) < booksCooldownMs) {
    const countBadge = document.getElementById('books-my-orders-count');
    if (countBadge) countBadge.textContent = String(_bookOrdersCache.length);
    const wishBadge = document.getElementById('books-wishlist-count');
    if (wishBadge) wishBadge.textContent = String(readBookWishlistSet().size);
    return;
  }
  if (_inFlightBookStoreFetch && !silentBackground) {
    return _inFlightBookStoreFetch;
  }

  _inFlightBookStoreFetch = (async () => {
  try {
    const hasFeeCfgAlready = Boolean(portalState.globalData && portalState.globalData.feeConfig && Object.keys(portalState.globalData.feeConfig).length > 0);
    const shouldFetchCouponsParallel = _bookCouponsCache.length === 0;
    const [booksRes, ordersRes, couponsRes] = await Promise.all([
      apiCall('getBooks', { includeInactive: false, ...(silentBackground ? { forceFresh: true } : {}) }, true),
      portalState.currentUser?.email ? apiCall('getBookOrders', { scope: 'mine' }, true) : Promise.resolve({ success: true, orders: [] }),
      shouldFetchCouponsParallel ? apiCall('getBookCoupons', { includeInactive: false }, true).catch(() => null) : Promise.resolve(null),
      hasFeeCfgAlready ? Promise.resolve() : ensureBookStoreUpiFeeConfigLoaded()
    ]);

    if (booksRes && booksRes.success && Array.isArray(booksRes.books)) {
      _bookStoreCatalogCache = booksRes.books.map(normalizeBookRecord).filter((b) => b.isActive);
      portalState.booksCatalog = _bookStoreCatalogCache;
      _lastBookStoreFetchedAt = Date.now();
    } else if (!silentBackground && _bookStoreCatalogCache.length === 0 && booksRes && booksRes.success === false) {
      if (typeof showToast === 'function') {
        showToast(booksRes.message ? `⚠️ Could not load books: ${booksRes.message}` : '⚠️ Could not load books right now. Please try again.', 'warning');
      }
    }
    if (booksRes && Array.isArray(booksRes.bookCoupons)) {
      _bookCouponsCache = booksRes.bookCoupons.map(normalizeBookCouponRecord).filter((c) => c.code);
      portalState.bookCoupons = _bookCouponsCache;
    } else if (couponsRes && Array.isArray(couponsRes.coupons)) {
      _bookCouponsCache = couponsRes.coupons.map(normalizeBookCouponRecord).filter((c) => c.code);
      portalState.bookCoupons = _bookCouponsCache;
    }
    try {
      localStorage.setItem(BOOK_STORE_FAST_CACHE_KEY, JSON.stringify({
        books: _bookStoreCatalogCache,
        coupons: _bookCouponsCache,
        savedAt: Date.now()
      }));
    } catch (_saveErr) {}
    if (ordersRes && ordersRes.success && Array.isArray(ordersRes.orders)) {
      _bookOrdersCache = ordersRes.orders;
      portalState.myBookOrders = _bookOrdersCache;
    }
  } catch (e) {
    console.warn('Book store fetch error:', e);
    if (!silentBackground && _bookStoreCatalogCache.length === 0 && typeof showToast === 'function') {
      showToast('⚠️ Could not load books. Please check your internet connection.', 'warning');
    }
  }
  })().finally(() => {
    _inFlightBookStoreFetch = null;
  });
  await _inFlightBookStoreFetch;

  const countBadge = document.getElementById('books-my-orders-count');
  if (countBadge) countBadge.textContent = String(_bookOrdersCache.length);
  const wishBadge = document.getElementById('books-wishlist-count');
  if (wishBadge) wishBadge.textContent = String(readBookWishlistSet().size);

  syncBookStoreMetaControls();
  renderBookStoreGrid();
  renderMyBookOrdersList();
}

export async function preloadBookStoreDataIdle() {
  if (!portalState.currentUser || !portalState.currentUser.userId) return;
  const uid = String(portalState.currentUser.userId).trim();
  if (!uid || uid.toUpperCase() === 'GUEST') return;
  if (_inFlightBookStoreFetch) return _inFlightBookStoreFetch;
  if (_bookStoreCatalogCache.length > 0 && _lastBookStoreFetchedAt > 0 && (Date.now() - _lastBookStoreFetchedAt) < 120000) {
    return;
  }
  const fetchPromise = (async () => {
    try {
      const hasFeeCfgAlready = Boolean(portalState.globalData && portalState.globalData.feeConfig && Object.keys(portalState.globalData.feeConfig).length > 0);
      const [booksRes, ordersRes] = await Promise.all([
        apiCall('getBooks', { includeInactive: false }, true),
        portalState.currentUser?.email ? apiCall('getBookOrders', { scope: 'mine' }, true) : Promise.resolve({ success: true, orders: [] }),
        hasFeeCfgAlready ? Promise.resolve() : ensureBookStoreUpiFeeConfigLoaded()
      ]);
      if (booksRes && booksRes.success && Array.isArray(booksRes.books)) {
        _bookStoreCatalogCache = booksRes.books.map(normalizeBookRecord).filter((b) => b.isActive);
        portalState.booksCatalog = _bookStoreCatalogCache;
        _lastBookStoreFetchedAt = Date.now();
      }
      if (booksRes && Array.isArray(booksRes.bookCoupons)) {
        _bookCouponsCache = booksRes.bookCoupons.map(normalizeBookCouponRecord).filter((c) => c.code);
        portalState.bookCoupons = _bookCouponsCache;
      } else if (_bookCouponsCache.length === 0) {
        try {
          const cRes = await apiCall('getBookCoupons', { includeInactive: false }, true);
          if (cRes && Array.isArray(cRes.coupons)) {
            _bookCouponsCache = cRes.coupons.map(normalizeBookCouponRecord).filter((c) => c.code);
            portalState.bookCoupons = _bookCouponsCache;
          }
        } catch (_cErr) {}
      }
      try {
        localStorage.setItem(BOOK_STORE_FAST_CACHE_KEY, JSON.stringify({
          books: _bookStoreCatalogCache,
          coupons: _bookCouponsCache,
          savedAt: Date.now()
        }));
      } catch (_saveErr) {}
      if (ordersRes && ordersRes.success && Array.isArray(ordersRes.orders)) {
        _bookOrdersCache = ordersRes.orders;
        portalState.myBookOrders = _bookOrdersCache;
      }
      if (portalState.activeTab === 'books') {
        const countBadge = document.getElementById('books-my-orders-count');
        if (countBadge) countBadge.textContent = String(_bookOrdersCache.length);
        const wishBadge = document.getElementById('books-wishlist-count');
        if (wishBadge) wishBadge.textContent = String(readBookWishlistSet().size);
        syncBookStoreMetaControls();
        renderBookStoreGrid();
        renderMyBookOrdersList();
      }
    } catch (_e) {
    } finally {
      if (_inFlightBookStoreFetch === fetchPromise) _inFlightBookStoreFetch = null;
    }
  })();
  _inFlightBookStoreFetch = fetchPromise;
  return fetchPromise;
}
if (typeof window !== 'undefined') {
  window.preloadBookStoreDataIdle = preloadBookStoreDataIdle;
}

function syncBookStoreMetaControls() {
  const catSel = document.getElementById('books-category-filter');
  if (catSel) {
    const prevVal = String(catSel.value || 'all');
    const cats = Array.from(new Set(_bookStoreCatalogCache.map((b) => String(b.category || '').trim()).filter(Boolean))).sort((a, b) => a.localeCompare(b));
    catSel.innerHTML = `<option value="all">All Categories</option>` +
      cats.map((c) => `<option value="${escapeHtml(c)}">${escapeHtml(c)}</option>`).join('');
    if (prevVal === 'all' || cats.includes(prevVal)) {
      catSel.value = prevVal;
    } else {
      catSel.value = 'all';
    }
    if (catSel.selectedIndex < 0 && catSel.options.length > 0) catSel.selectedIndex = 0;
  }

  const sortSel = document.getElementById('books-sort-select');
  if (sortSel && (sortSel.selectedIndex < 0 || !sortSel.value)) {
    sortSel.value = 'recommended';
    if (sortSel.selectedIndex < 0 && sortSel.options.length > 0) sortSel.selectedIndex = 0;
  }
}

export function filterBookStoreCatalog(filterKey, btnEl) {
  _activeBookFilter = String(filterKey || 'all').toLowerCase();
  document.querySelectorAll('#books-format-filter-bar .subtab-btn').forEach((b) => b.classList.remove('active'));
  if (btnEl) btnEl.classList.add('active');

  const catalogSec = document.getElementById('books-catalog-section');
  const ordersSec = document.getElementById('books-orders-section');
  if (_activeBookFilter === 'orders') {
    if (catalogSec) catalogSec.style.display = 'none';
    if (ordersSec) ordersSec.style.display = 'block';
    renderMyBookOrdersList();
  } else {
    if (catalogSec) catalogSec.style.display = 'block';
    if (ordersSec) ordersSec.style.display = 'none';
    renderBookStoreGrid();
  }
}

function getBookSortEffectivePrice(b) {
  if (b.formatType === 'physical') return Number(b.physicalPrice || 0);
  if (b.formatType === 'virtual') return Number(b.virtualPrice || 0);
  const avail = [];
  if (b.stockQty > 0) avail.push(Number(b.physicalPrice || 0));
  if (b.virtualAvailable !== false) avail.push(Number(b.virtualPrice || 0));
  if (!avail.length) return Number(b.virtualPrice || b.physicalPrice || 0);
  return Math.min(...avail);
}

export function renderBookStoreGrid() {
  const grid = document.getElementById('books-catalog-grid');
  if (!grid) return;
  registerCardBoundaryRetryHandler('bookstore', () => renderBookStoreGrid());
  renderSectionBoundary(grid, { kind: 'Book Store', title: 'Book catalog couldn\u2019t load right now', retryKey: 'bookstore' }, () => {

  const wishlistSet = readBookWishlistSet();
  const wishBadge = document.getElementById('books-wishlist-count');
  if (wishBadge) wishBadge.textContent = String(wishlistSet.size);

  const restockBannerId = 'books-restock-alert-banner';
  let restockBanner = document.getElementById(restockBannerId);
  const restockedItems = findRestockedWatchedBooks(_bookStoreCatalogCache, getBookRestockWatchIds());
  if (restockedItems.length > 0 && grid.parentElement) {
    if (!restockBanner) {
      restockBanner = document.createElement('div');
      restockBanner.id = restockBannerId;
      restockBanner.style.cssText = 'margin:0 0 12px 0; padding:10px 14px; border-radius:10px; background:rgba(16,185,129,0.12); border:1px solid rgba(16,185,129,0.35); color:#065f46; font-size:12.5px; font-weight:700; display:flex; align-items:center; justify-content:space-between; gap:10px; flex-wrap:wrap;';
      grid.parentElement.insertBefore(restockBanner, grid);
    }
    const titles = restockedItems.map((i) => i.title).slice(0, 3).join(', ');
    restockBanner.style.display = 'flex';
    restockBanner.innerHTML = `<span><i class="fa-solid fa-bell"></i> Back in stock: <strong>${escapeHtml(titles)}</strong>${restockedItems.length > 3 ? ` (+${restockedItems.length - 3} more)` : ''}!</span><button type="button" class="btn btn-sm btn-secondary" style="padding:2px 8px; font-size:11px;" onclick="this.parentElement.style.display='none'">Dismiss</button>`;
  } else if (restockBanner) {
    restockBanner.style.display = 'none';
  }

  // Live Dispatch Pause Notice banner (cached per session via public getDispatchPauseNotice)
  if (grid.parentElement && !window.__rpDispatchPauseFetched) {
    window.__rpDispatchPauseFetched = true;
    apiCall('getDispatchPauseNotice', {}, true).then((dpRes) => {
      if (!dpRes || !dpRes.success || !dpRes.active || !dpRes.message) return;
      const pauseId = 'rp-dispatch-pause-banner';
      let pEl = document.getElementById(pauseId);
      if (!pEl && grid.parentElement) {
        pEl = document.createElement('div');
        pEl.id = pauseId;
        pEl.className = 'rp-dispatch-pause-banner';
        grid.parentElement.insertBefore(pEl, grid);
      }
      if (pEl) {
        const resumeTxt = dpRes.resumeDate ? ` · Expected dispatch resume: <strong>${escapeHtml(String(dpRes.resumeDate))}</strong>` : '';
        pEl.innerHTML = `<i class="fa-solid fa-truck-clock" aria-hidden="true"></i> <span><strong>Dispatch Notice:</strong> ${escapeHtml(String(dpRes.message))}${resumeTxt}</span>`;
      }
    }).catch(() => {});
  }

  // Quick Printed Book Bundle Presets (1-tap -> combined cart)
  const bundleStripId = 'rp-book-bundles-strip';
  let bundleStrip = document.getElementById(bundleStripId);
  const bundlePresets = buildBookBundlePresets(_bookStoreCatalogCache);
  if (bundlePresets.length > 0 && grid.parentElement) {
    if (!bundleStrip) {
      bundleStrip = document.createElement('div');
      bundleStrip.id = bundleStripId;
      bundleStrip.className = 'rp-bundle-strip';
      grid.parentElement.insertBefore(bundleStrip, grid);
    }
    bundleStrip.style.display = 'flex';
    bundleStrip.innerHTML = bundlePresets.map((p) => `
      <div class="rp-bundle-card">
        <div class="rp-bundle-copy">
          <strong><i class="fa-solid fa-boxes-stacked" aria-hidden="true"></i> ${escapeHtml(p.label)}</strong>
          <span>${escapeHtml(p.subtitle)}</span>
        </div>
        <button type="button" class="btn btn-secondary btn-sm" onclick="window.addBookBundleToCart && window.addBookBundleToCart('${escapeJsSingleQuoteArg(p.id)}')">
          + Add Set (₹${formatInr(p.totalInr)})
        </button>
      </div>`).join('');
  } else if (bundleStrip) {
    bundleStrip.style.display = 'none';
  }

  const searchInputEl = document.getElementById('books-search-input');
  const searchClearBtn = document.getElementById('books-search-clear-btn');
  const rawQuery = String(searchInputEl?.value || '');
  if (searchClearBtn) searchClearBtn.style.display = rawQuery.trim() ? 'inline-flex' : 'none';
  const query = rawQuery.toLowerCase().trim();
  const catFilterEl = document.getElementById('books-category-filter');
  if (catFilterEl && catFilterEl.selectedIndex < 0 && catFilterEl.options.length > 0) {
    catFilterEl.value = 'all';
    if (catFilterEl.selectedIndex < 0) catFilterEl.selectedIndex = 0;
  }
  const sortSelEl = document.getElementById('books-sort-select');
  if (sortSelEl && (sortSelEl.selectedIndex < 0 || !sortSelEl.value)) {
    sortSelEl.value = 'recommended';
    if (sortSelEl.selectedIndex < 0 && sortSelEl.options.length > 0) sortSelEl.selectedIndex = 0;
  }
  const catFilter = String(catFilterEl?.value || 'all').trim();
  const sortMode = String(sortSelEl?.value || 'recommended').trim();

  const filtered = _bookStoreCatalogCache.filter((b) => {
    if (_activeBookFilter === 'physical' && b.formatType !== 'physical' && b.formatType !== 'both') return false;
    if (_activeBookFilter === 'virtual' && b.formatType !== 'virtual' && b.formatType !== 'both') return false;
    if (_activeBookFilter === 'wishlist' && !wishlistSet.has(b.bookId)) return false;
    if (catFilter !== 'all' && String(b.category || '').trim() !== catFilter) return false;
    if (query) {
      const hay = `${b.title} ${b.author} ${b.category} ${b.description}`.toLowerCase();
      if (!hay.includes(query)) return false;
    }
    return true;
  });

  const activeUserBatch = String(portalState.currentUser?.batch || portalState.currentUser?.Batch || '').trim();
  if (sortMode === 'price-asc') {
    filtered.sort((a, b) => getBookSortEffectivePrice(a) - getBookSortEffectivePrice(b));
  } else if (sortMode === 'price-desc') {
    filtered.sort((a, b) => getBookSortEffectivePrice(b) - getBookSortEffectivePrice(a));
  } else if (sortMode === 'title-asc') {
    filtered.sort((a, b) => String(a.title || '').localeCompare(String(b.title || '')));
  } else if (activeUserBatch) {
    filtered.sort((a, b) => Number(isBookRecommendedForBatch(b, activeUserBatch)) - Number(isBookRecommendedForBatch(a, activeUserBatch)));
  }

  if (filtered.length === 0) {
    grid.innerHTML = `
      <div style="grid-column: 1 / -1; text-align: center; padding: 36px 16px; border: 1px dashed var(--border); border-radius: 12px; color: var(--text-muted);">
        <i class="fa-solid ${ _activeBookFilter === 'wishlist' ? 'fa-heart' : 'fa-book-open' }" style="font-size: 28px; opacity: 0.45; margin-bottom: 8px; display: block;"></i>
        <strong>${_activeBookFilter === 'wishlist' ? 'Your Saved Wishlist is empty.' : 'No books match this filter yet.'}</strong>
        <div style="font-size: 12px; margin-top: 4px;">${_activeBookFilter === 'wishlist' ? 'Tap the heart icon on any book to bookmark it for later.' : 'Check back soon or adjust your category, format, or search filter.'}</div>
      </div>`;
    return;
  }

  grid.innerHTML = filtered.map((b, bIdx) => renderCardBoundaryHtml(
    { kind: 'Book', id: String(b?.bookId || bIdx), title: String(b?.title || 'Book'), retryKey: 'bookstore' },
    () => {
    const safeCover = b.coverUrl ? resolveBookCoverUrl(b.coverUrl) : '';
    const unlockedVirtual = getApprovedVirtualOrderForBook(b.bookId);
    const hasPhysical = b.formatType === 'physical' || b.formatType === 'both';
    const hasVirtual = b.formatType === 'virtual' || b.formatType === 'both';
    const canBuyPhysical = hasPhysical && b.stockQty > 0;
    const canBuyVirtual = hasVirtual && b.virtualAvailable !== false;
    const noFormatPurchasable = !canBuyPhysical && !canBuyVirtual;
    const buyDisabled = unlockedVirtual ? !canBuyPhysical : noFormatPurchasable;
    const buyLabel = unlockedVirtual
      ? (canBuyPhysical ? 'Order Printed Copy' : 'Print Out of Stock')
      : (noFormatPurchasable ? 'Unavailable' : 'Buy Book');
    const isWishlisted = wishlistSet.has(b.bookId);
    const revCache = _bookReviewsCacheMap[b.bookId];
    const revCount = (revCache && typeof revCache.count === 'number')
      ? revCache.count
      : (Number(b.reviewCount || 0) || 0);
    const revAvg = (revCache && typeof revCache.avg === 'number')
      ? revCache.avg
      : (Number(b.avgRating || 0) || 0);
    const avgRatingText = revCount > 0 && revAvg > 0
      ? `${revAvg.toFixed(1)} · Reviews (${revCount})`
      : `Reviews (${revCount})`;
    const hasSamplePreview = hasVirtual && b.virtualFileUrl && b.virtualFileUrl !== '-';
    const safeBid = escapeHtml(b.bookId);
    const bundleBadge = (b.formatType === 'both' && canBuyPhysical && canBuyVirtual)
      ? computeBundleSavingsBadge(b.physicalPrice, b.virtualPrice)
      : { hasComboSavings: false, savedInr: 0, savedPct: 0 };
    const comboSavingsPct = bundleBadge.hasComboSavings ? bundleBadge.savedPct : 0;

    return `
      <article class="rp-book-card">
        <div class="rp-book-cover">
          <button type="button" onclick="toggleBookWishlist('${safeBid}')" title="${isWishlisted ? 'Remove from Saved Wishlist' : 'Save to Wishlist'}" aria-label="Toggle Wishlist" class="rp-book-wish-btn ${isWishlisted ? 'is-saved' : ''}">
            <i class="${isWishlisted ? 'fa-solid' : 'fa-regular'} fa-heart"></i>
          </button>
          ${safeCover
            ? `<img src="${escapeHtml(safeCover)}" alt="${escapeHtml(b.title)}" loading="lazy" decoding="async" referrerpolicy="no-referrer" crossorigin="anonymous" onerror="this.style.display='none'; this.nextElementSibling.style.display='flex';">
               <div class="rp-book-cover-fallback" style="display:none;"><i class="fa-solid fa-book"></i><span>RP Book</span></div>`
            : `<div class="rp-book-cover-fallback"><i class="fa-solid fa-book-bookmark"></i><span>${escapeHtml(b.category)}</span></div>`
          }
        </div>
        <div class="rp-book-meta-row">
          <span class="rp-book-cat-label">${escapeHtml(b.category)}</span>
          <button type="button" onclick="openBookReviewsModal('${safeBid}')" class="rp-book-review-btn" title="Read or write book reviews">
            <i class="${revCount > 0 ? 'fa-solid' : 'fa-regular'} fa-star"></i> ${escapeHtml(avgRatingText)}
          </button>
        </div>
        ${isBookRecommendedForBatch(b, activeUserBatch) ? `<div class="rp-book-rec-badge"><i class="fa-solid fa-star" aria-hidden="true"></i> Recommended for ${escapeHtml(activeUserBatch)}</div>` : ''}
        <h3 class="rp-book-title">${escapeHtml(b.title)}</h3>
        <div class="rp-book-author">By ${escapeHtml(b.author)} · ${escapeHtml(getBookFormatLabel(b.formatType))}</div>
        ${b.description ? `<p class="rp-book-desc">${escapeHtml(b.description)}</p>` : ''}
        <div class="rp-book-price-box" style="margin-top: auto;">
          ${hasPhysical ? `
            <div class="rp-book-price-row">
              <span class="rp-book-price-lbl"><i class="fa-solid fa-box"></i> Physical Copy</span>
              <span class="rp-book-price-end">
                <strong class="rp-book-price-val mono-num">₹${formatInr(b.physicalPrice)}</strong>
                ${b.stockQty <= 0 ? `<span class="rp-book-stock-out rp-book-stock-badge">Out of stock${b.expectedRestockDate ? ` · ETA ${escapeHtml(formatHumanReadableDate(b.expectedRestockDate) || b.expectedRestockDate)}` : ''}</span>` : (b.stockQty < 10 ? `<span class="rp-book-stock-low rp-book-stock-badge">${b.stockQty} left</span>` : '')}
              </span>
            </div>` : ''}
          ${hasVirtual ? `
            <div class="rp-book-price-row">
              <span class="rp-book-price-lbl"><i class="fa-solid fa-file-pdf" style="color:${b.virtualAvailable ? '#0d9488' : '#dc2626'};"></i> Virtual eBook</span>
              <span class="rp-book-price-end">
                <strong class="rp-book-price-val mono-num" style="color: ${b.virtualAvailable ? '#0d9488' : '#64748b'};">₹${formatInr(b.virtualPrice)}</strong>
                ${!b.virtualAvailable ? '<span class="rp-book-stock-out rp-book-stock-badge">Unavailable</span>' : ''}
              </span>
            </div>
            <div class="rp-book-validity-row">
              <span class="mono-num"><i class="fa-solid fa-clock" style="color:#0d9488;"></i> ${escapeHtml(formatBookVirtualValidityLabel(b))}</span>
              <span>${b.virtualDownloadable ? 'Watermarked PDF DL' : 'Website Reader'}</span>
            </div>` : ''}
          ${comboSavingsPct > 0 ? `
            <div class="rp-book-combo-hint" style="display:flex; align-items:center; justify-content:space-between; gap:6px; flex-wrap:wrap;">
              <span><i class="fa-solid fa-layer-group"></i> Combo saves ₹${formatInr(bundleBadge.savedInr)} (${comboSavingsPct}% off)</span>
              <button type="button" class="btn btn-link btn-sm" style="padding:0; min-height:auto; font-size:11px; font-weight:800; color:#0f766e; text-decoration:underline;" onclick="window.openBookFormatCompareModal && window.openBookFormatCompareModal('${safeBid}')">Compare</button>
            </div>` : ''}
        </div>
        <div class="rp-book-actions">
          ${hasSamplePreview && !unlockedVirtual ? `
            <button type="button" class="btn btn-outline btn-sm rp-book-sample-btn" onclick="openBookFreeSamplePreview('${safeBid}')">
              <i class="fa-solid fa-eye"></i> Free 3-Page Sample
            </button>` : ''}
          ${unlockedVirtual ? `
            <button type="button" class="btn btn-success btn-sm" style="flex:1;" onclick="openPurchasedVirtualBook('${safeBid}')">
              <i class="fa-solid fa-book-open-reader"></i> Read eBook
            </button>` : ''}
          ${unlockedVirtual && b.virtualDownloadable ? `
            <button type="button" class="btn btn-outline btn-sm" style="font-size:11.5px; color:#047857; border-color:rgba(5,150,105,0.4); display:inline-flex; align-items:center; gap:5px;" onclick="downloadWatermarkedVirtualBook('${safeBid}')" title="Download Personalized Watermarked PDF">
              <svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" style="display:inline-block; vertical-align:-2px; flex-shrink:0;"><path d="M12 3v12"/><path d="m7 10 5 5 5-5"/><path d="M5 17v2a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-2"/></svg> PDF
            </button>` : ''}
          ${(!unlockedVirtual || hasPhysical) ? (
            buyDisabled && hasPhysical && b.stockQty <= 0 && !canBuyVirtual
              ? (() => {
                  const isWatching = getBookRestockWatchIds().includes(String(b.bookId || '').trim());
                  return `<button type="button" class="btn ${isWatching ? 'btn-success' : 'btn-outline'} btn-sm" style="flex:1; font-weight:800;" onclick="window.toggleBookRestockAlert && window.toggleBookRestockAlert('${safeBid}')"><i class="fa-${isWatching ? 'solid' : 'regular'} fa-bell"></i> ${isWatching ? 'Alert Active' : 'Notify Me'}</button>`;
                })()
              : `<button type="button" class="btn ${buyDisabled ? 'btn-secondary rp-book-unavailable-btn' : 'btn-primary'} btn-sm" style="flex:1;" ${buyDisabled ? 'disabled aria-disabled="true"' : ''} onclick="openBookCheckoutModal('${safeBid}')">
              <i class="fa-solid ${buyDisabled ? 'fa-ban' : 'fa-cart-shopping'}"></i> ${escapeHtml(buyLabel)}
            </button>${!buyDisabled ? `<button type="button" class="btn btn-secondary btn-sm rp-add-cart-btn" title="Add to combined cart" aria-label="Add ${escapeHtml(b.title || 'book')} to cart" onclick="window.addBookToCart && window.addBookToCart('${safeBid}')"><i class="fa-solid fa-cart-plus" aria-hidden="true"></i></button>` : ''}`
          ) : ''}
        </div>
      </article>`;
  })).join('');
  });
  if (typeof window.syncBookCartBadge === 'function') window.syncBookCartBadge();
}

export function renderMyBookOrdersList() {
  const wrap = document.getElementById('books-my-orders-list');
  if (!wrap) return;
  if (_bookOrdersCache.length === 0) {
    wrap.innerHTML = `<div style="text-align: center; padding: 30px; border: 1px dashed var(--border); border-radius: 12px; color: var(--text-muted);">You haven't ordered any books yet. Browse the catalog to purchase a Physical book or Virtual eBook.</div>`;
    return;
  }

  wrap.innerHTML = _bookOrdersCache.map((o) => {
    const status = String(o.status || o.Status || 'Pending').trim();
    const sLow = status.toLowerCase();
    const statusColor = (sLow === 'approved' || sLow === 'delivered') ? '#059669' : (sLow === 'shipped' ? '#2563eb' : (sLow === 'rejected' ? '#dc2626' : '#d97706'));
    const fmt = String(o.formatType || o.formatChosen || o.FormatType || o.FormatChosen || 'virtual').toLowerCase().trim();
    const isDigitalFmt = (fmt === 'virtual' || fmt === 'combo');
    const isApprovedStatus = (sLow === 'approved' || sLow === 'delivered');
    const bookMeta = _bookStoreCatalogCache.find((b) => b.bookId === String(o.bookId || o.BookID || '').trim()) || null;
    const validityState = isDigitalFmt
      ? evaluateVirtualBookOrderValidity(o, portalState.currentUser, Date.now(), bookMeta)
      : { isBundled: false, isValid: true, validUntilYmd: '', reason: '' };
    const canReadVirtual = isDigitalFmt && isApprovedStatus && validityState.isValid;
    const isExpiredVirtual = isDigitalFmt && isApprovedStatus && !validityState.isValid;
    const amount = Number(o.amount ?? o.amountPaid ?? o.Amount ?? o.AmountPaid ?? 0) || 0;
    const couponCode = String(o.couponCode || o.CouponCode || '').trim();
    const discountAmt = Number(o.discountAmount ?? o.DiscountAmount ?? 0) || 0;
    const dlModeLabel = isDigitalFmt
      ? (bookMeta?.virtualDownloadable ? 'Website Reader + Watermarked PDF' : 'Website View-Only')
      : '';

    const oid = String(o.orderId || o.OrderID || '').trim();
    const courierName = String(o.courierName || o.courierPartner || o.CourierName || o.CourierPartner || '').trim();
    const trackingNo = String(o.trackingNumber || o.TrackingNumber || '').trim();
    const refundSt = String(o.refundStatus || o.RefundStatus || '').trim();
    const canRequestRefund = !refundSt && sLow !== 'rejected' && sLow !== 'refunded' && sLow !== 'cancelled';

    const formattedValidityReason = (validityState && validityState.reason)
      ? String(validityState.reason).replace(/\b(\d{4}-\d{2}-\d{2})\b/g, (m) => formatHumanReadableDate(m) || m)
      : '';

    return `
      <div class="rp-book-order-card">
        <div class="rp-book-order-main">
          <div class="rp-book-order-head">
            <strong class="rp-book-order-title">${escapeHtml(o.bookTitle || o.BookTitle || 'Book Order')}</strong>
            <span class="rp-book-status-tag" style="background: ${statusColor}18; color: ${statusColor};">${escapeHtml(status)}</span>
            ${couponCode && couponCode !== '-' ? `<span class="rp-book-meta-tag is-teal"><i class="fa-solid fa-ticket"></i> ${escapeHtml(couponCode)}${discountAmt > 0 ? ` (-₹${discountAmt})` : ''}</span>` : ''}
            ${refundSt ? `<span class="rp-book-meta-tag is-amber"><i class="fa-solid fa-rotate-left"></i> Refund: ${escapeHtml(refundSt)}</span>` : ''}
            ${isDigitalFmt && formattedValidityReason ? `<span class="rp-book-meta-tag ${validityState.isValid ? 'is-blue' : 'is-red'}"><i class="fa-solid ${validityState.isValid ? 'fa-clock' : 'fa-calendar-xmark'}"></i> ${escapeHtml(formattedValidityReason)}</span>` : ''}
          </div>
          <div class="rp-book-order-specs mono-num">
            <span>Order: <strong>${escapeHtml(oid)}</strong></span>
            <span>Format: <strong>${fmt === 'physical' ? 'Physical Copy' : (fmt === 'combo' ? 'Physical + Virtual Combo' : 'Virtual eBook')}</strong></span>
            <span>Paid: <strong>₹${formatInr(amount)}</strong></span>
            <span>Ref: <strong>${escapeHtml(o.paymentRef || o.PaymentRef || '-')}</strong></span>
            ${dlModeLabel ? `<span>Reader: <strong>${escapeHtml(dlModeLabel)}</strong></span>` : ''}
          </div>
          ${(() => {
            const tl = computeBookOrderTimeline(refundSt ? 'refunded' : status, fmt === 'virtual');
            if (tl.isTerminalError) {
              return `<div style="margin-top:8px; padding:6px 10px; border-radius:8px; background:rgba(220,38,38,0.09); border:1px solid rgba(220,38,38,0.28); font-size:11.5px; font-weight:800; color:#b91c1c;"><i class="fa-solid fa-circle-xmark"></i> Order ${escapeHtml(tl.terminalLabel)}</div>`;
            }
            return `
              <div class="rp-book-order-timeline" aria-label="Order fulfillment timeline" style="margin-top:10px; padding:8px 10px; border-radius:9px; background:var(--background); border:1px solid var(--border);">
                <div style="position:relative; display:grid; grid-template-columns:repeat(4, minmax(0, 1fr)); gap:4px; align-items:start;">
                  <div style="position:absolute; top:9px; left:12%; right:12%; height:3px; border-radius:999px; background:var(--border); z-index:0;">
                    <div style="height:100%; width:${tl.progressPct}%; border-radius:999px; background:linear-gradient(90deg, #059669, #2563eb); transition:width 0.3s ease;"></div>
                  </div>
                  ${tl.steps.map((st) => {
                    const dotBg = st.state === 'done' ? '#059669' : (st.state === 'active' ? '#2563eb' : 'var(--surface)');
                    const dotBorder = st.state === 'pending' ? 'var(--border)' : dotBg;
                    const dotColor = st.state === 'pending' ? 'var(--text-muted)' : '#fff';
                    const txtColor = st.state === 'pending' ? 'var(--text-muted)' : 'var(--secondary)';
                    return `<div style="position:relative; z-index:1; display:flex; flex-direction:column; align-items:center; gap:4px; text-align:center;">
                      <span style="width:20px; height:20px; border-radius:50%; border:2px solid ${dotBorder}; background:${dotBg}; color:${dotColor}; font-size:9px; font-weight:900; display:inline-flex; align-items:center; justify-content:center;">
                        ${st.state === 'done' ? '✓' : (st.state === 'active' ? '•' : '')}
                      </span>
                      <span style="font-size:10px; font-weight:${st.state === 'pending' ? '600' : '800'}; color:${txtColor}; line-height:1.2;">${escapeHtml(st.label)}</span>
                    </div>`;
                  }).join('')}
                </div>
              </div>`;
          })()}
          ${courierName || trackingNo ? (() => {
            const trackUrl = trackingNo && typeof window.buildCourierTrackingUrl === 'function' ? window.buildCourierTrackingUrl(courierName, trackingNo) : '';
            const safeTrackLink = trackUrl ? ` · <a href="${escapeHtml(trackUrl)}" target="_blank" rel="noopener noreferrer" style="color:#0284c7; font-weight:800; text-decoration:underline;">Track Parcel &rarr;</a>` : '';
            const copyBtn = trackingNo && trackingNo !== '-'
              ? ` <button type="button" class="btn btn-secondary btn-sm" style="padding:1px 7px; font-size:10.5px; min-height:22px; margin-left:4px; font-weight:700;" onclick="window.copyBookTrackingNumber('${escapeJsSingleQuoteArg(trackingNo)}')" title="Copy tracking number"><i class="fa-regular fa-copy"></i> Copy</button>`
              : '';
            return `<div class="rp-book-tracking-line"><i class="fa-solid fa-truck-fast"></i> Courier: ${escapeHtml(courierName || 'Partner')} · Tracking ID: <code>${escapeHtml(trackingNo || '-')}</code>${copyBtn}${safeTrackLink}</div>`;
          })() : ''}
          ${o.shippingAddress || o.ShippingAddress ? `<div class="rp-book-subline"><i class="fa-solid fa-location-dot"></i> ${escapeHtml(o.shippingAddress || o.ShippingAddress)}</div>` : ''}
          ${o.adminNote || o.AdminNote ? `<div class="rp-book-note-line"><i class="fa-solid fa-circle-info"></i> ${escapeHtml(o.adminNote || o.AdminNote)}</div>` : ''}
        </div>
        <div class="rp-book-order-actions">
          ${canReadVirtual ? `
            <button type="button" class="btn btn-success btn-sm" onclick="openPurchasedVirtualBook('${escapeJsSingleQuoteArg(o.bookId || o.BookID || '')}', '${escapeJsSingleQuoteArg(o.virtualFileUrl || '')}')">
              <i class="fa-solid fa-book-open-reader"></i> Read eBook
            </button>` : ''}
          ${canReadVirtual && bookMeta?.virtualDownloadable ? `
            <button type="button" class="btn btn-outline btn-sm" onclick="downloadWatermarkedVirtualBook('${escapeJsSingleQuoteArg(o.bookId || o.BookID || '')}')" title="Download digitally watermarked PDF">
              <i class="fa-solid fa-file-shield"></i> Watermarked PDF
            </button>` : ''}
          ${isApprovedStatus ? `
            <button type="button" class="btn btn-secondary btn-sm" onclick="downloadBookOrderGstInvoicePdf('${escapeJsSingleQuoteArg(oid)}')" title="Download Official GST Tax Invoice PDF">
              <i class="fa-solid fa-file-invoice"></i> GST Invoice
            </button>
            <button type="button" class="btn btn-outline btn-sm" onclick="window.openItemizedBookOrderInvoice && window.openItemizedBookOrderInvoice('${escapeJsSingleQuoteArg(oid)}')" title="Print itemized multi-book invoice">
              <i class="fa-solid fa-print"></i> Print Bill
            </button>` : ''}
          ${sLow === 'approved' && fmt !== 'virtual' ? `
            <button type="button" class="btn btn-outline btn-sm" onclick="window.confirmMyBookOrderAddressNow && window.confirmMyBookOrderAddressNow('${escapeJsSingleQuoteArg(oid)}')" title="Confirm your shipping address is correct for dispatch">
              <i class="fa-solid fa-circle-check"></i> Confirm Address
            </button>` : ''}
          ${sLow === 'shipped' && fmt !== 'virtual' ? `
            <button type="button" class="btn btn-success btn-sm" onclick="window.confirmMyBookOrderDeliveredNow && window.confirmMyBookOrderDeliveredNow('${escapeJsSingleQuoteArg(oid)}')" title="Mark this parcel as delivered once received">
              <i class="fa-solid fa-box-open"></i> Mark Delivered
            </button>` : ''}
          ${sLow === 'pending' && !refundSt && fmt !== 'virtual' ? `
            <button type="button" class="btn btn-outline btn-sm" onclick="window.editMyPendingBookOrderAddressModal && window.editMyPendingBookOrderAddressModal('${escapeJsSingleQuoteArg(oid)}')" title="Edit shipping address before approval">
              <i class="fa-solid fa-pen-to-square"></i> Edit Address
            </button>` : ''}
          ${sLow === 'pending' && !refundSt ? `
            <button type="button" class="btn btn-outline btn-sm" style="color:#dc2626; border-color:rgba(220,38,38,0.4);" onclick="window.cancelMyPendingBookOrderModal && window.cancelMyPendingBookOrderModal('${escapeJsSingleQuoteArg(oid)}')" title="Cancel this pending order before approval">
              <i class="fa-solid fa-ban"></i> Cancel Order
            </button>` : ''}
          ${canRequestRefund && sLow !== 'pending' ? `
            <button type="button" class="btn btn-outline btn-sm" style="color:#b45309; border-color:rgba(217,119,6,0.4);" onclick="openBookRefundModal('${escapeJsSingleQuoteArg(oid)}')" title="Request Cancellation or Refund">
              <i class="fa-solid fa-rotate-left"></i> Refund / Cancel
            </button>` : ''}
          ${isExpiredVirtual ? `
            <button type="button" class="btn btn-secondary btn-sm" disabled title="${escapeHtml(validityState.reason || 'Validity Expired')}" style="opacity:0.75; cursor:not-allowed; color:#dc2626;">
              <i class="fa-solid fa-lock"></i> ${escapeHtml(validityState.isBundled ? 'Plan Validity Expired' : 'Access Validity Expired')}
            </button>` : ''}
        </div>
      </div>`;
  }).join('');
}

window.openItemizedBookOrderInvoice = function openItemizedBookOrderInvoice(orderId) {
  const oid = String(orderId || '').trim();
  const order = _bookOrdersCache.find((o) => String(o.orderId || o.OrderID || '').trim() === oid);
  if (!order) return showToast('Order details not found.', 'warning');
  const feeCfg = getResolvedFeeConfig();
  const html = buildItemizedCartInvoiceHtml({
    orderId: oid,
    invoiceNumber: String(order.invoiceNumber || order.InvoiceNumber || oid),
    userName: String(order.shippingName || order.userName || portalState.currentUser?.name || 'Student'),
    shippingAddress: String(order.shippingAddress || order.ShippingAddress || ''),
    pincode: String(order.pincode || order.Pincode || ''),
    bookTitle: String(order.bookTitle || order.BookTitle || 'Book Order'),
    formatChosen: String(order.formatChosen || order.formatType || 'both'),
    amountPaid: Number(order.amount ?? order.amountPaid ?? 0) || 0,
    discountAmount: Number(order.discountAmount ?? order.DiscountAmount ?? 0) || 0,
    couponCode: String(order.couponCode || order.CouponCode || ''),
    itemsJson: String(order.itemsJson || order.ItemsJSON || ''),
  }, {
    gstEnabled: Boolean(feeCfg?.gstEnabled),
    gstin: String(feeCfg?.gstin || ''),
  });
  const win = document.createElement('div');
  win.className = 'rp-re-modal-backdrop';
  win.setAttribute('role', 'dialog');
  win.setAttribute('aria-modal', 'true');
  win.innerHTML = `<div class="rp-re-modal-card rp-halfpage-modal-card">
    <div class="rp-re-modal-head"><div><span class="rp-re-modal-kicker">Itemized Receipt</span><h3>Invoice · ${escapeHtml(oid)}</h3></div><button type="button" class="rp-re-modal-close" aria-label="Close invoice">&times;</button></div>
    <div class="rp-halfpage-sheet">${html}</div>
    <div class="rp-re-modal-foot"><button type="button" class="btn btn-primary btn-sm" id="rp-inv-print-now"><i class="fa-solid fa-print"></i> Print / Save PDF</button></div>
  </div>`;
  win.querySelector('.rp-re-modal-close')?.addEventListener('click', () => win.remove());
  win.addEventListener('click', (e) => { if (e.target === win) win.remove(); });
  win.querySelector('#rp-inv-print-now')?.addEventListener('click', () => window.print());
  document.body.appendChild(win);
};

window.editMyPendingBookOrderAddressModal = function editMyPendingBookOrderAddressModal(orderId) {
  const oid = String(orderId || '').trim();
  const order = _bookOrdersCache.find((o) => String(o.orderId || o.OrderID || '').trim() === oid);
  if (!order) return showToast('Order not found.', 'warning');
  document.getElementById('rp-edit-addr-modal')?.remove();
  const modal = document.createElement('div');
  modal.id = 'rp-edit-addr-modal';
  modal.className = 'rp-re-modal-backdrop';
  modal.setAttribute('role', 'dialog');
  modal.setAttribute('aria-modal', 'true');
  modal.innerHTML = `<div class="rp-re-modal-card" style="max-width:460px;">
    <div class="rp-re-modal-head"><div><span class="rp-re-modal-kicker">Pending Order · ${escapeHtml(oid)}</span><h3>Edit Shipping Address</h3></div><button type="button" class="rp-re-modal-close" aria-label="Close">&times;</button></div>
    <div style="padding:14px 16px; display:flex; flex-direction:column; gap:10px;">
      <label class="rp-ops-label">Full Address<textarea id="rp-ea-addr" class="form-control" rows="3">${escapeHtml(String(order.shippingAddress || order.ShippingAddress || ''))}</textarea></label>
      <label class="rp-ops-label">6-Digit PIN Code<input id="rp-ea-pin" class="form-control" maxlength="6" inputmode="numeric" value="${escapeHtml(String(order.pincode || order.Pincode || ''))}" /></label>
      <label class="rp-ops-label">Phone (optional)<input id="rp-ea-phone" class="form-control" maxlength="15" value="${escapeHtml(String(order.phone || order.shippingPhone || ''))}" /></label>
    </div>
    <div class="rp-re-modal-foot"><button type="button" class="btn btn-secondary btn-sm" id="rp-ea-cancel">Cancel</button><button type="button" class="btn btn-primary btn-sm" id="rp-ea-save">Save Address</button></div>
  </div>`;
  const close = () => modal.remove();
  modal.querySelector('.rp-re-modal-close')?.addEventListener('click', close);
  modal.querySelector('#rp-ea-cancel')?.addEventListener('click', close);
  modal.querySelector('#rp-ea-save')?.addEventListener('click', async () => {
    const res = await apiCall('editMyPendingBookOrderAddress', {
      orderId: oid,
      shippingAddress: String(modal.querySelector('#rp-ea-addr')?.value || '').trim(),
      pincode: String(modal.querySelector('#rp-ea-pin')?.value || '').trim(),
      phone: String(modal.querySelector('#rp-ea-phone')?.value || '').trim(),
    });
    if (res && res.success) {
      showToast(res.message || 'Address updated!', 'success');
      close();
      if (typeof loadAndRenderBookStore === 'function') loadAndRenderBookStore(true);
    } else {
      showToast((res && res.message) || 'Could not update address.', 'error');
    }
  });
  document.body.appendChild(modal);
};

window.confirmMyBookOrderAddressNow = async function confirmMyBookOrderAddressNow(orderId) {
  const res = await apiCall('confirmMyBookOrderAddress', { orderId: String(orderId || '').trim() });
  if (res && res.success) {
    showToast(res.message || 'Shipping address confirmed!', 'success');
    if (typeof loadAndRenderBookStore === 'function') loadAndRenderBookStore(true);
  } else {
    showToast((res && res.message) || 'Could not confirm address.', 'error');
  }
};

window.confirmMyBookOrderDeliveredNow = async function confirmMyBookOrderDeliveredNow(orderId) {
  const res = await apiCall('confirmMyBookOrderDelivery', { orderId: String(orderId || '').trim() });
  if (res && res.success) {
    showToast(res.message || 'Marked as delivered!', 'success');
    if (typeof loadAndRenderBookStore === 'function') loadAndRenderBookStore(true);
  } else {
    showToast((res && res.message) || 'Could not confirm delivery.', 'error');
  }
};

export function openBookFreeSamplePreview(bookId) {
  const cleanId = String(bookId || '').trim();
  const book = _bookStoreCatalogCache.find((b) => b.bookId === cleanId);
  if (!book || !book.virtualFileUrl) {
    showToast('Sample preview PDF is not available for this book.', 'warning');
    return;
  }
  if (typeof window.openPdfModal === 'function') {
    window.openPdfModal(book.virtualFileUrl, `${book.title} (Free 3-Page Sample)`, 'public', 'BOOK_SAMPLE', {
      materialId: book.bookId,
      bookId: book.bookId,
      isBookSample: true,
      downloadable: false,
      strictBookDownloadPolicy: true,
      maxPreviewPages: 3,
      previewBookId: book.bookId
    });
  }
}
window.openBookFreeSamplePreview = openBookFreeSamplePreview;

export async function downloadWatermarkedVirtualBook(bookId) {
  const cleanId = String(bookId || '').trim();
  const book = _bookStoreCatalogCache.find((b) => b.bookId === cleanId);
  const validOrder = getApprovedVirtualOrderForBook(cleanId);
  if (!validOrder) {
    return showToast('Purchase & verify this Virtual eBook order to download.', 'error');
  }
  const rawUrl = String(validOrder?.virtualFileUrl || book?.virtualFileUrl || '').trim();
  if (!rawUrl || rawUrl === '-') return showToast('eBook PDF link missing.', 'error');

  const delegateToUniversalDownloader = async () => {
    showLoader(false, true);
    if (typeof window.downloadItem === 'function') {
      await window.downloadItem(rawUrl, `${book?.title || 'RP_Virtual_eBook'}`, 'user', '', 'pdf', { allowDownloadOverride: 'Yes' });
      return true;
    }
    return false;
  };

  showLoader(true, false, 'Stamping your digital watermark onto eBook PDF…');
  try {
    const norm = normalizeUniversalSourceUrl(rawUrl, 'pdf');
    const fetchUrl = buildProtectedMediaProxyUrl(norm.normalizedUrl || rawUrl, 'pdf');
    const canFetchInMemory = window.__RP_MEDIA_PROXY_AVAILABLE__ !== false && fetchUrl.startsWith('/api/media-proxy');
    if (!canFetchInMemory) {
      if (await delegateToUniversalDownloader()) return;
    }
    const dlCtrl = typeof AbortController !== 'undefined' ? new AbortController() : null;
    const dlTimer = dlCtrl ? setTimeout(() => { try { dlCtrl.abort(); } catch (_a) {} }, 60000) : null;
    const pdfLibWarmPromise = ensurePdfLib().catch(() => false);
    let resp;
    try {
      resp = await fetch(fetchUrl, { credentials: 'same-origin', ...(dlCtrl ? { signal: dlCtrl.signal } : {}) });
    } finally {
      if (dlTimer) clearTimeout(dlTimer);
    }
    const cLen = Number(resp?.headers?.get('content-length') || 0);
    const MAX_VIRTUAL_BOOK_WM_BYTES = 420 * 1024 * 1024;
    const SERVER_STREAM_WM_BYTES = 80 * 1024 * 1024;
    if (!resp.ok || cLen > MAX_VIRTUAL_BOOK_WM_BYTES || cLen > SERVER_STREAM_WM_BYTES) {
      try { await resp?.body?.cancel(); } catch (_c) {}
      if (await delegateToUniversalDownloader()) return;
      throw new Error('Could not fetch eBook PDF stream.');
    }
    const [rawBuf] = await Promise.all([resp.arrayBuffer(), pdfLibWarmPromise]);
    const rawBytes = new Uint8Array(rawBuf);
    if (rawBytes.byteLength > SERVER_STREAM_WM_BYTES) {
      if (await delegateToUniversalDownloader()) return;
    }
    const u = portalState.currentUser || {};
    const studentName = String(u.name || 'Student').trim() || 'Student';
    const rawStamp = `RP SKILL | Ranjan Pathshala : ${studentName}`;
    const wmResult = await stampTopWatermarkOnPdfBytes(rawBytes, rawStamp, { includeDiagonal: true });
    const outBytes = (wmResult && wmResult.bytes && wmResult.bytes.byteLength > 0) ? wmResult.bytes : rawBytes;
    const blob = new Blob([outBytes], { type: 'application/pdf' });
    const dlUrl = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = dlUrl;
    a.download = `${String(book?.title || 'RP_Virtual_eBook').replace(/[^a-zA-Z0-9_-]/g, '_')}_Watermarked.pdf`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(dlUrl), 3000);
    showToast('✅ Downloaded watermarked Virtual eBook PDF!', 'success');
  } catch (err) {
    console.warn('Watermarked PDF download error:', err);
    if (await delegateToUniversalDownloader()) return;
    showToast('Could not generate watermarked download. Try opening in the Website Reader.', 'error');
  } finally {
    showLoader(false, true);
  }
}
window.downloadWatermarkedVirtualBook = downloadWatermarkedVirtualBook;

export async function downloadBookOrderGstInvoicePdf(orderId) {
  const cleanId = String(orderId || '').trim();
  const order = _bookOrdersCache.find((o) => String(o.orderId || o.OrderID || '').trim() === cleanId)
    || _adminBookOrdersList.find((o) => String(o.orderId || o.OrderID || '').trim() === cleanId);
  if (!order) return showToast('Order record not found for invoice.', 'error');
  const fmt = String(order.formatType || order.formatChosen || order.FormatType || 'virtual').toLowerCase().trim();
  const grossAmt = Number(order.amount ?? order.amountPaid ?? order.Amount ?? order.AmountPaid ?? 0) || 0;
  const gstCat = fmt === 'physical' ? 'physical_book' : (fmt === 'combo' ? 'combo_bundle' : 'virtual_book');
  const gst = computeGstInvoiceBreakdown(grossAmt, gstCat);
  const taxableVal = Number.isFinite(Number(gst?.taxableValue)) ? Number(gst.taxableValue) : grossAmt;
  const cgstVal = Number.isFinite(Number(gst?.cgstAmount)) ? Number(gst.cgstAmount) : 0;
  const sgstVal = Number.isFinite(Number(gst?.sgstAmount)) ? Number(gst.sgstAmount) : 0;
  const grandTotalVal = Number.isFinite(Number(gst?.grandTotal)) ? Number(gst.grandTotal) : grossAmt;
  const gstPctVal = Number.isFinite(Number(gst?.gstRatePercent)) ? Number(gst.gstRatePercent) : 0;

  const pdfTextSafe = (pdf, txt, x, yPos, opts) => {
    const cleanStr = sanitizePdfText(txt, ' ');
    const safeX = Number.isFinite(Number(x)) ? Number(x) : 14;
    const safeY = Number.isFinite(Number(yPos)) ? Number(yPos) : 20;
    if (opts && typeof opts === 'object') {
      pdf.text(cleanStr, safeX, safeY, opts);
    } else {
      pdf.text(cleanStr, safeX, safeY);
    }
  };

  try {
    const { jsPDF } = await import('jspdf');
    const pdf = new jsPDF({ unit: 'mm', format: 'a4' });
    pdf.setFillColor(15, 23, 42);
    pdf.rect(0, 0, 210, 32, 'F');
    pdf.setTextColor(255, 255, 255);
    pdf.setFont('helvetica', 'bold');
    pdf.setFontSize(16);
    pdfTextSafe(pdf, 'RP SKILL & RANJAN PATHSHALA', 14, 14);
    pdf.setFontSize(10);
    pdf.setFont('helvetica', 'normal');
    pdfTextSafe(pdf, 'OFFICIAL TAX INVOICE (GST COMPLIANT)', 14, 21);
    pdfTextSafe(pdf, `Invoice No: INV-${cleanId || 'BOOK'}`, 136, 14);
    pdfTextSafe(pdf, `Date: ${formatLocalDate(order.createdAt || order.CreatedAt || new Date()) || new Date().toISOString().slice(0, 10)}`, 136, 21);

    pdf.setTextColor(15, 23, 42);
    pdf.setFontSize(11);
    pdf.setFont('helvetica', 'bold');
    pdfTextSafe(pdf, 'Billed To:', 14, 44);
    pdf.setFont('helvetica', 'normal');
    pdf.setFontSize(10);
    pdfTextSafe(pdf, `Student: ${order.userName || order.UserName || portalState.currentUser?.name || 'Student'}`, 14, 51);
    pdfTextSafe(pdf, `Email: ${order.userEmail || order.UserEmail || portalState.currentUser?.email || '-'}`, 14, 57);
    pdfTextSafe(pdf, `Order Ref / UTR: ${order.paymentRef || order.PaymentRef || '-'}`, 14, 63);
    if (order.shippingAddress || order.ShippingAddress) {
      pdfTextSafe(pdf, `Address: ${String(order.shippingAddress || order.ShippingAddress).slice(0, 85)}`, 14, 69);
    }

    let y = 82;
    pdf.setFillColor(241, 245, 249);
    pdf.rect(14, y, 182, 9, 'F');
    pdf.setFont('helvetica', 'bold');
    pdfTextSafe(pdf, 'Item Description', 17, y + 6);
    pdfTextSafe(pdf, 'HSN/SAC', 110, y + 6);
    pdfTextSafe(pdf, 'GST Rate', 138, y + 6);
    pdfTextSafe(pdf, 'Taxable (INR)', 165, y + 6);
    y += 14;
    pdf.setFont('helvetica', 'normal');
    pdfTextSafe(pdf, `${String(order.bookTitle || order.BookTitle || 'Book').slice(0, 46)} (${fmt.toUpperCase()})`, 17, y);
    pdfTextSafe(pdf, String(gst?.hsnSac || '490199'), 110, y);
    pdfTextSafe(pdf, `${gstPctVal}%`, 138, y);
    pdfTextSafe(pdf, `Rs. ${taxableVal.toFixed(2)}`, 165, y);

    y += 14;
    pdf.line(14, y, 196, y);
    y += 8;
    pdfTextSafe(pdf, `Taxable Value: Rs. ${taxableVal.toFixed(2)}`, 128, y);
    y += 6;
    pdfTextSafe(pdf, `CGST (${(gstPctVal / 2).toFixed(0)}%): Rs. ${cgstVal.toFixed(2)}`, 128, y);
    y += 6;
    pdfTextSafe(pdf, `SGST (${(gstPctVal / 2).toFixed(0)}%): Rs. ${sgstVal.toFixed(2)}`, 128, y);
    y += 8;
    pdf.setFont('helvetica', 'bold');
    pdf.setFontSize(12);
    pdfTextSafe(pdf, `GRAND TOTAL: Rs. ${grandTotalVal.toFixed(2)}`, 128, y);
    y += 16;
    pdf.setFontSize(9);
    pdf.setFont('helvetica', 'normal');
    pdf.setTextColor(100, 116, 139);
    pdfTextSafe(pdf, 'Note: Printed books are GST-exempt (0% HSN 4901). Virtual eBooks & Combo Bundles include 18% GST (9% CGST + 9% SGST).', 14, y);
    pdf.save(`RP_GST_Invoice_${(cleanId || 'Book').replace(/[^a-zA-Z0-9_-]/g, '_')}.pdf`);
    showToast('Official GST Tax Invoice PDF downloaded!', 'success');
  } catch (err) {
    console.error('Book GST Invoice PDF error:', err);
    showToast('Could not generate Book GST PDF.', 'error');
  }
}
window.downloadBookOrderGstInvoicePdf = downloadBookOrderGstInvoicePdf;

export function openBookRefundModal(orderId) {
  const cleanId = String(orderId || '').trim();
  if (!cleanId) return;
  const order = _bookOrdersCache.find((o) => String(o.orderId || o.OrderID || '').trim() === cleanId);
  const modal = document.getElementById('book-refund-modal');
  const idEl = document.getElementById('book-refund-order-id');
  const sumEl = document.getElementById('book-refund-order-summary');
  const reasonEl = document.getElementById('book-refund-reason-input');
  if (!modal || !idEl) return;
  idEl.value = cleanId;
  if (sumEl) {
    const title = order?.bookTitle || order?.BookTitle || 'Book Order';
    const amt = Number(order?.amount ?? order?.amountPaid ?? order?.Amount ?? order?.AmountPaid ?? 0) || 0;
    sumEl.innerHTML = `<strong>${escapeHtml(title)}</strong><div style="font-size:11.5px; color:var(--text-muted); margin-top:2px;">Order ID: ${escapeHtml(cleanId)} · Paid: ₹${formatInr(amt)}</div>`;
  }
  if (reasonEl) reasonEl.value = 'Ordered by mistake / Need format change';
  modal.style.display = 'flex';
}
window.openBookRefundModal = openBookRefundModal;

export function closeBookRefundModal() {
  const modal = document.getElementById('book-refund-modal');
  if (modal) modal.style.display = 'none';
}
window.closeBookRefundModal = closeBookRefundModal;

export async function submitBookRefundRequest() {
  return rpWithActionLock('book_refund_submit', 'book-refund-submit-btn', async () => {
  const cleanId = String(document.getElementById('book-refund-order-id')?.value || '').trim();
  const reason = String(document.getElementById('book-refund-reason-input')?.value || '').trim();
  if (!cleanId) return;
  if (!reason) return showToast('Please enter your cancellation / refund reason.', 'warning');
  const btn = document.getElementById('book-refund-submit-btn');
  if (btn) btn.disabled = true;
  try {
    const res = await apiCall('requestBookRefund', { orderId: cleanId, reason });
    if (res && res.success) {
      _bookOrdersCache = _bookOrdersCache.map((o) =>
        String(o.orderId || o.OrderID) === cleanId ? { ...o, refundStatus: 'Requested', RefundStatus: 'Requested', refundReason: reason } : o
      );
      closeBookRefundModal();
      renderMyBookOrdersList();
      showToast(res.message || 'Refund request submitted for admin review!', 'success');
    } else {
      showToast(res?.message || 'Could not submit refund request.', 'error');
    }
  } finally {
    if (btn) btn.disabled = false;
  }
  });
}
window.submitBookRefundRequest = submitBookRefundRequest;

export async function requestStudentBookRefund(orderId) {
  openBookRefundModal(orderId);
}
window.requestStudentBookRefund = requestStudentBookRefund;

const BOOK_REVIEW_RATING_LABELS = {
  1: '1 / 5 · Needs Work',
  2: '2 / 5 · Fair',
  3: '3 / 5 · Good',
  4: '4 / 5 · Very Good',
  5: '5 / 5 · Excellent'
};

function _syncBookReviewStarPickerUi(selectedRating, hoverRating = 0) {
  const activeRating = Math.max(1, Math.min(5, parseInt(String(selectedRating || 5), 10) || 5));
  const displayRating = hoverRating > 0 ? Math.max(1, Math.min(5, hoverRating)) : activeRating;
  const picker = document.getElementById('book-review-stars-picker');
  if (picker) {
    picker.querySelectorAll('.rp-star-btn').forEach((btn) => {
      const val = parseInt(String(btn.getAttribute('data-star') || '0'), 10);
      btn.classList.toggle('is-active', val <= activeRating);
      btn.classList.toggle('is-hover', hoverRating > 0 && val <= hoverRating);
      btn.setAttribute('aria-checked', val === activeRating ? 'true' : 'false');
    });
  }
  const labelEl = document.getElementById('book-review-rating-label');
  if (labelEl) {
    labelEl.textContent = BOOK_REVIEW_RATING_LABELS[displayRating] || `${displayRating} / 5`;
  }
}

export function setBookReviewRating(rating) {
  const val = Math.max(1, Math.min(5, parseInt(String(rating || 5), 10) || 5));
  const inp = document.getElementById('book-review-rating-input');
  if (inp) inp.value = String(val);
  _syncBookReviewStarPickerUi(val, 0);
}
window.setBookReviewRating = setBookReviewRating;

export function previewBookReviewRating(hoverVal) {
  const current = parseInt(String(document.getElementById('book-review-rating-input')?.value || '5'), 10) || 5;
  const hoverNum = parseInt(String(hoverVal || '0'), 10) || 0;
  _syncBookReviewStarPickerUi(current, hoverNum);
}
window.previewBookReviewRating = previewBookReviewRating;

export async function openBookReviewsModal(bookId) {
  const cleanId = String(bookId || '').trim();
  const book = _bookStoreCatalogCache.find((b) => b.bookId === cleanId);
  const modal = document.getElementById('book-reviews-modal');
  const titleEl = document.getElementById('book-reviews-modal-title');
  const idEl = document.getElementById('book-review-target-id');
  const listEl = document.getElementById('book-reviews-list');
  const sumEl = document.getElementById('book-reviews-summary-bar');
  if (!modal || !book) return;
  const startTabEpoch = window._rpTabActionEpoch || 0;
  if (idEl) idEl.value = cleanId;
  setBookReviewRating(5);
  if (titleEl) titleEl.innerHTML = `<i class="fa-solid fa-star" style="color:#f59e0b;"></i> Reviews: ${escapeHtml(book.title)}`;
  if (sumEl) {
    sumEl.innerHTML = `
      <div style="display:flex; align-items:center; gap:6px;"><i class="fa-regular fa-star" style="color:#f59e0b;"></i> <span style="font-size:12.5px; color:var(--text-muted);">Loading reader ratings…</span></div>
      <span style="font-size:11px; color:#059669; font-weight:700;"><i class="fa-solid fa-circle-check"></i> Verified buyers get a badge automatically</span>`;
  }
  if (listEl) listEl.innerHTML = `<div style="display:flex; flex-direction:column; gap:8px; padding:8px 0;"><div class="rp-skel rp-skel-box" style="height:56px;"></div><div class="rp-skel rp-skel-box" style="height:56px;"></div></div>`;
  modal.style.display = 'flex';
  try {
    const res = await apiCall('getBookReviews', { bookId: cleanId }, true);
    if ((window._rpTabActionEpoch || 0) !== startTabEpoch) return;
    if (res && res.aborted) return;
    const reviews = (res && res.success && Array.isArray(res.reviews)) ? res.reviews : [];
    const avg = Number(res?.avgRating || 0);
    _bookReviewsCacheMap[cleanId] = { avg, count: reviews.length, reviews };
    if (sumEl) {
      const hasRatings = reviews.length > 0 && avg > 0;
      sumEl.innerHTML = `
        <div style="display:inline-flex; align-items:center; gap:6px; flex-wrap:wrap;">
          <i class="${hasRatings ? 'fa-solid' : 'fa-regular'} fa-star" style="color:#f59e0b; font-size:15px;"></i>
          <strong style="font-size:${hasRatings ? '15px' : '13.5px'}; color:var(--secondary);">${hasRatings ? avg.toFixed(1) : 'No ratings yet'}</strong>
          <span style="font-size:12px; color:var(--text-muted);">(${reviews.length} review${reviews.length === 1 ? '' : 's'})</span>
        </div>
        <span style="font-size:11px; color:#059669; font-weight:700;"><i class="fa-solid fa-circle-check"></i> Verified buyers get a badge automatically</span>`;
    }
    if (listEl) {
      listEl.innerHTML = reviews.length === 0
        ? `<div style="text-align:center; padding:18px; color:var(--text-muted); font-size:12.5px;">No reviews yet. Be the first reader to rate this book!</div>`
        : reviews.map((rv) => {
          const starsCnt = Math.max(1, Math.min(5, Math.round(Number(rv.rating || 5))));
          const starsHtml = Array.from({ length: 5 }, (_, idx) => `<i class="${idx < starsCnt ? 'fa-solid' : 'fa-regular'} fa-star"></i>`).join('');
          return `
          <div style="padding:10px 12px; border-radius:9px; border:1px solid var(--border); background:var(--surface);">
            <div style="display:flex; justify-content:space-between; align-items:center; gap:8px; flex-wrap:wrap;">
              <strong style="font-size:12.5px; color:var(--secondary);">${escapeHtml(rv.userName || 'Student')} ${rv.verifiedBuyer ? '<span style="font-size:10px; color:#059669; background:rgba(16,185,129,0.12); padding:1px 6px; border-radius:4px; margin-left:4px;"><i class="fa-solid fa-circle-check"></i> Verified Buyer</span>' : ''}</strong>
              <span style="color:#f59e0b; font-size:12px; font-weight:800; display:inline-flex; gap:2px;" aria-label="${starsCnt} out of 5 stars">${starsHtml}</span>
            </div>
            ${rv.reviewText ? `<p style="margin:5px 0 0 0; font-size:12px; color:var(--text-muted); line-height:1.45;">${escapeHtml(rv.reviewText)}</p>` : ''}
          </div>`;
        }).join('');
    }
    renderBookStoreGrid();
  } catch (_e) {
    if ((window._rpTabActionEpoch || 0) !== startTabEpoch) return;
    if (listEl) listEl.innerHTML = `<div style="text-align:center; padding:14px; color:var(--text-muted);">Could not load reviews right now.</div>`;
  }
}
window.openBookReviewsModal = openBookReviewsModal;

export function closeBookReviewsModal() {
  const modal = document.getElementById('book-reviews-modal');
  if (modal) modal.style.display = 'none';
}
window.closeBookReviewsModal = closeBookReviewsModal;

export async function submitBookReview() {
  return rpWithActionLock('book_review_submit', 'book-review-submit-btn', async () => {
  const bookId = String(document.getElementById('book-review-target-id')?.value || '').trim();
  const rating = parseInt(String(document.getElementById('book-review-rating-input')?.value || '5'), 10) || 5;
  const reviewText = String(document.getElementById('book-review-text-input')?.value || '').trim();
  if (!bookId) return;
  if (!portalState.currentUser?.userId) return showToast('Please log in to post a review.', 'warning');
  const btn = document.getElementById('book-review-submit-btn');
  if (btn) btn.disabled = true;
  try {
    const res = await apiCall('saveBookReview', { bookId, rating, reviewText });
    if (res && res.success) {
      const txtEl = document.getElementById('book-review-text-input');
      if (txtEl) txtEl.value = '';
      setBookReviewRating(5);
      showToast('⭐ Thank you! Your book review has been published.', 'success');
      openBookReviewsModal(bookId);
    } else {
      showToast(res?.message || 'Could not submit review.', 'error');
    }
  } finally {
    if (btn) btn.disabled = false;
  }
  });
}
window.submitBookReview = submitBookReview;

export function openPurchasedVirtualBook(bookId, directUrl = '') {
  const cleanBookId = String(bookId || '').trim();
  const book = _bookStoreCatalogCache.find((b) => b.bookId === cleanBookId) ||
    (Array.isArray(portalState.booksCatalog) ? portalState.booksCatalog.find((b) => b.bookId === cleanBookId) : null);
  const validOrder = getApprovedVirtualOrderForBook(cleanBookId);

  if (!validOrder) {
    showToast('Your Batch / Membership Plan validity for this bundled Virtual eBook has expired (or the eBook is not unlocked). Please renew your plan or purchase the book.', 'error');
    return;
  }

  const url = String(directUrl || validOrder?.virtualFileUrl || book?.virtualFileUrl || '').trim();
  const title = book?.title || validOrder?.bookTitle || validOrder?.BookTitle || 'Virtual eBook';
  if (!url || url === '-') {
    showToast('Virtual eBook PDF link is not configured yet. Please contact Admin.', 'error');
    return;
  }

  const allowDl = Boolean(book?.virtualDownloadable);
  if (typeof window.openPdfModal === 'function') {
    window.openPdfModal(url, title, allowDl ? 'public' : 'user_viewable', 'BOOK', {
      materialId: book?.bookId || cleanBookId,
      bookId: book?.bookId || cleanBookId,
      downloadable: allowDl,
      allowDownloadOverride: allowDl ? 'Yes' : 'No',
      strictBookDownloadPolicy: true
    });
  } else {
    showToast('In-website PDF reader is initializing. Please try again in a moment.', 'warning');
  }
}

function getSelectedCheckoutBasePrice(book) {
  if (!book) return 0;
  if (_selectedCheckoutFormat === 'combo') {
    const combo = computeComboBundleDiscount({
      physicalPrice: Number(book.physicalPrice || 0),
      virtualPrice: Number(book.virtualPrice || 0),
      includePhysical: true,
      includeVirtual: true
    });
    return combo.finalAmount;
  }
  return _selectedCheckoutFormat === 'physical' ? Number(book.physicalPrice || 0) : Number(book.virtualPrice || 0);
}

export function onBookCheckoutComboToggle() {
  const bookId = String(document.getElementById('book-checkout-id')?.value || '').trim();
  const book = _bookStoreCatalogCache.find((b) => b.bookId === bookId) || null;
  updateBookCheckoutTotalDisplay(book);
}
window.onBookCheckoutComboToggle = onBookCheckoutComboToggle;

function renderBookCheckoutEligibleCoupons(book) {
  const wrap = document.getElementById('book-checkout-eligible-coupons');
  if (!wrap || !book) return;
  const basePrice = getSelectedCheckoutBasePrice(book);
  const eligibleForFormat = filterEligibleBookCoupons(_bookCouponsCache, book.bookId, basePrice, Date.now(), _selectedCheckoutFormat);
  const allForBook = filterEligibleBookCoupons(_bookCouponsCache, book.bookId, basePrice, Date.now(), null);
  const otherFormatCoupons = allForBook.filter((c) => !eligibleForFormat.some((e) => e.code === c.code));

  if (!eligibleForFormat.length && !otherFormatCoupons.length) {
    wrap.innerHTML = '';
    return;
  }

  const pillsHtml = eligibleForFormat.map((c) => {
    const isApplied = _activeBookCoupon && _activeBookCoupon.code === c.code;
    const scopeTxt = c.appliesTo === 'SPECIFIC' ? 'Book Offer' : 'Store Offer';
    const fmtBadge = c.formatScope === 'PHYSICAL' ? 'Physical' : (c.formatScope === 'VIRTUAL' ? 'Virtual eBook' : 'All Formats');
    const expStr = c.validUntil ? ` · Exp: ${formatHumanReadableDate(c.validUntil) || c.validUntil}` : '';
    const disAttr = c.eligibleNow ? '' : 'disabled title="Order amount below minimum"';
    return `
      <button type="button" ${disAttr}
        onclick="pickEligibleBookCoupon('${escapeJsSingleQuoteArg(c.code)}')"
        style="border:1.5px dashed ${isApplied ? '#059669' : '#0d9488'}; background:${isApplied ? 'rgba(16,185,129,0.14)' : 'var(--surface)'}; color:${isApplied ? '#047857' : '#0f766e'}; font-size:11px; font-weight:800; padding:4px 10px; border-radius:7px; cursor:${c.eligibleNow ? 'pointer' : 'not-allowed'}; opacity:${c.eligibleNow ? '1' : '0.6'}; display:inline-flex; align-items:center; gap:5px; flex-wrap:wrap; text-align:left;">
        <i class="fa-solid ${isApplied ? 'fa-circle-check' : 'fa-tag'}"></i>
        <span>${escapeHtml(c.code)} · ${escapeHtml(c.benefitLabel)}</span>
        <span style="font-weight:600; opacity:0.82;">(${scopeTxt} · ${fmtBadge}${c.minAmount > 0 ? ` · Min ₹${c.minAmount}` : ''}${escapeHtml(expStr)})</span>
      </button>`;
  }).join('');

  const otherFmtHtml = otherFormatCoupons.map((c) => {
    const reqFmtLabel = c.formatScope === 'PHYSICAL' ? 'Physical Copy' : 'Virtual eBook';
    const expStr = c.validUntil ? ` · Exp: ${formatHumanReadableDate(c.validUntil) || c.validUntil}` : '';
    return `
      <span style="border:1px dashed var(--border); background:var(--background); color:var(--text-muted); font-size:10.5px; font-weight:700; padding:3px 8px; border-radius:7px; display:inline-flex; align-items:center; gap:5px;" title="Switch format above to ${escapeHtml(reqFmtLabel)} to apply this coupon">
        <i class="fa-solid fa-ticket" style="opacity:0.7;"></i> ${escapeHtml(c.code)} (${escapeHtml(c.benefitLabel)} — Valid on ${escapeHtml(reqFmtLabel)}${escapeHtml(expStr)})
      </span>`;
  }).join('');

  wrap.innerHTML = `
    <div style="width:100%; font-size:11px; font-weight:800; color:var(--secondary); margin-bottom:2px; display:flex; align-items:center; gap:5px;">
      <i class="fa-solid fa-tags" style="color:#0d9488;"></i> Available Coupon Codes (Click to Apply):
    </div>
    ${pillsHtml}
    ${otherFmtHtml}`;
}

function renderBookCheckoutUpiCard(book, netPrice) {
  const upiInfo = document.getElementById('book-checkout-upi-info');
  if (!upiInfo) return;
  const amount = Math.max(0, Number(netPrice || 0) || 0);
  if (amount <= 0) {
    upiInfo.style.display = 'none';
    upiInfo.innerHTML = '';
    return;
  }
  upiInfo.style.display = 'block';
  const cfg = getResolvedFeeConfig();
  const upiId = String(cfg.upiId || portalState.feePaymentSettings?.upiId || portalState.portalSettings?.upiId || '').trim();
  const payeeName = String(cfg.payeeName || portalState.feePaymentSettings?.payeeName || 'Ranjan Pathshala').trim() || 'Ranjan Pathshala';
  const note = `RP Book: ${book?.title || 'Book Store'}`.slice(0, 60);
  const upiLink = upiId ? (buildUpiPaymentUri({ upiId, payeeName, amountInr: amount, note }) || buildUpiPaymentLink(upiId, payeeName, amount, note)) : '';
  const qrSrc = (upiId || cfg.qrImageUrl) ? buildQrCodeImgSrc(cfg, upiLink) : '';
  const safeQr = qrSrc ? rpSanitizeUrl(qrSrc) : '';
  const safeUpiLink = upiLink ? rpSanitizeUrl(upiLink) : '';
  const safeUpiJsArg = escapeHtml(String(upiId || '').replace(/\\/g, '\\\\').replace(/'/g, "\\'"));
  const safeUpiLinkJsArg = escapeJsSingleQuoteArg(upiLink || '');
  const fmtScope = _selectedCheckoutFormat === 'physical'
    ? 'Printed copies are usually dispatched within 1–2 working days with courier tracking (delivery in 4–7 days).'
    : (_selectedCheckoutFormat === 'combo'
      ? 'Virtual eBook unlocks inside My Orders & eBooks after payment verification (2–6 hrs); printed copy dispatches in 1–2 working days.'
      : 'UPI payments are verified by Admin within 2–6 hours, after which your Virtual eBook unlocks immediately inside My Orders & eBooks.');

  if (upiId || safeQr) {
    upiInfo.innerHTML = `
      <div style="display:flex; gap:12px; align-items:center; flex-wrap:wrap;">
        ${safeQr ? `
          <div style="background:#fff; padding:6px; border-radius:10px; border:1px solid var(--border); flex-shrink:0;">
            <img src="${escapeHtml(safeQr)}" alt="UPI QR Code" style="width:96px; height:96px; object-fit:contain; display:block;" referrerpolicy="no-referrer">
          </div>` : ''}
        <div style="flex:1; min-width:190px; display:flex; flex-direction:column; gap:6px;">
          <div style="font-size:12px; font-weight:800; color:var(--secondary); display:flex; align-items:center; gap:6px;">
            <i class="fa-solid fa-qrcode" style="color:var(--primary);"></i>
            <span>Pay ₹${formatInr(amount)} to ${escapeHtml(payeeName)}</span>
          </div>
          ${upiId ? `
            <div style="display:flex; align-items:center; gap:6px; flex-wrap:wrap;">
              <span style="font-size:11.5px; color:var(--text-muted);">UPI ID:</span>
              <code style="font-size:12px; font-weight:800; color:var(--primary); background:var(--surface); padding:2px 8px; border-radius:6px; border:1px solid var(--border); user-select:all; word-break:break-all; white-space:normal;">${escapeHtml(upiId)}</code>
              <button type="button" class="btn btn-secondary btn-sm" style="padding:2px 8px; font-size:10.5px;" onclick="copyBookCheckoutUpiId('${safeUpiJsArg}')">
                <i class="fa-regular fa-copy"></i> Copy UPI ID
              </button>
            </div>` : ''}
          <div style="display:flex; gap:6px; flex-wrap:wrap; margin-top:1px;">
            ${safeUpiLink ? `
              <a href="${escapeHtml(safeUpiLink)}" class="btn btn-primary btn-sm" style="padding:4px 10px; font-size:11px; text-decoration:none;">
                <i class="fa-solid fa-mobile-screen-button"></i> Pay ₹${formatInr(amount)} in UPI App
              </a>
              <button type="button" class="btn btn-secondary btn-sm" style="padding:4px 9px; font-size:10.5px;" onclick="window.copyBookCheckoutUpiLink && window.copyBookCheckoutUpiLink('${safeUpiLinkJsArg}')">
                <i class="fa-regular fa-copy"></i> Copy UPI Link
              </button>` : ''}
          </div>
          <div style="font-size:10.8px; color:var(--text-muted); line-height:1.45; padding:6px 8px; border-radius:7px; background:rgba(37,99,235,0.06); border:1px solid rgba(37,99,235,0.14);">
            <strong>Order Verification &amp; Fulfillment:</strong> ${escapeHtml(fmtScope)}
          </div>
        </div>
      </div>`;
  } else {
    upiInfo.innerHTML = `<i class="fa-solid fa-indian-rupee-sign" style="color: var(--primary);"></i> Complete payment to <strong>${escapeHtml(payeeName)}</strong> via UPI / QR and enter your 12-digit UTR below. ${escapeHtml(fmtScope)}`;
  }
}

export function copyBookCheckoutUpiLink(upiLink) {
  const clean = String(upiLink || '').trim();
  if (!clean || !clean.toLowerCase().startsWith('upi://pay?')) return;
  if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
    navigator.clipboard.writeText(clean)
      .then(() => showToast('UPI payment link copied! Open any UPI app to pay.', 'success'))
      .catch(() => showToast('Could not copy UPI link automatically.', 'info'));
  } else {
    showToast('Copy not supported in this browser — tap Pay in UPI App.', 'info');
  }
}
window.copyBookCheckoutUpiLink = copyBookCheckoutUpiLink;

export function copyBookCheckoutUpiId(upiId) {
  const clean = String(upiId || '').trim();
  if (!clean) return;
  if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
    navigator.clipboard.writeText(clean)
      .then(() => showToast(`UPI ID "${clean}" copied!`, 'success'))
      .catch(() => showToast(`UPI ID: ${clean}`, 'info'));
  } else {
    showToast(`UPI ID: ${clean}`, 'info');
  }
}
window.copyBookCheckoutUpiId = copyBookCheckoutUpiId;

export function copyBookTrackingNumber(trackingNo) {
  const clean = String(trackingNo || '').trim();
  if (!clean || clean === '-') return;
  if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
    navigator.clipboard.writeText(clean)
      .then(() => showToast(`Tracking ID "${clean}" copied!`, 'success'))
      .catch(() => showToast(`Tracking ID: ${clean}`, 'info'));
  } else {
    showToast(`Tracking ID: ${clean}`, 'info');
  }
}
window.copyBookTrackingNumber = copyBookTrackingNumber;

function updateBookCheckoutTotalDisplay(book) {
  const totalEl = document.getElementById('book-checkout-total-price');
  const badgeEl = document.getElementById('book-checkout-discount-badge');
  const utrGroup = document.getElementById('book-checkout-utr-group');
  const freeBanner = document.getElementById('book-checkout-free-banner');
  const clearBtn = document.getElementById('book-checkout-coupon-clear-btn');
  const msgEl = document.getElementById('book-checkout-coupon-msg');

  const basePrice = getSelectedCheckoutBasePrice(book);
  let netPrice = basePrice;
  let discountAmount = 0;

  if (_activeBookCoupon && book) {
    const evalRes = computeBookCouponDiscount(basePrice, _activeBookCoupon, book.bookId, Date.now(), _selectedCheckoutFormat);
    if (evalRes.valid) {
      netPrice = evalRes.netAmount;
      discountAmount = evalRes.discountAmount;
      if (msgEl) {
        msgEl.style.display = 'block';
        msgEl.style.color = '#059669';
        msgEl.textContent = evalRes.message || `Coupon applied! Saved ₹${discountAmount}`;
      }
      if (clearBtn) clearBtn.style.display = 'inline-flex';
    } else {
      _activeBookCoupon = null;
      if (msgEl) {
        msgEl.style.display = 'block';
        msgEl.style.color = '#dc2626';
        msgEl.textContent = evalRes.message || 'Coupon is not valid for this option.';
      }
      if (clearBtn) clearBtn.style.display = 'none';
    }
  } else {
    if (clearBtn) clearBtn.style.display = 'none';
  }

  if (totalEl) totalEl.textContent = `₹${formatInr(netPrice)}`;
  if (badgeEl) {
    badgeEl.textContent = discountAmount > 0 ? `(MRP ₹${formatInr(basePrice)} · Saved ₹${formatInr(discountAmount)})` : '';
  }

  const shipSummaryEl = document.getElementById('book-checkout-shipping-summary');
  if (shipSummaryEl) {
    const shipInfo = computeBookShippingBreakdown(netPrice, _selectedCheckoutFormat);
    shipSummaryEl.textContent = shipInfo.summaryText;
    shipSummaryEl.style.display = shipInfo.requiresPhysicalDelivery ? 'block' : 'none';
  }

  const isFreeNow = Number(netPrice || 0) <= 0;
  if (utrGroup) utrGroup.style.display = isFreeNow ? 'none' : 'block';
  if (isFreeNow) {
    const utrInp = document.getElementById('book-checkout-utr');
    if (utrInp && String(utrInp.value || '').trim().toUpperCase() === 'FREE') {
      utrInp.value = '';
    }
  }
  if (freeBanner) freeBanner.style.display = isFreeNow ? 'block' : 'none';
  renderBookCheckoutUpiCard(book, netPrice);

  if (book) renderBookCheckoutEligibleCoupons(book);
}

export function pickEligibleBookCoupon(code) {
  const inp = document.getElementById('book-checkout-coupon-input');
  if (inp) inp.value = String(code || '').trim().toUpperCase();
  applyBookStoreCoupon(code);
}

export function clearBookStoreCoupon() {
  _activeBookCoupon = null;
  const inp = document.getElementById('book-checkout-coupon-input');
  const msgEl = document.getElementById('book-checkout-coupon-msg');
  if (inp) inp.value = '';
  if (msgEl) {
    msgEl.style.display = 'none';
    msgEl.textContent = '';
  }
  const bookId = String(document.getElementById('book-checkout-id')?.value || '').trim();
  const book = _bookStoreCatalogCache.find((b) => b.bookId === bookId) || null;
  updateBookCheckoutTotalDisplay(book);
}

export async function applyBookStoreCoupon(explicitCode = '') {
  const bookId = String(document.getElementById('book-checkout-id')?.value || '').trim();
  const book = _bookStoreCatalogCache.find((b) => b.bookId === bookId);
  if (!book) return;
  const inp = document.getElementById('book-checkout-coupon-input');
  const msgEl = document.getElementById('book-checkout-coupon-msg');
  const rawCode = String(explicitCode || inp?.value || '').trim().toUpperCase();
  if (!rawCode) {
    if (msgEl) {
      msgEl.style.display = 'block';
      msgEl.style.color = '#dc2626';
      msgEl.textContent = 'Please enter a coupon code first.';
    }
    return;
  }

  const basePrice = getSelectedCheckoutBasePrice(book);
  const localMatch = _bookCouponsCache.find((c) => c.code === rawCode);
  if (localMatch) {
    const localEval = computeBookCouponDiscount(basePrice, localMatch, book.bookId, Date.now(), _selectedCheckoutFormat);
    if (!localEval.valid) {
      _activeBookCoupon = null;
      if (msgEl) {
        msgEl.style.display = 'block';
        msgEl.style.color = '#dc2626';
        msgEl.textContent = localEval.message || 'Coupon is not valid.';
      }
      updateBookCheckoutTotalDisplay(book);
      return;
    }
  }

  try {
    const res = await apiCall('validateBookCoupon', {
      couponCode: rawCode,
      code: rawCode,
      bookId: book.bookId,
      baseAmount: basePrice,
      formatType: _selectedCheckoutFormat
    }, true);

    if (res && (res.valid || res.success)) {
      _activeBookCoupon = normalizeBookCouponRecord(res.coupon || {
        code: res.code || rawCode,
        discountType: res.discountType || localMatch?.discountType || 'FLAT',
        value: res.value !== undefined ? res.value : (res.discountAmount ?? localMatch?.value ?? 0),
        appliesTo: localMatch?.appliesTo || 'ALL',
        targetBookIds: localMatch?.targetBookIds || [],
        formatScope: res.formatScope || localMatch?.formatScope || 'BOTH'
      });
      if (inp) inp.value = _activeBookCoupon.code;
      updateBookCheckoutTotalDisplay(book);
      return;
    }

    if (localMatch) {
      const localFallback = computeBookCouponDiscount(basePrice, localMatch, book.bookId, Date.now(), _selectedCheckoutFormat);
      if (localFallback.valid && !res?.message) {
        _activeBookCoupon = localMatch;
        updateBookCheckoutTotalDisplay(book);
        return;
      }
    }
    _activeBookCoupon = null;
    if (msgEl) {
      msgEl.style.display = 'block';
      msgEl.style.color = '#dc2626';
      msgEl.textContent = res?.message || `Coupon "${rawCode}" is invalid or not eligible for this book.`;
    }
    updateBookCheckoutTotalDisplay(book);
  } catch (_e) {
    if (localMatch) {
      const localEval = computeBookCouponDiscount(basePrice, localMatch, book.bookId, Date.now(), _selectedCheckoutFormat);
      _activeBookCoupon = localEval.valid ? localMatch : null;
      updateBookCheckoutTotalDisplay(book);
    } else if (msgEl) {
      msgEl.style.display = 'block';
      msgEl.style.color = '#dc2626';
      msgEl.textContent = 'Could not verify coupon code.';
    }
  }
}

export function openBookCheckoutModal(bookId, preferredFormat = '') {
  const cleanBookId = String(bookId || '').trim();
  const cachedMatch = _bookStoreCatalogCache.find((b) => String(b?.bookId || '').trim() === cleanBookId);
  const stateMatch = !cachedMatch && Array.isArray(portalState.booksCatalog)
    ? portalState.booksCatalog.map(normalizeBookRecord).find((b) => b.bookId === cleanBookId)
    : null;
  const book = cachedMatch ? normalizeBookRecord(cachedMatch) : stateMatch;
  if (!book) {
    showToast('Book details not found.', 'error');
    return;
  }
  const formats = getBookAvailableFormats(book);
  const availableFormats = formats.filter((f) => f.available);
  if (formats.length === 0 || availableFormats.length === 0) {
    showToast('This book is currently unavailable for purchase.', 'error');
    return;
  }

  _activeBookCoupon = null;
  const couponInp = document.getElementById('book-checkout-coupon-input');
  const couponMsg = document.getElementById('book-checkout-coupon-msg');
  if (couponInp) couponInp.value = '';
  if (couponMsg) {
    couponMsg.style.display = 'none';
    couponMsg.textContent = '';
  }

  const idInputEl = document.getElementById('book-checkout-id');
  const titleEl = document.getElementById('book-checkout-modal-title');
  const summaryEl = document.getElementById('book-checkout-summary');
  const optsEl = document.getElementById('book-checkout-format-options');
  if (!idInputEl || !optsEl) {
    showToast('Checkout panel could not be initialized. Please refresh once.', 'error');
    return;
  }
  idInputEl.value = book.bookId;
  if (titleEl) titleEl.innerHTML = `<i class="fa-solid fa-cart-shopping" style="color: var(--primary);"></i> Order: ${escapeHtml(book.title)}`;
  if (summaryEl) {
    summaryEl.innerHTML = `
    <div style="font-size: 14px; font-weight: 800; color: var(--secondary);">${escapeHtml(book.title)}</div>
    <div style="font-size: 11.5px; color: var(--text-muted); margin-top: 2px;">By ${escapeHtml(book.author)} · ${escapeHtml(book.category)}</div>`;
  }

  const unlockedVirtual = !!getApprovedVirtualOrderForBook(book.bookId);
  const pref = String(preferredFormat || '').toLowerCase().trim();
  const prefFmtObj = pref ? availableFormats.find((f) => f.key === pref) : null;
  const defaultFmt = prefFmtObj
    ? prefFmtObj.key
    : ((unlockedVirtual && availableFormats.some((f) => f.key === 'physical')) ? 'physical' : availableFormats[0].key);
  _selectedCheckoutFormat = defaultFmt;

  optsEl.innerHTML = formats.map((f) => {
    const isSel = f.key === _selectedCheckoutFormat;
    const isUnavailable = !f.available;
    const subMsg = f.key === 'physical'
      ? (isUnavailable ? 'Currently out of stock' : 'Printed copy delivered to your address')
      : (f.key === 'combo'
        ? `Printed copy delivered + Instant eBook (${formatBookVirtualValidityLabel(book)})`
        : (isUnavailable ? 'Virtual eBook format currently unavailable' : `Read directly inside portal PDF viewer · ${formatBookVirtualValidityLabel(book)}`));
    const fPrice = Math.max(0, Number(f.price ?? 0) || 0);
    const fMrp = Math.max(0, Number(f.mrpPrice ?? fPrice) || 0);
    return `
      <label class="rp-book-format-option ${isSel ? 'is-selected' : ''} ${isUnavailable ? 'is-disabled' : ''}" data-fmt="${f.key}" ${isUnavailable ? '' : `onclick="onBookCheckoutFormatChange('${f.key}', '${escapeHtml(String(book.bookId || '').replace(/\\/g, '\\\\').replace(/'/g, "\\'"))}')"`} style="${isUnavailable ? 'opacity:0.55; cursor:not-allowed;' : ''} gap:10px; flex-wrap:wrap;">
        <span style="display:flex; align-items:center; gap:8px; min-width:0; flex:1 1 160px;">
          <input type="radio" name="book-checkout-fmt" value="${f.key}" ${isSel ? 'checked' : ''} ${isUnavailable ? 'disabled' : ''} ${isUnavailable ? '' : `onchange="onBookCheckoutFormatChange('${f.key}', '${escapeHtml(String(book.bookId || '').replace(/\\/g, '\\\\').replace(/'/g, "\\'"))}')"`}>
          <span style="min-width:0;">
            <strong style="display:block; font-size:13px; color: var(--secondary);">${escapeHtml(f.label)}</strong>
            <small style="display:block; font-size:11px; color: ${isUnavailable ? '#dc2626' : 'var(--text-muted)'}; font-weight: ${isUnavailable ? '700' : '400'}; line-height:1.35;">${escapeHtml(subMsg)}</small>
          </span>
        </span>
        <span style="text-align:right; white-space:nowrap; flex-shrink:0;">
          ${fMrp > fPrice ? `<span style="display:block; font-size:10.5px; color:var(--text-muted); text-decoration:line-through; font-variant-numeric:tabular-nums;">₹${formatInr(fMrp)}</span>` : ''}
          <strong style="font-size: 14px; color: ${isUnavailable ? '#64748b' : 'var(--primary)'}; font-variant-numeric: tabular-nums;">₹${formatInr(fPrice)}</strong>
        </span>
      </label>`;
  }).join('');

  const virtInfoBox = document.getElementById('book-checkout-virtual-info');
  if (virtInfoBox) {
    virtInfoBox.innerHTML = `<i class="fa-solid fa-bolt"></i> Virtual eBook opens directly inside the website reader upon approval · <strong>${escapeHtml(formatBookVirtualValidityLabel(book))}</strong> · ${book.virtualDownloadable ? 'PDF Download Enabled' : 'Website View-Only'}.`;
  }

  const nameEl = document.getElementById('book-ship-name');
  const phoneEl = document.getElementById('book-ship-phone');
  if (nameEl && !nameEl.value) nameEl.value = portalState.currentUser?.name || '';
  if (phoneEl && !phoneEl.value) phoneEl.value = portalState.currentUser?.mobile || portalState.currentUser?.phone || '';
  const utrEl = document.getElementById('book-checkout-utr');
  if (utrEl) utrEl.value = '';
  clearBookCheckoutProofUpload();
  const policyChk = document.getElementById('book-checkout-policy-consent-chk');
  if (policyChk) policyChk.checked = false;

  onBookCheckoutFormatChange(_selectedCheckoutFormat, book.bookId);
  const pinInputEl = document.getElementById('book-ship-pincode');
  if (pinInputEl && pinInputEl.dataset.rpEtaBound !== '1') {
    pinInputEl.dataset.rpEtaBound = '1';
    const updatePinEtaHint = () => {
      let etaEl = document.getElementById('book-checkout-pin-eta');
      if (!etaEl) {
        etaEl = document.createElement('div');
        etaEl.id = 'book-checkout-pin-eta';
        etaEl.className = 'rp-inline-ops-hint';
        pinInputEl.insertAdjacentElement('afterend', etaEl);
      }
      const val = String(pinInputEl.value || '').replace(/\D/g, '');
      if (val.length < 6) {
        etaEl.textContent = '';
        etaEl.className = 'rp-inline-ops-hint';
        return;
      }
      const eta = estimateDispatchEtaByPincode(val);
      const pinMeta = lookupCityStateByPincode(val);
      const cityEl = document.getElementById('book-ship-city');
      if (cityEl && !cityEl.value.trim() && pinMeta.found) {
        cityEl.value = [pinMeta.city, pinMeta.state].filter(Boolean).join(', ');
      }
      etaEl.textContent = eta.valid ? `${eta.zoneLabel}${pinMeta.found ? ` (${[pinMeta.city, pinMeta.state].filter(Boolean).join(', ')})` : ''} · ${eta.etaText}` : eta.etaText;
      etaEl.className = eta.valid ? 'rp-inline-ops-hint is-good' : 'rp-inline-ops-hint is-bad';
    };
    pinInputEl.addEventListener('input', updatePinEtaHint);
    pinInputEl.addEventListener('change', updatePinEtaHint);
  }
  if (pinInputEl && String(pinInputEl.value || '').replace(/\D/g, '').length === 6) {
    pinInputEl.dispatchEvent(new Event('input'));
  }
  const modal = document.getElementById('book-checkout-modal');
  if (modal) modal.style.display = 'flex';

  ensureBookStoreUpiFeeConfigLoaded().then(() => {
    updateBookCheckoutTotalDisplay(book);
  });

  if (_bookCouponsCache.length === 0) {
    apiCall('getBookCoupons', { includeInactive: false }, true)
      .then((cRes) => {
        if (cRes && Array.isArray(cRes.coupons)) {
          _bookCouponsCache = cRes.coupons.map(normalizeBookCouponRecord).filter((c) => c.code);
          portalState.bookCoupons = _bookCouponsCache;
          renderBookCheckoutEligibleCoupons(book);
        }
      })
      .catch(() => {});
  }
}

export function onBookCheckoutFormatChange(fmtKey, bookId) {
  const book = _bookStoreCatalogCache.find((b) => b.bookId === String(bookId || document.getElementById('book-checkout-id')?.value || '').trim());
  const requestedFmt = String(fmtKey || 'virtual').toLowerCase();
  if (book) {
    const fmts = getBookAvailableFormats(book);
    const chosen = fmts.find((f) => f.key === requestedFmt);
    if (chosen && !chosen.available) return;
  }
  _selectedCheckoutFormat = requestedFmt;
  document.querySelectorAll('#book-checkout-format-options .rp-book-format-option').forEach((el) => {
    const isMatch = el.getAttribute('data-fmt') === _selectedCheckoutFormat;
    el.classList.toggle('is-selected', isMatch);
    const radio = el.querySelector('input[type="radio"]');
    if (radio) radio.checked = isMatch;
  });

  const shipBox = document.getElementById('book-checkout-shipping-fields');
  const virtBox = document.getElementById('book-checkout-virtual-info');
  const isCombo = _selectedCheckoutFormat === 'combo';
  if (shipBox) shipBox.style.display = (_selectedCheckoutFormat === 'physical' || isCombo) ? 'flex' : 'none';
  if (virtBox) virtBox.style.display = (_selectedCheckoutFormat === 'virtual' || isCombo) ? 'block' : 'none';

  updateBookCheckoutTotalDisplay(book || null);
}

export function clearBookCheckoutProofUpload() {
  _bookCheckoutProofDataUrl = '';
  _bookCheckoutProofFileMeta = null;
  const inputEl = document.getElementById('book-checkout-proof-file');
  const previewRow = document.getElementById('book-checkout-proof-preview-row');
  const clearBtn = document.getElementById('book-checkout-proof-clear-btn');
  const thumbEl = document.getElementById('book-checkout-proof-thumb');
  if (inputEl) inputEl.value = '';
  if (thumbEl) thumbEl.removeAttribute('src');
  if (previewRow) previewRow.style.display = 'none';
  if (clearBtn) clearBtn.style.display = 'none';
}
window.clearBookCheckoutProofUpload = clearBookCheckoutProofUpload;

export async function handleBookCheckoutProofChange(inputEl) {
  const file = inputEl && inputEl.files ? inputEl.files[0] : null;
  const previewRow = document.getElementById('book-checkout-proof-preview-row');
  const thumbEl = document.getElementById('book-checkout-proof-thumb');
  const statusEl = document.getElementById('book-checkout-proof-status');
  const clearBtn = document.getElementById('book-checkout-proof-clear-btn');
  if (!file) {
    clearBookCheckoutProofUpload();
    return;
  }
  _bookCheckoutProofFileMeta = { fileSizeBytes: Number(file.size || 0), mimeType: String(file.type || '') };
  if (statusEl) statusEl.textContent = 'Compressing screenshot...';
  if (previewRow) previewRow.style.display = 'flex';
  const res = await compressPaymentProofFile(file);
  if (!res.ok || !res.dataUrl) {
    _bookCheckoutProofDataUrl = '';
    _bookCheckoutProofFileMeta = null;
    if (inputEl) inputEl.value = '';
    if (previewRow) previewRow.style.display = 'none';
    if (clearBtn) clearBtn.style.display = 'none';
    showToast(res.reason || 'Could not process payment screenshot.', 'error');
    return;
  }
  _bookCheckoutProofDataUrl = res.dataUrl;
  registerPaymentProofForPreview('active_book_checkout', res.dataUrl);
  if (thumbEl) thumbEl.src = res.dataUrl;
  if (previewRow) previewRow.style.display = 'flex';
  if (clearBtn) clearBtn.style.display = 'inline-flex';
  if (statusEl) {
    const kb = Math.max(1, Math.round((Number(res.compressedBytes || 0) || res.dataUrl.length * 0.75) / 1024));
    statusEl.textContent = `Screenshot attached (${kb} KB) — click thumbnail to enlarge`;
  }
}
window.handleBookCheckoutProofChange = handleBookCheckoutProofChange;

export function closeBookCheckoutModal() {
  clearBookCheckoutProofUpload();
  const modal = document.getElementById('book-checkout-modal');
  if (modal) modal.style.display = 'none';
}

let _submittingBookOrder = false;

export async function submitBookStoreOrder() {
  if (_submittingBookOrder) return;
  return rpWithActionLock('book_order_submit', 'book-checkout-submit-btn', async () => {
  if (_submittingBookOrder) return;
  const bookId = String(document.getElementById('book-checkout-id')?.value || '').trim();
  const book = _bookStoreCatalogCache.find((b) => b.bookId === bookId);
  if (!book) return showToast('Book not found.', 'error');

  const formatType = _selectedCheckoutFormat === 'combo'
    ? 'combo'
    : (_selectedCheckoutFormat === 'physical' ? 'physical' : 'virtual');
  if ((formatType === 'physical' || formatType === 'combo') && book.stockQty <= 0) {
    return showToast('Physical copy of this book is currently out of stock.', 'error');
  }
  if ((formatType === 'virtual' || formatType === 'combo') && book.virtualAvailable === false) {
    return showToast('Virtual eBook format is currently unavailable for this book.', 'error');
  }

  const basePrice = getSelectedCheckoutBasePrice(book);
  let netPrice = basePrice;
  const appliedCouponCode = _activeBookCoupon ? _activeBookCoupon.code : '';
  if (_activeBookCoupon) {
    const cEval = computeBookCouponDiscount(basePrice, _activeBookCoupon, book.bookId, Date.now(), formatType);
    if (!cEval.valid) {
      return showToast(cEval.message || 'Applied coupon is not valid.', 'error');
    }
    netPrice = cEval.netAmount;
  }

  let paymentRef = String(document.getElementById('book-checkout-utr')?.value || '').trim();
  if (netPrice <= 0) {
    paymentRef = paymentRef || (appliedCouponCode ? `COUPON:${appliedCouponCode}` : 'FREE_UNLOCK');
  } else {
    const activeRefs = (_bookOrdersCache || [])
      .filter((o) => String(o.status || o.Status || '').toLowerCase() !== 'rejected')
      .map((o) => String(o.paymentRef || o.PaymentRef || '').trim())
      .filter(Boolean);
    const utrPre = validateUpiPaymentProofPrecheck({
      utr: paymentRef,
      existingUtrs: activeRefs,
      fileSizeBytes: _bookCheckoutProofFileMeta ? _bookCheckoutProofFileMeta.fileSizeBytes : undefined,
      mimeType: _bookCheckoutProofFileMeta ? _bookCheckoutProofFileMeta.mimeType : undefined,
      requireStrict12DigitUtr: true,
    });
    if (!utrPre.ok) {
      document.getElementById('book-checkout-utr')?.focus();
      return showToast(utrPre.reason || 'Please enter a valid 12-digit UPI UTR.', 'error');
    }
    paymentRef = utrPre.normalizedUtr || paymentRef;
  }

  let shippingName = '';
  let shippingPhone = '';
  let shippingAddress = '';
  let shippingCity = '';
  let shippingState = '';
  let shippingPincode = '';

  if (formatType === 'physical' || formatType === 'combo') {
    shippingName = String(document.getElementById('book-ship-name')?.value || '').trim();
    shippingPhone = String(document.getElementById('book-ship-phone')?.value || '').trim();
    const addr = String(document.getElementById('book-ship-address')?.value || '').trim();
    shippingCity = String(document.getElementById('book-ship-city')?.value || '').trim();
    shippingState = String(document.getElementById('book-ship-state')?.value || '').trim();
    const rawPin = String(document.getElementById('book-ship-pincode')?.value || '').trim();
    if (!shippingName || !shippingPhone || !addr || !shippingCity || !shippingState || !rawPin) {
      return showToast('Please fill all Physical Delivery Address fields (including City, State & 6-digit PIN Code).', 'error');
    }
    const pinCheck = validateIndianPincode(rawPin);
    if (!pinCheck.valid) {
      document.getElementById('book-ship-pincode')?.focus();
      return showToast(pinCheck.reason, 'error');
    }
    shippingPincode = pinCheck.normalized;
    shippingAddress = `${addr}, ${shippingCity}, ${shippingState}`;
  }

  const bookPolicyChk = document.getElementById('book-checkout-policy-consent-chk');
  if (bookPolicyChk && !bookPolicyChk.checked) {
    bookPolicyChk.focus();
    return showToast('Please accept the Cancellation, Refund & Online Service Policy before placing your order.', 'error');
  }
  const policyAcceptedAt = new Date().toISOString();

  const btn = document.getElementById('book-checkout-submit-btn');
  _submittingBookOrder = true;
  if (btn) btn.disabled = true;

  try {
    const res = await apiCall('submitBookOrder', {
      bookId: book.bookId,
      formatType,
      formatChosen: formatType,
      couponCode: appliedCouponCode,
      paymentRef,
      termsAccepted: true,
      policyAcceptedAt,
      shippingName,
      shippingPhone,
      shippingAddress,
      city: shippingCity,
      shippingCity,
      state: shippingState,
      shippingState,
      pincode: shippingPincode,
      shippingPincode,
      paymentProofUrl: netPrice > 0 ? (_bookCheckoutProofDataUrl || '') : ''
    });
    if (res && res.success) {
      if (res.order && typeof res.order === 'object') {
        _bookOrdersCache = [res.order, ..._bookOrdersCache.filter((o) => String(o.orderId || o.OrderID) !== String(res.order.orderId || res.order.OrderID))];
        portalState.myBookOrders = _bookOrdersCache;
      }
      const countBadge = document.getElementById('books-my-orders-count');
      if (countBadge) countBadge.textContent = String(_bookOrdersCache.length);
      closeBookCheckoutModal();
      const ordersTab = document.querySelector('#books-format-filter-bar .subtab-btn[data-book-filter="orders"]');
      filterBookStoreCatalog('orders', ordersTab);
      showToast(
        res.message || 'Book order submitted successfully!',
        res.paymentProofDropped ? 'warning' : 'success'
      );
      loadAndRenderBookStore(true);
    } else {
      showToast(res?.message || res?.error || 'Could not place book order.', 'error');
    }
  } catch (e) {
    showToast('Network error while submitting book order.', 'error');
  } finally {
    _submittingBookOrder = false;
    if (btn) btn.disabled = false;
  }
  });
}

/* ==========================================================================
   ADMIN BOOK STORE MANAGER & BOOK COUPONS
   ========================================================================== */

let _adminBooksList = [];
let _adminBookOrdersList = [];
let _adminBookCouponsList = [];
let _adminBooksActiveSection = 'catalog';
let _adminBooksLastFetchedAt = 0;
let _inFlightAdminBooksFetch = null;
if (typeof window !== 'undefined') {
  window._rpAdminBooksInvalidate = () => { _adminBooksLastFetchedAt = 0; };
}

export function switchAdminBooksSection(section = 'catalog', btnEl = null) {
  _adminBooksActiveSection = section || 'all';
  const secIds = {
    form: 'admin-books-sec-form',
    catalog: 'admin-books-sec-catalog',
    orders: 'admin-books-sec-orders',
    coupons: 'admin-books-sec-coupons'
  };
  Object.entries(secIds).forEach(([key, id]) => {
    const el = document.getElementById(id);
    if (el) el.style.display = (_adminBooksActiveSection === 'all' || _adminBooksActiveSection === key) ? '' : 'none';
  });
  document.querySelectorAll('#admin-sub-books .rp-books-ws-btn').forEach((b) => {
    const active = Boolean(b.getAttribute('data-books-sec') === _adminBooksActiveSection || (btnEl && b === btnEl));
    b.classList.toggle('is-active', active);
    b.classList.toggle('active', active);
    b.setAttribute('aria-selected', active ? 'true' : 'false');
  });
}
window.switchAdminBooksSection = switchAdminBooksSection;

export function updateAdminBookCoverPreview() {
  const box = document.getElementById('admin-book-cover-preview');
  const inp = document.getElementById('admin-book-cover-url');
  if (!box || !inp) return;
  const rawUrl = String(inp.value || '').trim();
  const safeUrl = rawUrl ? resolveBookCoverUrl(rawUrl) : '';
  if (safeUrl) {
    box.innerHTML = `<img src="${escapeHtml(safeUrl)}" alt="Book Cover Preview" style="width:100%; height:100%; object-fit:cover; border-radius:8px;" onerror="this.parentElement.innerHTML='<i class=\\'fa-solid fa-image\\' style=\\'font-size:22px;opacity:0.45;\\'></i><span style=\\'font-size:10px;color:var(--text-muted);\\'>Preview Unavailable</span>';">`;
  } else {
    box.innerHTML = '<i class="fa-solid fa-book-open" style="font-size: 26px; opacity: 0.45;"></i><span style="font-size: 10.5px; color: var(--text-muted);">Paste Cover URL</span>';
  }
}
window.updateAdminBookCoverPreview = updateAdminBookCoverPreview;

window.handleAdminBookCoverFileUpload = async function handleAdminBookCoverFileUpload(inputEl) {
  const file = inputEl && inputEl.files ? inputEl.files[0] : null;
  if (!file) return;
  try {
    if (typeof file.slice === 'function') {
      const head = new Uint8Array(await file.slice(0, 16).arrayBuffer());
      const magic = validateProofImageBytes(head);
      if (!magic.ok) return showToast(magic.message, 'error');
    }
    const szWarn = checkImageSizeWarning(file.size, 450 * 1024);
    const compressed = await compressImageFileToDataUrl(file, { maxDimension: 900, quality: 0.78, minBytesToCompress: 1 });
    if (compressed && compressed.dataUrl) {
      const inp = document.getElementById('admin-book-cover-url');
      if (inp) inp.value = compressed.dataUrl;
      updateAdminBookCoverPreview();
      showToast(`Cover compressed to ${Math.round(compressed.compressedBytes / 1024)} KB${szWarn.warn ? ' (optimized for fast load)' : ''}.`, 'success');
    } else {
      const reader = new FileReader();
      reader.onload = () => {
        const rawUrl = String(reader.result || '');
        if (rawUrl.length > 45000) {
          showToast('Image is too large after compression. Please use a smaller image or HTTPS cover URL.', 'warning');
          return;
        }
        const inp = document.getElementById('admin-book-cover-url');
        if (inp) inp.value = rawUrl;
        updateAdminBookCoverPreview();
      };
      reader.readAsDataURL(file);
    }
  } catch {
    showToast('Could not process selected cover image.', 'error');
  } finally {
    if (inputEl) inputEl.value = '';
  }
};

export function toggleAdminBookVirtualValidityFields() {
  const mode = String(document.getElementById('admin-book-virtual-validity-mode')?.value || 'LIFETIME').toUpperCase();
  const daysWrap = document.getElementById('admin-book-virtual-validity-days-wrap');
  const dateWrap = document.getElementById('admin-book-virtual-validity-date-wrap');
  if (daysWrap) daysWrap.style.display = mode === 'DAYS' ? 'block' : 'none';
  if (dateWrap) dateWrap.style.display = mode === 'DATE' ? 'block' : 'none';
}
window.toggleAdminBookVirtualValidityFields = toggleAdminBookVirtualValidityFields;

export function toggleAdminBookFormatFields() {
  const fmt = String(document.getElementById('admin-book-format-type')?.value || 'both').toLowerCase();
  const physGroup = document.getElementById('admin-book-physical-fields');
  const virtGroup = document.getElementById('admin-book-virtual-fields');
  if (physGroup) physGroup.style.display = (fmt === 'physical' || fmt === 'both') ? 'flex' : 'none';
  if (virtGroup) virtGroup.style.display = (fmt === 'virtual' || fmt === 'both') ? 'flex' : 'none';
  toggleAdminBookVirtualValidityFields();
}

export function resetAdminBookForm() {
  const form = document.getElementById('admin-book-form');
  if (form) form.reset();
  const idEl = document.getElementById('admin-book-id');
  if (idEl) idEl.value = '';
  const fmtEl = document.getElementById('admin-book-format-type');
  if (fmtEl) fmtEl.value = 'both';
  const virtAvailEl = document.getElementById('admin-book-virtual-available');
  if (virtAvailEl) virtAvailEl.value = 'YES';
  const virtDlEl = document.getElementById('admin-book-virtual-downloadable');
  if (virtDlEl) virtDlEl.value = 'NO';
  const valModeEl = document.getElementById('admin-book-virtual-validity-mode');
  if (valModeEl) valModeEl.value = 'LIFETIME';
  const valDaysEl = document.getElementById('admin-book-virtual-validity-days');
  if (valDaysEl) valDaysEl.value = '';
  const valDateEl = document.getElementById('admin-book-virtual-validity-date');
  if (valDateEl) valDateEl.value = '';
  const weightEl = document.getElementById('admin-book-weight-grams');
  if (weightEl) weightEl.value = '';
  const recBatchEl = document.getElementById('admin-book-recommended-batch');
  if (recBatchEl) recBatchEl.value = '';
  const restockDateEl = document.getElementById('admin-book-restock-date');
  if (restockDateEl) restockDateEl.value = '';
  const btn = document.getElementById('admin-book-save-btn');
  if (btn) btn.innerHTML = '<i class="fa-solid fa-plus-circle"></i> Save Book to Store';
  toggleAdminBookFormatFields();
  updateAdminBookCoverPreview();
}

export function filterAdminBooksCatalog() {
  const booksTbody = document.getElementById('admin-books-table-body');
  if (!booksTbody) return;
  const q = String(document.getElementById('admin-books-catalog-search')?.value || '').trim().toLowerCase();
  const fmtFilter = String(document.getElementById('admin-books-catalog-format-filter')?.value || 'all').toLowerCase();
  const filtered = _adminBooksList.filter((b) => {
    if (fmtFilter !== 'all' && b.formatType !== fmtFilter) return false;
    if (q) {
      const hay = `${b.title} ${b.author} ${b.category} ${b.bookId}`.toLowerCase();
      if (!hay.includes(q)) return false;
    }
    return true;
  });

  if (filtered.length === 0) {
    booksTbody.innerHTML = `<tr><td colspan="6" style="text-align:center; padding:20px; color:var(--text-muted);">${_adminBooksList.length === 0 ? 'No books added yet. Open Add / Edit Book above to publish your first Physical or Virtual book.' : 'No books match your search filter.'}</td></tr>`;
    return;
  }

  const lowStockMount = document.getElementById('admin-books-low-stock-alert');
  if (lowStockMount) {
    const lowList = findLowStockBooks(_adminBooksList, 10);
    if (lowList.length > 0) {
      lowStockMount.style.display = 'flex';
      lowStockMount.innerHTML = `<i class="fa-solid fa-triangle-exclamation" style="color:#dc2626;"></i> <span><strong>Low Inventory Alert:</strong> ${lowList.length} physical book(s) below 10 units — ${lowList.map((b) => `${escapeHtml(b.title)} (${b.stockQty} left)`).join(', ')}</span>`;
    } else {
      lowStockMount.style.display = 'none';
      lowStockMount.innerHTML = '';
    }
    // Live Reorder Velocity Estimator panel powered by estimateBookReorderInsights
    let reorderEl = document.getElementById('admin-books-reorder-panel');
    const insights = estimateBookReorderInsights(_adminBooksList, _adminBookOrdersList, 30);
    const interesting = insights.filter((r) => r.status !== 'OK' || r.soldInWindow > 0).slice(0, 6);
    if (interesting.length > 0) {
      if (!reorderEl) {
        reorderEl = document.createElement('div');
        reorderEl.id = 'admin-books-reorder-panel';
        reorderEl.className = 'rp-reorder-panel';
        lowStockMount.insertAdjacentElement('afterend', reorderEl);
      }
      reorderEl.innerHTML = `<div class="rp-reorder-head"><strong>30-Day Reorder Estimator</strong><span>Based on recent physical &amp; combo orders</span></div>
        <div class="rp-reorder-grid">${interesting.map((it) => {
          const cls = it.status === 'URGENT' ? 'is-urgent' : (it.status === 'SOON' ? 'is-soon' : 'is-ok');
          const etaTxt = it.daysLeft !== null ? `~${it.daysLeft}d left` : 'Low velocity';
          return `<div class="rp-reorder-chip ${cls}"><strong>${escapeHtml(it.title)}</strong><span>${it.stockQty} in stock · ${it.soldInWindow} sold/30d · ${escapeHtml(etaTxt)}</span></div>`;
        }).join('')}</div>`;
    } else if (reorderEl) {
      reorderEl.remove();
    }
  }

  booksTbody.innerHTML = filtered.map((b) => {
    const hasPhys = b.formatType !== 'virtual';
    const hasVirt = b.formatType !== 'physical';
    const physOut = hasPhys && Number(b.stockQty || 0) <= 0;
    const virtOff = hasVirt && !b.virtualAvailable;
    const isCompletelyUnavailable = (hasPhys && hasVirt && physOut && virtOff)
      || (hasPhys && !hasVirt && physOut)
      || (hasVirt && !hasPhys && virtOff);
    const isLowStock = hasPhys && !physOut && b.stockQty < 10;
    const statusBadge = !b.isActive
      ? '<span style="color:#dc2626; font-weight:800; white-space:nowrap;">Hidden</span>'
      : (isCompletelyUnavailable
          ? `<span class="rp-soft-danger-badge" style="white-space:nowrap;">${hasPhys && !hasVirt ? 'Out of Stock' : 'Unavailable'}</span>`
          : '<span style="color:#059669; font-weight:800; white-space:nowrap;">Active</span>');
    return `
    <tr>
      <td>
        <strong style="color: var(--secondary);">${escapeHtml(b.title)}</strong>
        <div style="font-size:11px; color:var(--text-muted);">${escapeHtml(b.author)} · ${escapeHtml(b.category)}</div>
      </td>
      <td style="white-space:nowrap;">${escapeHtml(getBookFormatLabel(b.formatType))}</td>
      <td class="mono-num" style="white-space:nowrap;">${hasPhys ? `₹${formatInr(b.physicalPrice)} <span style="font-size:10px; font-weight:800; white-space:nowrap; color:${physOut || isLowStock ? '#dc2626' : 'var(--text-muted)'};">(${b.stockQty}${physOut ? ' · OUT' : (isLowStock ? ' · LOW' : ' left')})</span>` : '—'}</td>
      <td class="mono-num">${hasVirt ? `<span style="white-space:nowrap;">₹${formatInr(b.virtualPrice)} ${b.virtualAvailable ? '<span style="font-size:10px;color:#059669;font-weight:700;">(Open)</span>' : '<span style="font-size:10px;color:#dc2626;font-weight:700;">(Unavailable)</span>'}</span> <div style="font-size:10px;color:${b.virtualDownloadable ? '#0284c7' : '#64748b'};font-weight:700; white-space:nowrap;">${b.virtualDownloadable ? 'Download Allowed' : 'View Only'} · ${escapeHtml(formatBookVirtualValidityLabel(b))}</div>` : '—'}</td>
      <td>${statusBadge}</td>
      <td style="white-space: nowrap;">
        <button type="button" class="btn btn-outline btn-sm rp-outline-action-btn" onclick="editAdminBook('${escapeJsSingleQuoteArg(b.bookId || '')}')"><i class="fa-solid fa-pen"></i> Edit</button>
        ${String(portalState.currentUser?.role || portalState.currentUser?.Role || '').toLowerCase().trim() === 'superadmin' ? `<button type="button" class="btn btn-sm rp-soft-danger-btn" onclick="deleteAdminBook('${escapeJsSingleQuoteArg(b.bookId || '')}')" title="Delete book (Superadmin only)"><i class="fa-solid fa-trash"></i></button>` : ''}
      </td>
    </tr>`;
  }).join('');
}
window.filterAdminBooksCatalog = filterAdminBooksCatalog;

export function filterAdminBookOrders() {
  const ordersTbody = document.getElementById('admin-book-orders-table-body');
  if (!ordersTbody) return;
  const q = String(document.getElementById('admin-book-orders-search')?.value || '').trim().toLowerCase();
  const statusFilter = String(document.getElementById('admin-book-orders-status-filter')?.value || 'all').toLowerCase();
  const usersList = Array.isArray(portalState.adminData?.users) ? portalState.adminData.users : [];
  const resolveOrderStaffRole = (ord) => {
    const directRole = String(ord.userRole || ord.UserRole || ord.role || ord.Role || '').toLowerCase().trim();
    if (directRole === 'admin' || directRole === 'monitor' || directRole === 'superadmin') return directRole;
    const oUid = String(ord.userId || ord.UserID || '').trim().toLowerCase();
    const oEmail = String(ord.userEmail || ord.UserEmail || '').trim().toLowerCase();
    const match = usersList.find((u) => {
      const uid = String(u.UserID || u.userId || '').trim().toLowerCase();
      const em = String(u.Email || u.email || '').trim().toLowerCase();
      return (oUid && uid && uid === oUid) || (oEmail && em && em === oEmail);
    });
    const mRole = String(match?.Role || match?.role || '').toLowerCase().trim();
    return (mRole === 'admin' || mRole === 'monitor' || mRole === 'superadmin') ? mRole : '';
  };
  const filtered = _adminBookOrdersList.filter((o) => {
    const st = String(o.status || o.Status || 'Pending').trim().toLowerCase();
    if (statusFilter === 'staff') {
      if (!resolveOrderStaffRole(o)) return false;
    } else if (statusFilter !== 'all' && st !== statusFilter) {
      return false;
    }
    if (q) {
      const hay = `${o.orderId || o.OrderID || ''} ${o.userName || o.UserName || ''} ${o.userEmail || o.UserEmail || ''} ${o.bookTitle || o.BookTitle || ''} ${o.paymentRef || o.PaymentRef || ''} ${o.couponCode || o.CouponCode || ''}`.toLowerCase();
      if (!hay.includes(q)) return false;
    }
    return true;
  });

  const filterSig = `${statusFilter}|${q}`;
  if (filterSig !== _adminBookOrdersLastFilterSig) {
    _adminBookOrdersLastFilterSig = filterSig;
    _adminBookOrdersPage = 1;
  }

  const renderOrdersPagination = (meta) => {
    const tableWrap = ordersTbody.closest('.table-container') || ordersTbody.closest('table');
    if (!tableWrap || !tableWrap.parentElement) return;
    let pager = document.getElementById('admin-book-orders-pagination-bar');
    if (!meta || meta.totalRows <= meta.pageSize) {
      if (pager) pager.style.display = 'none';
      return;
    }
    if (!pager) {
      pager = document.createElement('div');
      pager.id = 'admin-book-orders-pagination-bar';
      pager.className = 'rp-admin-pagination-bar';
      pager.style.cssText = 'display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:8px; margin-top:12px; padding:4px;';
      tableWrap.insertAdjacentElement('afterend', pager);
    }
    pager.style.display = 'flex';
    pager.innerHTML = `
      <button type="button" class="btn btn-secondary btn-sm" id="admin-book-ord-prev" ${meta.page <= 1 ? 'disabled' : ''}>&larr; Previous</button>
      <span class="mono-num" style="font-size:12.5px; font-weight:700; color:var(--text-muted);">Page ${meta.page} of ${meta.totalPages} (${meta.totalRows} orders)</span>
      <button type="button" class="btn btn-secondary btn-sm" id="admin-book-ord-next" ${meta.page >= meta.totalPages ? 'disabled' : ''}>Next &rarr;</button>
    `;
    pager.querySelector('#admin-book-ord-prev')?.addEventListener('click', () => {
      if (_adminBookOrdersPage > 1) { _adminBookOrdersPage -= 1; filterAdminBookOrders(); }
    });
    pager.querySelector('#admin-book-ord-next')?.addEventListener('click', () => {
      if (_adminBookOrdersPage < meta.totalPages) { _adminBookOrdersPage += 1; filterAdminBookOrders(); }
    });
  };

  if (filtered.length === 0) {
    renderOrdersPagination(null);
    ordersTbody.innerHTML = `<tr><td colspan="7" style="text-align:center; padding:20px; color:var(--text-muted);">${_adminBookOrdersList.length === 0 ? 'No student book orders yet.' : 'No orders match your filter.'}</td></tr>`;
    return;
  }

  const pageSlice = slicePaginatedRows(filtered, _adminBookOrdersPage, 25);
  _adminBookOrdersPage = pageSlice.page;
  renderOrdersPagination(pageSlice);

  const dupPaymentRefs = typeof window.findDuplicatePaymentRefs === 'function'
    ? window.findDuplicatePaymentRefs(_adminBookOrdersList)
    : {};
  const riskFlagsMap = detectBookOrderRiskFlags(_adminBookOrdersList);
  ordersTbody.innerHTML = pageSlice.rows.map((o) => {
    const oid = String(o.orderId || o.OrderID || '');
    const st = String(o.status || o.Status || 'Pending');
    const stLow = st.toLowerCase();
    const stColor = stLow === 'approved' || stLow === 'delivered' ? '#059669' : (stLow === 'shipped' ? '#2563eb' : (stLow === 'rto' || stLow === 'returned' ? '#9333ea' : (stLow === 'rejected' ? '#dc2626' : '#d97706')));
    const fmt = String(o.formatType || o.formatChosen || o.FormatType || o.FormatChosen || '').toLowerCase();
    const amt = Number(o.amount ?? o.amountPaid ?? o.Amount ?? o.AmountPaid ?? 0);
    const couponCode = String(o.couponCode || o.CouponCode || '').trim();
    const shipName = o.shippingName || o.userName || o.UserName || '';
    const shipPhone = o.shippingPhone || o.userMobile || o.UserMobile || '';
    const shipPin = o.shippingPincode || o.pincode || o.Pincode || '';
    const courierName = String(o.courierName || o.CourierName || '').trim();
    const trackingNo = String(o.trackingNumber || o.TrackingNumber || '').trim();
    const rowRisk = riskFlagsMap[oid];
    const riskBadgesHtml = rowRisk && rowRisk.labels.length > 0
      ? `<div class="rp-risk-flag-row">${rowRisk.labels.map((lbl) => `<span class="rp-risk-flag-badge">${escapeHtml(lbl)}</span>`).join('')}</div>`
      : '';
    const adminTrackUrl = trackingNo && trackingNo !== '-' ? buildCourierTrackingUrl(courierName, trackingNo) : '';
    const packingProofUrl = sanitizeHttpsProofUrl(o.packingProofUrl || o.PackingProofUrl || '');
    const refundSt = String(o.refundStatus || o.RefundStatus || '').trim();
    const refundReason = String(o.refundReason || o.RefundReason || '').trim();
    const isPhys = fmt === 'physical' || fmt === 'combo';
    const waTemplate = (trackingNo && trackingNo !== '-') ? 'book_shipped' : 'book_packing';
    const waBookUrl = isPhys ? buildWhatsAppChatUrl(shipPhone, waTemplate, {
      name: shipName,
      bookTitle: o.bookTitle || o.BookTitle || '',
      orderId: oid,
      courier: courierName || 'Courier Partner',
      tracking: trackingNo === '-' ? '' : trackingNo,
    }) : '';
    const staffRole = resolveOrderStaffRole(o);
    const staffBadge = staffRole
      ? ` <span style="display:inline-block; margin-left:4px; padding:1px 6px; border-radius:4px; font-size:9.5px; font-weight:800; letter-spacing:0.3px; background:rgba(124,58,237,0.14); color:#6d28d9;">STAFF · ${escapeHtml(staffRole.toUpperCase())}</span>`
      : '';
    return `
      <tr data-rp-phone="${escapeHtml(shipPhone)}" data-rp-name="${escapeHtml(shipName)}">
        <td class="mono-num" style="font-size:11.5px; font-weight:700;">${escapeHtml(oid)}</td>
        <td>
          <strong>${escapeHtml(o.userName || o.UserName || '')}</strong>${staffBadge}
          <div class="rp-pii-cell" style="font-size:11px; color:var(--text-muted);">${escapeHtml(o.userEmail || o.UserEmail || '')}</div>
        </td>
        <td>
          <strong>${escapeHtml(o.bookTitle || o.BookTitle || '')}</strong>
          <div style="font-size:11px; color:var(--text-muted);">${fmt === 'physical' ? 'Physical Copy' : (fmt === 'combo' ? 'Physical + Virtual Combo' : 'Virtual eBook')} · ₹${formatInr(amt)}${couponCode && couponCode !== '-' ? ` · ${escapeHtml(couponCode)}` : ''}</div>
        </td>
        <td class="mono-num" style="font-size:11.5px;">${(() => {
          const refRaw = String(o.paymentRef || o.PaymentRef || '-').trim();
          const dupIds = dupPaymentRefs[refRaw.toUpperCase()];
          const warn = dupIds && dupIds.length > 1
            ? `<div style="font-size:10px; font-weight:800; color:#dc2626; margin-top:2px;">⚠️ Duplicate UTR (${dupIds.length} orders)</div>`
            : '';
          const proofUrl = extractPaymentProofUrlFromRecord(o);
          const proofKey = proofUrl ? `book_ord_${oid}` : '';
          if (proofKey) registerPaymentProofForPreview(proofKey, proofUrl);
          const proofBtn = proofKey
            ? `<div><button type="button" class="rp-proof-view-btn" onclick="window.openPaymentProofPreviewModal('${escapeJsSingleQuoteArg(proofKey)}', 'Book Order Proof · ${escapeJsSingleQuoteArg(oid)}')"><i class="fa-regular fa-image"></i> View Proof</button></div>`
            : '';
          return `${escapeHtml(refRaw)}${warn}${proofBtn}`;
        })()}</td>
        <td style="font-size:11px; max-width:240px;">
          ${isPhys ? `
            <div>${escapeHtml(`${shipName}${shipPhone ? ` (${shipPhone})` : ''} - ${o.shippingAddress || ''} ${shipPin}`)}</div>
            ${riskBadgesHtml}
            <div style="display:flex; gap:4px; margin-top:5px; flex-wrap:wrap; align-items:center;">
              <input type="text" id="courier-name-${escapeHtml(oid)}" value="${escapeHtml(courierName)}" placeholder="Courier (India Post/DTDC)" class="form-control" style="padding:2px 6px; font-size:10.5px; height:26px; width:108px;">
              <input type="text" id="tracking-no-${escapeHtml(oid)}" value="${escapeHtml(trackingNo)}" placeholder="Tracking ID" class="form-control" style="padding:2px 6px; font-size:10.5px; height:26px; width:100px;">
              <input type="url" id="packing-proof-${escapeHtml(oid)}" value="${escapeHtml(packingProofUrl)}" placeholder="Packing proof https://…" class="form-control" style="padding:2px 6px; font-size:10.5px; height:26px; width:156px;">
              <button type="button" class="btn btn-secondary btn-sm" style="padding:2px 7px; font-size:10px; min-height:26px;" onclick="saveAdminBookOrderTracking('${escapeJsSingleQuoteArg(oid)}')">Save Track</button>
              ${adminTrackUrl ? `<a href="${escapeHtml(adminTrackUrl)}" target="_blank" rel="noopener noreferrer" class="rp-pack-proof-link"><i class="fa-solid fa-location-arrow"></i> Track</a>` : ''}
              ${packingProofUrl ? `<a href="${escapeHtml(packingProofUrl)}" target="_blank" rel="noopener noreferrer" class="rp-pack-proof-link"><i class="fa-solid fa-box-open"></i> Proof</a>` : ''}
            </div>` : '<span style="color:#0d9488; font-weight:700;">Digital Unlock</span>'}
        </td>
        <td>
          <strong style="color:${stColor};">${escapeHtml(st)}</strong>
          ${refundSt ? `<div style="font-size:10.5px; color:#b45309; font-weight:800; margin-top:3px;">Refund: ${escapeHtml(refundSt)}${refundReason ? ` (${escapeHtml(refundReason.slice(0, 36))})` : ''}</div>` : ''}
        </td>
        <td style="white-space: nowrap;">
          <div style="display:flex; gap:4px; flex-wrap:wrap;">
            <button type="button" class="btn btn-success btn-sm" onclick="updateAdminBookOrderStatus('${escapeJsSingleQuoteArg(oid)}', 'Approved')">Approve</button>
            ${isPhys ? `<button type="button" class="btn btn-primary btn-sm" onclick="updateAdminBookOrderStatus('${escapeJsSingleQuoteArg(oid)}', 'Shipped')">Shipped</button>
            <button type="button" class="btn btn-outline btn-sm" onclick="updateAdminBookOrderStatus('${escapeJsSingleQuoteArg(oid)}', 'Delivered')">Delivered</button>
            <button type="button" class="btn btn-outline btn-sm" style="color:#9333ea; border-color:#c084fc;" onclick="updateAdminBookOrderStatus('${escapeJsSingleQuoteArg(oid)}', 'RTO')">RTO</button>
            ${trackingNo && trackingNo !== '-' ? `<button type="button" class="btn btn-outline btn-sm" style="color:#059669; border-color:#6ee7b7;" onclick="copyAdminBookTrackingWhatsApp('${escapeJsSingleQuoteArg(oid)}')"><i class="fa-brands fa-whatsapp"></i> Copy Msg</button>` : ''}
            ${waBookUrl ? `<a href="${escapeHtml(waBookUrl)}" target="_blank" rel="noopener noreferrer" class="btn btn-outline btn-sm rp-wa-chat-btn"><i class="fa-brands fa-whatsapp"></i> WhatsApp</a>` : ''}
            <button type="button" class="btn btn-secondary btn-sm" onclick="openCourierPackingSlipModal('${escapeJsSingleQuoteArg(oid)}')"><i class="fa-solid fa-print"></i> Packing Slip</button>` : ''}
            <button type="button" class="btn btn-danger btn-sm" onclick="updateAdminBookOrderStatus('${escapeJsSingleQuoteArg(oid)}', 'Rejected')">Reject</button>
            ${refundSt.toLowerCase() === 'requested' ? `
              <button type="button" class="btn btn-sm" style="background:#f59e0b; color:#fff; border:none;" onclick="reviewAdminBookRefund('${escapeJsSingleQuoteArg(oid)}', 'Approved')">Approve Refund</button>
              <button type="button" class="btn btn-outline btn-sm" onclick="reviewAdminBookRefund('${escapeJsSingleQuoteArg(oid)}', 'Rejected')">Reject Refund</button>` : ''}
          </div>
        </td>
      </tr>`;
  }).join('');
  if (typeof window.__rpSyncCompleteOpsPack === 'function') {
    window.setTimeout(() => window.__rpSyncCompleteOpsPack(), 40);
  }
  if (typeof window.__rpReapplyAdminPiiMask === 'function') window.__rpReapplyAdminPiiMask();
  if (typeof window.__rpSyncAdminEnhancements === 'function') window.__rpSyncAdminEnhancements();
}
window.filterAdminBookOrders = filterAdminBookOrders;
window.syncAdminBookOrderStatusLocal = function syncAdminBookOrderStatusLocal(orderId, status) {
  const cleanId = String(orderId || '').trim();
  const nextStatus = String(status || '').trim().toUpperCase();
  if (!cleanId || !nextStatus) return;
  _adminBookOrdersList = _adminBookOrdersList.map((o) =>
    String(o.orderId || o.OrderID || '').trim() === cleanId
      ? { ...o, status: nextStatus, Status: nextStatus }
      : o
  );
  if (portalState.adminData && Array.isArray(portalState.adminData.bookOrders)) {
    portalState.adminData.bookOrders = portalState.adminData.bookOrders.map((o) =>
      String(o.orderId || o.OrderID || '').trim() === cleanId
        ? { ...o, status: nextStatus, Status: nextStatus }
        : o
    );
  }
};
window.refreshAdminBookOrdersUi = function refreshAdminBookOrdersUi() {
  filterAdminBookOrders();
  if (typeof window.__rpSyncCompleteOpsPack === 'function') {
    window.setTimeout(() => window.__rpSyncCompleteOpsPack(), 30);
  }
};

export function openCourierPackingSlipModal(orderId) {
  const cleanId = String(orderId || '').trim();
  const order = _adminBookOrdersList.find((o) => String(o.orderId || o.OrderID || '').trim() === cleanId);
  if (!order) {
    showToast('Book order not found for packing slip.', 'error');
    return;
  }
  const modal = document.getElementById('rp-courier-packing-slip-modal');
  const body = document.getElementById('rp-courier-packing-slip-body');
  if (!modal || !body) {
    showToast('Packing slip modal could not be initialized.', 'error');
    return;
  }
  body.innerHTML = buildCourierPackingSlipHtml(order);
  modal.style.display = 'flex';
}
window.openCourierPackingSlipModal = openCourierPackingSlipModal;

export function closeCourierPackingSlipModal() {
  const modal = document.getElementById('rp-courier-packing-slip-modal');
  if (modal) modal.style.display = 'none';
}
window.closeCourierPackingSlipModal = closeCourierPackingSlipModal;

export function printCourierPackingSlip() {
  if (typeof window.print === 'function') window.print();
}
window.printCourierPackingSlip = printCourierPackingSlip;

export async function saveAdminBookOrderTracking(orderId) {
  return rpWithActionLock(`book_track_${orderId}`, null, async () => {
  const cleanId = String(orderId || '').trim();
  const courierName = String(document.getElementById(`courier-name-${cleanId}`)?.value || '').trim();
  const trackingNumber = String(document.getElementById(`tracking-no-${cleanId}`)?.value || '').trim();
  const rawPackProof = String(document.getElementById(`packing-proof-${cleanId}`)?.value || '').trim();
  const packingProofUrl = rawPackProof ? sanitizeHttpsProofUrl(rawPackProof) : '';
  if (rawPackProof && !packingProofUrl) {
    return showToast('Packing proof link must start with https:// (for example a Google Drive link).', 'warning');
  }
  if (!courierName && !trackingNumber && !packingProofUrl) {
    return showToast('Enter courier partner, tracking ID, or packing proof link first.', 'warning');
  }
  const existingOrd = _adminBookOrdersList.find((o) => String(o.orderId || o.OrderID || '').trim() === cleanId);
  const existingStRaw = String(existingOrd?.status || existingOrd?.Status || '').trim().toUpperCase();
  const preserveTerminalStatus = existingStRaw === 'DELIVERED' || existingStRaw === 'RTO';
  const targetStatus = preserveTerminalStatus ? existingStRaw : 'SHIPPED';
  const niceStatus = targetStatus === 'DELIVERED' ? 'Delivered' : (targetStatus === 'RTO' ? 'RTO' : 'Shipped');
  const res = await apiCall('saveBookOrderTracking', {
    orderId: cleanId,
    courierName,
    trackingNumber,
    packingProofUrl: rawPackProof ? packingProofUrl : '',
    status: targetStatus,
  });
  if (res && res.success) {
    _adminBookOrdersList = _adminBookOrdersList.map((o) =>
      String(o.orderId || o.OrderID) === cleanId
        ? { ...o, courierName, trackingNumber, packingProofUrl, PackingProofUrl: packingProofUrl, status: niceStatus, Status: niceStatus }
        : o
    );
    filterAdminBookOrders();
    showToast(`🚚 Courier tracking & proof saved for ${cleanId}!`, 'success');
  } else {
    showToast(res?.message || 'Could not save tracking info.', 'error');
  }
  });
}
window.saveAdminBookOrderTracking = saveAdminBookOrderTracking;

export async function copyAdminBookTrackingWhatsApp(orderId) {
  const cleanId = String(orderId || '').trim();
  const order = _adminBookOrdersList.find((o) => String(o.orderId || o.OrderID || '').trim() === cleanId);
  if (!order) {
    showToast('Book order not found.', 'error');
    return;
  }
  const msg = buildCourierWhatsAppMessage(order);
  try {
    if (navigator?.clipboard?.writeText) {
      await navigator.clipboard.writeText(msg);
      showToast(`Copied WhatsApp tracking message for ${cleanId}!`, 'success');
      return;
    }
  } catch (_clipErr) {}
  try {
    const ta = document.createElement('textarea');
    ta.value = msg;
    ta.style.position = 'fixed';
    ta.style.opacity = '0';
    document.body.appendChild(ta);
    ta.select();
    document.execCommand('copy');
    ta.remove();
    showToast(`Copied WhatsApp tracking message for ${cleanId}!`, 'success');
  } catch (_fbErr) {
    showToast('Could not copy automatically. Please copy tracking manually.', 'warning');
  }
}
window.copyAdminBookTrackingWhatsApp = copyAdminBookTrackingWhatsApp;

export function toggleBulkCourierCsvPanel() {
  const panel = document.getElementById('admin-book-bulk-csv-panel');
  if (!panel) return;
  panel.style.display = panel.style.display === 'none' ? 'block' : 'none';
}
window.toggleBulkCourierCsvPanel = toggleBulkCourierCsvPanel;

export function downloadBulkCourierCsvTemplate() {
  const sample = [
    'OrderID,CourierPartner,TrackingNumber,Status',
    ..._adminBookOrdersList
      .filter((o) => {
        const fmt = String(o.formatType || o.formatChosen || o.FormatType || o.FormatChosen || '').toLowerCase();
        const st = String(o.status || o.Status || '').toLowerCase();
        return (fmt === 'physical' || fmt === 'combo') && (st === 'approved' || st === 'shipped');
      })
      .slice(0, 25)
      .map((o) => [
        String(o.orderId || o.OrderID || '').trim(),
        String(o.courierName || o.CourierName || 'India Post').trim(),
        String(o.trackingNumber || o.TrackingNumber || '').trim(),
        'SHIPPED',
      ].map(escapeCsvCell).join(',')),
  ];
  if (sample.length === 1) {
    sample.push(['BO-EXAMPLE1', 'India Post', 'EE123456789IN', 'SHIPPED'].map(escapeCsvCell).join(','));
  }
  const blob = new Blob([sample.join('\n')], { type: 'text/csv;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `courier-tracking-template-${formatLocalDate(new Date())}.csv`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
window.downloadBulkCourierCsvTemplate = downloadBulkCourierCsvTemplate;

export function handleBulkCourierCsvFileUpload(event) {
  const inputEl = event?.target;
  const file = inputEl?.files?.[0];
  if (!file) return;
  if (file.size > 2 * 1024 * 1024) {
    showToast('CSV file is too large (max 2 MB).', 'error');
    if (inputEl) inputEl.value = '';
    return;
  }
  const reader = new FileReader();
  reader.onerror = () => {
    showToast('Could not read the selected CSV file.', 'error');
    if (inputEl) inputEl.value = '';
  };
  reader.onload = () => {
    const input = document.getElementById('admin-book-bulk-csv-input');
    if (input) input.value = String(reader.result || '');
    const status = document.getElementById('admin-book-bulk-csv-status');
    if (status) {
      const parsed = parseBulkCourierTrackingCsv(reader.result);
      status.textContent = `Loaded ${parsed.entries.length} tracking row(s)${parsed.skipped ? ` (${parsed.skipped} skipped: ${parsed.errors[0] || 'invalid'})` : ''}. Click Apply Tracking CSV.`;
    }
    if (inputEl) inputEl.value = '';
  };
  reader.readAsText(file);
}
window.handleBulkCourierCsvFileUpload = handleBulkCourierCsvFileUpload;

export async function applyBulkCourierTrackingCsv() {
  return rpWithActionLock('book_bulk_track', document.getElementById('btn-apply-bulk-courier-csv'), async () => {
    const input = document.getElementById('admin-book-bulk-csv-input');
    const statusEl = document.getElementById('admin-book-bulk-csv-status');
    const parsed = parseBulkCourierTrackingCsv(input?.value || '');
    if (!parsed.entries.length) {
      const msg = parsed.errors[0] || 'No valid courier rows found.';
      if (statusEl) statusEl.textContent = msg;
      showToast(msg, 'warning');
      return;
    }
    const res = await apiCall('bulkSaveBookOrderTracking', { entries: parsed.entries });
    if (res && res.success) {
      const updatedMap = new Map((res.updated || []).map((u) => [String(u.orderId), u]));
      _adminBookOrdersList = _adminBookOrdersList.map((o) => {
        const id = String(o.orderId || o.OrderID || '').trim();
        const upd = updatedMap.get(id);
        if (!upd) return o;
        const niceStatus = upd.status === 'DELIVERED' ? 'Delivered' : (upd.status === 'RTO' ? 'RTO' : 'Shipped');
        return {
          ...o,
          courierName: upd.courierPartner || o.courierName,
          trackingNumber: upd.trackingNumber || o.trackingNumber,
          status: niceStatus,
          Status: niceStatus,
        };
      });
      filterAdminBookOrders();
      const extraParts = [];
      if (res.failedCount) extraParts.push(`${res.failedCount} failed`);
      if (parsed.skipped) extraParts.push(`${parsed.skipped} skipped`);
      if (res.truncatedCount) extraParts.push(`${res.truncatedCount} over 200-row limit`);
      const summary = `Updated ${res.updatedCount || 0} order(s)${extraParts.length ? `, ${extraParts.join(', ')}` : ''}.`;
      if (statusEl) statusEl.textContent = summary;
      showToast(`🚚 ${summary}`, extraParts.length ? 'warning' : 'success');
    } else {
      const msg = res?.message || 'Bulk courier tracking update failed.';
      if (statusEl) statusEl.textContent = msg;
      showToast(msg, 'error');
    }
  });
}
window.applyBulkCourierTrackingCsv = applyBulkCourierTrackingCsv;

export function exportMonthlyBookDispatchCsv(monthKey = '') {
  const list = Array.isArray(_adminBookOrdersList) ? _adminBookOrdersList : [];
  if (!list.length) {
    showToast('No book orders loaded to export.', 'warning');
    return;
  }
  const now = new Date();
  const targetMonth = String(monthKey || '').trim() || `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
  const csvText = buildMonthlyBookDispatchReportCsv(list, targetMonth);
  const blob = new Blob([csvText], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `rp_book_dispatch_${targetMonth}.csv`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
  showToast(`Exported ${targetMonth} dispatch & RTO CSV report.`, 'success');
}
window.exportMonthlyBookDispatchCsv = exportMonthlyBookDispatchCsv;

export async function reviewAdminBookRefund(orderId, decision) {
  return rpWithActionLock(`book_refund_rev_${orderId}`, null, async () => {
  const cleanId = String(orderId || '').trim();
  const res = await apiCall('reviewBookRefund', { orderId: cleanId, decision });
  if (res && res.success) {
    _adminBookOrdersList = _adminBookOrdersList.map((o) => {
      if (String(o.orderId || o.OrderID) !== cleanId) return o;
      const nextSt = decision === 'Approved' ? 'Refunded' : (o.status || o.Status);
      return { ...o, refundStatus: decision, RefundStatus: decision, status: nextSt, Status: nextSt };
    });
    filterAdminBookOrders();
    showToast(`Refund request for ${cleanId} marked ${decision}.`, 'success');
  } else {
    showToast(res?.message || 'Could not update refund status.', 'error');
  }
  });
}
window.reviewAdminBookRefund = reviewAdminBookRefund;

export function onAdminBookCouponScopeChange() {
  const scope = String(document.getElementById('admin-book-coupon-scope')?.value || 'ALL').toUpperCase();
  const wrap = document.getElementById('admin-book-coupon-books-wrapper');
  if (wrap) wrap.style.display = scope === 'SPECIFIC' ? 'block' : 'none';
}

export function updateAdminBookCouponValuePlaceholder() {
  const typeEl = document.getElementById('admin-book-coupon-type');
  const valEl = document.getElementById('admin-book-coupon-value');
  const lblEl = document.getElementById('admin-book-coupon-value-label');
  const isPct = String(typeEl?.value || 'FLAT').toUpperCase() === 'PERCENT';
  if (valEl) {
    valEl.placeholder = isPct ? 'e.g. 20 (for 20% off)' : 'e.g. 50 (for ₹50 off)';
    valEl.max = isPct ? '100' : '';
  }
  if (lblEl) {
    lblEl.innerHTML = `Discount Value (${isPct ? '%' : '₹'}) <span class="required-star">*</span>`;
  }
}
window.updateAdminBookCouponValuePlaceholder = updateAdminBookCouponValuePlaceholder;

export function renderAdminBookCouponBooksChecklist(selectedIds = []) {
  const listEl = document.getElementById('admin-book-coupon-books-list');
  if (!listEl) return;
  const selSet = new Set((Array.isArray(selectedIds) ? selectedIds : []).map((x) => String(x || '').trim()));
  if (_adminBooksList.length === 0) {
    listEl.innerHTML = `<span style="font-size:11.5px; color:var(--text-muted);">No books in catalog yet. Add a book first, then select it here.</span>`;
    return;
  }
  listEl.innerHTML = _adminBooksList.map((b) => {
    const checked = selSet.has(b.bookId) ? 'checked' : '';
    return `
      <label style="display:inline-flex; align-items:center; gap:6px; padding:5px 10px; border-radius:8px; background:var(--background); border:1px solid var(--border); font-size:11.5px; font-weight:700; cursor:pointer;">
        <input type="checkbox" class="admin-book-coupon-book-chk" value="${escapeHtml(b.bookId)}" ${checked}>
        <span>${escapeHtml(b.title)}</span>
      </label>`;
  }).join('');
}

export function resetAdminBookCouponForm() {
  const form = document.getElementById('admin-book-coupon-form');
  if (form) form.reset();
  const editEl = document.getElementById('admin-book-coupon-edit-code');
  if (editEl) editEl.value = '';
  const codeEl = document.getElementById('admin-book-coupon-code');
  if (codeEl) codeEl.disabled = false;
  const fmtScopeEl = document.getElementById('admin-book-coupon-format');
  if (fmtScopeEl) fmtScopeEl.value = 'BOTH';
  const btn = document.getElementById('admin-book-coupon-save-btn');
  if (btn) btn.innerHTML = '<i class="fa-solid fa-plus-circle"></i> Save Coupon';
  onAdminBookCouponScopeChange();
  renderAdminBookCouponBooksChecklist([]);
}

export function renderAdminBookCouponsTable() {
  const tbody = document.getElementById('admin-book-coupons-table-body');
  if (!tbody) return;
  if (_adminBookCouponsList.length === 0) {
    tbody.innerHTML = `<tr><td colspan="6" style="text-align:center; padding:16px; color:var(--text-muted);">No book coupons created yet.</td></tr>`;
    return;
  }
  const titleMap = new Map(_adminBooksList.map((b) => [b.bookId, b.title]));
  const analyticsMap = computeCouponUsageAnalytics(_adminBookOrdersList);
  tbody.innerHTML = _adminBookCouponsList.map((c) => {
    const discTxt = c.discountType === 'PERCENT' ? `${c.value}% OFF` : `₹${c.value} OFF`;
    const scopeTxt = c.appliesTo === 'SPECIFIC' && c.targetBookIds.length
      ? c.targetBookIds.map((id) => titleMap.get(id) || id).join(', ')
      : 'All Books in Store';
    const fmtScope = normalizeBookCouponFormatScope(c.formatScope);
    const fmtBadgeTxt = fmtScope === 'PHYSICAL' ? 'Physical Copy Only' : (fmtScope === 'VIRTUAL' ? 'Virtual eBook Only' : 'Physical + Virtual (Both)');
    const fmtBadgeColor = fmtScope === 'PHYSICAL' ? '#d97706' : (fmtScope === 'VIRTUAL' ? '#0d9488' : '#2563eb');
    const stat = analyticsMap[c.code] || { redemptions: c.usedCount || 0, revenueGenerated: 0, totalDiscountGiven: 0 };
    const effectiveRedemptions = Math.max(Number(c.usedCount || 0), stat.redemptions);
    const rulesTxt = [
      c.minAmount > 0 ? `Min ₹${c.minAmount}` : 'No min',
      c.maxUses > 0 ? `Used ${effectiveRedemptions}/${c.maxUses}` : `Used ${effectiveRedemptions}`,
      c.validUntil ? `Exp: ${formatHumanReadableDate(c.validUntil) || c.validUntil}` : 'No expiry'
    ].join(' · ');
    return `
      <tr>
        <td class="mono-num"><strong>${escapeHtml(c.code)}</strong>${c.note ? `<div style="font-size:10.5px;color:var(--text-muted);">${escapeHtml(c.note)}</div>` : ''}</td>
        <td><strong>${escapeHtml(discTxt)}</strong></td>
        <td style="max-width:230px; font-size:11.5px;">
          <div>${escapeHtml(scopeTxt)}</div>
          <span style="display:inline-block; margin-top:2px; font-size:10px; font-weight:800; padding:1px 6px; border-radius:5px; background:${fmtBadgeColor}15; color:${fmtBadgeColor};">${escapeHtml(fmtBadgeTxt)}</span>
        </td>
        <td style="font-size:11px; color:var(--text-muted);">
          <div>${escapeHtml(rulesTxt)}</div>
          <div style="margin-top:3px; font-weight:800; color:#059669;" class="mono-num">Rev: ₹${formatInr(stat?.revenueGenerated)} · Disc: ₹${formatInr(stat?.totalDiscountGiven)}</div>
        </td>
        <td>${c.active ? '<span style="color:#059669; font-weight:800;">Active</span>' : '<span style="color:#dc2626; font-weight:800;">Disabled</span>'}</td>
        <td style="white-space:nowrap;">
          <button type="button" class="btn btn-outline btn-sm" onclick="editAdminBookCoupon('${escapeJsSingleQuoteArg(c.code)}')"><i class="fa-solid fa-pen"></i> Edit</button>
          <button type="button" class="btn btn-danger btn-sm" onclick="deleteAdminBookCoupon('${escapeJsSingleQuoteArg(c.code)}')"><i class="fa-solid fa-trash"></i></button>
        </td>
      </tr>`;
  }).join('');
}

export function editAdminBookCoupon(code) {
  const c = _adminBookCouponsList.find((x) => x.code === String(code || '').trim().toUpperCase());
  if (!c) return;
  const setVal = (id, val) => { const el = document.getElementById(id); if (el) el.value = val; };
  setVal('admin-book-coupon-edit-code', c.code);
  setVal('admin-book-coupon-code', c.code);
  setVal('admin-book-coupon-type', c.discountType);
  setVal('admin-book-coupon-value', String(c.value));
  setVal('admin-book-coupon-scope', c.appliesTo);
  setVal('admin-book-coupon-format', normalizeBookCouponFormatScope(c.formatScope));
  setVal('admin-book-coupon-min', String(c.minAmount || 0));
  setVal('admin-book-coupon-max-uses', String(c.maxUses || 0));
  setVal('admin-book-coupon-expiry', c.validUntil || '');
  setVal('admin-book-coupon-active', c.active ? 'YES' : 'NO');
  setVal('admin-book-coupon-note', c.note || '');
  const codeEl = document.getElementById('admin-book-coupon-code');
  if (codeEl) codeEl.disabled = true;
  const btn = document.getElementById('admin-book-coupon-save-btn');
  if (btn) btn.innerHTML = '<i class="fa-solid fa-floppy-disk"></i> Update Coupon';
  onAdminBookCouponScopeChange();
  renderAdminBookCouponBooksChecklist(c.targetBookIds);
  switchAdminBooksSection('coupons');
  document.getElementById('admin-book-coupon-form')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
}

export async function handleSaveAdminBookCoupon() {
  if (String(portalState.currentUser?.role || portalState.currentUser?.Role || '').toLowerCase().trim() !== 'superadmin') {
    showToast('Only Superadmin can create or edit book coupons.', 'error');
    return;
  }
  return rpWithActionLock('admin_book_coupon_save', 'admin-book-coupon-save-btn', async () => {
  const editCode = String(document.getElementById('admin-book-coupon-edit-code')?.value || '').trim().toUpperCase();
  const code = (editCode || String(document.getElementById('admin-book-coupon-code')?.value || '').trim().toUpperCase()).replace(/[^A-Z0-9_-]/g, '');
  if (!code) return showToast('Valid coupon code is required.', 'error');
  const discountType = String(document.getElementById('admin-book-coupon-type')?.value || 'FLAT').toUpperCase();
  const value = Math.max(0, Number(document.getElementById('admin-book-coupon-value')?.value || 0) || 0);
  if (value <= 0) return showToast('Discount value must be greater than 0.', 'error');
  const scope = String(document.getElementById('admin-book-coupon-scope')?.value || 'ALL').toUpperCase();
  const formatScope = normalizeBookCouponFormatScope(document.getElementById('admin-book-coupon-format')?.value || 'BOTH');
  const checkedBookIds = scope === 'SPECIFIC'
    ? Array.from(document.querySelectorAll('.admin-book-coupon-book-chk:checked')).map((el) => String(el.value || '').trim()).filter(Boolean)
    : [];
  if (scope === 'SPECIFIC' && checkedBookIds.length === 0) {
    return showToast('Please select at least one book for this specific coupon.', 'error');
  }
  const existingItem = _adminBookCouponsList.find((x) => x.code === code);
  const couponObj = normalizeBookCouponRecord({
    code,
    discountType,
    value,
    appliesTo: scope,
    targetBookIds: checkedBookIds,
    formatScope,
    minAmount: Math.max(0, Number(document.getElementById('admin-book-coupon-min')?.value || 0) || 0),
    maxUses: Math.max(0, parseInt(document.getElementById('admin-book-coupon-max-uses')?.value || '0', 10) || 0),
    usedCount: existingItem ? existingItem.usedCount : 0,
    validUntil: String(document.getElementById('admin-book-coupon-expiry')?.value || '').trim(),
    active: String(document.getElementById('admin-book-coupon-active')?.value || 'YES') !== 'NO',
    note: String(document.getElementById('admin-book-coupon-note')?.value || '').trim()
  });

  const nextList = existingItem
    ? _adminBookCouponsList.map((c) => (c.code === code ? couponObj : c))
    : [couponObj, ..._adminBookCouponsList];

  const res = await apiCall('saveBookCoupons', { coupons: nextList });
  if (res && res.success) {
    _adminBookCouponsList = (Array.isArray(res.coupons) ? res.coupons : nextList).map(normalizeBookCouponRecord);
    _bookCouponsCache = _adminBookCouponsList;
    portalState.bookCoupons = _adminBookCouponsList;
    resetAdminBookCouponForm();
    renderAdminBookCouponsTable();
    showToast(res.message || 'Book coupon saved!', 'success');
  } else {
    showToast(res?.message || 'Failed to save book coupon.', 'error');
  }
  });
}

export async function deleteAdminBookCoupon(code) {
  if (String(portalState.currentUser?.role || portalState.currentUser?.Role || '').toLowerCase().trim() !== 'superadmin') {
    showToast('Only Superadmin can delete book coupons.', 'error');
    return;
  }
  const cleanCode = String(code || '').trim().toUpperCase();
  if (!cleanCode) return;
  return rpWithActionLock(`admin_book_coupon_del_${cleanCode}`, null, async () => {
  const nextList = _adminBookCouponsList.filter((c) => c.code !== cleanCode);
  const res = await apiCall('saveBookCoupons', { coupons: nextList });
  if (res && res.success) {
    _adminBookCouponsList = (Array.isArray(res.coupons) ? res.coupons : nextList).map(normalizeBookCouponRecord);
    _bookCouponsCache = _adminBookCouponsList;
    portalState.bookCoupons = _adminBookCouponsList;
    renderAdminBookCouponsTable();
    showToast(`Book coupon "${cleanCode}" deleted.`, 'success');
  } else {
    showToast(res?.message || 'Could not remove coupon.', 'error');
  }
  });
}

export async function renderAdminBooksManager(silentBackground = false) {
  toggleAdminBookFormatFields();
  updateAdminBookCoverPreview();
  onAdminBookCouponScopeChange();
  const totalEl = document.getElementById('admin-books-kpi-total');
  const activeEl = document.getElementById('admin-books-kpi-active');
  const pendingEl = document.getElementById('admin-books-kpi-pending-orders');
  const revEl = document.getElementById('admin-books-kpi-revenue');
  if (!silentBackground && _adminBooksList.length === 0) {
    const kpiSkel = '<span class="rp-skel rp-skel-kpi"></span>';
    [totalEl, activeEl, pendingEl, revEl].forEach((el) => { if (el) el.innerHTML = kpiSkel; });
  }
  if (typeof updateAdminBookCouponValuePlaceholder === 'function') updateAdminBookCouponValuePlaceholder();
  const booksTbody = document.getElementById('admin-books-table-body');
  const ordersTbody = document.getElementById('admin-book-orders-table-body');
  const buildRowSkel = (cols) => Array.from({ length: 3 }).map(() => `<tr><td colspan="${cols}" style="padding:10px 12px;"><div class="rp-skel rp-skel-line"></div></td></tr>`).join('');
  if (booksTbody && _adminBooksList.length === 0) booksTbody.innerHTML = buildRowSkel(6);
  if (ordersTbody && _adminBookOrdersList.length === 0) ordersTbody.innerHTML = buildRowSkel(7);
  switchAdminBooksSection(_adminBooksActiveSection || 'catalog');

  const adminBooksFresh = !silentBackground && _adminBooksLastFetchedAt > 0 && (Date.now() - _adminBooksLastFetchedAt) < 60000;
  if (!adminBooksFresh) {
    if (_inFlightAdminBooksFetch && !silentBackground) {
      try { await _inFlightAdminBooksFetch; } catch (_e) {}
    } else {
      const fetchPromise = (async () => {
        try {
          const [bRes, oRes, cRes] = await Promise.all([
            apiCall('getBooks', { includeInactive: true }, true),
            apiCall('getBookOrders', { scope: 'all' }, true),
            apiCall('getBookCoupons', { includeInactive: true }, true)
          ]);
          const booksOk = Boolean(bRes && bRes.success && Array.isArray(bRes.books));
          const ordersOk = Boolean(oRes && oRes.success && Array.isArray(oRes.orders));
          if (booksOk) {
            _adminBooksList = bRes.books.map(normalizeBookRecord);
            portalState.booksCatalog = _adminBooksList;
          }
          if (ordersOk) {
            _adminBookOrdersList = oRes.orders;
            if (!portalState.adminData || typeof portalState.adminData !== 'object') portalState.adminData = {};
            portalState.adminData.bookOrders = oRes.orders;
            if (typeof oRes.blockedPinPrefixes === 'string') {
              portalState.blockedPinPrefixes = oRes.blockedPinPrefixes;
              try { localStorage.setItem('rp_blocked_pin_prefixes_v1', oRes.blockedPinPrefixes); } catch (_e) {}
            }
          }
          const rawCoupons = (cRes && cRes.success && Array.isArray(cRes.coupons))
            ? cRes.coupons
            : ((bRes && Array.isArray(bRes.bookCoupons)) ? bRes.bookCoupons : null);
          if (Array.isArray(rawCoupons)) {
            _adminBookCouponsList = rawCoupons.map(normalizeBookCouponRecord).filter((c) => c.code);
            _bookCouponsCache = _adminBookCouponsList;
            portalState.bookCoupons = _adminBookCouponsList;
          }
          if (booksOk && ordersOk && Array.isArray(rawCoupons)) {
            _adminBooksLastFetchedAt = Date.now();
          }
        } catch (e) {
          console.warn('Admin books manager load failed:', e);
        } finally {
          if (_inFlightAdminBooksFetch === fetchPromise) _inFlightAdminBooksFetch = null;
        }
      })();
      _inFlightAdminBooksFetch = fetchPromise;
      await fetchPromise;
    }
  }

  const activeCount = _adminBooksList.filter((b) => b.isActive).length;
  const pendingCount = _adminBookOrdersList.filter((o) => String(o.status || o.Status || 'Pending').toLowerCase() === 'pending').length;
  const approvedRev = _adminBookOrdersList
    .filter((o) => ['approved', 'shipped', 'delivered'].includes(String(o.status || o.Status || '').toLowerCase()))
    .reduce((sum, o) => sum + (Number(o.amount ?? o.amountPaid ?? o.Amount ?? o.AmountPaid ?? 0) || 0), 0);
  if (totalEl) totalEl.textContent = String(_adminBooksList.length);
  if (activeEl) activeEl.textContent = String(activeCount);
  if (pendingEl) pendingEl.textContent = String(pendingCount);
  if (revEl) revEl.textContent = `₹${formatInr(approvedRev)}`;

  filterAdminBooksCatalog();
  filterAdminBookOrders();
  renderAdminBookCouponBooksChecklist([]);
  renderAdminBookCouponsTable();
  if (typeof window.__rpSyncAdminEnhancements === 'function') window.__rpSyncAdminEnhancements();
}

export function editAdminBook(bookId) {
  const b = _adminBooksList.find((item) => item.bookId === String(bookId || '').trim());
  if (!b) return;
  const setVal = (id, val) => {
    const el = document.getElementById(id);
    if (el) el.value = val;
  };
  setVal('admin-book-id', b.bookId);
  setVal('admin-book-title', b.title);
  setVal('admin-book-author', b.author);
  setVal('admin-book-category', b.category);
  setVal('admin-book-description', b.description);
  setVal('admin-book-cover-url', b.coverUrl);
  setVal('admin-book-format-type', b.formatType);
  setVal('admin-book-physical-price', String(b.physicalPrice));
  setVal('admin-book-virtual-price', String(b.virtualPrice));
  setVal('admin-book-virtual-url', b.virtualFileUrl);
  setVal('admin-book-virtual-available', b.virtualAvailable ? 'YES' : 'NO');
  setVal('admin-book-virtual-downloadable', b.virtualDownloadable ? 'YES' : 'NO');
  setVal('admin-book-virtual-validity-mode', b.virtualValidityMode || 'LIFETIME');
  setVal('admin-book-virtual-validity-days', b.virtualValidityDays > 0 ? String(b.virtualValidityDays) : '');
  setVal('admin-book-virtual-validity-date', b.virtualValidityDate || '');
  setVal('admin-book-stock-qty', String(b.stockQty));
  setVal('admin-book-weight-grams', b.weightGrams > 0 ? String(b.weightGrams) : '');
  setVal('admin-book-recommended-batch', b.recommendedBatch || '');
  setVal('admin-book-restock-date', b.expectedRestockDate || '');
  setVal('admin-book-is-active', b.isActive ? 'YES' : 'NO');
  toggleAdminBookFormatFields();
  updateAdminBookCoverPreview();
  const btn = document.getElementById('admin-book-save-btn');
  if (btn) btn.innerHTML = '<i class="fa-solid fa-floppy-disk"></i> Update Book';
  if (_adminBooksActiveSection !== 'all' && _adminBooksActiveSection !== 'form') {
    switchAdminBooksSection('form');
  }
  document.getElementById('admin-book-form')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
}

export async function handleSaveAdminBook() {
  return rpWithActionLock('admin_book_save', 'admin-book-save-btn', async () => {
  const isActStr = String(document.getElementById('admin-book-is-active')?.value || 'YES').toUpperCase();
  const virtAvailStr = String(document.getElementById('admin-book-virtual-available')?.value || 'YES').toUpperCase();
  const virtDlStr = String(document.getElementById('admin-book-virtual-downloadable')?.value || 'NO').toUpperCase();
  const rawValMode = String(document.getElementById('admin-book-virtual-validity-mode')?.value || 'LIFETIME').toUpperCase();
  const virtualValidityMode = (rawValMode === 'DAYS' || rawValMode === 'DATE') ? rawValMode : 'LIFETIME';
  const parsedValidityDays = parseInt(String(document.getElementById('admin-book-virtual-validity-days')?.value || '').trim(), 10);
  const virtualValidityDays = virtualValidityMode === 'DAYS'
    ? (Number.isFinite(parsedValidityDays) && parsedValidityDays > 0 ? parsedValidityDays : 0)
    : 0;
  const virtualValidityDate = virtualValidityMode === 'DATE'
    ? String(document.getElementById('admin-book-virtual-validity-date')?.value || '').trim()
    : '';
  const virtUrl = String(document.getElementById('admin-book-virtual-url')?.value || '').trim();
  const bid = String(document.getElementById('admin-book-id')?.value || '').trim();
  const payload = {
    id: bid,
    bookId: bid,
    title: String(document.getElementById('admin-book-title')?.value || '').trim(),
    author: String(document.getElementById('admin-book-author')?.value || '').trim(),
    category: String(document.getElementById('admin-book-category')?.value || '').trim(),
    description: String(document.getElementById('admin-book-description')?.value || '').trim(),
    coverUrl: String(document.getElementById('admin-book-cover-url')?.value || '').trim(),
    formatType: String(document.getElementById('admin-book-format-type')?.value || 'both').toLowerCase(),
    physicalPrice: Number(document.getElementById('admin-book-physical-price')?.value || 0),
    virtualPrice: Number(document.getElementById('admin-book-virtual-price')?.value || 0),
    virtualFileUrl: virtUrl,
    virtualPdfUrl: virtUrl,
    virtualAvailable: virtAvailStr !== 'NO',
    virtualDownloadable: virtDlStr === 'YES',
    virtualValidityMode,
    virtualValidityDays,
    virtualValidityDate,
    stockQty: Number(document.getElementById('admin-book-stock-qty')?.value || 0),
    weightGrams: Math.max(0, Math.min(10000, parseInt(String(document.getElementById('admin-book-weight-grams')?.value || '0'), 10) || 0)),
    recommendedBatch: String(document.getElementById('admin-book-recommended-batch')?.value || '').trim(),
    expectedRestockDate: String(document.getElementById('admin-book-restock-date')?.value || '').trim(),
    isActive: isActStr,
    active: isActStr !== 'NO'
  };

  if (!payload.title) return showToast('Book Title is required.', 'error');
  if ((payload.formatType === 'virtual' || payload.formatType === 'both') && payload.virtualAvailable && !payload.virtualFileUrl) {
    return showToast('Please provide the Virtual eBook PDF URL (or mark Virtual eBook as Unavailable).', 'error');
  }
  if ((payload.formatType === 'virtual' || payload.formatType === 'both') && virtualValidityMode === 'DAYS' && virtualValidityDays <= 0) {
    return showToast('Please enter valid access days (> 0) for the Virtual eBook.', 'error');
  }
  if ((payload.formatType === 'virtual' || payload.formatType === 'both') && virtualValidityMode === 'DATE' && !virtualValidityDate) {
    return showToast('Please select a Valid Till Date for the Virtual eBook.', 'error');
  }

  const res = await apiCall('saveBook', payload);
  if (res && res.success) {
    const savedBook = normalizeBookRecord(res.book || { ...payload, bookId: res.bookId || payload.bookId || ('BK-' + Date.now()) });
    const existingIdx = _adminBooksList.findIndex((b) => b.bookId === savedBook.bookId);
    if (existingIdx >= 0) _adminBooksList[existingIdx] = savedBook;
    else _adminBooksList.unshift(savedBook);
    _bookStoreCatalogCache = _adminBooksList.filter((b) => b.isActive);
    portalState.booksCatalog = _adminBooksList;
    resetAdminBookForm();
    filterAdminBooksCatalog();
    renderAdminBookCouponBooksChecklist([]);
    showToast(res.message || 'Book saved!', 'success');
    renderAdminBooksManager(true);
  } else {
    showToast(res?.message || res?.error || 'Failed to save book.', 'error');
  }
  });
}

export async function deleteAdminBook(bookId) {
  if (!bookId) return;
  if (String(portalState.currentUser?.role || portalState.currentUser?.Role || '').toLowerCase().trim() !== 'superadmin') {
    showToast('Forbidden: Only Superadmin can delete books.', 'error');
    return;
  }
  return rpWithActionLock(`admin_book_del_${bookId}`, null, async () => {
  const res = await apiCall('deleteBook', { bookId, id: bookId });
  if (res && res.success) {
    _adminBooksList = _adminBooksList.filter((b) => b.bookId !== String(bookId).trim());
    _bookStoreCatalogCache = _adminBooksList.filter((b) => b.isActive);
    portalState.booksCatalog = _adminBooksList;
    filterAdminBooksCatalog();
    showToast('Book deleted from store.', 'success');
    renderAdminBooksManager(true);
  } else {
    showToast(res?.message || res?.error || 'Could not delete book.', 'error');
  }
  });
}

export async function updateAdminBookOrderStatus(orderId, status) {
  if (!orderId || !status) return;
  return rpWithActionLock(`admin_book_order_${orderId}`, null, async () => {
  const res = await apiCall('updateBookOrderStatus', { orderId, status });
  if (res && res.success) {
    _adminBookOrdersList = _adminBookOrdersList.map((o) =>
      String(o.orderId || o.OrderID) === String(orderId) ? { ...o, status, Status: status } : o
    );
    filterAdminBookOrders();
    showToast(`Order ${orderId} marked ${status}.`, 'success');
    renderAdminBooksManager(true);
  } else {
    showToast(res?.message || res?.error || 'Could not update order.', 'error');
  }
  });
}

export async function preloadAdminBooksDataIdle() {
  const role = String(portalState.currentUser?.role || portalState.currentUser?.Role || '').toLowerCase().trim();
  if (role !== 'admin' && role !== 'superadmin') return;
  if (_inFlightAdminBooksFetch || (_adminBooksLastFetchedAt > 0 && (Date.now() - _adminBooksLastFetchedAt) < 120000)) {
    return;
  }
  const fetchPromise = (async () => {
    try {
      const [bRes, oRes, cRes] = await Promise.all([
        apiCall('getBooks', { includeInactive: true }, true),
        apiCall('getBookOrders', { scope: 'all' }, true),
        apiCall('getBookCoupons', { includeInactive: true }, true)
      ]);
      if (bRes && bRes.success && Array.isArray(bRes.books)) {
        _adminBooksList = bRes.books.map(normalizeBookRecord);
        portalState.booksCatalog = _adminBooksList;
        _adminBooksLastFetchedAt = Date.now();
      }
      if (oRes && oRes.success && Array.isArray(oRes.orders)) {
        _adminBookOrdersList = oRes.orders;
      }
      const rawCoupons = (cRes && cRes.success && Array.isArray(cRes.coupons))
        ? cRes.coupons
        : ((bRes && Array.isArray(bRes.bookCoupons)) ? bRes.bookCoupons : null);
      if (Array.isArray(rawCoupons)) {
        _adminBookCouponsList = rawCoupons.map(normalizeBookCouponRecord).filter((c) => c.code);
        _bookCouponsCache = _adminBookCouponsList;
        portalState.bookCoupons = _adminBookCouponsList;
      }
    } catch (_e) {
    } finally {
      if (_inFlightAdminBooksFetch === fetchPromise) _inFlightAdminBooksFetch = null;
    }
  })();
  _inFlightAdminBooksFetch = fetchPromise;
  return fetchPromise;
}
if (typeof window !== 'undefined') {
  window.preloadAdminBooksDataIdle = preloadAdminBooksDataIdle;
  window.toggleBookRestockAlert = (bookId) => {
    const res = toggleBookRestockWatchId(bookId);
    if (res.watching && portalState.currentUser) {
      const book = (_bookStoreCatalogCache || []).find((b) => String(b.bookId || '').trim() === String(bookId || '').trim());
      apiCall('requestBookRestockNotify', { bookId: String(bookId || '').trim(), bookTitle: book?.title || '' }, true).catch(() => {});
    }
    if (typeof showToast === 'function') {
      showToast(res.watching ? 'Restock alert saved — we will notify you when this book is back in stock.' : 'Restock alert removed.');
    }
    renderBookStoreGrid();
  };
  window.openBookFormatCompareModal = (bookId) => {
    const id = String(bookId || '').trim();
    const book = (_bookStoreCatalogCache || portalState.booksCatalog || []).find((x) => String(x.bookId || '').trim() === id);
    if (!book) {
      if (typeof showToast === 'function') showToast('Book details not found.');
      return;
    }
    const opts = buildBookFormatComparison(book);
    if (!opts.length) return;
    let modal = document.getElementById('rp-book-format-compare-modal');
    if (modal) modal.remove();
    modal = document.createElement('div');
    modal.id = 'rp-book-format-compare-modal';
    modal.className = 'modal-overlay';
    modal.style.cssText = 'position:fixed; inset:0; z-index:10025; display:flex; align-items:center; justify-content:center; padding:16px; background:rgba(15,23,42,0.6);';
    modal.addEventListener('click', (e) => { if (e.target === modal) modal.remove(); });
    modal.innerHTML = `<div class="card" style="width:100%; max-width:680px; padding:18px 20px; border-radius:14px;">
      <div style="display:flex; justify-content:space-between; align-items:flex-start; gap:10px; margin-bottom:12px;">
        <div>
          <h3 style="margin:0; font-size:16px; color:var(--secondary);"><i class="fa-solid fa-scale-balanced" style="color:var(--primary);"></i> Compare Formats</h3>
          <div style="font-size:12px; color:var(--text-muted); margin-top:2px;">${escapeHtml(book.title || 'Book')}</div>
        </div>
        <button type="button" id="rp-book-compare-close-btn" class="btn btn-secondary btn-sm"><i class="fa-solid fa-xmark"></i> Close</button>
      </div>
      <div style="display:grid; grid-template-columns:repeat(auto-fit, minmax(180px, 1fr)); gap:10px;">
        ${opts.map((opt) => {
          const isCombo = opt.format === 'combo';
          return `<div style="border:${isCombo ? '2px solid #0d9488' : '1px solid var(--border)'}; background:${isCombo ? 'rgba(13,148,136,0.06)' : 'var(--background)'}; border-radius:12px; padding:12px; display:flex; flex-direction:column; gap:6px;">
            <div style="font-size:12.5px; font-weight:800; color:var(--secondary);">${escapeHtml(opt.label)}</div>
            <div class="mono-num" style="font-size:20px; font-weight:900; color:${isCombo ? '#0f766e' : 'var(--primary)'};">₹${formatInr(opt.price)}</div>
            ${opt.savings > 0 ? `<div style="font-size:11px; font-weight:800; color:#059669;">Save ₹${formatInr(opt.savings)} (15% off)</div>` : ''}
            <div style="font-size:11px; color:var(--text-muted); margin-bottom:6px;">${escapeHtml(opt.note)}</div>
            <button type="button" data-compare-format="${escapeHtml(opt.format)}" class="btn ${isCombo ? 'btn-success' : 'btn-primary'} btn-sm" style="margin-top:auto;" ${opt.available ? '' : 'disabled'}>
              ${opt.available ? 'Select & Checkout' : 'Unavailable'}
            </button>
          </div>`;
        }).join('')}
      </div>
    </div>`;
    modal.querySelector('#rp-book-compare-close-btn')?.addEventListener('click', () => modal.remove());
    modal.querySelectorAll('[data-compare-format]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const fmt = btn.getAttribute('data-compare-format') || '';
        modal.remove();
        openBookCheckoutModal(id, fmt);
      });
    });
    document.body.appendChild(modal);
  };

  // Multi-Book Cart (localStorage + Combined Single-UTR Checkout -> submitBookCartOrder)
  const BOOK_CART_STORAGE_KEY = 'rp_book_cart_v1';
  const loadBookCart = () => {
    try {
      const parsed = JSON.parse(window.localStorage.getItem(BOOK_CART_STORAGE_KEY) || '[]');
      return Array.isArray(parsed) ? parsed.filter((x) => x && x.bookId) : [];
    } catch { return []; }
  };
  const saveBookCart = (items) => {
    try { window.localStorage.setItem(BOOK_CART_STORAGE_KEY, JSON.stringify(items.slice(0, 10))); } catch {}
    if (typeof window.syncBookCartBadge === 'function') window.syncBookCartBadge();
  };
  const calcBookUnitPrice = (book, fmt) => {
    const pp = Math.max(0, Number(book.physicalPrice || 0) || 0);
    const vp = Math.max(0, Number(book.virtualPrice || 0) || 0);
    if (fmt === 'physical') return pp;
    if (fmt === 'virtual') return vp;
    const sub = Math.round((pp + vp) * 100) / 100;
    const disc = (pp > 0 && vp > 0) ? Math.round(sub * 0.15 * 100) / 100 : 0;
    return Math.max(0, Math.round((sub - disc) * 100) / 100);
  };

  window.syncBookCartBadge = () => {
    const items = loadBookCart();
    const count = items.reduce((s, it) => s + Math.max(1, Number(it.qty || 1)), 0);
    const heroRight = document.querySelector('#view-books .rp-books-hero .rp-books-hero-right');
    if (heroRight) {
      let btn = document.getElementById('rp-books-cart-btn');
      if (!btn) {
        btn = document.createElement('button');
        btn.id = 'rp-books-cart-btn';
        btn.type = 'button';
        btn.className = 'btn btn-secondary btn-sm rp-public-track-btn';
        btn.addEventListener('click', () => window.openBookCartModal && window.openBookCartModal());
        heroRight.insertBefore(btn, heroRight.firstChild);
      }
      btn.innerHTML = `<i class="fa-solid fa-bag-shopping" aria-hidden="true"></i> Cart (${count})`;
    }
    // Restore persisted Book Store filters once per render cycle
    const catSel = document.getElementById('books-category-filter');
    const sortSel = document.getElementById('books-sort-select');
    if (catSel && !catSel.dataset.rpPrefBound) {
      catSel.dataset.rpPrefBound = '1';
      const savedCat = loadTabFilterPref('books', 'category', 'all');
      if (savedCat && Array.from(catSel.options).some((o) => o.value === savedCat)) catSel.value = savedCat;
      catSel.addEventListener('change', () => saveTabFilterPref('books', 'category', catSel.value));
    }
    if (sortSel && !sortSel.dataset.rpPrefBound) {
      sortSel.dataset.rpPrefBound = '1';
      const savedSort = loadTabFilterPref('books', 'sort', 'recommended');
      if (savedSort && Array.from(sortSel.options).some((o) => o.value === savedSort)) sortSel.value = savedSort;
      sortSel.addEventListener('change', () => saveTabFilterPref('books', 'sort', sortSel.value));
    }
  };

  window.addBookToCart = (bookId) => {
    const id = String(bookId || '').trim();
    const book = (_bookStoreCatalogCache || portalState.booksCatalog || []).find((x) => String(x.bookId || '').trim() === id);
    if (!book) return showToast('Book not found in catalog.', 'warning');
    const hasPhys = book.formatType !== 'virtual' && Number(book.stockQty || 0) > 0;
    const hasVirt = book.formatType !== 'physical' && book.virtualAvailable !== false;
    const defaultFmt = (hasPhys && hasVirt && book.formatType === 'both') ? 'combo' : (hasPhys ? 'physical' : (hasVirt ? 'virtual' : ''));
    if (!defaultFmt) return showToast('No format available to add right now.', 'warning');
    const cart = loadBookCart();
    const existing = cart.find((x) => x.bookId === id && x.formatType === defaultFmt);
    if (existing) existing.qty = Math.min(10, Number(existing.qty || 1) + 1);
    else cart.push({ bookId: id, title: book.title, formatType: defaultFmt, unitPriceInr: calcBookUnitPrice(book, defaultFmt), qty: 1 });
    saveBookCart(cart);
    showToast(`Added "${book.title}" to cart!`, 'success');
  };

  window.addBookBundleToCart = (presetId) => {
    const presets = buildBookBundlePresets(_bookStoreCatalogCache || portalState.booksCatalog || []);
    const match = presets.find((p) => p.id === presetId);
    if (!match || !match.items.length) return showToast('Bundle preset is no longer available.', 'warning');
    const cart = loadBookCart();
    for (const pit of match.items) {
      const existing = cart.find((x) => x.bookId === pit.bookId && x.formatType === pit.formatType);
      if (existing) existing.qty = Math.min(10, Number(existing.qty || 1) + 1);
      else cart.push({ bookId: pit.bookId, title: pit.title, formatType: pit.formatType, unitPriceInr: pit.unitPriceInr, qty: 1 });
    }
    saveBookCart(cart);
    showToast(`Added "${match.label}" to your combined cart!`, 'success');
    if (typeof window.openBookCartModal === 'function') window.openBookCartModal();
  };

  window.openBookCartModal = () => {
    document.getElementById('rp-book-cart-modal')?.remove();
    const modal = document.createElement('div');
    modal.id = 'rp-book-cart-modal';
    modal.className = 'rp-re-modal-backdrop';
    modal.setAttribute('role', 'dialog');
    modal.setAttribute('aria-modal', 'true');
    modal.setAttribute('aria-label', 'Multi-Book Cart Checkout');
    let detachTrap = null;
    let appliedCartCoupon = '';
    let appliedCartDiscount = 0;
    let couponStatusMsg = '';
    let couponStatusGood = false;
    let draftAddr = '';
    let draftCity = '';
    let draftPin = '';
    let draftUtr = '';
    let draftCoupon = '';
    const captureDrafts = () => {
      const a = modal.querySelector('#rp-cart-addr');
      const c = modal.querySelector('#rp-cart-city');
      const p = modal.querySelector('#rp-cart-pin');
      const u = modal.querySelector('#rp-cart-utr');
      const cp = modal.querySelector('#rp-cart-coupon');
      if (a) draftAddr = a.value;
      if (c) draftCity = c.value;
      if (p) draftPin = p.value;
      if (u) draftUtr = u.value;
      if (cp) draftCoupon = cp.value;
    };
    const closeCart = () => {
      document.removeEventListener('keydown', onCartEsc);
      if (typeof detachTrap === 'function') detachTrap();
      modal.remove();
    };
    const onCartEsc = (e) => { if (e.key === 'Escape') closeCart(); };
    document.addEventListener('keydown', onCartEsc);
    modal.addEventListener('click', (e) => { if (e.target === modal) closeCart(); });

    const getBookFormatsForCart = (bookId, curFmt) => {
      const live = (_bookStoreCatalogCache || portalState.booksCatalog || []).find((x) => String(x.bookId || '').trim() === String(bookId || '').trim());
      if (!live) return [{ key: curFmt || 'physical', label: curFmt || 'physical' }];
      const opts = [];
      if (live.formatType !== 'virtual' && Number(live.stockQty || 0) > 0) {
        opts.push({ key: 'physical', label: `Physical · ₹${formatInr(calcBookUnitPrice(live, 'physical'))}` });
      }
      if (live.formatType !== 'physical' && live.virtualAvailable !== false) {
        opts.push({ key: 'virtual', label: `eBook · ₹${formatInr(calcBookUnitPrice(live, 'virtual'))}` });
      }
      if (live.formatType === 'both' && Number(live.stockQty || 0) > 0 && live.virtualAvailable !== false) {
        opts.push({ key: 'combo', label: `Combo · ₹${formatInr(calcBookUnitPrice(live, 'combo'))}` });
      }
      if (!opts.length) opts.push({ key: curFmt || 'physical', label: curFmt || 'physical' });
      return opts;
    };

    const renderBody = () => {
      const items = loadBookCart();
      const summary = computeMultiBookCartSummary(items);
      const effectiveDiscount = Math.min(summary.subtotalInr, appliedCartDiscount);
      const payableAfterCoupon = Math.max(0, Math.round((summary.totalPayableInr - effectiveDiscount) * 100) / 100);
      const feeCfg = typeof getResolvedFeeConfig === 'function' ? getResolvedFeeConfig() : {};
      const upiId = String(feeCfg?.upiId || feeCfg?.UPI_ID || '').trim();
      const upiUri = upiId && payableAfterCoupon > 0
        ? buildUpiPaymentUri({ upiId, amountInr: payableAfterCoupon, note: summary.orderNote })
        : '';
      const needsShip = summary.physicalParcelCount > 0;
      modal.innerHTML = `<div class="rp-re-modal-card rp-halfpage-modal-card">
        <div class="rp-re-modal-head">
          <div><span class="rp-re-modal-kicker">Single Parcel · Single UTR</span><h3>Multi-Book Cart (${summary.itemCount})</h3></div>
          <button type="button" class="rp-re-modal-close" aria-label="Close cart">&times;</button>
        </div>
        <div class="rp-halfpage-sheet">
          ${items.length === 0 ? `<p class="rp-re-modal-note">Your cart is empty. Tap the <strong>+</strong> cart icon on any book card to combine multiple titles into one order.</p>` : `
            <div class="rp-cart-list">
              ${items.map((it, idx) => {
                const fmtOpts = getBookFormatsForCart(it.bookId, it.formatType);
                return `<div class="rp-cart-row">
                  <div style="min-width:0; flex:1;">
                    <strong>${escapeHtml(it.title)}</strong>
                    <div style="display:flex; align-items:center; gap:8px; flex-wrap:wrap; margin-top:4px; font-size:11px; color:var(--text-muted);">
                      <select class="form-control rp-cart-fmt-select" data-cart-fmt="${idx}" aria-label="Format for ${escapeHtml(it.title)}">
                        ${fmtOpts.map((fo) => `<option value="${escapeHtml(fo.key)}" ${fo.key === it.formatType ? 'selected' : ''}>${escapeHtml(fo.label)}</option>`).join('')}
                      </select>
                      <span class="mono-num">₹${formatInr(it.unitPriceInr)} each</span>
                    </div>
                  </div>
                  <div class="rp-cart-qty-wrap">
                    <button type="button" class="btn btn-secondary btn-sm" data-cart-dec="${idx}" aria-label="Decrease quantity">-</button>
                    <span class="mono-num">${it.qty}</span>
                    <button type="button" class="btn btn-secondary btn-sm" data-cart-inc="${idx}" aria-label="Increase quantity">+</button>
                    <button type="button" class="btn btn-outline btn-sm" data-cart-rm="${idx}" aria-label="Remove item">&times;</button>
                  </div>
                </div>`;
              }).join('')}
            </div>
            <div class="rp-cart-coupon-row">
              <input id="rp-cart-coupon" class="form-control" placeholder="Coupon code (optional)" value="${escapeHtml(draftCoupon || appliedCartCoupon)}" autocomplete="off" />
              <button type="button" class="btn btn-secondary btn-sm" id="rp-cart-apply-coupon">Apply</button>
            </div>
            ${couponStatusMsg ? `<div class="rp-inline-ops-hint ${couponStatusGood ? 'is-good' : 'is-bad'}" style="margin-bottom:6px;">${escapeHtml(couponStatusMsg)}</div>` : ''}
            <div class="rp-cart-summary mono-num">
              <div>Subtotal: <strong>₹${formatInr(summary.subtotalInr)}</strong>${effectiveDiscount > 0 ? ` · Coupon (${escapeHtml(appliedCartCoupon)}): <strong style="color:#059669;">-₹${formatInr(effectiveDiscount)}</strong>` : ''} · Shipping: <strong>₹${formatInr(summary.shippingFeeInr)}</strong> · Total: <strong>₹${formatInr(payableAfterCoupon)}</strong></div>
              ${summary.combinedSavingsHint ? `<div style="font-size:11px; color:#059669; margin-top:3px;">${escapeHtml(summary.combinedSavingsHint)}</div>` : ''}
            </div>
            ${needsShip ? `<div class="rp-cart-ship-grid">
              <input id="rp-cart-addr" class="form-control" placeholder="Full delivery address (house, road, landmark)" value="${escapeHtml(draftAddr)}" />
              <input id="rp-cart-city" class="form-control" placeholder="City / District" value="${escapeHtml(draftCity)}" />
              <input id="rp-cart-pin" class="form-control" maxlength="6" inputmode="numeric" placeholder="6-digit PIN code" value="${escapeHtml(draftPin)}" />
              <div id="rp-cart-pin-eta" class="rp-inline-ops-hint"></div>
            </div>` : ''}
            ${payableAfterCoupon > 0 ? `<div class="rp-cart-pay-row">
              <input id="rp-cart-utr" class="form-control" placeholder="12-digit UPI UTR / Payment Ref" value="${escapeHtml(draftUtr)}" />
              ${upiUri ? `<a href="${escapeHtml(upiUri)}" class="btn btn-secondary btn-sm">Pay in UPI App</a>` : ''}
            </div>` : ''}
          `}
        </div>
        ${items.length > 0 ? `<div class="rp-re-modal-foot">
          <button type="button" class="btn btn-secondary btn-sm" id="rp-cart-clear">Clear Cart</button>
          <button type="button" class="btn btn-primary btn-sm" id="rp-cart-submit">Place Combined Order (₹${formatInr(payableAfterCoupon)})</button>
        </div>` : ''}
      </div>`;
      modal.querySelector('.rp-re-modal-close')?.addEventListener('click', closeCart);
      modal.querySelectorAll('[data-cart-fmt]').forEach((sel) => sel.addEventListener('change', () => {
        captureDrafts();
        const list = loadBookCart();
        const i = Number(sel.getAttribute('data-cart-fmt'));
        const nextFmt = String(sel.value || '').toLowerCase().trim();
        if (list[i] && (nextFmt === 'physical' || nextFmt === 'virtual' || nextFmt === 'combo')) {
          const live = (_bookStoreCatalogCache || portalState.booksCatalog || []).find((x) => String(x.bookId || '').trim() === String(list[i].bookId || '').trim());
          list[i].formatType = nextFmt;
          if (live) list[i].unitPriceInr = calcBookUnitPrice(live, nextFmt);
          appliedCartCoupon = '';
          appliedCartDiscount = 0;
          couponStatusMsg = '';
          saveBookCart(list);
          renderBody();
        }
      }));
      modal.querySelectorAll('[data-cart-dec]').forEach((b) => b.addEventListener('click', () => {
        captureDrafts();
        const list = loadBookCart(); const i = Number(b.getAttribute('data-cart-dec'));
        if (list[i]) { list[i].qty = Math.max(1, (list[i].qty || 1) - 1); appliedCartDiscount = 0; appliedCartCoupon = ''; couponStatusMsg = ''; saveBookCart(list); renderBody(); }
      }));
      modal.querySelectorAll('[data-cart-inc]').forEach((b) => b.addEventListener('click', () => {
        captureDrafts();
        const list = loadBookCart(); const i = Number(b.getAttribute('data-cart-inc'));
        if (list[i]) { list[i].qty = Math.min(10, (list[i].qty || 1) + 1); appliedCartDiscount = 0; appliedCartCoupon = ''; couponStatusMsg = ''; saveBookCart(list); renderBody(); }
      }));
      modal.querySelectorAll('[data-cart-rm]').forEach((b) => b.addEventListener('click', () => {
        captureDrafts();
        const list = loadBookCart(); list.splice(Number(b.getAttribute('data-cart-rm')), 1); appliedCartDiscount = 0; appliedCartCoupon = ''; couponStatusMsg = ''; saveBookCart(list); renderBody();
      }));
      modal.querySelector('#rp-cart-clear')?.addEventListener('click', () => {
        appliedCartCoupon = ''; appliedCartDiscount = 0; couponStatusMsg = ''; draftCoupon = '';
        saveBookCart([]); renderBody();
      });
      modal.querySelector('#rp-cart-apply-coupon')?.addEventListener('click', async () => {
        captureDrafts();
        const code = String(draftCoupon || '').trim().toUpperCase();
        if (!code) {
          appliedCartCoupon = ''; appliedCartDiscount = 0; couponStatusMsg = 'Enter a coupon code first.'; couponStatusGood = false; renderBody(); return;
        }
        const latestItems = loadBookCart();
        const latestSummary = computeMultiBookCartSummary(latestItems);
        const combinedFmt = (latestSummary.physicalParcelCount > 0 && latestItems.some((x) => x.formatType !== 'physical'))
          ? 'combo'
          : (latestSummary.physicalParcelCount > 0 ? 'physical' : 'virtual');
        const knownCoupon = (_bookCouponsCache || []).find((c) => String(c.code || '').toUpperCase().trim() === code) || null;
        let couponProbeBook = latestItems.length === 1 ? latestItems[0].bookId : 'CART';
        let couponBaseAmt = latestSummary.subtotalInr;
        let couponEvalFmt = combinedFmt;
        if (knownCoupon) {
          const scopeCheck = computeEligibleCartCouponSubtotal(latestItems, knownCoupon);
          const needsFilter = knownCoupon.appliesTo === 'SPECIFIC' || knownCoupon.formatScope === 'PHYSICAL' || knownCoupon.formatScope === 'VIRTUAL';
          if (needsFilter) {
            if (scopeCheck.matchedCount === 0) {
              appliedCartCoupon = '';
              appliedCartDiscount = 0;
              couponStatusMsg = `Coupon "${code}" does not match any ${knownCoupon.formatScope === 'PHYSICAL' ? 'Physical Copy' : (knownCoupon.formatScope === 'VIRTUAL' ? 'Virtual eBook' : 'eligible')} item in your cart.`;
              couponStatusGood = false;
              renderBody();
              return;
            }
            couponBaseAmt = scopeCheck.eligibleSubtotal;
            if (scopeCheck.matchedBookId) couponProbeBook = scopeCheck.matchedBookId;
            if (knownCoupon.formatScope === 'PHYSICAL' || knownCoupon.formatScope === 'VIRTUAL') {
              couponEvalFmt = knownCoupon.formatScope.toLowerCase();
            }
          }
        }
        const res = await apiCall('validateBookCoupon', {
          couponCode: code,
          bookId: couponProbeBook,
          baseAmount: couponBaseAmt,
          formatType: couponEvalFmt,
        }, true);
        if (res && res.valid) {
          appliedCartCoupon = res.code || code;
          appliedCartDiscount = Math.max(0, Number(res.discountAmount || 0) || 0);
          couponStatusMsg = res.message || `Coupon ${appliedCartCoupon} applied!`;
          couponStatusGood = true;
        } else {
          appliedCartCoupon = '';
          appliedCartDiscount = 0;
          couponStatusMsg = (res && res.message) || 'Coupon could not be applied to this cart.';
          couponStatusGood = false;
        }
        renderBody();
      });
      const pinInp = modal.querySelector('#rp-cart-pin');
      const etaEl = modal.querySelector('#rp-cart-pin-eta');
      if (pinInp && etaEl) {
        const updateEta = () => {
          const eta = estimateDispatchEtaByPincode(pinInp.value);
          const cartWeightG = loadBookCart().reduce((sum, ci) => {
            if (String(ci.formatType || '').toLowerCase() === 'virtual') return sum;
            const bm = _bookStoreCatalogCache.find((b) => String(b.bookId) === String(ci.bookId));
            return sum + (Math.max(100, Number(bm?.weightGrams || 350) || 350) * (Number(ci.qty || 1) || 1));
          }, 0);
          const slab = computeShippingSlabByPincode(pinInp.value, cartWeightG || 350);
          const pinMeta = lookupCityStateByPincode(pinInp.value);
          const cityInp = modal.querySelector('#rp-cart-city');
          if (cityInp && !cityInp.value.trim() && pinMeta.found) {
            cityInp.value = [pinMeta.city, pinMeta.state].filter(Boolean).join(', ');
          }
          etaEl.textContent = pinInp.value.trim().length >= 6
            ? `${slab.zoneLabel}${pinMeta.found ? ` · ${[pinMeta.city, pinMeta.state].filter(Boolean).join(', ')}` : ''}: ${slab.etaDaysLabel} · Est. post ${slab.weightGrams}g ₹${slab.shippingFeeInr}`
            : '';
          etaEl.className = eta.valid ? 'rp-inline-ops-hint is-good' : 'rp-inline-ops-hint is-bad';
        };
        pinInp.addEventListener('input', updateEta);
        if (pinInp.value.trim().length >= 6) updateEta();
      }
      modal.querySelector('#rp-cart-submit')?.addEventListener('click', async () => {
        captureDrafts();
        const latest = loadBookCart();
        const utrCheck = normalizeAndValidateUtr(draftUtr);
        if (!utrCheck.valid) {
          showToast(utrCheck.message || 'Please enter a valid UPI / UTR reference.', 'warning');
          return;
        }
        const couponToSend = String(appliedCartCoupon || draftCoupon || '').trim().toUpperCase();
        const payload = {
          items: latest.map((x) => ({ bookId: x.bookId, formatType: x.formatType, qty: x.qty })),
          couponCode: couponToSend || undefined,
          shippingAddress: String(draftAddr || '').trim(),
          city: String(draftCity || '').trim(),
          pincode: String(draftPin || '').trim(),
          paymentRef: utrCheck.normalized,
        };
        const res = await apiCall('submitBookCartOrder', payload);
        if (res && res.success) {
          saveBookCart([]);
          closeCart();
          showToast(res.message || 'Combined cart order submitted!', 'success');
          if (typeof loadAndRenderBookStore === 'function') loadAndRenderBookStore(true);
        } else {
          showToast((res && res.message) || 'Could not submit cart order.', 'error');
        }
      });
    };

    renderBody();
    document.body.appendChild(modal);
    detachTrap = attachModalFocusTrap(modal);
  };

  window.cancelMyPendingBookOrderModal = (orderId) => {
    const oid = String(orderId || '').trim();
    if (!oid) return;
    document.getElementById('rp-cancel-order-modal')?.remove();
    const modal = document.createElement('div');
    modal.id = 'rp-cancel-order-modal';
    modal.className = 'rp-re-modal-backdrop';
    modal.setAttribute('role', 'dialog');
    modal.setAttribute('aria-modal', 'true');
    modal.setAttribute('aria-label', 'Cancel Pending Book Order');
    modal.innerHTML = `
      <div class="rp-re-modal-card rp-re-modal-card--sm card-3d-studio">
        <div class="rp-re-modal-head">
          <div><span class="rp-re-modal-kicker">Self-Service Cancellation</span><h3>Cancel Pending Order</h3></div>
          <button type="button" class="rp-re-modal-close" aria-label="Close cancel dialog">&times;</button>
        </div>
        <p class="rp-re-modal-note">Cancel order <strong class="mono-num">${escapeHtml(oid)}</strong> before UPI approval and packing? This cannot be undone.</p>
        <label class="rp-ops-label" for="rp-cancel-ord-reason">Reason (optional)</label>
        <input id="rp-cancel-ord-reason" class="form-control" maxlength="140" placeholder="e.g. Ordered wrong format / updating address" />
        <div class="rp-re-modal-foot" style="margin-top:12px;">
          <button type="button" class="btn btn-secondary btn-sm" id="rp-cancel-ord-keep">Keep Order</button>
          <button type="button" class="btn btn-primary btn-sm" style="background:#dc2626; border-color:#dc2626;" id="rp-cancel-ord-confirm">Cancel Order</button>
        </div>
      </div>
    `;
    let detachTrap = null;
    const closeM = () => {
      document.removeEventListener('keydown', onEsc);
      if (typeof detachTrap === 'function') detachTrap();
      modal.remove();
    };
    const onEsc = (e) => { if (e.key === 'Escape') closeM(); };
    document.addEventListener('keydown', onEsc);
    modal.querySelector('.rp-re-modal-close')?.addEventListener('click', closeM);
    modal.querySelector('#rp-cancel-ord-keep')?.addEventListener('click', closeM);
    modal.addEventListener('click', (e) => { if (e.target === modal) closeM(); });
    modal.querySelector('#rp-cancel-ord-confirm')?.addEventListener('click', async () => {
      const btn = modal.querySelector('#rp-cancel-ord-confirm');
      const reason = String(modal.querySelector('#rp-cancel-ord-reason')?.value || '').trim();
      if (btn) btn.disabled = true;
      const res = await apiCall('cancelMyPendingBookOrder', { orderId: oid, reason });
      if (res && res.success) {
        closeM();
        showToast(res.message || `Order ${oid} cancelled.`, 'success');
        if (typeof loadAndRenderBookStore === 'function') loadAndRenderBookStore(true);
      } else {
        if (btn) btn.disabled = false;
        showToast((res && res.message) || 'Could not cancel order.', 'error');
      }
    });
    document.body.appendChild(modal);
    detachTrap = attachModalFocusTrap(modal);
  };
}
