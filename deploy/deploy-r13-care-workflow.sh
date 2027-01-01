#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "${BASH_SOURCE[0]}")/.."
base="${SHIFTCARE_HEALTH_URL:-http://127.0.0.1:8788}"
# Only target the expected systemd service on this project.
expected="$PWD/server/src/app.js"
sudo systemctl show shiftcare.service -p ExecStart --value | grep -Fq "$expected" || { echo "Sai đường dẫn service ShiftCare; dừng deploy." >&2; exit 1; }
if [[ ! -d server/node_modules/express ]]; then npm --prefix server ci --no-audit --no-fund; fi
if [[ ! -x client/node_modules/.bin/vite ]]; then npm --prefix client ci --no-audit --no-fund; fi
# No production mutation during tests. HTTP tests create temporary JSON fixtures.
test_settings=$(mktemp -d)
trap 'rm -rf "$test_settings"' EXIT
SHIFTCARE_SETTINGS_FILE="$test_settings/settings.json" TELEGRAM_ALERTS_ENABLED=false TELEGRAM_BOT_TOKEN="" node --experimental-vm-modules --test server/test/ai-personality.test.js server/test/settings.test.js server/test/settings-http.test.js server/test/care-focus-r13.test.js server/test/care-workflow.test.js server/test/care-workflow-http.test.js server/test/care-record-view.test.js server/test/display-labels.test.js server/test/frontend-r9.test.js server/test/frontend-r10.test.js server/test/voice-session.test.js server/test/shift-work-access.test.js server/test/shift-roster-resolution.test.js server/test/cskh-access.test.js server/test/cskh-readonly.test.js server/test/operations-http.test.js
rm -rf "$test_settings"
trap - EXIT
check_db_health(){
  curl -fsS --max-time 15 "$base/api/health/database" | node -e 'let s="";process.stdin.on("data",c=>s+=c);process.stdin.on("end",()=>{const j=JSON.parse(s);if(!j.ok||j.database?.mode!=="POSTGRESQL_MIDDLEWARE"||!j.database?.middlewareSchemaReady)throw Error("Backend chưa kết nối PostgreSQL đúng schema");console.log("PostgreSQL middleware: OK")})'
}
check_db_health
node server/scripts/check-care-workflow-db.js
(cd server && node scripts/check-operations-schema.js)
stage=$(mktemp -d "$PWD/client/.dist-r13-XXXXXX")
trap 'rm -rf "$stage"' EXIT
npm --prefix client run build -- --outDir "$stage" --emptyOutDir
grep -q 'shiftcare-shell-v12-care-workflow-r13' "$stage/sw.js"
test -f "$stage/index.html"
# Publish frontend only once the new backend is ready.
sudo systemctl restart shiftcare.service
ready=false
for attempt in $(seq 1 30); do
  if curl -fsS --max-time 3 "$base/api/health/ready" 2>/dev/null | node -e 'let s="";process.stdin.on("data",c=>s+=c);process.stdin.on("end",()=>{try{const j=JSON.parse(s);if(!j.ok||j.release!=="shiftcare-v12-care-workflow-r13"||!j.features?.careWorkflow||!j.features?.aiVoice||!j.features?.bcareRosterBatch)process.exitCode=1}catch{process.exitCode=1}})'; then ready=true; break; fi
  sleep 1
done
[[ "$ready" == true ]] || { sudo journalctl -u shiftcare.service -n 35 --no-pager; exit 1; }
check_db_health
mkdir -p client/dist/assets
cp -a "$stage/assets/." client/dist/assets/
for item in "$stage"/*; do
  case "$(basename "$item")" in assets|index.html|sw.js) continue;; esac
  cp -a "$item" client/dist/
done
for file in index.html sw.js; do
  install -m 644 "$stage/$file" "client/dist/.$file.r13"
  mv -f "client/dist/.$file.r13" "client/dist/$file"
done
curl -fsS --max-time 10 "$base/sw.js" | grep -q 'shiftcare-shell-v12-care-workflow-r13'
curl -fsS --max-time 15 "$base/api/health/ready"
printf '\nR13 deployed. Không chạy migration, không xóa hoặc cập nhật hàng loạt dữ liệu.\n'
