# Vital Med → Nerdio: automatic lecture hand-off

> **v2.36: the main route is now direct through Nerdio's MCP.** The admin connects once from «المنسق الذكي ← 🔗 نيرديو», signing in with OAuth.
> The server then creates the content itself: course → القسم النظري / العملي / المراجعه → subject → VIDEO + «MCQ …» + «Notes …», all visible to students.
> For videos over 20 MB, run the local Telegram server (`docker compose --profile tgapi up -d`, then `node scripts/tg-local.js`).
> The channel hand-off below is the fallback, for when the MCP is not connected.


When a lecture is fully approved on Vital Med, the team bot posts it in a private **Nerdio inbox channel**. Approved means:

- The doctor finished the lecture.
- The lecture came back to the bot.
- The AI and the supervisor reviewed it.

Both the Vital Med team bot and the Nerdio bot are admins in that channel. Nerdio's bot receives each post as a `channel_post` update and uploads the lecture to its exact place without asking anyone. Telegram moves the file server-to-server, so nothing is downloaded to anyone's phone.

## What arrives

1. **Video post.** The caption ends with one machine line:

   ```
   #NERDIO {"v":1,"ref":"vm-1-123","academy":"VitalMedX","module":"Cardiovascular (CVS)","subject":"Pathology","doctor":"د. أحمد","title":"Lec 21 Myocardial infarction","part":"theory","kind":"main","visible":true,"has":{"video":true,"questions":true,"summary":true}}
   ```

2. **Questions file**, if `has.questions` is true. Caption: `#NERDIO_FILE vm-1-123 questions`
3. **Summary PDF**, if `has.summary` is true. Caption: `#NERDIO_FILE vm-1-123 summary`
4. **Connection test.** Caption: `#NERDIO_TEST`. Nerdio's bot can ignore it.

## What Nerdio's bot should do

| Field | What to do on Nerdio |
|---|---|
| `module` | Pick the module with this exact name from your modules. There is no batch choice. |
| `subject` | Pick the subject inside that module. |
| `part` | `theory` = نظري. `practical` = عملي. |
| `kind` | `main` = أساسي. `review` = مراجعة. |
| `visible` | Always `true`: publish to students, never hidden. |
| `doctor`, `title` | Use as the lecture's doctor and title. |
| `ref` | Unique ID. Use it to attach the `#NERDIO_FILE` posts to the right lecture and to ignore duplicates. |

If the module or subject isn't found, don't guess. Reply to the post so the admin can fix the name. In the Vital Med dashboard, the names to use on Nerdio are set under «المنسق الذكي ← 🔗 نيرديو».

## Optional: API mode

If Nerdio exposes an endpoint, set `NERDIO_URL` and `NERDIO_TOKEN` on the Vital Med server. The server then POSTs the same JSON, plus `channel` and `message_ids`, with the header `Authorization: Bearer <token>`. A 2xx response counts as success. Failures are retried automatically, and the supervisor is alerted after 3 failed attempts.
