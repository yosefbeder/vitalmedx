# v2.50.0 — plan (agreed with the owner 28/12/2026 03:43–04:13 Cairo). Work copy: /home/claude/w250 (branch v250 off 1c4f691 = GitHub main v2.49.0)
# Owner rules: build everything in ONE update, no clarifying questions, review 3–4×, test every button + every Telegram bot flow (simulate with real data, fake Telegram that rejects >100 buttons / >8 per row), compare with v2.49.0, deploy steps = his routine. Applies to all academies. Answer his mid-task messages at once.

## 1 Installment groups (outreach filter + per-batch overview)
- Nerdio installment dueDate = the deadline (the 5th). It becomes «مستحق» on the 27th of the previous month (setting inst_due_day=27).
- Per student (only this academy's courses; bundles counted once; free/forgiven skipped; amount: amountCent, bundle installments = remaining ÷ unpaid count):
  cur = unpaid, deadline not passed, today ≥ due-start (27th before the deadline month)
  late count = unpaid installments whose deadline day is over (outreach.instLate)
  late1 = exactly 1 late and its deadline ≤ 1 month ago; late2 («متراكم») = 2+ late or the late one >1 month old
- Filter is MULTI-SELECT (union of what's picked): late count 1 / 2 / 3+, installment month(s) (YYYY-MM of unpaid installments; option «لازم عليه كل الشهور دي» = all of them), presets cur/late1/late2. Narrowed by batches (years) and modules (courses). Classification only over the enrollments in the picked scope.
- {amount} (target for the picked installments), {total} (all he owes), {module}, {due} placeholders. Overview before sending: count, target, total owed, per batch; list per student with target + total; remove students before sending.

## 2 Free module for a student — CS + admin; Nerdio post:courses/[courseId]/enrollments (see csbot.js:429 body {phoneNumber, mode, amountPaid, totalAmount, installmentsCount}); find FREE mode; log who/whom/when; show in report.
## 3 CS deletes a question forwarded to a supervisor/doctor (student said «خلاص فهمت»): gone from their lists, not counted late, short notice to them «السؤال اتلغى، مش محتاج رد».
## 4 Doctors bank: admin % per doctor («نسبة الأدمن») = final score (sort/accept), supervisors' scores shown beside; sort list by newest / highest score.
## 5 Daily auto-link students whose Nerdio telegramChatId is set: same nerdio_id, not linked to another student, phone check, skip manual unlinks (cust_log link → null by dash) and shared phones.
## 6 Non-Saudi phones accepted in auto-link (phone_t last-9 logic + waOf).
## 7 Read the academy Telegram without Chrome (through tguser) — endpoint + MCP tool.
## 8 Subscription campaigns: whole batch (any state), module filter, attach the schedule (image / PDF / text).
## 9 Channel per campaign: Telegram / Nerdio chat / both.
   Nerdio chat API (probed 28/12): every enrollment has a conversation (chats/dashboard pages show latestMessageAt=null ones; page with ?cursor=<base64 {id,latestMessageAt}>, hasMore/nextCursor). Send: post:chats/[conversationId]/messages {clientMessageId: uuid, delta: {ops:[{insert:"text\n"}]}}. Attachment: post:chats/[id]/attachments {clientMessageId, fileName, sourceMimeType} → presigned upload → post:chat-attachments/[id]/complete. Forward: post:chat-messages/[messageId]/forwards {destinations:[{conversationId, clientMessageId}]}. Read state: conversation readState / message status.
## 10 Supervisor notice when a coordinator task/question passes its deadline and moves to him: bot message (who, batch, what, «اتفتحت عليك نص ساعة», button); window setting (30 min); not done → owner/admin notice + counts late on the supervisor.
## 11 File edit mode per academy (owner-only setting, Med-X stays auto): auto / manual / both. Buttons: auto «كمّل تلقائي»; manual «هعدل الملف بنفسي» + «الملف مش محتاج تعديل» (confirm «متأكد إن الملف مش محتاج تعديل وراجعت كل الصفحات؟» yes → normal steps without editing); both = all three. Manual → list «⏳ مستنية الملف المعدّل», everything after waits; coordinator uploads the edited file → confirm «ابعت الملف ده للدكتور». «المشرف العام» unchanged.
## 12 Doctors bank: doctors who refused themselves (status dec) also go to evaluation; keep «رفض بنفسه» + reason; filter «رفضوا بنفسهم واتقيّموا».

## Campaign extras (all agreed)
- Results per campaign: sent / seen / replied / paid (+amount) or subscribed / collected vs target.
- Status per student: sent-not-seen, seen-no-reply («مطنّش»), replied (CS), paid (amount) / subscribed, «غالبًا عامل بلوك أو مش بيوصله» (not delivered/read after 2 days + hidden status).
- Re-check on Nerdio right before each send (paid meanwhile → skipped).
- Schedule a campaign (start date/time).
- Auto follow-up ON by default: no reply & not paid after 2 days → follow-up message (owner writes it); still nothing → CS call list. Replied → CS only.
- Exclusions for collection campaigns (default on, can be lifted): leaders 👮, free 🎁, open complaints.
- «ابعتلي أنا الأول»: test send to the Med-X account's own Saved Messages (Telegram) (+ Nerdio test conversation if Nerdio channel).
- Saved message templates.
- Campaign results line in the morning ops report (scheduled task reads them: endpoint).

## Not in this update (owner): logo scan of old lectures (dropped), «مدير تشغيل» role (dropped — Claude does ops reports).

## Added during the build (agreed with the owner, Dec 28)
13. Revisions every 3 lectures: THEORY only (practical never counts nor goes into a revision; manual covers too).
14. «هعدل الملف بنفسي» from the bot: the edited copy sent as a reply → kept → «📨 ابعت الملف ده للدكتور» / «لسه».
15. Campaign finished → its summary to the admins on the team bot (once).
16. Bank: a self-declined doctor who comes out excellent (≥ exc) → the admins hear. Old self-declined doctors enter the evaluation 4 a day (eval_st='wait').
17. Weekly lateness summary → in the morning report (no platform change).
18. Promise to pay («هدفع يوم 10»): CS sets the day; follow-ups skip him; the day passes unpaid → CS hears + call list.
19. Nerdio replies (the text) in «💬 الردود» beside Telegram's.
20. «ماتبعتليش تاني»: caught in replies → out of every campaign (any kind); CS list with «↩️ رجّعه»; CS can add by hand.
21. 🟢 / 🟡 / 🔴 per student in collecting (his last paid installments' lateness + what's late now); the 🔴 first.
22. 💰 فلوس الشهر (admin): collected, still due this month, old arrears, per batch, top 20 + «📣 حملة تحصيل ليهم» (only those).
23. 📢 قنوات التفاعل: the account joins a channel by link (public / private invite) and reacts on every new post (3 with Premium), by topic, varied,
    only allowed, never negative, albums once, slow; its report (best posts, averages, best hours).
24. Doctors' shown place: down with lateness (1 place per 2/3/4 late lectures by his load), up with commitment (starts after 2 days, a place per 3),
    never above the shift, idle days don't count, carries over months, unique numbers (fakes count as people), real + shown on the ranking page.
25. «⏳ محاضرات منتظرة الموافقة» (after lecture 402: a «طلب مراجعة» approved in 45 seconds from a message with no files in it):
    - no lecture with a file reaches a doctor before a supervisor approves it: the dashboard «ابعت محاضرة», the bot, the copy edited by hand,
      «طلب مراجعة» (its approval), and the team's files (the batch follower's OK → the batch supervisor after him; «محدش» in the settings still passes by him).
      The batch supervisor's own send / the admin's are the approval. The lecture is made when it's approved (the doctor's time starts then).
    - the supervisor gets the very file(s) the doctor will get (prepared first when «فريق المتابعة يجهّزه»), and a check (no AI) of what's written in them:
      a university name / abbreviation, a name with © at the foot of the page, «College of Medicine»… with the page; found → «متأكد؟» before it goes.
    - «✏️ فيه مشكلة»: the pages + what's wrong → back to whoever sent it. The sender can cancel his own waiting lecture.
    - 30 minutes with no answer → the other supervisors too (no other → the admins), told who was late; the first one decides; written down (⏰ esc_log, kind sv).
    - the dashboard: «🎬 المحاضرات ← ⏳ منتظرة الموافقة» (and a banner on the home / lectures pages); the admin turns it on/off and sets the minutes (⚙️ الشغل).
26. v2.50.2 the campaigns (Dec 28):
    - the pickers: the batches picker had the same id as the campaign panel (so «تمام» didn't close it and the box never said what was picked),
      and the random-sample box had the same id as «ما اشتركوش في» (so the sample was ignored) — both fixed; the box says what's ticked as it's ticked;
      «✓ كل الدفعات / كل المديولات» on top goes back to all in one tap.
    - 🟢 / 🟡 / 🔴 with its reason: in the whole picture, in the campaign's student sheet after sending, and in both Excels.
    - ⏸ a stopped subscription on Nerdio (not the 🔒 of installments): «⏸ اشتراك «المديول» متوقف من 12 نوفمبر».
    - the campaigns he got before: «📨 اتبعتله في «الحملة» يوم … · حالته» (the last 2 in 120 days; in the sheet, only the ones before this campaign).
    - customer service runs campaigns (new, «ابعتلي أنا الأول», file, saved messages, pause / resume / cancel); 💰 فلوس الشهر, deleting saved messages
      and the campaign settings stay the admin's.
    - subscriptions campaign groups: «🤔 المترددين» (got the link / asked the price on the academy account in the last 45 days and didn't subscribe),
      «🔁 ما جددوش», «😔 فوّتوا مديول ما اشتركوش فيه», «👥 الكل».
    - the Nerdio check before every collecting message (first and follow-up): Nerdio not answering used to count as «not found» (sent unchecked),
      and the first message went after 3 failed tries → now it waits (again every 5 minutes) and after about an hour that message doesn't go.
    - (Dec 29) «رد 0»: the academy account's chats were read fully only at night (02:00–06:00), so replies during the day weren't counted
      (campaign 3: 0 shown, ~20 real). Now each campaign student's chat is looked at directly every hour (its newest message, 50 chats at a time,
      nothing marked as read; his messages after ours read once per new message) → «رد» + what he wrote, and «شاف»; the hourly reading of the
      account picks the chat up too. Right before a follow-up his chat is looked at again: answered → no follow-up.
      (tguser /seen now also returns each chat's newest message: top, top_out, top_at, top_text.)
    - the results every hour (was 2).
    - campaign settings: «لو فيه كذا حملة شغالة»: ورا بعض (default, as before) / بالتناوب (the campaign that sent least recently goes next).
    - (live, no update) the daily limit 70 → 150 at the owner's word.
27. v2.50.3 (Dec 29) — agreed with the owner at 03:39–03:48:
    - the academy Telegram account read within the hour: the hourly round refreshes the newest 200 chats first (the list was refreshed only at night),
      so «مستنيين رد», «⏰ متأخرين ومبيردوش», the hesitant and the problems follow during the day (the full night read stays).
    - campaign replies followed every 15 minutes for 3 days after sending (every new message, and whether customer service answered him).
    - a promise with a day in his reply («راح اسدد يوم ١ يناير», «هدفع يوم 5», «بكرة», «الخميس», «5/1», «اول الشهر», «بعد يومين») → «🗓 وعد يدفع»
      by itself («من رده»), same flow as customer service's (no follow-up; the day passes unpaid → the alert + 📞). No day → customer service asks.
      Customer service's own promise is never overwritten.
    - «مش مكمّل / ما اشتركت / لغيت» → «🚪 مش مكمّلين» for review («✓ فعلًا مش مكمّل» = out of installment campaigns; «↩️ مكمّل»);
      «دفعت / تم التحويل» → «💳 بيقول دفع» for review; both stop the follow-up. «لا عاد تزعجني» joins the stop words.
    - he answered and nobody answered him for 30 minutes → customer service on Telegram (admins if none): name + code, what he wrote, what was
      understood, his chat link; once per new message; «شكرًا / تمام» alone needs no answer; not at night (09:00–23:59).
    - 🧪 test accounts (the customers' mark, a hand-set one stays through the night sync) in no campaign, count, late list or 💰 فلوس الشهر;
      🧪 button next to any student in the campaign screens + «🧪 حسابات التجربة».
    - the campaign sheet's filters (they combine: «رد + ما دفعش»); the Excel takes what's filtered, with the code and the chat.
    - every student in the campaign screens: «الاسم KF226-119», 💬 his last messages with the academy account inline (nothing marked as read)
      + 📄 his file, ↗️ his chat on Telegram — the sheet, the picture, «🚫», «🚪», «💳», «🧪», and the alert.
    - (live, no update) KF226-119 محمد put on «🚫 ماتبعتليش تاني» at the owner's word (🔒 and 🚩 left as they are).
Safety on first run: old late items logged quietly, decisions already waiting marked quietly (no escalation storm) (no pile of notices), campaigns' summaries only for new campaigns, reactions only the last day's posts.
