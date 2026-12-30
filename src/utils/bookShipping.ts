/**
 * Physical Book Delivery Validation, Shipping Breakdown & Printable Courier Packing Slip Generator.
 */
import { escapeHtmlAttr as escapePackingHtml } from './htmlSafe.ts';

export interface PincodeValidationResult {
  valid: boolean;
  normalized: string;
  reason: string;
}

export interface BookShippingBreakdown {
  requiresPhysicalDelivery: boolean;
  itemSubtotalInr: number;
  shippingFeeInr: number;
  freeDeliveryThresholdInr: number;
  qualifiesForFreeDelivery: boolean;
  amountToFreeDeliveryInr: number;
  totalPayableInr: number;
  summaryText: string;
}

export interface CourierPackingSlipOrderInput {
  orderId?: string;
  OrderID?: string;
  invoiceNumber?: string;
  InvoiceNo?: string;
  bookTitle?: string;
  BookTitle?: string;
  formatType?: string;
  formatChosen?: string;
  FormatType?: string;
  amount?: number;
  amountPaid?: number;
  AmountPaid?: number;
  Amount?: number;
  shippingName?: string;
  userName?: string;
  UserName?: string;
  shippingPhone?: string;
  userMobile?: string;
  UserMobile?: string;
  shippingAddress?: string;
  ShippingAddress?: string;
  shippingCity?: string;
  shippingState?: string;
  shippingPincode?: string;
  pincode?: string;
  Pincode?: string;
  courierName?: string;
  CourierName?: string;
  trackingNumber?: string;
  TrackingNumber?: string;
  status?: string;
  Status?: string;
  createdAt?: string;
  CreatedAt?: string;
}

export function validateIndianPincode(rawPin: unknown): PincodeValidationResult {
  const digits = String(rawPin ?? '').replace(/\s+/g, '');
  if (!digits) {
    return { valid: false, normalized: '', reason: 'Enter your 6-digit Indian PIN code.' };
  }
  if (!/^[1-9][0-9]{5}$/.test(digits)) {
    return {
      valid: false,
      normalized: digits,
      reason: 'Invalid PIN code — enter a valid 6-digit Indian PIN (cannot start with 0).',
    };
  }
  return { valid: true, normalized: digits, reason: '' };
}

export function computeBookShippingBreakdown(
  itemSubtotalInr: number,
  formatType: string,
  opts?: {
    freeDeliveryThresholdInr?: number;
    standardShippingFeeInr?: number;
  },
): BookShippingBreakdown {
  const subtotal = Math.max(0, Number(itemSubtotalInr || 0) || 0);
  const fmt = String(formatType || '').trim().toLowerCase();
  const requiresPhysicalDelivery = fmt === 'physical' || fmt === 'combo' || fmt === 'hardcopy';
  const freeThreshold = Math.max(0, Number(opts?.freeDeliveryThresholdInr ?? 499));
  const configuredFee = Math.max(0, Number(opts?.standardShippingFeeInr ?? 0));

  if (!requiresPhysicalDelivery) {
    return {
      requiresPhysicalDelivery: false,
      itemSubtotalInr: subtotal,
      shippingFeeInr: 0,
      freeDeliveryThresholdInr: freeThreshold,
      qualifiesForFreeDelivery: true,
      amountToFreeDeliveryInr: 0,
      totalPayableInr: subtotal,
      summaryText: 'Instant digital unlock inside portal (Zero shipping cost).',
    };
  }

  const qualifies = subtotal <= 0 || subtotal >= freeThreshold || configuredFee === 0;
  const shippingFeeInr = qualifies ? 0 : configuredFee;
  const amountToFreeDeliveryInr = subtotal > 0 && subtotal < freeThreshold ? Math.max(0, freeThreshold - subtotal) : 0;
  const totalPayableInr = subtotal + shippingFeeInr;

  const summaryText =
    shippingFeeInr > 0
      ? `Book Subtotal: ₹${subtotal} + Shipping: ₹${shippingFeeInr} (Free above ₹${freeThreshold})`
      : subtotal > 0 && subtotal < freeThreshold
        ? `FREE Physical Delivery included (Standard Free Delivery threshold: ₹${freeThreshold})`
        : 'FREE Physical Book Delivery unlocked';

  return {
    requiresPhysicalDelivery: true,
    itemSubtotalInr: subtotal,
    shippingFeeInr,
    freeDeliveryThresholdInr: freeThreshold,
    qualifiesForFreeDelivery: qualifies,
    amountToFreeDeliveryInr,
    totalPayableInr,
    summaryText,
  };
}

export function buildCourierPackingSlipHtml(
  order: CourierPackingSlipOrderInput,
  instituteName = 'RP Skill & Ranjan Pathshala',
): string {
  const orderId = String(order.orderId || order.OrderID || 'BOOK-ORDER').trim();
  const bookTitle = String(order.bookTitle || order.BookTitle || 'Printed Study Book').trim();
  const fmtRaw = String(order.formatType || order.formatChosen || order.FormatType || 'physical').toLowerCase();
  const fmtLabel = fmtRaw === 'combo' ? 'Physical Book + Virtual eBook Combo' : 'Printed Hardcopy Book';
  const recipient = String(order.shippingName || order.userName || order.UserName || 'Student').trim();
  const phone = String(order.shippingPhone || order.userMobile || order.UserMobile || '').trim();
  const addressLine = String(order.shippingAddress || '').trim();
  const city = String(order.shippingCity || '').trim();
  const state = String(order.shippingState || '').trim();
  const fullAddress = [addressLine, city, state].filter(Boolean).join(', ');
  const pin = String(order.shippingPincode || order.pincode || order.Pincode || '').trim();
  const courier = String(order.courierName || order.CourierName || 'India Post / Courier').trim();
  const tracking = String(order.trackingNumber || order.TrackingNumber || 'Pending AWB').trim();
  const amt = Math.max(0, Number(order.amount ?? order.amountPaid ?? order.AmountPaid ?? order.Amount ?? 0));
  const invoiceNo = String(order.invoiceNumber || order.InvoiceNo || '').trim();
  const dispatchDate = new Date().toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' });

  return `
    <div class="rp-packing-slip-sheet" style="border: 2px dashed #1e293b; border-radius: 10px; padding: 18px; background: #fff; color: #0f172a; font-family: system-ui, -apple-system, sans-serif;">
      <div style="display:flex; justify-content:space-between; align-items:flex-start; gap:12px; border-bottom:2px solid #e2e8f0; padding-bottom:10px; margin-bottom:12px; flex-wrap:wrap;">
        <div>
          <div style="font-size:11px; font-weight:800; text-transform:uppercase; letter-spacing:0.6px; color:#0284c7;">COURIER DISPATCH / PACKING SLIP</div>
          <h3 style="margin:3px 0 0; font-size:17px; font-weight:900;">${escapePackingHtml(instituteName)}</h3>
          <div style="font-size:11.5px; color:#475569; margin-top:2px;">Online Publication &amp; Book Dispatch Desk</div>
        </div>
        <div style="text-align:right; font-size:11.5px;">
          <div><strong>Order ID:</strong> <span class="mono-num">${escapePackingHtml(orderId)}</span></div>
          ${invoiceNo ? `<div><strong>Invoice No:</strong> <span class="mono-num">${escapePackingHtml(invoiceNo)}</span></div>` : ''}
          <div><strong>Print Date:</strong> ${escapePackingHtml(dispatchDate)}</div>
          <div><strong>Courier:</strong> ${escapePackingHtml(courier)}</div>
          <div><strong>AWB / Tracking:</strong> <span class="mono-num">${escapePackingHtml(tracking)}</span></div>
        </div>
      </div>

      <div style="display:grid; grid-template-columns:repeat(auto-fit, minmax(220px, 1fr)); gap:14px; margin-bottom:14px;">
        <div style="background:#f8fafc; border:1px solid #cbd5e1; border-radius:8px; padding:12px;">
          <div style="font-size:10.5px; font-weight:800; text-transform:uppercase; color:#64748b; margin-bottom:4px;">SHIP TO (DELIVERY ADDRESS)</div>
          <div style="font-size:14.5px; font-weight:800; color:#0f172a;">${escapePackingHtml(recipient)}</div>
          <div style="font-size:12.5px; color:#1e293b; margin-top:4px; line-height:1.45;">${escapePackingHtml(fullAddress || 'Address not provided')}</div>
          <div style="font-size:13px; font-weight:800; color:#0f172a; margin-top:6px;">PIN CODE: <span class="mono-num">${escapePackingHtml(pin || '-')}</span></div>
          ${phone ? `<div style="font-size:12.5px; font-weight:700; color:#334155; margin-top:3px;">Mobile: <span class="mono-num">${escapePackingHtml(phone)}</span></div>` : ''}
        </div>

        <div style="background:#f8fafc; border:1px solid #cbd5e1; border-radius:8px; padding:12px;">
          <div style="font-size:10.5px; font-weight:800; text-transform:uppercase; color:#64748b; margin-bottom:4px;">PARCEL CONTENTS</div>
          <div style="font-size:13.5px; font-weight:800; color:#0f172a;">${escapePackingHtml(bookTitle)}</div>
          <div style="font-size:12px; color:#475569; margin-top:4px;">Format: <strong>${escapePackingHtml(fmtLabel)}</strong></div>
          <div style="font-size:12px; color:#475569; margin-top:4px;">Quantity: <strong>1 Unit</strong></div>
          <div style="font-size:12.5px; font-weight:800; color:#059669; margin-top:6px;">Prepaid Order · ₹${escapePackingHtml(amt)}</div>
        </div>
      </div>

      <div style="font-size:11px; color:#475569; border-top:1px dashed #cbd5e1; padding-top:8px; display:flex; justify-content:space-between; flex-wrap:wrap; gap:8px;">
        <span>Handle with Care · Printed Study Material (Do Not Fold)</span>
        <span>Record 360° unboxing video before opening seal · PREPAID PARCEL (COD ₹0)</span>
      </div>
    </div>
  `;
}

export function buildCourierTrackingUrl(courierPartner: unknown, trackingNumber: unknown): string {
  const awb = String(trackingNumber ?? '').trim().replace(/\s+/g, '');
  if (!awb) return '';
  const enc = encodeURIComponent(awb);
  const c = String(courierPartner ?? '').trim().toLowerCase();

  if (c.includes('india post') || c.includes('speed post') || c.includes('postal') || /^[A-Z]{2}\d{9}IN$/i.test(awb)) {
    return `https://www.indiapost.gov.in/_layouts/15/dop.portal.tracking/trackconsignment.aspx`;
  }
  if (c.includes('delhivery')) return `https://www.delhivery.com/track/package/${enc}`;
  if (c.includes('dtdc')) return `https://www.dtdc.in/trace.asp?strCnno=${enc}`;
  if (c.includes('bluedart') || c.includes('blue dart')) return `https://www.bluedart.com/tracking?trackFor=0&trackNo=${enc}`;
  if (c.includes('ekart')) return `https://ekartlogistics.com/shipmenttrack/${enc}`;
  if (c.includes('xpressbees') || c.includes('xpress')) return `https://www.xpressbees.com/shipment/tracking?awbNo=${enc}`;
  if (c.includes('trackon')) return `https://trackon.in/data/SingleShipment?TrackingNo=${enc}`;
  if (c.includes('professional')) return `https://www.tpcindia.com/`;
  if (c.includes('shadowfax')) return `https://tracker.shadowfax.in/#/track?awb=${enc}`;
  return `https://www.google.com/search?q=${encodeURIComponent(`${String(courierPartner || 'courier')} track ${awb}`)}`;
}

export function findDuplicatePaymentRefs(
  orders: Array<{ orderId?: string; OrderID?: string; paymentRef?: string; PaymentRef?: string; status?: string; Status?: string }>,
): Record<string, string[]> {
  const byRef = new Map<string, string[]>();
  for (const ord of orders || []) {
    const st = String(ord.status || ord.Status || '').trim().toLowerCase();
    if (st === 'cancelled' || st === 'rejected' || st === 'refunded') continue;
    const ref = String(ord.paymentRef || ord.PaymentRef || '').trim().toUpperCase();
    if (!ref || ref === '-' || ref.length < 4) continue;
    const id = String(ord.orderId || ord.OrderID || '').trim();
    if (!byRef.has(ref)) byRef.set(ref, []);
    byRef.get(ref)!.push(id);
  }
  const duplicates: Record<string, string[]> = {};
  for (const [ref, ids] of byRef.entries()) {
    if (ids.length > 1) duplicates[ref] = ids;
  }
  return duplicates;
}

export interface BulkCourierTrackingEntry {
  orderId: string;
  courierPartner: string;
  trackingNumber: string;
  status: 'SHIPPED' | 'DELIVERED' | 'RTO';
}

export interface BulkCourierCsvParseResult {
  entries: BulkCourierTrackingEntry[];
  skipped: number;
  errors: string[];
}

function splitCsvLineSimple(line: string): string[] {
  const out: string[] = [];
  let cur = '';
  let inQuotes = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (ch === '"') {
      if (inQuotes && line[i + 1] === '"') {
        cur += '"';
        i++;
      } else {
        inQuotes = !inQuotes;
      }
    } else if (ch === ',' && !inQuotes) {
      out.push(cur.trim());
      cur = '';
    } else {
      cur += ch;
    }
  }
  out.push(cur.trim());
  return out;
}

export function escapeCsvCell(value: unknown): string {
  const raw = String(value ?? '');
  const neutralized = /^[=+\-@\t\r]/.test(raw) ? `'${raw}` : raw;
  return `"${neutralized.replace(/"/g, '""')}"`;
}

export function parseBulkCourierTrackingCsv(rawCsv: unknown): BulkCourierCsvParseResult {
  const text = String(rawCsv ?? '').replace(/\r\n/g, '\n').replace(/\r/g, '\n').trim();
  if (!text) return { entries: [], skipped: 0, errors: ['CSV input is empty.'] };

  const lines = text.split('\n').map((l) => l.trim()).filter(Boolean);
  const entries: BulkCourierTrackingEntry[] = [];
  const errors: string[] = [];
  let skipped = 0;

  let startIdx = 0;
  const firstCols = splitCsvLineSimple(lines[0]).map((c) => c.toLowerCase());
  if (firstCols[0]?.includes('order') && (firstCols[1]?.includes('courier') || firstCols[2]?.includes('track'))) {
    startIdx = 1;
  }

  for (let i = startIdx; i < lines.length; i++) {
    const cols = splitCsvLineSimple(lines[i]);
    const orderId = String(cols[0] || '').trim();
    const courierPartner = String(cols[1] || '').trim();
    const trackingNumber = String(cols[2] || '').trim();
    const rawStatus = String(cols[3] ?? '').trim().toUpperCase();

    if (!orderId) {
      skipped++;
      errors.push(`Row ${i + 1}: Missing OrderID.`);
      continue;
    }
    let status: 'SHIPPED' | 'DELIVERED' | 'RTO';
    if (!rawStatus || rawStatus === 'SHIPPED') {
      status = 'SHIPPED';
    } else if (rawStatus === 'DELIVERED') {
      status = 'DELIVERED';
    } else if (rawStatus === 'RTO' || rawStatus === 'RETURNED') {
      status = 'RTO';
    } else {
      skipped++;
      errors.push(`Row ${i + 1} (${orderId}): Invalid status "${rawStatus}" (use SHIPPED, DELIVERED, or RTO).`);
      continue;
    }
    if (!courierPartner && !trackingNumber && status === 'SHIPPED') {
      skipped++;
      errors.push(`Row ${i + 1} (${orderId}): Enter courier partner or tracking number.`);
      continue;
    }
    entries.push({ orderId, courierPartner, trackingNumber, status });
  }

  return { entries, skipped, errors };
}

export function buildCourierWhatsAppMessage(order: CourierPackingSlipOrderInput): string {
  const orderId = String(order.orderId || order.OrderID || '').trim();
  const recipient = String(order.shippingName || order.userName || order.UserName || 'Student').trim();
  const bookTitle = String(order.bookTitle || order.BookTitle || 'Printed Study Book').trim();
  const courier = String(order.courierName || order.CourierName || 'Courier Partner').trim();
  const tracking = String(order.trackingNumber || order.TrackingNumber || '').trim();
  const status = String(order.status || order.Status || 'Shipped').trim();
  const trackUrl = tracking && tracking !== '-' ? buildCourierTrackingUrl(courier, tracking) : '';

  const lines = [
    `Hello ${recipient},`,
    `Update for your RP Skill Printed Book Order (${orderId}):`,
    `Book: ${bookTitle}`,
    `Status: ${status}`,
    `Courier: ${courier}`,
  ];
  if (tracking && tracking !== '-') {
    lines.push(`Tracking / AWB: ${tracking}`);
  }
  if (trackUrl) {
    lines.push(`Track Parcel: ${trackUrl}`);
  }
  lines.push('— RP Skill & Ranjan Pathshala Book Dispatch Desk');
  return lines.join('\n');
}

const LOCKED_SHIPPING_STATUSES = new Set(['PACKED', 'SHIPPED', 'IN_TRANSIT', 'DELIVERED', 'RTO', 'RETURNED', 'REFUNDED']);

export function isBookOrderAddressLocked(status: unknown): boolean {
  const normalized = String(status ?? '').trim().toUpperCase();
  return LOCKED_SHIPPING_STATUSES.has(normalized);
}

export interface MonthlyBookDispatchSummary {
  monthKey: string;
  totalOrders: number;
  physicalOrders: number;
  shippedCount: number;
  deliveredCount: number;
  rtoCount: number;
  pendingDispatchCount: number;
  totalRevenueInr: number;
}

export interface MonthlyBookDispatchOrderRow extends CourierPackingSlipOrderInput {
  bookId?: string;
  BookID?: string;
  formatChosen?: string;
  FormatChosen?: string;
  city?: string;
  City?: string;
  courierPartner?: string;
  CourierPartner?: string;
  paymentRef?: string;
  PaymentRef?: string;
  AmountPaid?: number;
  itemsJson?: string;
  ItemsJSON?: string;
  weightGrams?: number;
  WeightGrams?: number;
}

function getOrderMonthKey(ord: MonthlyBookDispatchOrderRow): string {
  const raw = String(ord.createdAt || ord.CreatedAt || '').trim();
  if (!raw) return '';
  const m = raw.match(/^(\d{4}-\d{2})/);
  if (m) return m[1];
  const dt = new Date(raw);
  if (isNaN(dt.getTime())) return '';
  return `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, '0')}`;
}

export function summarizeMonthlyBookDispatch(
  orders: MonthlyBookDispatchOrderRow[],
  monthKey = '',
): MonthlyBookDispatchSummary {
  const targetMonth = String(monthKey || '').trim();
  const list = (orders || []).filter((o) => !targetMonth || getOrderMonthKey(o) === targetMonth);
  let physicalOrders = 0;
  let shippedCount = 0;
  let deliveredCount = 0;
  let rtoCount = 0;
  let pendingDispatchCount = 0;
  let totalRevenueInr = 0;

  for (const ord of list) {
    const fmt = String(ord.formatChosen || ord.formatType || ord.FormatChosen || ord.FormatType || '').toLowerCase().trim();
    const st = String(ord.status || ord.Status || '').toUpperCase().trim();
    if (st === 'REJECTED' || st === 'CANCELLED' || st === 'REFUNDED') continue;
    const isPhys = fmt === 'physical' || fmt === 'combo' || fmt === 'hardcopy';
    if (isPhys) physicalOrders++;
    totalRevenueInr += Math.max(0, Number(ord.amountPaid ?? ord.AmountPaid ?? ord.amount ?? ord.Amount ?? 0) || 0);
    if (st === 'SHIPPED' || st === 'IN_TRANSIT') shippedCount++;
    else if (st === 'DELIVERED') deliveredCount++;
    else if (st === 'RTO' || st === 'RETURNED') rtoCount++;
    else if (isPhys && (st === 'APPROVED' || st === 'PENDING')) pendingDispatchCount++;
  }

  return {
    monthKey: targetMonth || 'ALL',
    totalOrders: list.length,
    physicalOrders,
    shippedCount,
    deliveredCount,
    rtoCount,
    pendingDispatchCount,
    totalRevenueInr: Math.round(totalRevenueInr * 100) / 100,
  };
}

export function buildMonthlyBookDispatchReportCsv(
  orders: MonthlyBookDispatchOrderRow[],
  monthKey = '',
): string {
  const targetMonth = String(monthKey || '').trim();
  const filtered = (orders || []).filter((o) => !targetMonth || getOrderMonthKey(o) === targetMonth);
  const headers = [
    'OrderID',
    'InvoiceNo',
    'Date',
    'StudentName',
    'Mobile',
    'BookTitle',
    'Format',
    'AmountINR',
    'PaymentRef',
    'Status',
    'CourierPartner',
    'TrackingNumber',
    'City',
    'Pincode',
  ];
  const lines = [headers.map(escapeCsvCell).join(',')];
  for (const ord of filtered) {
    lines.push([
      ord.orderId || ord.OrderID || '',
      ord.invoiceNumber || ord.InvoiceNo || '',
      ord.createdAt || ord.CreatedAt || '',
      ord.shippingName || ord.userName || ord.UserName || '',
      ord.shippingPhone || ord.userMobile || ord.UserMobile || '',
      ord.bookTitle || ord.BookTitle || '',
      ord.formatChosen || ord.formatType || ord.FormatChosen || ord.FormatType || '',
      Math.max(0, Number(ord.amountPaid ?? ord.AmountPaid ?? ord.amount ?? ord.Amount ?? 0) || 0),
      ord.paymentRef || ord.PaymentRef || '',
      String(ord.status || ord.Status || '').toUpperCase(),
      ord.courierPartner || ord.CourierPartner || ord.courierName || ord.CourierName || '',
      ord.trackingNumber || ord.TrackingNumber || '',
      ord.shippingCity || ord.city || ord.City || '',
      ord.shippingPincode || ord.pincode || ord.Pincode || '',
    ].map(escapeCsvCell).join(','));
  }
  const summary = summarizeMonthlyBookDispatch(orders, targetMonth);
  lines.push([
    `SUMMARY (${summary.monthKey})`,
    '',
    '',
    `Total Orders: ${summary.totalOrders}`,
    `Physical: ${summary.physicalOrders}`,
    `Pending Dispatch: ${summary.pendingDispatchCount}`,
    `Shipped: ${summary.shippedCount}`,
    summary.totalRevenueInr,
    '',
    `Delivered: ${summary.deliveredCount}`,
    `RTO: ${summary.rtoCount}`,
    '',
    '',
    '',
  ].map(escapeCsvCell).join(','));
  return lines.join('\n');
}

export interface SoloPackingQueueSummary {
  verifyPendingCount: number;
  readyToPackCount: number;
  digitalPendingCount: number;
  shippedCount: number;
  deliveredCount: number;
  rtoCount: number;
}

function isPhysicalBookOrderRow(ord: MonthlyBookDispatchOrderRow): boolean {
  const fmt = String(ord.formatChosen || ord.formatType || ord.FormatChosen || '').toLowerCase().trim();
  return fmt === 'physical' || fmt === 'combo' || fmt === 'hardcopy';
}

export function summarizeSoloPackingQueue(orders: ReadonlyArray<MonthlyBookDispatchOrderRow> = []): SoloPackingQueueSummary {
  let verifyPendingCount = 0;
  let readyToPackCount = 0;
  let digitalPendingCount = 0;
  let shippedCount = 0;
  let deliveredCount = 0;
  let rtoCount = 0;

  for (const ord of orders || []) {
    const st = String(ord.status || ord.Status || '').toUpperCase().trim();
    const isPhys = isPhysicalBookOrderRow(ord);
    if (st === 'PENDING') {
      verifyPendingCount += 1;
      if (!isPhys) digitalPendingCount += 1;
    } else if (st === 'APPROVED') {
      if (isPhys) readyToPackCount += 1;
    } else if (st === 'SHIPPED' || st === 'IN_TRANSIT') {
      shippedCount += 1;
    } else if (st === 'DELIVERED') {
      deliveredCount += 1;
    } else if (st === 'RTO' || st === 'RETURNED') {
      rtoCount += 1;
    }
  }

  return {
    verifyPendingCount,
    readyToPackCount,
    digitalPendingCount,
    shippedCount,
    deliveredCount,
    rtoCount,
  };
}

export function extractUnshippedPhysicalOrders(
  orders: ReadonlyArray<MonthlyBookDispatchOrderRow> = [],
  opts: { includeShipped?: boolean } = {},
): MonthlyBookDispatchOrderRow[] {
  const includeShipped = Boolean(opts.includeShipped);
  return (orders || []).filter((ord) => {
    if (!isPhysicalBookOrderRow(ord)) return false;
    const st = String(ord.status || ord.Status || '').toUpperCase().trim();
    return st === 'APPROVED' || (includeShipped && st === 'SHIPPED');
  });
}

export function buildSoloPackingChecklistText(
  orders: ReadonlyArray<MonthlyBookDispatchOrderRow> = [],
  studioLabel = 'RP Skill Dispatch Desk',
): string {
  const ready = extractUnshippedPhysicalOrders(orders, { includeShipped: false });
  if (ready.length === 0) {
    return `${studioLabel}: No approved unshipped physical book orders waiting to pack right now.`;
  }
  const lines = [
    `${studioLabel} — Solo Packing Checklist (${ready.length} parcel${ready.length === 1 ? '' : 's'})`,
    '',
  ];
  ready.forEach((o, idx) => {
    const oid = String(o.orderId || o.OrderID || '-').trim();
    const inv = String(o.invoiceNumber || o.InvoiceNo || '').trim();
    const name = String(o.shippingName || o.userName || o.UserName || 'Student').trim();
    const phone = String(o.shippingPhone || o.userMobile || o.UserMobile || '-').trim();
    const addr = String(o.shippingAddress || '').trim();
    const city = String(o.shippingCity || o.city || o.City || '').trim();
    const pin = String(o.shippingPincode || o.pincode || o.Pincode || '').trim();
    const title = String(o.bookTitle || o.BookTitle || 'Book').trim();
    const fmt = String(o.formatChosen || o.formatType || 'physical').trim();
    const courier = String(o.courierName || o.CourierName || o.courierPartner || '').trim();
    const invTag = inv && inv !== '-' ? ` [${inv}]` : '';
    const locParts = [addr, city, pin ? `PIN ${pin}` : ''].filter(Boolean).join(', ');
    lines.push(`${idx + 1}. ${oid}${invTag} | ${name} (${phone})`);
    lines.push(`   Book: ${title} (${fmt})${courier ? ` | Courier: ${courier}` : ''}`);
    if (locParts) lines.push(`   Ship To: ${locParts}`);
  });
  return lines.join('\n');
}

export interface UpiPaymentUriInput {
  upiId: string;
  payeeName?: string;
  amountInr: number;
  note?: string;
  orderId?: string;
}

export function buildUpiPaymentUri(input: UpiPaymentUriInput): string {
  const pa = String(input?.upiId || '').trim();
  if (!pa || !/^[a-zA-Z0-9._-]{2,128}@[a-zA-Z0-9.-]{2,64}$/.test(pa)) return '';
  const amtNum = Number(input?.amountInr || 0);
  if (!Number.isFinite(amtNum) || amtNum <= 0) return '';
  const am = amtNum.toFixed(2);
  const pn = String(input?.payeeName || 'RP Skill Ranjan Pathshala').trim().slice(0, 60);
  const orderRef = String(input?.orderId || '').trim().replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 24);
  const rawNote = String(input?.note || (orderRef ? `RP Book Order ${orderRef}` : 'RP Skill Book Order')).trim().slice(0, 60);
  const params = new URLSearchParams({
    pa,
    pn,
    am,
    cu: 'INR',
    tn: rawNote,
  });
  if (orderRef) params.set('tr', orderRef);
  return `upi://pay?${params.toString()}`;
}

export interface PincodeEtaEstimate {
  valid: boolean;
  zoneLabel: string;
  etaText: string;
  minDays: number;
  maxDays: number;
}

const REMOTE_PIN_PREFIXES = ['19', '18', '737', '744', '78', '79', '194'];
const HOME_ZONE_PREFIXES = ['80', '81', '82', '83', '84', '85'];
const METRO_HUB_PREFIXES = ['11', '12', '20', '22', '30', '38', '40', '41', '50', '56', '60', '70', '75'];

export function estimateDispatchEtaByPincode(rawPin: unknown): PincodeEtaEstimate {
  const check = validateIndianPincode(rawPin);
  if (!check.valid) {
    return {
      valid: false,
      zoneLabel: 'Invalid PIN',
      etaText: 'Enter a valid 6-digit Indian PIN code to see estimated delivery time.',
      minDays: 0,
      maxDays: 0,
    };
  }
  const pin = check.normalized;
  if (HOME_ZONE_PREFIXES.some((p) => pin.startsWith(p))) {
    return {
      valid: true,
      zoneLabel: 'Bihar / Jharkhand Hub',
      etaText: 'Est. Delivery: 2–4 working days after dispatch (India Post Speed Post / Local Courier).',
      minDays: 2,
      maxDays: 4,
    };
  }
  if (REMOTE_PIN_PREFIXES.some((p) => pin.startsWith(p))) {
    return {
      valid: true,
      zoneLabel: 'NE / Hill / Island Zone',
      etaText: 'Est. Delivery: 5–8 working days after dispatch (India Post Speed Post recommended).',
      minDays: 5,
      maxDays: 8,
    };
  }
  if (METRO_HUB_PREFIXES.some((p) => pin.startsWith(p))) {
    return {
      valid: true,
      zoneLabel: 'Metro / Major Rail Hub',
      etaText: 'Est. Delivery: 3–5 working days after dispatch.',
      minDays: 3,
      maxDays: 5,
    };
  }
  return {
    valid: true,
    zoneLabel: 'Standard Pan-India',
    etaText: 'Est. Delivery: 4–6 working days after dispatch.',
    minDays: 4,
    maxDays: 6,
  };
}

export type BookStockLevel = 'in_stock' | 'low_stock' | 'out_of_stock';

export interface BookStockStatus {
  qty: number;
  level: BookStockLevel;
  badgeText: string;
  outOfStockWithEbookNote: string;
}

export function computeBookStockStatus(stockRaw: unknown, lowThreshold = 5): BookStockStatus {
  const qty = Math.max(0, Math.floor(Number(stockRaw ?? 0) || 0));
  const threshold = Math.max(1, Math.floor(Number(lowThreshold) || 5));
  if (qty <= 0) {
    return {
      qty: 0,
      level: 'out_of_stock',
      badgeText: 'Out of Stock (eBook Still Available)',
      outOfStockWithEbookNote: 'Printed copies are currently sold out — digital eBook remains available for instant reading.',
    };
  }
  if (qty <= threshold) {
    return {
      qty,
      level: 'low_stock',
      badgeText: `Low Stock (${qty} left)`,
      outOfStockWithEbookNote: '',
    };
  }
  return {
    qty,
    level: 'in_stock',
    badgeText: `In Stock (${qty})`,
    outOfStockWithEbookNote: '',
  };
}

export type BookOrderRiskCode = 'REPEAT_RTO' | 'DUPLICATE_ADDRESS' | 'SHORT_ADDRESS' | 'INVALID_PIN';

export interface BookOrderRiskFlag {
  codes: BookOrderRiskCode[];
  labels: string[];
}

function normalizeRiskPhone(raw: unknown): string {
  const digits = String(raw ?? '').replace(/\D/g, '');
  return digits.length >= 10 ? digits.slice(-10) : '';
}

function normalizeRiskAddr(ord: MonthlyBookDispatchOrderRow): string {
  const addr = String(ord.shippingAddress || ord.ShippingAddress || '').toLowerCase().replace(/[^a-z0-9]/g, '');
  const pin = String(ord.shippingPincode || ord.pincode || ord.Pincode || '').replace(/\D/g, '');
  return addr.length >= 12 && pin.length === 6 ? `${addr}|${pin}` : '';
}

export function detectBookOrderRiskFlags(
  orders: ReadonlyArray<MonthlyBookDispatchOrderRow> = [],
): Record<string, BookOrderRiskFlag> {
  const rtoPhones = new Set<string>();
  const rtoEmails = new Set<string>();
  const addrOwners = new Map<string, Set<string>>();

  for (const ord of orders || []) {
    const st = String(ord.status || ord.Status || '').toUpperCase().trim();
    if (st === 'CANCELLED' || st === 'REJECTED') continue;
    const phone = normalizeRiskPhone(ord.shippingPhone || ord.userMobile || ord.UserMobile);
    const email = String((ord as Record<string, unknown>).userEmail || (ord as Record<string, unknown>).UserEmail || '').toLowerCase().trim();
    const uidKey = email || phone || String(ord.orderId || ord.OrderID || '').trim();
    if (st === 'RTO' || st === 'RETURNED') {
      if (phone) rtoPhones.add(phone);
      if (email) rtoEmails.add(email);
    }
    if (isPhysicalBookOrderRow(ord)) {
      const addrSig = normalizeRiskAddr(ord);
      if (addrSig && uidKey) {
        if (!addrOwners.has(addrSig)) addrOwners.set(addrSig, new Set());
        addrOwners.get(addrSig)!.add(uidKey);
      }
    }
  }

  const flagsByOrderId: Record<string, BookOrderRiskFlag> = {};
  for (const ord of orders || []) {
    const oid = String(ord.orderId || ord.OrderID || '').trim();
    if (!oid) continue;
    const st = String(ord.status || ord.Status || '').toUpperCase().trim();
    if (st === 'CANCELLED' || st === 'REJECTED' || st === 'DELIVERED') continue;

    const codes: BookOrderRiskCode[] = [];
    const labels: string[] = [];
    const phone = normalizeRiskPhone(ord.shippingPhone || ord.userMobile || ord.UserMobile);
    const email = String((ord as Record<string, unknown>).userEmail || (ord as Record<string, unknown>).UserEmail || '').toLowerCase().trim();
    const isPhys = isPhysicalBookOrderRow(ord);

    if ((phone && rtoPhones.has(phone)) || (email && rtoEmails.has(email))) {
      codes.push('REPEAT_RTO');
      labels.push('Repeat RTO history');
    }
    if (isPhys) {
      const rawAddr = String(ord.shippingAddress || ord.ShippingAddress || '').trim();
      const pinCheck = validateIndianPincode(ord.shippingPincode || ord.pincode || ord.Pincode);
      if (!pinCheck.valid) {
        codes.push('INVALID_PIN');
        labels.push('Invalid PIN');
      }
      if (rawAddr.length < 15) {
        codes.push('SHORT_ADDRESS');
        labels.push('Incomplete address');
      }
      const addrSig = normalizeRiskAddr(ord);
      if (addrSig && (addrOwners.get(addrSig)?.size || 0) > 1) {
        codes.push('DUPLICATE_ADDRESS');
        labels.push('Duplicate address (diff users)');
      }
    }

    if (codes.length > 0) {
      flagsByOrderId[oid] = { codes, labels };
    }
  }
  return flagsByOrderId;
}

export interface HalfPageSenderInfo {
  instituteName?: string;
  dispatchLabel?: string;
  supportPhone?: string;
  supportEmail?: string;
}

export function buildHalfPageInvoiceDispatchSheetHtml(
  orders: ReadonlyArray<MonthlyBookDispatchOrderRow> = [],
  senderInfo: HalfPageSenderInfo = {},
): string {
  const brand = String(senderInfo.instituteName || 'RP Skill | Ranjan Pathshala').trim();
  const desk = String(senderInfo.dispatchLabel || 'Online Book Dispatch Desk (Prepaid · No COD)').trim();
  const sPhone = String(senderInfo.supportPhone || '').trim();
  const sEmail = String(senderInfo.supportEmail || '').trim();
  const printDate = new Date().toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' });

  const list = orders || [];
  if (list.length === 0) {
    return '<p class="rp-re-modal-note">No physical book orders ready for half-page Invoice + Dispatch Slip printing.</p>';
  }

  const cardHtml = (ord: MonthlyBookDispatchOrderRow): string => {
    const oid = String(ord.orderId || ord.OrderID || 'BOOK-ORDER').trim();
    const invNo = String(ord.invoiceNumber || ord.InvoiceNo || '-').trim();
    const bookTitle = String(ord.bookTitle || ord.BookTitle || 'Printed Study Book').trim();
    const fmtRaw = String(ord.formatChosen || ord.formatType || ord.FormatChosen || ord.FormatType || 'physical').toLowerCase();
    const fmtLabel = fmtRaw === 'combo' ? 'Physical + eBook Combo' : 'Printed Hardcopy';
    const recipient = String(ord.shippingName || ord.userName || ord.UserName || 'Student').trim();
    const phone = String(ord.shippingPhone || ord.userMobile || ord.UserMobile || '').trim();
    const addr = String(ord.shippingAddress || ord.ShippingAddress || '').trim();
    const city = String(ord.shippingCity || ord.city || ord.City || '').trim();
    const state = String(ord.shippingState || '').trim();
    const pin = String(ord.shippingPincode || ord.pincode || ord.Pincode || '').trim();
    const fullAddr = [addr, city, state].filter(Boolean).join(', ');
    const courier = String(ord.courierName || ord.CourierName || ord.courierPartner || ord.CourierPartner || 'India Post / Courier').trim();
    const awb = String(ord.trackingNumber || ord.TrackingNumber || 'Pending AWB').trim();
    const amt = Math.max(0, Number(ord.amountPaid ?? ord.AmountPaid ?? ord.amount ?? ord.Amount ?? 0) || 0);
    const payRef = String(ord.paymentRef || ord.PaymentRef || '-').trim();

    return `
      <div class="rp-halfpage-card">
        <div class="rp-halfpage-col rp-halfpage-slip">
          <div class="rp-hp-kicker">COURIER ADDRESS SLIP · PREPAID</div>
          <div class="rp-hp-to">
            <div class="rp-hp-label">TO (DELIVER TO)</div>
            <div class="rp-hp-name">${escapePackingHtml(recipient)}</div>
            <div class="rp-hp-addr">${escapePackingHtml(fullAddr || 'Address missing — verify before dispatch')}</div>
            <div class="rp-hp-pin">PIN: <span class="mono-num">${escapePackingHtml(pin || '-')}</span>${phone ? ` · Ph: <span class="mono-num">${escapePackingHtml(phone)}</span>` : ''}</div>
          </div>
          <div class="rp-hp-from">
            <div class="rp-hp-label">FROM (IF UNDELIVERED, RETURN TO)</div>
            <strong>${escapePackingHtml(brand)}</strong> · ${escapePackingHtml(desk)}
            ${sPhone || sEmail ? `<div>${escapePackingHtml([sPhone, sEmail].filter(Boolean).join(' · '))}</div>` : ''}
          </div>
          <div class="rp-hp-meta mono-num">
            <span>Courier: <strong>${escapePackingHtml(courier)}</strong></span>
            <span>AWB: <strong>${escapePackingHtml(awb)}</strong></span>
          </div>
        </div>
        <div class="rp-halfpage-col rp-halfpage-invoice">
          <div class="rp-hp-kicker">CASH MEMO / RECEIPT (NON-GST)</div>
          <div class="rp-hp-inv-brand">${escapePackingHtml(brand)}</div>
          <div class="rp-hp-inv-row"><span>Order ID</span><strong class="mono-num">${escapePackingHtml(oid)}</strong></div>
          <div class="rp-hp-inv-row"><span>Invoice No</span><strong class="mono-num">${escapePackingHtml(invNo)}</strong></div>
          <div class="rp-hp-inv-row"><span>Date</span><span>${escapePackingHtml(printDate)}</span></div>
          <div class="rp-hp-inv-row"><span>UTR / Ref</span><span class="mono-num">${escapePackingHtml(payRef)}</span></div>
          <div class="rp-hp-inv-item">
            <div><strong>${escapePackingHtml(bookTitle)}</strong></div>
            <div>${escapePackingHtml(fmtLabel)} × 1</div>
          </div>
          <div class="rp-hp-inv-total mono-num">
            <span>Total Paid (Prepaid)</span>
            <strong>₹${escapePackingHtml(amt)}</strong>
          </div>
          <div class="rp-hp-foot">Printed Books · Handle With Care · Do Not Fold</div>
        </div>
      </div>
    `;
  };

  const pages: string[] = [];
  for (let i = 0; i < list.length; i += 2) {
    const pair = list.slice(i, i + 2).map(cardHtml).join('');
    pages.push(`<div class="rp-halfpage-pair">${pair}</div>`);
  }
  return `<div class="rp-halfpage-sheet">${pages.join('')}</div>`;
}

export interface BookCatalogWeightRow {
  bookId?: string;
  BookID?: string;
  id?: string;
  title?: string;
  Title?: string;
  weightGrams?: number;
  WeightGrams?: number;
}

export function parseBookCartItemsJson(raw: unknown): MultiBookCartItemInput[] {
  if (!raw || typeof raw !== 'string') return [];
  const txt = raw.trim();
  if (!txt || txt === '-') return [];
  try {
    const parsed = JSON.parse(txt);
    if (!Array.isArray(parsed)) return [];
    const out: MultiBookCartItemInput[] = [];
    for (const row of parsed) {
      if (!row || typeof row !== 'object') continue;
      const r = row as Record<string, unknown>;
      const bookId = String(r.bookId || r.id || '').trim();
      const title = String(r.title || '').trim();
      const rawFmt = String(r.formatType || r.formatChosen || 'physical').toLowerCase().trim();
      const formatType: 'physical' | 'virtual' | 'combo' =
        rawFmt === 'virtual' ? 'virtual' : rawFmt === 'combo' ? 'combo' : 'physical';
      const unitPriceInr = Math.max(0, Number(r.unitPriceInr ?? r.unitPrice ?? 0) || 0);
      const qty = Math.max(1, Math.min(10, Math.floor(Number(r.qty ?? 1) || 1)));
      if (!bookId || !title) continue;
      out.push({ bookId, title, formatType, unitPriceInr, qty });
    }
    return out;
  } catch {
    return [];
  }
}

export function buildIndiaPostManifestCsv(
  orders: ReadonlyArray<MonthlyBookDispatchOrderRow> = [],
  books: ReadonlyArray<BookCatalogWeightRow> = [],
): string {
  const ready = extractUnshippedPhysicalOrders(orders, { includeShipped: false });
  const weightByKey = new Map<string, number>();
  for (const b of books || []) {
    const w = Math.floor(Number(b?.weightGrams ?? b?.WeightGrams ?? 0) || 0);
    if (w < 50 || w > 10000) continue;
    const bid = String(b?.bookId || b?.BookID || b?.id || '').trim().toLowerCase();
    const t = String(b?.title || b?.Title || '').trim().toLowerCase();
    if (bid) weightByKey.set(bid, w);
    if (t) weightByKey.set(t, w);
  }
  const headers = [
    'SlNo',
    'OrderID',
    'InvoiceNo',
    'RecipientName',
    'FullAddress',
    'City',
    'PIN',
    'Mobile',
    'BookTitle',
    'Format',
    'EstWeightGrams',
    'AWB_TrackingNo',
    'Signature',
  ];
  const lines = [headers.map(escapeCsvCell).join(',')];
  ready.forEach((o, idx) => {
    const fmt = String(o.formatChosen || o.formatType || o.FormatChosen || o.FormatType || 'physical').toLowerCase();
    const rawRec = o as Record<string, unknown>;
    const cartItems = parseBookCartItemsJson(rawRec.itemsJson || rawRec.ItemsJSON);
    let estWeight = 0;
    if (cartItems.length > 0) {
      for (const ci of cartItems) {
        if (ci.formatType === 'virtual') continue;
        const unitW = weightByKey.get(ci.bookId.toLowerCase())
          || weightByKey.get(ci.title.toLowerCase())
          || (ci.formatType === 'combo' ? 420 : 350);
        estWeight += unitW * Math.max(1, ci.qty || 1);
      }
      if (estWeight <= 0) estWeight = fmt === 'combo' ? 420 : 350;
    } else {
      const ordBid = String(rawRec.bookId || rawRec.BookID || '').trim().toLowerCase();
      const ordTitle = String(o.bookTitle || o.BookTitle || '').trim().toLowerCase();
      const explicitOrdW = Math.floor(Number(rawRec.weightGrams ?? rawRec.WeightGrams ?? 0) || 0);
      estWeight = (explicitOrdW >= 50 && explicitOrdW <= 10000)
        ? explicitOrdW
        : (weightByKey.get(ordBid) || weightByKey.get(ordTitle) || (fmt === 'combo' ? 420 : 350));
    }
    const row = [
      idx + 1,
      o.orderId || o.OrderID || '',
      o.invoiceNumber || o.InvoiceNo || '',
      o.shippingName || o.userName || o.UserName || '',
      o.shippingAddress || o.ShippingAddress || '',
      o.shippingCity || o.city || o.City || '',
      o.shippingPincode || o.pincode || o.Pincode || '',
      o.shippingPhone || o.userMobile || o.UserMobile || '',
      o.bookTitle || o.BookTitle || '',
      fmt === 'combo' ? 'Physical+eBook' : 'Physical',
      estWeight,
      o.trackingNumber || o.TrackingNumber || '',
      '',
    ];
    lines.push(row.map(escapeCsvCell).join(','));
  });
  return lines.join('\n');
}

export interface StaleBookOrdersSummary {
  unpackedOver48h: MonthlyBookDispatchOrderRow[];
  inTransitOver7d: MonthlyBookDispatchOrderRow[];
  totalStaleCount: number;
}

export function findStaleBookOrders(
  orders: ReadonlyArray<MonthlyBookDispatchOrderRow> = [],
  nowMs = Date.now(),
  opts: { unpackedHours?: number; transitDays?: number } = {},
): StaleBookOrdersSummary {
  const unpackedMs = Math.max(1, Number(opts.unpackedHours ?? 48)) * 3600 * 1000;
  const transitMs = Math.max(1, Number(opts.transitDays ?? 7)) * 86400 * 1000;
  const unpackedOver48h: MonthlyBookDispatchOrderRow[] = [];
  const inTransitOver7d: MonthlyBookDispatchOrderRow[] = [];

  for (const ord of orders || []) {
    if (!isPhysicalBookOrderRow(ord)) continue;
    const st = String(ord.status || ord.Status || '').toUpperCase().trim();
    const rawTs = (ord as Record<string, unknown>).updatedAt
      || (ord as Record<string, unknown>).UpdatedAt
      || ord.createdAt
      || ord.CreatedAt
      || '';
    const dt = new Date(String(rawTs));
    if (isNaN(dt.getTime())) continue;
    const ageMs = nowMs - dt.getTime();
    if (ageMs < 0) continue;
    if (st === 'APPROVED' && ageMs >= unpackedMs) {
      unpackedOver48h.push(ord);
    } else if ((st === 'SHIPPED' || st === 'IN_TRANSIT') && ageMs >= transitMs) {
      inTransitOver7d.push(ord);
    }
  }

  return {
    unpackedOver48h,
    inTransitOver7d,
    totalStaleCount: unpackedOver48h.length + inTransitOver7d.length,
  };
}

export interface BookReorderInsight {
  bookId: string;
  title: string;
  stockQty: number;
  soldInWindow: number;
  dailyVelocity: number;
  daysLeft: number | null;
  status: 'URGENT' | 'SOON' | 'OK';
}

export function estimateBookReorderInsights(
  books: ReadonlyArray<{ bookId?: string; BookID?: string; title?: string; Title?: string; stockQty?: number; StockQty?: number; formatType?: string; FormatType?: string }> = [],
  orders: ReadonlyArray<MonthlyBookDispatchOrderRow> = [],
  lookbackDays = 30,
  nowMs = Date.now(),
): BookReorderInsight[] {
  const days = Math.max(7, Math.floor(Number(lookbackDays) || 30));
  const cutoff = nowMs - days * 86400 * 1000;
  const salesByBook = new Map<string, number>();

  for (const ord of orders || []) {
    if (!isPhysicalBookOrderRow(ord)) continue;
    const st = String(ord.status || ord.Status || '').toUpperCase().trim();
    if (st === 'REJECTED' || st === 'CANCELLED' || st === 'REFUNDED' || st === 'RTO') continue;
    const dt = new Date(String(ord.createdAt || ord.CreatedAt || ''));
    if (isNaN(dt.getTime()) || dt.getTime() < cutoff) continue;
    const bid = String((ord as Record<string, unknown>).bookId || (ord as Record<string, unknown>).BookID || ord.bookTitle || ord.BookTitle || '').trim().toLowerCase();
    if (!bid) continue;
    salesByBook.set(bid, (salesByBook.get(bid) || 0) + 1);
  }

  return (books || [])
    .filter((b) => {
      const fmt = String(b.formatType || b.FormatType || 'both').toLowerCase().trim();
      return fmt !== 'virtual';
    })
    .map((b) => {
      const bookId = String(b.bookId || b.BookID || '').trim();
      const title = String(b.title || b.Title || 'Printed Book').trim();
      const stockQty = Math.max(0, Math.floor(Number(b.stockQty ?? b.StockQty ?? 0) || 0));
      const sold = salesByBook.get(bookId.toLowerCase()) || salesByBook.get(title.toLowerCase()) || 0;
      const dailyVelocity = Math.round((sold / days) * 100) / 100;
      const daysLeft = dailyVelocity > 0 ? Math.floor(stockQty / dailyVelocity) : null;
      const status: 'URGENT' | 'SOON' | 'OK' =
        stockQty <= 0 || (daysLeft !== null && daysLeft <= 7)
          ? 'URGENT'
          : stockQty <= 5 || (daysLeft !== null && daysLeft <= 21)
            ? 'SOON'
            : 'OK';
      return { bookId, title, stockQty, soldInWindow: sold, dailyVelocity, daysLeft, status };
    });
}

export interface MultiBookCartItemInput {
  bookId: string;
  title: string;
  formatType: 'physical' | 'virtual' | 'combo';
  unitPriceInr: number;
  qty?: number;
}

export interface MultiBookCartSummary {
  itemCount: number;
  physicalParcelCount: number;
  subtotalInr: number;
  shippingFeeInr: number;
  combinedSavingsHint: string;
  totalPayableInr: number;
  orderNote: string;
}

export function computeMultiBookCartSummary(
  items: ReadonlyArray<MultiBookCartItemInput> = [],
  opts: { freeDeliveryThresholdInr?: number; standardShippingFeeInr?: number } = {},
): MultiBookCartSummary {
  const valid = (items || []).filter((i) => i && i.bookId && Number(i.unitPriceInr) >= 0);
  let itemCount = 0;
  let physicalParcelCount = 0;
  let subtotalInr = 0;
  const labels: string[] = [];

  for (const item of valid) {
    const qty = Math.max(1, Math.min(10, Math.floor(Number(item.qty ?? 1) || 1)));
    itemCount += qty;
    subtotalInr += Math.max(0, Number(item.unitPriceInr) || 0) * qty;
    if (item.formatType === 'physical' || item.formatType === 'combo') {
      physicalParcelCount += qty;
    }
    labels.push(`${item.title.slice(0, 18)} x${qty}`);
  }

  const freeThreshold = Math.max(0, Number(opts.freeDeliveryThresholdInr ?? 499));
  const stdFee = Math.max(0, Number(opts.standardShippingFeeInr ?? 0));
  const shippingFeeInr = physicalParcelCount > 0 && subtotalInr < freeThreshold ? stdFee : 0;
  const singleParcelSaved = physicalParcelCount > 1 && stdFee > 0 ? stdFee * (physicalParcelCount - 1) : 0;
  const combinedSavingsHint =
    physicalParcelCount > 1
      ? singleParcelSaved > 0
        ? `Packed in 1 combined parcel — saves ~₹${singleParcelSaved} extra courier fees.`
        : 'Packed together in 1 combined parcel with 1 UTR verification.'
      : '';

  return {
    itemCount,
    physicalParcelCount,
    subtotalInr: Math.round(subtotalInr * 100) / 100,
    shippingFeeInr,
    combinedSavingsHint,
    totalPayableInr: Math.round((subtotalInr + shippingFeeInr) * 100) / 100,
    orderNote: `CART:${labels.join('; ')}`.slice(0, 60),
  };
}

export function buildWeakWordsPrintSheetHtml(
  words: ReadonlyArray<string> = [],
  studentName = 'Student',
): string {
  const cleanWords = Array.from(
    new Set(
      (words || [])
        .map((w) => String(w || '').trim())
        .filter(Boolean),
    ),
  ).slice(0, 30);
  if (cleanWords.length === 0) {
    return '<p class="rp-re-modal-note">Complete a dictation or typing test first to generate your printable outline practice sheet.</p>';
  }
  const today = new Date().toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' });
  const rows = cleanWords
    .map(
      (word, idx) => `
      <div class="rp-ww-print-row">
        <div class="rp-ww-print-word"><span class="mono-num">${idx + 1}.</span> ${escapePackingHtml(word)}</div>
        <div class="rp-ww-print-lines" aria-hidden="true"><span></span><span></span><span></span></div>
      </div>`,
    )
    .join('');

  return `
    <div class="rp-ww-print-sheet">
      <div class="rp-ww-print-head">
        <div>
          <div class="rp-hp-kicker">SHORTHAND OUTLINE PRACTICE SHEET (A4)</div>
          <h4>${escapePackingHtml(studentName)} — Weak Words Drill (${cleanWords.length} words)</h4>
        </div>
        <div class="mono-num">${escapePackingHtml(today)}</div>
      </div>
      <div class="rp-ww-print-grid">${rows}</div>
      <div class="rp-ww-print-foot">RP Skill | Ranjan Pathshala · Write each shorthand outline 3 times cleanly per word.</div>
    </div>
  `;
}

export interface SpeedPostReceiptParseResult {
  entries: BulkCourierTrackingEntry[];
  skipped: number;
  errors: string[];
}

export function parseSpeedPostReceiptPaste(rawText: unknown): SpeedPostReceiptParseResult {
  const text = String(rawText ?? '').replace(/\r\n/g, '\n').replace(/\r/g, '\n').trim();
  if (!text) return { entries: [], skipped: 0, errors: ['Paste at least one Order ID and Speed Post AWB line.'] };

  const lines = text.split('\n').map((l) => l.trim()).filter(Boolean);
  const entries: BulkCourierTrackingEntry[] = [];
  const errors: string[] = [];
  let skipped = 0;

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    if (/^order\s*id/i.test(line) && /(awb|track|consignment)/i.test(line)) continue;
    const parts = line.split(/[,\t;|]+|\s+/).map((p) => p.trim()).filter(Boolean);
    const orderId = parts.find((p) => /^(BKORD|BKCRT|BO|ORD)-?[A-Z0-9-]+$/i.test(p)) || parts[0] || '';
    const awb = parts.find((p) => p !== orderId && (/^[A-Z]{2}\d{9}IN$/i.test(p) || /^[A-Z0-9]{8,20}$/i.test(p))) || '';
    if (!orderId || !awb) {
      skipped++;
      errors.push(`Line ${i + 1}: Could not detect both Order ID and AWB.`);
      continue;
    }
    entries.push({
      orderId: orderId.toUpperCase(),
      courierPartner: 'India Post',
      trackingNumber: awb.toUpperCase(),
      status: 'SHIPPED',
    });
  }

  return { entries, skipped, errors };
}

export interface BookBundlePresetItem {
  bookId: string;
  title: string;
  formatType: 'physical' | 'combo';
  unitPriceInr: number;
}

export interface BookBundlePreset {
  id: string;
  label: string;
  subtitle: string;
  totalInr: number;
  items: BookBundlePresetItem[];
}

export interface BookBundleCatalogInput {
  bookId?: string;
  BookID?: string;
  id?: string;
  title?: string;
  Title?: string;
  category?: string;
  Category?: string;
  formatType?: string;
  FormatType?: string;
  physicalPrice?: number;
  PhysicalPrice?: number;
  stockQty?: number;
  StockQty?: number;
  isActive?: boolean;
  active?: boolean;
}

export function buildBookBundlePresets(books: ReadonlyArray<BookBundleCatalogInput> = []): BookBundlePreset[] {
  const inStockPhysical = (books || []).filter((b) => {
    const active = b.isActive !== false && b.active !== false;
    const fmt = String(b.formatType || b.FormatType || 'both').toLowerCase().trim();
    const stock = Math.max(0, Math.floor(Number(b.stockQty ?? b.StockQty ?? 0) || 0));
    const price = Math.max(0, Number(b.physicalPrice ?? b.PhysicalPrice ?? 0) || 0);
    return active && fmt !== 'virtual' && stock > 0 && price > 0;
  });

  if (inStockPhysical.length < 2) return [];

  const toItem = (b: BookBundleCatalogInput): BookBundlePresetItem => ({
    bookId: String(b.bookId || b.BookID || b.id || '').trim(),
    title: String(b.title || b.Title || 'Printed Book').trim(),
    formatType: 'physical',
    unitPriceInr: Math.max(0, Number(b.physicalPrice ?? b.PhysicalPrice ?? 0) || 0),
  });

  const presets: BookBundlePreset[] = [];
  const allItems = inStockPhysical.slice(0, 5).map(toItem).filter((x) => x.bookId);
  if (allItems.length >= 2) {
    const sum = allItems.reduce((s, it) => s + it.unitPriceInr, 0);
    presets.push({
      id: 'all-printed-set',
      label: `All Printed Set (${allItems.length} books)`,
      subtitle: 'One combined parcel · single UTR payment',
      totalInr: Math.round(sum * 100) / 100,
      items: allItems,
    });
  }

  const byCat = new Map<string, BookBundleCatalogInput[]>();
  for (const b of inStockPhysical) {
    const cat = String(b.category || b.Category || '').trim();
    if (!cat) continue;
    if (!byCat.has(cat)) byCat.set(cat, []);
    byCat.get(cat)!.push(b);
  }
  for (const [cat, list] of byCat.entries()) {
    if (list.length < 2 || list.length === inStockPhysical.length) continue;
    const catItems = list.slice(0, 4).map(toItem).filter((x) => x.bookId);
    const sum = catItems.reduce((s, it) => s + it.unitPriceInr, 0);
    presets.push({
      id: `cat-${cat.toLowerCase().replace(/[^a-z0-9]+/g, '-')}`,
      label: `${cat} Pack (${catItems.length} books)`,
      subtitle: 'Combined category dispatch',
      totalInr: Math.round(sum * 100) / 100,
      items: catItems,
    });
    if (presets.length >= 3) break;
  }

  return presets;
}

export function buildShippingDelayReminderMessage(order: MonthlyBookDispatchOrderRow): string {
  const orderId = String(order.orderId || order.OrderID || '').trim();
  const recipient = String(order.shippingName || order.userName || order.UserName || 'Student').trim();
  const bookTitle = String(order.bookTitle || order.BookTitle || 'Printed Study Book').trim();
  const courier = String(order.courierPartner || order.CourierPartner || order.courierName || order.CourierName || 'India Post / Courier').trim();
  const awb = String(order.trackingNumber || order.TrackingNumber || '').trim();
  const trackUrl = awb && awb !== '-' ? buildCourierTrackingUrl(courier, awb) : '';

  const lines = [
    `Hello ${recipient},`,
    `We noticed your RP Skill printed book parcel (${orderId} — ${bookTitle}) has been in transit for over 7 days.`,
    `Courier: ${courier}${awb && awb !== '-' ? ` | AWB: ${awb}` : ''}`,
  ];
  if (trackUrl) lines.push(`Latest Status: ${trackUrl}`);
  lines.push('Please reply here if you have received it or need us to raise a transit follow-up with the courier.');
  lines.push('— RP Skill & Ranjan Pathshala Dispatch Desk');
  return lines.join('\n');
}

