# Big videos to Nerdio: run the team bots on the local Telegram Bot API server

## Why
The cloud Bot API won't let a bot download files over 20 MB. On the local Bot API server, started with `--local`, the limit is 2 GB.

Once the team bots run there, every approved lecture video is uploaded to Nerdio automatically, server-to-server.

Videos that were skipped before because of their size are re-uploaded on their own.

## Case A: you already run a local Bot API server
1. It must run with `--local`, so `getFile` returns an absolute file path.
2. Its files folder must be readable from inside the `app` container **at the same path**.
   - For example, mount it in `docker-compose.yml` under `app` → `volumes:` as `- /var/lib/telegram-bot-api:/var/lib/telegram-bot-api:ro`.
   - Use the real folder if yours is different.
3. Add this to `.env`: `TG_API=http://<its address>:<port>`. For example `http://172.17.0.1:8081`, or the container name if it is on the same Docker network.
4. Restart: `docker compose up -d --build`.
5. Move every bot to it once (webhooks and secrets are kept as they are): `docker compose exec app node scripts/tg-local.js`.

## Case B: use the server that ships with the project
1. Add this to `.env`. Get the values from my.telegram.org → API development tools; the app «VitalMedX Team» already exists there.
   ```
   TELEGRAM_API_ID=...
   TELEGRAM_API_HASH=...
   TG_API=http://tgapi:8081
   ```
2. Start it: `docker compose --profile tgapi up -d`.
3. Rebuild the app: `docker compose up -d --build`.
4. Move the bots once: `docker compose exec app node scripts/tg-local.js`.

## Check
- Dashboard → فريق المتابعة → 🔗 نيرديو should show «الفيديوهات الكبيرة شغالة».
- Send `/menu` to each bot to make sure it replies.

## Undo
1. Run `docker compose exec app node scripts/tg-local.js --back`.
2. Remove `TG_API` from `.env`.
3. Run `docker compose up -d`.

## Notes
- After `logOut`, Telegram doesn't let a bot back onto the cloud API for about 10 minutes. Expect a short pause while switching.
- The script finds the main bot and the leaders, feedback and bank bots by itself, from `.env` and the databases.
