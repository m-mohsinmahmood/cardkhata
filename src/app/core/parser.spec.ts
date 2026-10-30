import { SMS_FIXTURES } from './fixtures';
import { CHARGE_RE, classifySms, isBankMessage, parseCharge, splitLocation } from './parser';
import type { ParsedCharge } from './parser';

// Expected values are read straight off the fixture text in PLAN.md.
const EXPECTED: Partial<ParsedCharge>[] = [
  {
    last4: '7855',
    amountPaisa: 298140,
    txnDate: '2026-10-29',
    merchantRaw: 'SMASH BURGERS FRIES',
    merchantDisplay: 'Smash Burgers Fries',
    city: 'Lahore',
    remainingLimitPaisa: 25059587,
    category: 'food',
  },
  {
    last4: '7855',
    amountPaisa: 760480,
    txnDate: '2026-10-29',
    merchantRaw: 'ARAMCO',
    merchantDisplay: 'Aramco',
    city: 'Lahore',
    remainingLimitPaisa: 25357727,
    category: 'fuel',
  },
  {
    last4: '4894',
    amountPaisa: 1706900,
    txnDate: '2026-10-25',
    merchantRaw: 'PAOLAS COSA NOSTRA',
    merchantDisplay: 'Paolas Cosa Nostra',
    city: 'Lahore',
    remainingLimitPaisa: 27006007,
    category: 'other',
  },
  {
    last4: '9577',
    amountPaisa: 1168300,
    txnDate: '2026-10-25',
    merchantRaw: 'ALPHA TOTAL PARCO',
    merchantDisplay: 'Alpha Total Parco',
    city: 'LHR Cant',
    remainingLimitPaisa: 28712907,
    category: 'fuel',
  },
  {
    last4: '9577',
    amountPaisa: 139142,
    txnDate: '2026-10-25',
    merchantRaw: "HARRY'S OVEN",
    merchantDisplay: "Harry's Oven",
    city: 'Lahore',
    remainingLimitPaisa: 29881207,
    category: 'food',
  },
  {
    last4: '9577',
    amountPaisa: 500000,
    txnDate: '2026-10-25',
    merchantRaw: 'HEALTH ZONE PLUS PHA',
    merchantDisplay: 'Health Zone Plus Pha',
    city: 'Lahore',
    remainingLimitPaisa: 30020349,
    category: 'pharmacy',
  },
];

describe('parser — the six PLAN.md fixtures', () => {
  SMS_FIXTURES.forEach((body, i) => {
    it(`parses fixture ${i + 1} (${EXPECTED[i].merchantRaw}) exactly`, () => {
      const c = parseCharge(body);
      expect(c).not.toBeNull();
      expect(c).toEqual(
        jasmine.objectContaining({
          ...EXPECTED[i],
          currency: 'PKR',
          country: 'PK',
        }),
      );
    });
  });

  it('every location block is the 40-character merchant(23) + city(15) + country(2) layout', () => {
    for (const body of SMS_FIXTURES) {
      const m = CHARGE_RE.exec(body)!;
      expect(m[5].length).toBe(40);
    }
  });

  it('classifies every fixture as a charge', () => {
    for (const body of SMS_FIXTURES) {
      expect(classifySms(body).kind).toBe('charge');
    }
  });
});

describe('location split', () => {
  it('splits on runs of two or more spaces', () => {
    expect(splitLocation('SMASH BURGERS FRIES    LAHORE         PK')).toEqual({
      merchant: 'SMASH BURGERS FRIES',
      city: 'LAHORE',
      country: 'PK',
    });
  });

  it('falls back to fixed widths when a long merchant leaves one space or none', () => {
    // 23-character merchant runs straight into the city.
    expect(splitLocation('HEALTH ZONE PLUS PHARMALAHORE         PK')).toEqual({
      merchant: 'HEALTH ZONE PLUS PHARMA',
      city: 'LAHORE',
      country: 'PK',
    });
    // 22-character merchant leaves a single space.
    expect(splitLocation('HEALTH ZONE PLUS PHARM LAHORE         PK')).toEqual({
      merchant: 'HEALTH ZONE PLUS PHARM',
      city: 'LAHORE',
      country: 'PK',
    });
  });

  it('keeps an unknown layout as the merchant instead of failing', () => {
    expect(splitLocation('AMAZON PK')).toEqual({ merchant: 'AMAZON', city: '', country: 'PK' });
    expect(splitLocation('SOMEWHERE')).toEqual({ merchant: 'SOMEWHERE', city: '', country: '' });
  });
});

describe('classifier', () => {
  it('ignores messages without the bank keyword, whatever the sender', () => {
    expect(classifySms('Your OTP is 1234').kind).toBe('not_bank');
    expect(
      classifySms(
        'HBL Credit Card ending 7855 has been charged for PKR 10.00 on 29-10-2026 at X .Remaining Limit: 1.00',
      ).kind,
    ).toBe('not_bank');
  });

  it('matches the keyword regardless of case and spacing', () => {
    expect(isBankMessage('your bop  credit\ncard ending 7855')).toBeTrue();
  });

  it('accepts "debited" and lower-case currency', () => {
    const r = classifySms(
      'Dear Customer, your BOP Credit Card ending 7855 has been debited for pkr 100.50 on 01-11-2026 at SHOP           KARACHI        PK .Remaining Limit: 1,000.00',
    );
    expect(r.kind).toBe('charge');
    if (r.kind === 'charge') {
      expect(r.charge.currency).toBe('PKR');
      expect(r.charge.amountPaisa).toBe(10050);
      expect(r.charge.city).toBe('Karachi');
    }
  });

  it('keeps a foreign currency on the charge', () => {
    const r = classifySms(
      'Dear Customer, your BOP Credit Card ending 4894  has been charged for USD 19.99  on 02-11-2026  at NETFLIX.COM            LOS GATOS      US .Remaining Limit: 240,000.00',
    );
    expect(r.kind === 'charge' && r.charge.currency).toBe('USD');
    expect(r.kind === 'charge' && r.charge.merchantRaw).toBe('NETFLIX.COM');
  });

  it('ignores refunds and payment confirmations', () => {
    expect(classifySms('Dear Customer, PKR 5,000.00 has been refunded to your BOP Credit Card ending 9577.').kind).toBe(
      'ignored',
    );
    expect(
      classifySms('Dear Customer, payment of PKR 50,000.00 received for your BOP Credit Card ending 9577. Thank you.')
        .kind,
    ).toBe('ignored');
  });

  it('sends an unrecognised charge-like message to Review with the card and amount it could read', () => {
    const r = classifySms(
      'Dear Customer, your BOP Credit Card ending 7855 was used for PKR 1,250.00 at FOODPANDA on 03-11-2026.',
    );
    expect(r).toEqual({ kind: 'review', last4: '7855', currency: 'PKR', amountPaisa: 125000 });
  });

  it('ignores a BOP message that names no card or no amount', () => {
    expect(classifySms('Your BOP Credit Card statement is ready.').kind).toBe('ignored');
  });

  it('rejects an impossible date rather than inventing one', () => {
    expect(
      parseCharge(
        'your BOP Credit Card ending 7855 has been charged for PKR 1.00 on 31-02-2026 at X                      LAHORE         PK .Remaining Limit: 1.00',
      ),
    ).toBeNull();
  });
});
