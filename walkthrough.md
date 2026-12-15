# Security Summary

During the security and stability audit of the portal (GitHub Pages frontend + Google Apps Script backend + local dev proxy), three server-side security gaps were identified and fixed:

1. **Server-Side Request Validation on Pitman Image Fetch (`backend/Code.gs`)**
   - **Issue**: When fetching an external Pitman shorthand plate image to embed inline in emailed scorecards and server-rendered PDFs, `fetchPitmanImageBlobForEmail_` checked only for an `http://` or `https://` prefix without validating the destination host against internal/private IP ranges or Drive ID format.
   - **Fix**: Enforced strict Drive file ID character/length validation (`/^[a-zA-Z0-9_-]{10,120}$/`) and required `isSafeExternalFetchUrl(normUrl)` before calling `UrlFetchApp.fetch`.

2. **Runtime Webhook URL Validation on WhatsApp OTP Dispatch (`backend/Code.gs`)**
   - **Issue**: While WhatsApp gateway URLs were validated when saved through the admin form, the runtime OTP dispatcher only checked `freeWebhook.indexOf('http') === 0`, leaving a bypass if the underlying spreadsheet setting was edited directly.
   - **Fix**: Enforced `isSafeExternalFetchUrl(freeWebhook)` immediately before every outbound `UrlFetchApp.fetch` call in the WhatsApp OTP sender.

3. **Restricted Email Recipient Fallback on Scorecard Delivery (`backend/Code.gs`)**
   - **Issue**: In `handleSendScorecardPdf`, if an authenticated student account had an empty `Email` cell in the `USERS` sheet, the handler fell back to `payload.email`, allowing a non-admin caller to specify an arbitrary third-party recipient email.
   - **Fix**: Restricted the `payload.email` fallback strictly to verified `admin` and `superadmin` accounts; standard students can only email scorecards to the registered email address stored on their server-side profile.

4. **Frontend Escaping & Safe HTML Sanitization**
   - Verified `sanitizeScorecardPdfHtml_` strips `<script>`, `<iframe>`, event handlers (`on*=`), and `javascript:`/`data:text/html` payloads before converting scorecard HTML to PDF, while supporting full multi-page CBT reports (up to 500 KB).
   - Verified `server.ts` media proxy, CSP headers, and cookie signing remain intact with no unsafe dynamic evaluation or unescaped HTML injection sinks introduced.

## PoC Verification

- **Automated Verification (`src/utils/userFixes6.test.ts`)**:
  - Verified `backend/Code.gs` parses cleanly with zero syntax errors under `new Function(codeGs)`.
  - Verified `isSafeExternalFetchUrl` guards are active on both `fetchPitmanImageBlobForEmail_` and the WhatsApp OTP gateway dispatcher.
  - Verified `handleSendScorecardPdf` rejects non-admin arbitrary `payload.email` fallbacks.
  - Verified pure stream-classification unit tests (`weakVaultClassifier.ts`) confirm zero cross-stream attribution to Audio when a user has no Audio test history.
- **Live Runtime & Browser Verification**:
  - Verified production build (`npm run build`), TypeScript/syntax lint (`npm run lint`), and headless Chromium rendering on desktop (`1440x900`) and mobile (`390x844`) viewports with zero application console errors.
