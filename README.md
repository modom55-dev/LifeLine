# LifeLine

**Connecting the Church Beyond Sunday. · Powered by The O Factor**

Weekly bulletin app for WholeLife Community Church (105 Church Street, Totowa, NJ 07512 · Sunday 11:00 AM).
Moved off Manus in November 2026. It now runs on any Node 22 host with MySQL, and owners sign in with Google.

## How it works
- **Owner** signs in with Google. While the church is unclaimed, only the Google-verified address in `OWNER_EMAIL` can press **Activate owner workspace**. Once claimed, ownership never changes automatically.
- **Weekly bulletin:** Save draft → Preview → Publish saved draft. Saving never changes what members see.
- **Members/testers** need no account. During the pilot they use 7-day invitations the owner creates under **Pilot access**.
- **Sermon notes** stay in each member's browser only. Print hides notes and owner controls. Newsletter copy is text only, so nothing is emailed.
- Weekly content is still labeled **sample data**. Giving and livestream links stay blank until the church supplies real ones.

## Settings (environment variables)
See `.env.example`. Required: `DATABASE_URL`, `APP_URL`, `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, `OWNER_EMAIL`.
`SESSION_SECRET` is optional; if blank, the app generates one and keeps it in the database.

## Start-up
`scripts/start-production.sh` (the Docker default) runs migrations, imports `data/wholelife-current-bulletin.json`
**only if the church doesn't exist yet**, then starts the server. Re-running never overwrites content.

## Development
```sh
pnpm install --frozen-lockfile
pnpm check && pnpm build
DATABASE_URL=... SESSION_SECRET=<32+ chars> pnpm test   # uses disposable test records
```

## Changes from the Manus version
- Manus OAuth → direct Google sign-in (server-side code exchange, verified ID token, state cookie).
- Owner bound by verified `OWNER_EMAIL`; the old one-time activation key path still works.
- Logos served from `client/public/brand/` instead of Manus storage. Leader titles: Bishop Michael H. Odom, Sr.; Pastor Pamela Y. Odom.
- Removed unused Manus starter helpers (AI, maps, storage, notifications).
- Kept: `x-churchconnect` header, `webdev_app_session` and `cc_pilot_access` cookies (now SameSite=Lax), local-note keys.

## Weekly devotional (Nov 2026)
Members tap **Your Weekly Devotions** (right under the scripture on the bulletin) to open `/devotional/`.
Each week, replace two files and push to `main`:
- `client/public/devotional/devotional.json` — the week's content (cover, Bishop's letter, Mon–Sat days, announcements). `**word**` makes a word bold.
- `client/public/devotional/weekly-devotional.pdf` — the large-print PDF.
The page highlights and jumps to today's day (New York time). Giving and the weekly schedule are fixed in `index.html`.

## Staff check-in (Dec 2026)
Leaders and paid volunteers check in and out at `/checkin`. Only people added in the workspace can check in; a Staff check-in button appears on LifeLine only on their phones (no public link).
- Each person gets a 4-digit PIN from **Staff check-in** in the workspace (or `/staff` for approved alert senders such as the church administrator). PINs are stored hashed; the PIN is shown once, and **New PIN** makes another.
- After the first PIN entry the phone remembers the person (cookie `ll_staff`), so later check-ins are one tap. A new PIN or **Turn off check-in** signs that phone out.
- Every check-in or check-out saves the server time and the phone's GPS location. Once a leader taps **Use where I'm standing as the church** inside the building, each record is also marked "At church" or "X ft/mi away" (150 m radius plus the reading's GPS margin, capped at 200 m).
- The log shows who is checked in now, the last 7 days to 12 months of records, hours per person, and downloads as a spreadsheet (CSV).
- The phone apps now declare location permission (iOS `NSLocationWhenInUseUsageDescription`, Android fine/coarse location); rebuild the native apps before the next store submission.

## Prayer Wall, event sign-ups and automatic devotional (Dec 2026)
- **Prayer Wall:** members share a request for the wall or for church leaders only. Leaders approve at `/admin/wall` (or `/wall` for approved alert senders). Requests stay up 30 days. Phone numbers and leaders-only requests never reach members.
- **Event sign-ups:** special in-person events in the bulletin get an "I'm coming" button (rules in `shared/events.ts`). Leaders see head counts at `/admin/signups` or `/signups`.
- **Devotional:** the app reads the **Devotional** tab of the team's Weekly Bulletin sheet every few minutes (`server/devotional.ts`), so posting a new week needs no code push. An incomplete tab is ignored and the last good devotional stays. If nothing new is in by Sunday 8 PM, `ALERT_EMAILS` gets one email. The built-in `devotional.json` is the fallback.

## Group chats (Dec 2026)
Ministry chats at `/c/wholelife/groups`; the owner manages them at `/admin/groups` (`server/groupChat.ts`, `client/src/pages/Groups.tsx`).
- **Closed until the owner opens them.** While closed, only the signed-in owner sees the button or any chat.
- People sign in once with a personal 6-digit code the owner makes for them. Only a hash of the code is stored. A new code, or removing the person, signs their phone out.
- People see only their own groups. Phone numbers are never stored or shown. Adults only. Members can report a message; leaders and the owner can remove one.
- **Names live only in the database, never in this repository.** Add them by pasting a list: `[Group name]` on its own line, then one name per line, `*` before a leader.
- "Need cover" and "Availability" posts collect answers. There are no phone notifications for chats yet.

## Approved leaders (Dec 2026)
The owner approves leaders by Google email at `/admin/access` (`server/leaders.ts`). They sign in at `/leaders` and can use the Prayer Wall, Prayer Line, sign-ups, alerts and staff check-in, never the bulletin editor or group-chat roster. `ALERT_SENDER_EMAILS` still works too. Google sign-in must be set to External for emails outside michaelhodomsr.com.

## Serving reminders by text (Dec 2026)
`server/serving.ts`. Mondays from 9 AM church time LifeLine reads the "WLCC Monthly Serving Schedule" sheet (`SERVING_SHEET_ID` to override) and texts the people serving that Wednesday and Sunday from the church's Twilio number.
- Only people who agreed are texted: they sign up at `/c/wholelife/serving`, or a leader records in-person consent at `/serving`. Names and numbers live only in the database.
- Off until the owner turns it on at `/admin/serving`. The Twilio toll-free registration must list serving reminders first.
- A volunteer's text within 6 days of a reminder goes to the church office (`PRAYER_LINE_ADMIN_PHONE`) instead of the prayer list. Texts starting with PRAY are always prayer requests.
- `ALERT_EMAILS` gets a Monday summary with anyone scheduled but not signed up.
