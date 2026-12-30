#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "${BASH_SOURCE[0]}")/.."
base="${SHIFTCARE_HEALTH_URL:-http://127.0.0.1:8788}"
ready=$(curl -fsS --max-time 10 "$base/api/health/ready")
printf '%s' "$ready" | node -e 'let s="";process.stdin.on("data",c=>s+=c);process.stdin.on("end",()=>{try{const j=JSON.parse(s);if(j.ok!==true||j.release!=="shiftcare-v12-voice-bcare-r8"||j.features?.aiVoice!==true||j.features?.bcareRosterBatch!==true)throw Error("Cần backend R8 đang hoạt động.");}catch(e){console.error(e.message);process.exitCode=1}})'
# R8 must contain the lightweight protected alert route.
status=$(curl -sS --max-time 10 -o /dev/null -w '%{http_code}' "$base/api/dashboard/alert-counts")
[[ "$status" == 401 ]] || { echo "API đếm cảnh báo không trả 401 như dự kiến; HTTP $status. Kiểm tra backend R8." >&2; exit 1; }
node --test server/test/frontend-r9.test.js server/test/frontend-r10.test.js server/test/voice-session.test.js
# Require existing dependencies from the working R8 release; install only if missing.
if [[ ! -x client/node_modules/.bin/vite ]]; then npm --prefix client ci --no-audit --no-fund; fi
stage=$(mktemp -d "$PWD/client/.dist-r10-XXXXXX")
trap 'rm -rf "$stage"' EXIT
npm --prefix client run build -- --outDir "$stage" --emptyOutDir
grep -q 'shiftcare-shell-v12-voice-call-r10' "$stage/sw.js"
test -f "$stage/index.html"
# Keep previous hashed chunks for currently open browser tabs.
mkdir -p client/dist/assets
cp -a "$stage/assets/." client/dist/assets/
for item in "$stage"/*; do
  case "$(basename "$item")" in assets|index.html|sw.js) continue;; esac
  cp -a "$item" client/dist/
done
# Publish HTML and SW last using same-filesystem rename.
for file in index.html sw.js; do
  install -m 644 "$stage/$file" "client/dist/.$file.r10"
  mv -f "client/dist/.$file.r10" "client/dist/$file"
done
curl -fsS --max-time 10 "$base/sw.js" | grep -q 'shiftcare-shell-v12-voice-call-r10'
curl -fsS --max-time 10 "$base/api/health"
printf '\nR10 frontend deployed. Backend R8/cronjob không restart. Tải lại trang sau khi lưu xong ghi nhận.\n'
