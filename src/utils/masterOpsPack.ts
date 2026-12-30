/**
 * RP Skill | Ranjan Pathshala — Master Zero-Cost Operations & Study Logic Pack
 *
 * Pure, framework-free, strict-TS helpers unit-tested via `node:test`.
 * All functions are side-effect free (except explicit storage/CSV helpers) and XSS-safe.
 */

import { escapeHtmlAttr as esc } from './htmlSafe.ts';
import { escapeCsvCell, parseBookCartItemsJson, type MonthlyBookDispatchOrderRow } from './bookShipping.ts';

/* --------------------------------------------------------------------------
 * #4 Per-PIN + Weight Shipping Slab Calculator (India Post Speed Post slabs)
 * -------------------------------------------------------------------------- */
export interface ShippingSlabResult {
  validPin: boolean;
  zone: 'LOCAL' | 'METRO' | 'STANDARD' | 'REMOTE';
  zoneLabel: string;
  weightGrams: number;
  shippingFeeInr: number;
  etaDaysLabel: string;
}

export function computeShippingSlabByPincode(
  rawPin: unknown,
  rawWeightGrams: unknown,
  opts?: { homePrefix2?: string; freeAboveInr?: number; orderSubtotalInr?: number },
): ShippingSlabResult {
  const pin = String(rawPin || '').replace(/\D/g, '').slice(0, 6);
  const weightGrams = Math.max(50, Math.min(20000, Math.round(Number(rawWeightGrams || 350) || 350)));
  if (!/^[1-9][0-9]{5}$/.test(pin)) {
    return { validPin: false, zone: 'STANDARD', zoneLabel: 'Invalid PIN', weightGrams, shippingFeeInr: 0, etaDaysLabel: 'Enter 6-digit PIN' };
  }
  const homePfx = String(opts?.homePrefix2 || '80').replace(/\D/g, '').slice(0, 2);
  const metroPrefixes = new Set(['11', '40', '56', '60', '70', '50', '38', '41']);
  const remotePrefixes = new Set(['18', '19', '78', '79', '74', '68']);

  let zone: ShippingSlabResult['zone'] = 'STANDARD';
  let zoneLabel = 'Rest of India';
  let base500g = 65;
  let add500g = 35;
  let etaDaysLabel = '4–7 working days';

  if (homePfx && pin.startsWith(homePfx)) {
    zone = 'LOCAL';
    zoneLabel = 'Local / Home State';
    base500g = 40;
    add500g = 20;
    etaDaysLabel = '2–4 working days';
  } else if (remotePrefixes.has(pin.slice(0, 2))) {
    zone = 'REMOTE';
    zoneLabel = 'Northeast / Remote Zone';
    base500g = 90;
    add500g = 45;
    etaDaysLabel = '7–12 working days';
  } else if (metroPrefixes.has(pin.slice(0, 2))) {
    zone = 'METRO';
    zoneLabel = 'Metro Corridor';
    base500g = 55;
    add500g = 30;
    etaDaysLabel = '3–6 working days';
  }

  const slabs = Math.max(1, Math.ceil(weightGrams / 500));
  let shippingFeeInr = base500g + (slabs - 1) * add500g;
  const freeAbove = Number(opts?.freeAboveInr || 0) || 0;
  const subtotal = Number(opts?.orderSubtotalInr || 0) || 0;
  if (freeAbove > 0 && subtotal >= freeAbove && zone !== 'REMOTE') {
    shippingFeeInr = 0;
  }

  return { validPin: true, zone, zoneLabel, weightGrams, shippingFeeInr, etaDaysLabel };
}

/* --------------------------------------------------------------------------
 * #12 Courier-Specific AWB Format Validator
 * -------------------------------------------------------------------------- */
export function validateCourierAwbFormat(
  courierPartner: unknown,
  rawAwb: unknown,
): { valid: boolean; normalized: string; message: string } {
  const awb = String(rawAwb || '').replace(/\s+/g, '').toUpperCase();
  const c = String(courierPartner || '').toLowerCase();
  if (!awb) return { valid: false, normalized: '', message: 'Enter a tracking / AWB number.' };
  if (/india\s*post|speed\s*post|ems/i.test(c)) {
    const ok = /^[A-Z]{2}\d{9}IN$/.test(awb);
    return {
      valid: ok,
      normalized: awb,
      message: ok ? 'Valid India Post Speed Post consignment format.' : 'Expected 13-character India Post format like EE123456789IN.',
    };
  }
  if (/delhivery/i.test(c)) {
    const ok = /^\d{12,14}$/.test(awb);
    return { valid: ok, normalized: awb, message: ok ? 'Valid Delhivery AWB.' : 'Delhivery AWBs are typically 12–14 digits.' };
  }
  if (/dtdc/i.test(c)) {
    const ok = /^[A-Z0-9]{8,14}$/.test(awb);
    return { valid: ok, normalized: awb, message: ok ? 'Valid DTDC consignment code.' : 'DTDC codes are 8–14 alphanumeric characters.' };
  }
  if (/blue\s*dart/i.test(c)) {
    const ok = /^\d{8,11}$/.test(awb);
    return { valid: ok, normalized: awb, message: ok ? 'Valid Blue Dart AWB.' : 'Blue Dart AWBs are 8–11 digits.' };
  }
  const ok = /^[A-Z0-9_-]{6,22}$/.test(awb);
  return { valid: ok, normalized: awb, message: ok ? 'AWB format looks valid.' : 'AWB must be 6–22 alphanumeric characters.' };
}

/* --------------------------------------------------------------------------
 * #13 "Ready to Pack" Grouped Pick-List by Book Title
 * -------------------------------------------------------------------------- */
export interface PickListRow {
  bookId: string;
  title: string;
  qty: number;
  orderIds: string[];
}

export function buildGroupedPickListByBook(orders: ReadonlyArray<MonthlyBookDispatchOrderRow>): PickListRow[] {
  const byKey = new Map<string, PickListRow>();
  for (const ord of orders || []) {
    const st = String(ord.status || ord.Status || '').toUpperCase().trim();
    if (st !== 'APPROVED') continue;
    const oid = String(ord.orderId || ord.OrderID || '').trim();
    const rawItems = String(ord.itemsJson || '');
    const parsedItems = parseBookCartItemsJson(rawItems);
    if (parsedItems.length > 0) {
      for (const it of parsedItems) {
        if (it.formatType !== 'physical' && it.formatType !== 'combo') continue;
        const key = it.bookId || it.title.toLowerCase();
        const row = byKey.get(key) || { bookId: it.bookId || key, title: it.title, qty: 0, orderIds: [] };
        row.qty += Math.max(1, Number(it.qty || 1) || 1);
        if (oid && !row.orderIds.includes(oid)) row.orderIds.push(oid);
        byKey.set(key, row);
      }
      continue;
    }
    const fmt = String(ord.formatChosen || ord.formatType || '').toLowerCase().trim();
    if (fmt !== 'physical' && fmt !== 'combo' && fmt !== 'hardcopy') continue;
    const bid = String(ord.bookId || '').trim();
    const title = String(ord.bookTitle || ord.BookTitle || 'Printed Book').trim();
    const key = bid || title.toLowerCase();
    const row = byKey.get(key) || { bookId: bid || key, title, qty: 0, orderIds: [] };
    row.qty += 1;
    if (oid && !row.orderIds.includes(oid)) row.orderIds.push(oid);
    byKey.set(key, row);
  }
  return Array.from(byKey.values()).sort((a, b) => b.qty - a.qty || a.title.localeCompare(b.title));
}

export function formatPickListText(orders: ReadonlyArray<MonthlyBookDispatchOrderRow>): string {
  const rows = buildGroupedPickListByBook(orders);
  if (!rows.length) return 'RP Skill Pick List: 0 approved physical parcels waiting to pack.';
  const totalCopies = rows.reduce((s, r) => s + r.qty, 0);
  const lines = [
    `RP Skill — One-Room Pick List (${totalCopies} total copies across ${rows.length} titles)`,
    ...rows.map((r) => `[ ] Pull ${r.qty}x  ${r.title}  (Orders: ${r.orderIds.join(', ')})`),
  ];
  return lines.join('\n');
}

/* --------------------------------------------------------------------------
 * #14 Missing-Parcel Courier Claim Letter Generator
 * -------------------------------------------------------------------------- */
export function buildMissingParcelClaimLetter(
  order: MonthlyBookDispatchOrderRow,
  sender?: { instituteName?: string; phone?: string; email?: string },
): string {
  const inst = String(sender?.instituteName || 'RP Skill | Ranjan Pathshala').trim();
  const oid = String(order.orderId || order.OrderID || '-').trim();
  const awb = String(order.trackingNumber || order.TrackingNumber || '-').trim();
  const courier = String(order.courierPartner || order.CourierPartner || order.courierName || 'India Post (Speed Post)').trim();
  const recipient = String(order.shippingName || order.userName || 'Student').trim();
  const pin = String(order.pincode || order.Pincode || '-').trim();
  const amt = Math.max(0, Number(order.amountPaid ?? 0) || 0);
  const today = new Date().toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' });
  return [
    `Date: ${today}`,
    `To: Customer Support / Nodal Officer, ${courier}`,
    `Subject: Urgent Transit Inquiry / Missing Parcel Claim — Consignment ${awb} (Order ${oid})`,
    '',
    `Dear Sir/Madam,`,
    `We dispatched a prepaid printed educational book parcel from ${inst} under consignment/AWB ${awb} addressed to ${recipient} (PIN: ${pin}, Declared Value: Rs. ${amt}).`,
    `As of today, the parcel has been in transit for over 7 days without confirmed delivery. Kindly trace the article, expedite delivery, or share the formal claim procedure if lost/misrouted.`,
    '',
    `Sender: ${inst}${sender?.phone ? ` | Phone: ${sender.phone}` : ''}${sender?.email ? ` | Email: ${sender.email}` : ''}`,
  ].join('\n');
}

/* --------------------------------------------------------------------------
 * #3 & #11 Itemized Multi-Book Cart Invoice HTML (GST / Tax-Exempt HSN 4901)
 * -------------------------------------------------------------------------- */
export function formatBookInvoiceTaxNotice(opts?: { gstEnabled?: boolean; gstin?: string }): string {
  if (opts?.gstEnabled && opts.gstin) {
    return `GST Invoice (HSN 4901 / 4902 — Printed Books 0% GST) · GSTIN: ${String(opts.gstin).trim()}`;
  }
  return 'Tax-Exempt Educational Printed Books Bill of Supply (HSN 4901 · Non-GST / Small Supplier)';
}

export function buildItemizedCartInvoiceHtml(
  order: MonthlyBookDispatchOrderRow & { couponCode?: string; discountAmount?: number; invoiceNumber?: string; InvoiceNo?: string },
  opts?: { instituteName?: string; gstEnabled?: boolean; gstin?: string },
): string {
  const inst = String(opts?.instituteName || 'RP Skill | Ranjan Pathshala').trim();
  const oid = String(order.orderId || order.OrderID || '').trim();
  const inv = String(order.invoiceNumber || order.InvoiceNo || oid).trim();
  const parsed = parseBookCartItemsJson(order.itemsJson);
  const rows = parsed.length > 0
    ? parsed
    : [{
        bookId: String(order.bookId || ''),
        title: String(order.bookTitle || order.BookTitle || 'Book Order'),
        formatType: String(order.formatChosen || order.formatType || 'physical') as 'physical' | 'virtual' | 'combo',
        unitPriceInr: Math.max(0, Number(order.amountPaid ?? 0) || 0),
        qty: 1,
      }];
  const disc = Math.max(0, Number(order.discountAmount || 0) || 0);
  const net = Math.max(0, Number(order.amountPaid ?? 0) || 0);
  const coupon = String(order.couponCode || '').trim();
  const recipient = String(order.shippingName || order.userName || 'Student').trim();

  return `
    <div class="rp-ww-print-sheet rp-cbt-print-sheet">
      <div class="rp-ww-print-head">
        <div>
          <div class="rp-hp-kicker">${esc(formatBookInvoiceTaxNotice(opts))}</div>
          <h4>${esc(inst)} — Invoice ${esc(inv)}</h4>
        </div>
        <div class="mono-num">Order: ${esc(oid)}</div>
      </div>
      <div style="font-size:11.5px; margin-bottom:8px;">
        <strong>Billed To:</strong> ${esc(recipient)}${order.shippingAddress ? ` · ${esc(String(order.shippingAddress))}` : ''}${order.pincode ? ` (${esc(String(order.pincode))})` : ''}
      </div>
      <table class="rp-diag-table rp-planner-print-table">
        <thead><tr><th>#</th><th>Title</th><th>Format</th><th>Qty</th><th>Rate (₹)</th><th>Amount (₹)</th></tr></thead>
        <tbody>
          ${rows.map((it, idx) => `<tr>
            <td class="mono-num">${idx + 1}</td>
            <td>${esc(it.title)}</td>
            <td>${esc(it.formatType)}</td>
            <td class="mono-num">${Math.max(1, Number(it.qty || 1) || 1)}</td>
            <td class="mono-num">${it.unitPriceInr}</td>
            <td class="mono-num"><strong>${Math.round(it.unitPriceInr * Math.max(1, Number(it.qty || 1) || 1) * 100) / 100}</strong></td>
          </tr>`).join('')}
        </tbody>
      </table>
      <div class="mono-num" style="text-align:right; margin-top:8px; font-size:12px;">
        ${disc > 0 ? `<div>Coupon ${esc(coupon)}: -₹${disc}</div>` : ''}
        <div><strong>Total Paid: ₹${net}</strong> (Prepaid · Non-COD)</div>
      </div>
      <div class="rp-ww-print-foot">Computer-generated bill of supply · Keep for courier unboxing reference.</div>
    </div>
  `;
}

/* --------------------------------------------------------------------------
 * #17 Spaced-Repetition (SM-2 style) Weak-Word Scheduler
 * -------------------------------------------------------------------------- */
export interface SrsWordItem {
  word: string;
  intervalDays?: number;
  reps?: number;
  nextReviewAt?: number;
}

export function computeNextSrsReview(item: SrsWordItem, quality: 'again' | 'good' | 'easy', nowMs = Date.now()): Required<SrsWordItem> {
  const prevReps = Math.max(0, Math.floor(Number(item.reps || 0) || 0));
  const prevInterval = Math.max(0, Math.floor(Number(item.intervalDays || 0) || 0));
  let reps = prevReps;
  let intervalDays = 1;
  if (quality === 'again') {
    reps = 0;
    intervalDays = 1;
  } else if (quality === 'good') {
    reps = prevReps + 1;
    intervalDays = prevReps === 0 ? 1 : (prevReps === 1 ? 3 : Math.min(30, Math.max(7, prevInterval * 2)));
  } else {
    reps = prevReps + 1;
    intervalDays = prevReps === 0 ? 3 : Math.min(45, Math.max(7, Math.round(Math.max(3, prevInterval) * 2.5)));
  }
  return {
    word: String(item.word || '').trim(),
    reps,
    intervalDays,
    nextReviewAt: nowMs + intervalDays * 86400000,
  };
}

export function filterDueSrsWords(items: ReadonlyArray<SrsWordItem>, nowMs = Date.now()): SrsWordItem[] {
  return (items || []).filter((it) => it && it.word && Number(it.nextReviewAt || 0) <= nowMs);
}

/* --------------------------------------------------------------------------
 * #18 Printable A4 Steno Shorthand Ruling Grid
 * -------------------------------------------------------------------------- */
export function buildStenoRulingGridPrintHtml(opts?: { title?: string; studentName?: string; lineCount?: number }): string {
  const title = String(opts?.title || 'Shorthand Dictation Practice Sheet').trim();
  const student = String(opts?.studentName || 'Student').trim();
  const count = Math.max(12, Math.min(40, Math.floor(Number(opts?.lineCount || 24) || 24)));
  const lines = Array.from({ length: count }).map(() => `<div class="rp-steno-rule-line"><span class="rp-steno-margin"></span></div>`).join('');
  return `
    <div class="rp-ww-print-sheet rp-steno-grid-sheet">
      <div class="rp-ww-print-head">
        <div>
          <div class="rp-hp-kicker">PRINTABLE A4 STENOGRAPHY PAD (CENTRE-DIVIDED)</div>
          <h4>${esc(title)} — ${esc(student)}</h4>
        </div>
        <div class="mono-num">Date: ____ / ____ / 20__</div>
      </div>
      <div class="rp-steno-grid-body">${lines}</div>
      <div class="rp-ww-print-foot">RP Skill | Ranjan Pathshala · Fold or divide column for Pitman shorthand speed drills.</div>
    </div>
  `;
}

/* --------------------------------------------------------------------------
 * #20 Typing Error Heatmap by Key
 * -------------------------------------------------------------------------- */
export function computeTypingKeyErrorHeatmap(expected: string, typed: string): Array<{ key: string; errors: number }> {
  const eWords = String(expected || '').trim().split(/\s+/).filter(Boolean);
  const tWords = String(typed || '').trim().split(/\s+/).filter(Boolean);
  const counts = new Map<string, number>();
  const len = Math.min(eWords.length, tWords.length);
  for (let i = 0; i < len; i++) {
    const ew = eWords[i];
    const tw = tWords[i];
    if (ew === tw) continue;
    const maxChar = Math.max(ew.length, tw.length);
    for (let c = 0; c < maxChar; c++) {
      if (ew[c] !== tw[c] && ew[c]) {
        const ch = ew[c].toLowerCase();
        if (/[a-z0-9]/.test(ch)) counts.set(ch, (counts.get(ch) || 0) + 1);
      }
    }
  }
  return Array.from(counts.entries())
    .map(([key, errors]) => ({ key, errors }))
    .sort((a, b) => b.errors - a.errors || a.key.localeCompare(b.key))
    .slice(0, 10);
}

/* --------------------------------------------------------------------------
 * #21 Student Progress CSV Export
 * -------------------------------------------------------------------------- */
export function buildStudentProgressCsv(rows: ReadonlyArray<Record<string, unknown>>): string {
  const header = ['Date', 'Type', 'Title', 'WPM', 'Accuracy', 'Score', 'Status'];
  const body = (rows || []).map((r) => [
    r.date || r.submittedAt || r.createdAt || '',
    r.type || r.category || r.mode || '',
    r.title || r.testTitle || r.passageTitle || '',
    r.wpm ?? r.speed ?? '',
    r.accuracy ?? '',
    r.score ?? '',
    r.status || r.result || '',
  ].map(escapeCsvCell).join(','));
  return [header.map(escapeCsvCell).join(','), ...body].join('\n');
}

/* --------------------------------------------------------------------------
 * #26 CBT Bookmarked Questions Print Sheet
 * -------------------------------------------------------------------------- */
export interface BookmarkedMcqItem {
  question: string;
  section?: string;
  options?: ReadonlyArray<string>;
  correctAnswer?: string;
  note?: string;
}

export function buildCbtBookmarkedQuestionsPrintHtml(items: ReadonlyArray<BookmarkedMcqItem>, studentName = 'Student'): string {
  const list = (items || []).filter((x) => x && x.question);
  return `
    <div class="rp-ww-print-sheet rp-cbt-print-sheet">
      <div class="rp-ww-print-head">
        <div>
          <div class="rp-hp-kicker">BOOKMARKED MCQ REVISION SHEET (A4)</div>
          <h4>${esc(studentName)} — ${list.length} Saved Questions</h4>
        </div>
      </div>
      ${list.length === 0
        ? '<p>No bookmarked CBT questions saved yet.</p>'
        : `<div class="rp-cbt-print-list">${list.map((q, idx) => `
          <div class="rp-cbt-print-row">
            <div class="rp-cbt-print-q"><strong>Q${idx + 1}.</strong>${q.section ? ` <span class="rp-cbt-print-sec">${esc(q.section)}</span>` : ''} ${esc(q.question)}</div>
            ${Array.isArray(q.options) && q.options.length ? `<div class="rp-cbt-print-exp">${q.options.map((o, oi) => `(${String.fromCharCode(65 + oi)}) ${esc(String(o))}`).join(' · ')}</div>` : ''}
            ${q.correctAnswer ? `<div class="rp-cbt-print-ans"><span class="is-right">Answer: <strong>${esc(q.correctAnswer)}</strong></span></div>` : ''}
            ${q.note ? `<div class="rp-cbt-print-exp">Note: ${esc(q.note)}</div>` : ''}
          </div>`).join('')}</div>`}
      <div class="rp-ww-print-foot">RP Skill | Ranjan Pathshala · Offline MCQ Revision Deck.</div>
    </div>
  `;
}

/* --------------------------------------------------------------------------
 * #28 Exam Readiness Gauge Score
 * -------------------------------------------------------------------------- */
export function computeExamReadinessScore(input: {
  avgWpm: number;
  targetWpm: number;
  avgAccuracy: number;
  targetAccuracy?: number;
  daysLeft?: number | null;
}): { score: number; band: 'Ready' | 'On Track' | 'Needs Push'; tip: string } {
  const tWpm = Math.max(20, Number(input.targetWpm || 80) || 80);
  const tAcc = Math.max(70, Math.min(100, Number(input.targetAccuracy || 95) || 95));
  const wpmRatio = Math.min(1, Math.max(0, Number(input.avgWpm || 0) / tWpm));
  const accRatio = Math.min(1, Math.max(0, Number(input.avgAccuracy || 0) / tAcc));
  const score = Math.round((wpmRatio * 0.55 + accRatio * 0.45) * 100);
  if (score >= 85) {
    return { score, band: 'Ready', tip: 'Maintain daily mock consistency and trim silly errors.' };
  }
  if (score >= 60) {
    return { score, band: 'On Track', tip: 'Prioritize accuracy first, then ramp dictation speed by +5 WPM.' };
  }
  return { score, band: 'Needs Push', tip: input.daysLeft !== null && input.daysLeft !== undefined && input.daysLeft <= 21 ? 'Exam is close — drill weak outlines twice daily.' : 'Start with short daily warm-ups and build accuracy steadily.' };
}

/* --------------------------------------------------------------------------
 * #30 Unverified UTR Aging Summary (<24h, 24-48h, >48h)
 * -------------------------------------------------------------------------- */
export function computePendingUtrAging(
  feeRows: ReadonlyArray<Record<string, unknown>>,
  bookOrders: ReadonlyArray<Record<string, unknown>>,
  nowMs = Date.now(),
): { under24h: number; from24to48h: number; over48h: number; totalPending: number } {
  let under24h = 0;
  let from24to48h = 0;
  let over48h = 0;
  const countRow = (tsRaw: unknown) => {
    const ms = new Date(String(tsRaw || '')).getTime();
    if (!Number.isFinite(ms)) { under24h++; return; }
    const ageH = Math.max(0, (nowMs - ms) / 3600000);
    if (ageH >= 48) over48h++;
    else if (ageH >= 24) from24to48h++;
    else under24h++;
  };
  for (const f of feeRows || []) {
    const st = String(f.status || f.Status || '').toUpperCase().trim();
    if (st === 'PENDING' || st === 'SUBMITTED') countRow(f.createdAt || f.CreatedAt || f.submittedDate || f.Date);
  }
  for (const o of bookOrders || []) {
    const st = String(o.status || o.Status || '').toUpperCase().trim();
    if (st === 'PENDING') countRow(o.createdAt || o.CreatedAt);
  }
  return { under24h, from24to48h, over48h, totalPending: under24h + from24to48h + over48h };
}

/* --------------------------------------------------------------------------
 * #32 Duplicate Student Detector
 * -------------------------------------------------------------------------- */
export interface DuplicateGroup {
  reason: 'email' | 'mobile';
  key: string;
  userIds: string[];
  names: string[];
}

export function findDuplicateStudents(users: ReadonlyArray<Record<string, unknown>>): DuplicateGroup[] {
  const byEmail = new Map<string, Array<{ id: string; name: string }>>();
  const byPhone = new Map<string, Array<{ id: string; name: string }>>();
  for (const u of users || []) {
    const id = String(u.userId || u.UserID || u.id || '').trim();
    const name = String(u.name || u.Name || id || 'Student').trim();
    const email = String(u.email || u.Email || '').trim().toLowerCase();
    const phone = String(u.mobile || u.Mobile || u.phone || '').replace(/\D/g, '').slice(-10);
    if (email && email.includes('@')) {
      const arr = byEmail.get(email) || [];
      arr.push({ id, name });
      byEmail.set(email, arr);
    }
    if (phone.length === 10) {
      const arr = byPhone.get(phone) || [];
      arr.push({ id, name });
      byPhone.set(phone, arr);
    }
  }
  const out: DuplicateGroup[] = [];
  for (const [k, list] of byEmail.entries()) {
    if (list.length > 1) out.push({ reason: 'email', key: k, userIds: list.map((x) => x.id), names: list.map((x) => x.name) });
  }
  for (const [k, list] of byPhone.entries()) {
    if (list.length > 1) out.push({ reason: 'mobile', key: `XXXXXX${k.slice(-4)}`, userIds: list.map((x) => x.id), names: list.map((x) => x.name) });
  }
  return out;
}

/* --------------------------------------------------------------------------
 * #34 Per-Admin Daily Action Summary (in-panel only, NEVER emailed!)
 * -------------------------------------------------------------------------- */
export function computeAdminDailyActionSummary(
  logs: ReadonlyArray<Record<string, unknown>>,
  todayYmd = new Date().toISOString().slice(0, 10),
): Array<{ actor: string; count: number }> {
  const counts = new Map<string, number>();
  for (const row of logs || []) {
    const ts = String(row.timestamp || row.Timestamp || row.Date || row.createdAt || '');
    if (!ts.startsWith(todayYmd)) continue;
    const actor = String(row.userName || row.UserName || row.userId || row.UserID || 'Unknown').trim();
    counts.set(actor, (counts.get(actor) || 0) + 1);
  }
  return Array.from(counts.entries())
    .map(([actor, count]) => ({ actor, count }))
    .sort((a, b) => b.count - a.count);
}

/* --------------------------------------------------------------------------
 * #36 & #40 Canned Help Desk Replies & Broadcast Snippet Templates
 * -------------------------------------------------------------------------- */
export const CANNED_HELPDESK_REPLIES: ReadonlyArray<{ id: string; label: string; text: string }> = [
  { id: 'track-parcel', label: 'How to track parcel', text: 'Your printed book ships within 2–3 working days after UPI verification. Open Book Store -> My Orders & eBooks or use the Track Book Order button on the login screen with your Order ID + last 4 digits of mobile.' },
  { id: 'utr-pending', label: 'UTR verification pending', text: 'Thank you for submitting your payment reference (UTR). Our team verifies prepaid payments daily between 10 AM – 7 PM IST (Mon–Sat). Your access/order will update automatically once verified.' },
  { id: 'krutidev-font', label: 'Hindi font / KrutiDev help', text: 'For KrutiDev 010 typing practice, make sure your device keyboard is set to English US while the portal handles layout mapping internally. Refresh the page if fonts look misaligned.' },
  { id: 'damaged-book', label: 'Damaged book policy', text: 'Please share a clear parcel unboxing video within 48 hours of delivery showing the sealed label and damage so we can arrange a free replacement or refund review.' },
];

export const BROADCAST_TEMPLATES: ReadonlyArray<{ id: string; label: string; text: string }> = [
  { id: 'live-test', label: 'Live Test Alert', text: 'LIVE TEST REMINDER: Today\'s scheduled mock exam opens shortly. Log in 5 minutes early for smooth start. — RP Skill | Ranjan Pathshala' },
  { id: 'dispatch-holiday', label: 'Dispatch Holiday Notice', text: 'COURIER UPDATE: Printed book dispatch is paused for the upcoming holiday and will resume next working day. Instant eBooks remain available 24×7.' },
  { id: 'maintenance', label: 'Brief Maintenance', text: 'PORTAL NOTICE: A quick update is scheduled tonight. Please save any ongoing typing drafts before signing out.' },
];

/* --------------------------------------------------------------------------
 * #47 Image Size Warning & #57 Magic-Byte Proof Validation
 * -------------------------------------------------------------------------- */
export function validateProofImageBytes(bytes: Uint8Array): { ok: boolean; mime: string; message: string } {
  if (!bytes || bytes.length < 12) return { ok: false, mime: '', message: 'File is too small or unreadable.' };
  const isPng = bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47;
  const isJpeg = bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff;
  const isWebp = bytes[0] === 0x52 && bytes[1] === 0x49 && bytes[2] === 0x46 && bytes[3] === 0x46 && bytes[8] === 0x57 && bytes[9] === 0x45 && bytes[10] === 0x42 && bytes[11] === 0x50;
  if (isPng) return { ok: true, mime: 'image/png', message: 'Valid PNG image.' };
  if (isJpeg) return { ok: true, mime: 'image/jpeg', message: 'Valid JPEG image.' };
  if (isWebp) return { ok: true, mime: 'image/webp', message: 'Valid WebP image.' };
  return { ok: false, mime: '', message: 'Only real PNG, JPEG, or WebP images are allowed.' };
}

export function checkImageSizeWarning(byteLength: number, maxRecommendedBytes = 450 * 1024): { warn: boolean; kb: number; message: string } {
  const kb = Math.round(Math.max(0, Number(byteLength || 0)) / 1024);
  if (byteLength > maxRecommendedBytes) {
    return { warn: true, kb, message: `Large image (${kb} KB). Compress under ${Math.round(maxRecommendedBytes / 1024)} KB to save student mobile data.` };
  }
  return { warn: false, kb, message: `Image size optimal (${kb} KB).` };
}

/* --------------------------------------------------------------------------
 * #52 Strict UTR Normalization & Validation
 * -------------------------------------------------------------------------- */
export function normalizeAndValidateUtr(raw: unknown): { valid: boolean; normalized: string; message: string } {
  const clean = String(raw || '').replace(/[\s-]+/g, '').toUpperCase();
  if (!clean) return { valid: false, normalized: '', message: 'UTR / payment reference is required.' };
  if (!/^[A-Z0-9]{6,32}$/.test(clean)) {
    return { valid: false, normalized: clean, message: 'UTR must be 6–32 letters or digits only (no symbols).' };
  }
  if (/^(.)\1{5,}$/.test(clean)) {
    return { valid: false, normalized: clean, message: 'Please enter a genuine bank/UPI UTR reference.' };
  }
  return { valid: true, normalized: clean, message: 'Valid UTR format.' };
}

/* --------------------------------------------------------------------------
 * #50 Google Sheets Cell Budget Estimator (10M Cell Limit)
 * -------------------------------------------------------------------------- */
export function estimateSheetCellBudget(
  sheets: ReadonlyArray<{ name: string; rows: number; cols: number }>,
  limit = 10_000_000,
): { totalCells: number; pctUsed: number; status: 'healthy' | 'warning' | 'critical' } {
  let totalCells = 0;
  for (const s of sheets || []) {
    totalCells += Math.max(0, Math.floor(Number(s.rows || 0))) * Math.max(0, Math.floor(Number(s.cols || 0)));
  }
  const pctUsed = Math.round((totalCells / Math.max(1, limit)) * 1000) / 10;
  const status = pctUsed >= 80 ? 'critical' : (pctUsed >= 50 ? 'warning' : 'healthy');
  return { totalCells, pctUsed, status };
}
