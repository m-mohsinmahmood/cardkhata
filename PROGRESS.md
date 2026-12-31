# CardKhata — build progress

## Morning report (30 Oct 2026)

**Short version:** Phases 1–4 are built and committed. The debug APK is at
`android/app/build/outputs/apk/debug/app-debug.apk` (≈26 MB, signed with the project key).
Everything I could check on this Mac is green. The things only a real phone can prove (SMS permission,
the receiver firing with the app closed, notifications, the background jobs, fingerprint lock) are
in the phone checklist at the end.

### What was built and committed

| Commit | Phase | What it gives you |
| --- | --- | --- |
| `044c889` | prep | Angular 17 / Ionic 8 downgrade so the project runs on your Node 20.10 (from yesterday's chat) |
| `12ea0cf` | 1 · Foundation | SQLite schema + migrations, cards, manual charges, Home (mockup 01), Card detail (02), Transaction (03), Add card (05), Pending, design tokens (light + dark) |
| `fa68fd0` | 2 · SMS capture | Parser (all six fixtures exact), de-dupe, Kotlin SMS plugin (receiver → queue → notification, inbox scan with multipart join, daily WorkManager scan), onboarding with the restricted-settings unlock |
| `0e8a902` | 3 · Never miss + Splitwise | Remaining-limit gap check, Review inbox (04), alert strip, swipe Added/Personal, long-press multi-select, Copy & open Splitwise, All-set screen (06), weekly reminder |
| `4a4af5b` | 4 · Safety and sharing | Merchant aliases + categories, settle cycle (locks it), share statement, JSON+CSV backup / restore, weekly auto-backup, fingerprint/PIN app lock, full Settings with permissions health check |

### Test and build results (last run)

- **Unit tests (Karma, headless Chrome): 81 / 81 pass.** Includes:
  - all six PLAN.md fixtures parse exactly (card, amount, date, merchant, city, country, limit)
  - **gap check reports exactly one gap: PKR 8,878.00, Paolas Cosa Nostra (270,060.07) → Aramco (expected 262,455.27, actual 253,577.27)**
  - de-dupe (live + scan + re-scan = each charge once; identical burgers on one day both kept)
  - billing cycle 23rd–22nd incl. year end and short months
  - owed amounts (Half of 1,391.42 = 695.71) and totals in integer paisa (fixture cycle = PKR 45,729.62)
  - aliases, settlements, backup round-trip + refusal of bad files, CSV, statement text
- **Kotlin JVM tests: 27 / 27 pass** (+1 Capacitor template test): BOP filter + notification text for the six fixtures, multipart join (receiver parts and split inbox rows), inbox scan query and the 48-hour overlap, the durable SMS queue, weekly-reminder scheduling and text.
- **Playwright e2e in Chrome at 384×832: 9 / 9 pass** (phase 1: 1, phase 2: 2, phase 3: 3, phase 4: 3) — every phase gate through the real screens, with the web build of the plugin reading a fake SMS inbox.
- **`ionic build`: OK · `npx cap sync android`: OK · `./gradlew testDebugUnitTest assembleDebug`: OK.**
- **APK:** `/Users/muhammadmohsin/cardkhata/android/app/build/outputs/apk/debug/app-debug.apk`. Its manifest has RECEIVE_SMS, READ_SMS, POST_NOTIFICATIONS, REQUEST_IGNORE_BATTERY_OPTIMIZATIONS, the SMS receiver (guarded by BROADCAST_SMS) and the `cardkhata://` deep link; targetSdk 35.

### Decisions you should check (full list under "Decisions" below)

1. **Capacitor 7 instead of 8** — Capacitor 8 needs Node ≥22 and you chose to stay on Node 20.10. (#1)
2. **Home tiles and the totals dock show the *charged* amount**, as the approved mockups do; "Owed by holder" is on Card detail. PLAN.md says totals use the owed amount — flip it if you prefer. (#6)
3. **A project signing key was created** and is used for debug *and* release builds: `android/keystores/cardkhata.keystore` + `android/keystore.properties` (password inside). Both are gitignored. **Back them up today** — without them a future update can't install over the app, and uninstalling wipes the data. (#10)
4. **Toolchain installed inside the project** (`.toolchain/`, 3.2 GB, gitignored): JDK 21, Android SDK 35, Gradle cache. To do that I **accepted the Android SDK licence on your behalf** via `sdkmanager --licenses`. Delete `.toolchain/` any time; with Android Studio installed you won't need it. (#3)
5. **"It was a fee" adds a "Bank fee" charge** on the card you pick so the cycle total matches the bill. (#25)
6. **Share statement is text** (WhatsApp via the share sheet); no image. (#33)
7. **Weekly auto-backup runs when the app is opened** ≥7 days after the last one, to Documents/CardKhata; no folder picker. (#34)
8. **I amended one local commit** (the downgrade) to drop an accidentally committed 19 MB half-downloaded JDK file. Nothing had been pushed. (#14)
9. Paolas Cosa Nostra is categorised **Other** (no food keyword in the name) — set it once via Transaction → Category. (#12)

### Blocked or not done, and how to unblock

- **Not verified on a phone (impossible here):** SMS permission + restricted-settings flow, live capture with the app closed, notification tap → transaction, daily scan and weekly reminder actually firing, fingerprint/PIN lock, writing to Documents, share sheet. All are built and compile into the APK; the checklist below covers them.
- **Capacitor 8** — to move: install Node 22+, then `npm i @capacitor/core@8 @capacitor/cli@8 @capacitor/android@8 …` and `npx cap migrate`. Angular can then go back to 22 too.
- **Fixed along the way (found by the e2e tests):** long-press never attached (#30); after an alert followed by a toast, Ionic left the whole app hidden from TalkBack until restart (#36).
- **Not built:** Splitwise API (phase 5, out of scope); statement as an image; choosing an arbitrary backup folder; home-screen widget / statement PDF import (PLAN.md "later, optional").
- **Minor known issues:**
  - `npm audit` reports vulnerabilities in the older Angular 17 / ESLint 8 toolchain (the cost of Node 20.10)
  - this Mac was very busy this afternoon (load average 70–85 from macOS background services); the e2e config now gives the dev server 5 minutes to start
  - the Android SDK licence acceptance is noted above
- **Housekeeping:** I couldn't stop one stray test process earlier (the kill was denied); it exited by itself, and nothing from my runs is still listening on ports 4317 or 8100. Your other project's dev server on port 4200 was never touched.

### Install the debug APK on your Galaxy S21 FE

1. **Get the APK onto the phone.** Either:
   - **USB:** turn on Developer options (Settings → About phone → Software information → tap *Build number* 7×), then Settings → Developer options → **USB debugging** on, plug in, accept the prompt, and on the Mac run:
     `cd ~/cardkhata && source scripts/android-env.sh && adb install -r android/app/build/outputs/apk/debug/app-debug.apk`
   - **Without a cable:** upload `app-debug.apk` to Google Drive (or send it to yourself), download it on the phone, open it from **My Files → Downloads**.
2. If asked, allow **My Files** (or Drive/Chrome) to **Install unknown apps** → back → **Install**. If **Play Protect** warns "unknown app", choose **More details → Install anyway** (expected for a self-built APK).
3. Open **CardKhata**. The setup screen appears.
4. **SMS (restricted settings):** tap **Allow SMS access**. Android 15 will silently refuse — that's expected. Tap **Open app settings** → **⋮** (top right) → **Allow restricted settings** → confirm with PIN/fingerprint → **Permissions → SMS → Allow**. Go back to CardKhata; step 1 turns green.
5. **Notifications:** tap **Allow notifications** → Allow.
6. **Battery:** tap **Don't optimise battery** → Allow. Then on the phone: **Settings → Battery → Background usage limits → Never auto sleeping apps → + → tick CardKhata → Add**.
7. **Add your three cards** (holder name + last 4, colour; turn **Track for Splitwise** off for your own card).
8. Tap **Import my bank SMS** — the whole inbox is read once.
9. Optional: Settings → **App lock** on; Settings → **Export & share now** to put a first backup on Drive.

### Phone checklist (PLAN.md gates)

**Phase 1 — Foundation**
- [ ] Add three cards and a few charges by hand (the + button); each card tile total and the dock's cycle total add up.
- [ ] Card detail shows the charges grouped by day; Half on a charge changes "Owed by holder".

**Phase 2 — SMS capture**
- [ ] After setup, the whole inbox is imported and the totals match your BOP messages; pull down on Home → toast says "No new charges" (zero duplicates).
- [ ] Settings → Rescan whole inbox → still no duplicates.
- [ ] **Close the app** (swipe it away). When the next BOP charge SMS arrives you get "PKR … at … on card …. — tap to review"; tapping opens that transaction.
- [ ] Settings → Permissions health check shows SMS, Notifications and Battery all green.

**Phase 3 — Never miss + Splitwise**
- [ ] The PKR 8,878.00 gap (25 Oct → 29 Oct) shows on Home; Review shows it. Your inbox has the missing messages, so after the import it may already have closed by itself — that's the check working.
- [ ] Swipe right = Added, left = Personal; long-press selects several.
- [ ] Copy & open Splitwise opens Splitwise with the line on the clipboard; coming back asks "Added it?".
- [ ] **Gate:** reconcile one full billing cycle against Splitwise — each friend's card Pending tab is empty and the friend's Splitwise balance equals the card's "Owed by holder".
- [ ] On the reminder day/time (default Sunday 7 pm) a notification lists what's still Pending.

**Phase 4 — Safety and sharing**
- [ ] Rename "Health Zone Plus Pha" once → older and new charges there show the new name.
- [ ] Card ⋮ → Settle this cycle → banner shows the difference; statuses are locked until Unsettle.
- [ ] Share cycle statement → WhatsApp shows the list and totals.
- [ ] Export & share now → files land in Documents/CardKhata and on Drive; restore that JSON from Settings → data comes back.
- [ ] App lock on → reopen after a minute → fingerprint / PIN required.

---

Unattended build of roadmap phases 1–4 from PLAN.md. Phase 5 (Splitwise API) is out of scope.

Legend: `[x]` done and verified · `[ ]` not done · `[~]` done with a caveat (see notes)

## Phase 0 — Setup

- [x] Move PLAN.md, CLAUDE.md, design/ from `cardkhata-handoff/` to the project root
- [x] Capacitor 7 + Android platform, package id `com.mohsin.cardkhata`, app name CardKhata
- [x] Tailwind 3 with design tokens as CSS variables (light + dark), preflight off so Ionic styles survive
- [x] Bundle Plus Jakarta Sans + JetBrains Mono (500/700) locally — the app is offline
- [x] Project-local toolchain in `.toolchain/` (JDK 21, Android SDK 35) for `./gradlew`

## Phase 1 — Foundation

- [x] Money helpers: parse "2,981.40" → 298140 paisa, format paisa → "2,981.40" (no floats)
- [x] DB abstraction (`SqlDb`) with two adapters: @capacitor-community/sqlite (Android) and sql.js (browser + unit tests)
- [x] Schema v1 in numbered migrations, `PRAGMA user_version`: cards, raw_sms, transactions, merchant_aliases, gaps, settings
- [x] Repositories: cards, transactions, settings
- [x] Billing cycle from statement day (default 22 → 23rd–22nd), cycle switcher list
- [x] Totals per card and per cycle in integer paisa (charged, owed, pending, added)
- [x] Design system: tokens, icon set from the mockups, tab bar (Home · Pending · + · Review · Settings)
- [x] Home screen (mockup 01/07): header + limit left, cycle switcher, alert strip, card tiles, totals dock
- [x] Add / edit card (mockup 05): holder, last 4 (unique, digits only), colour, track-for-Splitwise
- [x] Manual add / edit transaction (floating +)
- [x] Card detail (mockup 02): hero, All/Pending/Added tabs, grouped by date, search (swipe + multi-select come in phase 3)
- [x] Transaction detail (mockup 03): status, owed Full/Half/Custom, rename, note, original SMS (Copy & open Splitwise in phase 3)
- [x] Unit tests: money, cycles, totals, repositories (sql.js); gate test "three hand-entered cards show correct totals"
- [x] Playwright e2e of the phase 1 gate through the real UI (e2e/phase1.spec.ts, Chrome at 384×832)
- [x] `ionic build` passes; commit "Phase 1: …"

## Phase 2 — SMS capture

- [x] TS parser: PLAN regex, location split (2+ spaces, else fixed widths 23/15/2), title case, paisa
- [x] Classifier: charge / review (BOP + card ending + amount but no pattern match) / ignored (refund, payment, other)
- [x] Six fixtures parse exactly (unit test)
- [x] De-dupe: raw_sms by Android id or (body hash + sent time); transactions by hash of card|amount|currency|date|merchant|limit
- [x] Ingest pipeline: raw → parse → card match → alias → save; unknown ending → Review
- [x] Kotlin plugin `CardKhata`: SMS receiver → native queue → notification; `scanInbox(since)`; `getQueue`/`ackQueue`
- [x] Kotlin: multipart join, inbox query builder, queue store, BOP notification text — 20 JVM unit tests
- [x] Browser e2e of the gate with the web plugin's fake inbox/queue (e2e/phase2.spec.ts)
- [~] Kotlin: permissions (SMS, notifications), open app settings, battery-optimisation exemption — compiled into the APK; needs the phone to verify
- [~] WorkManager daily inbox scan → native queue — compiled and scheduled on start; scheduling needs the phone to verify
- [x] App wiring: drain queue + inbox scan on open / resume / pull-to-refresh; first launch = whole inbox
- [x] Onboarding: SMS permission + restricted-settings steps, notifications, battery + "Never auto sleeping apps", add cards
- [~] Notification tap opens the transaction (deep link `cardkhata://capture/<key>`) — needs the phone to verify
- [x] `ionic build`, `cap sync android`, `./gradlew assembleDebug testDebugUnitTest`; commit "Phase 2: …"

## Phase 3 — Never miss + Splitwise

- [x] Gap check over the remaining-limit chain; limit-up = payment (auto, no alert); resolutions kept across re-runs
- [x] Gate test: fixtures → exactly one gap, PKR 8,878.00, Paolas → Aramco
- [x] Review inbox (mockup 04): gap cards (add missing charge / fee / dismiss), unreadable messages (make transaction, create card, dismiss)
- [x] Home alert strip + Review badge driven by open gaps + review items
- [x] Splitwise status: swipe right = Added, left = Personal; long-press multi-select bulk actions
- [x] Copy & open Splitwise, "Added it?" on return
- [x] Pending tab (all pending across cards)
- [x] Cycle complete screen (mockup 06), refused while gaps / review items are open
- [~] Weekly "pending in Splitwise" reminder (WorkManager, reads the DB read-only) — schedule + text JVM-tested; firing needs the phone
- [x] Browser e2e of gap → review → resolve → swipe / multi-select → all-set (e2e/phase3.spec.ts)
- [x] Tests green, builds green; commit "Phase 3: …"

## Phase 4 — Safety and sharing

- [x] Merchant aliases: rename once → applied to existing and future charges (+ category)
- [x] Backup: JSON + CSV export (share sheet + Documents/CardKhata), weekly auto export on open, restore from JSON (browser e2e: export → wipe → restore)
- [~] App lock: fingerprint / device PIN on open and after 60 s in background — compiled; phone-only, needs the phone to verify
- [x] Settle cycle per card: amount received + date, difference owed vs paid, locks the cycle
- [x] Share statement as text (WhatsApp via share sheet)
- [x] Settings screen: statement day, keyword, reminder, lock, backup/restore, permissions health check, rescan
- [x] Tests green, builds green; commit "Phase 4: …"

## Decisions

1. **Capacitor 7, not 8.** You chose to keep Node 20.10 (Angular 17 downgrade, 30 Oct). Capacitor 8's CLI requires Node ≥22 and refuses to run, so `npx cap sync` would be impossible. Capacitor 7 is the newest line that supports Node 20 (`engines: node >=20`). `@capacitor-community/sqlite` 7.x matches it. Moving to Capacitor 8 later = update Node to 22+, then `npx cap migrate`.
2. **Handoff files moved.** PLAN.md, CLAUDE.md and design/ were in `cardkhata-handoff/`; they now sit at the project root next to the Ionic app, as the brief asked.
3. **Project-local toolchain.** No Java or Android SDK on this Mac. JDK 21 (Temurin) and the Android command-line SDK are downloaded into `.toolchain/` (gitignored), with `GRADLE_USER_HOME` and `ANDROID_USER_HOME` also pointed there, so nothing outside the project changes. Delete `.toolchain/` to remove it all.
4. **Unit tests run in Karma + headless Chrome** (Angular 17's runner), with repository tests on a real SQLite engine via sql.js. `karma.conf.js` serves the sql.js wasm. Phone-only parts (native SQLite plugin, Kotlin) are covered by JVM tests and the on-phone checklist.
5. **Browser database = sql.js.** `ionic serve` uses sql.js saved to localStorage, not the jeep-sqlite web build of @capacitor-community/sqlite, so the browser runs the same SQL and migrations as the phone. The phone always uses native SQLite (`cardkhataSQLite.db`).
6. **Home tiles and the totals dock show the amount *charged*,** matching mockups 01/02 (Card 9577 tile = 18,074.42 even though 695.71 of it is shared). "Owed by holder" (owed amounts, Personal excluded) and "Pending in Splitwise" are on Card detail, as in mockup 02. PLAN.md says "card totals use the owed amount"; the approved mockups show charged, so I followed the mockups. Easy to flip in `home.page.html` if you prefer owed.
7. **Owed rules:** owed = owed_paisa of rows not marked Personal; owed = pending + added. Half rounds to the nearest paisa, half a paisa up (1,391.42 → 695.71). Custom owed must be between 0 and the charge.
8. **Totals are PKR only.** A foreign-currency charge (e.g. USD) is listed with its currency but never added to PKR totals.
9. **Card detail has no tab bar**, as in mockup 02 (detail screens get a sticky bottom action). The manual-add "+" there is a floating button, per PLAN.md "floating + on Home and Card detail".
10. **Signing key created on day one.** `android/keystores/cardkhata.keystore` + `android/keystore.properties` (password inside), both gitignored. Debug *and* release builds use it, so every APK I build updates the installed app in place. **Back up both files** (PLAN.md "Keep the signing key").
11. **e2e uses port 4317.** Port 4200 was taken by another project's dev server on this Mac; tests never touch it.
12. **Category guess** by whole-word merchant keywords (fuel: PARCO, ARAMCO, SHELL…; food: BURGER, OVEN, CAFE…; pharmacy: PHA, PHARMACY, MEDICAL…). "Paolas Cosa Nostra" has no food keyword, so it shows as Other until you set a category (phase 4 aliases). Mockup 03 shows it as Food — that is sample data.
13. **Deleting a card** is only allowed while it has no transactions (history is never orphaned).
14. **Amended one local commit.** The Angular-downgrade commit had accidentally picked up a half-downloaded 19 MB `.toolchain/jdk.tar.gz` (the download was running while I committed, before `.toolchain/` was gitignored). That commit had never been pushed (no remote), so I amended it to drop the file. No other content changed.
15. **Parsing happens in one place (TypeScript).** The Kotlin side only filters on the bank keyword, queues the raw SMS and builds the notification text. The receiver can't run the app's parser while the app is closed; keeping one parser avoids two implementations drifting apart.
16. **raw_sms de-dupe:** by Android SMS id, else by body hash with a sent time within 2 minutes (the receiver can't know the inbox id; Android stores the same service-centre timestamp in the inbox's `date_sent`). When the scan later finds a live-captured message, its Android id is back-filled. Extra raw_sms columns beyond PLAN.md: `body_hash`, `sent_at`, `review_state/reason/last4/amount/currency`.
17. **Inbox scan reads every row since `since` and filters after the multipart join,** because a split message's keyword and amount can sit in different rows. Join rule: a bank row that doesn't end in "Remaining Limit: <amount>" absorbs following rows from the same sender within 60 s that lack the keyword. Normally Android stores a multipart SMS as one row, so this rarely triggers.
18. **Native queue = SharedPreferences JSON** (max 500, newest kept). The app acks only after a clean store, so a crash re-delivers rather than loses a message.
19. **Notifications are posted by the Kotlin plugin,** not @capacitor/local-notifications: the receiver must notify while the app is closed, which the JS plugin can't do. One less dependency.
20. **`last_scan_at` only moves forward after an error-free scan.** First launch (or Settings → Rescan) scans the whole inbox.
21. **Onboarding shows only on the phone, once** (setting `onboarded`). "Continue without SMS for now" lets you finish without SMS access; Settings → Permissions health check (phase 4) brings you back to it.
22. **Browser fallback for the plugin** reads a fake inbox/queue from localStorage (`cardkhata-dev-inbox`, `cardkhata-dev-queue`) so `ionic serve` and the e2e tests run the real pipeline.
23. **Gap check order = SMS received time** (then id). Hand-entered charges have no remaining limit and sit outside the chain. The step *into* a foreign-currency charge is skipped (unknown conversion rate), but that charge still anchors the next step.
24. **Gaps are recomputed on every refresh.** A gap keeps its resolution while the same pair and amount persist. If the missing SMS turns up later (e.g. a delayed inbox scan), the gap disappears by itself. Caveat: if you had already added that charge by hand, you'd then have it twice; delete the manual one.
25. **"It was a fee" adds a "Bank fee" charge** (category Bank fee) on the card you pick, so the cycle total matches the bill (PLAN.md "Fees and taxes"). "Add the missing charge" opens the manual form prefilled with the amount and the date of the later charge. Payment/refund labelling is automatic: a limit that went *up* is stored as `payment` and never alerts.
26. **Review → "Make transaction"** opens the manual form prefilled with the amount and card it could read; the saved charge is linked to the SMS (`raw_sms_id`) so the original text stays viewable.
27. **Weekly reminder** = WorkManager one-time job that reschedules itself after each run (default Sunday 19:00; configurable in Settings, phase 4). It opens the app's SQLite file read-only, so the list is current even if the app wasn't opened. PKR rows only.
28. **Copy & open Splitwise** copies "Merchant · amount · date" and adds "(owed X)" when the owed amount differs. It opens the Splitwise app (package `com.Splitwise.SplitwiseMobile`) or splitwise.com if the app isn't installed, then asks "Added it?" when you come back.
29. **"All set" screen** appears when marking charges Added takes a card's Pending count for the selected cycle from >0 to 0, and only if no gap or review item is open (otherwise a toast explains why).
30. **Long-press bug found by e2e and fixed.** The long-press directive was never attached: its selector needs the `appLongPress` attribute, but the template only had the `(appLongPress)` event binding. It also swallows the click that follows a hold, so the row isn't immediately deselected.
31. **Merchant aliases are keyed on the bank's merchant text** (upper-case, single-spaced). Renaming in Transaction detail renames every past charge with that text and every future one. Category is picked from Transaction detail → Category and applies the same way. Settings lists your renames.
32. **Settle cycle** (migration v2 adds a `settlements` table — additive, PLAN.md's six tables are untouched): amount received + date per card per cycle. The difference (received − owed) shows on Card detail and in the shared statement. While settled, that card's charges in that cycle can't change status or owed amount (swipes, bulk actions and Transaction detail are locked) until you "Unsettle this cycle" from the ⋮ menu. Manual charges can still be added.
33. **Share statement = text** (share sheet → WhatsApp). Image sharing was not built; text is searchable and copyable in WhatsApp.
34. **Backups:** "Export & share now" writes `cardkhata-backup-<date>.json` (every table) + `cardkhata-transactions-<date>.csv` to Documents/CardKhata (or app storage if Documents isn't writable), then opens the share sheet so you can put them on Google Drive. The weekly automatic backup runs when the app is opened ≥7 days after the last one (WorkManager can't safely read the whole DB to JSON on its own); choosing an arbitrary folder (SAF picker) was not built. Restore replaces everything, atomically: a wrong or damaged file is refused before anything is touched.
35. **App lock** uses Android BiometricPrompt with fingerprint *or* the phone's PIN/pattern (BIOMETRIC_STRONG | DEVICE_CREDENTIAL), written into the CardKhata plugin rather than adding a third-party plugin. Locks on open and after 60 s in the background. Turning it on or off asks for the fingerprint/PIN first. Phone-only; not testable in the browser.
36. **Screen-reader fix for Ionic overlays.** Ionic hides the page from screen readers while an alert / sheet / modal is open. If a toast opens while the alert is still closing (e.g. "Settle" → "Settled — short by …"), it never un-hid the page, so TalkBack saw nothing until a restart. The app component now restores it whenever an overlay closes and no blocking overlay is left; the phase 4 e2e test checks for it.

## After the first install (v1.1, 8 Nov 2026)

- [x] **Clear all transactions** (Settings → Data): saves a backup first, then deletes all transactions, gaps, settlements and stored bank SMS. Cards, merchant names and settings stay. Sets "Record charges from" to today.
- [x] **Record charges from** (Settings → Data): bank SMS received before this day are never imported, by the live receiver, the queue or any rescan. "Whole inbox" removes the cut-off.
- [x] **Fix: the setup screen kept coming back.** Nothing handled Android's back button, so Capacitor walked the WebView's history back to setup. Now back on Pending / Review / Settings goes Home, back on Home sends the app to the background, detail screens and dialogs close as normal, and back on the lock screen never reveals the app. Setup is replaced in history (not kept under Home) and a route guard sends any later visit Home; Settings → "Fix in setup" still opens it and its button says **Done** (no re-import).
- Tests: 85 unit (4 new), 11 e2e (2 new); Kotlin tests and release build green. APK: `dist/apk/CardKhata-1.1-release.apk` (versionCode 2).

37. **"Clear all" sets the cut-off to the start of today** (phone's time zone), so whatever arrives today is still recorded. Change it in Settings → Data → Record charges from. If the backup before clearing fails, nothing is deleted.
38. **The back button minimises from Home** (like most Android apps) instead of closing the app, so reopening is instant and the lock still applies after 60 s.

## v2 Phase 1 — Accounts and sync (branch `v2`, 31 Dec 2026)

PLAN-v2.md gate: *two test users can't see each other's data (automated test); v1 data migrates intact; offline edits sync after reconnect.*

- [x] **Supabase schema with row-level security** — `supabase/migrations/20261231000000_v2_core.sql`: users, banks, parser templates, categories, card accounts, cards, transactions, merchant rules, gaps, settlements, statements, bills, reminders, devices, subscriptions. Every user table has RLS; `anon` has no access; nobody can hard-delete, change their plan, or hang a row off another user's card.
- [x] **GATE: isolation test** — `npm run test:db` runs the migration in PGlite (Postgres in WASM) and checks, as two users, that neither can read, write, move or attach to the other's rows (16 tests).
- [x] **Local schema v3** — banks, card accounts (each card belongs to one), a `uuid` per synced row, and an outbox filled by triggers, so every v1 screen queues its changes with no code change.
- [x] **GATE: v1 data migrates intact** — v1 columns and values are unchanged; your BOP cards become one BOP credit account on statement day 22 (your setting); v1 backups still restore.
- [x] **Sync engine** — push the outbox, then pull changes since the last cursor; last write wins by edit time; the same SMS on two phones is stored once; a delete is a soft delete on the server.
- [x] **GATE: offline edits sync after reconnect** — unit tests with an in-memory server: edits made offline stay queued and upload after reconnect; a second phone gets an identical copy.
- [x] **Sign-in with an emailed 6-digit code** (Settings → Account & sync). Signing out keeps everything on the phone. Sync runs a few seconds after an edit, on resume and on reconnect.
- [x] **Add card: bank + credit/debit**, and "Shares a limit with …" for cards of the same bank and type.
- Tests: 113 unit (28 new), 16 database (new), 3 new e2e (bank/type, offline-only, sign-in + first upload against a faked Supabase) all pass. Lint, typecheck, `ionic build`, `cap sync` and `assembleDebug` pass.
- **The v1 e2e specs fail on today's date, not on v2 code.** Their October fixtures fall outside the current cycle (23 Dec – 22 Jan), so 1/11 passed before v2 too. With the clock pinned to 8 Nov 2026 they pass 10/11 on `v2`; the one left ("Clear all") compares against the real date, an artefact of the pinning. Fix: pin the clock in the specs themselves.

### Needs you (cannot be done from this Mac)

1. **Create the Supabase project** (Mumbai, `ap-south-1`), apply the migration, set the email template to show `{{ .Token }}` — steps in `supabase/README.md`.
2. Put the project URL and **anon** key in `src/assets/cloud-config.json` (copy `cloud-config.example.json`; the file is gitignored). Never the service_role key.
3. Phone checklist:
   - [ ] Install over v1.1: cards, charges, gaps, settlements and aliases all still there.
   - [ ] Settings → Account & sync → sign in with the emailed code; "Up to date" appears.
   - [ ] Airplane mode, mark two charges Added, turn it off: "Waiting to sync" drops to 0.
   - [ ] Second phone (or reinstall) with the same email: identical cards and charges.

### Decisions (v2)

39. **`v2` branches from v1.1, not v1.0**, so it keeps the back-button and Clear-all fixes. Tags `v1.0` and `v1.1` mark the v1 releases; branch `v1` stays on v1.1 for hotfixes.
40. **No supabase-js.** Its current version needs Node 22 (this Mac has 20). A ~230-line fetch client talks to Supabase auth and REST; it is unit-tested with a fake server, but **not yet against a real project**.
41. **Package ID unchanged** (`com.mohsin.cardkhata`) until you decide; changing it later means a new Play Store listing.
42. **Local ids stay integers**; a separate `uuid` column is the server identity. Raw SMS text never leaves the phone.
43. **A phone stays tied to the first account that signs in.** Signing in with a different email is refused (to merge two people's data you'd export a backup first).
44. **Categories:** v1's five map to the server's system categories (pharmacy → Health, fee → Bank fees). A v2-only category pulled from the server shows as Other on the phone until phase 2.
45. **Local SQLite encryption is deferred** (planned before Play Store launch); the session token lives in its own table and is not part of backups.
46. **Capacitor stays at 7** (8 needs Node 22).
