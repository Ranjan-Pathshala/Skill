# Google Apps Script Backend Architecture (`backend/Code.gs`)

`backend/Code.gs` is intentionally kept as the **single canonical deploy artifact** so:
- Copy-pasting into Google Apps Script Editor stays a 1-step free deployment.
- Existing automated AST, security, and schema tests (`verify-deploy-readiness.mjs`, `npm run test`, `npm run audit:gas`) validate the exact file deployed to production.

## High-Level Section Map (Search by Function Name)
- **Lines ~1–330**: Schema version (`2026.12.26-schema-clean-v4`), `doGet`, `doPost` entrypoint, pooled `DbConnectionManager`.
- **Lines ~330–445**: `WRITE_ACTIONS` (`LockService` script-lock allowlist) & post-lock task queue (`enqueuePostLockTask_`).
- **Lines ~990–1410**: Action router `switch (action)` + RBAC/authorization guards.
- **Lines ~18650–19010**: Scheduled native Apps Script triggers (`handleConfigureSystemAutomationTriggers`, `authorizeSystemAutomationTriggers`, cloud backup, archival, live test reminders, plan expiry reminders, email queue drain, monthly Drive JSON snapshot).
- **Lines ~27090–28500**: Book Store catalog, coupons, checkout (`handleSubmitBookOrder`), physical stock decrement, courier tracking (`handleSaveBookOrderTracking`), blocked PIN zones, order status (`handleUpdateBookOrderStatus`), refunds, and reviews.
- **Lines ~29400–30350**: Cache invalidation, periodic email settings, `EMAIL_QUEUE` batch sender (`handleProcessEmailQueueBatch`), daily Gmail quota reserve guard.

## Free Native Apps Script Time-Driven Triggers
Run these once inside the Apps Script Editor (**Run** button) to avoid manual clicks while keeping cost at ₹0:
1. `authorizeSystemAutomationTriggers()` — syncs all triggers enabled from Admin Settings (including `cloudBackup`, `testHistoryArchival`, `activityLogArchival`, `liveTestReminders`, `planExpiryReminders`, and `emailQueueDrain`).
2. `setupEmailQueueDrainTrigger()` — standalone helper that runs `runScheduledEmailQueueDrainTrigger` every 30 minutes (reserves daily Gmail quota for Login OTP, payment confirmations, and shipping updates).
3. `setupMonthlyDriveJsonBackupTrigger()` — standalone helper that runs `runMonthlyDriveJsonBackupTrigger` on the 1st of every month at 2:30 AM, saving a **sanitized** JSON snapshot (strips password hashes, MFA codes, session tokens) into your private Google Drive folder `RP_Skill_JSON_Backups`.

## Future Multi-File Split Guidelines (When Ready)
Apps Script natively compiles multiple `.gs` files in the same project into one global namespace. If you split `Code.gs` later (e.g., `01_Core.gs`, `02_Books.gs`, `03_Triggers.gs`), generate `backend/Code.gs` via a concatenation script in `scripts/` so single-file tests and deploy verification keep passing unchanged.
