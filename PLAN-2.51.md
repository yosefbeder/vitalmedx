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
