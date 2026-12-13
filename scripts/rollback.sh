#!/usr/bin/env bash
# v2.44 back to the version before the last update (asks for the server password because of sudo):
#   sudo bash /opt/vitalmedx-git/scripts/rollback.sh          → the code only (the data stays as it is)
#   sudo bash /opt/vitalmedx-git/scripts/rollback.sh --data   → the code AND the data as they were before that update
set -euo pipefail
if [ "$(id -u)" != "0" ]; then echo "لازم تشغّله بـ sudo (هيطلب باسورد السيرفر)"; exit 1; fi
cd "$(dirname "$0")/.."; REPO="$(pwd)"
if [ ! -s "$REPO/.deploys" ]; then
  PREV="$(git rev-parse HEAD~1)"; DATA=""; echo "ℹ️ مفيش سجل تحديثات (أول مرة تستخدم update.sh)، هرجع خطوة واحدة في الكود."
else
  LINE="$(tail -n 1 "$REPO/.deploys")"; PREV="$(echo "$LINE" | awk '{print $2}')"; DATA="$(echo "$LINE" | awk '{print $3}')"
fi
echo "↩️ هرجع للنسخة: $(git log -1 --format='%h %s' "$PREV")"
read -r -p "متأكد؟ اكتب نعم: " OK; [ "$OK" = "نعم" ] || { echo "اتلغى"; exit 1; }
git reset --hard "$PREV"
if [ "${1:-}" = "--data" ] && [ -n "$DATA" ] && [ -d "$DATA" ]; then
  echo "💾 برجّع البيانات من $DATA…"; docker compose -p vitalmedx stop vitalmedx
  docker cp vitalmedx:/app/data "/root/vmx-backups/data-before-rollback-$(date +%F-%H%M)" 2>/dev/null || true
  docker cp "$DATA/." vitalmedx:/app/data/
fi
docker compose -p vitalmedx --profile tgapi up -d --build
[ -s "$REPO/.deploys" ] && sed -i '$ d' "$REPO/.deploys"
for i in $(seq 1 40); do if curl -fs localhost:3100/healthz >/tmp/vmx-health 2>/dev/null; then echo "✅ رجعت وشغالة: $(cat /tmp/vmx-health)"; exit 0; fi; sleep 3; done
echo "❌ لسه مش بترد. ابعت صورة الشاشة."; exit 1
