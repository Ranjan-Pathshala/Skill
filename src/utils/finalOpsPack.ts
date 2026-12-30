/**
 * RP Skill | Ranjan Pathshala — Final Zero-Cost Storefront, Practice & Ops Pack
 *
 * Pure, framework-free, strict-TS helpers unit-tested via `node:test`.
 */

import { escapeHtmlAttr as esc } from './htmlSafe.ts';
import { escapeCsvCell, type MonthlyBookDispatchOrderRow } from './bookShipping.ts';

/* --------------------------------------------------------------------------
 * #2 Offline Indian PIN -> City/State Auto-Fill Lookup (2-digit + key 3-digit prefixes)
 * -------------------------------------------------------------------------- */
const PIN_PREFIX3_MAP: Record<string, { city: string; state: string }> = {
  '110': { city: 'New Delhi', state: 'Delhi' },
  '122': { city: 'Gurugram', state: 'Haryana' },
  '160': { city: 'Chandigarh', state: 'Chandigarh' },
  '201': { city: 'Noida / Ghaziabad', state: 'Uttar Pradesh' },
  '226': { city: 'Lucknow', state: 'Uttar Pradesh' },
  '221': { city: 'Varanasi', state: 'Uttar Pradesh' },
  '211': { city: 'Prayagraj', state: 'Uttar Pradesh' },
  '208': { city: 'Kanpur', state: 'Uttar Pradesh' },
  '302': { city: 'Jaipur', state: 'Rajasthan' },
  '380': { city: 'Ahmedabad', state: 'Gujarat' },
  '400': { city: 'Mumbai', state: 'Maharashtra' },
  '411': { city: 'Pune', state: 'Maharashtra' },
  '440': { city: 'Nagpur', state: 'Maharashtra' },
  '462': { city: 'Bhopal', state: 'Madhya Pradesh' },
  '452': { city: 'Indore', state: 'Madhya Pradesh' },
  '500': { city: 'Hyderabad', state: 'Telangana' },
  '560': { city: 'Bengaluru', state: 'Karnataka' },
  '600': { city: 'Chennai', state: 'Tamil Nadu' },
  '700': { city: 'Kolkata', state: 'West Bengal' },
  '751': { city: 'Bhubaneswar', state: 'Odisha' },
  '781': { city: 'Guwahati', state: 'Assam' },
  '800': { city: 'Patna', state: 'Bihar' },
  '801': { city: 'Patna District', state: 'Bihar' },
  '802': { city: 'Bhojpur / Ara', state: 'Bihar' },
  '803': { city: 'Nalanda', state: 'Bihar' },
  '812': { city: 'Bhagalpur', state: 'Bihar' },
  '823': { city: 'Gaya', state: 'Bihar' },
  '834': { city: 'Ranchi', state: 'Jharkhand' },
  '842': { city: 'Muzaffarpur', state: 'Bihar' },
  '846': { city: 'Darbhanga', state: 'Bihar' },
  '851': { city: 'Begusarai', state: 'Bihar' },
};

const PIN_PREFIX2_STATE: Record<string, string> = {
  '11': 'Delhi',
  '12': 'Haryana',
  '13': 'Haryana',
  '14': 'Punjab',
  '15': 'Punjab',
  '16': 'Chandigarh / Punjab',
  '17': 'Himachal Pradesh',
  '18': 'Jammu & Kashmir',
  '19': 'Jammu & Kashmir',
  '20': 'Uttar Pradesh',
  '21': 'Uttar Pradesh',
  '22': 'Uttar Pradesh',
  '23': 'Uttar Pradesh',
  '24': 'Uttar Pradesh / Uttarakhand',
  '25': 'Uttar Pradesh',
  '26': 'Uttarakhand / Uttar Pradesh',
  '27': 'Uttar Pradesh',
  '28': 'Uttar Pradesh',
  '30': 'Rajasthan',
  '31': 'Rajasthan',
  '32': 'Rajasthan',
  '33': 'Rajasthan',
  '34': 'Rajasthan',
  '36': 'Gujarat',
  '37': 'Gujarat',
  '38': 'Gujarat',
  '39': 'Gujarat',
  '40': 'Maharashtra',
  '41': 'Maharashtra',
  '42': 'Maharashtra',
  '43': 'Maharashtra',
  '44': 'Maharashtra',
  '45': 'Madhya Pradesh',
  '46': 'Madhya Pradesh',
  '47': 'Madhya Pradesh',
  '48': 'Madhya Pradesh',
  '49': 'Chhattisgarh',
  '50': 'Telangana',
  '51': 'Andhra Pradesh',
  '52': 'Andhra Pradesh',
  '53': 'Andhra Pradesh',
  '56': 'Karnataka',
  '57': 'Karnataka',
  '58': 'Karnataka',
  '59': 'Karnataka',
  '60': 'Tamil Nadu',
  '61': 'Tamil Nadu',
  '62': 'Tamil Nadu',
  '63': 'Tamil Nadu',
  '64': 'Tamil Nadu',
  '67': 'Kerala',
  '68': 'Kerala',
  '69': 'Kerala',
  '70': 'West Bengal',
  '71': 'West Bengal',
  '72': 'West Bengal',
  '73': 'West Bengal / Sikkim',
  '74': 'West Bengal / A&N',
  '75': 'Odisha',
  '76': 'Odisha',
  '77': 'Odisha',
  '78': 'Assam',
  '79': 'Northeast India',
  '80': 'Bihar',
  '81': 'Bihar / Jharkhand',
  '82': 'Bihar / Jharkhand',
  '83': 'Jharkhand',
  '84': 'Bihar',
  '85': 'Bihar',
};

export function lookupCityStateByPincode(rawPin: unknown): {
  found: boolean;
  city: string;
  state: string;
} {
  const pin = String(rawPin || '').replace(/\D/g, '').slice(0, 6);
  if (!/^[1-9][0-9]{5}$/.test(pin)) return { found: false, city: '', state: '' };
  const exact = PIN_PREFIX3_MAP[pin.slice(0, 3)];
  if (exact) return { found: true, city: exact.city, state: exact.state };
  const st = PIN_PREFIX2_STATE[pin.slice(0, 2)] || '';
  return st ? { found: true, city: '', state: st } : { found: false, city: '', state: '' };
}

/* --------------------------------------------------------------------------
 * #1 & #6 Printable 4x6 Thermal Courier Sticker Sheet (+ Unboxing Video Notice)
 * -------------------------------------------------------------------------- */
export function buildThermalShippingLabelsHtml(
  orders: ReadonlyArray<MonthlyBookDispatchOrderRow>,
  instituteName = 'RP Skill | Ranjan Pathshala',
): string {
  const list = (orders || []).filter((o) => o && (o.orderId || o.OrderID));
  if (!list.length) return '<p>No approved physical parcels found to print labels.</p>';
  return `<div class="rp-thermal-sheet">${list.map((o) => {
    const oid = String(o.orderId || o.OrderID || '').trim();
    const to = String(o.shippingName || o.userName || 'Student').trim();
    const phone = String(o.shippingPhone || o.userMobile || '').trim();
    const addr = String(o.shippingAddress || '').trim();
    const pin = String(o.pincode || o.Pincode || '').trim();
    const title = String(o.bookTitle || o.BookTitle || 'Printed Study Book').trim();
    const wt = Math.max(0, Number(o.weightGrams || 0) || 0);
    return `<div class="rp-thermal-sticker">
      <div class="rp-th-top"><span>PREPAID BOOK PARCEL · COD ₹0</span><span class="mono-num">${esc(oid)}</span></div>
      <div class="rp-th-to">
        <div class="rp-th-lbl">TO:</div>
        <div class="rp-th-name">${esc(to)}</div>
        <div class="rp-th-addr">${esc(addr || 'Address on order')}</div>
        <div class="rp-th-pin mono-num">PIN: ${esc(pin || '-')}${phone ? ` · Mob: ${esc(phone)}` : ''}</div>
      </div>
      <div class="rp-th-item"><strong>Item:</strong> ${esc(title)}${wt > 0 ? ` (${wt}g)` : ''}</div>
      <div class="rp-th-from">FROM: ${esc(instituteName)} · Handle with care (Do Not Fold)</div>
      <div class="rp-th-unbox">IMPORTANT: Record a clear 360° unboxing video before opening the seal for instant replacement cover.</div>
    </div>`;
  }).join('')}</div>`;
}

/* --------------------------------------------------------------------------
 * #4 Return / RTO Reason Analytics Breakdown
 * -------------------------------------------------------------------------- */
export function computeRtoReasonBreakdown(
  orders: ReadonlyArray<Record<string, unknown>>,
): Array<{ reason: string; count: number }> {
  const counts = new Map<string, number>();
  for (const o of orders || []) {
    const st = String(o.status || o.Status || '').toUpperCase().trim();
    if (st !== 'RTO' && st !== 'CANCELLED' && st !== 'REJECTED' && st !== 'REFUNDED') continue;
    const note = String(o.adminNote || o.AdminNote || o.refundReason || o.reason || '').trim();
    let bucket = 'Other / Unspecified';
    if (/wrong|incomplete|address|pin/i.test(note)) bucket = 'Wrong / Incomplete Address';
    else if (/refused|rejected|declined/i.test(note)) bucket = 'Buyer Refused Parcel';
    else if (/unreachable|phone|door locked|not available/i.test(note)) bucket = 'Recipient Unreachable';
    else if (/cancel|before approval/i.test(note) || st === 'CANCELLED') bucket = 'Student Cancelled';
    else if (/utr|payment|mismatch/i.test(note)) bucket = 'Payment / UTR Mismatch';
    counts.set(bucket, (counts.get(bucket) || 0) + 1);
  }
  return Array.from(counts.entries())
    .map(([reason, count]) => ({ reason, count }))
    .sort((a, b) => b.count - a.count);
}

/* --------------------------------------------------------------------------
 * #8 Auto-Suggest Bundle Savings Calculator
 * -------------------------------------------------------------------------- */
export function computeBundleSavingsBadge(
  physicalPrice: number,
  virtualPrice: number,
  comboPrice?: number,
): { hasComboSavings: boolean; sumPrice: number; comboPrice: number; savedInr: number; savedPct: number } {
  const p = Math.max(0, Number(physicalPrice || 0) || 0);
  const v = Math.max(0, Number(virtualPrice || 0) || 0);
  const sumPrice = p + v;
  const resolvedCombo = comboPrice !== undefined && Number(comboPrice) > 0
    ? Number(comboPrice)
    : Math.round(sumPrice * 0.85);
  if (p <= 0 || v <= 0 || resolvedCombo >= sumPrice) {
    return { hasComboSavings: false, sumPrice, comboPrice: resolvedCombo, savedInr: 0, savedPct: 0 };
  }
  const savedInr = Math.round(sumPrice - resolvedCombo);
  const savedPct = Math.round((savedInr / sumPrice) * 100);
  return { hasComboSavings: savedInr > 0, sumPrice, comboPrice: resolvedCombo, savedInr, savedPct };
}

/* --------------------------------------------------------------------------
 * #9 & #26 Indian FY Apr–Mar Accountant CSV (optional PII Strip Mode)
 * -------------------------------------------------------------------------- */
export function resolveIndianFyRange(fyLabel: string): { startYmd: string; endYmd: string } {
  const m = String(fyLabel || '').trim().match(/^(\d{4})/);
  const startYear = m ? Number(m[1]) : new Date().getFullYear();
  return {
    startYmd: `${startYear}-04-01`,
    endYmd: `${startYear + 1}-03-31`,
  };
}

export function buildFyBookAccountantCsv(
  orders: ReadonlyArray<Record<string, unknown>>,
  fyLabel: string,
  stripPii = true,
): string {
  const { startYmd, endYmd } = resolveIndianFyRange(fyLabel);
  const header = stripPii
    ? ['Date', 'InvoiceNo', 'OrderId', 'Status', 'Format', 'BookTitle', 'Pincode', 'TaxClass', 'AmountINR', 'DiscountINR', 'PaymentRef']
    : ['Date', 'InvoiceNo', 'OrderId', 'Status', 'Format', 'BookTitle', 'StudentName', 'Phone', 'Pincode', 'TaxClass', 'AmountINR', 'DiscountINR', 'PaymentRef'];
  const rows: string[] = [header.map(escapeCsvCell).join(',')];
  for (const o of orders || []) {
    const rawDate = String(o.createdAt || o.CreatedAt || '').slice(0, 10);
    if (/^\d{4}-\d{2}-\d{2}$/.test(rawDate) && (rawDate < startYmd || rawDate > endYmd)) continue;
    const fmt = String(o.formatChosen || o.formatType || 'physical').toLowerCase();
    const taxClass = fmt === 'virtual' ? 'Digital eBook (SAC 998431)' : 'Printed Books (HSN 4901 · 0% GST)';
    const cols = stripPii
      ? [
          rawDate || '-',
          o.invoiceNumber || o.InvoiceNumber || '-',
          o.orderId || o.OrderID || '-',
          o.status || o.Status || 'PENDING',
          fmt,
          o.bookTitle || o.BookTitle || 'Book',
          o.pincode || o.Pincode || '-',
          taxClass,
          o.amountPaid ?? o.amount ?? 0,
          o.discountAmount ?? 0,
          o.paymentRef || o.PaymentRef || '-',
        ]
      : [
          rawDate || '-',
          o.invoiceNumber || o.InvoiceNumber || '-',
          o.orderId || o.OrderID || '-',
          o.status || o.Status || 'PENDING',
          fmt,
          o.bookTitle || o.BookTitle || 'Book',
          o.shippingName || o.userName || 'Student',
          o.shippingPhone || o.phone || '-',
          o.pincode || o.Pincode || '-',
          taxClass,
          o.amountPaid ?? o.amount ?? 0,
          o.discountAmount ?? 0,
          o.paymentRef || o.PaymentRef || '-',
        ];
    rows.push(cols.map(escapeCsvCell).join(','));
  }
  return rows.join('\n');
}

/* --------------------------------------------------------------------------
 * #18 Printable Monthly Streak & Attendance Certificate HTML
 * -------------------------------------------------------------------------- */
export function buildStreakCertificatePrintHtml(opts: {
  studentName?: string;
  batch?: string;
  streakDays?: number;
  avgWpm?: number;
  avgAccuracy?: number;
  monthLabel?: string;
}): string {
  const name = String(opts.studentName || 'Student').trim();
  const batch = String(opts.batch || 'RP Skill Learner').trim();
  const streak = Math.max(0, Math.floor(Number(opts.streakDays || 0) || 0));
  const wpm = Math.max(0, Math.round(Number(opts.avgWpm || 0) || 0));
  const acc = Math.max(0, Math.min(100, Math.round(Number(opts.avgAccuracy || 0) || 0)));
  const month = String(opts.monthLabel || new Date().toLocaleDateString('en-IN', { month: 'long', year: 'numeric' }));
  return `
    <div class="rp-cert-sheet">
      <div class="rp-cert-kicker">RP SKILL | RANJAN PATHSHALA — CERTIFICATE OF CONSISTENCY</div>
      <h2>Practice &amp; Skill Recognition</h2>
      <p>Proudly presented to</p>
      <div class="rp-cert-name">${esc(name)}</div>
      <div class="rp-cert-meta">Batch: <strong>${esc(batch)}</strong> · Period: <strong>${esc(month)}</strong></div>
      <div class="rp-cert-stats mono-num">
        <span>Active Streak: <strong>${streak} Days</strong></span>
        <span>Avg Speed: <strong>${wpm} WPM</strong></span>
        <span>Accuracy: <strong>${acc}%</strong></span>
      </div>
      <div class="rp-cert-foot">Verified Portal Progress Record · Zero-Fee Student Achievement Printout</div>
    </div>
  `;
}

/* --------------------------------------------------------------------------
 * #21 Scheduled Holiday Calendar Dispatch Match
 * -------------------------------------------------------------------------- */
export function checkHolidayDispatchStatus(
  holidays: ReadonlyArray<{ date?: string; Date?: string; title?: string; name?: string }>,
  todayYmd = new Date().toISOString().slice(0, 10),
): { isHoliday: boolean; title: string } {
  for (const h of holidays || []) {
    const d = String(h?.date || h?.Date || '').trim().slice(0, 10);
    if (d === todayYmd) {
      return { isHoliday: true, title: String(h?.title || h?.name || 'Scheduled Institute Holiday').trim() };
    }
  }
  return { isHoliday: false, title: '' };
}

/* --------------------------------------------------------------------------
 * #22 Per-Batch Revenue & Printed Book Attach Rate Summary
 * -------------------------------------------------------------------------- */
export interface BatchBookAttachRow {
  batch: string;
  students: number;
  feeRevenueInr: number;
  bookBuyers: number;
  bookRevenueInr: number;
  attachRatePct: number;
}

export function computeBatchRevenueAndBookAttachSummary(
  users: ReadonlyArray<Record<string, unknown>>,
  feeRows: ReadonlyArray<Record<string, unknown>>,
  bookOrders: ReadonlyArray<Record<string, unknown>>,
): BatchBookAttachRow[] {
  const userBatchMap = new Map<string, string>();
  const stats = new Map<string, { students: number; feeRevenueInr: number; buyers: Set<string>; bookRevenueInr: number }>();
  const ensure = (b: string) => {
    const key = b || 'RP-Trail';
    let entry = stats.get(key);
    if (!entry) {
      entry = { students: 0, feeRevenueInr: 0, buyers: new Set<string>(), bookRevenueInr: 0 };
      stats.set(key, entry);
    }
    return entry;
  };
  for (const u of users || []) {
    const uid = String(u.userId || u.UserID || '').trim().toLowerCase();
    const role = String(u.role || u.Role || 'user').toLowerCase().trim();
    if (role === 'admin' || role === 'superadmin') continue;
    const batch = String(u.batch || u.Batch || 'RP-Trail').split(',')[0].trim() || 'RP-Trail';
    if (uid) userBatchMap.set(uid, batch);
    ensure(batch).students += 1;
  }
  for (const f of feeRows || []) {
    const st = String(f.status || f.Status || '').toUpperCase().trim();
    if (st !== 'APPROVED' && st !== 'VERIFIED' && st !== 'PAID') continue;
    const uid = String(f.userId || f.UserID || '').trim().toLowerCase();
    const b = String(f.batch || f.Batch || userBatchMap.get(uid) || 'RP-Trail').trim();
    ensure(b).feeRevenueInr += Math.max(0, Number(f.amount || f.Amount || 0) || 0);
  }
  for (const o of bookOrders || []) {
    const st = String(o.status || o.Status || '').toUpperCase().trim();
    if (st === 'REJECTED' || st === 'CANCELLED' || st === 'REFUNDED') continue;
    const uid = String(o.userId || o.UserID || '').trim().toLowerCase();
    const b = userBatchMap.get(uid) || 'RP-Trail';
    const e = ensure(b);
    if (uid) e.buyers.add(uid);
    e.bookRevenueInr += Math.max(0, Number(o.amountPaid ?? o.amount ?? 0) || 0);
  }
  return Array.from(stats.entries())
    .map(([batch, s]) => ({
      batch,
      students: s.students,
      feeRevenueInr: Math.round(s.feeRevenueInr),
      bookBuyers: s.buyers.size,
      bookRevenueInr: Math.round(s.bookRevenueInr),
      attachRatePct: s.students > 0 ? Math.round((s.buyers.size / s.students) * 100) : 0,
    }))
    .sort((a, b) => b.students - a.students);
}

/* --------------------------------------------------------------------------
 * #25 Bulk WhatsApp Expiring-Plan Follow-Up Queue Builder
 * -------------------------------------------------------------------------- */
export interface FollowUpQueueItem {
  userId: string;
  name: string;
  batch: string;
  mobile: string;
  daysLeft: number;
  message: string;
  waUrl: string;
}

export function buildFollowUpQueueItems(
  users: ReadonlyArray<Record<string, unknown>>,
  nowMs = Date.now(),
): FollowUpQueueItem[] {
  const out: FollowUpQueueItem[] = [];
  for (const u of users || []) {
    const role = String(u.role || u.Role || 'user').toLowerCase().trim();
    if (role === 'admin' || role === 'superadmin') continue;
    const validRaw = String(u.enrollmentValidUntil || u.batchValidUntil || '').trim();
    if (!/^\d{4}-\d{2}-\d{2}$/.test(validRaw)) continue;
    const endMs = new Date(`${validRaw}T23:59:59Z`).getTime();
    if (!Number.isFinite(endMs)) continue;
    const daysLeft = Math.ceil((endMs - nowMs) / 86400000);
    if (daysLeft > 7 || daysLeft < -30) continue;
    const digits = String(u.mobile || u.Mobile || u.phone || '').replace(/\D/g, '').slice(-10);
    if (digits.length !== 10) continue;
    const name = String(u.name || u.Name || 'Student').trim();
    const batch = String(u.batch || u.Batch || 'RP Batch').trim();
    const msg = daysLeft < 0
      ? `Namaste ${name}, your RP Skill (${batch}) plan expired on ${validRaw}. Renew inside the portal to continue practice tests & live contests.`
      : `Namaste ${name}, reminder from RP Skill | Ranjan Pathshala: your ${batch} plan expires on ${validRaw} (${daysLeft}d left). Renew early for uninterrupted practice!`;
    out.push({
      userId: String(u.userId || u.UserID || '').trim(),
      name,
      batch,
      mobile: digits,
      daysLeft,
      message: msg,
      waUrl: `https://wa.me/91${digits}?text=${encodeURIComponent(msg)}`,
    });
  }
  return out.sort((a, b) => a.daysLeft - b.daysLeft);
}

/* --------------------------------------------------------------------------
 * #14 Metronome BPM Interval Calculator
 * -------------------------------------------------------------------------- */
export function computeMetronomeIntervalMs(bpm: number): number {
  const safeBpm = Math.max(40, Math.min(180, Math.round(Number(bpm || 80) || 80)));
  return Math.round(60000 / safeBpm);
}

/* --------------------------------------------------------------------------
 * #32 Stale Client-Side Draft / Cache Storage Pruning (>30d)
 * -------------------------------------------------------------------------- */
export function pruneStaleLocalStorageEntries(
  storage: Pick<Storage, 'length' | 'key' | 'getItem' | 'removeItem'> | null | undefined,
  nowMs = Date.now(),
  maxAgeDays = 30,
): number {
  if (!storage) return 0;
  const maxMs = Math.max(1, maxAgeDays) * 86400000;
  const toDelete: string[] = [];
  for (let i = 0; i < storage.length; i++) {
    const k = storage.key(i);
    if (!k || (!k.startsWith('rp_draft_') && !k.startsWith('rp_cache_'))) continue;
    const raw = storage.getItem(k);
    if (!raw) continue;
    try {
      const parsed = JSON.parse(raw) as { savedAt?: unknown; ts?: unknown; updatedAt?: unknown };
      const tsRaw = parsed?.savedAt ?? parsed?.ts ?? parsed?.updatedAt;
      const ms = typeof tsRaw === 'number' ? tsRaw : new Date(String(tsRaw || '')).getTime();
      if (Number.isFinite(ms) && nowMs - ms > maxMs) toDelete.push(k);
    } catch {
      // ignore non-JSON drafts
    }
  }
  for (const k of toDelete) storage.removeItem(k);
  return toDelete.length;
}
