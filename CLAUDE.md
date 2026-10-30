# CardKhata — instructions for Claude Code

CardKhata is a personal Android app (Ionic Angular + Tailwind + Capacitor 8, offline SQLite) that reads BOP credit-card SMS, files each charge under the right card, and tracks whether it has been added to Splitwise.

- **PLAN.md** is the source of truth for features, data model, parser, Android setup and the build roadmap. Read it before starting any phase.
- **design/mockups/** holds the approved UI as plain HTML (open `index.html` to see all seven screens). Match their layout, colours, fonts, spacing and copy exactly. The "UI design system" section of PLAN.md lists the tokens; put them in the Tailwind theme / CSS variables rather than hard-coding hex values.
- Mockup screens are 384×832 (Samsung Galaxy S21 FE). Card names ("Card 7855") and the Pending/Added statuses in the mockups are sample data, not fixed values.
- Build one roadmap phase at a time and stop at each phase's gate so it can be tested on the phone.
- Money is stored as integer paisa. Never use floating point for amounts.
