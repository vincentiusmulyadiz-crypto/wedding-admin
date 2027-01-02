import type { Rsvp } from '../types/database';
import type { WeddingTable } from './tableSync';
import type { EventSessionItem } from './eventSessions';
import { decodeGuestCode } from './guestCode';

export type SeatStatus = 'hadir' | 'tidak_hadir' | 'belum_pasti' | 'belum_rsvp';

export interface SeatNeed {
  /** Kursi yang dibutuhkan: jumlah hadir dari RSVP, atau jatah undangan bila belum RSVP / belum pasti. */
  pax: number;
  status: SeatStatus;
  quota: number;
}

interface SeatGuest {
  id: string;
  name: string;
  code?: string;
  max_guests?: number;
  is_group?: boolean;
}

const quotaOf = (g: SeatGuest) => (g.max_guests && g.max_guests > 0 ? g.max_guests : 2);

/**
 * Cocokkan RSVP ke tiap tamu undangan (hanya baca, tidak mengubah data).
 * Aturan pencocokan sama dengan status RSVP di Tautan Tamu.
 * shortcut: logika pencocokan disalin dari GuestLinksTab.enrichedGuests; jika aturan di sana berubah, samakan di sini.
 */
export function buildSeatNeeds(
  guests: SeatGuest[],
  rsvps: Rsvp[],
  savedCodes: Record<string, string> = {}
): Map<string, SeatNeed> {
  const codeOf = (g: SeatGuest) => (savedCodes[g.name.trim()] || g.code || '').trim().toLowerCase();

  const invitedCodes = new Set<string>();
  const invitedNames = new Set<string>();
  guests.forEach((g) => {
    const n = g.name.trim().toLowerCase();
    if (n) invitedNames.add(n);
    const c = codeOf(g);
    if (c) invitedCodes.add(c);
  });

  const rsvpByParam = new Map<string, Rsvp>();
  const rsvpBySafeExactName = new Map<string, Rsvp>();
  rsvps.forEach((r) => {
    const gp = (r.guest_param || '').trim().toLowerCase();
    if (gp.startsWith('group:')) return;
    if (gp && !rsvpByParam.has(gp)) rsvpByParam.set(gp, r);
    if (r.name) {
      const rName = r.name.trim().toLowerCase();
      const decodedGp = gp ? (decodeGuestCode((r.guest_param || '').trim()) || '').trim().toLowerCase() : '';
      const boundToOtherGuest =
        Boolean(gp) &&
        gp !== rName &&
        (invitedCodes.has(gp) || invitedNames.has(gp) || (Boolean(decodedGp) && decodedGp !== rName));
      if (!boundToOtherGuest && !rsvpBySafeExactName.has(rName)) rsvpBySafeExactName.set(rName, r);
    }
  });

  const result = new Map<string, SeatNeed>();
  guests.forEach((g) => {
    const quota = quotaOf(g);
    const lowerName = g.name.trim().toLowerCase();
    const lowerCode = codeOf(g);

    if (g.is_group) {
      const groupRsvps = rsvps.filter((r) => {
        const gp = (r.guest_param || '').trim().toLowerCase();
        return gp === `group:${lowerName}` || (lowerCode && gp === lowerCode) || gp === lowerName;
      });
      if (groupRsvps.length === 0) {
        result.set(g.id, { pax: quota, status: 'belum_rsvp', quota });
        return;
      }
      const pax = groupRsvps.reduce(
        (sum, r) => sum + (r.attendance === 'tidak_hadir' ? 0 : Number(r.guests) || 1),
        0
      );
      result.set(g.id, { pax, status: pax > 0 ? 'hadir' : 'tidak_hadir', quota });
      return;
    }

    const r =
      (lowerCode ? rsvpByParam.get(lowerCode) : undefined) ||
      rsvpByParam.get(lowerName) ||
      rsvpBySafeExactName.get(lowerName);
    if (!r) result.set(g.id, { pax: quota, status: 'belum_rsvp', quota });
    else if (r.attendance === 'tidak_hadir') result.set(g.id, { pax: 0, status: 'tidak_hadir', quota });
    else if (r.attendance === 'belum_pasti') result.set(g.id, { pax: quota, status: 'belum_pasti', quota });
    else result.set(g.id, { pax: Math.max(1, Number(r.guests) || 1), status: 'hadir', quota });
  });
  return result;
}

/** Apakah tamu boleh duduk di meja ini berdasarkan sesi acara undangannya. */
export function guestFitsTableSession(
  eventFilter: string | undefined,
  table: WeddingTable,
  sessions: EventSessionItem[]
): boolean {
  if (!table.session || table.session === 'Semua Sesi') return true;
  if (!eventFilter || eventFilter === 'all') return true;
  const ids = eventFilter.split(',').map((v) => v.trim()).filter(Boolean);
  if (ids.length === 0) return true;
  return ids.some((id) => {
    const found = sessions.find((s) => s.id === id);
    const label =
      found?.label ||
      (id === 'akad' ? sessions[0]?.label : id === 'reception' ? sessions[1]?.label : undefined);
    return label === table.session;
  });
}
