import type { AttendanceType } from '../types/database';

export interface EventSessionItem {
  id: string;
  label: string;
  code: string; // 'a', 'r', '3', '4', ...
  formerNames?: string[]; // nama sebelum diganti, agar konfirmasi lama tetap terhitung di acara ini
}

export const DEFAULT_EVENT_SESSIONS: EventSessionItem[] = [
  { id: 'akad', label: 'Akad', code: 'a' },
  { id: 'reception', label: 'Resepsi', code: 'r' },
];

/** Catat nama lama tiap acara yang diganti. Nama bawaan barisnya sendiri tidak dicatat karena belum tentu dipakai undangan. */
export const withFormerNames = (prev: EventSessionItem[], next: EventSessionItem[]): EventSessionItem[] =>
  next.map(({ id, label, code }) => {
    const old = prev.find((s) => s.id === id);
    const initial = DEFAULT_EVENT_SESSIONS.find((s) => s.id === id)?.label;
    const formerNames = [...new Set(old ? [...(old.formerNames || []), old.label] : [])].filter(
      (n) => n !== label && n !== initial
    );
    return { id, label, code, ...(formerNames.length > 0 ? { formerNames } : {}) };
  });

/** Acara yang diundangkan ke pengirim RSVP (`event_filter`), dari kode/nama di link undangannya. */
export const getInvitedEvents = (
  guestMeta: Record<string, { event_filter?: string }>,
  guestParam: string | null | undefined
): string | undefined => {
  const key = (guestParam || '').replace(/^group:/i, '').trim();
  return (guestMeta[key] || guestMeta[key.toLowerCase()])?.event_filter;
};

/** Jenis acara dari namanya, untuk padanan kata (mis. "Holy Matrimony" = "Akad", "Reception" = "Resepsi"). */
const EVENT_KINDS = {
  adat: /adat|unduh/,
  resepsi: /resepsi|reservation|reception|pesta/,
  akad: /akad|pemberkatan|matrimony|\bnikah\b/,
} as const;
type EventKind = keyof typeof EVENT_KINDS;
const kindOf = (name: string) => (Object.keys(EVENT_KINDS) as EventKind[]).find((k) => EVENT_KINDS[k].test(name));

const norm = (s: string) => s.toLowerCase().replace(/\s+/g, ' ').trim();
const JOINED = /\s*(?:[&+,]|\bdan\b)\s*/;
const splitJoined = (name: string) => norm(name).split(JOINED).filter(Boolean);
const isJoined = (name: string) => JOINED.test(norm(name));

/**
 * SATU-SATUNYA aturan "acara mana yang dihadiri tamu".
 * Satu nama acara di konfirmasi = tepat satu baris acara, dan yang ditampilkan selalu nama terbaru baris itu.
 *
 * Sumber: catatan "[Hadir: ...]" dari undangan, lalu status kehadiran. Isi ucapan tamu tidak pernah dibaca.
 * Urutan mencocokkan tiap nama (berhenti di yang pertama cocok):
 *   1. nama acara sekarang  2. nama lama acara yang sudah diganti  3. nama yang mirip  4. jenis acara yang sama
 *   5. bila tamu hanya diundang ke satu acara: acara itu  6. posisi bawaan (akad = baris 1, resepsi = baris 2)
 *
 * @param invitedTo `event_filter` milik tamu ("all", atau id acara dipisah koma).
 */
export function classifyEventAttendance(
  attendance: AttendanceType | string,
  message: string | null | undefined,
  sessions: EventSessionItem[],
  invitedTo?: string
): {
  label: string;
  matchedSessionIds: string[];
  attendsAll: boolean;
} {
  const att = norm(attendance || '');
  if (!att.startsWith('hadir') && att !== 'attending') return { label: '', matchedSessionIds: [], attendsAll: false };

  const rawTag = (message || '').match(/\[hadir:\s*([^\]]+)\]/i)?.[1].trim() || '';
  const tag = norm(rawTag);

  const rowOf: Record<EventKind, EventSessionItem | undefined> = {
    akad: sessions.find((s) => s.id === 'akad') || sessions[0],
    resepsi: sessions.find((s) => s.id === 'reception') || sessions[1],
    adat: sessions.slice(1).find((s) => !kindOf(norm(s.label))),
  };
  const invitedIds = (invitedTo || '').split(',').map((v) => v.trim());
  const invitedRows = sessions.filter(
    (s) =>
      invitedIds.includes(s.id) ||
      (invitedIds.includes('akad') && s === rowOf.akad) ||
      (invitedIds.includes('reception') && s === rowOf.resepsi)
  );
  const invited = invitedRows.length > 0 ? invitedRows : sessions;

  // Bila beberapa acara sama cocoknya, utamakan acara yang memang diundang
  const pick = (found: EventSessionItem[]) => found.find((s) => invited.includes(s)) || found[0];
  const byName = (name: string) =>
    pick(sessions.filter((s) => norm(s.label) === name)) ||
    pick(sessions.filter((s) => s.formerNames?.some((f) => norm(f) === name)));
  const singles = sessions.filter((s) => !isJoined(s.label));
  const find = (name: string) => {
    const gap = (s: EventSessionItem) => Math.abs(norm(s.label).length - name.length);
    const similar = singles.filter((s) => name.includes(norm(s.label)) || norm(s.label).includes(name));
    const kind = kindOf(name);
    return (
      byName(name) ||
      pick(similar.sort((a, b) => gap(a) - gap(b))) ||
      (kind && pick(singles.filter((s) => kindOf(norm(s.label)) === kind))) ||
      pick(sessions.filter((s) => isJoined(s.label) && (norm(s.label).includes(name) || (kind && EVENT_KINDS[kind].test(norm(s.label))))))
    );
  };

  let names: string[] = [];
  let matched: (EventSessionItem | undefined)[];
  if (att === 'hadir_semua' || /attend all|\bsemua (acara|sesi)\b|^(all|semua)$/.test(tag)) {
    matched = invited;
  } else if (att === 'hadir_keduanya' || tag.includes('keduanya')) {
    matched = sessions.slice(0, 2);
  } else {
    if (tag) {
      names = (byName(tag) ? [tag] : tag.split(',').map(norm).filter(Boolean)).flatMap((n) =>
        byName(n) ? [n] : splitJoined(n)
      );
    } else {
      const fromStatus = ({ hadir_pemberkatan: 'akad', hadir_resepsi: 'resepsi', hadir_adat: 'adat' } as Record<string, EventKind>)[att];
      if (fromStatus) names = [fromStatus];
    }
    matched = names.map(find);
    if (!matched.some(Boolean) && invited.length === 1) {
      matched = invited;
    } else {
      matched = matched.map((s, i) => {
        const kind = kindOf(names[i]);
        const row = kind && rowOf[kind];
        return s || (row && invited.includes(row) ? row : undefined);
      });
    }
  }

  const rows = sessions.filter((s) => matched.includes(s));
  if (rows.length === 0) {
    // Acara yang tidak ada di daftar: tampilkan nama dari undangan apa adanya, jangan ditebak
    const text = rawTag ? rawTag.replace(/\s*,\s*/g, ' & ') : names[0]?.replace(/^./, (c) => c.toUpperCase());
    return { label: text ? `${text}${names.length > 1 ? '' : ' Saja'}` : 'Hadir', matchedSessionIds: [], attendsAll: false };
  }

  // Acara gabungan (mis. "Resepsi & Ngunduh Mantu") ikut terhitung bila semua bagiannya dihadiri
  const attendsAll = sessions.every(
    (s) =>
      rows.includes(s) ||
      (isJoined(s.label) && splitJoined(s.label).every((part) => rows.some((r) => norm(r.label) === part)))
  );
  const label =
    rows.length === 1
      ? `${rows[0].label}${sessions.length > 1 ? ' Saja' : ''}`
      : attendsAll && sessions.length > 2
      ? 'Semua Acara'
      : rows.map((s) => s.label).join(' & ');
  return { label, matchedSessionIds: rows.map((s) => s.id), attendsAll };
}
