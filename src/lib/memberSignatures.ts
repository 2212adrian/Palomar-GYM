import { supabase } from './supabase/client';
import { sanitizeFilterValue } from './securityUtils';

export const MEMBER_SIGNATURES_CACHE_KEY = 'palomar_member_signatures_cache_v1';

export interface MemberSignatureData {
  applicant: string | null;
  parent: string | null;
  parent_name?: string | null;
  parent_relationship?: string | null;
  parent_phone?: string | null;
  parent_email?: string | null;
  consent_date?: string | null;
}

interface SignatureDbRow {
  applicant_signature?: string | null;
  parent_signature?: string | null;
  parent_name?: string | null;
  parent_relationship?: string | null;
  parent_phone?: string | null;
  parent_email?: string | null;
  consent_date?: string | null;
}

export interface MemberSignatureLookupInput {
  id?: string | null;
  member_id?: string | null;
  full_name?: string | null;
  phone?: string | null;
  applicant_signature?: string | null;
  parent_signature?: string | null;
  parent_name?: string | null;
  parent_relationship?: string | null;
  parent_phone?: string | null;
  parent_email?: string | null;
  consent_date?: string | null;
}

export interface FetchMemberSignaturesResult {
  data: MemberSignatureData;
  foundAny: boolean;
  error: string | null;
}

const SIGNATURE_SELECT_COLUMNS =
  'applicant_signature, parent_signature, parent_name, parent_relationship, parent_phone, parent_email, consent_date';

function normalizeCacheKeys(keys: Array<string | null | undefined>): string[] {
  const unique = new Set<string>();
  for (const raw of keys) {
    const k = typeof raw === 'string' ? raw.trim() : '';
    if (!k) continue;
    unique.add(k);
    unique.add(k.toLowerCase());
  }
  return Array.from(unique);
}

export function readCachedMemberSignatures(
  keys: Array<string | null | undefined>
): { applicant: string | null; parent: string | null } | null {
  try {
    if (typeof localStorage === 'undefined') return null;
    const raw = localStorage.getItem(MEMBER_SIGNATURES_CACHE_KEY);
    if (!raw) return null;
    const cache = JSON.parse(raw);
    if (!cache || typeof cache !== 'object') return null;

    let bestEmptyMatch: { applicant: string | null; parent: string | null } | null = null;
    for (const key of normalizeCacheKeys(keys)) {
      const entry = cache[key];
      if (!entry || typeof entry !== 'object') continue;
      const applicant = entry.applicant ?? null;
      const parent = entry.parent ?? null;
      if (applicant || parent) {
        return { applicant, parent };
      }
      bestEmptyMatch = { applicant: null, parent: null };
    }
    return bestEmptyMatch;
  } catch {
    return null;
  }
}

export function writeCachedMemberSignatures(
  keys: Array<string | null | undefined>,
  applicant: string | null,
  parent: string | null
): void {
  if (!applicant && !parent) return;
  try {
    if (typeof localStorage === 'undefined') return;
    const raw = localStorage.getItem(MEMBER_SIGNATURES_CACHE_KEY);
    const cache = raw ? JSON.parse(raw) : {};
    const cachedAt = new Date().toISOString();
    for (const key of normalizeCacheKeys(keys)) {
      cache[key] = {
        applicant,
        parent,
        cached_at: cachedAt,
      };
    }
    localStorage.setItem(MEMBER_SIGNATURES_CACHE_KEY, JSON.stringify(cache));
  } catch (err) {
    console.warn('Failed to cache member signatures:', err);
  }
}

/**
 * Shared loader used identically by Member Profile and Intake Wizard (Customer Details).
 * Uses the proven minimal signature column set, safely falls back across id / member_id
 * queries and online_registrations (by phone, then full_name), and caches hits locally.
 */
export async function fetchMemberSignaturesFromSources(
  member: MemberSignatureLookupInput,
  options: {
    backfillMemberRow?: boolean;
  } = {}
): Promise<FetchMemberSignaturesResult> {
  const cached = readCachedMemberSignatures([member.member_id, member.id]);

  let applicant = member.applicant_signature || cached?.applicant || null;
  let parent = member.parent_signature || cached?.parent || null;
  let parentName = member.parent_name || null;
  let parentRelationship = member.parent_relationship || null;
  let parentPhone = member.parent_phone || null;
  let parentEmail = member.parent_email || null;
  let consentDate = member.consent_date || null;

  let lastError: string | null = null;
  let memberRowData: SignatureDbRow | null = null;

  const safeId = sanitizeFilterValue(member.id || '');
  const safeMemberId = sanitizeFilterValue(member.member_id || '');

  try {
    // Primary query matching the proven minimal columns from Member Profile
    const orParts = [
      safeId && `id.eq.${safeId}`,
      safeMemberId && `member_id.eq.${safeMemberId}`,
    ].filter(Boolean);

    if (orParts.length > 0) {
      const { data, error } = await supabase
        .from('members')
        .select(SIGNATURE_SELECT_COLUMNS)
        .or(orParts.join(','))
        .maybeSingle();

      if (!error && data) {
        memberRowData = data;
      } else {
        if (error) {
          lastError = error.message;
        }
        // Fallback: individual exact lookups in case .or() failed on UUID casting
        if (safeMemberId) {
          const byMemberCode = await supabase
            .from('members')
            .select(SIGNATURE_SELECT_COLUMNS)
            .eq('member_id', safeMemberId)
            .maybeSingle();
          if (!byMemberCode.error && byMemberCode.data) {
            memberRowData = byMemberCode.data;
            lastError = null;
          }
        }
        if (!memberRowData && safeId) {
          const byId = await supabase
            .from('members')
            .select(SIGNATURE_SELECT_COLUMNS)
            .eq('id', safeId)
            .maybeSingle();
          if (!byId.error && byId.data) {
            memberRowData = byId.data;
            lastError = null;
          }
        }
      }
    }

    if (memberRowData) {
      if (memberRowData.applicant_signature) {
        applicant = memberRowData.applicant_signature;
      }
      if (memberRowData.parent_signature) {
        parent = memberRowData.parent_signature;
      }
      parentName = parentName || memberRowData.parent_name || null;
      parentRelationship =
        parentRelationship || memberRowData.parent_relationship || null;
      parentPhone = parentPhone || memberRowData.parent_phone || null;
      parentEmail = parentEmail || memberRowData.parent_email || null;
      consentDate = consentDate || memberRowData.consent_date || null;
    }

    // Fallback: check online_registrations when either signature is missing
    if (!applicant || !parent) {
      let regData: SignatureDbRow | null = null;
      const cleanPhone = (member.phone || '').trim();
      const hasValidPhone =
        Boolean(cleanPhone) && cleanPhone.toLowerCase() !== 'no phone';

      if (hasValidPhone) {
        const byPhone = await supabase
          .from('online_registrations')
          .select(SIGNATURE_SELECT_COLUMNS)
          .eq('phone', cleanPhone)
          .order('submitted_at', { ascending: false })
          .limit(1)
          .maybeSingle();
        if (!byPhone.error && byPhone.data) {
          regData = byPhone.data;
        }
      }

      if (!regData && member.full_name && member.full_name.trim()) {
        const cleanName = member.full_name.trim();
        const byName = await supabase
          .from('online_registrations')
          .select(SIGNATURE_SELECT_COLUMNS)
          .ilike('full_name', cleanName)
          .order('submitted_at', { ascending: false })
          .limit(1)
          .maybeSingle();
        if (!byName.error && byName.data) {
          regData = byName.data;
        }
      }

      if (
        regData &&
        (regData.applicant_signature || regData.parent_signature)
      ) {
        if (!applicant && regData.applicant_signature) {
          applicant = regData.applicant_signature;
        }
        if (!parent && regData.parent_signature) {
          parent = regData.parent_signature;
        }
        parentName = parentName || regData.parent_name || null;
        parentRelationship =
          parentRelationship || regData.parent_relationship || null;
        parentPhone = parentPhone || regData.parent_phone || null;
        parentEmail = parentEmail || regData.parent_email || null;
        consentDate = consentDate || regData.consent_date || null;

        if (options.backfillMemberRow && member.id) {
          try {
            await supabase
              .from('members')
              .update({
                applicant_signature: applicant,
                parent_signature: parent,
                parent_name: parentName,
                parent_phone: parentPhone,
                parent_relationship: parentRelationship,
                parent_email: parentEmail,
                consent_date: consentDate,
              })
              .eq('id', member.id);
          } catch {
            // Non-fatal: cache still preserves signatures locally
          }
        }
      }
    }

    if (applicant || parent) {
      writeCachedMemberSignatures([member.member_id, member.id], applicant, parent);
      lastError = null;
    }

    return {
      data: {
        applicant,
        parent,
        parent_name: parentName,
        parent_relationship: parentRelationship,
        parent_phone: parentPhone,
        parent_email: parentEmail,
        consent_date: consentDate,
      },
      foundAny: Boolean(applicant || parent),
      error: lastError,
    };
  } catch (err: any) {
    return {
      data: {
        applicant,
        parent,
        parent_name: parentName,
        parent_relationship: parentRelationship,
        parent_phone: parentPhone,
        parent_email: parentEmail,
        consent_date: consentDate,
      },
      foundAny: Boolean(applicant || parent),
      error: err?.message || 'Failed to load signatures.',
    };
  }
}
