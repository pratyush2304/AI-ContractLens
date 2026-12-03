const CONTROL_OR_INVISIBLE_RE = /[\u0000-\u001F\u007F-\u009F\u200B-\u200D\uFEFF]/;

// Allows real human names (including accents, single spaces, single hyphens, apostrophes, or periods between letters)
// while blocking digits-only, symbols (<, >, $, @, _, etc.), consecutive punctuation, or gibberish.
const VALID_ACCOUNT_NAME_RE = /^[\p{L}](?:[\p{L} .'-]*[\p{L}])?$/u;
const CONSECUTIVE_PUNCT_OR_SPACE_RE = /(?: {2,}|\.{2,}|-{2,}|'{2,})/;
const REPEATED_CHAR_RUN_RE = /(.)\1{3,}/iu;

const RESERVED_ACCOUNT_NAMES = new Set([
  'admin',
  'administrator',
  'contractlens',
  'contractlens admin',
  'contractlens ai',
  'guest',
  'helpdesk',
  'moderator',
  'null',
  'official',
  'root',
  'security',
  'staff',
  'superuser',
  'support',
  'sysadmin',
  'system',
  'undefined',
  'unknown',
]);

// Email local-part: 2-64 chars, must start & end with ASCII alphanumeric, only letters/digits/._+-
const EMAIL_LOCAL_RE = /^[a-z0-9](?:[a-z0-9._+-]{0,62}[a-z0-9])?$/;
// Must contain at least two ASCII letters in the local-part so numeric/symbol-only usernames (e.g. 12345@x.com) are rejected
const EMAIL_LOCAL_LETTERS_RE = /[a-z].*[a-z]/;
const EMAIL_CONSECUTIVE_SYMBOLS_RE = /(?:\.{2,}|_{2,}|-{2,}|\+{2,})/;
const EMAIL_DOMAIN_RE =
  /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)*\.[a-z]{2,24}$/;

const RESERVED_REGISTER_EMAIL_LOCALS = new Set([
  'abuse',
  'admin',
  'administrator',
  'anonymous',
  'hostmaster',
  'no-reply',
  'noreply',
  'null',
  'postmaster',
  'root',
  'security',
  'support',
  'sysadmin',
  'system',
  'undefined',
  'webmaster',
]);

export const ALLOWED_REGISTRATION_EMAIL_DOMAINS = new Set(['gmail.com', 'outlook.com']);

export function validateAccountName(rawName: unknown): {
  ok: true;
  value: string;
} | {
  ok: false;
  error: string;
} {
  if (typeof rawName !== 'string') {
    return { ok: false, error: 'Full name must be a valid text string.' };
  }
  if (CONTROL_OR_INVISIBLE_RE.test(rawName)) {
    return { ok: false, error: 'Full name contains unsupported control or invisible characters.' };
  }

  const normalized = rawName.trim().replace(/\s+/g, ' ');
  if (normalized.length < 2 || normalized.length > 60) {
    return {
      ok: false,
      error: 'Full name must be between 2 and 60 characters.',
    };
  }

  if (
    !VALID_ACCOUNT_NAME_RE.test(normalized) ||
    CONSECUTIVE_PUNCT_OR_SPACE_RE.test(normalized)
  ) {
    return {
      ok: false,
      error:
        'Please enter a standard full name using letters only (spaces, hyphens, or apostrophes allowed — no numbers or unusual symbols).',
    };
  }

  const letterCount = (normalized.match(/\p{L}/gu) || []).length;
  if (letterCount < 2 || REPEATED_CHAR_RUN_RE.test(normalized.replace(/\s+/g, ''))) {
    return {
      ok: false,
      error: 'Please enter a real, recognizable name without repeated gibberish characters.',
    };
  }

  if (RESERVED_ACCOUNT_NAMES.has(normalized.toLowerCase())) {
    return {
      ok: false,
      error: 'That display name is reserved and cannot be used for account registration.',
    };
  }

  return { ok: true, value: normalized };
}

export function validateAuthEmail(
  rawEmail: unknown,
  options: { forRegistration?: boolean } = {}
): { ok: true; value: string } | { ok: false; error: string } {
  if (typeof rawEmail !== 'string') {
    return { ok: false, error: 'Please enter a valid email address.' };
  }
  if (CONTROL_OR_INVISIBLE_RE.test(rawEmail) || /\s/.test(rawEmail.trim())) {
    return { ok: false, error: 'Email address cannot contain spaces or hidden control characters.' };
  }

  const cleaned = rawEmail.trim().toLowerCase();
  if (cleaned.length < 6 || cleaned.length > 120) {
    return { ok: false, error: 'Please enter a valid email address between 6 and 120 characters.' };
  }

  const atParts = cleaned.split('@');
  if (atParts.length !== 2) {
    return { ok: false, error: 'Please enter a valid email address (e.g. name@company.com).' };
  }

  const [localPart, domainPart] = atParts;
  if (
    !localPart ||
    !EMAIL_LOCAL_RE.test(localPart) ||
    EMAIL_CONSECUTIVE_SYMBOLS_RE.test(localPart) ||
    !EMAIL_LOCAL_LETTERS_RE.test(localPart) ||
    REPEATED_CHAR_RUN_RE.test(localPart)
  ) {
    return {
      ok: false,
      error:
        'Unusual email username detected. Use standard letters and numbers (starting and ending with a letter or digit, with at least two letters and no repeated symbols).',
    };
  }

  if (options.forRegistration && RESERVED_REGISTER_EMAIL_LOCALS.has(localPart)) {
    return {
      ok: false,
      error: 'That email username is reserved and cannot be used to create a new account.',
    };
  }

  if (!domainPart || !EMAIL_DOMAIN_RE.test(domainPart) || domainPart.length > 100) {
    return { ok: false, error: 'Please enter a valid email domain (e.g. name@gmail.com).' };
  }

  if (options.forRegistration && !ALLOWED_REGISTRATION_EMAIL_DOMAINS.has(domainPart)) {
    return {
      ok: false,
      error: 'Only @gmail.com and @outlook.com email accounts are allowed to create an account.',
    };
  }

  return { ok: true, value: cleaned };
}

export function validatePasswordInput(
  rawPassword: unknown,
  options: { forRegistration?: boolean } = {}
): { ok: true; value: string } | { ok: false; error: string } {
  if (typeof rawPassword !== 'string') {
    return { ok: false, error: 'Password must be a valid string.' };
  }
  if (CONTROL_OR_INVISIBLE_RE.test(rawPassword)) {
    return { ok: false, error: 'Password contains unsupported control characters.' };
  }
  if (rawPassword.length < 6 || rawPassword.length > 128) {
    return { ok: false, error: 'Password must be between 6 and 128 characters long.' };
  }
  if (rawPassword.trim().length < 6 || rawPassword !== rawPassword.trim()) {
    return { ok: false, error: 'Password cannot start or end with spaces.' };
  }
  if (options.forRegistration) {
    const distinctChars = new Set(rawPassword).size;
    if (distinctChars < 3) {
      return {
        ok: false,
        error: 'Please choose a stronger password using a mix of characters.',
      };
    }
  }
  return { ok: true, value: rawPassword };
}
