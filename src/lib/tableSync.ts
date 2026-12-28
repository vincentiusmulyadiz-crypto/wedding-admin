import type { Customer } from '../types/database';
import { getSupabase } from './supabase';

export type GuestCategory = 'VVIP' | 'VIP' | 'Reguler';
export type TableShape = 'round' | 'rect' | 'square';
export type FloorElementKind = 'stage' | 'food' | 'entrance' | 'photobooth' | 'box';

export interface FloorElement {
  id: string;
  kind: FloorElementKind;
  label: string;
  x: number;
  y: number;
  width: number;
  height: number;
  rotation?: number;
  color?: string;
}

export interface EventSessionItem {
  id: string;
  label: string;
  code: string; // 'a', 'r', '3', '4', ...
}

export const DEFAULT_EVENT_SESSIONS: EventSessionItem[] = [
  { id: 'akad', label: 'Akad', code: 'a' },
  { id: 'reception', label: 'Resepsi', code: 'r' },
];

export interface WeddingTable {
  id: string;
  code: string; // e.g. 'A1', 'B1', 'C1'
  name: string; // e.g. 'A1' or 'A1 - Keluarga'
  shape: TableShape; // 'round' = A, 'rect' = B, 'square' = C
  capacity: number;
  category: GuestCategory;
  session: string;
  notes?: string;
  x?: number;
  y?: number;
  rotation?: number;
}

export interface GuestExtendedMeta {
  category?: GuestCategory;
  group_name?: string;
  is_group?: boolean;
  table_id?: string;
  seat_numbers?: string; // e.g. 'A1-01, A1-02'
  seat_indices?: number[]; // e.g. [1, 2]
  max_guests?: number;
  event_filter?: string;
  hide_gift?: boolean; // Wedding Gift disembunyikan untuk tamu ini (fitur khusus akun, lihat GIFT_FILTER_CUSTOMERS)
}

export const RESERVED_CONFIG_CODE = '__JOYEVER_CONFIG_V1__';

export const CATEGORY_STYLES: Record<
  GuestCategory,
  { badge: string; dot: string; label: string }
> = {
  VVIP: {
    badge: 'bg-amber-50 text-amber-800 border-amber-300',
    dot: 'bg-amber-500',
    label: 'VVIP',
  },
  VIP: {
    badge: 'bg-[#0E435A]/10 text-[#0E435A] border-[#0E435A]/30',
    dot: 'bg-[#0E435A]',
    label: 'VIP',
  },
  Reguler: {
    badge: 'bg-emerald-50 text-emerald-800 border-emerald-200',
    dot: 'bg-emerald-600',
    label: 'Reguler',
  },
};

/**
 * Generates seat code for a table, e.g.:
 * Table A1, seat 1 -> A1-01
 * Table B1, seat 2 -> B1-02
 * Table C1, seat 3 -> C1-03
 */
export function formatSeatCode(tableCode: string, seatIndex: number): string {
  const cleanCode = (tableCode || 'A1').trim();
  const seatNum = String(seatIndex).padStart(2, '0');
  return `${cleanCode}-${seatNum}`;
}

/**
 * Returns shape prefix:
 * 'round' -> 'A'
 * 'rect' -> 'B'
 * 'square' -> 'C'
 */
export function getShapePrefix(shape: TableShape): string {
  if (shape === 'round') return 'A';
  if (shape === 'rect') return 'B';
  return 'C';
}

export function getShapeLabel(shape: TableShape): string {
  if (shape === 'round') return 'Meja A';
  if (shape === 'rect') return 'Meja B';
  return 'Meja C';
}

export const getTableStorageKey = (cust: Customer): string =>
  `tables_v3_${cust.id || cust.slug || 'unknown'}`;

export const DEFAULT_DEMO_TABLES: WeddingTable[] = [
  {
    id: 'tbl-a1',
    code: 'A1',
    name: 'A1',
    shape: 'round',
    capacity: 8,
    category: 'VVIP',
    session: 'Semua Sesi',
    notes: 'Keluarga Utama & VVIP',
  },
  {
    id: 'tbl-b1',
    code: 'B1',
    name: 'B1',
    shape: 'rect',
    capacity: 10,
    category: 'VIP',
    session: 'Resepsi',
    notes: 'Sahabat & Kerabat VIP',
  },
  {
    id: 'tbl-c1',
    code: 'C1',
    name: 'C1',
    shape: 'square',
    capacity: 4,
    category: 'Reguler',
    session: 'Resepsi',
    notes: 'Kolega & Rekan Kerja',
  },
];

export function loadStoredTables(cust: Customer): WeddingTable[] {
  try {
    const raw = localStorage.getItem(getTableStorageKey(cust));
    if (raw) {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed) && parsed.length > 0) {
        return parsed.map((t, idx) => {
          const shape: TableShape = t.shape || 'round';
          const pfx = getShapePrefix(shape);
          const autoCode = `${pfx}${idx + 1}`;
          return {
            ...t,
            code: t.code || autoCode,
            name: t.name || t.code || autoCode,
          };
        });
      }
    }
  } catch {
    // Ignore
  }

  if (cust.slug === 'romeo-juliet' || cust.id.includes('demo')) {
    return DEFAULT_DEMO_TABLES;
  }
  return [];
}

export function saveStoredTables(cust: Customer, tables: WeddingTable[]): void {
  try {
    localStorage.setItem(getTableStorageKey(cust), JSON.stringify(tables));
  } catch {
    // Ignore
  }
}

export const getFloorStorageKey = (cust: Customer): string =>
  `floor_elements_v1_${cust.id || cust.slug || 'unknown'}`;

export const DEFAULT_DEMO_FLOOR_ELEMENTS: FloorElement[] = [
  {
    id: 'el-stage-default',
    kind: 'stage',
    label: 'Pelaminan / Panggung',
    x: 430,
    y: 56,
    width: 340,
    height: 100,
    rotation: 0,
    color: 'navy',
  },
  {
    id: 'el-food-default',
    kind: 'food',
    label: 'Stand Makanan / Buffet',
    x: 920,
    y: 220,
    width: 170,
    height: 220,
    rotation: 0,
    color: 'sand',
  },
  {
    id: 'el-entrance-default',
    kind: 'entrance',
    label: 'Pintu Masuk & Registrasi',
    x: 470,
    y: 660,
    width: 260,
    height: 64,
    rotation: 0,
    color: 'sage',
  },
];

export function loadStoredFloorElements(cust: Customer): FloorElement[] {
  try {
    const raw = localStorage.getItem(getFloorStorageKey(cust));
    if (raw) {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) return parsed;
    }
  } catch {
    // Ignore
  }
  if (cust.slug === 'romeo-juliet' || cust.id.includes('demo')) {
    return DEFAULT_DEMO_FLOOR_ELEMENTS;
  }
  return [];
}

export function saveStoredFloorElements(cust: Customer, elements: FloorElement[]): void {
  try {
    localStorage.setItem(getFloorStorageKey(cust), JSON.stringify(elements));
  } catch {
    // Ignore
  }
}

export const FLOOR_CANVAS_W = 1440;
export const FLOOR_CANVAS_H = 920;

export function getTableCanvasDimensions(
  shape: TableShape,
  capacity: number
): { w: number; h: number } {
  if (shape === 'rect') {
    const perSide = Math.max(2, Math.ceil(capacity / 2));
    const tableW = Math.max(120, perSide * 30 + 20);
    return { w: tableW + 24, h: 120 };
  }
  if (shape === 'square') {
    return { w: 136, h: 136 };
  }
  const size = capacity >= 12 ? 156 : 138;
  return { w: size, h: size };
}

interface Box2D {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
}

function collectOccupiedBoxes(
  tables: WeddingTable[],
  elements: FloorElement[],
  gap = 20
): Box2D[] {
  const boxes: Box2D[] = [];
  tables.forEach((t, idx) => {
    const { w, h } = getTableCanvasDimensions(t.shape, t.capacity);
    const cx = typeof t.x === 'number' ? t.x : 220 + (idx % 4) * 220;
    const cy = typeof t.y === 'number' ? t.y : 250 + Math.floor(idx / 4) * 210;
    boxes.push({
      x1: cx - w / 2 - gap,
      y1: cy - h / 2 - gap,
      x2: cx + w / 2 + gap,
      y2: cy + h / 2 + gap,
    });
  });
  elements.forEach((el) => {
    boxes.push({
      x1: el.x - gap,
      y1: el.y - gap,
      x2: el.x + el.width + gap,
      y2: el.y + el.height + gap,
    });
  });
  return boxes;
}

function overlapsAny(candidate: Box2D, boxes: Box2D[]): boolean {
  return boxes.some(
    (b) =>
      candidate.x1 < b.x2 &&
      candidate.x2 > b.x1 &&
      candidate.y1 < b.y2 &&
      candidate.y2 > b.y1
  );
}

const snap8 = (v: number) => Math.round(v / 8) * 8;

/**
 * Finds the nearest neat, non-overlapping center position (x, y) for a new/duplicated table.
 */
export function findSmartTablePosition(
  shape: TableShape,
  capacity: number,
  existingTables: WeddingTable[],
  existingElements: FloorElement[],
  preferredAnchor?: { x: number; y: number }
): { x: number; y: number } {
  const { w, h } = getTableCanvasDimensions(shape, capacity);
  const boxes = collectOccupiedBoxes(existingTables, existingElements, 22);
  const minCx = Math.ceil(w / 2) + 40;
  const maxCx = FLOOR_CANVAS_W - Math.ceil(w / 2) - 40;
  const minCy = Math.ceil(h / 2) + 40;
  const maxCy = FLOOR_CANVAS_H - Math.ceil(h / 2) - 40;

  const fits = (cx: number, cy: number) =>
    cx >= minCx &&
    cx <= maxCx &&
    cy >= minCy &&
    cy <= maxCy &&
    !overlapsAny(
      { x1: cx - w / 2, y1: cy - h / 2, x2: cx + w / 2, y2: cy + h / 2 },
      boxes
    );

  // 1. If duplicating near a specific table, try right / below / left / above first
  if (preferredAnchor) {
    const stepX = snap8(w + 36);
    const stepY = snap8(h + 36);
    const nearOffsets = [
      { dx: stepX, dy: 0 },
      { dx: 0, dy: stepY },
      { dx: -stepX, dy: 0 },
      { dx: stepX, dy: stepY },
      { dx: -stepX, dy: stepY },
      { dx: 0, dy: -stepY },
    ];
    for (const off of nearOffsets) {
      const cx = snap8(preferredAnchor.x + off.dx);
      const cy = snap8(preferredAnchor.y + off.dy);
      if (fits(cx, cy)) return { x: cx, y: cy };
    }
  }

  // 2. Main guest seating zone (below stage, aligned in neat rows & columns)
  const stepX = snap8(Math.max(192, w + 40));
  const stepY = snap8(Math.max(184, h + 40));
  for (let cy = 240; cy <= maxCy; cy += stepY) {
    for (let cx = 240; cx <= 1120; cx += stepX) {
      if (fits(snap8(cx), snap8(cy))) return { x: snap8(cx), y: snap8(cy) };
    }
  }

  // 3. Fallback full-canvas scan at 40px increments
  for (let cy = minCy; cy <= maxCy; cy += 40) {
    for (let cx = minCx; cx <= maxCx; cx += 40) {
      if (fits(snap8(cx), snap8(cy))) return { x: snap8(cx), y: snap8(cy) };
    }
  }

  return { x: snap8(minCx + (existingTables.length % 5) * 32), y: snap8(240) };
}

/**
 * Finds a neat, non-overlapping top-left position (x, y) in the semantic zone for a venue element.
 */
export function findSmartElementPosition(
  kind: FloorElementKind,
  width: number,
  height: number,
  existingTables: WeddingTable[],
  existingElements: FloorElement[]
): { x: number; y: number } {
  const boxes = collectOccupiedBoxes(existingTables, existingElements, 20);
  const minX = 32;
  const maxX = FLOOR_CANVAS_W - width - 32;
  const minY = 32;
  const maxY = FLOOR_CANVAS_H - height - 32;

  const fits = (x: number, y: number) =>
    x >= minX &&
    x <= maxX &&
    y >= minY &&
    y <= maxY &&
    !overlapsAny({ x1: x, y1: y, x2: x + width, y2: y + height }, boxes);

  // Semantic zone candidates
  const candidates: { x: number; y: number }[] = [];
  const centerX = snap8((FLOOR_CANVAS_W - width) / 2 - 80);

  if (kind === 'stage') {
    // Top-center
    for (let y = 40; y <= 240; y += 32) {
      for (const dx of [0, -160, 160, -320, 320]) {
        candidates.push({ x: snap8(centerX + dx), y: snap8(y) });
      }
    }
  } else if (kind === 'entrance') {
    // Bottom-center
    for (let y = 640; y >= 480; y -= 32) {
      for (const dx of [0, -160, 160, -320, 320]) {
        candidates.push({ x: snap8(centerX + dx), y: snap8(y) });
      }
    }
  } else if (kind === 'food') {
    // Right perimeter first, then left perimeter
    for (let y = 176; y <= maxY; y += 48) {
      candidates.push({ x: snap8(FLOOR_CANVAS_W - width - 48), y: snap8(y) });
      candidates.push({ x: snap8(48), y: snap8(y) });
    }
  } else {
    // Photo booth / box: left or right lower perimeter
    for (let y = 440; y >= 160; y -= 48) {
      candidates.push({ x: snap8(48), y: snap8(y) });
      candidates.push({ x: snap8(FLOOR_CANVAS_W - width - 48), y: snap8(y) });
    }
  }

  for (const c of candidates) {
    if (fits(c.x, c.y)) return c;
  }

  // Fallback full-canvas scan
  for (let y = minY; y <= maxY; y += 40) {
    for (let x = minX; x <= maxX; x += 40) {
      if (fits(snap8(x), snap8(y))) return { x: snap8(x), y: snap8(y) };
    }
  }

  return { x: snap8(Math.min(maxX, 48)), y: snap8(Math.min(maxY, 48)) };
}

export interface SeatAllocationGuest {
  id: string;
  table_id?: string;
  max_guests?: number;
  seat_indices?: number[];
}

export function getOccupiedSeatsForTable(
  tableId: string,
  guests: SeatAllocationGuest[],
  ignoreGuestIds?: Set<string>,
  extraOccupied?: Set<number>
): Set<number> {
  const occupied = new Set<number>(extraOccupied);
  let legacyCursor = 1;
  guests
    .filter((g) => g.table_id === tableId && (!ignoreGuestIds || !ignoreGuestIds.has(g.id)))
    .forEach((g) => {
      const gpax = g.max_guests && g.max_guests > 0 ? g.max_guests : 2;
      if (Array.isArray(g.seat_indices) && g.seat_indices.length > 0) {
        g.seat_indices.forEach((s) => occupied.add(s));
      } else {
        for (let k = 0; k < gpax; k++) {
          while (occupied.has(legacyCursor)) legacyCursor++;
          occupied.add(legacyCursor++);
        }
      }
    });
  return occupied;
}

export function allocateTableSeats(
  table: WeddingTable,
  pax: number,
  occupied: Set<number>,
  preferredStartSeat = 1
): { indices: number[]; numbers: string } {
  const cap = Math.max(table.capacity, 1);
  const start = Math.max(1, Math.min(cap, preferredStartSeat));
  const chosen: number[] = [];

  for (let offset = 0; offset < cap && chosen.length < pax; offset++) {
    const seatNum = ((start - 1 + offset) % cap) + 1;
    if (!occupied.has(seatNum)) {
      chosen.push(seatNum);
      occupied.add(seatNum);
    }
  }

  let overflow = cap + 1;
  while (chosen.length < pax) {
    if (!occupied.has(overflow)) {
      chosen.push(overflow);
      occupied.add(overflow);
    }
    overflow++;
  }

  const code = table.code || table.name || 'A1';
  return {
    indices: chosen,
    numbers: chosen.map((s) => formatSeatCode(code, s)).join(', '),
  };
}

export function isQrCheckinEnabled(cust: Customer, cloudEnabled?: boolean | null): boolean {
  if (typeof cloudEnabled === 'boolean') return cloudEnabled;
  try {
    if (cust.id) {
      const stored = localStorage.getItem(`joyever_qr_checkin_enabled_${cust.id}`);
      if (stored !== null) return stored === 'true';
    }
    if (cust.slug) {
      const stored = localStorage.getItem(`joyever_qr_checkin_enabled_${cust.slug}`);
      if (stored !== null) return stored === 'true';
    }
  } catch {}

  const lowerSlug = (cust.slug || '').toLowerCase();
  if (lowerSlug === 'romeo-juliet' || (cust.id && cust.id.includes('demo'))) {
    return true;
  }
  return false;
}

export function isTableManagementEnabled(cust: Customer, cloudEnabled?: boolean | null): boolean {
  if (typeof cloudEnabled === 'boolean') return cloudEnabled;
  try {
    if (cust.id) {
      const stored = localStorage.getItem(`joyever_table_mgmt_enabled_${cust.id}`);
      if (stored !== null) return stored === 'true';
    }
    if (cust.slug) {
      const stored = localStorage.getItem(`joyever_table_mgmt_enabled_${cust.slug}`);
      if (stored !== null) return stored === 'true';
    }
  } catch {}

  const lowerSlug = (cust.slug || '').toLowerCase();
  if (lowerSlug === 'romeo-juliet' || (cust.id && cust.id.includes('demo'))) {
    return true;
  }
  // Default mengikuti QR Checkin jika belum diset terpisah
  return isQrCheckinEnabled(cust);
}

export function isGuestCategoryEnabled(cust: Customer, cloudEnabled?: boolean | null): boolean {
  if (typeof cloudEnabled === 'boolean') return cloudEnabled;
  try {
    if (cust.id) {
      const stored = localStorage.getItem(`joyever_guest_cat_enabled_${cust.id}`);
      if (stored !== null) return stored === 'true';
    }
    if (cust.slug) {
      const stored = localStorage.getItem(`joyever_guest_cat_enabled_${cust.slug}`);
      if (stored !== null) return stored === 'true';
    }
  } catch {}

  const lowerSlug = (cust.slug || '').toLowerCase();
  if (lowerSlug === 'romeo-juliet' || (cust.id && cust.id.includes('demo'))) {
    return true;
  }
  // Default mengikuti QR Checkin jika belum diset terpisah
  return isQrCheckinEnabled(cust);
}

export function isEventFilterEnabled(cust: Customer, cloudEnabled?: boolean | null): boolean {
  if (typeof cloudEnabled === 'boolean') return cloudEnabled;
  try {
    if (cust.id) {
      const stored = localStorage.getItem(`joyever_event_filter_enabled_${cust.id}`);
      if (stored !== null) return stored === 'true';
    }
    if (cust.slug) {
      const stored = localStorage.getItem(`joyever_event_filter_enabled_${cust.slug}`);
      if (stored !== null) return stored === 'true';
    }
  } catch {}

  return false;
}

/** Fitur Tanda Kasih (halaman konfirmasi amplop digital; TERPISAH dari hide_gift per tamu) — default nonaktif, diaktifkan dari Kelola Undangan. */
export function isGiftConfirmEnabled(cust: Customer): boolean {
  try {
    const stored =
      (cust.id ? localStorage.getItem(`joyever_gift_confirm_enabled_${cust.id}`) : null) ??
      (cust.slug ? localStorage.getItem(`joyever_gift_confirm_enabled_${cust.slug}`) : null);
    return stored === 'true';
  } catch {
    return false;
  }
}

/** Baca status Tanda Kasih dari baris konfigurasi cloud (agar sama di semua perangkat). */
export async function syncGiftConfirmFlagFromCloud(cust: Customer): Promise<boolean> {
  if (!cust.id || cust.id.includes('demo')) return isGiftConfirmEnabled(cust);
  try {
    const { data } = await getSupabase()
      .from('guests')
      .select('phone')
      .eq('customer_id', cust.id)
      .eq('code', RESERVED_CONFIG_CODE)
      .maybeSingle();
    const enabled = data?.phone ? JSON.parse(data.phone).giftConfirmEnabled === true : false;
    localStorage.setItem(`joyever_gift_confirm_enabled_${cust.id}`, String(enabled));
    if (cust.slug) localStorage.setItem(`joyever_gift_confirm_enabled_${cust.slug}`, String(enabled));
    return enabled;
  } catch {
    return isGiftConfirmEnabled(cust);
  }
}

export function getCustomerCoverPhoto(cust?: Customer | null): string {
  if (!cust) return '/wedding-cover.jpg';
  try {
    const slug = (cust.slug || '').toLowerCase().trim();
    const customBg = localStorage.getItem(`welcome_cover_bg_${cust.id || slug}`);
    if (customBg) return customBg;
  } catch {}

  const slug = (cust.slug || '').toLowerCase().trim();
  if (slug) {
    return `/${slug}/banner/banner-qr.jpg`;
  }

  const host = cust.domain || (cust.slug ? `${cust.slug}.joyever.id` : '');
  if (host) return `https://${host}/banner/banner-qr.jpg`;

  return '/wedding-cover.jpg';
}

export function getWeddingEventDetails(
  cust?: Customer | null,
  settings?: { venueName?: string; eventDateText?: string } | null
): {
  venueName: string;
  formattedDate: string;
} {
  if (!cust) {
    return {
      venueName: 'The Grand Chapel Hall',
      formattedDate: 'Jumat, 16 Oktober 2026',
    };
  }

  const lowerSlug = (cust.slug || '').toLowerCase();
  const lowerCouple = (cust.couple_names || '').toLowerCase();

  // 1. Venue resolution
  let venue = settings?.venueName?.trim() || '';
  if (!venue && typeof window !== 'undefined') {
    try {
      const raw =
        (cust.id ? localStorage.getItem(`joyever_checkin_settings_${cust.id}`) : null) ||
        (cust.slug ? localStorage.getItem(`joyever_checkin_settings_${cust.slug}`) : null);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (parsed.venueName?.trim()) venue = parsed.venueName.trim();
      }
    } catch {}
  }

  if (!venue) {
    if (lowerSlug.includes('seno') || lowerCouple.includes('seno')) {
      venue = 'Gohan Bloc';
    } else if (lowerSlug.includes('rima') || lowerCouple.includes('rima')) {
      venue = 'The Grand Ballroom Hall';
    } else if (lowerSlug.includes('aul') || lowerSlug.includes('farid') || lowerCouple.includes('farid')) {
      venue = 'Grand Ballroom Aston Priority';
    } else if (lowerSlug.includes('romeo') || lowerCouple.includes('romeo')) {
      venue = 'The Grand Chapel Hall';
    } else {
      venue = 'The Grand Ballroom Hall';
    }
  }

  // 2. Date resolution
  let dateText = settings?.eventDateText?.trim() || '';
  if (!dateText && typeof window !== 'undefined') {
    try {
      const raw =
        (cust.id ? localStorage.getItem(`joyever_checkin_settings_${cust.id}`) : null) ||
        (cust.slug ? localStorage.getItem(`joyever_checkin_settings_${cust.slug}`) : null);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (parsed.eventDateText?.trim()) dateText = parsed.eventDateText.trim();
      }
    } catch {}
  }
  if (!dateText) {
    if (cust.event_date && /^\d{4}-\d{2}-\d{2}/.test(cust.event_date)) {
      const parsedDate = new Date(cust.event_date);
      if (!isNaN(parsedDate.getTime())) {
        dateText = parsedDate.toLocaleDateString('id-ID', {
          weekday: 'long',
          day: 'numeric',
          month: 'long',
          year: 'numeric',
        });
      }
    }
    if (!dateText) {
      if (lowerSlug.includes('seno') || lowerCouple.includes('seno')) {
        dateText = 'Minggu, 22 November 2026';
      } else {
        dateText = 'Jumat, 16 Oktober 2026';
      }
    }
  }

  return {
    venueName: venue,
    formattedDate: dateText,
  };
}

/** Batas perangkat undangan: 0 = nonaktif, 1 / 2 = jumlah perangkat per link pribadi. */
export async function loadDeviceLimitFromCloud(cust: Customer): Promise<number> {
  if (!cust.id || cust.id.includes('demo')) return 0;
  try {
    const { data } = await getSupabase()
      .from('guests')
      .select('phone')
      .eq('customer_id', cust.id)
      .eq('code', RESERVED_CONFIG_CODE)
      .maybeSingle();
    const n = data?.phone ? Number(JSON.parse(data.phone).deviceLimit) : 0;
    return n === 1 || n === 2 ? n : 0;
  } catch {
    return 0;
  }
}

export async function saveDeviceLimitToCloud(cust: Customer, limit: number): Promise<boolean> {
  if (!cust.id || cust.id.includes('demo')) return true;
  try {
    const supabase = getSupabase();
    const { data: row, error } = await supabase
      .from('guests')
      .select('id, phone')
      .eq('customer_id', cust.id)
      .eq('code', RESERVED_CONFIG_CODE)
      .maybeSingle();
    if (error) return false;
    let raw: Record<string, any> = {};
    if (row?.phone) raw = JSON.parse(row.phone); // JSON rusak → lempar → batal (tidak menimpa)
    const phone = JSON.stringify({ ...raw, deviceLimit: limit, updatedAt: new Date().toISOString() });
    const { error: writeErr } = row?.id
      ? await supabase.from('guests').update({ phone }).eq('id', row.id)
      : await supabase
          .from('guests')
          .insert({ customer_id: cust.id, name: RESERVED_CONFIG_CODE, code: RESERVED_CONFIG_CODE, phone });
    return !writeErr;
  } catch {
    return false;
  }
}

/**
 * Ubah guestMeta tamu tertentu saja. Meja, denah, sakelar fitur, dan data tamu lain di cloud tidak disentuh.
 * `from`: kunci lama yang datanya (mis. status check-in) dibawa saat nama/kode tamu berubah.
 */
export async function patchGuestMetaInCloud(
  cust: Customer,
  sets: { key: string; from?: string; meta: GuestExtendedMeta }[],
  removeKeys: string[],
  retries = 5
): Promise<boolean> {
  if (!cust.id || cust.id.includes('demo')) return true;
  if (sets.length === 0 && removeKeys.length === 0) return true;
  try {
    const supabase = getSupabase();
    const { data: row, error } = await supabase
      .from('guests')
      .select('id, phone')
      .eq('customer_id', cust.id)
      .eq('code', RESERVED_CONFIG_CODE)
      .maybeSingle();
    if (error) return false;
    if (!row) {
      return saveSharedConfigToCloud(
        cust,
        loadStoredTables(cust),
        Object.fromEntries(sets.map((s) => [s.key, s.meta]))
      );
    }
    const raw = row.phone ? JSON.parse(row.phone) : {}; // JSON rusak → lempar → batal (tidak menimpa)
    const old: Record<string, GuestExtendedMeta> = raw.guestMeta || {};
    const guestMeta = { ...old };
    removeKeys.forEach((k) => delete guestMeta[k]);
    sets.forEach((s) => {
      guestMeta[s.key] = { ...(old[s.from ?? s.key] || old[s.key]), ...s.meta };
    });
    const phone = JSON.stringify({ ...raw, guestMeta, updatedAt: new Date().toISOString() });
    // Tulis hanya jika belum diubah perangkat lain sejak dibaca; kalau sudah, baca ulang lalu gabungkan lagi
    let query = supabase.from('guests').update({ phone }).eq('id', row.id);
    if (raw.updatedAt) query = query.like('phone', `%"updatedAt":"${raw.updatedAt}"%`);
    const { data: written, error: writeErr } = await query.select('id');
    if (writeErr) return false;
    if (written?.length) return true;
    return retries > 0 ? patchGuestMetaInCloud(cust, sets, removeKeys, retries - 1) : false;
  } catch {
    return false;
  }
}

export async function setCustomerFeatureToggle(
  cust: Customer,
  feature: 'qrCheckin' | 'tableManagement' | 'guestCategory' | 'eventFilter' | 'giftConfirm',
  enabled: boolean
): Promise<void> {
  const keyMap = {
    qrCheckin: 'joyever_qr_checkin_enabled',
    tableManagement: 'joyever_table_mgmt_enabled',
    guestCategory: 'joyever_guest_cat_enabled',
    eventFilter: 'joyever_event_filter_enabled',
    giftConfirm: 'joyever_gift_confirm_enabled',
  };
  const prefix = keyMap[feature];
  try {
    if (cust.id) localStorage.setItem(`${prefix}_${cust.id}`, String(enabled));
    if (cust.slug) localStorage.setItem(`${prefix}_${cust.slug}`, String(enabled));
    window.dispatchEvent(
      new CustomEvent('joyever:feature-toggled', {
        detail: { customerId: cust.id, slug: cust.slug, feature, enabled },
      })
    );
    // Backward compatibility event
    if (feature === 'qrCheckin') {
      window.dispatchEvent(
        new CustomEvent('joyever:qr-checkin-toggled', {
          detail: { customerId: cust.id, slug: cust.slug, enabled },
        })
      );
    }
  } catch {}

  if (!cust.id || cust.id.includes('demo')) return;

  // Tanda Kasih: tulis HANYA kunci giftConfirmEnabled di atas konfigurasi cloud apa adanya,
  // agar guestMeta (mis. hide_gift aghni-rafi), meja, dan toggle lain tidak pernah tersentuh.
  if (feature === 'giftConfirm') {
    const supabase = getSupabase();
    const { data: row, error } = await supabase
      .from('guests')
      .select('id, phone')
      .eq('customer_id', cust.id)
      .eq('code', RESERVED_CONFIG_CODE)
      .maybeSingle();
    if (error) throw new Error(error.message); // gagal baca → batal, jangan menimpa
    const raw = row?.phone ? JSON.parse(row.phone) : {}; // JSON rusak → lempar → batal
    const phone = JSON.stringify({ ...raw, giftConfirmEnabled: enabled, updatedAt: new Date().toISOString() });
    const { error: writeErr } = row?.id
      ? await supabase.from('guests').update({ phone }).eq('id', row.id)
      : await supabase
          .from('guests')
          .insert({ customer_id: cust.id, name: RESERVED_CONFIG_CODE, code: RESERVED_CONFIG_CODE, phone });
    if (writeErr) throw new Error(writeErr.message);
    return;
  }

  try {
    const supabase = getSupabase();
    const existing = await loadSharedConfigFromCloud(cust);

    let existingRowId: string | null = null;
    let rawExisting: Record<string, any> = {};
    try {
      const { data: row } = await supabase
        .from('guests')
        .select('id, phone')
        .eq('customer_id', cust.id)
        .eq('code', RESERVED_CONFIG_CODE)
        .maybeSingle();
      if (row?.id) existingRowId = row.id;
      if (row?.phone) {
        const parsed = JSON.parse(row.phone);
        if (parsed && typeof parsed === 'object') rawExisting = parsed;
      }
    } catch {}

    const currentQr = feature === 'qrCheckin' ? enabled : existing.qrCheckinEnabled;
    const currentTable = feature === 'tableManagement' ? enabled : existing.tableManagementEnabled;
    const currentCategory = feature === 'guestCategory' ? enabled : existing.guestCategoryEnabled;
    const currentEventFilter = feature === 'eventFilter' ? enabled : existing.eventFilterEnabled;

    const payloadStr = JSON.stringify({
      ...rawExisting,
      slug: cust.slug || rawExisting.slug,
      coupleNames: cust.couple_names || rawExisting.coupleNames,
      tables: existing.tables || [],
      guestMeta: existing.guestMeta || {},
      qrCheckinEnabled: currentQr,
      tableManagementEnabled: currentTable,
      guestCategoryEnabled: currentCategory,
      eventFilterEnabled: currentEventFilter,
      updatedAt: new Date().toISOString(),
    });

    if (existingRowId) {
      await supabase.from('guests').update({ phone: payloadStr }).eq('id', existingRowId);
    } else {
      await supabase.from('guests').insert({
        customer_id: cust.id,
        name: RESERVED_CONFIG_CODE,
        code: RESERVED_CONFIG_CODE,
        phone: payloadStr,
      });
    }

    // Broadcast across devices / QR Checkin tabs
    try {
      const channel = supabase.channel(`joyever_checkin_sync_${cust.id}`);
      await channel.send({
        type: 'broadcast',
        event: 'checkin_updated',
        payload: { updatedAt: new Date().toISOString() },
      });
    } catch {
      // Ignore broadcast error
    }
  } catch (e) {
    console.warn(`Could not save feature toggle [${feature}] to cloud:`, e);
  }
}

export async function setCustomerQrCheckinEnabled(
  cust: Customer,
  enabled: boolean
): Promise<void> {
  return setCustomerFeatureToggle(cust, 'qrCheckin', enabled);
}

/**
 * Loads shared config (tables + guest extended metadata + feature toggles) from public.guests reserved row
 * or user_metadata so both the couple and Joyever Ushers see the exact same tables & categories.
 */
export const getEventSessionsStorageKey = (cust: Customer): string =>
  `event_sessions_v1_${cust.id || cust.slug || 'unknown'}`;

export function loadStoredEventSessions(cust: Customer): EventSessionItem[] {
  try {
    const raw = localStorage.getItem(getEventSessionsStorageKey(cust));
    if (raw) {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed) && parsed.length > 0) {
        return parsed
          .filter((s) => s && typeof s.id === 'string' && typeof s.label === 'string')
          .map((s, idx) => ({
            id: s.id,
            label: s.label.trim() || `Acara ${idx + 1}`,
            code: s.code || (idx === 0 ? 'a' : idx === 1 ? 'r' : String(idx + 1)),
          }));
      }
    }
  } catch {}
  return DEFAULT_EVENT_SESSIONS;
}

export function saveStoredEventSessions(cust: Customer, sessions: EventSessionItem[]): void {
  try {
    localStorage.setItem(getEventSessionsStorageKey(cust), JSON.stringify(sessions));
    window.dispatchEvent(
      new CustomEvent('joyever:sessions-updated', {
        detail: { customerId: cust.id, slug: cust.slug, sessions },
      })
    );
  } catch {}
}

export function formatEventFilterParam(
  filterValue: string | undefined,
  sessions: EventSessionItem[]
): string {
  if (!filterValue || filterValue === 'all') return '';
  const selectedIds = filterValue
    .split(',')
    .map((v) => v.trim())
    .filter(Boolean);
  if (selectedIds.length === 0 || selectedIds.length >= sessions.length) return '';

  const codes = selectedIds
    .map((id) => {
      const idx = sessions.findIndex((s) => s.id === id);
      if (idx !== -1) return sessions[idx].code || String(idx + 1);
      if (id === 'akad') return 'a';
      if (id === 'reception') return 'r';
      return id;
    })
    .filter(Boolean);

  return codes.length > 0 ? `&e=${codes.join(',')}` : '';
}

export function formatEventFilterLabel(
  filterValue: string | undefined,
  sessions: EventSessionItem[]
): string {
  if (!filterValue || filterValue === 'all') return 'Semua Acara';
  const selectedIds = filterValue
    .split(',')
    .map((v) => v.trim())
    .filter(Boolean);
  if (selectedIds.length === 0 || selectedIds.length >= sessions.length) return 'Semua Acara';

  const names = selectedIds.map((id) => {
    const found = sessions.find((s) => s.id === id);
    if (found) return found.label;
    if (id === 'akad') return sessions[0]?.label || 'Akad / Pemberkatan';
    if (id === 'reception') return sessions[1]?.label || 'Resepsi';
    return id;
  });
  return names.join(' & ');
}

export async function saveEventSessionsToCloud(
  cust: Customer,
  sessions: EventSessionItem[]
): Promise<void> {
  saveStoredEventSessions(cust, sessions);
  if (!cust.id || cust.id.includes('demo')) return;

  try {
    const supabase = getSupabase();
    let existingRowId: string | null = null;
    let rawExisting: Record<string, any> = {};
    try {
      const { data: row } = await supabase
        .from('guests')
        .select('id, phone')
        .eq('customer_id', cust.id)
        .eq('code', RESERVED_CONFIG_CODE)
        .maybeSingle();
      if (row?.id) existingRowId = row.id;
      if (row?.phone) {
        const parsed = JSON.parse(row.phone);
        if (parsed && typeof parsed === 'object') rawExisting = parsed;
      }
    } catch {}

    const payloadStr = JSON.stringify({
      ...rawExisting,
      slug: cust.slug || rawExisting.slug,
      coupleNames: cust.couple_names || rawExisting.coupleNames,
      eventSessions: sessions,
      updatedAt: new Date().toISOString(),
    });

    if (existingRowId) {
      await supabase.from('guests').update({ phone: payloadStr }).eq('id', existingRowId);
    } else {
      await supabase.from('guests').insert({
        customer_id: cust.id,
        name: RESERVED_CONFIG_CODE,
        code: RESERVED_CONFIG_CODE,
        phone: payloadStr,
      });
    }
  } catch (e) {
    console.warn('Could not save event sessions to cloud:', e);
  }
}

export async function loadSharedConfigFromCloud(cust: Customer): Promise<{
  tables: WeddingTable[] | null;
  floorElements: FloorElement[] | null;
  eventSessions: EventSessionItem[];
  guestMeta: Record<string, GuestExtendedMeta>;
  qrCheckinEnabled: boolean;
  tableManagementEnabled: boolean;
  guestCategoryEnabled: boolean;
  eventFilterEnabled: boolean;
}> {
  let tables: WeddingTable[] | null = null;
  let floorElements: FloorElement[] | null = null;
  let eventSessions: EventSessionItem[] = loadStoredEventSessions(cust);
  let guestMeta: Record<string, GuestExtendedMeta> = {};
  let qrCheckinEnabled = isQrCheckinEnabled(cust);
  let tableManagementEnabled = isTableManagementEnabled(cust);
  let guestCategoryEnabled = isGuestCategoryEnabled(cust);
  let eventFilterEnabled = isEventFilterEnabled(cust);

  try {
    const supabase = getSupabase();
    const custId = cust.id || cust.slug;

    // 1. Check public.guests reserved row (__JOYEVER_CONFIG_V1__)
    if (cust.id && !cust.id.includes('demo')) {
      const { data, error } = await supabase
        .from('guests')
        .select('phone')
        .eq('customer_id', cust.id)
        .eq('code', RESERVED_CONFIG_CODE)
        .maybeSingle();

      if (!error && data?.phone) {
        try {
          const parsed = JSON.parse(data.phone);
          if (parsed && Array.isArray(parsed.tables)) {
            tables = parsed.tables;
          }
          if (parsed && Array.isArray(parsed.floorElements)) {
            floorElements = parsed.floorElements;
            saveStoredFloorElements(cust, parsed.floorElements);
          }
          if (parsed && Array.isArray(parsed.eventSessions) && parsed.eventSessions.length > 0) {
            eventSessions = parsed.eventSessions;
            saveStoredEventSessions(cust, parsed.eventSessions);
          }
          if (parsed && parsed.guestMeta && typeof parsed.guestMeta === 'object') {
            guestMeta = parsed.guestMeta;
          }
          if (parsed && typeof parsed.qrCheckinEnabled === 'boolean') {
            qrCheckinEnabled = parsed.qrCheckinEnabled;
            try {
              if (cust.id) localStorage.setItem(`joyever_qr_checkin_enabled_${cust.id}`, String(qrCheckinEnabled));
              if (cust.slug) localStorage.setItem(`joyever_qr_checkin_enabled_${cust.slug}`, String(qrCheckinEnabled));
            } catch {}
          }
          if (parsed && typeof parsed.tableManagementEnabled === 'boolean') {
            tableManagementEnabled = parsed.tableManagementEnabled;
            try {
              if (cust.id) localStorage.setItem(`joyever_table_mgmt_enabled_${cust.id}`, String(tableManagementEnabled));
              if (cust.slug) localStorage.setItem(`joyever_table_mgmt_enabled_${cust.slug}`, String(tableManagementEnabled));
            } catch {}
          }
          if (parsed && typeof parsed.guestCategoryEnabled === 'boolean') {
            guestCategoryEnabled = parsed.guestCategoryEnabled;
            try {
              if (cust.id) localStorage.setItem(`joyever_guest_cat_enabled_${cust.id}`, String(guestCategoryEnabled));
              if (cust.slug) localStorage.setItem(`joyever_guest_cat_enabled_${cust.slug}`, String(guestCategoryEnabled));
            } catch {}
          }
          if (parsed && typeof parsed.eventFilterEnabled === 'boolean') {
            eventFilterEnabled = parsed.eventFilterEnabled;
            try {
              if (cust.id) localStorage.setItem(`joyever_event_filter_enabled_${cust.id}`, String(eventFilterEnabled));
              if (cust.slug) localStorage.setItem(`joyever_event_filter_enabled_${cust.slug}`, String(eventFilterEnabled));
            } catch {}
          }
          if (parsed && (parsed.venueName || parsed.eventDateText)) {
            try {
              const prevRaw =
                (cust.id ? localStorage.getItem(`joyever_checkin_settings_${cust.id}`) : null) ||
                (cust.slug ? localStorage.getItem(`joyever_checkin_settings_${cust.slug}`) : null);
              const prev = prevRaw ? JSON.parse(prevRaw) : {};
              const nextSettings = {
                ...prev,
                ...(parsed.venueName ? { venueName: parsed.venueName } : {}),
                ...(parsed.eventDateText ? { eventDateText: parsed.eventDateText } : {}),
              };
              if (cust.id) localStorage.setItem(`joyever_checkin_settings_${cust.id}`, JSON.stringify(nextSettings));
              if (cust.slug) localStorage.setItem(`joyever_checkin_settings_${cust.slug}`, JSON.stringify(nextSettings));
            } catch {}
          }
        } catch {
          // Ignore
        }
      }
    }

    // 2. Fallback to Supabase auth session user_metadata if present (without network call)
    if (!tables) {
      try {
        const {
          data: { session },
        } = await supabase.auth.getSession();
        const user = session?.user;
        if (user?.user_metadata) {
          const meta = user.user_metadata;
          if (meta.tables_v3 && meta.tables_v3[custId]) {
            tables = meta.tables_v3[custId];
          }
          if (meta.guest_meta_v3 && meta.guest_meta_v3[custId]) {
            guestMeta = meta.guest_meta_v3[custId];
          }
        }
      } catch {
        // Ignore
      }
    }
  } catch (e) {
    console.warn('Could not load shared config from cloud:', e);
  }

  // 3. Fallback to localStorage if cloud didn't have it
  if (!tables) {
    tables = loadStoredTables(cust);
  }
  if (!floorElements) {
    floorElements = loadStoredFloorElements(cust);
  }

  return { tables, floorElements, eventSessions, guestMeta, qrCheckinEnabled, tableManagementEnabled, guestCategoryEnabled, eventFilterEnabled };
}

/**
 * Saves shared tables & guest metadata into public.guests reserved row
 * so all usher devices & couple accounts share it in real time.
 */
export async function saveSharedConfigToCloud(
  cust: Customer,
  tables: WeddingTable[],
  guestMeta?: Record<string, GuestExtendedMeta>,
  floorElements?: FloorElement[],
  /** true: gabungkan guestMeta dengan yang sudah ada di cloud (tidak menghapus data tamu lain) */
  mergeGuestMeta = false
): Promise<boolean> {
  saveStoredTables(cust, tables);
  if (floorElements !== undefined) {
    saveStoredFloorElements(cust, floorElements);
  }

  if (!cust.id || cust.id.includes('demo')) return true;

  try {
    const supabase = getSupabase();

    let existingRowId: string | null = null;
    let rawExisting: Record<string, any> = {};
    const { data: row, error: readErr } = await supabase
      .from('guests')
      .select('id, phone')
      .eq('customer_id', cust.id)
      .eq('code', RESERVED_CONFIG_CODE)
      .maybeSingle();
    // Gagal baca (mis. koneksi putus): batalkan agar konfigurasi lama tidak tertimpa data kosong
    if (readErr) {
      console.warn('Could not read table config before saving:', readErr.message);
      return false;
    }
    if (row?.id) existingRowId = row.id;
    if (row?.phone) {
      try {
        const parsed = JSON.parse(row.phone);
        if (parsed && typeof parsed === 'object') rawExisting = parsed;
      } catch {
        console.warn('Table config is not valid JSON; refusing to overwrite it.');
        return false;
      }
    }

    // Simpan tata letak saja: pertahankan data kursi tamu yang sudah ada di cloud
    const loadExistingMeta = async (): Promise<Record<string, GuestExtendedMeta>> =>
      row ? rawExisting.guestMeta ?? {} : (await loadSharedConfigFromCloud(cust)).guestMeta || {};
    const mergedGuestMeta =
      guestMeta && !mergeGuestMeta
        ? guestMeta
        : { ...(await loadExistingMeta()), ...(guestMeta || {}) };

    const payloadStr = JSON.stringify({
      ...rawExisting,
      slug: cust.slug || rawExisting.slug,
      coupleNames: cust.couple_names || rawExisting.coupleNames,
      tables,
      floorElements: floorElements !== undefined ? floorElements : (rawExisting.floorElements || []),
      guestMeta: mergedGuestMeta,
      qrCheckinEnabled: isQrCheckinEnabled(cust),
      tableManagementEnabled: isTableManagementEnabled(cust),
      guestCategoryEnabled: isGuestCategoryEnabled(cust),
      eventFilterEnabled: isEventFilterEnabled(cust),
      updatedAt: new Date().toISOString(),
    });

    const { error: writeErr } = existingRowId
      ? await supabase.from('guests').update({ phone: payloadStr }).eq('id', existingRowId)
      : await supabase.from('guests').insert({
          customer_id: cust.id,
          name: RESERVED_CONFIG_CODE,
          code: RESERVED_CONFIG_CODE,
          phone: payloadStr,
        });
    if (writeErr) {
      console.warn('Could not sync table config to cloud:', writeErr.message);
      return false;
    }
    return true;
  } catch (e) {
    console.warn('Could not sync table config to cloud:', e);
    return false;
  }
}
