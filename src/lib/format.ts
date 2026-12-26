import type { AttendanceType } from '../types/database';
import type { EventSessionItem } from './tableSync';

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

export type EventCategory =
  | 'resepsi_saja'
  | 'akad_saja'
  | 'adat_saja'
  | 'resepsi_adat'
  | 'resepsi_akad'
  | 'semuanya'
  | 'umum';

export function classifyEventAttendance(
  attendance: AttendanceType | string,
  message?: string | null,
  eventSessions?: EventSessionItem[]
): {
  category: EventCategory;
  label: string;
  matchedSessionIds: string[];
} {
  const att = (attendance || '').toLowerCase().trim();
  const msg = (message || '').toLowerCase();

  // Extract event tag from message if present e.g. [Hadir: Acara Adat] or [Hadir: Pemberkatan, Acara Adat]
  const tagMatch = msg.match(/\[hadir:\s*([^\]]+)\]/i);
  const tagContent = tagMatch ? tagMatch[1].toLowerCase().trim() : '';

  const hasAttendAll =
    att === 'hadir_semua' ||
    tagContent.includes('attend all') ||
    tagContent.includes('semua acara') ||
    tagContent === 'all' ||
    msg.includes('attend all') ||
    msg.includes('semua acara');

  // If custom/account eventSessions are available, match dynamically against them first
  if (Array.isArray(eventSessions) && eventSessions.length > 0) {
    if (hasAttendAll) {
      const allLabel =
        eventSessions.length === 2
          ? `${eventSessions[0].label} & ${eventSessions[1].label}`
          : 'Semua Acara';
      return {
        category: 'semuanya',
        label: allLabel,
        matchedSessionIds: eventSessions.map((s) => s.id),
      };
    }

    if (att === 'hadir_keduanya' || tagContent.includes('keduanya')) {
      const firstTwo = eventSessions.slice(0, 2);
      return {
        category: eventSessions.length <= 2 ? 'semuanya' : 'resepsi_akad',
        label: firstTwo.map((s) => s.label).join(' & '),
        matchedSessionIds: firstTwo.map((s) => s.id),
      };
    }

    const matched: EventSessionItem[] = [];
    if (tagContent) {
      // Split comma-separated event titles inside [Hadir: ...]
      const tagParts = tagContent
        .split(',')
        .map((p) => p.trim())
        .filter(Boolean);
      eventSessions.forEach((sess, idx) => {
        const lowerLbl = sess.label.toLowerCase().trim();
        const isComposite = /[&,]/.test(lowerLbl);
        const directMatch = tagParts.some((part) => {
          if (part === lowerLbl) return true;
          if (isComposite) return false;
          return part.includes(lowerLbl) || lowerLbl.includes(part);
        });
        const legacyFirstMatch =
          !isComposite &&
          idx === 0 &&
          tagParts.some(
            (part) =>
              part.includes('akad') ||
              part.includes('pemberkatan') ||
              part.includes('matrimony')
          );
        const legacySecondMatch =
          !isComposite &&
          idx === 1 &&
          tagParts.some(
            (part) => part.includes('resepsi') || part.includes('reservation')
          );
        if (directMatch || legacyFirstMatch || legacySecondMatch) {
          matched.push(sess);
        }
      });
    } else if (att === 'hadir_pemberkatan' && eventSessions[0]) {
      matched.push(eventSessions[0]);
    } else if (att === 'hadir_resepsi' && eventSessions[1]) {
      matched.push(eventSessions[1]);
    } else if (att === 'hadir_adat') {
      const adatSess =
        eventSessions.find((s) => !/[&,]/.test(s.label) && (s.label.toLowerCase().includes('adat') || s.label.toLowerCase().includes('ngunduh'))) ||
        eventSessions.find((s) => s.label.toLowerCase().includes('adat')) ||
        eventSessions[1] ||
        eventSessions[0];
      if (adatSess) matched.push(adatSess);
    }

    if (matched.length === 1) {
      const only = matched[0];
      const idx = eventSessions.findIndex((s) => s.id === only.id);
      const legacyCat: EventCategory = only.label.toLowerCase().includes('adat')
        ? 'adat_saja'
        : idx === 0
        ? 'akad_saja'
        : idx === 1
        ? 'resepsi_saja'
        : 'umum';
      return {
        category: legacyCat,
        label: `${only.label} Saja`,
        matchedSessionIds: [only.id],
      };
    }

    if (matched.length >= 2) {
      const isAll = matched.length >= eventSessions.length;
      return {
        category: isAll ? 'semuanya' : 'resepsi_akad',
        label: matched.map((s) => s.label).join(' & '),
        matchedSessionIds: matched.map((s) => s.id),
      };
    }
  }

  const combined = `${att} ${tagContent} ${msg}`;

  const hasReservationOrResepsi =
    att === 'hadir_resepsi' ||
    tagContent.includes('resepsi') ||
    tagContent.includes('reservation') ||
    combined.includes('resepsi') ||
    combined.includes('reservation');

  const hasAkadOrMatrimony =
    att === 'hadir_pemberkatan' ||
    tagContent.includes('pemberkatan') ||
    tagContent.includes('akad') ||
    tagContent.includes('matrimony') ||
    combined.includes('pemberkatan') ||
    combined.includes('akad') ||
    combined.includes('matrimony');

  const hasAdat =
    att === 'hadir_adat' ||
    tagContent.includes('adat') ||
    combined.includes('adat');

  // 1. Semuanya / Attend All
  if (hasAttendAll || (hasReservationOrResepsi && hasAkadOrMatrimony && hasAdat)) {
    return { category: 'semuanya', label: 'Semua Acara', matchedSessionIds: [] };
  }

  // 2. Resepsi dan Adat
  if (hasReservationOrResepsi && hasAdat && !hasAkadOrMatrimony) {
    return { category: 'resepsi_adat', label: 'Resepsi & Adat', matchedSessionIds: [] };
  }

  // 3. Resepsi dan Akad / Pemberkatan (termasuk hadir_keduanya)
  if (
    att === 'hadir_keduanya' ||
    tagContent.includes('keduanya') ||
    (hasReservationOrResepsi && hasAkadOrMatrimony && !hasAdat)
  ) {
    return { category: 'resepsi_akad', label: 'Resepsi & Akad', matchedSessionIds: [] };
  }

  // 4. Resepsi Saja (termasuk Reservation Only / Hadir: Reservation)
  if (hasReservationOrResepsi && !hasAkadOrMatrimony && !hasAdat) {
    return { category: 'resepsi_saja', label: 'Resepsi Saja', matchedSessionIds: [] };
  }

  // 5. Akad Saja / Pemberkatan Saja
  if (hasAkadOrMatrimony && !hasReservationOrResepsi && !hasAdat) {
    return { category: 'akad_saja', label: 'Akad Saja', matchedSessionIds: [] };
  }

  // 6. Adat Saja
  if (hasAdat && !hasReservationOrResepsi && !hasAkadOrMatrimony) {
    return { category: 'adat_saja', label: 'Adat Saja', matchedSessionIds: [] };
  }

  // Default fallback if hadir without specific ceremony tag
  if (att.startsWith('hadir') || att === 'attending') {
    return { category: 'umum', label: 'Hadir', matchedSessionIds: [] };
  }

  return { category: 'umum', label: '', matchedSessionIds: [] };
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
  message?: string | null,
  eventSessions?: EventSessionItem[]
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
  message?: string | null,
  eventSessions?: EventSessionItem[]
): {
  badge: {
    group: 'hadir' | 'tidak_hadir' | 'belum_pasti';
    label: string;
    colorClass: string;
    bgClass: string;
  };
  eventCategory: EventCategory;
  eventDetail: string;
  matchedSessionIds: string[];
} {
  const badge = getAttendanceBadge(attendance);
  const { category, label, matchedSessionIds } = classifyEventAttendance(
    attendance,
    message,
    eventSessions
  );

  return {
    badge,
    eventCategory: category,
    eventDetail: label,
    matchedSessionIds,
  };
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
