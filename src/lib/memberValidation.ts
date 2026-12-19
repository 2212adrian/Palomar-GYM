export interface MemberFormInput {
  memberId: string;
  fullName: string;
  phone: string;
  email: string;
  expiryDate: string;
}

export interface MemberFormErrors {
  memberId?: string;
  fullName?: string;
  phone?: string;
  email?: string;
  expiryDate?: string;
}

const BASIC_EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
const MEMBER_ID_REGEX = /^[A-Za-z0-9\-_]+$/;

/**
 * Validates member enrollment/edit fields and returns field-scoped inline messages.
 * Keeps errors inline next to each input instead of blocking silently or hijacking focus.
 */
export function validateMemberForm(input: MemberFormInput): MemberFormErrors {
  const errors: MemberFormErrors = {};

  const memberId = (input.memberId || '').trim();
  if (!memberId) {
    errors.memberId = 'Member Code ID is required.';
  } else if (memberId.length < 3) {
    errors.memberId = 'Member Code ID must be at least 3 characters.';
  } else if (!MEMBER_ID_REGEX.test(memberId)) {
    errors.memberId = 'Use only letters, numbers, hyphens, or underscores.';
  }

  const fullName = (input.fullName || '').trim().replace(/\s+/g, ' ');
  if (!fullName) {
    errors.fullName = 'Full name is required.';
  } else if (fullName.length < 2) {
    errors.fullName = 'Enter at least 2 characters for the full name.';
  }

  const rawPhone = (input.phone || '').trim();
  if (rawPhone) {
    const digitsOnly = rawPhone.replace(/\D/g, '');
    if (digitsOnly.length < 10 || digitsOnly.length > 15) {
      errors.phone = 'Enter 10–15 digits (e.g. 09171234567).';
    }
  }

  const email = (input.email || '').trim();
  if (email && !BASIC_EMAIL_REGEX.test(email)) {
    errors.email = 'Enter a valid email address (e.g. name@email.com).';
  }

  const expiryDate = (input.expiryDate || '').trim();
  if (!expiryDate) {
    errors.expiryDate = 'Plan expiration date is required.';
  } else {
    const parsed = new Date(`${expiryDate}T00:00:00`);
    if (Number.isNaN(parsed.getTime())) {
      errors.expiryDate = 'Choose a valid expiration date.';
    }
  }

  return errors;
}

export function hasMemberFormErrors(errors: MemberFormErrors): boolean {
  return Object.keys(errors).length > 0;
}
