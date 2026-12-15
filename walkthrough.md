# Security Summary

During the security and stability audit of the portal (GitHub Pages frontend + Google Apps Script backend + local dev proxy), five server-side security gaps were identified and fixed:

1. **Prevented Session Token Persistence in Settings Storage (`backend/Code.gs`)**
   - **Issue**: `handleSaveSettings` iterated over every key in the incoming request payload, skipping only `actorId`, `actorName`, and `_verified*`. Because the portal API client automatically attaches `authSessionToken`, `sessionToken`, `authUserId`, `deviceId`, and transport metadata to authenticated calls, invoking `saveSettings` could persist a superadmin's active session token into the shared `SETTINGS` spreadsheet.
   - **Fix**: Added an explicit blocklist of authentication and transport metadata keys (`authSessionToken`, `sessionToken`, `authUserId`, `authDeviceId`, `authDeviceName`, `deviceId`, `deviceName`, `requesterId`, `requesterName`, `action`, `payload`, `_requestId`, `_clientIp`, and all `_`-prefixed internal keys) so credentials and request metadata are never written to `SETTINGS`.

2. **Validated Annotation Overlay URLs and Image Payloads (`backend/Code.gs`)**
   - **Issue**: `handleSaveShorthandPadAnnotation` stored client-supplied `payload.overlayUrl` strings directly and accepted any `data:image/` prefix (including scriptable SVG) without protocol or host validation.
   - **Fix**: Enforced strict validation restricting `overlayDataUrl` and `overlayUrl` to safe public `http://`/`https://` URLs verified by `isSafeExternalFetchUrl` or raster image data URIs (`png`, `jpeg`, `jpg`, `webp`) within a 2,048-character URL cap.

3. **Server-Side Request Validation on Pitman Image Fetch (`backend/Code.gs`)**
   - **Issue**: When fetching an external Pitman shorthand plate image to embed inline in emailed scorecards and server-rendered PDFs, `fetchPitmanImageBlobForEmail_` checked only for an `http://` or `https://` prefix without validating the destination host against internal/private IP ranges or Drive ID format.
   - **Fix**: Enforced strict Drive file ID character/length validation (`/^[a-zA-Z0-9_-]{10,120}$/`) and required `isSafeExternalFetchUrl(normUrl)` before calling `UrlFetchApp.fetch`.

4. **Runtime Webhook URL Validation on WhatsApp OTP Dispatch (`backend/Code.gs`)**
   - **Issue**: While WhatsApp gateway URLs were validated when saved through the admin form, the runtime OTP dispatcher only checked `freeWebhook.indexOf('http') === 0`, leaving a bypass if the underlying spreadsheet setting was edited directly.
   - **Fix**: Enforced `isSafeExternalFetchUrl(freeWebhook)` immediately before every outbound `UrlFetchApp.fetch` call in the WhatsApp OTP sender.

5. **Restricted Email Recipient Fallback on Scorecard Delivery (`backend/Code.gs`)**
   - **Issue**: In `handleSendScorecardPdf`, if an authenticated student account had an empty `Email` cell in the `USERS` sheet, the handler fell back to `payload.email`, allowing a non-admin caller to specify an arbitrary third-party recipient email.
   - **Fix**: Restricted the `payload.email` fallback strictly to verified `admin` and `superadmin` accounts; standard students can only email scorecards to the registered email address stored on their server-side profile.

6. **Frontend Escaping, Anti-Freeze Resilience & Safe HTML Sanitization**
   - Verified `sanitizeScorecardPdfHtml_` strips `<script>`, `<iframe>`, event handlers (`on*=`), and `javascript:`/`data:text/html` payloads before converting scorecard HTML to PDF.
   - Verified `server.ts` media proxy, CSP headers, and signed session cookies remain intact with bounded upstream read timeouts.
   - Hardened client loading states with fast Cancel reveal (`<= 1.5s`), Escape/backdrop unlock, hard auto-release watchdogs, abort-safe request deduplication, serialized idle prefetching, and compact material signatures.

## PoC Verification

- **Automated Verification (`src/utils/antiFreezeAndSecurity.test.ts` & `src/utils/userFixes6.test.ts`)**:
  - Verified `backend/Code.gs` parses cleanly with zero syntax errors under `new Function(codeGs)`.
  - Verified `handleSaveSettings` explicitly blocks `authSessionToken`, `sessionToken`, and all transport metadata keys from being saved into `SETTINGS`.
  - Verified `handleSaveShorthandPadAnnotation` rejects `javascript:`, `data:text/html`, and `data:image/svg+xml` overlay URLs while permitting safe HTTPS and raster image data URIs.
  - Verified `isSafeExternalFetchUrl` guards are active on `fetchPitmanImageBlobForEmail_`, WhatsApp OTP dispatch, and shorthand annotation overlays.
  - Verified pure anti-freeze logic (`loadingStability.ts`): bounded primary/fallback timeouts, zero auto-retry after full timeout, prompt Cancel reveal (`<= 1.5s`), abort-safe in-flight request deduplication, and sub-40ms compact material signatures over multi-megabyte passage sets.
- **Live Runtime & Browser Verification**:
  - Verified production build (`npm run build`), TypeScript/syntax lint (`npm run lint`), and headless Chromium rendering on desktop (`1440x900`) and mobile (`390x844`) viewports with interactive Cancel/Escape loader unlock tests and zero application console errors.
