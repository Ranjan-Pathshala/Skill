import { portalState } from '../core/state.ts';
import {
  apiCall,
  showToast,
  showLoader
} from './apiAndCore.js';
import { escapeHtml, rpSanitizeUrl, formatLocalDate } from '../utils/formatting.ts';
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
import { jsPDF } from 'jspdf';

const BOOK_WISHLIST_STORAGE_KEY = 'rp_book_wishlist_v1';

let _bookStoreCatalogCache = [];
let _bookOrdersCache = [];
let _bookCouponsCache = [];
let _bookReviewsCacheMap = {};
let _activeBookFilter = 'all';
let _selectedCheckoutFormat = 'virtual';
let _activeBookCoupon = null;
let _feeConfigLoadedForBooks = false;

function readBookWishlistSet() {
  try {
    const raw = localStorage.getItem(BOOK_WISHLIST_STORAGE_KEY);
    const arr = raw ? JSON.parse(raw) : [];
    return new Set(Array.isArray(arr) ? arr.map(String) : []);
  } catch (_e) {
    return new Set();
  }
}

function saveBookWishlistSet(setObj) {
  try {
    localStorage.setItem(BOOK_WISHLIST_STORAGE_KEY, JSON.stringify(Array.from(setObj).slice(-100)));
  } catch (_e) {}
  const badge = document.getElementById('books-wishlist-count');
  if (badge) badge.textContent = String(setObj.size);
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
  if (/drive\.google\.com/i.test(s) && driveIdMatch && driveIdMatch[1]) {
    return `https://lh3.googleusercontent.com/d/${driveIdMatch[1]}=s1200`;
  }
  return rpSanitizeUrl(s, { allowDrive: true }) || s;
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
  const virtualValidityDays = Math.max(0, parseInt(String(raw.virtualValidityDays ?? raw.VirtualValidityDays ?? 365), 10) || 0);
  const rawValDate = String(raw.virtualValidityDate ?? raw.VirtualValidityDate ?? '').trim();
  let virtualValidityDate = rawValDate === '-' ? '' : rawValDate;
  if (virtualValidityDate && !/^\d{4}-\d{2}-\d{2}$/.test(virtualValidityDate)) {
    const dt = new Date(virtualValidityDate);
    if (!Number.isNaN(dt.getTime())) {
      virtualValidityDate = formatLocalDate(dt);
    }
  }

  return {
    bookId: String(raw.bookId || raw.id || raw.BookID || '').trim(),
    title: String(raw.title || raw.Title || 'Untitled Book').trim(),
    author: String(raw.author || raw.Author || 'Ranjan Pathshala').trim(),
    category: String(raw.category || raw.Category || 'Shorthand & Skill').trim(),
    description: String(raw.description || raw.Description || '').trim(),
    coverUrl: rawCov === '-' ? '' : rawCov,
    formatType,
    physicalPrice,
    virtualPrice,
    virtualFileUrl: rawVirt === '-' ? '' : rawVirt,
    virtualAvailable,
    virtualDownloadable,
    virtualValidityMode,
    virtualValidityDays: virtualValidityMode === 'DAYS' ? (virtualValidityDays || 365) : 0,
    virtualValidityDate: virtualValidityMode === 'DATE' ? virtualValidityDate : '',
    stockQty,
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
    return `Valid Till ${b.virtualValidityDate}`;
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
  const out = [];
  if (b.formatType === 'physical' || b.formatType === 'both') {
    out.push({
      key: 'physical',
      label: 'Physical Printed Book',
      price: b.physicalPrice,
      available: b.stockQty > 0
    });
  }
  if (b.formatType === 'virtual' || b.formatType === 'both') {
    out.push({
      key: 'virtual',
      label: 'Virtual eBook (Instant PDF)',
      price: b.virtualPrice,
      available: b.virtualAvailable !== false
    });
  }
  if (b.formatType === 'both' && b.stockQty > 0 && b.virtualAvailable !== false) {
    const comboCalc = computeComboBundleDiscount({
      hasPhysicalBook: true,
      hasVirtualBook: true,
      hasBatchPlan: false,
      subtotal: b.physicalPrice + b.virtualPrice
    });
    out.push({
      key: 'combo',
      label: `Physical + Virtual Combo (Save ${comboCalc.discountPercent}%)`,
      price: comboCalc.netAmount,
      mrpPrice: b.physicalPrice + b.virtualPrice,
      available: true
    });
  }
  return out;
}

function getApprovedVirtualOrderForBook(bookId) {
  const id = String(bookId || '').trim();
  const bookMeta = _bookStoreCatalogCache.find((b) => b.bookId === id) || null;
  const myEmail = String(portalState.currentUser?.email || '').toLowerCase().trim();
  const myUid = String(portalState.currentUser?.userId || '').toLowerCase().trim();
  return _bookOrdersCache.find((o) => {
    const oEmail = String(o.userEmail || o.UserEmail || '').toLowerCase().trim();
    const oUid = String(o.userId || o.UserID || '').toLowerCase().trim();
    const oBookId = String(o.bookId || o.BookID || '').trim();
    const oFmt = String(o.formatType || o.formatChosen || o.FormatType || o.FormatChosen || '').toLowerCase().trim();
    const oStatus = String(o.status || o.Status || '').toLowerCase().trim();
    const ownerOk = (myEmail && oEmail === myEmail) || (myUid && oUid === myUid);
    if (!(oBookId === id && ownerOk && oFmt === 'virtual' && (oStatus === 'approved' || oStatus === 'delivered'))) {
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
    const cfgRes = await apiCall('getFeeConfig', {}, { silent: true });
    if (cfgRes && cfgRes.success && cfgRes.feeConfig) {
      portalState.globalData = portalState.globalData || {};
      portalState.globalData.feeConfig = cfgRes.feeConfig;
    }
  } catch (_e) {}
  return getResolvedFeeConfig();
}

export async function loadAndRenderBookStore(silentBackground = false) {
  const grid = document.getElementById('books-catalog-grid');
  const isInitialLoad = _bookStoreCatalogCache.length === 0;
  if (grid && isInitialLoad) {
    grid.innerHTML = `<div style="grid-column: 1 / -1; text-align: center; padding: 32px; color: var(--text-muted);"><i class="fa-solid fa-spinner fa-spin"></i> Loading RP Book Store...</div>`;
  } else if (!isInitialLoad) {
    renderBookStoreGrid();
    renderMyBookOrdersList();
  }

  const useSilentFetch = Boolean(silentBackground) || !isInitialLoad;
  try {
    const [booksRes, ordersRes] = await Promise.all([
      apiCall('getBooks', { includeInactive: false }, useSilentFetch),
      portalState.currentUser?.email ? apiCall('getBookOrders', { scope: 'mine' }, true) : Promise.resolve({ success: true, orders: [] }),
      ensureBookStoreUpiFeeConfigLoaded()
    ]);

    if (booksRes && booksRes.success && Array.isArray(booksRes.books)) {
      _bookStoreCatalogCache = booksRes.books.map(normalizeBookRecord).filter((b) => b.isActive);
      portalState.booksCatalog = _bookStoreCatalogCache;
    }
    if (booksRes && Array.isArray(booksRes.bookCoupons)) {
      _bookCouponsCache = booksRes.bookCoupons.map(normalizeBookCouponRecord).filter((c) => c.code);
      portalState.bookCoupons = _bookCouponsCache;
    } else {
      try {
        const cRes = await apiCall('getBookCoupons', { includeInactive: false }, true);
        if (cRes && Array.isArray(cRes.coupons)) {
          _bookCouponsCache = cRes.coupons.map(normalizeBookCouponRecord).filter((c) => c.code);
          portalState.bookCoupons = _bookCouponsCache;
        }
      } catch (_cErr) {}
    }
    if (ordersRes && ordersRes.success && Array.isArray(ordersRes.orders)) {
      _bookOrdersCache = ordersRes.orders;
      portalState.myBookOrders = _bookOrdersCache;
    }
  } catch (e) {
    console.warn('Book store fetch error:', e);
  }

  const countBadge = document.getElementById('books-my-orders-count');
  if (countBadge) countBadge.textContent = String(_bookOrdersCache.length);
  const wishBadge = document.getElementById('books-wishlist-count');
  if (wishBadge) wishBadge.textContent = String(readBookWishlistSet().size);

  renderBookStoreGrid();
  renderMyBookOrdersList();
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

export function renderBookStoreGrid() {
  const grid = document.getElementById('books-catalog-grid');
  if (!grid) return;

  const wishlistSet = readBookWishlistSet();
  const wishBadge = document.getElementById('books-wishlist-count');
  if (wishBadge) wishBadge.textContent = String(wishlistSet.size);

  const query = String(document.getElementById('books-search-input')?.value || '').toLowerCase().trim();
  const filtered = _bookStoreCatalogCache.filter((b) => {
    if (_activeBookFilter === 'physical' && b.formatType !== 'physical' && b.formatType !== 'both') return false;
    if (_activeBookFilter === 'virtual' && b.formatType !== 'virtual' && b.formatType !== 'both') return false;
    if (_activeBookFilter === 'wishlist' && !wishlistSet.has(b.bookId)) return false;
    if (query) {
      const hay = `${b.title} ${b.author} ${b.category} ${b.description}`.toLowerCase();
      if (!hay.includes(query)) return false;
    }
    return true;
  });

  if (filtered.length === 0) {
    grid.innerHTML = `
      <div style="grid-column: 1 / -1; text-align: center; padding: 36px 16px; border: 1px dashed var(--border); border-radius: 12px; color: var(--text-muted);">
        <i class="fa-solid ${ _activeBookFilter === 'wishlist' ? 'fa-heart' : 'fa-book-open' }" style="font-size: 28px; opacity: 0.45; margin-bottom: 8px; display: block;"></i>
        <strong>${_activeBookFilter === 'wishlist' ? 'Your Saved Wishlist is empty.' : 'No books match this filter yet.'}</strong>
        <div style="font-size: 12px; margin-top: 4px;">${_activeBookFilter === 'wishlist' ? 'Tap the heart icon on any book to bookmark it for later.' : 'Check back soon or switch the format filter above.'}</div>
      </div>`;
    return;
  }

  grid.innerHTML = filtered.map((b) => {
    const safeCover = b.coverUrl ? resolveBookCoverUrl(b.coverUrl) : '';
    const unlockedVirtual = getApprovedVirtualOrderForBook(b.bookId);
    const hasPhysical = b.formatType === 'physical' || b.formatType === 'both';
    const hasVirtual = b.formatType === 'virtual' || b.formatType === 'both';
    const canBuyPhysical = hasPhysical && b.stockQty > 0;
    const canBuyVirtual = hasVirtual && b.virtualAvailable !== false;
    const noFormatPurchasable = !canBuyPhysical && !canBuyVirtual;
    const buyDisabled = unlockedVirtual ? !canBuyPhysical : noFormatPurchasable;
    const buyLabel = unlockedVirtual
      ? (canBuyPhysical ? 'Buy Physical' : 'Physical Out of Stock')
      : (noFormatPurchasable ? 'Currently Unavailable' : 'Buy Book');
    const isWishlisted = wishlistSet.has(b.bookId);
    const revCache = _bookReviewsCacheMap[b.bookId];
    const avgRatingText = revCache && revCache.count > 0 ? `${revCache.avg.toFixed(1)} (${revCache.count})` : 'Reviews';
    const hasSamplePreview = hasVirtual && b.virtualFileUrl && b.virtualFileUrl !== '-';
    const safeBid = escapeHtml(b.bookId);

    return `
      <article class="rp-book-card" style="position:relative;">
        <button type="button" onclick="toggleBookWishlist('${safeBid}')" title="${isWishlisted ? 'Remove from Saved Wishlist' : 'Save to Wishlist'}" aria-label="Toggle Wishlist" style="position:absolute; top:10px; right:10px; z-index:4; width:32px; height:32px; border-radius:999px; border:1px solid var(--border); background:var(--surface); color:${isWishlisted ? '#e11d48' : 'var(--text-muted)'}; display:inline-flex; align-items:center; justify-content:center; cursor:pointer; box-shadow:0 2px 8px rgba(15,23,42,0.12);">
          <i class="${isWishlisted ? 'fa-solid' : 'fa-regular'} fa-heart"></i>
        </button>
        <div class="rp-book-cover">
          ${safeCover
            ? `<img src="${escapeHtml(safeCover)}" alt="${escapeHtml(b.title)}" loading="lazy" referrerpolicy="no-referrer" onerror="this.style.display='none'; this.nextElementSibling.style.display='flex';">
               <div style="display:none; flex-direction:column; align-items:center; gap:6px; color: var(--primary);"><i class="fa-solid fa-book" style="font-size:34px;"></i><span style="font-size:10px; font-weight:700;">RP Book</span></div>`
            : `<div style="display:flex; flex-direction:column; align-items:center; gap:6px; color: var(--primary);"><i class="fa-solid fa-book-bookmark" style="font-size:36px;"></i><span style="font-size:10.5px; font-weight:800; color: var(--text-muted);">${escapeHtml(b.category)}</span></div>`
          }
        </div>
        <div style="display:flex; justify-content:space-between; align-items:center; gap:6px; flex-wrap:wrap;">
          <span style="font-size: 10.5px; font-weight: 800; color: var(--primary);">${escapeHtml(b.category)}</span>
          <button type="button" onclick="openBookReviewsModal('${safeBid}')" style="background:rgba(245,158,11,0.12); color:#b45309; border:1px solid rgba(245,158,11,0.35); border-radius:6px; padding:1px 7px; font-size:10px; font-weight:800; cursor:pointer; display:inline-flex; align-items:center; gap:4px;" title="Read or write book reviews">
            <i class="fa-solid fa-star" style="color:#f59e0b;"></i> ${escapeHtml(avgRatingText)}
          </button>
        </div>
        <h3 style="margin: 0; font-size: 14.5px; font-weight: 800; color: var(--secondary); line-height: 1.3;">${escapeHtml(b.title)}</h3>
        <div style="font-size: 11.5px; color: var(--text-muted); font-weight: 600;">By ${escapeHtml(b.author)} · ${escapeHtml(getBookFormatLabel(b.formatType))}</div>
        ${b.description ? `<p style="margin: 0; font-size: 12px; color: var(--text-muted); line-height: 1.45; display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden;">${escapeHtml(b.description)}</p>` : ''}
        <div class="rp-book-price-box" style="margin-top: auto;">
          ${hasPhysical ? `
            <div class="rp-book-price-row">
              <span style="color: var(--text-muted); font-weight: 700;"><i class="fa-solid fa-box"></i> Physical Copy</span>
              <strong style="color: var(--secondary);">₹${b.physicalPrice.toLocaleString('en-IN')}${b.stockQty <= 0 ? ' <span style="color:#dc2626; font-size:10px;">(Out of stock)</span>' : (b.stockQty < 10 ? ` <span style="color:#d97706; font-size:10px;">(Only ${b.stockQty} left!)</span>` : '')}</strong>
            </div>` : ''}
          ${hasVirtual ? `
            <div class="rp-book-price-row">
              <span style="color: var(--text-muted); font-weight: 700;"><i class="fa-solid fa-file-pdf" style="color:${b.virtualAvailable ? '#0d9488' : '#dc2626'};"></i> Virtual eBook</span>
              <strong style="color: ${b.virtualAvailable ? '#0d9488' : '#64748b'};">₹${b.virtualPrice.toLocaleString('en-IN')}${!b.virtualAvailable ? ' <span style="color:#dc2626; font-size:10px;">(Unavailable)</span>' : ''}</strong>
            </div>
            <div style="font-size:10.5px; color:var(--text-muted); font-weight:700; display:flex; justify-content:space-between; align-items:center; gap:6px; padding-top:2px;">
              <span><i class="fa-solid fa-clock" style="color:#0d9488;"></i> ${escapeHtml(formatBookVirtualValidityLabel(b))}</span>
              <span>${b.virtualDownloadable ? 'Watermarked PDF DL' : 'Website Reader'}</span>
            </div>` : ''}
        </div>
        <div style="display:flex; gap:6px; flex-wrap:wrap; margin-top: 2px;">
          ${hasSamplePreview && !unlockedVirtual ? `
            <button type="button" class="btn btn-outline btn-sm" style="flex:1 1 100%; font-size:11.5px; border-color:rgba(13,148,136,0.45); color:#0f766e;" onclick="openBookFreeSamplePreview('${safeBid}')">
              <i class="fa-solid fa-eye"></i> Free 3-Page Sample Preview
            </button>` : ''}
          ${unlockedVirtual ? `
            <button type="button" class="btn btn-success btn-sm" style="flex:1;" onclick="openPurchasedVirtualBook('${safeBid}')">
              <i class="fa-solid fa-book-open-reader"></i> Read eBook
            </button>` : ''}
          ${unlockedVirtual && b.virtualDownloadable ? `
            <button type="button" class="btn btn-outline btn-sm" style="font-size:11.5px; color:#047857; border-color:rgba(5,150,105,0.4);" onclick="downloadWatermarkedVirtualBook('${safeBid}')" title="Download Personalized Watermarked PDF">
              <i class="fa-solid fa-file-arrow-down"></i> PDF
            </button>` : ''}
          ${(!unlockedVirtual || hasPhysical) ? `
            <button type="button" class="btn btn-primary btn-sm" style="flex:1;" ${buyDisabled ? 'disabled' : ''} onclick="openBookCheckoutModal('${safeBid}')">
              <i class="fa-solid fa-cart-shopping"></i> ${escapeHtml(buyLabel)}
            </button>` : ''}
        </div>
      </article>`;
  }).join('');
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
    const fmt = String(o.formatType || o.formatChosen || o.FormatType || o.FormatChosen || 'virtual').toLowerCase();
    const isApprovedStatus = (sLow === 'approved' || sLow === 'delivered');
    const bookMeta = _bookStoreCatalogCache.find((b) => b.bookId === String(o.bookId || o.BookID || '').trim()) || null;
    const validityState = fmt === 'virtual'
      ? evaluateVirtualBookOrderValidity(o, portalState.currentUser, Date.now(), bookMeta)
      : { isBundled: false, isValid: true, validUntilYmd: '', reason: '' };
    const canReadVirtual = fmt === 'virtual' && isApprovedStatus && validityState.isValid;
    const isExpiredVirtual = fmt === 'virtual' && isApprovedStatus && !validityState.isValid;
    const amount = Number(o.amount ?? o.amountPaid ?? o.Amount ?? o.AmountPaid ?? 0) || 0;
    const couponCode = String(o.couponCode || o.CouponCode || '').trim();
    const discountAmt = Number(o.discountAmount ?? o.DiscountAmount ?? 0) || 0;
    const dlModeLabel = fmt === 'virtual'
      ? (bookMeta?.virtualDownloadable ? 'Website Reader + Download Allowed' : 'Website View-Only (No Download)')
      : '';

    const oid = String(o.orderId || o.OrderID || '').trim();
    const courierName = String(o.courierName || o.CourierName || '').trim();
    const trackingNo = String(o.trackingNumber || o.TrackingNumber || '').trim();
    const refundSt = String(o.refundStatus || o.RefundStatus || '').trim();
    const canRequestRefund = !refundSt && sLow !== 'rejected' && sLow !== 'refunded';

    return `
      <div style="padding: 12px 14px; border-radius: 12px; border: 1px solid var(--border); background: var(--background); display: flex; justify-content: space-between; align-items: center; flex-wrap: wrap; gap: 10px;">
        <div style="min-width: 0; flex: 1 1 240px;">
          <div style="display:flex; align-items:center; gap:8px; flex-wrap:wrap;">
            <strong style="font-size: 14px; color: var(--secondary);">${escapeHtml(o.bookTitle || o.BookTitle || 'Book Order')}</strong>
            <span style="font-size: 10.5px; font-weight: 800; padding: 2px 8px; border-radius: 6px; background: ${statusColor}1a; color: ${statusColor};">${escapeHtml(status)}</span>
            ${couponCode && couponCode !== '-' ? `<span style="font-size: 10px; font-weight: 800; padding: 2px 7px; border-radius: 6px; background: rgba(13,148,136,0.12); color: #0f766e;"><i class="fa-solid fa-ticket"></i> ${escapeHtml(couponCode)}${discountAmt > 0 ? ` (-₹${discountAmt})` : ''}</span>` : ''}
            ${refundSt ? `<span style="font-size: 10px; font-weight: 800; padding: 2px 7px; border-radius: 6px; background: rgba(217,119,6,0.14); color: #b45309;"><i class="fa-solid fa-rotate-left"></i> Refund: ${escapeHtml(refundSt)}</span>` : ''}
            ${fmt === 'virtual' && validityState.reason ? `<span style="font-size: 10px; font-weight: 800; padding: 2px 7px; border-radius: 6px; background: ${validityState.isValid ? 'rgba(37,99,235,0.12)' : 'rgba(220,38,38,0.12)'}; color: ${validityState.isValid ? '#1d4ed8' : '#dc2626'};"><i class="fa-solid ${validityState.isValid ? 'fa-clock' : 'fa-calendar-xmark'}"></i> ${escapeHtml(validityState.reason)}</span>` : ''}
          </div>
          <div style="font-size: 11.5px; color: var(--text-muted); margin-top: 4px; display:flex; gap:10px; flex-wrap:wrap; font-variant-numeric: tabular-nums;">
            <span>Order: <strong>${escapeHtml(oid)}</strong></span>
            <span>Format: <strong>${fmt === 'physical' ? 'Physical Copy' : (fmt === 'combo' ? 'Physical + Virtual Combo' : 'Virtual eBook')}</strong></span>
            <span>Paid: <strong>₹${amount.toLocaleString('en-IN')}</strong></span>
            <span>Ref: <strong>${escapeHtml(o.paymentRef || o.PaymentRef || '-')}</strong></span>
            ${dlModeLabel ? `<span>Mode: <strong>${escapeHtml(dlModeLabel)}</strong></span>` : ''}
          </div>
          ${courierName || trackingNo ? `<div style="font-size: 11.5px; color: #1d4ed8; margin-top: 4px; font-weight: 700;"><i class="fa-solid fa-truck-fast"></i> Courier: ${escapeHtml(courierName || 'Partner')} · Tracking ID: <code style="background:var(--surface); padding:1px 6px; border-radius:4px; border:1px solid var(--border);">${escapeHtml(trackingNo || '-')}</code></div>` : ''}
          ${o.shippingAddress || o.ShippingAddress ? `<div style="font-size: 11px; color: var(--text-muted); margin-top: 3px;"><i class="fa-solid fa-location-dot"></i> ${escapeHtml(o.shippingAddress || o.ShippingAddress)}</div>` : ''}
          ${o.adminNote || o.AdminNote ? `<div style="font-size: 11px; color: var(--primary); margin-top: 3px; font-weight: 700;"><i class="fa-solid fa-circle-info"></i> ${escapeHtml(o.adminNote || o.AdminNote)}</div>` : ''}
        </div>
        <div style="display:flex; gap:6px; flex-wrap:wrap; align-items:center;">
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
            <button type="button" class="btn btn-outline btn-sm" style="color:#b45309; border-color:rgba(217,119,6,0.4);" onclick="requestStudentBookRefund('${escapeHtml(oid)}')" title="Request Cancellation or Refund">
              <i class="fa-solid fa-rotate-left"></i> Refund / Cancel
            </button>` : ''}
          ${isExpiredVirtual ? `
            <button type="button" class="btn btn-secondary btn-sm" disabled title="${escapeHtml(validityState.reason || 'Validity Expired')}" style="opacity:0.7; cursor:not-allowed; color:#dc2626;">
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
  const roleLow = String(portalState.currentUser?.role || '').toLowerCase();
  if (!validOrder && roleLow !== 'admin' && roleLow !== 'superadmin') {
    return showToast('Purchase & verify this Virtual eBook to download.', 'error');
  }
  const rawUrl = String(validOrder?.virtualFileUrl || book?.virtualFileUrl || '').trim();
  if (!rawUrl || rawUrl === '-') return showToast('eBook PDF link missing.', 'error');
  showLoader(true, false, 'Stamping your digital watermark onto eBook PDF…');
  try {
    const norm = normalizeUniversalSourceUrl(rawUrl, 'pdf');
    const fetchUrl = buildProtectedMediaProxyUrl(norm.normalizedUrl || rawUrl, 'pdf');
    const resp = await fetch(fetchUrl, { credentials: 'same-origin' });
    if (!resp.ok) throw new Error('Could not fetch eBook PDF stream.');
    const rawBytes = new Uint8Array(await resp.arrayBuffer());
    await ensurePdfLib();
    const pdfLib = window.PDFLib;
    let outBytes = rawBytes;
    if (pdfLib && pdfLib.PDFDocument) {
      const pdfDoc = await pdfLib.PDFDocument.load(rawBytes, { ignoreEncryption: true });
      const font = await pdfDoc.embedFont(pdfLib.StandardFonts.HelveticaBold);
      const u = portalState.currentUser || {};
      const stampText = `RP SKILL LICENSED TO: ${u.name || 'Student'} | ${u.email || u.userId || ''} | ${u.mobile || u.phone || ''}`;
      const pages = pdfDoc.getPages();
      pages.forEach((p) => {
        const { width, height } = p.getSize();
        p.drawText(stampText.slice(0, 95), {
          x: 24,
          y: 14,
          size: 8.5,
          font,
          color: pdfLib.rgb(0.82, 0.14, 0.14),
          opacity: 0.72
        });
        p.drawText(stampText.slice(0, 70), {
          x: Math.max(24, width * 0.12),
          y: height * 0.48,
          size: 16,
          font,
          color: pdfLib.rgb(0.45, 0.5, 0.6),
          opacity: 0.16,
          rotate: pdfLib.degrees(32)
        });
      });
      outBytes = await pdfDoc.save();
    }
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
    showToast('Could not generate watermarked download. Try opening in the Website Reader.', 'error');
  } finally {
    showLoader(false, true);
  }
}
window.downloadWatermarkedVirtualBook = downloadWatermarkedVirtualBook;

export function downloadBookOrderGstInvoicePdf(orderId) {
  const cleanId = String(orderId || '').trim();
  const order = _bookOrdersCache.find((o) => String(o.orderId || o.OrderID || '').trim() === cleanId)
    || _adminBookOrdersList.find((o) => String(o.orderId || o.OrderID || '').trim() === cleanId);
  if (!order) return showToast('Order record not found for invoice.', 'error');
  const fmt = String(order.formatType || order.formatChosen || order.FormatType || 'virtual').toLowerCase();
  const grossAmt = Number(order.amount ?? order.amountPaid ?? order.Amount ?? order.AmountPaid ?? 0) || 0;
  const gst = computeGstInvoiceBreakdown(grossAmt, fmt === 'physical' ? 'physical_book' : 'virtual_ebook');
  const pdf = new jsPDF({ unit: 'mm', format: 'a4' });
  pdf.setFillColor(15, 23, 42);
  pdf.rect(0, 0, 210, 32, 'F');
  pdf.setTextColor(255, 255, 255);
  pdf.setFont('helvetica', 'bold');
  pdf.setFontSize(16);
  pdf.text('RP SKILL & RANJAN PATHSHALA', 14, 14);
  pdf.setFontSize(10);
  pdf.setFont('helvetica', 'normal');
  pdf.text('OFFICIAL TAX INVOICE (GST COMPLIANT)', 14, 21);
  pdf.text(`Invoice No: INV-${cleanId}`, 145, 14);
  pdf.text(`Date: ${formatLocalDate(order.createdAt || order.CreatedAt || new Date())}`, 145, 21);

  pdf.setTextColor(15, 23, 42);
  pdf.setFontSize(11);
  pdf.setFont('helvetica', 'bold');
  pdf.text('Billed To:', 14, 44);
  pdf.setFont('helvetica', 'normal');
  pdf.setFontSize(10);
  pdf.text(`Student: ${order.userName || order.UserName || portalState.currentUser?.name || 'Student'}`, 14, 51);
  pdf.text(`Email: ${order.userEmail || order.UserEmail || portalState.currentUser?.email || '-'}`, 14, 57);
  pdf.text(`Order Ref / UTR: ${order.paymentRef || order.PaymentRef || '-'}`, 14, 63);
  if (order.shippingAddress || order.ShippingAddress) {
    pdf.text(`Address: ${String(order.shippingAddress || order.ShippingAddress).slice(0, 85)}`, 14, 69);
  }

  let y = 82;
  pdf.setFillColor(241, 245, 249);
  pdf.rect(14, y, 182, 9, 'F');
  pdf.setFont('helvetica', 'bold');
  pdf.text('Item Description', 17, y + 6);
  pdf.text('HSN/SAC', 110, y + 6);
  pdf.text('GST Rate', 138, y + 6);
  pdf.text('Amount (INR)', 166, y + 6);
  y += 14;
  pdf.setFont('helvetica', 'normal');
  pdf.text(`${String(order.bookTitle || order.BookTitle || 'Book').slice(0, 48)} (${fmt.toUpperCase()})`, 17, y);
  pdf.text(gst.hsnOrSac, 110, y);
  pdf.text(`${gst.gstRatePercent}%`, 138, y);
  pdf.text(`Rs. ${gst.taxableAmount.toFixed(2)}`, 166, y);

  y += 14;
  pdf.line(14, y, 196, y);
  y += 8;
  pdf.text(`Taxable Value: Rs. ${gst.taxableAmount.toFixed(2)}`, 130, y);
  y += 6;
  pdf.text(`CGST (${(gst.gstRatePercent / 2).toFixed(0)}%): Rs. ${gst.cgstAmount.toFixed(2)}`, 130, y);
  y += 6;
  pdf.text(`SGST (${(gst.gstRatePercent / 2).toFixed(0)}%): Rs. ${gst.sgstAmount.toFixed(2)}`, 130, y);
  y += 8;
  pdf.setFont('helvetica', 'bold');
  pdf.setFontSize(12);
  pdf.text(`GRAND TOTAL: Rs. ${gst.grossTotal.toFixed(2)}`, 130, y);
  y += 16;
  pdf.setFontSize(9);
  pdf.setFont('helvetica', 'normal');
  pdf.setTextColor(100, 116, 139);
  pdf.text('Note: Printed books are GST-exempt (0% under HSN 4901). This is a computer-generated invoice.', 14, y);
  pdf.save(`RP_GST_Invoice_${cleanId}.pdf`);
  showToast('📄 Official GST Tax Invoice PDF downloaded!', 'success');
}
window.downloadBookOrderGstInvoicePdf = downloadBookOrderGstInvoicePdf;

export async function requestStudentBookRefund(orderId) {
  const cleanId = String(orderId || '').trim();
  if (!cleanId) return;
  const reason = window.prompt('Please enter your reason for cancellation / refund request:', 'Ordered by mistake / Need format change');
  if (reason === null) return;
  showLoader(true, false, 'Submitting refund request...');
  try {
    const res = await apiCall('requestBookRefund', { orderId: cleanId, reason: String(reason || '').trim() });
    showLoader(false, true);
    if (res && res.success) {
      _bookOrdersCache = _bookOrdersCache.map((o) =>
        String(o.orderId || o.OrderID) === cleanId ? { ...o, refundStatus: 'Requested', RefundStatus: 'Requested', refundReason: reason } : o
      );
      renderMyBookOrdersList();
      showToast(res.message || 'Refund request submitted for admin review!', 'success');
    } else {
      showToast(res?.message || 'Could not submit refund request.', 'error');
    }
  } finally {
    showLoader(false, true);
  }
}
window.requestStudentBookRefund = requestStudentBookRefund;

export async function openBookReviewsModal(bookId) {
  const cleanId = String(bookId || '').trim();
  const book = _bookStoreCatalogCache.find((b) => b.bookId === cleanId);
  const modal = document.getElementById('book-reviews-modal');
  const titleEl = document.getElementById('book-reviews-modal-title');
  const idEl = document.getElementById('book-review-target-id');
  const listEl = document.getElementById('book-reviews-list');
  const sumEl = document.getElementById('book-reviews-summary-bar');
  if (!modal || !book) return;
  if (idEl) idEl.value = cleanId;
  if (titleEl) titleEl.innerHTML = `<i class="fa-solid fa-star" style="color:#f59e0b;"></i> Reviews: ${escapeHtml(book.title)}`;
  if (listEl) listEl.innerHTML = `<div style="text-align:center; padding:16px; color:var(--text-muted);"><i class="fa-solid fa-spinner fa-spin"></i> Loading verified reviews...</div>`;
  modal.style.display = 'flex';
  try {
    const res = await apiCall('getBookReviews', { bookId: cleanId }, true);
    const reviews = (res && res.success && Array.isArray(res.reviews)) ? res.reviews : [];
    const avg = Number(res?.avgRating || 0);
    _bookReviewsCacheMap[cleanId] = { avg, count: reviews.length, reviews };
    if (sumEl) {
      sumEl.innerHTML = `
        <div><strong style="font-size:15px; color:var(--secondary);">${avg > 0 ? avg.toFixed(1) : 'New'} ★</strong> <span style="font-size:12px; color:var(--text-muted);">(${reviews.length} reader review${reviews.length === 1 ? '' : 's'})</span></div>
        <span style="font-size:11px; color:#059669; font-weight:700;"><i class="fa-solid fa-circle-check"></i> Verified buyers get a badge automatically</span>`;
    }
    if (listEl) {
      listEl.innerHTML = reviews.length === 0
        ? `<div style="text-align:center; padding:18px; color:var(--text-muted); font-size:12.5px;">No reviews yet. Be the first reader to rate this book!</div>`
        : reviews.map((rv) => `
          <div style="padding:10px 12px; border-radius:9px; border:1px solid var(--border); background:var(--surface);">
            <div style="display:flex; justify-content:space-between; align-items:center; gap:8px; flex-wrap:wrap;">
              <strong style="font-size:12.5px; color:var(--secondary);">${escapeHtml(rv.userName || 'Student')} ${rv.verifiedBuyer ? '<span style="font-size:10px; color:#059669; background:rgba(16,185,129,0.12); padding:1px 6px; border-radius:4px; margin-left:4px;"><i class="fa-solid fa-badge-check"></i> Verified Buyer</span>' : ''}</strong>
              <span style="color:#f59e0b; font-size:12px; font-weight:800;">${'★'.repeat(Math.max(1, Math.min(5, Number(rv.rating || 5))))}</span>
            </div>
            ${rv.reviewText ? `<p style="margin:5px 0 0 0; font-size:12px; color:var(--text-muted); line-height:1.45;">${escapeHtml(rv.reviewText)}</p>` : ''}
          </div>`).join('');
    }
    renderBookStoreGrid();
  } catch (_e) {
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
      showToast('⭐ Thank you! Your book review has been published.', 'success');
      openBookReviewsModal(bookId);
    } else {
      showToast(res?.message || 'Could not submit review.', 'error');
    }
  } finally {
    if (btn) btn.disabled = false;
  }
}
window.submitBookReview = submitBookReview;

export function openPurchasedVirtualBook(bookId, directUrl = '') {
  const cleanBookId = String(bookId || '').trim();
  const book = _bookStoreCatalogCache.find((b) => b.bookId === cleanBookId) ||
    (Array.isArray(portalState.booksCatalog) ? portalState.booksCatalog.find((b) => b.bookId === cleanBookId) : null);
  const roleLow = String(portalState.currentUser?.role || portalState.currentUser?.Role || 'user').toLowerCase().trim();
  const isAdminCaller = roleLow === 'admin' || roleLow === 'superadmin';
  const validOrder = getApprovedVirtualOrderForBook(cleanBookId);

  if (!isAdminCaller && !validOrder) {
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
    const includeBatch = Boolean(document.getElementById('book-checkout-include-batch')?.checked);
    const combo = computeComboBundleDiscount({
      hasPhysicalBook: true,
      hasVirtualBook: true,
      hasBatchPlan: includeBatch,
      subtotal: Number(book.physicalPrice || 0) + Number(book.virtualPrice || 0)
    });
    return combo.netAmount;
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
    const disAttr = c.eligibleNow ? '' : 'disabled title="Order amount below minimum"';
    return `
      <button type="button" ${disAttr}
        onclick="pickEligibleBookCoupon('${escapeHtml(c.code)}')"
        style="border:1.5px dashed ${isApplied ? '#059669' : '#0d9488'}; background:${isApplied ? 'rgba(16,185,129,0.14)' : 'var(--surface)'}; color:${isApplied ? '#047857' : '#0f766e'}; font-size:11px; font-weight:800; padding:4px 10px; border-radius:7px; cursor:${c.eligibleNow ? 'pointer' : 'not-allowed'}; opacity:${c.eligibleNow ? '1' : '0.6'}; display:inline-flex; align-items:center; gap:5px;">
        <i class="fa-solid ${isApplied ? 'fa-circle-check' : 'fa-tag'}"></i>
        <span>${escapeHtml(c.code)} · ${escapeHtml(c.benefitLabel)}</span>
        <span style="font-weight:600; opacity:0.82;">(${scopeTxt} · ${fmtBadge}${c.minAmount > 0 ? ` · Min ₹${c.minAmount}` : ''})</span>
      </button>`;
  }).join('');

  const otherFmtHtml = otherFormatCoupons.map((c) => {
    const reqFmtLabel = c.formatScope === 'PHYSICAL' ? 'Physical Copy' : 'Virtual eBook';
    return `
      <span style="border:1px dashed var(--border); background:var(--background); color:var(--text-muted); font-size:10.5px; font-weight:700; padding:3px 8px; border-radius:7px; display:inline-flex; align-items:center; gap:5px;" title="Switch format above to ${escapeHtml(reqFmtLabel)} to apply this coupon">
        <i class="fa-solid fa-ticket" style="opacity:0.7;"></i> ${escapeHtml(c.code)} (${escapeHtml(c.benefitLabel)} — Valid on ${escapeHtml(reqFmtLabel)})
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
    return;
  }
  upiInfo.style.display = 'block';
  const cfg = getResolvedFeeConfig();
  const upiId = String(cfg.upiId || portalState.feePaymentSettings?.upiId || portalState.portalSettings?.upiId || '').trim();
  const payeeName = String(cfg.payeeName || portalState.feePaymentSettings?.payeeName || 'Ranjan Pathshala').trim() || 'Ranjan Pathshala';
  const note = `RP Book: ${book?.title || 'Book Store'}`.slice(0, 60);
  const upiLink = upiId ? buildUpiPaymentLink(upiId, payeeName, amount, note) : '';
  const qrSrc = (upiId || cfg.qrImageUrl) ? buildQrCodeImgSrc(cfg, upiLink) : '';
  const safeQr = qrSrc ? rpSanitizeUrl(qrSrc, { allowDrive: true }) : '';
  const safeUpiLink = upiLink ? rpSanitizeUrl(upiLink) : '';

  if (upiId || safeQr) {
    upiInfo.innerHTML = `
      <div style="display:flex; gap:12px; align-items:center; flex-wrap:wrap;">
        ${safeQr ? `
          <div style="background:#fff; padding:6px; border-radius:10px; border:1px solid var(--border); flex-shrink:0;">
            <img src="${escapeHtml(safeQr)}" alt="UPI QR Code" style="width:96px; height:96px; object-fit:contain; display:block;" referrerpolicy="no-referrer">
          </div>` : ''}
        <div style="flex:1; min-width:190px; display:flex; flex-direction:column; gap:5px;">
          <div style="font-size:12px; font-weight:800; color:var(--secondary); display:flex; align-items:center; gap:6px;">
            <i class="fa-solid fa-qrcode" style="color:var(--primary);"></i>
            <span>Pay ₹${amount.toLocaleString('en-IN')} to ${escapeHtml(payeeName)}</span>
          </div>
          ${upiId ? `
            <div style="display:flex; align-items:center; gap:6px; flex-wrap:wrap;">
              <span style="font-size:11.5px; color:var(--text-muted);">UPI ID:</span>
              <code style="font-size:12px; font-weight:800; color:var(--primary); background:var(--surface); padding:2px 8px; border-radius:6px; border:1px solid var(--border); user-select:all;">${escapeHtml(upiId)}</code>
              <button type="button" class="btn btn-secondary btn-sm" style="padding:2px 8px; font-size:10.5px;" onclick="copyBookCheckoutUpiId('${escapeHtml(upiId)}')">
                <i class="fa-regular fa-copy"></i> Copy UPI ID
              </button>
            </div>` : ''}
          <div style="display:flex; gap:6px; flex-wrap:wrap; margin-top:2px;">
            ${safeUpiLink ? `
              <a href="${escapeHtml(safeUpiLink)}" class="btn btn-primary btn-sm" style="padding:4px 10px; font-size:11px; text-decoration:none;">
                <i class="fa-solid fa-mobile-screen-button"></i> Pay ₹${amount.toLocaleString('en-IN')} in UPI App
              </a>` : ''}
          </div>
          <div style="font-size:10.5px; color:var(--text-muted); line-height:1.35;">
            ${escapeHtml(cfg.paymentInstructions || 'Scan QR or pay to UPI ID above, then enter your 12-digit UTR / Transaction Ref below.')}
          </div>
        </div>
      </div>`;
  } else {
    upiInfo.innerHTML = `<i class="fa-solid fa-indian-rupee-sign" style="color: var(--primary);"></i> Complete payment via Ranjan Pathshala UPI / QR and enter your UTR / Transaction Reference below.`;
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

  if (totalEl) totalEl.textContent = `₹${Number(netPrice || 0).toLocaleString('en-IN')}`;
  if (badgeEl) {
    badgeEl.textContent = discountAmount > 0 ? `(MRP ₹${basePrice.toLocaleString('en-IN')} · Saved ₹${discountAmount.toLocaleString('en-IN')})` : '';
  }

  const isFreeNow = Number(netPrice || 0) <= 0;
  if (utrGroup) utrGroup.style.display = isFreeNow ? 'none' : 'block';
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
    }, { silent: true });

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

export function openBookCheckoutModal(bookId) {
  const book = _bookStoreCatalogCache.find((b) => b.bookId === String(bookId || '').trim());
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

  document.getElementById('book-checkout-id').value = book.bookId;
  document.getElementById('book-checkout-modal-title').innerHTML = `<i class="fa-solid fa-cart-shopping" style="color: var(--primary);"></i> Order: ${escapeHtml(book.title)}`;
  document.getElementById('book-checkout-summary').innerHTML = `
    <div style="font-size: 14px; font-weight: 800; color: var(--secondary);">${escapeHtml(book.title)}</div>
    <div style="font-size: 11.5px; color: var(--text-muted); margin-top: 2px;">By ${escapeHtml(book.author)} · ${escapeHtml(book.category)}</div>`;

  const unlockedVirtual = !!getApprovedVirtualOrderForBook(book.bookId);
  const defaultFmt = (unlockedVirtual && availableFormats.some((f) => f.key === 'physical'))
    ? 'physical'
    : availableFormats[0].key;
  _selectedCheckoutFormat = defaultFmt;

  const optsEl = document.getElementById('book-checkout-format-options');
  optsEl.innerHTML = formats.map((f) => {
    const isSel = f.key === _selectedCheckoutFormat;
    const isUnavailable = !f.available;
    const subMsg = f.key === 'physical'
      ? (isUnavailable ? 'Currently out of stock' : 'Printed copy delivered to your address')
      : (isUnavailable ? 'Virtual eBook format currently unavailable' : `Read directly inside portal PDF viewer · ${formatBookVirtualValidityLabel(book)}`);
    return `
      <label class="rp-book-format-option ${isSel ? 'is-selected' : ''} ${isUnavailable ? 'is-disabled' : ''}" data-fmt="${f.key}" ${isUnavailable ? '' : `onclick="onBookCheckoutFormatChange('${f.key}', '${escapeHtml(book.bookId)}')"`} style="${isUnavailable ? 'opacity:0.55; cursor:not-allowed;' : ''}">
        <span style="display:flex; align-items:center; gap:8px;">
          <input type="radio" name="book-checkout-fmt" value="${f.key}" ${isSel ? 'checked' : ''} ${isUnavailable ? 'disabled' : ''}>
          <span>
            <strong style="display:block; font-size:13px; color: var(--secondary);">${escapeHtml(f.label)}</strong>
            <small style="font-size:11px; color: ${isUnavailable ? '#dc2626' : 'var(--text-muted)'}; font-weight: ${isUnavailable ? '700' : '400'};">${escapeHtml(subMsg)}</small>
          </span>
        </span>
        <strong style="font-size: 14px; color: ${isUnavailable ? '#64748b' : 'var(--primary)'}; font-variant-numeric: tabular-nums;">₹${f.price.toLocaleString('en-IN')}</strong>
      </label>`;
  }).join('');

  const virtInfoBox = document.getElementById('book-checkout-virtual-info');
  if (virtInfoBox) {
    virtInfoBox.innerHTML = `<i class="fa-solid fa-bolt"></i> Virtual eBook opens directly inside the website reader upon approval · <strong>${escapeHtml(formatBookVirtualValidityLabel(book))}</strong> · ${book.virtualDownloadable ? 'PDF Download Enabled' : 'Website View-Only'}.`;
  }

  const nameEl = document.getElementById('book-ship-name');
  const phoneEl = document.getElementById('book-ship-phone');
  if (nameEl && !nameEl.value) nameEl.value = portalState.currentUser?.name || '';
  if (phoneEl && !phoneEl.value) phoneEl.value = portalState.currentUser?.phone || '';
  const utrEl = document.getElementById('book-checkout-utr');
  if (utrEl) utrEl.value = '';

  onBookCheckoutFormatChange(_selectedCheckoutFormat, book.bookId);
  const modal = document.getElementById('book-checkout-modal');
  if (modal) modal.style.display = 'flex';

  ensureBookStoreUpiFeeConfigLoaded().then(() => {
    updateBookCheckoutTotalDisplay(book);
  });

  if (_bookCouponsCache.length === 0) {
    apiCall('getBookCoupons', { includeInactive: false }, { silent: true })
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
  const batchBundleWrap = document.getElementById('book-checkout-batch-bundle-wrap');
  const isCombo = _selectedCheckoutFormat === 'combo';
  if (shipBox) shipBox.style.display = (_selectedCheckoutFormat === 'physical' || isCombo) ? 'flex' : 'none';
  if (virtBox) virtBox.style.display = (_selectedCheckoutFormat === 'virtual' || isCombo) ? 'block' : 'none';
  if (batchBundleWrap) batchBundleWrap.style.display = isCombo ? 'flex' : 'none';

  updateBookCheckoutTotalDisplay(book || null);
}

export function closeBookCheckoutModal() {
  const modal = document.getElementById('book-checkout-modal');
  if (modal) modal.style.display = 'none';
}

export async function submitBookStoreOrder() {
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
  let shippingPincode = '';

  if (formatType === 'physical' || formatType === 'combo') {
    shippingName = String(document.getElementById('book-ship-name')?.value || '').trim();
    shippingPhone = String(document.getElementById('book-ship-phone')?.value || '').trim();
    const addr = String(document.getElementById('book-ship-address')?.value || '').trim();
    shippingCity = String(document.getElementById('book-ship-city')?.value || '').trim();
    shippingPincode = String(document.getElementById('book-ship-pincode')?.value || '').trim();
    if (!shippingName || !shippingPhone || !addr || !shippingCity || !shippingPincode) {
      return showToast('Please fill all Physical Delivery Address fields.', 'error');
    }
    shippingAddress = `${addr}, ${shippingCity}`;
  }

  const btn = document.getElementById('book-checkout-submit-btn');
  if (btn) btn.disabled = true;
  showLoader(true, false, 'Submitting your book order...');

  try {
    const res = await apiCall('submitBookOrder', {
      bookId: book.bookId,
      formatType,
      formatChosen: formatType,
      couponCode: appliedCouponCode,
      paymentRef,
      shippingName,
      shippingPhone,
      shippingAddress,
      city: shippingCity,
      shippingCity,
      pincode: shippingPincode,
      shippingPincode
    });
    showLoader(false, true);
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
    showLoader(false, true);
    showToast('Network error while submitting book order.', 'error');
  } finally {
    showLoader(false, true);
    if (btn) btn.disabled = false;
  }
}

/* ==========================================================================
   ADMIN BOOK STORE MANAGER & BOOK COUPONS
   ========================================================================== */

let _adminBooksList = [];
let _adminBookOrdersList = [];
let _adminBookCouponsList = [];
let _adminBooksActiveSection = 'all';

export function switchAdminBooksSection(section = 'all', btnEl = null) {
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
    const active = b.getAttribute('data-books-sec') === _adminBooksActiveSection || (btnEl && b === btnEl);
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
  if (valDaysEl) valDaysEl.value = '365';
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
    const isLowStock = b.formatType !== 'virtual' && b.stockQty < 10;
    return `
    <tr>
      <td>
        <strong style="color: var(--secondary);">${escapeHtml(b.title)}</strong>
        <div style="font-size:11px; color:var(--text-muted);">${escapeHtml(b.author)} · ${escapeHtml(b.category)}</div>
      </td>
      <td>${escapeHtml(getBookFormatLabel(b.formatType))}</td>
      <td class="mono-num">${b.formatType !== 'virtual' ? `₹${b.physicalPrice} <span style="font-size:10px; font-weight:800; color:${isLowStock ? '#dc2626' : 'var(--text-muted)'};">(${b.stockQty}${isLowStock ? ' · LOW!' : ''})</span>` : '—'}</td>
      <td class="mono-num">${b.formatType !== 'physical' ? `₹${b.virtualPrice} ${b.virtualAvailable ? '<span style="font-size:10px;color:#059669;font-weight:700;">(Open)</span>' : '<span style="font-size:10px;color:#dc2626;font-weight:700;">(Unavailable)</span>'} <div style="font-size:10px;color:${b.virtualDownloadable ? '#0284c7' : '#64748b'};font-weight:700;">${b.virtualDownloadable ? 'Download Allowed' : 'Website View-Only'} · ${escapeHtml(formatBookVirtualValidityLabel(b))}</div>` : '—'}</td>
      <td>${b.isActive ? '<span style="color:#059669; font-weight:800;">Active</span>' : '<span style="color:#dc2626; font-weight:800;">Hidden</span>'}</td>
      <td style="white-space: nowrap;">
        <button type="button" class="btn btn-outline btn-sm" onclick="editAdminBook('${escapeHtml(b.bookId)}')"><i class="fa-solid fa-pen"></i> Edit</button>
        <button type="button" class="btn btn-danger btn-sm" onclick="deleteAdminBook('${escapeHtml(b.bookId)}')"><i class="fa-solid fa-trash"></i></button>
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
  const filtered = _adminBookOrdersList.filter((o) => {
    const st = String(o.status || o.Status || 'Pending').trim().toLowerCase();
    if (statusFilter !== 'all' && st !== statusFilter) return false;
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
    return `
      <tr>
        <td class="mono-num" style="font-size:11.5px; font-weight:700;">${escapeHtml(oid)}</td>
        <td>
          <strong>${escapeHtml(o.userName || o.UserName || '')}</strong>
          <div style="font-size:11px; color:var(--text-muted);">${escapeHtml(o.userEmail || o.UserEmail || '')}</div>
        </td>
        <td>
          <strong>${escapeHtml(o.bookTitle || o.BookTitle || '')}</strong>
          <div style="font-size:11px; color:var(--text-muted);">${fmt === 'physical' ? 'Physical Copy' : (fmt === 'combo' ? 'Physical + Virtual Combo' : 'Virtual eBook')} · ₹${amt}${couponCode && couponCode !== '-' ? ` · ${escapeHtml(couponCode)}` : ''}</div>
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
  const cleanId = String(orderId || '').trim();
  const courierName = String(document.getElementById(`courier-name-${cleanId}`)?.value || '').trim();
  const trackingNumber = String(document.getElementById(`tracking-no-${cleanId}`)?.value || '').trim();
  if (!courierName && !trackingNumber) return showToast('Enter courier partner or tracking ID first.', 'warning');
  showLoader(true, false, 'Saving courier tracking details...');
  try {
    const res = await apiCall('saveBookOrderTracking', { orderId: cleanId, courierName, trackingNumber });
    showLoader(false, true);
    if (res && res.success) {
      _adminBookOrdersList = _adminBookOrdersList.map((o) =>
        String(o.orderId || o.OrderID) === cleanId ? { ...o, courierName, trackingNumber, status: 'Shipped', Status: 'Shipped' } : o
      );
      filterAdminBookOrders();
      showToast(`🚚 Courier tracking saved for ${cleanId}!`, 'success');
    } else {
      showToast(res?.message || 'Could not save tracking info.', 'error');
    }
  } finally {
    showLoader(false, true);
  }
}
window.saveAdminBookOrderTracking = saveAdminBookOrderTracking;

export async function reviewAdminBookRefund(orderId, decision) {
  const cleanId = String(orderId || '').trim();
  showLoader(true, false, `Marking refund ${decision}...`);
  try {
    const res = await apiCall('reviewBookRefund', { orderId: cleanId, decision });
    showLoader(false, true);
    if (res && res.success) {
      _adminBookOrdersList = _adminBookOrdersList.map((o) =>
        String(o.orderId || o.OrderID) === cleanId ? { ...o, refundStatus: decision, status: decision === 'Approved' ? 'Refunded' : o.status } : o
      );
      filterAdminBookOrders();
      showToast(`Refund request for ${cleanId} marked ${decision}.`, 'success');
    } else {
      showToast(res?.message || 'Could not update refund status.', 'error');
    }
  } finally {
    showLoader(false, true);
  }
}
window.reviewAdminBookRefund = reviewAdminBookRefund;

export function onAdminBookCouponScopeChange() {
  const scope = String(document.getElementById('admin-book-coupon-scope')?.value || 'ALL').toUpperCase();
  const wrap = document.getElementById('admin-book-coupon-books-wrapper');
  if (wrap) wrap.style.display = scope === 'SPECIFIC' ? 'block' : 'none';
}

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
      c.validUntil ? `Exp: ${c.validUntil}` : 'No expiry'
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
          <div style="margin-top:3px; font-weight:800; color:#059669;" class="mono-num">Rev: ₹${stat.revenueGenerated.toLocaleString('en-IN')} · Disc: ₹${stat.totalDiscountGiven.toLocaleString('en-IN')}</div>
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

  showLoader(true, false, 'Saving book coupon...');
  try {
    const res = await apiCall('saveBookCoupons', { coupons: nextList });
    showLoader(false, true);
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
  } finally {
    showLoader(false, true);
  }
}

export async function deleteAdminBookCoupon(code) {
  const cleanCode = String(code || '').trim().toUpperCase();
  if (!cleanCode) return;
  const nextList = _adminBookCouponsList.filter((c) => c.code !== cleanCode);
  showLoader(true, false, 'Removing coupon...');
  try {
    const res = await apiCall('saveBookCoupons', { coupons: nextList });
    showLoader(false, true);
    if (res && res.success) {
      _adminBookCouponsList = (Array.isArray(res.coupons) ? res.coupons : nextList).map(normalizeBookCouponRecord);
      _bookCouponsCache = _adminBookCouponsList;
      portalState.bookCoupons = _adminBookCouponsList;
      renderAdminBookCouponsTable();
      showToast(`Book coupon "${cleanCode}" deleted.`, 'success');
    } else {
      showToast(res?.message || 'Could not remove coupon.', 'error');
    }
  } finally {
    showLoader(false, true);
  }
}

export async function renderAdminBooksManager(silentBackground = false) {
  toggleAdminBookFormatFields();
  updateAdminBookCoverPreview();
  onAdminBookCouponScopeChange();
  const booksTbody = document.getElementById('admin-books-table-body');
  const ordersTbody = document.getElementById('admin-book-orders-table-body');
  const isInitialAdminBooksLoad = _adminBooksList.length === 0 && _adminBookOrdersList.length === 0;
  if (booksTbody && _adminBooksList.length === 0) booksTbody.innerHTML = `<tr><td colspan="6" style="text-align:center; padding:18px; color:var(--text-muted);"><i class="fa-solid fa-spinner fa-spin"></i> Loading books...</td></tr>`;
  if (ordersTbody && _adminBookOrdersList.length === 0) ordersTbody.innerHTML = `<tr><td colspan="7" style="text-align:center; padding:18px; color:var(--text-muted);"><i class="fa-solid fa-spinner fa-spin"></i> Loading orders...</td></tr>`;

  const useSilentFetch = Boolean(silentBackground) || !isInitialAdminBooksLoad;
  try {
    const [bRes, oRes, cRes] = await Promise.all([
      apiCall('getBooks', { includeInactive: true }, useSilentFetch),
      apiCall('getBookOrders', { scope: 'all' }, true),
      apiCall('getBookCoupons', { includeInactive: true }, true)
    ]);
    _adminBooksList = (bRes && bRes.success && Array.isArray(bRes.books)) ? bRes.books.map(normalizeBookRecord) : [];
    portalState.booksCatalog = _adminBooksList;
    _adminBookOrdersList = (oRes && oRes.success && Array.isArray(oRes.orders)) ? oRes.orders : [];
    const rawCoupons = (cRes && cRes.success && Array.isArray(cRes.coupons))
      ? cRes.coupons
      : ((bRes && Array.isArray(bRes.bookCoupons)) ? bRes.bookCoupons : []);
    _adminBookCouponsList = rawCoupons.map(normalizeBookCouponRecord).filter((c) => c.code);
    _bookCouponsCache = _adminBookCouponsList;
    portalState.bookCoupons = _adminBookCouponsList;
  } catch (e) {
    console.warn('Admin books manager load failed:', e);
  }

  const totalEl = document.getElementById('admin-books-kpi-total');
  const activeEl = document.getElementById('admin-books-kpi-active');
  const pendingEl = document.getElementById('admin-books-kpi-pending-orders');
  const revEl = document.getElementById('admin-books-kpi-revenue');
  const activeCount = _adminBooksList.filter((b) => b.isActive).length;
  const pendingCount = _adminBookOrdersList.filter((o) => String(o.status || o.Status || 'Pending').toLowerCase() === 'pending').length;
  const approvedRev = _adminBookOrdersList
    .filter((o) => ['approved', 'shipped', 'delivered'].includes(String(o.status || o.Status || '').toLowerCase()))
    .reduce((sum, o) => sum + (Number(o.amount ?? o.amountPaid ?? o.Amount ?? o.AmountPaid ?? 0) || 0), 0);
  if (totalEl) totalEl.textContent = String(_adminBooksList.length);
  if (activeEl) activeEl.textContent = String(activeCount);
  if (pendingEl) pendingEl.textContent = String(pendingCount);
  if (revEl) revEl.textContent = `₹${approvedRev.toLocaleString('en-IN')}`;

  filterAdminBooksCatalog();
  filterAdminBookOrders();
  renderAdminBookCouponBooksChecklist([]);
  renderAdminBookCouponsTable();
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
  setVal('admin-book-virtual-validity-days', String(b.virtualValidityDays > 0 ? b.virtualValidityDays : 365));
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
  const isActStr = String(document.getElementById('admin-book-is-active')?.value || 'YES').toUpperCase();
  const virtAvailStr = String(document.getElementById('admin-book-virtual-available')?.value || 'YES').toUpperCase();
  const virtDlStr = String(document.getElementById('admin-book-virtual-downloadable')?.value || 'NO').toUpperCase();
  const rawValMode = String(document.getElementById('admin-book-virtual-validity-mode')?.value || 'LIFETIME').toUpperCase();
  const virtualValidityMode = (rawValMode === 'DAYS' || rawValMode === 'DATE') ? rawValMode : 'LIFETIME';
  const virtualValidityDays = virtualValidityMode === 'DAYS'
    ? Math.max(1, parseInt(String(document.getElementById('admin-book-virtual-validity-days')?.value || '365'), 10) || 365)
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
  if ((payload.formatType === 'virtual' || payload.formatType === 'both') && virtualValidityMode === 'DATE' && !virtualValidityDate) {
    return showToast('Please select a Valid Till Date for the Virtual eBook.', 'error');
  }

  showLoader(true, false, 'Saving book...');
  try {
    const res = await apiCall('saveBook', payload);
    showLoader(false, true);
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
  } finally {
    showLoader(false, true);
  }
}

export async function deleteAdminBook(bookId) {
  if (!bookId) return;
  showLoader(true, false, 'Deleting book...');
  try {
    const res = await apiCall('deleteBook', { bookId, id: bookId });
    showLoader(false, true);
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
  } finally {
    showLoader(false, true);
  }
}

export async function updateAdminBookOrderStatus(orderId, status) {
  if (!orderId || !status) return;
  showLoader(true, false, `Updating order to ${status}...`);
  try {
    const res = await apiCall('updateBookOrderStatus', { orderId, status });
    showLoader(false, true);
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
  } finally {
    showLoader(false, true);
  }
}
