# v2.51 — agreed with the owner (Dec 29, 02:15 Cairo); start only after v2.50.2 is delivered

## 1. «مالك المنصة» vs «أدمن الأكاديمية»
- Owner = users with owner_id (him). Academy admin = role admin, owner_id NULL (the manager he gives an academy to).
- Academy admin = like a supervisor, but over every batch of his own academy.
  - adds and removes team members (supervisors, followers, customer service, doctors): YES
  - penalties / deductions: exactly like a supervisor
  - finance and subscriptions of his academy: NO (owner only)
- Owner only, hidden completely (not in the menu, blocked by the API, not in the bot):
  - all settings (bots, Telegram account, Nerdio, reminders, supervisor approval, file edit mode…)
  - إعدادات الشغل + فريق المتابعة (the workflow and the decisions the platform takes by itself)
  - the cross-academy doctors bank, الترتيب, الأرباح والمتابعة
  - campaign settings + 💰 فلوس الشهر
  - سجل العمليات
  - the doctor teams (item 2)
  - the overall report + decisions in the bot
  - (02:16) العملاء, رسايل الطلبة / الحملات ("والكلام دا كله") and الاشتراكات: owner only too
    → ask when starting: the customer-service role inside a manager's academy — keeps these screens or not?
- Reason (his words): ideas must not leak; "the big things that make a difference and how work runs are mine only".
- Estimate told: 5–6 hours with tests.

- (02:16) THE RULE, his words: «اي حاجه بعيدا عن سير الشغل التقليدي ليا انا بس» — the academy admin gets only the traditional workflow
  (lectures, doctors, batches, files, exams, questions/problems, leaves, penalties like a supervisor, his team, meetings, chats);
  everything else is the owner's. When unsure about a screen → owner only, and list it for him.

## 2. Doctor teams (owner only, planning only — affects nothing else)
- a team: name, doctors, each doctor's subjects (what he teaches) and «الريت بتاعه» (ask: his price or his rating?)
- per team: the universities or batches it covers (to plan entering more universities)
- organization + display in the dashboard only.

## Built (Dec 30) — v2.51.0, one update with everything agreed that day
1. «مالك المنصة» vs «أدمن الأكاديمية» (src/ownerOnly.js): the owner's own refused (API + menu + bot) for an academy's admin; no salaries/prices
   for him; he keeps the usual work over all his academy's batches + his team (never another admin). The customers' system for an academy's
   team is switched per academy by the owner («🔓» in ⚙️ عام), on in academy 1 (Med-x, as before), off elsewhere by default.
   Calls made (told to him): «الريت» = lectures a day (as the platform already says); Dr abdulhameed (admin, not owner) becomes an academy admin.
2. «🧩 تيمات الدكاترة» (src/teams.js), owner only: doctors + their subjects, ريت, price, rating; universities/batches covered; who's in no team.
3. «💵 المبالغ اليدوية» (src/manpay.js): supervisor / academy admin asks (amount + what, in his batch), the owner approves (or another amount)
   / refuses with why (dashboard or bot); approved → extra_pay «شغل يدوي: المادة» (never the supervisor's words).
4. Each module's money from Nerdio (owner only): total / came / left / late, bundles split by their courses' prices; subscriptions page columns
   + the batch header; «📉 تحليل الاشتراكات» as charts per batch (subscribers chart + money chart, one axis each), the last finished module between two.
5. Subscriptions campaign: its own sheet (اشترك؟ / وعد يشترك, one Excel), ⚠️ / 🚩 out, ❓ open complaint, ⏭ out of this campaign only.
6. «🤔 المترددين»: our payment page link (nerdio.app/enrollments) isn't a subscription link (wiped once + read again); daily limit up to 250.
