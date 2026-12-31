# Fixtures

Real bank samples used to build and test the parsers.

```
fixtures/
  sms/<bank>/         SMS text, one message per .txt file
  statements/<bank>/  e-statement PDFs
```

**Real samples stay on this machine.** Everything in this folder is gitignored except this README and files whose name contains `.redacted.` (e.g. `charge-01.redacted.txt`). Commit only redacted copies: replace the card ending, merchant, amounts and limits with fake values that keep the same format and spacing.
