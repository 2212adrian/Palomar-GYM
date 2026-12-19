import { describe, expect, it } from 'vitest';
import {
  buildRenewalReminderMessage,
  buildSmsHref,
  buildTelHref,
  categorizeRetentionUrgency,
  countPendingFollowUps,
  extractMemberFirstName,
  getLocalDateKey,
  markFollowUpInStore,
  normalizePhilippinePhone,
  removeFollowUpInStore,
  sortRetentionCandidates,
  type FollowUpStore,
  type RetentionMemberCandidate,
} from '../lib/retentionUtils';
import {
  hasMemberFormErrors,
  validateMemberForm,
} from '../lib/memberValidation';
import { calculateToastDuration } from '../lib/smartToast';

const sampleCandidates: RetentionMemberCandidate[] = [
  {
    id: 'm1',
    member_id: 'PG-001',
    full_name: 'SANTOS, ANA L.',
    phone: '09171234567',
    plan_type: 'Monthly Plan',
    end_date: '2026-12-22',
    daysRemaining: 4,
    status: 'Expiring',
  },
  {
    id: 'm2',
    member_id: 'PG-002',
    full_name: 'REYES, MARCO',
    phone: '+639181112233',
    plan_type: 'Monthly Plan',
    end_date: '2026-12-18',
    daysRemaining: 0,
    status: 'Expiring',
  },
  {
    id: 'm3',
    member_id: 'PG-003',
    full_name: 'CRUZ, BEN',
    phone: '639991234567',
    plan_type: 'Weekly Pass',
    end_date: '2026-12-16',
    daysRemaining: -2,
    status: 'Expired',
  },
  {
    id: 'm4',
    member_id: 'PG-004',
    full_name: 'LOPEZ, CARA',
    phone: '09170001111',
    plan_type: 'Monthly Plan',
    end_date: '2026-12-19',
    daysRemaining: 1,
    status: 'Expiring',
  },
];

describe('retentionUtils', () => {
  it('normalizes Philippine phone numbers and rejects placeholders', () => {
    expect(normalizePhilippinePhone('0917 123 4567')).toBe('09171234567');
    expect(normalizePhilippinePhone('+639181112233')).toBe('09181112233');
    expect(normalizePhilippinePhone('639991234567')).toBe('09991234567');
    expect(normalizePhilippinePhone('9171234567')).toBe('09171234567');
    expect(normalizePhilippinePhone('N/A')).toBe('');
    expect(normalizePhilippinePhone('-')).toBe('');
    expect(normalizePhilippinePhone('12345')).toBe('');
  });

  it('builds safe sms: and tel: URIs only when phone is valid', () => {
    expect(buildTelHref('+639181112233')).toBe('tel:09181112233');
    expect(buildTelHref('N/A')).toBeNull();
    expect(buildSmsHref('09171234567', 'Hi Ana!')).toBe(
      'sms:09171234567?body=Hi%20Ana!'
    );
    expect(buildSmsHref('', 'Hi')).toBeNull();
  });

  it('extracts friendly first names from stored name formats', () => {
    expect(extractMemberFirstName('DELA CRUZ, JUAN M.')).toBe('Juan');
    expect(extractMemberFirstName('MARIA CLARA')).toBe('Maria');
    expect(extractMemberFirstName('')).toBe('Member');
  });

  it('tailors renewal reminder copy for friendly, urgent, and winback tones', () => {
    const friendly = buildRenewalReminderMessage(sampleCandidates[0], {
      gymName: 'Palomar Gym',
      tone: 'friendly',
    });
    expect(friendly).toContain('Hi Ana!');
    expect(friendly).toContain('4 days');

    const urgent = buildRenewalReminderMessage(sampleCandidates[1], {
      gymName: 'Palomar Gym',
      tone: 'urgent',
    });
    expect(urgent).toContain('today');

    const winback = buildRenewalReminderMessage(sampleCandidates[2], {
      gymName: 'Palomar Gym',
      tone: 'winback',
    });
    expect(winback).toContain('2 days ago');
    expect(winback).toContain('keep your fitness streak going');
  });

  it('categorizes urgency and prioritizes unreminded urgent members', () => {
    expect(categorizeRetentionUrgency(-2)).toBe('expired_recent');
    expect(categorizeRetentionUrgency(0)).toBe('today');
    expect(categorizeRetentionUrgency(2)).toBe('critical');
    expect(categorizeRetentionUrgency(5)).toBe('upcoming');

    const now = new Date('2026-12-18T09:00:00');
    const todayKey = getLocalDateKey(now);
    let store: FollowUpStore = {};
    store = markFollowUpInStore(store, 'PG-002', 'sms', {
      tone: 'urgent',
      now,
    });

    expect(countPendingFollowUps(sampleCandidates, store, todayKey)).toBe(3);

    const sorted = sortRetentionCandidates(sampleCandidates, store, todayKey);
    expect(sorted.map((m) => m.member_id)).toEqual([
      'PG-004', // critical unreminded
      'PG-003', // recently expired unreminded
      'PG-001', // upcoming unreminded
      'PG-002', // already reminded today sinks to bottom
    ]);

    const undone = removeFollowUpInStore(store, 'PG-002');
    expect(countPendingFollowUps(sampleCandidates, undone, todayKey)).toBe(4);
  });
});

describe('memberValidation', () => {
  it('accepts valid member inputs with optional phone and email', () => {
    const errors = validateMemberForm({
      memberId: 'PG-2026-001',
      fullName: 'DELA CRUZ, JUAN',
      phone: '',
      email: '',
      expiryDate: '2026-12-31',
    });
    expect(hasMemberFormErrors(errors)).toBe(false);
  });

  it('returns inline error for invalid phone length instead of failing silently', () => {
    const errors = validateMemberForm({
      memberId: 'PG-100',
      fullName: 'JUAN CRUZ',
      phone: '09171',
      email: 'juan@example.com',
      expiryDate: '2026-12-31',
    });
    expect(hasMemberFormErrors(errors)).toBe(true);
    expect(errors.phone).toMatch(/10–15 digits/);
  });

  it('flags invalid member id, short name, bad email, and missing expiry date', () => {
    const errors = validateMemberForm({
      memberId: 'A!',
      fullName: 'X',
      phone: '09171234567',
      email: 'not-an-email',
      expiryDate: '',
    });
    expect(errors.memberId).toBeDefined();
    expect(errors.fullName).toBeDefined();
    expect(errors.email).toBeDefined();
    expect(errors.expiryDate).toBeDefined();
    expect(errors.phone).toBeUndefined();
  });
});

describe('calculateToastDuration', () => {
  it('uses 4s minimum + 1s per 10 words and caps at 12s', () => {
    expect(calculateToastDuration('')).toBe(4000);
    expect(calculateToastDuration('Saved')).toBe(5000);
    expect(
      calculateToastDuration('one two three four five six seven eight nine ten')
    ).toBe(5000);
    expect(
      calculateToastDuration(
        'one two three four five six seven eight nine ten eleven'
      )
    ).toBe(6000);
    expect(calculateToastDuration(new Array(150).fill('word').join(' '))).toBe(
      12000
    );
  });
});
