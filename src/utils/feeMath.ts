/**
 * Pure Fee, Coupon Discount, Installment Scheduling, Expiry & UPI URI Math.
 */

export interface CouponRule {
  code: string;
  type: 'percent' | 'flat';
  value: number;
  minAmount?: number;
  maxDiscount?: number;
  expiresAt?: string;
  active?: boolean;
  maxUses?: number;
  usedCount?: number;
  targetBatches?: string[];
}

export interface DiscountBreakdown {
  baseAmount: number;
  discountAmount: number;
  finalAmount: number;
  appliedCode: string | null;
  error?: string;
}

export function normalizeCouponTargetBatches(raw: unknown): string[] {
  if (!raw) return [];
  const items = Array.isArray(raw)
    ? raw
    : String(raw).split(/[,;|]/);
  const cleaned = Array.from(
    new Set(
      items
        .map((s) => String(s || '').trim())
        .filter((s) => s && s.toUpperCase() !== 'ALL' && s.toUpperCase() !== 'ALL_BATCHES'),
    ),
  );
  return cleaned;
}

export function isCouponEligibleForBatch(
  targetBatches: unknown,
  checkoutBatchName?: string | null,
  feeType?: string,
): boolean {
  const restricted = normalizeCouponTargetBatches(targetBatches);
  if (restricted.length === 0) return true;
  const normType = String(feeType || 'batch').toLowerCase().includes('member') ? 'MEMBER' : 'BATCH';
  const batchStr = String(checkoutBatchName || '').trim();
  if (!batchStr || batchStr.toUpperCase() === 'ALL_BATCHES' || normType === 'MEMBER') {
    return false;
  }
  const batchLower = batchStr.toLowerCase();
  return restricted.some((b) => b.toLowerCase() === batchLower);
}

export function computeDiscountedFee(
  baseAmount: number,
  coupon: CouponRule | null | undefined,
  nowMs: number = Date.now(),
  targetBatchName?: string | null,
): DiscountBreakdown {
  const safeBase = Number.isFinite(baseAmount) ? Math.max(0, Math.round(baseAmount)) : 0;
  if (!coupon) {
    return { baseAmount: safeBase, discountAmount: 0, finalAmount: safeBase, appliedCode: null };
  }
  if (coupon.active === false) {
    return {
      baseAmount: safeBase,
      discountAmount: 0,
      finalAmount: safeBase,
      appliedCode: null,
      error: 'Coupon is inactive.',
    };
  }
  if (coupon.expiresAt) {
    const rawExp = String(coupon.expiresAt).trim();
    const exp = Date.parse(/^\d{4}-\d{2}-\d{2}$/.test(rawExp) ? `${rawExp}T23:59:59.999Z` : rawExp);
    if (!Number.isNaN(exp) && nowMs > exp) {
      return {
        baseAmount: safeBase,
        discountAmount: 0,
        finalAmount: safeBase,
        appliedCode: null,
        error: 'Coupon has expired.',
      };
    }
  }
  if (Number(coupon.maxUses || 0) > 0 && Number(coupon.usedCount || 0) >= Number(coupon.maxUses || 0)) {
    return {
      baseAmount: safeBase,
      discountAmount: 0,
      finalAmount: safeBase,
      appliedCode: null,
      error: 'Coupon redemption limit reached.',
    };
  }
  const restrictedBatches = normalizeCouponTargetBatches(coupon.targetBatches);
  if (restrictedBatches.length > 0 && !isCouponEligibleForBatch(restrictedBatches, targetBatchName, 'batch')) {
    return {
      baseAmount: safeBase,
      discountAmount: 0,
      finalAmount: safeBase,
      appliedCode: null,
      error: `Coupon is valid only for batch(es): ${restrictedBatches.join(', ')}.`,
    };
  }
  if (coupon.minAmount && safeBase < coupon.minAmount) {
    return {
      baseAmount: safeBase,
      discountAmount: 0,
      finalAmount: safeBase,
      appliedCode: null,
      error: `Minimum order amount ₹${coupon.minAmount} required.`,
    };
  }

  const safeCouponVal = Number.isFinite(coupon.value) ? coupon.value : 0;
  let discount =
    coupon.type === 'percent'
      ? Math.round((safeBase * Math.max(0, Math.min(100, safeCouponVal))) / 100)
      : Math.round(Math.max(0, safeCouponVal));

  if (coupon.maxDiscount !== undefined && Number.isFinite(coupon.maxDiscount) && coupon.maxDiscount > 0) {
    discount = Math.min(discount, Math.round(coupon.maxDiscount));
  }
  discount = Math.min(discount, safeBase);

  return {
    baseAmount: safeBase,
    discountAmount: discount,
    finalAmount: Math.max(0, safeBase - discount),
    appliedCode: coupon.code.toUpperCase(),
  };
}

export function computeInstallmentSchedule(totalAmount: number, parts: number): number[] {
  const safeTotal = Math.max(0, Math.round(totalAmount));
  const count = Math.max(1, Math.min(12, Math.floor(parts)));
  const base = Math.floor(safeTotal / count);
  const remainder = safeTotal - base * count;
  const schedule: number[] = [];
  for (let i = 0; i < count; i++) {
    schedule.push(i === 0 ? base + remainder : base);
  }
  return schedule;
}

export function buildUpiPaymentUri(params: {
  upiId: string;
  payeeName: string;
  amount: number;
  note?: string;
}): string {
  const pa = encodeURIComponent(params.upiId.trim());
  const pn = encodeURIComponent(params.payeeName.trim());
  const numericAmount = Number(params.amount);
  const am = Number.isFinite(numericAmount) ? Math.max(0, numericAmount).toFixed(2) : '0.00';
  const tn = encodeURIComponent((params.note || 'RP Skill Portal Fee').trim());
  return `upi://pay?pa=${pa}&pn=${pn}&am=${am}&cu=INR&tn=${tn}`;
}

export function daysUntilExpiry(expiryIso: string | null | undefined, nowMs: number = Date.now()): number | null {
  if (!expiryIso) return null;
  const target = Date.parse(expiryIso);
  if (Number.isNaN(target)) return null;
  return Math.ceil((target - nowMs) / (1000 * 60 * 60 * 24));
}

export interface PortalCouponItem {
  code: string;
  discountType?: string;
  value?: number;
  minAmount?: number;
  validUntil?: string;
  appliesTo?: string;
  targetBatches?: string[] | string;
  applicableBatches?: string[] | string;
  maxUses?: number;
  usedCount?: number;
  active?: boolean;
  [key: string]: unknown;
}

export interface EligiblePortalCoupon extends PortalCouponItem {
  code: string;
  minAmount: number;
  targetBatches: string[];
  eligibleNow: boolean;
  estimatedDiscount: number;
  benefitLabel: string;
}

export function filterEligibleCouponsForPlan(
  coupons: PortalCouponItem[] | null | undefined,
  feeType: string,
  baseAmount: number,
  nowMs: number = Date.now(),
  targetBatchName?: string | null,
): EligiblePortalCoupon[] {
  const amt = Math.max(0, Number(baseAmount || 0) || 0);
  const normType = String(feeType || 'batch').toLowerCase().includes('member') ? 'MEMBER' : 'BATCH';
  return (Array.isArray(coupons) ? coupons : [])
    .filter((c) => {
      if (!c || !c.code || c.active === false) return false;
      const applies = String(c.appliesTo || 'ALL').toUpperCase();
      if (applies !== 'ALL' && applies !== normType) return false;
      const rawBatches = c.targetBatches !== undefined ? c.targetBatches : c.applicableBatches;
      if (!isCouponEligibleForBatch(rawBatches, targetBatchName, normType)) return false;
      if (c.validUntil) {
        const exp = Date.parse(`${String(c.validUntil).trim()}T23:59:59`);
        if (!Number.isNaN(exp) && nowMs > exp) return false;
      }
      if (Number(c.maxUses || 0) > 0 && Number(c.usedCount || 0) >= Number(c.maxUses || 0)) {
        return false;
      }
      return true;
    })
    .map((c) => {
      const code = String(c.code || '').trim().toUpperCase();
      const minAmt = Math.max(0, Number(c.minAmount || 0) || 0);
      const isPercent = String(c.discountType || 'FLAT').toUpperCase() === 'PERCENT';
      const val = Math.max(0, Number(c.value || 0) || 0);
      const eligibleNow = amt >= minAmt;
      const estDiscount = eligibleNow
        ? Math.max(
            0,
            Math.min(amt, isPercent ? Math.round((amt * Math.min(100, val)) / 100) : Math.round(val)),
          )
        : 0;
      const benefitLabel = isPercent
        ? `${Math.min(100, val)}% OFF`
        : `₹${Math.round(val).toLocaleString('en-IN')} OFF`;
      return {
        ...c,
        code,
        minAmount: minAmt,
        targetBatches: normalizeCouponTargetBatches(c.targetBatches !== undefined ? c.targetBatches : c.applicableBatches),
        eligibleNow,
        estimatedDiscount: estDiscount,
        benefitLabel,
      };
    });
}

export interface BookCouponItem {
  code: string;
  discountType?: string;
  value?: number;
  appliesTo?: string;
  targetBookIds?: string[] | string;
  formatScope?: 'BOTH' | 'PHYSICAL' | 'VIRTUAL' | string;
  minAmount?: number;
  maxUses?: number;
  usedCount?: number;
  validUntil?: string;
  active?: boolean;
  note?: string;
  [key: string]: unknown;
}

export interface BookCouponEvaluationResult {
  valid: boolean;
  code: string | null;
  baseAmount: number;
  discountAmount: number;
  netAmount: number;
  message?: string;
}

export interface EligibleBookCoupon extends BookCouponItem {
  code: string;
  appliesTo: 'ALL' | 'SPECIFIC';
  targetBookIds: string[];
  formatScope: 'BOTH' | 'PHYSICAL' | 'VIRTUAL';
  minAmount: number;
  eligibleNow: boolean;
  estimatedDiscount: number;
  benefitLabel: string;
}

export function normalizeBookCouponFormatScope(raw: unknown): 'BOTH' | 'PHYSICAL' | 'VIRTUAL' {
  const s = String(raw || 'BOTH').toUpperCase().trim();
  if (s === 'PHYSICAL' || s === 'PRINTED') return 'PHYSICAL';
  if (s === 'VIRTUAL' || s === 'EBOOK' || s === 'PDF') return 'VIRTUAL';
  return 'BOTH';
}

export function isBookCouponEligibleForFormat(
  coupon: BookCouponItem | null | undefined,
  selectedFormat?: string | null,
): boolean {
  if (!coupon) return false;
  const scope = normalizeBookCouponFormatScope(coupon.formatScope ?? coupon.FormatScope);
  if (scope === 'BOTH' || !selectedFormat) return true;
  const fmt = String(selectedFormat || '').toUpperCase().trim();
  if (!fmt || fmt === 'BOTH' || fmt === 'ALL') return true;
  if (fmt === 'PHYSICAL') return scope === 'PHYSICAL';
  if (fmt === 'VIRTUAL' || fmt === 'EBOOK') return scope === 'VIRTUAL';
  return true;
}

export function normalizeBookCouponTargetIds(raw: unknown): string[] {
  if (!raw) return [];
  const items = Array.isArray(raw) ? raw : String(raw).split(/[,;|]/);
  return Array.from(
    new Set(
      items
        .map((s) => String(s || '').trim())
        .filter((s) => s && s.toUpperCase() !== 'ALL' && s !== '*'),
    ),
  );
}

export function isBookCouponEligibleForBook(
  coupon: BookCouponItem | null | undefined,
  bookId?: string | null,
): boolean {
  if (!coupon) return false;
  const applies = String(coupon.appliesTo || 'ALL').toUpperCase().trim();
  const targets = normalizeBookCouponTargetIds(coupon.targetBookIds);
  if (applies !== 'SPECIFIC' && targets.length === 0) return true;
  if (targets.length === 0) return false;
  const cleanBookId = String(bookId || '').trim().toLowerCase();
  if (!cleanBookId) return false;
  return targets.some((id) => id.toLowerCase() === cleanBookId);
}

export function computeBookCouponDiscount(
  baseAmount: number,
  coupon: BookCouponItem | null | undefined,
  bookId?: string | null,
  nowMs: number = Date.now(),
  selectedFormat?: string | null,
): BookCouponEvaluationResult {
  const safeBase = Math.max(0, Math.round(Number(baseAmount || 0) || 0));
  if (!coupon) {
    return { valid: false, code: null, baseAmount: safeBase, discountAmount: 0, netAmount: safeBase, message: 'Coupon not found.' };
  }
  const code = String(coupon.code || '').trim().toUpperCase();
  if (!code) {
    return { valid: false, code: null, baseAmount: safeBase, discountAmount: 0, netAmount: safeBase, message: 'Invalid coupon code.' };
  }
  if (coupon.active === false) {
    return { valid: false, code: null, baseAmount: safeBase, discountAmount: 0, netAmount: safeBase, message: `Coupon "${code}" is currently inactive.` };
  }
  if (coupon.validUntil) {
    const rawUntil = String(coupon.validUntil).trim();
    const exp = /^\d{4}-\d{2}-\d{2}$/.test(rawUntil) ? Date.parse(`${rawUntil}T23:59:59`) : Date.parse(rawUntil);
    if (!Number.isNaN(exp) && nowMs > exp) {
      return { valid: false, code: null, baseAmount: safeBase, discountAmount: 0, netAmount: safeBase, message: `Coupon "${code}" has expired.` };
    }
  }
  const maxUses = Math.max(0, Number(coupon.maxUses || 0) || 0);
  const usedCount = Math.max(0, Number(coupon.usedCount || 0) || 0);
  if (maxUses > 0 && usedCount >= maxUses) {
    return { valid: false, code: null, baseAmount: safeBase, discountAmount: 0, netAmount: safeBase, message: `Coupon "${code}" usage limit reached.` };
  }
  if (!isBookCouponEligibleForBook(coupon, bookId)) {
    return { valid: false, code: null, baseAmount: safeBase, discountAmount: 0, netAmount: safeBase, message: `Coupon "${code}" is not valid for this selected book.` };
  }
  if (selectedFormat && !isBookCouponEligibleForFormat(coupon, selectedFormat)) {
    const scope = normalizeBookCouponFormatScope(coupon.formatScope ?? coupon.FormatScope);
    const scopeLabel = scope === 'PHYSICAL' ? 'Physical Copy' : 'Virtual eBook';
    return { valid: false, code: null, baseAmount: safeBase, discountAmount: 0, netAmount: safeBase, message: `Coupon "${code}" is valid only for ${scopeLabel} orders.` };
  }
  const minAmt = Math.max(0, Number(coupon.minAmount || 0) || 0);
  if (minAmt > 0 && safeBase < minAmt) {
    return { valid: false, code: null, baseAmount: safeBase, discountAmount: 0, netAmount: safeBase, message: `Minimum order ₹${minAmt} required for "${code}".` };
  }
  const isPercent = String(coupon.discountType || 'FLAT').toUpperCase().trim() === 'PERCENT';
  const val = Math.max(0, Number(coupon.value || 0) || 0);
  let discount = isPercent ? Math.round((safeBase * Math.min(100, val)) / 100) : Math.round(val);
  discount = Math.max(0, Math.min(safeBase, discount));
  return {
    valid: true,
    code,
    baseAmount: safeBase,
    discountAmount: discount,
    netAmount: Math.max(0, safeBase - discount),
    message: `Coupon "${code}" applied! You save ₹${discount.toLocaleString('en-IN')}.`,
  };
}

export function filterEligibleBookCoupons(
  coupons: BookCouponItem[] | null | undefined,
  bookId: string,
  baseAmount: number,
  nowMs: number = Date.now(),
  selectedFormat?: string | null,
): EligibleBookCoupon[] {
  const amt = Math.max(0, Number(baseAmount || 0) || 0);
  return (Array.isArray(coupons) ? coupons : [])
    .filter((c) => {
      if (!c || !c.code || c.active === false) return false;
      if (!isBookCouponEligibleForBook(c, bookId)) return false;
      if (selectedFormat && !isBookCouponEligibleForFormat(c, selectedFormat)) return false;
      if (c.validUntil) {
        const rawUntil = String(c.validUntil).trim();
        const exp = /^\d{4}-\d{2}-\d{2}$/.test(rawUntil) ? Date.parse(`${rawUntil}T23:59:59`) : Date.parse(rawUntil);
        if (!Number.isNaN(exp) && nowMs > exp) return false;
      }
      const maxUses = Math.max(0, Number(c.maxUses || 0) || 0);
      const usedCount = Math.max(0, Number(c.usedCount || 0) || 0);
      if (maxUses > 0 && usedCount >= maxUses) return false;
      return true;
    })
    .map((c) => {
      const code = String(c.code || '').trim().toUpperCase();
      const targetBookIds = normalizeBookCouponTargetIds(c.targetBookIds);
      const appliesTo: 'ALL' | 'SPECIFIC' = (String(c.appliesTo || '').toUpperCase().trim() === 'SPECIFIC' || targetBookIds.length > 0) ? 'SPECIFIC' : 'ALL';
      const formatScope = normalizeBookCouponFormatScope(c.formatScope ?? c.FormatScope);
      const minAmount = Math.max(0, Number(c.minAmount || 0) || 0);
      const isPercent = String(c.discountType || 'FLAT').toUpperCase().trim() === 'PERCENT';
      const val = Math.max(0, Number(c.value || 0) || 0);
      const eligibleNow = amt >= minAmount;
      const estimatedDiscount = eligibleNow
        ? Math.max(0, Math.min(amt, isPercent ? Math.round((amt * Math.min(100, val)) / 100) : Math.round(val)))
        : 0;
      const benefitLabel = isPercent ? `${Math.min(100, val)}% OFF` : `₹${Math.round(val).toLocaleString('en-IN')} OFF`;
      return {
        ...c,
        code,
        appliesTo,
        targetBookIds,
        formatScope,
        minAmount,
        eligibleNow,
        estimatedDiscount,
        benefitLabel,
      };
    });
}

export interface PlanIncludedBookItem {
  bookId: string;
  title: string;
  formatType: 'virtual' | 'physical' | 'both';
}

export function normalizePlanIncludedBooks(raw: unknown): PlanIncludedBookItem[] {
  if (!raw || raw === '-') return [];
  let items: unknown[] = [];
  if (Array.isArray(raw)) {
    items = raw;
  } else if (typeof raw === 'string') {
    const trimmed = raw.trim();
    if (!trimmed || trimmed === '-') return [];
    if (trimmed.startsWith('[')) {
      try {
        const parsed = JSON.parse(trimmed);
        if (Array.isArray(parsed)) items = parsed;
      } catch (_e) {
        items = [];
      }
    } else {
      items = trimmed.split(/[,;]+/).map((tok) => {
        const parts = tok.trim().split(':');
        const bid = String(parts[0] || '').trim();
        const rawFmt = String(parts[1] || 'virtual').toLowerCase().trim();
        const fmt: 'virtual' | 'physical' | 'both' = rawFmt === 'both' ? 'both' : (rawFmt === 'physical' ? 'physical' : 'virtual');
        return bid ? { bookId: bid, title: bid, formatType: fmt } : null;
      }).filter(Boolean);
    }
  }
  const out: PlanIncludedBookItem[] = [];
  const seen = new Set<string>();
  items.forEach((entry) => {
    if (!entry || typeof entry !== 'object') return;
    const obj = entry as Record<string, unknown>;
    const bid = String(obj.bookId || obj.id || obj.BookID || '').trim();
    if (!bid || bid === '-') return;
    const fmtRaw = String(obj.formatType || obj.format || obj.FormatChosen || 'virtual').toLowerCase().trim();
    const formatType: 'virtual' | 'physical' | 'both' = fmtRaw === 'both' ? 'both' : (fmtRaw === 'physical' ? 'physical' : 'virtual');
    const key = `${bid.toLowerCase()}:${formatType}`;
    if (seen.has(key)) return;
    seen.add(key);
    out.push({
      bookId: bid,
      title: String(obj.title || obj.bookTitle || obj.BookTitle || bid).trim() || bid,
      formatType,
    });
  });
  return out;
}

export interface VirtualBookOrderValidityResult {
  isBundled: boolean;
  isValid: boolean;
  validUntilYmd: string;
  reason: string;
}

function normalizeOrderDateYmdLocal(raw: unknown): string {
  if (!raw || raw === '-') return '';
  const s = String(raw).trim();
  if (!s || s === '-') return '';
  if (/^\d{4}-\d{2}-\d{2}$/.test(s)) return s;
  if (/^\d{4}-\d{2}-\d{2}[T\s]/.test(s) && !/(?:Z|[+-]\d{2}:?\d{2})$/i.test(s)) {
    return s.slice(0, 10);
  }
  const dmyMatch = s.match(/^(\d{1,2})[/-](\d{1,2})[/-](\d{4})$/);
  if (dmyMatch) {
    const day = Number(dmyMatch[1]);
    const mon = Number(dmyMatch[2]);
    const yr = Number(dmyMatch[3]);
    if (mon >= 1 && mon <= 12 && day >= 1 && day <= 31) {
      return `${yr}-${String(mon).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
    }
  }
  const d = new Date(s);
  if (Number.isNaN(d.getTime())) return '';
  const yyyy = d.getFullYear();
  const mm = String(d.getMonth() + 1).padStart(2, '0');
  const dd = String(d.getDate()).padStart(2, '0');
  return `${yyyy}-${mm}-${dd}`;
}

export function computeDirectVirtualBookValidUntilYmd(
  bookMeta: Record<string, unknown> | null | undefined,
  purchaseDateRaw?: unknown,
  nowMs: number = Date.now(),
): string {
  if (!bookMeta || typeof bookMeta !== 'object') return '';
  const modeRaw = String(bookMeta.virtualValidityMode ?? bookMeta.VirtualValidityMode ?? 'LIFETIME').toUpperCase().trim();
  if (modeRaw === 'DATE') {
    return normalizeOrderDateYmdLocal(bookMeta.virtualValidityDate ?? bookMeta.VirtualValidityDate ?? '');
  }
  if (modeRaw === 'DAYS') {
    const days = Math.max(0, parseInt(String(bookMeta.virtualValidityDays ?? bookMeta.VirtualValidityDays ?? 0), 10) || 0);
    if (days <= 0) return '';
    let baseMs = nowMs;
    if (purchaseDateRaw && purchaseDateRaw !== '-') {
      const parsed = new Date(String(purchaseDateRaw));
      if (!Number.isNaN(parsed.getTime())) {
        baseMs = parsed.getTime();
      }
    }
    const expDt = new Date(baseMs + days * 86400000);
    return `${expDt.getFullYear()}-${String(expDt.getMonth() + 1).padStart(2, '0')}-${String(expDt.getDate()).padStart(2, '0')}`;
  }
  return '';
}

export function evaluateVirtualBookOrderValidity(
  order: Record<string, unknown> | null | undefined,
  userObj?: Record<string, unknown> | null,
  nowMs: number = Date.now(),
  bookMeta?: Record<string, unknown> | null,
): VirtualBookOrderValidityResult {
  if (!order || typeof order !== 'object') {
    return { isBundled: false, isValid: false, validUntilYmd: '', reason: 'Order not found' };
  }
  const orderId = String(order.orderId ?? order.OrderID ?? '').trim().toUpperCase();
  const payRef = String(order.paymentRef ?? order.PaymentRef ?? '').trim().toUpperCase();
  const adminNote = String(order.adminNote ?? order.AdminNote ?? '').trim();
  const isBundled =
    payRef.startsWith('FEE:') ||
    orderId.startsWith('BKBND-') ||
    /bundled with/i.test(adminNote);

  const nowDt = new Date(nowMs);
  const todayYmd = `${nowDt.getFullYear()}-${String(nowDt.getMonth() + 1).padStart(2, '0')}-${String(nowDt.getDate()).padStart(2, '0')}`;
  const rawOrderValidStr = String(order.validUntil ?? order.ValidUntil ?? '').trim();
  const isExplicitLifetime = rawOrderValidStr.toUpperCase() === 'LIFETIME';
  const orderValidUntilYmd = isExplicitLifetime ? '' : normalizeOrderDateYmdLocal(rawOrderValidStr);

  if (!isBundled) {
    const bookMode = String(bookMeta?.virtualValidityMode ?? bookMeta?.VirtualValidityMode ?? '').toUpperCase().trim();
    const bookRuleUntilYmd = bookMeta
      ? computeDirectVirtualBookValidUntilYmd(bookMeta, order.createdAt ?? order.CreatedAt ?? order.updatedAt ?? order.UpdatedAt, nowMs)
      : '';
    const effectiveDirectUntilYmd = (bookMode === 'DATE' && bookRuleUntilYmd)
      ? bookRuleUntilYmd
      : (!isExplicitLifetime ? (orderValidUntilYmd || bookRuleUntilYmd) : '');
    if (effectiveDirectUntilYmd) {
      if (todayYmd > effectiveDirectUntilYmd) {
        return {
          isBundled: false,
          isValid: false,
          validUntilYmd: effectiveDirectUntilYmd,
          reason: `Access expired on ${effectiveDirectUntilYmd}`,
        };
      }
      return {
        isBundled: false,
        isValid: true,
        validUntilYmd: effectiveDirectUntilYmd,
        reason: `Valid till ${effectiveDirectUntilYmd}`,
      };
    }
    return {
      isBundled: false,
      isValid: true,
      validUntilYmd: '',
      reason: 'Lifetime-Unlocked',
    };
  }

  const roleLow = String(userObj?.role ?? userObj?.Role ?? 'user').toLowerCase().trim();
  if (roleLow === 'admin' || roleLow === 'superadmin') {
    return {
      isBundled: true,
      isValid: true,
      validUntilYmd: orderValidUntilYmd,
      reason: 'Admin Access',
    };
  }

  const enrollValidYmd = normalizeOrderDateYmdLocal(
    userObj?.enrollmentValidUntil ?? userObj?.EnrollmentValidUntil ?? userObj?.BatchValidUntil ?? '',
  );
  const memberValidYmd = normalizeOrderDateYmdLocal(
    userObj?.membershipValidUntil ?? userObj?.MembershipValidUntil ?? '',
  );

  const rawBatchStr = String(userObj?.batch ?? userObj?.Batch ?? '');
  const paidBatches = rawBatchStr
    .split(/[,;|]+/)
    .map((s) => s.trim())
    .filter((b) => {
      const low = b.toLowerCase();
      return Boolean(
        low &&
          !['rp-trail', 'free tier', 'free batch', 'free', 'general batch', '-', 'all', 'all_batches', 'none'].includes(low),
      );
    });

  const hasActivePaidBatch = paidBatches.length > 0 && (!enrollValidYmd || todayYmd <= enrollValidYmd);
  const hasActiveMemberPlan = roleLow === 'member' && (!memberValidYmd || todayYmd <= memberValidYmd);

  const userPlanValidYmd =
    enrollValidYmd && memberValidYmd
      ? (enrollValidYmd > memberValidYmd ? enrollValidYmd : memberValidYmd)
      : (enrollValidYmd || memberValidYmd);

  const effectiveValidUntilYmd = orderValidUntilYmd || userPlanValidYmd;

  if (orderValidUntilYmd && todayYmd > orderValidUntilYmd) {
    return {
      isBundled: true,
      isValid: false,
      validUntilYmd: orderValidUntilYmd,
      reason: `Batch/Plan validity expired on ${orderValidUntilYmd}`,
    };
  }

  if (userObj && typeof userObj === 'object') {
    if (!hasActivePaidBatch && !hasActiveMemberPlan) {
      if (userPlanValidYmd && todayYmd > userPlanValidYmd) {
        return {
          isBundled: true,
          isValid: false,
          validUntilYmd: userPlanValidYmd,
          reason: `Batch/Plan validity expired on ${userPlanValidYmd}`,
        };
      }
      if (!orderValidUntilYmd) {
        return {
          isBundled: true,
          isValid: false,
          validUntilYmd: '',
          reason: 'Active Batch or Membership Plan required',
        };
      }
    }
  }

  return {
    isBundled: true,
    isValid: true,
    validUntilYmd: effectiveValidUntilYmd,
    reason: effectiveValidUntilYmd ? `Valid till ${effectiveValidUntilYmd}` : 'Valid with active Batch/Plan',
  };
}

