/**
 * Typed Inline DOM Handler Bridge.
 *
 * Exposes all modular portal handlers onto `window` in one explicit, auditable
 * registration pass so inline HTML `onclick`/`onchange`/`oninput` attributes
 * work seamlessly with strict Vite ES modules and zero duplicate overrides.
 */

import { resolveStandaloneBackendUrl, isKnownStaticHost } from '../core/config.ts';
import { portalState } from '../core/state.ts';
import { escapeHtml, rpSanitizeUrl, getLocalDateString, formatLocalDate, normalizeMediaClipTimeValue } from '../utils/formatting.ts';
import { rpRetryCardBoundary } from '../utils/cardErrorBoundary.ts';
import { readFileAsDataUrlSafe, readFileAsTextSafe } from '../utils/fileReadHelpers.ts';
import * as apiAndCoreMod from '../features/apiAndCore.js';
import * as authAndNavigationMod from '../features/authAndNavigation.js';
import * as dashboardAndProfileMod from '../features/dashboardAndProfile.js';
import * as typingAndEvaluationMod from '../features/typingAndEvaluation.js';
import * as adminPanelMod from '../features/adminPanel.js';
import * as mediaAndDictationMod from '../features/mediaAndDictation.js';
import * as videoAndTutorMod from '../features/videoAndTutor.js';
import * as cbtArenaMod from '../features/cbtArena.js';
import * as weakVaultAndPlannerMod from '../features/weakVaultAndPlanner.js';
import * as communityAndAnalyticsMod from '../features/communityAndAnalytics.js';
import * as feesAndBillingMod from '../features/feesAndBilling.js';

let _bookStoreLoadPromise: Promise<Record<string, unknown>> | null = null;

export function ensureBookStoreLoaded(): Promise<Record<string, unknown>> {
  if (_bookStoreLoadPromise) return _bookStoreLoadPromise;
  _bookStoreLoadPromise = import('../features/bookStore.js').then((mod) => {
    const win = window as unknown as Record<string, unknown>;
    const dict = mod as unknown as Record<string, unknown>;
    for (const [key, value] of Object.entries(dict)) {
      if (typeof value === 'function') {
        win[key] = value;
      }
    }
    return dict;
  }).catch((err) => {
    _bookStoreLoadPromise = null;
    console.warn('[RP Skill] Lazy Book Store load failed:', err);
    return {};
  });
  return _bookStoreLoadPromise;
}

const LAZY_BOOK_STORE_ENTRYPOINTS = [
  'resetBookStoreFilters',
  'loadAndRenderBookStore',
  'preloadBookStoreDataIdle',
  'filterBookStoreCatalog',
  'renderBookStoreGrid',
  'renderMyBookOrdersList',
  'openBookFreeSamplePreview',
  'downloadWatermarkedVirtualBook',
  'downloadBookOrderGstInvoicePdf',
  'openBookRefundModal',
  'closeBookRefundModal',
  'submitBookRefundRequest',
  'requestStudentBookRefund',
  'setBookReviewRating',
  'previewBookReviewRating',
  'openBookReviewsModal',
  'closeBookReviewsModal',
  'submitBookReview',
  'openPurchasedVirtualBook',
  'clearBookStoreCoupon',
  'applyBookStoreCoupon',
  'openBookCheckoutModal',
  'closeBookCheckoutModal',
  'submitBookStoreOrder',
  'switchAdminBooksSection',
  'updateAdminBookCoverPreview',
  'toggleAdminBookVirtualValidityFields',
  'toggleAdminBookFormatFields',
  'resetAdminBookForm',
  'filterAdminBooksCatalog',
  'filterAdminBookOrders',
  'closeCourierPackingSlipModal',
  'printCourierPackingSlip',
  'onAdminBookCouponScopeChange',
  'updateAdminBookCouponValuePlaceholder',
  'resetAdminBookCouponForm',
  'handleSaveAdminBookCoupon',
  'renderAdminBooksManager',
  'handleSaveAdminBook',
  'preloadAdminBooksDataIdle',
  'toggleBookWishlist',
  'resolveBookCoverUrl',
  'normalizeBookRecord',
  'formatBookVirtualValidityLabel',
  'normalizeBookCouponRecord',
  'getBookAvailableFormats',
  'onBookCheckoutComboToggle',
  'copyBookCheckoutUpiId',
  'pickEligibleBookCoupon',
  'onBookCheckoutFormatChange',
  'openCourierPackingSlipModal',
  'saveAdminBookOrderTracking',
  'reviewAdminBookRefund',
  'renderAdminBookCouponBooksChecklist',
  'renderAdminBookCouponsTable',
  'editAdminBookCoupon',
  'deleteAdminBookCoupon',
  'editAdminBook',
  'deleteAdminBook',
  'updateAdminBookOrderStatus',
];

export function bindPortalGlobals(): void {
  if (typeof window === 'undefined') return;
  const exportsMap: Record<string, unknown> = {
  resolveStandaloneBackendUrl,
  isKnownStaticHost,
  escapeHtml,
  rpSanitizeUrl,
  getLocalDateString,
  formatLocalDate,
  normalizeMediaClipTimeValue,
  rpRetryCardBoundary,
  readFileAsDataUrlSafe,
  readFileAsTextSafe,
  ...apiAndCoreMod,
  ...authAndNavigationMod,
  ...dashboardAndProfileMod,
  ...typingAndEvaluationMod,
  ...adminPanelMod,
  ...mediaAndDictationMod,
  ...videoAndTutorMod,
  ...cbtArenaMod,
  ...weakVaultAndPlannerMod,
  ...communityAndAnalyticsMod,
  ...feesAndBillingMod,
  };

  const win = window as unknown as Record<string, unknown>;
  for (const [key, value] of Object.entries(exportsMap)) {
    if (typeof value === 'function') {
      // Do not clobber authoritative window.* assignments defined inside domain modules
      if (typeof win[key] !== 'function') {
        win[key] = value;
      }
    }
  }

  win.portalState = portalState;
  win.ensureBookStoreLoaded = ensureBookStoreLoaded;
  for (const fnName of LAZY_BOOK_STORE_ENTRYPOINTS) {
    if (typeof win[fnName] !== 'function') {
      win[fnName] = (...args: unknown[]) => {
        ensureBookStoreLoaded().then((mod) => {
          const real = mod[fnName];
          if (typeof real === 'function') {
            (real as (...a: unknown[]) => unknown)(...args);
          }
        });
      };
    }
  }
}
