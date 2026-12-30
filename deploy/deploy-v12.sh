#!/usr/bin/env bash
# Run from the source checkout. Never import production data or overwrite .env.
set -euo pipefail
cd "$(dirname "${BASH_SOURCE[0]}")/.."
base="${SHIFTCARE_HEALTH_URL:-http://127.0.0.1:8788}"
release='shiftcare-v12-voice-bcare-r8'
unit="${SHIFTCARE_SERVICE:-shiftcare.service}"
test -f server/src/routes/settings.routes.js
test -f client/src/components/CareIcon.jsx
test -f client/src/pages/System.jsx
test -f client/src/components/AIAvatarEditor.jsx
test -f client/src/components/AIPersonalityEditor.jsx
test -f server/src/utils/ai-personality.js
test -f client/src/components/ResidentRecordIndicators.jsx
test -f client/src/components/BCareRosterSync.jsx
test -f server/src/services/roster-sync.service.js
node --test server/test/roster-sync.test.js server/test/roster-batch.test.js server/test/voice-session.test.js
node --check server/src/app.js
node --check server/src/routes/settings.routes.js
# Verify the service exists before building.
sudo systemctl show "$unit" --no-pager -p FragmentPath -p ExecStart -p WorkingDirectory
npm --prefix server ci --no-audit --no-fund
npm --prefix client ci --no-audit --no-fund
npm --prefix client run build
sudo systemctl restart "$unit"
ready=false
check_release(){
  local body
  body=$(curl -fsS --max-time 5 "$1/api/health/ready" 2>/dev/null) || return 1
  printf '%s' "$body" | node -e 'let s="";process.stdin.on("data",c=>s+=c);process.stdin.on("end",()=>{try{const j=JSON.parse(s);if(j.ok!==true||j.release!==process.argv[1]||j.features?.settings!==true||j.features?.assistantAvatar!==true||j.features?.aiPersonality!==true||j.features?.bcareRosterSync!==true||j.features?.bcareRosterBatch!==true||j.features?.aiVoice!==true)process.exitCode=1}catch{process.exitCode=1}})' "$release"
}
for attempt in $(seq 1 40); do
  if check_release "$base"; then ready=true; break; fi
  sleep 1
done
if [[ "$ready" != true ]]; then
  echo "ERROR: $unit chưa chạy đúng release hoặc chưa load xong. Kiểm tra ExecStart và log." >&2
  sudo systemctl show "$unit" --no-pager -p MainPID -p ExecStart -p WorkingDirectory
  exit 1
fi
check_settings(){
  local origin="$1" endpoint headers status
  for endpoint in settings settings/report; do
    headers=$(mktemp)
    if ! status=$(curl -sS --max-time 7 -D "$headers" -o /dev/null -w '%{http_code}' "$origin/api/$endpoint"); then rm -f "$headers";return 1;fi
    if [[ "$status" != 401 ]] || ! grep -Eiq '^X-ShiftCare-Settings:[[:space:]]*v12-r8[[:space:]]*$' "$headers"; then
      echo "ERROR: $origin/api/$endpoint trả HTTP $status hoặc không có marker Settings R8. Kiểm tra upstream/backend." >&2
      rm -f "$headers"
      return 1
    fi
    rm -f "$headers"
  done
}
check_settings "$base"
curl -fsS --max-time 10 "$base/api/health/database"
if [[ -n "${SHIFTCARE_PUBLIC_URL:-}" ]]; then
  public="${SHIFTCARE_PUBLIC_URL%/}"
  check_release "$public" || { echo 'ERROR: public site đang trỏ backend khác hoặc cache cũ.' >&2; exit 1; }
  check_settings "$public"
fi
printf '\nDeploy OK: %s; xác nhận chính xác router Settings R8 và yêu cầu đăng nhập.\n' "$release"
