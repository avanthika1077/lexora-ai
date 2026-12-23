export function validateFullName(name: string): string | null {
  const trimmed = name.trim();
  if (trimmed.length < 2) {
    return 'Please enter your full name (at least 2 characters).';
  }
  if (trimmed.length > 120) {
    return 'Full name must be 120 characters or fewer.';
  }
  if (!/^[a-zA-Z\u0900-\u097F\u0C00-\u0C7F .'-]+$/.test(trimmed)) {
    return 'Name should contain letters, spaces, dots, hyphens, or apostrophes only.';
  }
  return null;
}

export function normalizeIndianMobile(input: string): string | null {
  const compact = input.replace(/[\s\-()]/g, '');
  if (/^[6-9]\d{9}$/.test(compact)) {
    return `+91${compact}`;
  }
  if (/^91[6-9]\d{9}$/.test(compact)) {
    return `+${compact}`;
  }
  if (/^\+91[6-9]\d{9}$/.test(compact)) {
    return compact;
  }
  return null;
}

export function validateIndianMobile(input: string): string | null {
  if (!input.trim()) {
    return 'Please enter your 10-digit Indian mobile number.';
  }
  if (!normalizeIndianMobile(input)) {
    return 'Enter a valid Indian mobile number starting with 6, 7, 8, or 9 (e.g., 9876543210 or +919876543210).';
  }
  return null;
}

export function validateOptionalEmail(email: string): string | null {
  const trimmed = email.trim();
  if (!trimmed) return null;
  if (trimmed.length > 200 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmed)) {
    return 'Please enter a valid email address or leave this field blank.';
  }
  return null;
}

export function formatFileSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export function formatFirestoreDate(value: unknown): string {
  if (!value) return '—';
  if (typeof value === 'object' && value !== null && 'toDate' in value && typeof (value as { toDate: () => Date }).toDate === 'function') {
    return (value as { toDate: () => Date }).toDate().toLocaleDateString('en-IN', {
      day: 'numeric',
      month: 'short',
      year: 'numeric',
    });
  }
  if (value instanceof Date) {
    return value.toLocaleDateString('en-IN', {
      day: 'numeric',
      month: 'short',
      year: 'numeric',
    });
  }
  if (typeof value === 'string') {
    const parsed = new Date(value);
    if (!Number.isNaN(parsed.getTime())) {
      return parsed.toLocaleDateString('en-IN', {
        day: 'numeric',
        month: 'short',
        year: 'numeric',
      });
    }
    return value;
  }
  return '—';
}

export function parseIsoDateSafely(dateStr: string): Date | null {
  if (!dateStr) return null;
  const isoMatch = dateStr.match(/\b(\d{4}-\d{2}-\d{2})\b/);
  if (isoMatch) {
    const d = new Date(`${isoMatch[1]}T00:00:00`);
    return Number.isNaN(d.getTime()) ? null : d;
  }
  const d = new Date(dateStr);
  return Number.isNaN(d.getTime()) ? null : d;
}

export function daysUntilDate(dateStr: string): number | null {
  const target = parseIsoDateSafely(dateStr);
  if (!target) return null;
  const now = new Date();
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const diffMs = target.getTime() - today.getTime();
  return Math.round(diffMs / (1000 * 60 * 60 * 24));
}

export function clampStr(s: string | undefined | null, maxLen: number): string {
  if (!s) return '';
  return s.length > maxLen ? s.slice(0, maxLen) : s;
}

export function safeId(prefix = 'id'): string {
  const randomPart =
    typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
      ? crypto.randomUUID().replace(/-/g, '').slice(0, 16)
      : Math.random().toString(36).slice(2, 14);
  return `${prefix}-${Date.now().toString(36)}-${randomPart}`;
}
