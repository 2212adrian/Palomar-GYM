import { beforeEach, describe, expect, it, vi } from 'vitest';

type TableResolver = () => { data: unknown; error?: null };
const tableQueue: Record<string, TableResolver[]> = {};

function enqueueTableResult(table: string, data: unknown) {
  if (!tableQueue[table]) tableQueue[table] = [];
  tableQueue[table].push(() => ({ data, error: null }));
}

function createBuilder(table: string) {
  const resolver = () => {
    const q = tableQueue[table];
    if (q && q.length > 0) {
      const next = q.shift()!;
      return next();
    }
    return { data: null, error: null };
  };

  const chain: Record<string, unknown> = {
    select: () => chain,
    eq: () => chain,
    neq: () => chain,
    is: () => chain,
    gte: () => chain,
    lte: () => chain,
    or: () => chain,
    order: () => chain,
    limit: () => chain,
    maybeSingle: async () => resolver(),
    then: (
      onFulfilled: (val: unknown) => unknown,
      onRejected?: (reason: unknown) => unknown
    ) => Promise.resolve(resolver()).then(onFulfilled, onRejected),
  };
  return chain;
}

vi.mock('../lib/supabase/client', () => ({
  supabase: {
    from: (table: string) => createBuilder(table),
    storage: {
      from: () => ({
        getPublicUrl: (filePath: string) => ({
          data: { publicUrl: `https://cdn.example.test/${filePath}` },
        }),
      }),
    },
  },
}));

vi.mock('../pages/members/memberService', () => ({
  memberService: {
    getAll: vi.fn(async () => []),
  },
}));

import {
  parseScannedMemberCode,
  resolveAvatarUrl,
  scannerService,
} from '../pages/scanner/scannerService';

describe('parseScannedMemberCode & resolveAvatarUrl', () => {
  it('extracts IDs from JSON QR payloads, URLs, and domain prefixes', () => {
    expect(
      parseScannedMemberCode(JSON.stringify({ memberId: 'MEM-2026-0042' }))
    ).toEqual({
      fullCode: 'MEM-2026-0042',
      memberIdPart: 'MEM-2026-0042',
    });

    expect(
      parseScannedMemberCode('https://gym.example.com/ticket?reg=reg-abc123')
    ).toEqual({
      fullCode: 'reg-abc123',
      memberIdPart: 'REG-ABC123',
    });

    expect(parseScannedMemberCode('REC:REC-20260001')).toEqual({
      fullCode: 'REC:REC-20260001',
      memberIdPart: 'REC-20260001',
    });

    expect(parseScannedMemberCode('MFG-480012345678')).toEqual({
      fullCode: 'MFG-480012345678',
      memberIdPart: '480012345678',
    });

    expect(parseScannedMemberCode('CARD:C-9988')).toEqual({
      fullCode: 'CARD:C-9988',
      memberIdPart: 'C-9988',
    });
  });

  it('resolves relative avatar storage paths cleanly while preserving full URLs', () => {
    expect(resolveAvatarUrl('https://img.example.com/a.jpg')).toBe(
      'https://img.example.com/a.jpg'
    );
    expect(resolveAvatarUrl('member-avatars/photo1.jpg')).toBe(
      'https://cdn.example.test/photo1.jpg'
    );
    expect(resolveAvatarUrl('')).toBeNull();
  });
});

describe('scannerService.processHybridScan critical front-desk paths', () => {
  beforeEach(() => {
    for (const k of Object.keys(tableQueue)) {
      delete tableQueue[k];
    }
  });

  it('returns product match on PR- or numeric barcode fast path', async () => {
    enqueueTableResult('products', {
      id: 'prod-1',
      barcode_id: 'PR-1001',
      manufacturer_barcode: '480012345678',
      product_name: 'Whey Isolate 1kg',
      selling_price: 2450,
      stock_quantity: 12,
      has_stock_limit: true,
      status: 'Active',
      is_hidden: false,
    });

    const result = await scannerService.processHybridScan('PR-1001', 'barcode');
    expect(result.type).toBe('product');
    expect(result.product).toMatchObject({
      id: 'prod-1',
      barcodeId: 'PR-1001',
      productName: 'Whey Isolate 1kg',
      sellingPrice: 2450,
      stockQuantity: 12,
      hasStockLimit: true,
      isHidden: false,
    });
  });

  it('marks subscription receipt as Expires Soon within 7 days and flags duplicate today check-in', async () => {
    const now = Date.now();
    const start = new Date(now - 26 * 86400_000).toISOString();
    const end = new Date(now + 3 * 86400_000).toISOString();

    enqueueTableResult('subscriptions', {
      id: 'sub-1',
      receipt_number: 'REC-1001',
      plan_name: 'Monthly Membership',
      plan_type: 'monthly',
      start_date: start,
      end_date: end,
      status: 'Active',
      members: {
        id: 'm-1',
        member_id: 'MEM-001',
        full_name: 'Juan Dela Cruz',
        phone: '09171234567',
        status: 'Active',
      },
    });
    enqueueTableResult('attendance', [{ check_in_time: new Date().toISOString() }]);

    const result = await scannerService.processHybridScan('REC-1001');
    expect(result.type).toBe('member');
    expect(result.member?.status).toBe('Expires Soon');
    expect(result.member?.alreadyCheckedInToday).toBe(true);
    expect(result.member?.isSpecificReceiptScan).toBe(true);
  });

  it('blocks future-dated or voided subscription receipts accurately', async () => {
    const now = Date.now();
    enqueueTableResult('subscriptions', {
      id: 'sub-future',
      receipt_number: 'REC-FUTURE',
      plan_name: 'Monthly Membership',
      plan_type: 'monthly',
      start_date: new Date(now + 5 * 86400_000).toISOString(),
      end_date: new Date(now + 35 * 86400_000).toISOString(),
      status: 'Active',
      members: {
        id: 'm-2',
        member_id: 'MEM-002',
        full_name: 'Maria Clara',
        status: 'Active',
      },
    });
    enqueueTableResult('attendance', []);

    const futureRes = await scannerService.processHybridScan('REC-FUTURE');
    expect(futureRes.member?.status).toBe('Scheduled');

    enqueueTableResult('subscriptions', {
      id: 'sub-void',
      receipt_number: 'REC-VOID',
      plan_name: 'Yearly Membership',
      plan_type: 'yearly',
      start_date: new Date(now - 5 * 86400_000).toISOString(),
      end_date: new Date(now + 300 * 86400_000).toISOString(),
      status: 'Voided',
      members: {
        id: 'm-2',
        member_id: 'MEM-002',
        full_name: 'Maria Clara',
        status: 'Active',
      },
    });
    enqueueTableResult('attendance', []);

    const voidRes = await scannerService.processHybridScan('REC-VOID');
    expect(voidRes.member?.status).toBe('Voided');
  });

  it('validates same-day vs expired walk-in receipts', async () => {
    enqueueTableResult('subscriptions', null);
    enqueueTableResult('receipts', {
      id: 'REC-TODAY',
      customer_name: 'Walk-In Guest',
      item_description: 'Walk-In Daily Pass',
      created_at: new Date().toISOString(),
      members: null,
    });

    const todayPass = await scannerService.processHybridScan('REC-TODAY');
    expect(todayPass.type).toBe('member');
    expect(todayPass.member?.status).toBe('Active');
    expect(todayPass.member?.receiptType).toBe('walk_in');

    enqueueTableResult('subscriptions', null);
    enqueueTableResult('receipts', {
      id: 'REC-OLD',
      customer_name: 'Old Guest',
      item_description: 'Walk-In Daily Pass',
      created_at: new Date(Date.now() - 3 * 86400_000).toISOString(),
      members: null,
    });

    const oldPass = await scannerService.processHybridScan('REC-OLD');
    expect(oldPass.type).toBe('member');
    expect(oldPass.member?.status).toBe('Expired');
  });

  it('resolves online lobby pre-registration tickets (REG-XXXX)', async () => {
    enqueueTableResult('online_registrations', {
      id: 'REG-ABC99',
      full_name: 'Pedro Penduko',
      phone: '09180001111',
      preferred_plan: 'Monthly Membership',
      status: 'Pending',
    });

    const regResult = await scannerService.processHybridScan('REG-ABC99');
    expect(regResult.type).toBe('registration');
    expect(regResult.registration?.id).toBe('REG-ABC99');
  });

  it('returns unknown when no product, receipt, registration, or member matches', async () => {
    const unknownRes = await scannerService.processHybridScan('NOPE');
    expect(unknownRes).toEqual({
      type: 'unknown',
      rawCode: 'NOPE',
    });
  });
});
