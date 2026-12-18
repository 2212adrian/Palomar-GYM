// src/utils/posCalculations.ts

export type PaymentGateway = 'Cash' | 'GCash';

export interface PricedCartItem {
  unitPrice: number;
  quantity: number;
}

export interface CartTotals {
  subtotal: number;
  gcashFee: number;
  totalPayable: number;
  totalUnits: number;
}

export interface CashSettlementResult {
  receivedAmount: number;
  changeDue: number;
  shortfall: number;
  isSufficient: boolean;
}

const STANDARD_PHP_TENDERS = [
  20, 50, 100, 200, 500, 1000, 1500, 2000, 3000, 5000,
];

const roundCurrency = (value: number): number =>
  Math.round((Number.isFinite(value) ? value : 0) * 100) / 100;

export function calculateCartTotals(
  items: PricedCartItem[],
  paymentMethod: PaymentGateway,
  gcashFeeRate: number
): CartTotals {
  let subtotal = 0;
  let totalUnits = 0;

  for (const item of items) {
    const qty = Math.max(0, Number(item.quantity) || 0);
    const price = Math.max(0, Number(item.unitPrice) || 0);
    subtotal += qty * price;
    totalUnits += qty;
  }

  subtotal = roundCurrency(subtotal);
  const gcashFee =
    subtotal > 0 && paymentMethod === 'GCash'
      ? Math.max(0, roundCurrency(Number(gcashFeeRate) || 0))
      : 0;
  const totalPayable = roundCurrency(subtotal + gcashFee);

  return {
    subtotal,
    gcashFee,
    totalPayable,
    totalUnits,
  };
}

export function calculateCashSettlement(
  amountReceived: string | number,
  totalPayable: number
): CashSettlementResult {
  const safeTotal = Math.max(0, roundCurrency(Number(totalPayable) || 0));
  const parsed =
    typeof amountReceived === 'number'
      ? amountReceived
      : Number.parseFloat(String(amountReceived || '').trim());
  const receivedAmount =
    Number.isFinite(parsed) && parsed > 0 ? roundCurrency(parsed) : 0;

  const diff = roundCurrency(receivedAmount - safeTotal);
  const isSufficient = receivedAmount >= safeTotal && safeTotal >= 0;

  return {
    receivedAmount,
    changeDue: diff > 0 ? diff : 0,
    shortfall: diff < 0 ? Math.abs(diff) : 0,
    isSufficient,
  };
}

export function getQuickCashDenominations(
  totalPayable: number,
  limit = 4
): number[] {
  const safeTotal = Math.max(0, roundCurrency(Number(totalPayable) || 0));
  if (safeTotal <= 0) return [];

  const candidates = new Set<number>();

  for (const bill of STANDARD_PHP_TENDERS) {
    if (bill > safeTotal) {
      candidates.add(bill);
    }
  }

  if (candidates.size < limit) {
    const nextFiveHundred = Math.ceil((safeTotal + 1) / 500) * 500;
    const nextThousand = Math.ceil((safeTotal + 1) / 1000) * 1000;
    if (nextFiveHundred > safeTotal) candidates.add(nextFiveHundred);
    if (nextThousand > safeTotal) candidates.add(nextThousand);
  }

  return Array.from(candidates)
    .sort((a, b) => a - b)
    .slice(0, limit);
}

export function isValidGcashReference(ref: string): boolean {
  return /^\d{13}$/.test(String(ref || '').trim());
}

export function sanitizeGcashReferenceInput(raw: string): string {
  return String(raw || '')
    .replace(/\D/g, '')
    .slice(0, 13);
}

export function calculateMemberEntryFee(
  membershipPlan: string,
  yearlyMemberFee: number,
  paymentMethod: PaymentGateway,
  gcashFeeRate: number
): { baseFee: number; gcashFee: number; totalEntryFee: number } {
  const isYearly = String(membershipPlan || '')
    .toLowerCase()
    .includes('year');
  const baseFee = isYearly
    ? Math.max(0, roundCurrency(Number(yearlyMemberFee) || 0))
    : 0;
  const gcashFee =
    baseFee > 0 && paymentMethod === 'GCash'
      ? Math.max(0, roundCurrency(Number(gcashFeeRate) || 0))
      : 0;

  return {
    baseFee,
    gcashFee,
    totalEntryFee: roundCurrency(baseFee + gcashFee),
  };
}

export function evaluateCartStockDelta(
  hasStockLimit: boolean,
  stockQuantity: number,
  currentQty: number,
  delta: number
): {
  allowed: boolean;
  nextQty: number;
  shouldRemove: boolean;
  maxAvailable: number;
} {
  const safeCurrent = Math.max(0, Math.floor(Number(currentQty) || 0));
  const nextQty = safeCurrent + Math.trunc(Number(delta) || 0);
  const maxAvailable = Math.max(0, Math.floor(Number(stockQuantity) || 0));

  if (nextQty <= 0) {
    return {
      allowed: true,
      nextQty: 0,
      shouldRemove: true,
      maxAvailable,
    };
  }

  if (hasStockLimit && nextQty > maxAvailable) {
    return {
      allowed: false,
      nextQty: safeCurrent,
      shouldRemove: false,
      maxAvailable,
    };
  }

  return {
    allowed: true,
    nextQty,
    shouldRemove: false,
    maxAvailable,
  };
}

export function shouldShowQuickRenew(status?: string | null): boolean {
  const normalized = String(status || '').trim().toLowerCase();
  return (
    normalized === 'expired' ||
    normalized === 'expires soon' ||
    normalized === 'voided' ||
    normalized === 'no subscription' ||
    normalized === 'no active plan'
  );
}
