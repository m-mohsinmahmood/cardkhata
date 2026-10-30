# CardKhata — Project Plan

Oct 30, 2026 · Mohsin

## Overview

The app captures every charge on your three BOP cards straight from SMS, files it under the right card holder, and lets you tick it off once it is in Splitwise — so a missing entry shows up as an unticked row instead of a forgotten message.

Each bank SMS is parsed for card ending, amount, date, merchant, city and remaining limit. The last 4 digits are matched to a card you registered once (holder name + last 4). Home shows all three cards with their totals for the current billing cycle; tapping a card lists its transactions with merchant and amount. Every transaction carries a Splitwise status: **Pending**, **Added** or **Personal / skip**.

**Your six samples already reveal a missing transaction.** All three cards share one credit limit, so each message's Remaining Limit should equal the previous one minus the new charge. Five of six messages chain to the paisa. Between the Paola's charge on 25-10-2026 (270,060.07 left) and the Aramco charge on 29-10-2026 (253,577.27 left), **PKR 8,878.00** is unaccounted for — messages not in your sample — you confirmed the inbox has them, which is exactly what this check is meant to surface. The app will flag gaps like this automatically (next section).

## Never missing a transaction

Listening for new SMS alone is not enough — Android can kill the app, the phone can be off, or a message can arrive in a new format. The app uses five overlapping safety nets, so a charge one of them misses is caught by another.

1. **Live capture.** A native Android receiver fires on every incoming SMS, even when the app is closed. If the text matches a BOP card message, it saves the raw SMS to a local queue and shows a notification: "PKR 2,981.40 at Smash Burgers on card 7855 — tap to review".
2. **Inbox catch-up scan.** Every time the app opens or comes back to the foreground, it reads the phone's SMS inbox from the last scan time minus a 48-hour overlap and imports anything not yet stored. The first launch scans the whole inbox, so past cycles come in too. A daily background job runs the same scan.
3. **De-duplication.** Each message gets a unique key: the Android SMS id plus a hash of card, amount, date, merchant and remaining limit. A charge caught by both nets is stored once. Two identical burgers on the same day still differ by remaining limit, so both are kept.
4. **Remaining-limit chain check.** All three cards share one limit, so in time order, *previous remaining − this amount* must equal *this remaining*. Any mismatch becomes a **Gap** alert: "PKR 8,878.00 unaccounted for between 25 Oct and 29 Oct". You resolve it by adding the transaction manually, linking a review-inbox message, or labelling it a fee. If the limit went *up*, it was a payment or refund; that is labelled automatically and never raises an alert.
5. **Review inbox for odd messages.** Refunds and payment confirmations are ignored. Any other BOP message that names one of your card endings and an amount but doesn't fit the charge pattern lands in a Review list instead of being silently dropped, so a new wording for a charge is never lost. An SMS for an ending you haven't registered goes there too, with a "create card" shortcut.

On top of these, a weekly reminder notification lists anything still Pending for Splitwise, and the cycle-end screen refuses to show "settled" while any Gap or Review item is open.

## Screens and features

Six screens cover everything; Home and Card detail are where you will spend 90% of the time.

| Screen | What it shows | What you do there |
| --- | --- | --- |
| **Home** | Three card tiles (holder name, •••• 7855, colour, cycle total, number of transactions, a red badge with the Pending-for-Splitwise count). An alert strip on top for open Gaps and Review items. A footer with each card's total and the grand total for the selected cycle. | Switch billing cycle ("Oct 2026 ▾"), tap a card, tap an alert, pull to rescan the inbox. |
| **Card detail** | Transactions grouped by date: merchant, city, time, amount, Splitwise status chip. Filter tabs: All / Pending / Added. Footer: total charged, total owed, pending amount, added amount. | Swipe right = Added, swipe left = Personal. Long-press to multi-select and mark several at once. Search by merchant. |
| **Transaction detail** | Cleaned merchant name, amount, date and time, remaining limit, card, the original SMS text, a note field. | Rename the merchant (remembered for next time), set the owed amount for a shared charge (Full / Half / custom), add a note, change status, or tap **Copy & open Splitwise**: copies "Smash Burgers · 2,981.40 · 29 Oct" and launches the Splitwise app. On return the app asks "Added it?" and ticks it with one tap. |
| **Add / edit card** | Holder name, last 4 digits, colour, a "track for Splitwise" toggle (off for your own card if you don't split it). | Register each card once. Only the last 4 digits are stored — the SMS never contains more, and storing the full number is a security risk with no benefit. |
| **Review inbox** | Gap alerts and bank messages the parser couldn't place. | Turn a message into a transaction, assign an unknown card ending, label a gap as payment / fee / refund, or dismiss. |
| **Settings** | Statement day of the month, bank-message keyword, reminder schedule, app lock, backup and export, a permissions health check. | One-time setup; the health check shows whether SMS permission, battery exemption and notifications are still granted. |

A **manual add** button (floating +) on Home and Card detail covers charges that never sent an SMS, so even a transaction the bank failed to notify can be recorded.

## Knowing what is already in Splitwise

Every transaction has a Splitwise status, and a cycle is done only when its Pending count is zero. Start with manual ticking (fully offline); add automatic matching later if you want it.

**Phase 1 — manual status (offline).**

- New transactions start as **Pending** (or **Personal** for a card with "track for Splitwise" off).
- When you or your friend add the expense in Splitwise, you swipe it to **Added** — or use Copy & open Splitwise, which ticks it on return.
- Once a week, open Card detail → Pending tab for each friend's card and compare against Splitwise. Anything left there is exactly what is missing.
- **Cross-check total:** your friend's Splitwise balance with you for the cycle should equal his card's owed total for that cycle in the app (the full amount for his own charges, his share for shared ones). If the numbers differ, the Pending tab shows which rows explain it.

**Phase 2 — Splitwise API (deferred; revisit after the app is in daily use).** Splitwise has a public API meant for hobbyists working with their own account; it accepts a personal API key, which you register once on the Splitwise apps page ([Splitwise API docs](https://dev.splitwise.com/)).

- **Auto-match:** the app fetches your expenses with that friend for the cycle and matches each Pending transaction by exact amount and date within ±3 days. A match becomes Added and stores the Splitwise expense id; anything unmatched stays Pending.
- **One-tap add:** a button creates the expense in Splitwise directly, with the friend owing the full amount, using the merchant as description and the charge date — no typing at all.
- **Caveat:** Splitwise's terms say they may attach conditions such as a Pro subscription and can change the API at any time, so the manual flow stays as the fallback.

The local database remains the source of truth in both phases; the API only reads and writes Splitwise.

## Message parser

One regular expression extracts all six fields from every one of your samples; it was tested against all six and parsed each correctly.

```
Card\s+ending\s+(\d{4})\s+has\s+been\s+(?:charged|debited)\s+for\s+([A-Z]{3})\s+([\d,]+(?:\.\d{1,2})?)\s+on\s+(\d{2}-\d{2}-\d{4})\s+at\s+(.+?)\s*\.\s*Remaining\s+Limit:\s*([\d,]+(?:\.\d{1,2})?)
```

Groups: 1 card ending · 2 currency · 3 amount · 4 date (dd-mm-yyyy) · 5 location block · 6 remaining limit. Case-insensitive.

**Splitting the location block.** In all six samples it is exactly 40 characters: merchant (23) + city (15) + country (2). The parser first splits on runs of 2+ spaces; if a long merchant name leaves only one space, it falls back to those fixed widths. Result: "SMASH BURGERS FRIES" · "LAHORE" · "PK".

**Cleanup rules.**

- Store money as integer paisa (2,981.40 → 298140) so totals never drift from floating-point rounding.
- Merchant: collapse spaces, convert to title case for display ("Smash Burgers Fries"), keep the raw text too.
- **Merchant aliases:** when you rename "HEALTH ZONE PLUS PHA" to "Health Zone Pharmacy" once, every future charge there gets the same name. Same for "ALPHA TOTAL PARCO" → "Total Parco (fuel)".
- Time: the SMS has a date but no time, so use the SMS received timestamp for time and for ordering same-day charges.
- Pre-filter: only messages containing "BOP Credit Card" are parsed, regardless of sender ID, because banks change sender IDs.

**Other formats.** Version 1 handles charges only ("charged" or "debited"); refunds, reversals and payment confirmations are ignored. A BOP message that names a card ending and an amount but fails the pattern still goes to the Review inbox, so a new wording for a charge becomes one more pattern instead of a lost transaction. Currency is stored per transaction so a USD charge is never added to PKR totals by mistake.

### Test fixtures (all six must parse; expected remaining-limit chain shown)

```
Dear Customer, your BOP Credit Card ending 7855  has been charged for PKR 2,981.40  on 29-10-2026  at SMASH BURGERS FRIES    LAHORE         PK .Remaining Limit: 250,595.87
Dear Customer, your BOP Credit Card ending 7855  has been charged for PKR 7,604.80  on 29-10-2026  at ARAMCO                 LAHORE         PK .Remaining Limit: 253,577.27
Dear Customer, your BOP Credit Card ending 4894  has been charged for PKR 17,069.00  on 25-10-2026  at PAOLAS COSA NOSTRA     Lahore         PK .Remaining Limit: 270,060.07
Dear Customer, your BOP Credit Card ending 9577  has been charged for PKR 11,683.00  on 25-10-2026  at ALPHA TOTAL PARCO      LHR CANT       PK .Remaining Limit: 287,129.07
Dear Customer, your BOP Credit Card ending 9577  has been charged for PKR 1,391.42  on 25-10-2026  at HARRY'S OVEN           LAHORE         PK .Remaining Limit: 298,812.07
Dear Customer, your BOP Credit Card ending 9577  has been charged for PKR 5,000.00  on 25-10-2026  at HEALTH ZONE PLUS PHA   LAHORE         PK .Remaining Limit: 300,203.49
```

Messages are listed newest first. In time order the chain holds for every pair except Paola's (270,060.07) → Aramco (expected 262,455.27, actual 253,577.27): the gap check must report **PKR 8,878.00 missing** there and nothing else.

## Offline data model

Six SQLite tables on the phone; the raw SMS is always kept so any transaction can be re-parsed or audited later.

| Table | Key fields | Purpose |
| --- | --- | --- |
| `cards` | id, holder_name, last4 (unique), colour, track_splitwise, splitwise_friend_id (later), created_at | The three registered cards. |
| `raw_sms` | id, android_sms_id (unique), sender, body, received_at, parse_status (parsed / review / ignored), source (live / scan) | Every BOP message ever seen — the audit trail and the de-duplication anchor. |
| `transactions` | id, card_id, last4, amount_paisa, owed_paisa (defaults to amount_paisa), currency, merchant_raw, merchant_display, city, country, txn_date, received_at, remaining_limit_paisa, raw_sms_id, dedupe_hash (unique), origin (sms / manual), splitwise_status (pending / added / personal), splitwise_expense_id, note, updated_at | One row per charge; the heart of the app. |
| `merchant_aliases` | merchant_raw (unique), display_name, category | Your renames, applied to future charges. |
| `gaps` | id, from_txn_id, to_txn_id, amount_paisa, direction (missing charge / limit went up), resolution (open / manual txn / payment / fee / refund / dismissed) | Results of the remaining-limit chain check. |
| `settings` | key, value | Statement day, last_scan_at, bank keyword, reminder schedule, app-lock flag. |

The billing cycle is not stored; it is computed from the statement day (for example, the 22nd → cycle 23 Sep to 22 Oct), so changing the day re-groups everything instantly. Schema version lives in `PRAGMA user_version` with numbered migrations, so later features (categories, Splitwise ids) are additive.

## Tech stack and architecture

Ionic Angular with Tailwind for the UI, Capacitor 8 for the Android shell, SQLite for the offline database, and one small Kotlin plugin you own for SMS — the only part that must run while the app is closed.

| Layer | Choice | Note |
| --- | --- | --- |
| UI | Ionic + Angular (standalone components, signals) | Ionic gives native-feeling lists, swipe actions and tabs out of the box. |
| Styling | Tailwind CSS | Use it for layout and colour; watch that Tailwind's base reset doesn't override Ionic component styles. |
| Native shell | Capacitor 8 | Builds the APK; hosts the custom plugin. |
| Database | @capacitor-community/sqlite | Still maintained (8.1.1, August 2026); fine for a few thousand rows a year. |
| SMS | Custom Capacitor plugin in Kotlin | A manifest-registered SMS receiver plus a `scanInbox(since)` method that reads the SMS inbox and joins multi-part messages. OTP-style SMS plugins can't read arbitrary bank messages, and owning this code avoids depending on a third-party package for the one feature that must not fail. |
| Background | Android WorkManager | Daily inbox scan and the weekly "pending in Splitwise" reminder. |
| Notifications | @capacitor/local-notifications | New-charge alert with a "Review" action. |
| Backup | @capacitor/filesystem + @capacitor/share | JSON and CSV export, restore from file. |

**Architecture (two capture paths feed one parser; the gap check catches what both miss):**

```
Phone                     Native plugin (Kotlin)              Ionic Angular app
-----                     ----------------------              -----------------
Bank SMS arrives  ──────> SMS receiver               ──┬────> Parser + card match (regex; last 4 → holder)
       │                  (fires even if app closed;   │              │
       │                   saves to queue, notifies)   │              v
       v                                               │      De-dupe, save to SQLite (one row per unique SMS)
SMS inbox         ──────> Inbox scanner              ──┘              │
(Android keeps a copy)    (on open, resume and daily;                 v
                           re-reads since last scan)           Gap check (remaining-limit chain)
                                                                      │
                                                                      v
                                                               Screens + reminders (Home, Card detail, Review)
                                                                      ┆
                                                                      v  (Phase 2, optional)
                                                               Splitwise API (auto-match, one-tap add)
```

When the app is closed the Angular side isn't running, so the receiver only queues the raw SMS natively and notifies you; on the next open the app drains that queue and runs the inbox scan, and both feed the same parser and de-duplication.

## UI design system

Mockups: https://claude.ai/artifact/22YYjEfMP1caEAGzY37jsK — seven screens (Home, Card detail, Transaction, Review, Add card, Cycle complete, Home dark) at 384×832, the Galaxy S21 FE's screen size. They follow the mobile-app-ui-design skill (https://github.com/ceorkm/mobile-app-ui-design). Build the Ionic screens to match them.

| Token | Value |
| --- | --- |
| Colour split (60/30/10) | Base #F4F6FA, surfaces #FFFFFF · dark complement #0E1A36 (totals dock) · accent #2563EB (buttons, active tab, links) |
| Card colours | Teal #0F766E, Violet #6D28D9, Graphite #334155; extra choices Indigo #4338CA, Ocean #0369A1 |
| Status pills | Pending #92400E on #FEF3C7 · Added #166534 on #DCFCE7 · Personal #334155 on #E2E8F0 |
| Alerts | Red only for gaps: #991B1B on #FEF2F2 |
| Category tints | Food #C2410C on #FFEDD5 · Fuel #A16207 on #FEF9C3 · Pharmacy #0369A1 on #E0F2FE |
| Type | Plus Jakarta Sans for text, JetBrains Mono for amounts; sizes 12 / 14 / 17 / 28 only; weights 500 / 700 only |
| Spacing | 8-point grid (4, 8, 12, 16, 24); 16 px page gutter; cards rounded 24 px; touch targets at least 44 px |
| Depth | Soft blue-tinted shadows rgba(30,58,138,0.06); primary buttons get a 1 px inset white highlight |
| Dark mode | Ground #0A0F1C, surfaces #121A2B, dock #18233D, text #E8EDF6 / #9AA6BA, accent text #7EA6FF |

**Layout rules.** Primary actions sit in the bottom third: a sticky bottom button on detail screens and a centre + in the tab bar (Home · Pending · + · Review · Settings). Home keeps the gap alert on top, the three cards in the middle and the cycle totals docked at the bottom. Swipe right on a transaction = Added, left = Personal. When a card's Pending count reaches zero, an "all set" screen marks the moment, then offers Share statement and a nudge for the next cycle. Put these values in Tailwind theme tokens / CSS variables, not scattered hex codes.

## Android gotchas

The app will be installed as an APK (sideloaded), and that changes how SMS permission works — plan for a one-time manual unlock.

- **No Play Store.** Google Play only allows SMS read/receive permissions for default SMS apps and a few approved categories, so this app is for personal sideloading.
- **Restricted settings.** Android 13 introduced restricted settings for sideloaded apps, and Android 15 extended them to the SMS runtime permission. The permission dialog will simply refuse at first. The unlock: Settings → Apps → *the app* → ⋮ menu → **Allow restricted settings** → confirm with PIN or fingerprint → Permissions → SMS → Allow. The onboarding screen should show these steps with a button that opens the app's settings page.
- **Permissions declared:** RECEIVE_SMS, READ_SMS, POST_NOTIFICATIONS (Android 13+), REQUEST_IGNORE_BATTERY_OPTIMIZATIONS.
- **Battery killers.** Samsung's One UI (Galaxy S21 FE) puts little-used apps to sleep. Onboarding asks for the battery-optimisation exemption and points you to Settings → Battery → Background usage limits → Never auto sleeping apps, where the app should be added. The inbox catch-up scan covers anything missed anyway.
- **Keep the signing key.** Updates must be signed with the same keystore; if you lose it, you must uninstall to update, which wipes the local database. Back up the keystore file and password somewhere safe on day one.
- **Play Protect** may warn "unknown app" on install; that is expected for a self-built APK.

## What the original plan was missing

| Gap in the plan | Why it matters | Addition |
| --- | --- | --- |
| Only listening for new SMS | A killed app or a phone that was off misses messages for good. | Inbox catch-up scan + remaining-limit gap check. |
| All-time totals | Your friend pays per statement, not forever. | Totals per billing cycle, computed from the statement day, with a cycle switcher. |
| Full card number stored | Sensitive data with no benefit; the SMS only has the last 4. | Store last 4 only. |
| No backup | An offline database dies with a lost phone or an uninstall. | Weekly automatic JSON + CSV export to a folder you choose (sync it to Google Drive), and a restore option. |
| No app lock | Spending history of three people sits on your phone. | Fingerprint / PIN lock on open. |
| No settlement record | You can't see whether the transfer matched what was owed. | "Settle cycle" per card: amount received + date; the app shows the difference (owed vs paid) and locks the cycle. |
| Shared charges | Sometimes a charge on his card is partly yours (a dinner together). | An owed amount per transaction, defaulting to 100%. |
| Refunds and reversals | A refund should reduce what your friend owes. | Deferred — version 1 handles charges only; a refund can be entered by hand as a negative amount. |
| Fees and taxes | Foreign-transaction fees, FED and late fees appear on the statement, not in SMS. | Manual "fee" transactions on the right card, so the cycle total matches the bill. |
| Friend has no visibility | Disputes happen when only one side sees the list. | "Share statement" sends a card's cycle list as text or an image to WhatsApp. |
| Your own card mixed in | Your own spending shouldn't nag you as Pending. | "Track for Splitwise" off for your card → its charges default to Personal. |

Later, optional: a home-screen widget with the three cycle totals, merchant categories (fuel, food, pharmacy) with a monthly breakdown, and importing the monthly statement PDF to cross-check fees.

## Roadmap

Build in five phases, each usable on its own; phase 3 is the real finish line because it proves a full cycle matches Splitwise. Each gate is a test run on the real phone before moving on.

1. **Foundation** — project setup, SQLite schema, add/edit cards, manual add; Home with three card tiles and totals, Card detail list.
   - *Gate:* three hand-entered cards show correct totals.
2. **SMS capture** — Kotlin plugin: SMS receiver, inbox scan, notification; parser, de-dupe, restricted-settings onboarding.
   - *Gate:* whole inbox imported with zero duplicates; a new SMS appears with the app closed.
3. **Never miss + Splitwise** — gap check, Review inbox, billing cycles; Splitwise status, swipe actions, weekly reminder.
   - *Gate:* one full billing cycle reconciled against Splitwise.
4. **Safety and sharing** — backup and restore, app lock, merchant aliases; settle cycle, share statement to WhatsApp.
5. **Splitwise API (optional, deferred)** — auto-match Pending rows to Splitwise expenses; one-tap create expense with the friend owing his share.

## Decisions

| Topic | Decision |
| --- | --- |
| App name | CardKhata |
| Card holders | Entered in the app per card (holder name + last 4); nothing hard-coded. |
| Statement date | 22nd of each month, so a cycle runs 23rd → 22nd (e.g. 23 Sep – 22 Oct). Kept as a setting in case the bank changes it. Charges in the last day or two before the 22nd may post to the next bill; the app goes by SMS date, so glance at those against the statement. |
| Phone | Samsung Galaxy S21 FE on the latest Android — onboarding covers the restricted-settings unlock and Samsung's sleeping-apps list. |
| Shared charges | Sometimes shared: each transaction has an owed amount, defaulting to the full charge. Set Half or a custom amount for a shared one. Card totals and the Splitwise cross-check use the owed amount. |
| Splitwise API | Skipped for now; manual Splitwise status only. |
| Message types | Charges only; everything else ignored, unreadable charge-like messages go to Review. |
| PKR 8,878 gap | Explained by messages not in the sample — the chain check works as intended. |
