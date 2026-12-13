#!/usr/bin/env bash
# v2.44 one command for every update (asks for the server password because of sudo):
#   sudo bash /opt/vitalmedx-git/scripts/update.sh
# 1) a backup of the data  2) remembers the version running now  3) pulls the new one  4) builds and starts  5) checks it answers
set -euo pipefail
cd "$(dirname "$0")/.."
REPO="$(pwd)"; STAMP="$(date +%F-%H%M)"; BK="/root/vmx-backups"; mkdir -p "$BK"
echo "💾 بعمل نسخة احتياطية من البيانات…"
docker cp vitalmedx:/app/data "$BK/data-$STAMP" 2>/dev/null && echo "   ✓ $BK/data-$STAMP" || echo "   ⚠️ مقدرتش آخد نسخة (الحاوية مش شغالة؟) — كمّلت"
OLD="$(git rev-parse HEAD)"; echo "$STAMP $OLD $BK/data-$STAMP" >> "$REPO/.deploys"
echo "⬇️ بنزّل التحديث…"; git pull origin main
echo "🔨 ببني وبشغّل…"; docker compose -p vitalmedx --profile tgapi up -d --build
echo "⏳ بستنى المنصة تقوم…"
for i in $(seq 1 40); do if curl -fs localhost:3100/healthz >/tmp/vmx-health 2>/dev/null; then echo "✅ شغالة: $(cat /tmp/vmx-health)"; exit 0; fi; sleep 3; done
echo "❌ المنصة ماقامتش بعد التحديث. ترجع للي قبله بالأمر ده:"; echo "   sudo bash $REPO/scripts/rollback.sh"; exit 1
