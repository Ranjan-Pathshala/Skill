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
  buildQrCodeImgSrc
} from './feesAndBilling.js';
import {
  computeComboBundleDiscount,
  computeCouponUsageAnalytics,
  computeGstInvoiceBreakdown,
  findLowStockBooks,
  normalizeUniversalSourceUrl
} from '../utils/enterpriseHelpers.ts';
import { buildProtectedMediaProxyUrl } from '../utils/mediaProxy.ts';
import { ensurePdfLib } from '../utils/lazyScripts.ts';
import { stampTopWatermarkOnPdfBytes } from '../utils/pdfWatermark.ts';
import { registerCardBoundaryRetryHandler, renderCardBoundaryHtml, renderSectionBoundary } from '../utils/cardErrorBoundary.ts';

const BOOK_WISHLIST_STORAGE_KEY = 'rp_book_wishlist_v1';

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
  const wishlistSet = readBookWishlistSet();
  const unlockedCount = _bookStoreCatalogCache.filter((b) => !!getApprovedVirtualOrderForBook(b.bookId)).length;
  const kpiTotal = document.getElementById('books-kpi-total');
  const kpiUnlocked = document.getElementById('books-kpi-unlocked');
  const kpiSaved = document.getElementById('books-kpi-saved');
  if (kpiTotal) kpiTotal.textContent = String(_bookStoreCatalogCache.length);
  if (kpiUnlocked) kpiUnlocked.textContent = String(unlockedCount);
  if (kpiSaved) kpiSaved.textContent = String(wishlistSet.size);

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
  const kpiSaved = document.getElementById('books-kpi-saved');
  if (kpiSaved) kpiSaved.textContent = String(wishlistSet.size);
  const kpiTotal = document.getElementById('books-kpi-total');
  if (kpiTotal) kpiTotal.textContent = String(_bookStoreCatalogCache.length);
  const kpiUnlocked = document.getElementById('books-kpi-unlocked');
  if (kpiUnlocked) kpiUnlocked.textContent = String(_bookStoreCatalogCache.filter((b) => !!getApprovedVirtualOrderForBook(b.bookId)).length);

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

  if (sortMode === 'price-asc') {
    filtered.sort((a, b) => getBookSortEffectivePrice(a) - getBookSortEffectivePrice(b));
  } else if (sortMode === 'price-desc') {
    filtered.sort((a, b) => getBookSortEffectivePrice(b) - getBookSortEffectivePrice(a));
  } else if (sortMode === 'title-asc') {
    filtered.sort((a, b) => String(a.title || '').localeCompare(String(b.title || '')));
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
    const comboSavingsPct = (b.formatType === 'both' && canBuyPhysical && canBuyVirtual && b.physicalPrice > 0 && b.virtualPrice > 0)
      ? 15
      : 0;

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
        <h3 class="rp-book-title">${escapeHtml(b.title)}</h3>
        <div class="rp-book-author">By ${escapeHtml(b.author)} · ${escapeHtml(getBookFormatLabel(b.formatType))}</div>
        ${b.description ? `<p class="rp-book-desc">${escapeHtml(b.description)}</p>` : ''}
        <div class="rp-book-price-box" style="margin-top: auto;">
          ${hasPhysical ? `
            <div class="rp-book-price-row">
              <span class="rp-book-price-lbl"><i class="fa-solid fa-box"></i> Physical Copy</span>
              <span class="rp-book-price-end">
                <strong class="rp-book-price-val mono-num">₹${formatInr(b.physicalPrice)}</strong>
                ${b.stockQty <= 0 ? '<span class="rp-book-stock-out rp-book-stock-badge">Out of stock</span>' : (b.stockQty < 10 ? `<span class="rp-book-stock-low rp-book-stock-badge">${b.stockQty} left</span>` : '')}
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
            <div class="rp-book-combo-hint">
              <i class="fa-solid fa-layer-group"></i> Combo bundle saves ${comboSavingsPct}% (Print + eBook)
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
          ${(!unlockedVirtual || hasPhysical) ? `
            <button type="button" class="btn ${buyDisabled ? 'btn-secondary rp-book-unavailable-btn' : 'btn-primary'} btn-sm" style="flex:1;" ${buyDisabled ? 'disabled aria-disabled="true"' : ''} onclick="openBookCheckoutModal('${safeBid}')">
              <i class="fa-solid ${buyDisabled ? 'fa-ban' : 'fa-cart-shopping'}"></i> ${escapeHtml(buyLabel)}
            </button>` : ''}
        </div>
      </article>`;
  })).join('');
  });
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
          ${courierName || trackingNo ? `<div class="rp-book-tracking-line"><i class="fa-solid fa-truck-fast"></i> Courier: ${escapeHtml(courierName || 'Partner')} · Tracking ID: <code>${escapeHtml(trackingNo || '-')}</code></div>` : ''}
          ${o.shippingAddress || o.ShippingAddress ? `<div class="rp-book-subline"><i class="fa-solid fa-location-dot"></i> ${escapeHtml(o.shippingAddress || o.ShippingAddress)}</div>` : ''}
          ${o.adminNote || o.AdminNote ? `<div class="rp-book-note-line"><i class="fa-solid fa-circle-info"></i> ${escapeHtml(o.adminNote || o.AdminNote)}</div>` : ''}
        </div>
        <div class="rp-book-order-actions">
          ${canReadVirtual ? `
            <button type="button" class="btn btn-success btn-sm" onclick="openPurchasedVirtualBook('${escapeHtml(o.bookId || o.BookID || '')}', '${escapeHtml(o.virtualFileUrl || '')}')">
              <i class="fa-solid fa-book-open-reader"></i> Read eBook
            </button>` : ''}
          ${canReadVirtual && bookMeta?.virtualDownloadable ? `
            <button type="button" class="btn btn-outline btn-sm" onclick="downloadWatermarkedVirtualBook('${escapeHtml(o.bookId || o.BookID || '')}')" title="Download digitally watermarked PDF">
              <i class="fa-solid fa-file-shield"></i> Watermarked PDF
            </button>` : ''}
          ${isApprovedStatus ? `
            <button type="button" class="btn btn-secondary btn-sm" onclick="downloadBookOrderGstInvoicePdf('${escapeHtml(oid)}')" title="Download Official GST Tax Invoice PDF">
              <i class="fa-solid fa-file-invoice"></i> GST Invoice
            </button>` : ''}
          ${canRequestRefund ? `
            <button type="button" class="btn btn-outline btn-sm" style="color:#b45309; border-color:rgba(217,119,6,0.4);" onclick="openBookRefundModal('${escapeHtml(oid)}')" title="Request Cancellation or Refund">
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
        onclick="pickEligibleBookCoupon('${escapeHtml(c.code)}')"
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
  const upiLink = upiId ? buildUpiPaymentLink(upiId, payeeName, amount, note) : '';
  const qrSrc = (upiId || cfg.qrImageUrl) ? buildQrCodeImgSrc(cfg, upiLink) : '';
  const safeQr = qrSrc ? rpSanitizeUrl(qrSrc) : '';
  const safeUpiLink = upiLink ? rpSanitizeUrl(upiLink) : '';
  const safeUpiJsArg = escapeHtml(String(upiId || '').replace(/\\/g, '\\\\').replace(/'/g, "\\'"));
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
              </a>` : ''}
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
  const policyChk = document.getElementById('book-checkout-policy-consent-chk');
  if (policyChk) policyChk.checked = false;

  onBookCheckoutFormatChange(_selectedCheckoutFormat, book.bookId);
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

export function closeBookCheckoutModal() {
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
  } else if (!paymentRef) {
    return showToast('Please enter your UPI / Payment Reference ID.', 'error');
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
    shippingPincode = String(document.getElementById('book-ship-pincode')?.value || '').trim();
    if (!shippingName || !shippingPhone || !addr || !shippingCity || !shippingState || !shippingPincode) {
      return showToast('Please fill all Physical Delivery Address fields (including City and State).', 'error');
    }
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
      shippingPincode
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
      showToast(res.message || 'Book order submitted successfully!', 'success');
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
    coupons: 'admin-books-sec-coupons',
    'bundle-emi': 'admin-books-sec-bundle-emi'
  };
  Object.entries(secIds).forEach(([key, id]) => {
    const el = document.getElementById(id);
    if (el) el.style.display = (_adminBooksActiveSection === 'all' || _adminBooksActiveSection === key) ? '' : 'none';
  });
  document.querySelectorAll('#admin-sub-books .rp-books-ws-btn').forEach((b) => {
    const active = Boolean(b.getAttribute('data-books-sec') === _adminBooksActiveSection || (btnEl && b === btnEl));
    b.classList.toggle('btn-primary', active);
    b.classList.toggle('btn-secondary', !active);
    b.classList.toggle('is-active', active);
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
    booksTbody.innerHTML = `<tr><td colspan="6" style="text-align:center; padding:20px; color:var(--text-muted);">${_adminBooksList.length === 0 ? 'No books added yet. Use Section 1 above to publish your first Physical or Virtual book.' : 'No books match your search filter.'}</td></tr>`;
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
        <button type="button" class="btn btn-outline btn-sm rp-outline-action-btn" onclick="editAdminBook('${escapeHtml(String(b.bookId || '').replace(/\\/g, '\\\\').replace(/'/g, "\\'"))}')"><i class="fa-solid fa-pen"></i> Edit</button>
        ${String(portalState.currentUser?.role || portalState.currentUser?.Role || '').toLowerCase().trim() === 'superadmin' ? `<button type="button" class="btn btn-sm rp-soft-danger-btn" onclick="deleteAdminBook('${escapeHtml(String(b.bookId || '').replace(/\\/g, '\\\\').replace(/'/g, "\\'"))}')" title="Delete book (Superadmin only)"><i class="fa-solid fa-trash"></i></button>` : ''}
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

  if (filtered.length === 0) {
    ordersTbody.innerHTML = `<tr><td colspan="7" style="text-align:center; padding:20px; color:var(--text-muted);">${_adminBookOrdersList.length === 0 ? 'No student book orders yet.' : 'No orders match your filter.'}</td></tr>`;
    return;
  }

  ordersTbody.innerHTML = filtered.map((o) => {
    const oid = String(o.orderId || o.OrderID || '');
    const st = String(o.status || o.Status || 'Pending');
    const stLow = st.toLowerCase();
    const stColor = stLow === 'approved' || stLow === 'delivered' ? '#059669' : (stLow === 'shipped' ? '#2563eb' : (stLow === 'rejected' ? '#dc2626' : '#d97706'));
    const fmt = String(o.formatType || o.formatChosen || o.FormatType || o.FormatChosen || '').toLowerCase();
    const amt = Number(o.amount ?? o.amountPaid ?? o.Amount ?? o.AmountPaid ?? 0);
    const couponCode = String(o.couponCode || o.CouponCode || '').trim();
    const shipName = o.shippingName || o.userName || o.UserName || '';
    const shipPhone = o.shippingPhone || o.userMobile || o.UserMobile || '';
    const shipPin = o.shippingPincode || o.pincode || o.Pincode || '';
    const courierName = String(o.courierName || o.CourierName || '').trim();
    const trackingNo = String(o.trackingNumber || o.TrackingNumber || '').trim();
    const refundSt = String(o.refundStatus || o.RefundStatus || '').trim();
    const refundReason = String(o.refundReason || o.RefundReason || '').trim();
    const isPhys = fmt === 'physical' || fmt === 'combo';
    const staffRole = resolveOrderStaffRole(o);
    const staffBadge = staffRole
      ? ` <span style="display:inline-block; margin-left:4px; padding:1px 6px; border-radius:4px; font-size:9.5px; font-weight:800; letter-spacing:0.3px; background:rgba(124,58,237,0.14); color:#6d28d9;">STAFF · ${escapeHtml(staffRole.toUpperCase())}</span>`
      : '';
    return `
      <tr>
        <td class="mono-num" style="font-size:11.5px; font-weight:700;">${escapeHtml(oid)}</td>
        <td>
          <strong>${escapeHtml(o.userName || o.UserName || '')}</strong>${staffBadge}
          <div style="font-size:11px; color:var(--text-muted);">${escapeHtml(o.userEmail || o.UserEmail || '')}</div>
        </td>
        <td>
          <strong>${escapeHtml(o.bookTitle || o.BookTitle || '')}</strong>
          <div style="font-size:11px; color:var(--text-muted);">${fmt === 'physical' ? 'Physical Copy' : (fmt === 'combo' ? 'Physical + Virtual Combo' : 'Virtual eBook')} · ₹${formatInr(amt)}${couponCode && couponCode !== '-' ? ` · ${escapeHtml(couponCode)}` : ''}</div>
        </td>
        <td class="mono-num" style="font-size:11.5px;">${escapeHtml(o.paymentRef || o.PaymentRef || '-')}</td>
        <td style="font-size:11px; max-width:240px;">
          ${isPhys ? `
            <div>${escapeHtml(`${shipName}${shipPhone ? ` (${shipPhone})` : ''} - ${o.shippingAddress || ''} ${shipPin}`)}</div>
            <div style="display:flex; gap:4px; margin-top:5px; flex-wrap:wrap;">
              <input type="text" id="courier-name-${escapeHtml(oid)}" value="${escapeHtml(courierName)}" placeholder="Courier (India Post/DTDC)" class="form-control" style="padding:2px 6px; font-size:10.5px; height:26px; width:108px;">
              <input type="text" id="tracking-no-${escapeHtml(oid)}" value="${escapeHtml(trackingNo)}" placeholder="Tracking ID" class="form-control" style="padding:2px 6px; font-size:10.5px; height:26px; width:100px;">
              <button type="button" class="btn btn-secondary btn-sm" style="padding:2px 7px; font-size:10px; min-height:26px;" onclick="saveAdminBookOrderTracking('${escapeHtml(oid)}')">Save Track</button>
            </div>` : '<span style="color:#0d9488; font-weight:700;">Digital Unlock</span>'}
        </td>
        <td>
          <strong style="color:${stColor};">${escapeHtml(st)}</strong>
          ${refundSt ? `<div style="font-size:10.5px; color:#b45309; font-weight:800; margin-top:3px;">Refund: ${escapeHtml(refundSt)}${refundReason ? ` (${escapeHtml(refundReason.slice(0, 36))})` : ''}</div>` : ''}
        </td>
        <td style="white-space: nowrap;">
          <div style="display:flex; gap:4px; flex-wrap:wrap;">
            <button type="button" class="btn btn-success btn-sm" onclick="updateAdminBookOrderStatus('${escapeHtml(oid)}', 'Approved')">Approve</button>
            ${isPhys ? `<button type="button" class="btn btn-primary btn-sm" onclick="updateAdminBookOrderStatus('${escapeHtml(oid)}', 'Shipped')">Shipped</button>
            <button type="button" class="btn btn-outline btn-sm" onclick="updateAdminBookOrderStatus('${escapeHtml(oid)}', 'Delivered')">Delivered</button>` : ''}
            <button type="button" class="btn btn-danger btn-sm" onclick="updateAdminBookOrderStatus('${escapeHtml(oid)}', 'Rejected')">Reject</button>
            ${refundSt.toLowerCase() === 'requested' ? `
              <button type="button" class="btn btn-sm" style="background:#f59e0b; color:#fff; border:none;" onclick="reviewAdminBookRefund('${escapeHtml(oid)}', 'Approved')">Approve Refund</button>
              <button type="button" class="btn btn-outline btn-sm" onclick="reviewAdminBookRefund('${escapeHtml(oid)}', 'Rejected')">Reject Refund</button>` : ''}
          </div>
        </td>
      </tr>`;
  }).join('');
}
window.filterAdminBookOrders = filterAdminBookOrders;

export async function saveAdminBookOrderTracking(orderId) {
  return rpWithActionLock(`book_track_${orderId}`, null, async () => {
  const cleanId = String(orderId || '').trim();
  const courierName = String(document.getElementById(`courier-name-${cleanId}`)?.value || '').trim();
  const trackingNumber = String(document.getElementById(`tracking-no-${cleanId}`)?.value || '').trim();
  if (!courierName && !trackingNumber) return showToast('Enter courier partner or tracking ID first.', 'warning');
  const res = await apiCall('saveBookOrderTracking', { orderId: cleanId, courierName, trackingNumber });
  if (res && res.success) {
    _adminBookOrdersList = _adminBookOrdersList.map((o) =>
      String(o.orderId || o.OrderID) === cleanId ? { ...o, courierName, trackingNumber, status: 'Shipped', Status: 'Shipped' } : o
    );
    filterAdminBookOrders();
    showToast(`🚚 Courier tracking saved for ${cleanId}!`, 'success');
  } else {
    showToast(res?.message || 'Could not save tracking info.', 'error');
  }
  });
}
window.saveAdminBookOrderTracking = saveAdminBookOrderTracking;

export async function reviewAdminBookRefund(orderId, decision) {
  return rpWithActionLock(`book_refund_rev_${orderId}`, null, async () => {
  const cleanId = String(orderId || '').trim();
  const res = await apiCall('reviewBookRefund', { orderId: cleanId, decision });
  if (res && res.success) {
    _adminBookOrdersList = _adminBookOrdersList.map((o) =>
      String(o.orderId || o.OrderID) === cleanId ? { ...o, refundStatus: decision, status: decision === 'Approved' ? 'Refunded' : o.status } : o
    );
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
          <button type="button" class="btn btn-outline btn-sm" onclick="editAdminBookCoupon('${escapeHtml(c.code)}')"><i class="fa-solid fa-pen"></i> Edit</button>
          <button type="button" class="btn btn-danger btn-sm" onclick="deleteAdminBookCoupon('${escapeHtml(c.code)}')"><i class="fa-solid fa-trash"></i></button>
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
  loadAdminBookBundleEmiSettings();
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
}

const BOOK_BUNDLE_EMI_STORAGE_KEY = 'rp_book_bundle_emi_config_v1';

function getDefaultBookBundleEmiConfigLocal() {
  return {
    showOnBooks: true,
    showOnPlans: true,
    enableCalculator: true,
    title: 'Bundle Comparison & EMI / Installment Preview',
    subtitle: 'Compare formats and preview zero-surprise installment splits before checkout.',
    defaultAmount: 2400,
    installmentOptions: [2, 3, 4, 6],
    defaultParts: 3,
    note: '',
    rows: [
      { bundle: 'Virtual eBook Only', printed: '—', virtual: '✓ Instant', batch: '—', installments: 'Single Pay' },
      { bundle: 'Physical + eBook Combo', printed: '✓ Delivered', virtual: '✓ Included', batch: '—', installments: 'Up to 2 Parts' },
      { bundle: 'Full Batch + Book Bundle', printed: '✓ Delivered', virtual: '✓ Included', batch: '✓ Included', installments: '2–6 Installments' }
    ]
  };
}

function readAdminBookBundleEmiConfig() {
  if (typeof window !== 'undefined' && typeof window.getBookBundleEmiConfig === 'function') {
    return window.getBookBundleEmiConfig();
  }
  try {
    const raw = localStorage.getItem(BOOK_BUNDLE_EMI_STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (parsed && typeof parsed === 'object') {
        return { ...getDefaultBookBundleEmiConfigLocal(), ...parsed };
      }
    }
  } catch (_e) {}
  return getDefaultBookBundleEmiConfigLocal();
}

function renderAdminBundleEmiRows(rows) {
  const tbody = document.getElementById('admin-emi-bundle-rows-body');
  if (!tbody) return;
  const list = Array.isArray(rows) ? rows : [];
  if (list.length === 0) {
    tbody.innerHTML = '<tr><td colspan="6" style="text-align:center; padding:12px; color:var(--text-muted);">No bundle rows configured. Click "Add Bundle Row" to add one.</td></tr>';
    return;
  }
  tbody.innerHTML = list.map((r) => `
    <tr class="rp-admin-emi-row">
      <td><input type="text" class="form-control" data-emi-col="bundle" value="${escapeHtml(r.bundle || '')}" placeholder="Bundle name" style="margin:0; min-height:34px; font-size:12px;"></td>
      <td><input type="text" class="form-control" data-emi-col="printed" value="${escapeHtml(r.printed || '')}" placeholder="e.g. ✓ Delivered or —" style="margin:0; min-height:34px; font-size:12px;"></td>
      <td><input type="text" class="form-control" data-emi-col="virtual" value="${escapeHtml(r.virtual || '')}" placeholder="e.g. ✓ Included or —" style="margin:0; min-height:34px; font-size:12px;"></td>
      <td><input type="text" class="form-control" data-emi-col="batch" value="${escapeHtml(r.batch || '')}" placeholder="e.g. ✓ Included or —" style="margin:0; min-height:34px; font-size:12px;"></td>
      <td><input type="text" class="form-control" data-emi-col="installments" value="${escapeHtml(r.installments || '')}" placeholder="e.g. Up to 3 Parts" style="margin:0; min-height:34px; font-size:12px;"></td>
      <td style="text-align:center;"><button type="button" class="btn btn-secondary btn-sm" onclick="removeAdminBundleEmiRow(this)" title="Remove row" style="color:#dc2626; min-height:32px; padding:4px 8px;"><i class="fa-solid fa-trash-can"></i></button></td>
    </tr>
  `).join('');
}

function collectAdminBundleEmiRows() {
  const rows = [];
  document.querySelectorAll('#admin-emi-bundle-rows-body tr.rp-admin-emi-row').forEach((tr) => {
    const getCol = (col) => String(tr.querySelector(`[data-emi-col="${col}"]`)?.value || '').trim();
    const bundle = getCol('bundle');
    if (!bundle) return;
    rows.push({
      bundle,
      printed: getCol('printed') || '—',
      virtual: getCol('virtual') || '—',
      batch: getCol('batch') || '—',
      installments: getCol('installments') || 'Single Pay'
    });
  });
  return rows;
}

export function loadAdminBookBundleEmiSettings(skipCloudRefresh = false) {
  const applyCfg = (cfg) => {
    const setChk = (id, val) => { const el = document.getElementById(id); if (el) el.checked = Boolean(val); };
    const setVal = (id, val) => { const el = document.getElementById(id); if (el) el.value = String(val ?? ''); };
    setChk('admin-emi-show-books', cfg.showOnBooks !== false);
    setChk('admin-emi-show-plans', cfg.showOnPlans !== false);
    setChk('admin-emi-enable-calc', cfg.enableCalculator !== false);
    setVal('admin-emi-card-title', cfg.title || 'Bundle Comparison & EMI / Installment Preview');
    setVal('admin-emi-card-subtitle', cfg.subtitle || '');
    setVal('admin-emi-default-amount', cfg.defaultAmount || 2400);
    setVal('admin-emi-installment-options', Array.isArray(cfg.installmentOptions) ? cfg.installmentOptions.join(', ') : '2, 3, 4, 6');
    setVal('admin-emi-default-parts', cfg.defaultParts || 3);
    setVal('admin-emi-note', cfg.note || '');
    renderAdminBundleEmiRows(cfg.rows);
  };
  applyCfg(readAdminBookBundleEmiConfig());
  if (!skipCloudRefresh && typeof window !== 'undefined' && typeof window.hydrateBookBundleEmiConfigFromCloud === 'function') {
    window.hydrateBookBundleEmiConfigFromCloud(true)
      .then((cloudCfg) => {
        if (cloudCfg && typeof cloudCfg === 'object') applyCfg(cloudCfg);
      })
      .catch(() => {});
  }
}
window.loadAdminBookBundleEmiSettings = loadAdminBookBundleEmiSettings;

export function addAdminBundleEmiRow() {
  const current = collectAdminBundleEmiRows();
  current.push({ bundle: '', printed: '—', virtual: '✓ Included', batch: '—', installments: 'Single Pay' });
  renderAdminBundleEmiRows(current);
}
window.addAdminBundleEmiRow = addAdminBundleEmiRow;

export function removeAdminBundleEmiRow(btnEl) {
  const tr = btnEl?.closest?.('tr.rp-admin-emi-row');
  if (tr) tr.remove();
  const tbody = document.getElementById('admin-emi-bundle-rows-body');
  if (tbody && !tbody.querySelector('tr.rp-admin-emi-row')) {
    renderAdminBundleEmiRows([]);
  }
}
window.removeAdminBundleEmiRow = removeAdminBundleEmiRow;

export async function saveAdminBookBundleEmiSettings() {
  if (String(portalState.currentUser?.role || portalState.currentUser?.Role || '').toLowerCase().trim() !== 'superadmin') {
    showToast('Only Superadmin can update Bundle Comparison & EMI settings.', 'error');
    return;
  }
  const rawParts = String(document.getElementById('admin-emi-installment-options')?.value || '2, 3, 4, 6')
    .split(',')
    .map((s) => Math.max(1, Math.min(24, Math.round(Number(s.trim())))))
    .filter((n) => Number.isFinite(n) && n >= 1);
  const uniqueParts = Array.from(new Set(rawParts)).sort((a, b) => a - b);
  const installmentOptions = uniqueParts.length ? uniqueParts : [2, 3, 4, 6];
  const rawDefaultParts = Math.max(1, Math.min(24, Math.round(Number(document.getElementById('admin-emi-default-parts')?.value || 3))));
  const defaultParts = installmentOptions.includes(rawDefaultParts) ? rawDefaultParts : installmentOptions[0];
  const cfg = {
    showOnBooks: Boolean(document.getElementById('admin-emi-show-books')?.checked),
    showOnPlans: Boolean(document.getElementById('admin-emi-show-plans')?.checked),
    enableCalculator: Boolean(document.getElementById('admin-emi-enable-calc')?.checked),
    title: String(document.getElementById('admin-emi-card-title')?.value || '').trim() || 'Bundle Comparison & EMI / Installment Preview',
    subtitle: String(document.getElementById('admin-emi-card-subtitle')?.value || '').trim(),
    defaultAmount: Math.max(100, Math.round(Number(document.getElementById('admin-emi-default-amount')?.value || 2400))),
    installmentOptions,
    defaultParts,
    note: String(document.getElementById('admin-emi-note')?.value || '').trim(),
    rows: collectAdminBundleEmiRows()
  };
  try {
    localStorage.setItem(BOOK_BUNDLE_EMI_STORAGE_KEY, JSON.stringify(cfg));
  } catch (_e) {}
  if (portalState.globalData) {
    portalState.globalData.bookBundleEmiConfig = cfg;
  }
  if (typeof window.refreshBundleEmiCards === 'function') {
    window.refreshBundleEmiCards();
  }
  try {
    const res = await apiCall('saveBookBundleEmiConfig', { config: cfg }, true);
    if (res && res.success) {
      const savedCfg = res.config && typeof res.config === 'object' ? res.config : cfg;
      try { localStorage.setItem(BOOK_BUNDLE_EMI_STORAGE_KEY, JSON.stringify(savedCfg)); } catch (_e) {}
      if (portalState.globalData) portalState.globalData.bookBundleEmiConfig = savedCfg;
      if (typeof window.refreshBundleEmiCards === 'function') window.refreshBundleEmiCards();
      showToast('Bundle Comparison & EMI settings saved to cloud database!', 'success');
    } else {
      showToast(`Saved locally, but cloud sync failed: ${res?.message || 'Unknown error'}. Please verify the backend service is up to date.`, 'warning');
    }
  } catch (_err) {
    showToast('Saved locally, but could not reach the cloud database to persist Bundle Comparison & EMI settings.', 'warning');
  }
}
window.saveAdminBookBundleEmiSettings = saveAdminBookBundleEmiSettings;

export async function resetAdminBookBundleEmiSettings() {
  if (String(portalState.currentUser?.role || portalState.currentUser?.Role || '').toLowerCase().trim() !== 'superadmin') {
    showToast('Only Superadmin can reset Bundle Comparison & EMI settings.', 'error');
    return;
  }
  const defaults = getDefaultBookBundleEmiConfigLocal();
  try {
    localStorage.removeItem(BOOK_BUNDLE_EMI_STORAGE_KEY);
  } catch (_e) {}
  if (portalState.globalData) {
    portalState.globalData.bookBundleEmiConfig = defaults;
  }
  loadAdminBookBundleEmiSettings(true);
  if (typeof window.refreshBundleEmiCards === 'function') {
    window.refreshBundleEmiCards();
  }
  try {
    const res = await apiCall('saveBookBundleEmiConfig', { config: defaults }, true);
    if (res && res.success) {
      showToast('Bundle Comparison & EMI settings reset to defaults in cloud database.', 'info');
    } else {
      showToast('Bundle Comparison & EMI settings reset locally (cloud sync pending).', 'warning');
    }
  } catch (_err) {
    showToast('Bundle Comparison & EMI settings reset locally.', 'info');
  }
}
window.resetAdminBookBundleEmiSettings = resetAdminBookBundleEmiSettings;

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
}
