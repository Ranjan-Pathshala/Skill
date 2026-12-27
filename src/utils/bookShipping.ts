/**
 * Physical Book Delivery Validation, Shipping Breakdown & Printable Courier Packing Slip Generator.
 */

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

function escapePackingHtml(value: unknown): string {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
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
        <span>PREPAID PARCEL · COD ₹0</span>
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
  formatChosen?: string;
  FormatChosen?: string;
  city?: string;
  City?: string;
  courierPartner?: string;
  CourierPartner?: string;
  paymentRef?: string;
  PaymentRef?: string;
  AmountPaid?: number;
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

