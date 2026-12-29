# ShiftCare V12 R2 – Settings readiness + iPad
Release: `shiftcare-v12-ipad-settings-r2`

## 1. What changed
- Settings routes are mounted before the authenticated core router and the API 404. Readiness now reports HTTP 503 while starting or after a module import failure; HTTP 200 only after all modules load. Explicit release and feature flags make mismatched frontend/backend deployments visible.
- `GET /api/settings` and `GET /api/settings/report` require authentication and ADMIN. Other users receive 403. Existing encrypted settings, legacy BCare read-only, AI/voice configuration and existing business permissions are retained.
- A reusable touch-first record card and native dialog display recorded care data in the shift journal, carried-forward list, filtered shift records and per-shift reporting. Existing edit, resolve, delete and view history actions use the same handlers and permission checks as before. No new medical inference or workflow status is invented.
- Per-shift reporting keeps a full-record display toggle and existing CSV export. The list stays in place while the detail dialog is open; the dialog has an independently scrolling body and fixed actions. The responsive layout uses a side panel on landscape tablet and a large modal on portrait tablet; on small phones it is full screen.
- The PWA shell cache is versioned; production HTML and SW use revalidation rather than one-hour freshness.

## 2. Deploy on AWS
Commit the source from the ZIP to the existing repository. On EC2:
```bash
cd /opt/shiftcare && git pull --ff-only && bash deploy/deploy-v12.sh
```
If files are already copied directly to EC2, omit git pull:
```bash
cd /opt/shiftcare && bash deploy/deploy-v12.sh
```
Script: installs dependencies from lockfiles, builds the frontend, restarts `shiftcare.service`, waits for the specific backend release, checks that both settings endpoints return 401 without a token and verifies database health. It never runs a migration or resets production data, changes passwords or overwrites configuration. Do not copy demo `server/data` into production, and never overwrite `server/.env` or encrypted `server/.shiftcare-settings.json`. Retain a database backup and current release commit before deploying. Reload the PWA/website after successful deployment.

Expected result:
```bash
curl -fsS http://127.0.0.1:8788/api/health/ready
# release: shiftcare-v12-ipad-settings-r2; ok: true; features.settings: true
curl -sS -o /dev/null -w '%{http_code}\n' http://127.0.0.1:8788/api/settings
# 401 (not 404)
sudo journalctl -u shiftcare.service -n 80 --no-pager
```
If the website still returns 404 while localhost returns 401, verify the reverse-proxy upstream, the public site origin/asset versions, and service worker cache. If localhost returns 404, verify running service ExecStart and deployed commit. Do not bypass authentication.

## 3. Maintenance map
- API startup: `server/src/app.js`; role-guarded router: `server/src/routes/settings.routes.js`; encrypted config: `server/src/services/settings.service.js`.
- UI presentation: `client/src/components/CareRecordView.jsx`, `client/src/utils/care-record-view.js`, `client/src/styles/care-record-view.css`. Shared only UI; business gates remain in pages and APIs.
- Page controllers: `ShiftDetail.jsx`, `ShiftRecords.jsx`, `ShiftHistory.jsx`.
- Settings UI and technical reports: `System.jsx`, `TechnicalReports.jsx`.
- Future BCare New: existing service adapter/facade; no two-way sync enabled. Wait for API contract, mapping, access rules, conflict handling and test environment.

## 4. Verification
- `npm --prefix client run build` passed.
- `node --test server/test/app-readiness.test.js server/test/care-record-view.test.js server/test/settings-http.test.js server/test/settings.test.js`: all pass.
- Whole server suite: 64/69 pass, five pre-existing failures also present in source baseline (night business-date, attribution to staff, shared account vs performer, missing historical floor, roster pagination expected 21 but got 22). Those issues require separate business validation; not changed silently in this UI/deploy patch.
- Actual API startup/role tests used isolated synthetic JSON data, not production PostgreSQL. Real iPad/Safari rendering and live AWS production not verified locally; do a smoke test after deployment: Admin Settings and technical report, non-Admin denial; shift journal + carried items, read-only signed shifts, popup on portrait and landscape, close and preserve scroll, edit/resolve as authorized; microphone permission over HTTPS and AI config with approved non-sensitive test text. Browser automation was attempted but local Chromium executable was incomplete.

## 5. Package
Full source includes all previous settings/voice changes plus R2. Cumulative patch is relative to original `shiftcare-binhmy-main(6).zip`; its paths are relative to repository root. Apply patch to existing checkout (review diffs), or copy source from full ZIP without replacing production configuration/data. No vendor dependencies or build outputs are shipped.
