#!/usr/bin/env bash
# Pull code separately. Do not import or reset production data.
set -euo pipefail
cd "$(dirname "${BASH_SOURCE[0]}")/.."
base="${SHIFTCARE_HEALTH_URL:-http://127.0.0.1:8788}"
release='shiftcare-v12-ipad-settings-r2'
test -f server/src/routes/settings.routes.js
test -f client/src/components/CareRecordView.jsx
node --check server/src/app.js
node --check server/src/routes/settings.routes.js
npm --prefix server ci --no-audit --no-fund
npm --prefix client ci --no-audit --no-fund
npm --prefix client run build
sudo systemctl restart shiftcare.service
ready=false
for attempt in $(seq 1 40); do
  if body=$(curl -fsS --max-time 3 "$base/api/health/ready" 2>/dev/null) &&
    printf '%s' "$body" | node -e 'let s="";process.stdin.on("data",c=>s+=c);process.stdin.on("end",()=>{try{const j=JSON.parse(s);if(j.ok!==true||j.release!==process.argv[1]||j.features?.settings!==true)process.exitCode=1}catch{process.exitCode=1}})' "$release"; then
    ready=true
    break
  fi
  sleep 1
done
if [[ "$ready" != true ]]; then
  echo 'ERROR: Backend chưa chạy đúng release hoặc chưa load xong. Kiểm tra: sudo journalctl -u shiftcare.service -n 80 --no-pager' >&2
  exit 1
fi
for endpoint in settings settings/report; do
  status=$(curl -sS --max-time 5 -o /dev/null -w '%{http_code}' "$base/api/$endpoint")
  if [[ "$status" != 401 ]]; then
    echo "ERROR: /api/$endpoint trả HTTP $status, cần 401 khi chưa đăng nhập." >&2
    exit 1
  fi
done
curl -fsS --max-time 10 "$base/api/health/database"
printf '\nDeploy OK: %s; Settings + báo cáo kỹ thuật đã mount và yêu cầu đăng nhập.\n' "$release"
