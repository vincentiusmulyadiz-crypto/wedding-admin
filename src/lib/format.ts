import type { AttendanceType } from '../types/database';
import { classifyEventAttendance, type EventSessionItem } from './eventSessions.ts';

export function formatDateIndonesian(dateString: string | null | undefined): string {
  if (!dateString) return '-';
  try {
    const date = new Date(dateString);
    if (isNaN(date.getTime())) return dateString;
    return new Intl.DateTimeFormat('id-ID', {
      weekday: 'long',
      year: 'numeric',
      month: 'long',
      day: 'numeric',
    }).format(date);
  } catch {
    return dateString;
  }
}

export function formatDateTimeIndonesian(dateString: string | null | undefined): string {
  if (!dateString) return '-';
  try {
    const date = new Date(dateString);
    if (isNaN(date.getTime())) return dateString;
    return new Intl.DateTimeFormat('id-ID', {
      day: '2-digit',
      month: 'short',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    }).format(date);
  } catch {
    return dateString;
  }
}

export function formatTimeOnly(date: Date = new Date()): string {
  return new Intl.DateTimeFormat('id-ID', {
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  }).format(date);
}

/**
 * Calculates countdown string from event date.
 * If today -> "Hari H"
 * If future -> "H-N"
 * If past -> "H+N"
 */
export function calculateCountdown(eventDateString: string | null | undefined): {
  label: string;
  days: number;
  isPast: boolean;
  isToday: boolean;
} {
  if (!eventDateString) {
    return { label: '-', days: 0, isPast: false, isToday: false };
  }

  try {
    const event = new Date(eventDateString);
    if (isNaN(event.getTime())) {
      return { label: '-', days: 0, isPast: false, isToday: false };
    }

    const today = new Date();
    // Normalize to midnight UTC/Local
    const eventMidnight = new Date(event.getFullYear(), event.getMonth(), event.getDate()).getTime();
    const todayMidnight = new Date(today.getFullYear(), today.getMonth(), today.getDate()).getTime();

    const diffMs = eventMidnight - todayMidnight;
    const diffDays = Math.round(diffMs / (1000 * 60 * 60 * 24));

    if (diffDays === 0) {
      return { label: 'Hari H', days: 0, isPast: false, isToday: true };
    } else if (diffDays > 0) {
      return { label: `H-${diffDays}`, days: diffDays, isPast: false, isToday: false };
    } else {
      return { label: `H+${Math.abs(diffDays)}`, days: Math.abs(diffDays), isPast: true, isToday: false };
    }
  } catch {
    return { label: '-', days: 0, isPast: false, isToday: false };
  }
}

const EVENT_TAG = /^\[Hadir:[^\]]+\]\s*/i;

/** Ucapan tamu tanpa catatan "[Hadir: ...]". */
export function getCleanWishText(message?: string | null): string {
  return (message || '').replace(EVENT_TAG, '').trim();
}

/**
 * Isi baris RSVP setelah ucapannya dihapus, urut dari yang diutamakan. Acara yang dihadiri tidak boleh berubah:
 * cukup lewat status kehadiran bila bisa, kalau tidak (mis. 2 dari 3 acara) catatan "[Hadir: ...]" dipertahankan.
 */
export function withoutWish(
  attendance: AttendanceType,
  message: string | null | undefined,
  eventSessions: EventSessionItem[]
): { attendance: AttendanceType; message: string | null }[] {
  const tag = (message || '').match(EVENT_TAG)?.[0].trim() || null;
  const tagged = { attendance, message: tag };
  if (!attendance.startsWith('hadir')) return [{ attendance, message: null }];

  const eventsOf = (att: AttendanceType, msg?: string | null) => {
    const { matchedSessionIds, label } = classifyEventAttendance(att, msg, eventSessions);
    return matchedSessionIds.join() || label;
  };
  const before = eventsOf(attendance, message);
  const statuses: AttendanceType[] = [attendance, 'hadir_semua', 'hadir_keduanya', 'hadir_resepsi', 'hadir_pemberkatan', 'hadir_adat'];
  const same = statuses.find((att) => eventsOf(att) === before);
  return same ? [{ attendance: same, message: null }, tagged] : [tagged];
}

export function getAttendanceBadge(attendance: AttendanceType | string): {
  group: 'hadir' | 'tidak_hadir' | 'belum_pasti';
  label: string;
  colorClass: string;
  bgClass: string;
} {
  const att = (attendance || '').toLowerCase().trim();

  if (att.startsWith('hadir') || att === 'attending') {
    return {
      group: 'hadir',
      label: 'Akan Hadir',
      colorClass: 'text-[#D1FAE5] border-[#047857]/50 bg-[#064E3B]',
      bgClass: 'bg-[#064E3B]',
    };
  }

  if (att === 'tidak_hadir' || att === 'not_attending') {
    return {
      group: 'tidak_hadir',
      label: 'Tidak Hadir',
      colorClass: 'text-[#FFE4E6] border-[#BE123C]/50 bg-[#881337]',
      bgClass: 'bg-[#881337]',
    };
  }

  return {
    group: 'belum_pasti',
    label: 'Belum Pasti',
    colorClass: 'text-[#FEF3C7] border-[#B45309]/50 bg-[#78350F]',
    bgClass: 'bg-[#78350F]',
  };
}

export function getDetailedAttendanceInfo(
  attendance: AttendanceType | string,
  message: string | null | undefined,
  eventSessions: EventSessionItem[],
  invitedTo?: string
): {
  badge: {
    group: 'hadir' | 'tidak_hadir' | 'belum_pasti';
    label: string;
    colorClass: string;
    bgClass: string;
  };
  eventDetail: string;
  matchedSessionIds: string[];
  attendsAll: boolean;
} {
  const badge = getAttendanceBadge(attendance);
  const { label, matchedSessionIds, attendsAll } = classifyEventAttendance(
    attendance,
    message,
    eventSessions,
    invitedTo
  );

  return { badge, eventDetail: label, matchedSessionIds, attendsAll };
}

export function translateAuthError(errorMsg: string): string {
  const lower = errorMsg.toLowerCase();
  if (lower.includes('invalid login credentials')) {
    return 'Email atau kata sandi salah. Silakan periksa kembali.';
  }
  if (lower.includes('email not confirmed')) {
    return 'Alamat email belum dikonfirmasi.';
  }
  if (lower.includes('invalid email') || lower.includes('valid email')) {
    return 'Format alamat email tidak valid.';
  }
  if (lower.includes('password') && lower.includes('short')) {
    return 'Kata sandi minimal 6 karakter.';
  }
  if (lower.includes('rate limit') || lower.includes('too many requests')) {
    return 'Terlalu banyak percobaan. Harap tunggu beberapa saat.';
  }
  if (lower.includes('invalid path specified in request url') || lower.includes('invalid path')) {
    return 'URL Supabase tidak valid (ada path tambahan). Pastikan format URL adalah "https://[proyek-id].supabase.co" tanpa "/dashboard" atau subpath lain. Klik tombol "Konfigurasi Supabase" di bawah untuk memperbaiki.';
  }
  if (lower.includes('failed to fetch') || lower.includes('networkerror') || lower.includes('fetch')) {
    return 'Gagal terhubung ke Supabase. Periksa koneksi internet atau periksa kembali konfigurasi Supabase URL.';
  }
  return errorMsg;
}

/**
 * Normalizes phone numbers to international digits format (e.g. 6281234567890 for wa.me)
 */
export function normalizePhoneNumber(phone: string | null | undefined): string {
  if (!phone) return '';
  let cleaned = phone.replace(/[^0-9]/g, '');
  if (!cleaned) return '';

  if (cleaned.startsWith('0')) {
    cleaned = '62' + cleaned.slice(1);
  } else if (cleaned.startsWith('8')) {
    cleaned = '62' + cleaned;
  }
  return cleaned;
}

/**
 * Pretty formats phone number for human-readable display in tables/cards
 */
export function formatPhoneNumber(phone: string | null | undefined): string {
  if (!phone) return '-';
  const raw = phone.trim();
  const digits = raw.replace(/[^0-9]/g, '');
  if (digits.startsWith('62')) {
    const rest = digits.slice(2);
    if (rest.length > 7) {
      return `+62 ${rest.slice(0, 3)}-${rest.slice(3, 7)}-${rest.slice(7)}`;
    }
    return `+62 ${rest}`;
  }
  if (digits.startsWith('0')) {
    if (digits.length > 8) {
      return `${digits.slice(0, 4)}-${digits.slice(4, 8)}-${digits.slice(8)}`;
    }
  }
  return raw;
}

/**
 * Normalizes line breaks and strips invisible characters so copied/shared text
 * renders cleanly across iOS and Android (no boxes from U+2028/U+2029/etc.).
 */
export function normalizeLineBreaks(text: string | null | undefined): string {
  if (!text) return '';
  return text
    .replace(/[\u200B\uFEFF]/g, '')
    .replace(/\r\n|\r|\u2028|\u2029|\u000B|\u0085/g, '\n')
    .replace(/[ \t]+(?=\n|$)/g, '');
}

function execCommandCopyFallback(text: string): boolean {
  if (typeof document === 'undefined') return false;
  const el = document.createElement('textarea');
  el.value = text;
  el.setAttribute('readonly', '');
  el.style.position = 'fixed';
  el.style.top = '0';
  el.style.left = '0';
  el.style.width = '2em';
  el.style.height = '2em';
  el.style.padding = '0';
  el.style.border = 'none';
  el.style.outline = 'none';
  el.style.boxShadow = 'none';
  el.style.background = 'transparent';
  el.style.opacity = '0';
  el.style.fontSize = '16px';
  document.body.appendChild(el);

  let ok = false;
  try {
    const isIOS = /ipad|iphone|ipod/i.test(navigator.userAgent || '');
    if (isIOS) {
      const range = document.createRange();
      range.selectNodeContents(el);
      const selection = window.getSelection();
      if (selection) {
        selection.removeAllRanges();
        selection.addRange(range);
      }
      el.setSelectionRange(0, text.length);
    } else {
      el.focus();
      el.select();
      el.setSelectionRange(0, text.length);
    }
    ok = document.execCommand('copy');
  } catch {
    ok = false;
  } finally {
    document.body.removeChild(el);
  }
  return ok;
}

/**
 * Copies text to clipboard with fallback for older iOS Safari and In-App WebViews.
 */
export async function copyTextSafe(text: string): Promise<boolean> {
  const clean = normalizeLineBreaks(text);
  if (
    typeof navigator !== 'undefined' &&
    navigator.clipboard &&
    typeof navigator.clipboard.writeText === 'function'
  ) {
    try {
      await navigator.clipboard.writeText(clean);
      return true;
    } catch {
      return execCommandCopyFallback(clean);
    }
  }
  return execCommandCopyFallback(clean);
}
