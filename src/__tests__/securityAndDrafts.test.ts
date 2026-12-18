import { beforeEach, describe, expect, it } from 'vitest';
import {
  escapeHtml,
  sanitizeCsvCell,
  sanitizeFilterValue,
} from '../lib/securityUtils';
import { useModalDraftStore } from '../stores/useModalDraftStore';
import {
  createZipBlob,
  sanitizeArchiveEntryName,
} from '../lib/zipArchive';

describe('securityUtils sanitization and escaping', () => {
  it('escapes HTML special characters safely', () => {
    expect(escapeHtml(`<script>alert("x&y'z")</script>`)).toBe(
      '&lt;script&gt;alert(&quot;x&amp;y&#39;z&quot;)&lt;/script&gt;'
    );
    expect(escapeHtml(null)).toBe('');
  });

  it('strips PostgREST filter injection characters from dynamic scanner filters', () => {
    expect(sanitizeFilterValue(`REC-1001,id.neq.0(test)*"'\\`)).toBe(
      'REC-1001 id.neq.0 test'
    );
    expect(sanitizeFilterValue(undefined)).toBe('');
  });

  it('neutralizes CSV spreadsheet formula triggers and quotes values', () => {
    expect(sanitizeCsvCell('=SUM(A1:A2)')).toBe(`"'=SUM(A1:A2)"`);
    expect(sanitizeCsvCell('  +cmd|calc')).toBe(`"'  +cmd|calc"`);
    expect(sanitizeCsvCell('He said "Hi"')).toBe(`"He said ""Hi"""`);
    expect(sanitizeCsvCell(null)).toBe('""');
  });
});

describe('useModalDraftStore route-scoped draft persistence', () => {
  beforeEach(() => {
    useModalDraftStore.getState().clearAllDrafts();
  });

  it('stores, reads, and normalizes route drafts ignoring query params', () => {
    const store = useModalDraftStore.getState();
    store.setDraft('/sales?tab=pos', 'sales-dialog', { total: 250 });

    expect(store.getDraft<{ total: number }>('/sales', 'sales-dialog')).toEqual({
      total: 250,
    });
  });

  it('clears inactive route drafts while preserving the active route bucket', () => {
    const store = useModalDraftStore.getState();
    store.setDraft('/sales', 'sales-dialog', { item: 'Water' });
    store.setDraft('/logbook', 'attendance-dialog', { guest: 'Alex' });

    store.clearRouteDraftsExcept('/logbook');

    expect(store.getDraft('/sales', 'sales-dialog')).toBeUndefined();
    expect(store.getDraft('/logbook', 'attendance-dialog')).toEqual({
      guest: 'Alex',
    });

    store.clearDraft('/logbook', 'attendance-dialog');
    expect(store.getDraft('/logbook', 'attendance-dialog')).toBeUndefined();
  });
});

describe('zipArchive pure ZIP builder & filename sanitizer', () => {
  it('sanitizes archive entry names safely', () => {
    expect(sanitizeArchiveEntryName('Juan Dela Cruz / #1!')).toBe(
      'Juan_Dela_Cruz_1'
    );
    expect(sanitizeArchiveEntryName('   ', 'fallback_card')).toBe(
      'fallback_card'
    );
  });

  it('builds a valid PKZip blob with local headers, deduplicated names, and EOCD signature', async () => {
    const payloadA = new TextEncoder().encode('FAKE_JPEG_A');
    const payloadB = new TextEncoder().encode('FAKE_JPEG_B');

    const blob = createZipBlob([
      { name: '/card.jpg', data: payloadA },
      { name: 'card.jpg', data: payloadB },
    ]);

    expect(blob.type).toBe('application/zip');
    const bytes = new Uint8Array(await blob.arrayBuffer());

    // Local header PK\x03\x04
    expect(bytes[0]).toBe(0x50);
    expect(bytes[1]).toBe(0x4b);
    expect(bytes[2]).toBe(0x03);
    expect(bytes[3]).toBe(0x04);

    // EOCD signature PK\x05\x06 near end (last 22 bytes)
    const eocdOffset = bytes.length - 22;
    expect(bytes[eocdOffset]).toBe(0x50);
    expect(bytes[eocdOffset + 1]).toBe(0x4b);
    expect(bytes[eocdOffset + 2]).toBe(0x05);
    expect(bytes[eocdOffset + 3]).toBe(0x06);

    const decoded = new TextDecoder().decode(bytes);
    expect(decoded).toContain('card.jpg');
    expect(decoded).toContain('card_2.jpg');
  });
});
