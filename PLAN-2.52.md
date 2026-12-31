# v2.52 — agreed with the owner (Dec 31, Cairo); one complete update for all academies

## 1. Manual amounts («💵 المبالغ اليدوية»)
- Asked by a follower, a supervisor or the academy admin (the owner too).
- Told: the batch's supervisor + the academy admins (never the owner); nobody on the bot → the owner.
- Decided by any of them, the first decision wins (atomic). A supervisor of that batch / the academy admin adding it himself → in at once.

## 2. The doctors' and the team's money for the academy admin
- Opened: finance, settlements, transfers, bonuses, extra, salaries and prices in users, the bot's «💰 ملخص الحسابات».
- Still the owner's: the doctors' «الريت» (capacity), the students' money (money-month), rankings, settings.

## 3. Questions file vs notes
- The doctor's second file is the questions file again (notes mode switched off once in every academy; setting notes_on default 0).
- «تنظيف + أسئلة» (the guide put questions under the slides) → no questions file. «تنظيف بس» / a summary only → the doctor sends it.
- A lecture sent by hand → the questions file, unless the sender pressed «إعفاء».
- Notes are the doctor's choice: «📒 إضافة نوتس مع فيديو المحاضرة» → he sends PDF(s) → «✅ خلصت النوتس». Never required, never late.
  They go up to Nerdio as «Doctor Notes - <title>» (the upload waits up to 6 hours for notes he chose to send; later ones are added).
- One time: open lectures that waited for notes but whose file already has the guide's questions → nothing more asked.
- Fixed with it: a received file was linked by name to another lecture («Lecture 3 Pharma» ↔ «Lecture 6 Physio», the week «W4»
  made them alike) → a false «اتبعتت قبل كده». Now never across subjects, never different lecture numbers, never when the lecture came from a file.

## 4. Feedback
- The page is the owner's only. A bad / problem feedback of a batch → a problem in «الأسئلة والمشاكل» for the batch supervisor
  (and the follower when «المشرف وماسك الدفعة» was chosen). No batch → the owner picks one on the page.

## 5. Chats between team members → the owner only (each person keeps his own).

## 6. Approval chain of a file before the doctor
- The follower first (he sent it / the team's file goes to him) → the batch supervisor has 30 minutes → another follower (never the one
  before) has 30 minutes of followers' hours → the next one in turn … until someone approves. The supervisor / admin can approve any time.
- A follower is written late only after an hour of his hours (esc_log kind «svf»). The supervisor's lateness stays as before (kind «sv»).

## 7. Followers' hours: 9 AM – midnight Cairo in every academy (fixed; their clocks stop outside). Supervisors keep their own hours.

## 8. «💲 تكاليف الـAI» for the academy admin: the month's total and day by day. Never the key or the model.

## 9. «📒 كشف الشهر» (owner + academy admin; never supervisors)
- Doctors (lectures by type, extra, bonuses, deductions), team salaries (followers, customer service), the month's AI cost,
  monthly commitments, payments / expenses outside the platform (e.g. «د. رحمة 2,000»).
- A lecture counts in the month it was delivered; anything inside a confirmed month is never counted again. The first sheet takes
  everything still unsettled.
- Before confirming: ± beside anyone (written on his account: extra / a deduction), refresh, add / remove outside payments.
- Midnight of the 1st: last month's draft → the owner (and the academy admin outside academy 1).
- «✅ تأكيد الشهر»: frozen; unpaid → «💳 ديون لسه ما تسددتش» until marked paid; each person is told «بدأنا شهر جديد… ليك عند الشركة كذا».
- «تم السداد / لم يسدد بعد» one by one or many at once. Excel / PDF. Settling accounts on the finance page stays its own step.

## 10. Campaign recipients (no payment message to the wrong person)
- Never: a closed / expired subscription, a free or forgiven one, whoever said «مش مكمّل / ألغيت / ما كملت» (until customer service
  says he goes on) or «دفعت» (until it's checked), «ماتبعتليش».
- «🟠 غالبًا وقف»: late more than 30 days and never opened that module, or not in the module running now → no payment message;
  a list for customer service with «لسه مكمّل معانا؟».
- The preview shows who is out and why (with a sample and what Nerdio says), and the 🟠 list (copy the message, Excel).
- The live check before every message / follow-up checks all of that again.
- A reply «دفعت / ألغيت / مش مكمّل»: the follow-up stops; customer service gets «📌 مهمة النهارده» to settle it on Nerdio, reminder at 9 PM.
- A bundle installment's own amount (from the bundle's purchases) instead of what's left ÷ how many.

## 11. «🪪 كارت التعريف» on 🏢 الأكاديميات (owner only): real name, public Telegram link, the academy's Telegram account,
   the Nerdio account name and phone. Through Claude the phone shows its last 3 digits only.

## 12. The Nerdio page opens on the batch and its modules; review, log and the connection settings fold away until opened.

## 13. «حملة اشتراكات»: the number of subscriptions aimed at
- Each student: 🟢 متوقع / 🟡 محتمل / 🔴 مستبعد with why and his last module (paid / opened how much / free / late installments /
  said he isn't going on / asked the price lately) — from his own Nerdio record, no AI.
- «🎯 المستهدف» = every 🟢 + half of 🟡 (typed by hand if wanted); per batch too. «عليهم كله» (money) is gone from these campaigns.
- Results: «اشترك X من المستهدف Y (🟢 a/A · 🟡 b/B · 🔴 c/C)» on the card and in the summary. Excel with the prediction.
- Already subscribed in the module we count → out, with that reason in «🛑 مستبعدين».
- Right before each message and follow-up his record is read again from Nerdio: subscribed → it doesn't go (and counts as «اشترك»
  if it came after the campaign was made). Nerdio not answering → the message waits, never goes unchecked.

## 14. «✏️ تعديل» on every campaign (customer service + admin)
- The name always; while not cancelled: channels (✈️ / 🟣 / both), the message, the follow-up, «المستهدف» for subscriptions.
- Only for whoever didn't get it yet; channels re-check who can be reached. «ورا بعض / بالتناوب» above the campaigns list.
