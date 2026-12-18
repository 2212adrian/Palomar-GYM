import { describe, expect, it } from 'vitest';
import {
  calculateCartTotals,
  calculateCashSettlement,
  calculateMemberEntryFee,
  evaluateCartStockDelta,
  getQuickCashDenominations,
  isValidGcashReference,
  sanitizeGcashReferenceInput,
  shouldShowQuickRenew,
} from '../utils/posCalculations';

describe('posCalculations front-desk workflow helpers', () => {
  it('computes cart subtotal, GCash convenience fee, total payable, and unit counts', () => {
    const items = [
      { unitPrice: 85.5, quantity: 2 },
      { unitPrice: 40, quantity: 1 },
    ];

    const cashTotals = calculateCartTotals(items, 'Cash', 10);
    expect(cashTotals).toEqual({
      subtotal: 211,
      gcashFee: 0,
      totalPayable: 211,
      totalUnits: 3,
    });

    const gcashTotals = calculateCartTotals(items, 'GCash', 10);
    expect(gcashTotals).toEqual({
      subtotal: 211,
      gcashFee: 10,
      totalPayable: 221,
      totalUnits: 3,
    });

    const emptyGcash = calculateCartTotals([], 'GCash', 10);
    expect(emptyGcash).toEqual({
      subtotal: 0,
      gcashFee: 0,
      totalPayable: 0,
      totalUnits: 0,
    });
  });

  it('computes cash settlement change due and shortfall accurately', () => {
    expect(calculateCashSettlement('500', 375.25)).toEqual({
      receivedAmount: 500,
      changeDue: 124.75,
      shortfall: 0,
      isSufficient: true,
    });

    expect(calculateCashSettlement('100', 150)).toEqual({
      receivedAmount: 100,
      changeDue: 0,
      shortfall: 50,
      isSufficient: false,
    });

    expect(calculateCashSettlement('', 100)).toEqual({
      receivedAmount: 0,
      changeDue: 0,
      shortfall: 100,
      isSufficient: false,
    });
  });

  it('generates sorted PHP quick-cash denominations above total payable', () => {
    expect(getQuickCashDenominations(120)).toEqual([200, 500, 1000, 1500]);
    expect(getQuickCashDenominations(1000)).toEqual([1500, 2000, 3000, 5000]);
    expect(getQuickCashDenominations(0)).toEqual([]);
    expect(getQuickCashDenominations(5200)).toEqual([5500, 6000]);
  });

  it('validates and sanitizes 13-digit GCash reference inputs', () => {
    expect(sanitizeGcashReferenceInput('1234-5678-90123-99')).toBe('1234567890123');
    expect(isValidGcashReference('1234567890123')).toBe(true);
    expect(isValidGcashReference('123456789012')).toBe(false);
    expect(isValidGcashReference('123456789012a')).toBe(false);
  });

  it('calculates member entry fees only for Yearly plans and applies GCash fee when applicable', () => {
    expect(calculateMemberEntryFee('Monthly Membership', 50, 'GCash', 10)).toEqual({
      baseFee: 0,
      gcashFee: 0,
      totalEntryFee: 0,
    });

    expect(calculateMemberEntryFee('Yearly Membership', 50, 'Cash', 10)).toEqual({
      baseFee: 50,
      gcashFee: 0,
      totalEntryFee: 50,
    });

    expect(calculateMemberEntryFee('Yearly Membership', 50, 'GCash', 10)).toEqual({
      baseFee: 50,
      gcashFee: 10,
      totalEntryFee: 60,
    });
  });

  it('enforces stock boundaries and removal on cart quantity changes', () => {
    expect(evaluateCartStockDelta(true, 3, 2, 1)).toEqual({
      allowed: true,
      nextQty: 3,
      shouldRemove: false,
      maxAvailable: 3,
    });

    expect(evaluateCartStockDelta(true, 3, 3, 1)).toEqual({
      allowed: false,
      nextQty: 3,
      shouldRemove: false,
      maxAvailable: 3,
    });

    expect(evaluateCartStockDelta(false, 0, 5, 1)).toEqual({
      allowed: true,
      nextQty: 6,
      shouldRemove: false,
      maxAvailable: 0,
    });

    expect(evaluateCartStockDelta(true, 3, 1, -1)).toEqual({
      allowed: true,
      nextQty: 0,
      shouldRemove: true,
      maxAvailable: 3,
    });
  });

  it('identifies statuses eligible for quick plan renewal CTA', () => {
    expect(shouldShowQuickRenew('Expired')).toBe(true);
    expect(shouldShowQuickRenew('Expires Soon')).toBe(true);
    expect(shouldShowQuickRenew('Voided')).toBe(true);
    expect(shouldShowQuickRenew('No Subscription')).toBe(true);
    expect(shouldShowQuickRenew('Active')).toBe(false);
    expect(shouldShowQuickRenew('Scheduled')).toBe(false);
    expect(shouldShowQuickRenew('Suspended')).toBe(false);
  });
});
