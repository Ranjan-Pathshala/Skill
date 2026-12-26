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
  bookTitle?: string;
  BookTitle?: string;
  formatType?: string;
  formatChosen?: string;
  FormatType?: string;
  amount?: number;
  amountPaid?: number;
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
  const amt = Math.max(0, Number(order.amount ?? order.amountPaid ?? order.Amount ?? 0));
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

