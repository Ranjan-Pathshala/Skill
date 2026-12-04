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
  const safeBase = Math.max(0, Math.round(baseAmount));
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
    const exp = Date.parse(coupon.expiresAt);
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

  let discount =
    coupon.type === 'percent'
      ? Math.round((safeBase * Math.max(0, Math.min(100, coupon.value))) / 100)
      : Math.round(Math.max(0, coupon.value));

  if (coupon.maxDiscount !== undefined && coupon.maxDiscount > 0) {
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
  const am = Math.max(0, Number(params.amount) || 0).toFixed(2);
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
      if (!isCouponEligibleForBatch(c.targetBatches, targetBatchName, normType)) return false;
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
        targetBatches: normalizeCouponTargetBatches(c.targetBatches),
        eligibleNow,
        estimatedDiscount: estDiscount,
        benefitLabel,
      };
    });
}

