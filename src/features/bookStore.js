import { portalState } from '../core/state.ts';
import {
  apiCall,
  showToast,
  showLoader
} from './apiAndCore.js';
import { escapeHtml, rpSanitizeUrl } from '../utils/formatting.ts';

let _bookStoreCatalogCache = [];
let _bookOrdersCache = [];
let _activeBookFilter = 'all';
let _selectedCheckoutFormat = 'virtual';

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
  const activeFlag = rawAct !== false && String(rawAct).toUpperCase().trim() !== 'NO' && String(rawAct).toLowerCase().trim() !== 'false';
  const rawVirt = String(raw.virtualFileUrl || raw.virtualPdfUrl || raw.VirtualFileUrl || raw.VirtualPdfUrl || '').trim();
  const rawCov = String(raw.coverUrl || raw.CoverUrl || '').trim();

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
    stockQty,
    isActive: activeFlag
  };
}

export function getBookAvailableFormats(book) {
  const b = normalizeBookRecord(book);
  const out = [];
  if (b.formatType === 'physical' || b.formatType === 'both') {
    out.push({ key: 'physical', label: 'Physical Printed Book', price: b.physicalPrice });
  }
  if (b.formatType === 'virtual' || b.formatType === 'both') {
    out.push({ key: 'virtual', label: 'Virtual eBook (Instant PDF)', price: b.virtualPrice });
  }
  return out;
}

function getApprovedVirtualOrderForBook(bookId) {
  const id = String(bookId || '').trim();
  const myEmail = String(portalState.currentUser?.email || '').toLowerCase().trim();
  return _bookOrdersCache.find((o) => {
    const oEmail = String(o.userEmail || o.UserEmail || '').toLowerCase().trim();
    const oBookId = String(o.bookId || o.BookID || '').trim();
    const oFmt = String(o.formatType || o.formatChosen || o.FormatType || o.FormatChosen || '').toLowerCase().trim();
    const oStatus = String(o.status || o.Status || '').toLowerCase().trim();
    return oBookId === id && oEmail === myEmail && oFmt === 'virtual' && (oStatus === 'approved' || oStatus === 'delivered');
  }) || null;
}

export async function loadAndRenderBookStore(forceRefresh = false) {
  const grid = document.getElementById('books-catalog-grid');
  if (grid && (_bookStoreCatalogCache.length === 0 || forceRefresh)) {
    grid.innerHTML = `<div style="grid-column: 1 / -1; text-align: center; padding: 32px; color: var(--text-muted);"><i class="fa-solid fa-spinner fa-spin"></i> Loading RP Book Store...</div>`;
  }

  try {
    const [booksRes, ordersRes] = await Promise.all([
      apiCall('getBooks', { includeInactive: false }, { silent: true }),
      portalState.currentUser?.email ? apiCall('getBookOrders', { scope: 'mine' }, { silent: true }) : Promise.resolve({ success: true, orders: [] })
    ]);

    if (booksRes && booksRes.success && Array.isArray(booksRes.books)) {
      _bookStoreCatalogCache = booksRes.books.map(normalizeBookRecord).filter((b) => b.isActive);
      portalState.booksCatalog = _bookStoreCatalogCache;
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

  const query = String(document.getElementById('books-search-input')?.value || '').toLowerCase().trim();
  const filtered = _bookStoreCatalogCache.filter((b) => {
    if (_activeBookFilter === 'physical' && b.formatType !== 'physical' && b.formatType !== 'both') return false;
    if (_activeBookFilter === 'virtual' && b.formatType !== 'virtual' && b.formatType !== 'both') return false;
    if (query) {
      const hay = `${b.title} ${b.author} ${b.category} ${b.description}`.toLowerCase();
      if (!hay.includes(query)) return false;
    }
    return true;
  });

  if (filtered.length === 0) {
    grid.innerHTML = `
      <div style="grid-column: 1 / -1; text-align: center; padding: 36px 16px; border: 1px dashed var(--border); border-radius: 12px; color: var(--text-muted);">
        <i class="fa-solid fa-book-open" style="font-size: 28px; opacity: 0.45; margin-bottom: 8px; display: block;"></i>
        <strong>No books match this filter yet.</strong>
        <div style="font-size: 12px; margin-top: 4px;">Check back soon or switch the format filter above.</div>
      </div>`;
    return;
  }

  grid.innerHTML = filtered.map((b) => {
    const safeCover = b.coverUrl ? rpSanitizeUrl(b.coverUrl, { allowDrive: true }) : '';
    const unlockedVirtual = getApprovedVirtualOrderForBook(b.bookId);
    const hasPhysical = b.formatType === 'physical' || b.formatType === 'both';
    const hasVirtual = b.formatType === 'virtual' || b.formatType === 'both';
    const outOfStockPhysical = hasPhysical && !hasVirtual && b.stockQty <= 0;

    return `
      <article class="rp-book-card">
        <div class="rp-book-cover">
          ${safeCover
            ? `<img src="${escapeHtml(safeCover)}" alt="${escapeHtml(b.title)}" loading="lazy" referrerpolicy="no-referrer" onerror="this.style.display='none'; this.nextElementSibling.style.display='flex';">
               <div style="display:none; flex-direction:column; align-items:center; gap:6px; color: var(--primary);"><i class="fa-solid fa-book" style="font-size:34px;"></i><span style="font-size:10px; font-weight:700;">RP Book</span></div>`
            : `<div style="display:flex; flex-direction:column; align-items:center; gap:6px; color: var(--primary);"><i class="fa-solid fa-book-bookmark" style="font-size:36px;"></i><span style="font-size:10.5px; font-weight:800; color: var(--text-muted);">${escapeHtml(b.category)}</span></div>`
          }
        </div>
        <div style="display:flex; justify-content:space-between; align-items:center; gap:6px; flex-wrap:wrap;">
          <span style="font-size: 10.5px; font-weight: 800; color: var(--primary);">${escapeHtml(b.category)}</span>
          <span style="font-size: 10px; font-weight: 700; color: var(--text-muted);">${escapeHtml(getBookFormatLabel(b.formatType))}</span>
        </div>
        <h3 style="margin: 0; font-size: 14.5px; font-weight: 800; color: var(--secondary); line-height: 1.3;">${escapeHtml(b.title)}</h3>
        <div style="font-size: 11.5px; color: var(--text-muted); font-weight: 600;">By ${escapeHtml(b.author)}</div>
        ${b.description ? `<p style="margin: 0; font-size: 12px; color: var(--text-muted); line-height: 1.45; display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden;">${escapeHtml(b.description)}</p>` : ''}
        <div class="rp-book-price-box" style="margin-top: auto;">
          ${hasPhysical ? `
            <div class="rp-book-price-row">
              <span style="color: var(--text-muted); font-weight: 700;"><i class="fa-solid fa-box"></i> Physical Copy</span>
              <strong style="color: var(--secondary);">₹${b.physicalPrice.toLocaleString('en-IN')}${b.stockQty <= 0 ? ' <span style="color:#dc2626; font-size:10px;">(Out of stock)</span>' : ''}</strong>
            </div>` : ''}
          ${hasVirtual ? `
            <div class="rp-book-price-row">
              <span style="color: var(--text-muted); font-weight: 700;"><i class="fa-solid fa-file-pdf" style="color:#0d9488;"></i> Virtual eBook</span>
              <strong style="color: #0d9488;">₹${b.virtualPrice.toLocaleString('en-IN')}</strong>
            </div>` : ''}
        </div>
        <div style="display:flex; gap:6px; flex-wrap:wrap; margin-top: 2px;">
          ${unlockedVirtual ? `
            <button type="button" class="btn btn-success btn-sm" style="flex:1;" onclick="openPurchasedVirtualBook('${escapeHtml(b.bookId)}')">
              <i class="fa-solid fa-book-open-reader"></i> Read eBook
            </button>` : ''}
          ${(!unlockedVirtual || hasPhysical) ? `
            <button type="button" class="btn btn-primary btn-sm" style="flex:1;" ${outOfStockPhysical ? 'disabled' : ''} onclick="openBookCheckoutModal('${escapeHtml(b.bookId)}')">
              <i class="fa-solid fa-cart-shopping"></i> ${unlockedVirtual ? 'Buy Physical' : (outOfStockPhysical ? 'Out of Stock' : 'Buy Book')}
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
    const fmt = String(o.formatType || o.FormatType || 'virtual').toLowerCase();
    const canReadVirtual = fmt === 'virtual' && (sLow === 'approved' || sLow === 'delivered');
    const amount = Number(o.amount ?? o.Amount ?? 0) || 0;

    return `
      <div style="padding: 12px 14px; border-radius: 12px; border: 1px solid var(--border); background: var(--background); display: flex; justify-content: space-between; align-items: center; flex-wrap: wrap; gap: 10px;">
        <div style="min-width: 0; flex: 1 1 240px;">
          <div style="display:flex; align-items:center; gap:8px; flex-wrap:wrap;">
            <strong style="font-size: 14px; color: var(--secondary);">${escapeHtml(o.bookTitle || o.BookTitle || 'Book Order')}</strong>
            <span style="font-size: 10.5px; font-weight: 800; padding: 2px 8px; border-radius: 6px; background: ${statusColor}1a; color: ${statusColor};">${escapeHtml(status)}</span>
          </div>
          <div style="font-size: 11.5px; color: var(--text-muted); margin-top: 4px; display:flex; gap:10px; flex-wrap:wrap; font-variant-numeric: tabular-nums;">
            <span>Order: <strong>${escapeHtml(o.orderId || o.OrderID || '')}</strong></span>
            <span>Format: <strong>${fmt === 'physical' ? 'Physical Copy' : 'Virtual eBook'}</strong></span>
            <span>Paid: <strong>₹${amount.toLocaleString('en-IN')}</strong></span>
            <span>Ref: <strong>${escapeHtml(o.paymentRef || o.PaymentRef || '-')}</strong></span>
          </div>
          ${o.shippingAddress || o.ShippingAddress ? `<div style="font-size: 11px; color: var(--text-muted); margin-top: 3px;"><i class="fa-solid fa-location-dot"></i> ${escapeHtml(o.shippingAddress || o.ShippingAddress)}</div>` : ''}
          ${o.adminNote || o.AdminNote ? `<div style="font-size: 11px; color: var(--primary); margin-top: 3px; font-weight: 700;"><i class="fa-solid fa-circle-info"></i> ${escapeHtml(o.adminNote || o.AdminNote)}</div>` : ''}
        </div>
        <div>
          ${canReadVirtual ? `
            <button type="button" class="btn btn-success btn-sm" onclick="openPurchasedVirtualBook('${escapeHtml(o.bookId || o.BookID || '')}', '${escapeHtml(o.virtualFileUrl || '')}')">
              <i class="fa-solid fa-file-pdf"></i> Open Virtual eBook
            </button>` : ''}
        </div>
      </div>`;
  }).join('');
}

export function openPurchasedVirtualBook(bookId, directUrl = '') {
  const book = _bookStoreCatalogCache.find((b) => b.bookId === String(bookId || '').trim());
  const url = String(directUrl || book?.virtualFileUrl || '').trim();
  const title = book?.title || 'Virtual eBook';
  if (!url) {
    showToast('Virtual eBook PDF link is not configured yet. Please contact Admin.', 'error');
    return;
  }
  if (typeof window.openPdfModal === 'function') {
    window.openPdfModal(title, url, true, 'BOOK', book?.bookId || bookId);
  } else {
    const safe = rpSanitizeUrl(url, { allowDrive: true });
    if (safe) window.location.assign(safe);
  }
}

export function openBookCheckoutModal(bookId) {
  const book = _bookStoreCatalogCache.find((b) => b.bookId === String(bookId || '').trim());
  if (!book) {
    showToast('Book details not found.', 'error');
    return;
  }
  const formats = getBookAvailableFormats(book);
  if (formats.length === 0) {
    showToast('This book is currently unavailable for purchase.', 'error');
    return;
  }

  document.getElementById('book-checkout-id').value = book.bookId;
  document.getElementById('book-checkout-modal-title').innerHTML = `<i class="fa-solid fa-cart-shopping" style="color: var(--primary);"></i> Order: ${escapeHtml(book.title)}`;
  document.getElementById('book-checkout-summary').innerHTML = `
    <div style="font-size: 14px; font-weight: 800; color: var(--secondary);">${escapeHtml(book.title)}</div>
    <div style="font-size: 11.5px; color: var(--text-muted); margin-top: 2px;">By ${escapeHtml(book.author)} · ${escapeHtml(book.category)}</div>`;

  const unlockedVirtual = !!getApprovedVirtualOrderForBook(book.bookId);
  const defaultFmt = (unlockedVirtual && formats.some((f) => f.key === 'physical')) ? 'physical' : formats[0].key;
  _selectedCheckoutFormat = defaultFmt;

  const optsEl = document.getElementById('book-checkout-format-options');
  optsEl.innerHTML = formats.map((f) => {
    const isSel = f.key === _selectedCheckoutFormat;
    const isOut = f.key === 'physical' && book.stockQty <= 0;
    return `
      <label class="rp-book-format-option ${isSel ? 'is-selected' : ''}" data-fmt="${f.key}" onclick="onBookCheckoutFormatChange('${f.key}', '${escapeHtml(book.bookId)}')">
        <span style="display:flex; align-items:center; gap:8px;">
          <input type="radio" name="book-checkout-fmt" value="${f.key}" ${isSel ? 'checked' : ''} ${isOut ? 'disabled' : ''}>
          <span>
            <strong style="display:block; font-size:13px; color: var(--secondary);">${escapeHtml(f.label)}</strong>
            <small style="font-size:11px; color: var(--text-muted);">${f.key === 'physical' ? (isOut ? 'Currently out of stock' : 'Printed copy delivered to your address') : 'Read directly inside portal PDF viewer'}</small>
          </span>
        </span>
        <strong style="font-size: 14px; color: var(--primary); font-variant-numeric: tabular-nums;">₹${f.price.toLocaleString('en-IN')}</strong>
      </label>`;
  }).join('');

  // Prefill user name/phone for shipping convenience
  const nameEl = document.getElementById('book-ship-name');
  const phoneEl = document.getElementById('book-ship-phone');
  if (nameEl && !nameEl.value) nameEl.value = portalState.currentUser?.name || '';
  if (phoneEl && !phoneEl.value) phoneEl.value = portalState.currentUser?.phone || '';
  const utrEl = document.getElementById('book-checkout-utr');
  if (utrEl) utrEl.value = '';

  const upiInfo = document.getElementById('book-checkout-upi-info');
  const upiId = portalState.feePaymentSettings?.upiId || portalState.portalSettings?.upiId || '';
  if (upiInfo) {
    upiInfo.innerHTML = upiId
      ? `<i class="fa-solid fa-qrcode" style="color: var(--primary);"></i> Pay via UPI ID: <strong>${escapeHtml(upiId)}</strong> and enter the UTR / Transaction Ref below.`
      : `<i class="fa-solid fa-indian-rupee-sign" style="color: var(--primary);"></i> Complete payment via Ranjan Pathshala UPI / QR and enter your UTR / Transaction Reference below.`;
  }

  onBookCheckoutFormatChange(_selectedCheckoutFormat, book.bookId);
  const modal = document.getElementById('book-checkout-modal');
  if (modal) modal.style.display = 'flex';
}

export function onBookCheckoutFormatChange(fmtKey, bookId) {
  _selectedCheckoutFormat = String(fmtKey || 'virtual').toLowerCase();
  const book = _bookStoreCatalogCache.find((b) => b.bookId === String(bookId || document.getElementById('book-checkout-id')?.value || '').trim());
  document.querySelectorAll('#book-checkout-format-options .rp-book-format-option').forEach((el) => {
    const isMatch = el.getAttribute('data-fmt') === _selectedCheckoutFormat;
    el.classList.toggle('is-selected', isMatch);
    const radio = el.querySelector('input[type="radio"]');
    if (radio) radio.checked = isMatch;
  });

  const shipBox = document.getElementById('book-checkout-shipping-fields');
  const virtBox = document.getElementById('book-checkout-virtual-info');
  if (shipBox) shipBox.style.display = _selectedCheckoutFormat === 'physical' ? 'flex' : 'none';
  if (virtBox) virtBox.style.display = _selectedCheckoutFormat === 'virtual' ? 'block' : 'none';

  const price = book ? (_selectedCheckoutFormat === 'physical' ? book.physicalPrice : book.virtualPrice) : 0;
  const totalEl = document.getElementById('book-checkout-total-price');
  if (totalEl) totalEl.textContent = `₹${Number(price || 0).toLocaleString('en-IN')}`;
}

export function closeBookCheckoutModal() {
  const modal = document.getElementById('book-checkout-modal');
  if (modal) modal.style.display = 'none';
}

export async function submitBookStoreOrder() {
  const bookId = String(document.getElementById('book-checkout-id')?.value || '').trim();
  const book = _bookStoreCatalogCache.find((b) => b.bookId === bookId);
  if (!book) return showToast('Book not found.', 'error');

  const formatType = _selectedCheckoutFormat === 'physical' ? 'physical' : 'virtual';
  const paymentRef = String(document.getElementById('book-checkout-utr')?.value || '').trim();
  if (!paymentRef) return showToast('Please enter your UPI / Payment Reference ID.', 'error');

  let shippingName = '';
  let shippingPhone = '';
  let shippingAddress = '';
  let shippingCity = '';
  let shippingPincode = '';

  if (formatType === 'physical') {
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
  showLoader(true, 'Submitting your book order...');

  try {
    const res = await apiCall('submitBookOrder', {
      bookId: book.bookId,
      formatType,
      formatChosen: formatType,
      paymentRef,
      shippingName,
      shippingPhone,
      shippingAddress,
      city: shippingCity,
      shippingCity,
      pincode: shippingPincode,
      shippingPincode
    });
    if (res && res.success) {
      showToast(res.message || 'Book order submitted successfully!', 'success');
      closeBookCheckoutModal();
      await loadAndRenderBookStore(true);
      const ordersTab = document.querySelector('#books-format-filter-bar .subtab-btn[data-book-filter="orders"]');
      filterBookStoreCatalog('orders', ordersTab);
    } else {
      showToast(res?.message || res?.error || 'Could not place book order.', 'error');
    }
  } catch (e) {
    showToast('Network error while submitting book order.', 'error');
  } finally {
    showLoader(false);
    if (btn) btn.disabled = false;
  }
}

/* ==========================================================================
   ADMIN BOOK STORE MANAGER
   ========================================================================== */

let _adminBooksList = [];
let _adminBookOrdersList = [];
let _adminBooksActiveSection = 'all';

export function switchAdminBooksSection(section = 'all', btnEl = null) {
  _adminBooksActiveSection = section || 'all';
  const secIds = {
    form: 'admin-books-sec-form',
    catalog: 'admin-books-sec-catalog',
    orders: 'admin-books-sec-orders'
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
  const safeUrl = rawUrl ? rpSanitizeUrl(resolveBookCoverUrl(rawUrl)) : '';
  if (safeUrl) {
    box.innerHTML = `<img src="${escapeHtml(safeUrl)}" alt="Book Cover Preview" style="width:100%; height:100%; object-fit:cover; border-radius:8px;" onerror="this.parentElement.innerHTML='<i class=\\'fa-solid fa-image\\' style=\\'font-size:22px;opacity:0.45;\\'></i><span style=\\'font-size:10px;color:var(--text-muted);\\'>Preview Unavailable</span>';">`;
  } else {
    box.innerHTML = '<i class="fa-solid fa-book-open" style="font-size: 26px; opacity: 0.45;"></i><span style="font-size: 10.5px; color: var(--text-muted);">Paste Cover URL</span>';
  }
}
window.updateAdminBookCoverPreview = updateAdminBookCoverPreview;

export function toggleAdminBookFormatFields() {
  const fmt = String(document.getElementById('admin-book-format-type')?.value || 'both').toLowerCase();
  const physGroup = document.getElementById('admin-book-physical-fields');
  const virtGroup = document.getElementById('admin-book-virtual-fields');
  if (physGroup) physGroup.style.display = (fmt === 'physical' || fmt === 'both') ? 'flex' : 'none';
  if (virtGroup) virtGroup.style.display = (fmt === 'virtual' || fmt === 'both') ? 'flex' : 'none';
}

export function resetAdminBookForm() {
  const form = document.getElementById('admin-book-form');
  if (form) form.reset();
  const idEl = document.getElementById('admin-book-id');
  if (idEl) idEl.value = '';
  const fmtEl = document.getElementById('admin-book-format-type');
  if (fmtEl) fmtEl.value = 'both';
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

  booksTbody.innerHTML = filtered.map((b) => `
    <tr>
      <td>
        <strong style="color: var(--secondary);">${escapeHtml(b.title)}</strong>
        <div style="font-size:11px; color:var(--text-muted);">${escapeHtml(b.author)} · ${escapeHtml(b.category)}</div>
      </td>
      <td>${escapeHtml(getBookFormatLabel(b.formatType))}</td>
      <td class="mono-num">${b.formatType !== 'virtual' ? `₹${b.physicalPrice} <span style="font-size:10px;color:var(--text-muted);">(${b.stockQty})</span>` : '—'}</td>
      <td class="mono-num">${b.formatType !== 'physical' ? `₹${b.virtualPrice}` : '—'}</td>
      <td>${b.isActive ? '<span style="color:#059669; font-weight:800;">Active</span>' : '<span style="color:#dc2626; font-weight:800;">Hidden</span>'}</td>
      <td style="white-space: nowrap;">
        <button type="button" class="btn btn-outline btn-sm" onclick="editAdminBook('${escapeHtml(b.bookId)}')"><i class="fa-solid fa-pen"></i> Edit</button>
        <button type="button" class="btn btn-danger btn-sm" onclick="deleteAdminBook('${escapeHtml(b.bookId)}')"><i class="fa-solid fa-trash"></i></button>
      </td>
    </tr>`).join('');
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
      const hay = `${o.orderId || o.OrderID || ''} ${o.userName || o.UserName || ''} ${o.userEmail || o.UserEmail || ''} ${o.bookTitle || o.BookTitle || ''} ${o.paymentRef || o.PaymentRef || ''}`.toLowerCase();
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
    const shipName = o.shippingName || o.userName || o.UserName || '';
    const shipPhone = o.shippingPhone || o.userMobile || o.UserMobile || '';
    const shipPin = o.shippingPincode || o.pincode || o.Pincode || '';
    return `
      <tr>
        <td class="mono-num" style="font-size:11.5px; font-weight:700;">${escapeHtml(oid)}</td>
        <td>
          <strong>${escapeHtml(o.userName || o.UserName || '')}</strong>
          <div style="font-size:11px; color:var(--text-muted);">${escapeHtml(o.userEmail || o.UserEmail || '')}</div>
        </td>
        <td>
          <strong>${escapeHtml(o.bookTitle || o.BookTitle || '')}</strong>
          <div style="font-size:11px; color:var(--text-muted);">${fmt === 'physical' ? 'Physical Copy' : 'Virtual eBook'} · ₹${amt}</div>
        </td>
        <td class="mono-num" style="font-size:11.5px;">${escapeHtml(o.paymentRef || o.PaymentRef || '-')}</td>
        <td style="font-size:11px; max-width:210px;">${fmt === 'physical' ? escapeHtml(`${shipName}${shipPhone ? ` (${shipPhone})` : ''} - ${o.shippingAddress || ''} ${shipPin}`) : '<span style="color:#0d9488; font-weight:700;">Digital Unlock</span>'}</td>
        <td><strong style="color:${stColor};">${escapeHtml(st)}</strong></td>
        <td style="white-space: nowrap; display:flex; gap:4px; flex-wrap:wrap;">
          <button type="button" class="btn btn-success btn-sm" onclick="updateAdminBookOrderStatus('${escapeHtml(oid)}', 'Approved')">Approve</button>
          ${fmt === 'physical' ? `<button type="button" class="btn btn-primary btn-sm" onclick="updateAdminBookOrderStatus('${escapeHtml(oid)}', 'Shipped')">Shipped</button>
          <button type="button" class="btn btn-outline btn-sm" onclick="updateAdminBookOrderStatus('${escapeHtml(oid)}', 'Delivered')">Delivered</button>` : ''}
          <button type="button" class="btn btn-danger btn-sm" onclick="updateAdminBookOrderStatus('${escapeHtml(oid)}', 'Rejected')">Reject</button>
        </td>
      </tr>`;
  }).join('');
}
window.filterAdminBookOrders = filterAdminBookOrders;

export async function renderAdminBooksManager() {
  toggleAdminBookFormatFields();
  updateAdminBookCoverPreview();
  const booksTbody = document.getElementById('admin-books-table-body');
  const ordersTbody = document.getElementById('admin-book-orders-table-body');
  if (booksTbody) booksTbody.innerHTML = `<tr><td colspan="6" style="text-align:center; padding:18px; color:var(--text-muted);"><i class="fa-solid fa-spinner fa-spin"></i> Loading books...</td></tr>`;
  if (ordersTbody) ordersTbody.innerHTML = `<tr><td colspan="7" style="text-align:center; padding:18px; color:var(--text-muted);"><i class="fa-solid fa-spinner fa-spin"></i> Loading orders...</td></tr>`;

  try {
    const [bRes, oRes] = await Promise.all([
      apiCall('getBooks', { includeInactive: true }, { silent: true }),
      apiCall('getBookOrders', { scope: 'all' }, { silent: true })
    ]);
    _adminBooksList = (bRes && bRes.success && Array.isArray(bRes.books)) ? bRes.books.map(normalizeBookRecord) : [];
    _adminBookOrdersList = (oRes && oRes.success && Array.isArray(oRes.orders)) ? oRes.orders : [];
  } catch (e) {
    console.warn('Admin books manager load failed:', e);
  }

  // Update 4-metric KPI strip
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
    stockQty: Number(document.getElementById('admin-book-stock-qty')?.value || 0),
    isActive: isActStr,
    active: isActStr !== 'NO'
  };

  if (!payload.title) return showToast('Book Title is required.', 'error');
  if ((payload.formatType === 'virtual' || payload.formatType === 'both') && !payload.virtualFileUrl) {
    return showToast('Please provide the Virtual eBook PDF URL for Virtual/Both books.', 'error');
  }

  showLoader(true, 'Saving book...');
  try {
    const res = await apiCall('saveBook', payload);
    if (res && res.success) {
      showToast(res.message || 'Book saved!', 'success');
      resetAdminBookForm();
      await renderAdminBooksManager();
    } else {
      showToast(res?.message || res?.error || 'Failed to save book.', 'error');
    }
  } finally {
    showLoader(false);
  }
}

export async function deleteAdminBook(bookId) {
  if (!bookId) return;
  showLoader(true, 'Deleting book...');
  try {
    const res = await apiCall('deleteBook', { bookId, id: bookId });
    if (res && res.success) {
      showToast('Book deleted from store.', 'success');
      await renderAdminBooksManager();
    } else {
      showToast(res?.message || res?.error || 'Could not delete book.', 'error');
    }
  } finally {
    showLoader(false);
  }
}

export async function updateAdminBookOrderStatus(orderId, status) {
  if (!orderId || !status) return;
  showLoader(true, `Updating order to ${status}...`);
  try {
    const res = await apiCall('updateBookOrderStatus', { orderId, status });
    if (res && res.success) {
      showToast(`Order ${orderId} marked ${status}.`, 'success');
      await renderAdminBooksManager();
    } else {
      showToast(res?.message || res?.error || 'Could not update order.', 'error');
    }
  } finally {
    showLoader(false);
  }
}
