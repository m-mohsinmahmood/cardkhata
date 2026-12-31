# CardKhata v2 — Multi-bank SaaS Plan

13 Nov 2026 · Mohsin · Builds on PLAN.md (v1). Finish v1 phases 1–4 first; v1's design system (colours, fonts, spacing, mockups in design/mockups/) still applies.

## Overview

v2 turns CardKhata from one person's BOP tracker into a multi-user, multi-bank app: every user tracks all their credit and debit cards in one place, grouped by bank, with bill due-date reminders and each statement one tap away.

What v2 adds on top of v1:

- **Any bank, any card type.** HBL, Askari, Meezan, UBL, MCB, Alfalah, BOP and others; credit and debit cards; one user with 6+ cards.
- **Bank tabs.** Tap HBL and see only HBL: its cards, bill, transactions and statements. Same for every other bank.
- **Bills and reminders.** Each credit card stores its statement day and payment due date; the user gets reminders 3 and 2 days before the due date, and on the day.
- **Statements one tap away.** Each card's monthly statement is stored in the app, opened with one tap.
- **Spending categories.** Food, fuel, groceries, health and so on, across all cards.
- **SaaS.** Accounts, cloud sync and backup, a web dashboard for viewing, and subscriptions.

The v1 Splitwise tracking for supplementary cards stays as a feature any user can switch on per card.

**Three hard constraints shape this plan:**

1. **No bank API to pull data from.** The State Bank of Pakistan published its *draft* Open Banking Regulations for public consultation on 30 Oct 2026, with comments due 30 Nov 2026 and only authorised third-party providers in scope (https://www.sbp.org.pk/assets/documents/press-release/PR-30-October-2026.pdf). Until those are final and CardKhata is authorised, data comes from SMS, e-statement PDFs and manual entry.
2. **SMS reading on Play Store needs Google's approval.** Reading SMS is allowed for non-default-SMS apps only under listed exceptions; "SMS-based money management" (apps that track and manage budget) is one, subject to Google Play review and a Permissions Declaration Form (https://support.google.com/googleplay/android-developer/answer/10208820). The same policy forbids sending non-financial or personal SMS off the phone.
3. **Financial data in the cloud.** Pakistan has no personal data protection law in force yet; the bill was still pending as of August 2026. The plan applies strict protections anyway, because users' card spending is sensitive.

## Where the data comes from

Three sources cover everything a bank app shows: SMS for transactions, the e-statement PDF for bills and statements, and manual entry for anything the bank never sends.

| Data | Source | How it gets in |
| --- | --- | --- |
| Transactions (credit and debit) | Bank SMS alerts | Read on the phone as in v1, matched to a card by bank + last 4 digits. |
| Bill amount, minimum due, due date, statement period | Monthly e-statement PDF | User shares the PDF from email or files into CardKhata; the app parses the summary block. Falls back to manual entry. |
| Full statement | Same PDF | Stored encrypted against that card and month; opened with one tap. |
| Card setup, statement day, due date | User | Entered once per card; the due date is updated automatically from each parsed statement. |
| Cash, card charges with no SMS, fees | User | Manual add, as in v1. |

**Per-bank SMS parsers.** Every bank words its alerts differently, so each bank gets a parser *template*: sender IDs, keywords and a regex per message type (credit card charge, debit card purchase, ATM withdrawal). Templates live on the server and download to the app, so a new bank or a changed wording is a server update, not an app release. Only charge and debit messages are parsed in v2, as decided for v1. The v1 BOP regex becomes the first template.

**What needs collecting before building:** real SMS samples and one e-statement PDF from each launch bank, placed in `fixtures/sms/<bank>/` and `fixtures/statements/<bank>/`. Each parser is built and tested against those samples, exactly as the six BOP fixtures were for v1.

**E-statement PDFs.** E-statements are often password-protected PDFs. The app asks for the password when the user imports one, opens it on the phone, and never stores the password unless the user ticks "remember for this card" (then it is kept in the Android Keystore, not on the server).

**Not in v2:** logging into bank websites with the user's credentials (unsafe and against bank terms), and reading the user's mailbox automatically (a later option; it needs Google's restricted-scope security review).

## Banks, cards and categories

The app is organised bank → card → transaction, with a scrollable row of bank tabs at the top of Home: **All · HBL · Askari · Meezan · …**, showing only the banks the user has added.

- **All tab (default).** The next bill due across every card, total spent this month, a list of cards grouped by bank, and recent transactions from all of them.
- **A bank tab (e.g. HBL).** That bank's cards only. For each credit card: current bill, due date, days left, minimum due, available limit. For each debit card: this month's spending and the last known balance if the SMS includes it. Below: that bank's transactions and its statements.
- **Card screen.** Three tabs: **Transactions** (filter by month and category, search), **Bill** (current and past bills, paid or unpaid), **Statements** (one row per month; tap to open the PDF).
- **Categories.** Every transaction gets a category: Food, Groceries, Fuel, Health, Shopping, Bills & utilities, Travel, Cash, Other. A built-in merchant list sets it automatically (Aramco → Fuel); the user can change it once and the app remembers that merchant. An **Insights** tab shows spending by category and by bank for the month.

**Card types.**

| | Credit card | Debit card |
| --- | --- | --- |
| Bill and due date | Yes | No |
| Reminders | Due-date reminders | Optional low-balance alert, only if SMS shows balance |
| Limit or balance | Available limit from SMS | Account balance from SMS, if shown |
| Gap check (v1) | Remaining-limit chain, per card account | Balance chain, only if every SMS shows balance |
| Supplementary cards + Splitwise | Optional per card | Not applicable |

One card account can have several physical cards (a primary and supplementaries, as with the BOP card). They share one limit and one bill, so they sit under one **card account**, each card keeping its own last 4 digits and holder name.

## Bills and due-date reminders

Every credit card gets reminders 3 days and 2 days before its payment due date and on the due date itself, until the user marks that bill paid.

**Two dates per card, not one.** The *statement day* (BOP: the 22nd) closes the billing cycle; the *payment due date* comes some days later and is the date reminders count back from. Card setup asks for both: statement day as a day of the month, and the due date either as a day of the month or as "N days after statement". Each imported statement then overrides the guess with its printed due date.

**Reminder schedule (per card, editable):**

| When | Notification |
| --- | --- |
| Statement day + 1 | "HBL Platinum statement is ready. Import it to see your bill." |
| Due date − 3 days, 10:00 | "HBL Platinum: PKR 42,300 due on Fri 25 Dec (3 days)." |
| Due date − 2 days, 10:00 | Same, "2 days". |
| Due date, 09:00 | "Due today." |
| Due date + 1, if unpaid | "Overdue. Pay now to avoid late fees." |

Each notification has **Mark as paid** and **Open bill** actions. Marking paid (with optional amount and date) stops the remaining reminders for that bill. If the amount isn't known yet, the reminder shows the date only.

**How reminders are delivered.** The phone schedules them as local notifications, so they fire with no internet. They are rescheduled after a reboot, a due-date change, or an import. The server also keeps the schedule, so the web dashboard shows upcoming bills, and an optional email reminder can go out the day before. Times are in the user's time zone (Asia/Karachi by default). Handle month-end correctly (due day 31 in a 30-day month → last day of month).

**Home shows the next bill first.** A "Due soon" strip lists every unpaid bill in due-date order with a days-left badge: amber at 3 days or fewer, red when overdue.

## Statements one tap away

Each card's Statements tab lists one row per month; tapping a row opens that month's PDF inside the app, so the user never has to open the bank's own app for it.

**Import flow (about 10 seconds):**

1. The statement-ready reminder fires, or the user opens the bank's email.
2. In the email app: tap the PDF → Share → **CardKhata**. (Or: Card → Statements → Import PDF.)
3. If the PDF is password-protected, CardKhata asks for the password once (or uses the remembered one).
4. The bank's statement parser reads the summary: statement date, due date, total due, minimum due, credit limit, available limit, and the list of transactions.
5. The user sees a confirmation card ("HBL Platinum · Nov 2026 · PKR 42,300 due Fri 25 Dec") and taps **Save**.

**What a saved statement unlocks:**

- The bill amount and real due date, which drive the reminders.
- **Statement reconciliation.** Each statement line is matched to an SMS transaction by amount and date (±2 days). Lines with no SMS (fees, taxes, charges the bank never texted) are added as transactions marked "from statement". SMS charges missing from the statement are flagged as possibly posting next month.
- Search across statements, and a CSV export per card per month.

**Storage.** The PDF is stored encrypted, decrypted only for viewing. Statement parsers are server-side templates per bank, like the SMS parsers. If a parser fails, the PDF is still saved and the user enters the bill amount and due date by hand.

## SaaS architecture

The phone stays offline-first, as in v1; the cloud adds accounts, sync, statement parsing and a web view. Raw SMS stays on the phone; only parsed data syncs.

```
Sources              Phone (Ionic app)                 Cloud (Supabase)
-------              -----------------                 ----------------
Bank SMS  ────────>  SMS reader + parsers  <─────────  Parser templates (per bank, no app release)
                     (raw SMS stays on phone)
                            │
                            v
You (manual) ──────> Encrypted SQLite  <──── sync ───> Sync API + sign-in (OTP / Google)
                     (offline, sync queue)                     │
                            │                                  v
                            v                          Postgres (row-level security per user)
                     Bill reminders                            ^
                     (local notifications)                     │
E-statement PDF ───> Statement import  ──────────────> Statement parser (reconcile; encrypted PDFs)
                     (share PDF, password)
                                                       Web dashboard <──> Cloud
                                                       (view, upload statements)
```

| Layer | Choice |
| --- | --- |
| App | Ionic Angular + Tailwind + Capacitor 8, as in v1; the same codebase builds the web dashboard. |
| Local data | @capacitor-community/sqlite with encryption on, plus the v1 Kotlin SMS plugin. |
| Backend | Supabase: Postgres with row-level security, auth (email / phone OTP, Google), storage for PDFs, edge functions for statement parsing, reconciliation and email reminders. |
| PDF parsing | Server-side edge function per bank template; text-based PDFs only in v2 (no OCR). |
| Notifications | @capacitor/local-notifications on the phone; optional email from the server. |

## Data model changes from v1

The same tables exist on the phone (SQLite) and the server (Postgres); every user-owned row carries `user_id`, a client-generated UUID, `updated_at` and `deleted_at` so it can sync.

| Table | New or changed | Key fields |
| --- | --- | --- |
| `users` | New | id, email or phone, name, time_zone, plan, created_at |
| `banks` | New, global catalogue | id, name ("HBL"), short_name, sms_sender_ids, brand_colour, logo |
| `parser_templates` | New, global | bank_id, kind (sms / statement), message_type, version, rules (JSON: keywords + regex + field map), active |
| `card_accounts` | New (replaces the single shared limit) | bank_id, type (credit / debit), nickname, credit_limit, statement_day, due_day or due_offset_days, reminder_offsets (default [3, 2, 0]), splitwise_tracking |
| `cards` | Changed | card_account_id, last4, holder_name, is_primary, colour. Matching key is bank + last4. |
| `transactions` | Changed | + card_account_id, category_id, source (sms / statement / manual), statement_line_id, direction (debit / credit). v1 fields kept (amount_paisa, owed_paisa, merchant, splitwise_status…). |
| `categories` | New | system list + user-created; name, icon, colour |
| `merchant_rules` | Replaces merchant_aliases | user_id (null = global), merchant_raw, display_name, category_id |
| `bills` | New | card_account_id, statement_id, period_start, period_end, statement_date, due_date, total_due_paisa, min_due_paisa, status (unpaid / partly paid / paid), paid_paisa, paid_at |
| `statements` | New | card_account_id, month, file_key (encrypted object storage), sha256, parser_version, parsed_summary (JSON) |
| `statement_lines` | New | statement_id, date, description, amount_paisa, matched_transaction_id |
| `reminders` | New | bill_id, fire_at, kind, status (scheduled / sent / cancelled) |
| `gaps` | Changed | scoped to card_account_id (each card account has its own limit chain) |
| `devices` | New | user_id, platform, push_token, last_seen |
| `subscriptions` | New | user_id, plan, store, status, renews_at |

**Raw SMS stays on the phone.** `raw_sms` remains a device-only table; only parsed fields and a hash go to the server. This keeps message text off the cloud and fits Google's rule against moving non-financial SMS off the device.

**Sync rules.** The phone works fully offline and keeps a queue of changes. On connect it pushes the queue, then pulls rows changed since its last sync. Conflicts: last write wins per row, except bill status, where "paid" always wins. Totals are always computed, never stored. Money stays integer paisa everywhere.

**Migrating v1 data.** On first sign-in, an existing v1 install becomes one user with one BOP credit card account holding the three cards (7855, 4894, 9577), and all past transactions, Splitwise statuses and owed amounts carry over.

## Security, privacy and Play Store

Other people's card data will sit on the server, so v2 collects the minimum, encrypts everything, and lets each user see only their own rows.

**Security baseline:**

- **Never stored:** full card numbers, CVV, expiry, bank login credentials, OTPs. The SMS filter drops OTP and login messages before parsing.
- **Isolation:** every table is filtered by `user_id` at the database level (row-level security), not only in app code; an automated test proves user A can't read user B's rows.
- **Encryption:** TLS in transit; database and file storage encrypted at rest; statement PDFs encrypted per user; the local SQLite database encrypted on the phone.
- **Sign-in:** email or phone OTP, optional Google sign-in; fingerprint / PIN app lock as in v1; sessions revocable from Settings.
- **User control:** export all my data (JSON + CSV + PDFs) and delete my account, which erases server data within 30 days.
- **Logging:** no transaction amounts, merchants or SMS text in logs or crash reports.
- **Secrets:** no API keys or service-role keys in the app bundle or in git; use environment variables.

**Privacy.** Write a plain-language privacy policy: what is collected, why, where it is stored, retention, and deletion. Re-check Pakistan's data protection law before launch.

**Google Play.** Publishing to other users means the Play Store:

1. Declare READ_SMS and RECEIVE_SMS under the **SMS-based money management** exception in the Permissions Declaration Form; Google reviews it and may refuse.
2. SMS must be the core feature, shown clearly in onboarding with a prominent disclosure before the permission prompt.
3. Only bank financial messages may leave the phone, and only as parsed fields.
4. Have a **no-SMS fallback** ready in case approval is refused: statement import + manual entry + bill reminders still work, and an SMS-enabled build can stay available as a direct download. Build the app so SMS is a feature flag.

**Payments.** Subscriptions sold inside the Android app go through Google Play Billing (confirm Google's current payments policy for Pakistan before launch); the web dashboard can use a local payment gateway.

## Screens

v2 keeps the v1 visual design system (colours, fonts, 8-point spacing, 384×832 base) and changes the navigation to **Home · Bills · + · Insights · Settings**.

| Screen | What it shows | Key actions |
| --- | --- | --- |
| **Onboarding** | Sign in; why SMS access is needed (prominent disclosure); pick your banks; add cards; import the last statement per card (optional). | Grant SMS, skip SMS (manual mode), add card |
| **Home** | Bank tabs (All · HBL · Askari · …). "Due soon" strip. Cards for the selected tab with bill or spend. Recent transactions. | Switch bank, open card, open bill |
| **Bank** (a tab) | That bank's cards, current bills, transactions, statements. | Open card, import statement |
| **Card** | Header with limit/balance and current bill. Tabs: Transactions · Bill · Statements. Supplementary cards and Splitwise status if switched on. | Filter by month or category, mark paid, open statement |
| **Bills** | Every unpaid and recent bill across all cards, sorted by due date, with a monthly total. | Mark paid, open statement, snooze reminder |
| **Statement viewer** | The PDF, with a summary header (period, total due, due date) and a list of statement lines matched to transactions. | Share, download, re-parse |
| **Insights** | This month's spending by category and by bank; month-over-month change; top merchants. | Change month, tap a category for its transactions |
| **Add card** | Bank picker (logo grid), type (credit / debit), nickname, last 4, holder name, statement day, due date, reminder days, supplementary cards, Splitwise toggle. | Save |
| **Review** | v1's gaps and unreadable messages, now per bank. | Resolve, assign, dismiss |
| **Settings** | Account, plan, reminders, app lock, data export, delete account, permissions health check. | |

**Web dashboard (read-mostly).** Same Home, Bank, Card, Bills, Statements and Insights views in a browser, for reviewing on a laptop. It can't read SMS; it shows what the phone synced, plus statement upload and manual entry.

## Roadmap

Six phases, each usable on its own, built after v1 phases 1–4 are finished. Each ends with a gate that must pass before the next phase starts.

1. **Accounts and sync** — Supabase, sign-in, row-level security, banks and card accounts; v2 data model, migrate v1 data, offline sync queue.
   - *Gate:* two test users can't see each other's data (automated test); v1 data migrates intact; offline edits sync after reconnect.
2. **Multi-bank SMS** — server parser templates, launch-bank parsers, debit cards; Home bank tabs, per-card-account gap check and Review.
   - *Gate:* every collected SMS sample in `fixtures/sms/` parses correctly; each bank tab shows the right totals; the six v1 BOP fixtures still pass.
3. **Bills and reminders** — statement day and due date per card, bills, Bills screen; reminders 3 and 2 days before and on the day; mark as paid.
   - *Gate:* with the clock moved forward in tests, reminders fire at the right times and stop once a bill is marked paid; month-end due dates handled.
4. **Statements** — PDF import with password, per-bank statement parsers, viewer; reconcile statement lines with SMS; add fees from statement.
   - *Gate:* one real statement per bank in `fixtures/statements/` gives the right total, minimum due and due date.
5. **Insights and web** — spending categories, Insights tab, CSV export; web dashboard from the same codebase.
   - *Gate:* web and phone show identical totals for the same user.
6. **SaaS launch** — subscriptions, privacy policy, export and delete account; Play Store SMS declaration, closed testing.
   - *Gate:* Play Store approval (or the no-SMS fallback build), closed testing with real users.

Phases 2, 3 and 4 depend on samples from Mohsin (see Decisions). If a bank's samples are missing, build the template engine and leave that bank's template as a clearly marked TODO; don't invent message formats.

## Decisions

| Decision | Default if not answered | Needed by |
| --- | --- | --- |
| Backend | Supabase: Postgres + row-level security, auth, file storage, edge functions. | Phase 1 |
| Web dashboard | Same Ionic Angular codebase built for the web. | Phase 5 |
| Launch banks | **Mohsin**: the banks of his own 6 cards (BOP, HBL, Askari + others). | Phase 2 |
| SMS samples | **Mohsin**: 3–5 real alerts per bank per message type (charge, debit purchase, ATM), formats intact. | Phase 2 |
| Statement samples | **Mohsin**: one e-statement PDF per bank; values may be redacted, layout intact. | Phase 4 |
| Due date per card | **Mohsin**: statement day and payment due day for each credit card. | Phase 3 |
| Reminder times | 3 and 2 days before at 10:00, due day at 09:00, overdue next day. | Phase 3 |
| Pricing | Free while in testing; decide the free / paid split before Play Store launch. | Phase 6 |
| Play Store account | Check Google Play's developer and financial-app requirements before the SMS declaration. | Phase 6 |
| Data hosting | The managed Postgres region closest to Pakistan offered by the provider. | Phase 1 |
