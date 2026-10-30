# CardKhata — build progress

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

- [ ] Merchant aliases: rename once → applied to existing and future charges (+ category)
- [ ] Backup: JSON + CSV export (share sheet + Documents/CardKhata), weekly auto export on open, restore from JSON
- [ ] App lock: fingerprint / device PIN on open and after 60 s in background
- [ ] Settle cycle per card: amount received + date, difference owed vs paid, locks the cycle
- [ ] Share statement as text (WhatsApp via share sheet)
- [ ] Settings screen: statement day, keyword, reminder, lock, backup/restore, permissions health check, rescan
- [ ] Tests green, builds green; commit "Phase 4: …"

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
