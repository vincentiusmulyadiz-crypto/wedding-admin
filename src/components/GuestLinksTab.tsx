import React, { useState, useEffect, useMemo, useCallback, useRef } from 'react';
import type { Customer, Rsvp } from '../types/database';
import { getSupabase } from '../lib/supabase';
import { useRsvpRefresh } from '../lib/useRsvpRefresh';
import {
  encodeGuestCode,
  decodeGuestCode,
  decodeGuestQuota,
  generateGuestPassId,
  buildGuestQrPayload,
} from '../lib/guestCode';
import {
  type GuestCategory,
  type WeddingTable,
  type GuestExtendedMeta,
  RESERVED_CONFIG_CODE,
  loadStoredTables,
  loadSharedConfigFromCloud,
  patchGuestMetaInCloud,
  saveFloorPlanToCloud,
  type FloorPlan,
  type GuestMetaSet,
  isQrCheckinEnabled,
  isTableManagementEnabled,
  isGuestCategoryEnabled,
  isEventFilterEnabled,
  loadStoredEventSessions,
  saveEventSessionsToCloud,
  formatEventFilterParam,
  formatEventFilterLabel,
  loadDeviceLimitFromCloud,
  saveDeviceLimitToCloud,
} from '../lib/tableSync';
import { DEFAULT_EVENT_SESSIONS, withFormerNames, type EventSessionItem } from '../lib/eventSessions';
import { EntrancePassModal } from './EntrancePassModal';
import { OnboardingTour, TOUR_START_KEY, type TourStep } from './OnboardingTour';
import { normalizePhoneNumber, formatPhoneNumber, normalizeLineBreaks, copyTextSafe } from '../lib/format';
import { showToast } from '../lib/toast';
import {
  Copy,
  Check,
  MessageCircle,
  Users,
  UserPlus,
  Phone,
  Lock,
  Smartphone,
  Edit3,
  Trash2,
  RotateCw,
  Search,
  X,
  Send,
  Sliders,
  CheckCircle2,
  AlertTriangle,
  Eye,
  Mail,
  XCircle,
  Crown,
  QrCode,
  Armchair,
  Filter,
  BookUser,
  CircleHelp,
  Gift,
} from 'lucide-react';

const TAUTAN_TOUR_STEPS: TourStep[] = [
  {
    title: 'Halo, selamat datang!',
    body: 'Di halaman ini Anda memasukkan nama tamu, lalu mengirim undangan ke mereka lewat WhatsApp. Yuk, kami tunjukkan caranya — hanya butuh 1 menit.',
  },
  {
    target: 'tour-type',
    title: 'Pilih jenis undangan',
    body: (
      <>
        <strong>Tamu Individu</strong> untuk mengundang satu orang atau keluarga lewat chat pribadi.{' '}
        <strong>Grup WhatsApp</strong> jika ingin membagikan satu link ke grup (misalnya grup kantor).
      </>
    ),
  },
  {
    target: 'tour-form',
    title: 'Isi data tamu',
    body: 'Ketik nama tamu, nomor WhatsApp-nya, dan berapa orang yang boleh datang bersamanya (jumlah tamu).',
  },
  {
    target: 'tour-add',
    title: 'Tekan "Tambah Tamu"',
    body: 'Tamu langsung masuk ke daftar, dan link undangan khusus atas namanya otomatis dibuat.',
  },
  {
    target: 'tour-batch',
    title: 'Punya banyak tamu?',
    body: (
      <>
        Tekan <strong>Tempel Banyak</strong> untuk memasukkan banyak tamu sekaligus. Tulis satu tamu per baris dengan
        format <strong>Nama, Nomor HP, Jatah Tamu</strong>. Nomor HP boleh kosong; jatah tamu otomatis 2 jika tidak diisi.
        <code className="block mt-2 px-2.5 py-1.5 rounded-lg bg-[#faf6ee] border border-[#ded4be] text-[11px] leading-relaxed text-[#0e2c34] whitespace-pre">
          {'Budi & Keluarga, 08123456789, 4\nSiti, , 3\nAndi'}
        </code>
      </>
    ),
  },
  {
    target: 'tour-baseurl',
    title: 'Cek alamat undangan Anda',
    body: 'Pastikan kotak ini berisi alamat undangan Anda, contoh: namapasangan.joyever.id. Jika masih kosong, isi sekali saja — nanti tersimpan otomatis.',
  },
  {
    target: 'tour-template',
    title: 'Atur kata-kata undangan',
    body: (
      <>
        Lewat <strong>Ubah Template Pesan</strong>, Anda bisa menulis ulang pesan undangan dengan gaya bahasa Anda
        sendiri. Kata <strong>{'{nama}'}</strong> dan <strong>{'{link}'}</strong> jangan dihapus — keduanya otomatis
        berganti menjadi nama dan link masing-masing tamu.
      </>
    ),
  },
  {
    target: 'tour-send',
    title: 'Kirim lewat WhatsApp',
    body: (
      <>
        Semua tamu muncul di sini. Tekan tombol hijau <strong>Kirim via WhatsApp</strong> — WhatsApp terbuka dengan
        pesan undangan yang sudah siap, tinggal tekan kirim.
      </>
    ),
  },
  {
    target: 'tour-copy',
    title: 'Kirim lewat aplikasi lain',
    body: (
      <>
        Mau kirim lewat Instagram, Telegram, atau SMS? Tekan <strong>ikon salin</strong> di sebelah link tamu, lalu
        tempel (paste) link itu di aplikasi pilihan Anda.
      </>
    ),
  },
];

export interface InvitedGuest {
  id: string;
  name: string;
  phone: string;
  code?: string;
  max_guests?: number;
  category?: GuestCategory;
  group_name?: string;
  is_group?: boolean;
  table_id?: string;
  seat_numbers?: string;
  seat_indices?: number[];
  event_filter?: string;
  hide_gift?: boolean;
  opened_at?: string | null;
}

// Akun yang punya opsi "Sembunyikan Wedding Gift" per tamu (butuh supabase_hide_gift.sql + undangan yang mendukung)
const GIFT_FILTER_CUSTOMERS = ['4e7f22ca-575d-45bc-a270-8a766c4d0584' /* aghni-rafi */, 'couple-test'];

interface GuestLinksTabProps {
  customer: Customer;
  userEmail?: string | null;
  userId?: string | null;
  hasQrCheckin?: boolean;
  hasTableManagement?: boolean;
  hasGuestCategory?: boolean;
  hasEventFilter?: boolean;
}

const DEFAULT_WA_TEMPLATE = `Kepada Yth. {nama},

Tanpa mengurangi rasa hormat, kami bermaksud mengundang Anda untuk hadir pada acara pernikahan kami:
{link}

Merupakan suatu kehormatan dan kebahagiaan bagi kami apabila Anda berkenan hadir dan memberikan doa restu.

Terima kasih.`;

function formatOpenedTime(isoString?: string | null): string {
  if (!isoString) return '';
  try {
    const d = new Date(isoString);
    if (isNaN(d.getTime())) return '';
    const now = new Date();
    const isToday = d.toDateString() === now.toDateString();

    const timeStr = d.toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit', hour12: false });
    if (isToday) {
      return `Hari ini ${timeStr}`;
    }
    const yesterday = new Date();
    yesterday.setDate(now.getDate() - 1);
    if (d.toDateString() === yesterday.toDateString()) {
      return `Kemarin ${timeStr}`;
    }
    const dateStr = d.toLocaleDateString('id-ID', { day: 'numeric', month: 'short' });
    return `${dateStr} ${timeStr}`;
  } catch {
    return '';
  }
}

// Helper: Cek apakah daftar saat ini hanya berisi 4 data dummy bawaan
export const isSampleGuestList = (list: InvitedGuest[]): boolean => {
  if (!list || list.length !== 4) return false;
  return list[0]?.name === 'Budi Santoso' && list[1]?.name === 'Siti Aminah & Keluarga';
};

// Format arahan preview URL untuk masing-masing customer
export const getBaseUrlPreviewFormat = (cust: Customer): string => {
  const coupleSlug = cust.slug || 'namapasangan';
  return `https://${coupleSlug}.joyever.id`;
};

// Identifikasi unik per undangan/dashboard pengantin
export const getCustomerStorageId = (cust: Customer): string => {
  return cust.id || cust.slug || 'unknown';
};

// Cek apakah customer ini adalah dashboard Alfredo & Yana (pemilik asli data tamu sebelum isolasi v3)
export const isAlfredoYanaCustomer = (cust: Customer): boolean => {
  const s = (cust.slug || '').toLowerCase();
  const n = (cust.couple_names || '').toLowerCase();

  // Pastikan BUKAN pasangan lain (Indah & Ricky, Dita & Fachrul, Risa & Adi, Herman & Vonny, Seno & Jattu, dll.)
  if (
    n.includes('indah') ||
    n.includes('ricky') ||
    s.includes('indah') ||
    s.includes('ricky') ||
    n.includes('dita') ||
    n.includes('fachrul') ||
    s.includes('dita') ||
    s.includes('fachrul') ||
    n.includes('risa') ||
    n.includes('adi') ||
    s.includes('risa') ||
    s.includes('adi') ||
    n.includes('herman') ||
    n.includes('vonny') ||
    s.includes('herman') ||
    s.includes('vonny') ||
    n.includes('seno') ||
    n.includes('jattu') ||
    s.includes('seno') ||
    s.includes('jattu')
  ) {
    return false;
  }

  // Hanya cocok jika nama/slug memang Alfredo / Yana / Edo
  return (
    (s.includes('alfredo') && s.includes('yana')) ||
    (n.includes('alfredo') && n.includes('yana')) ||
    (n.includes('yana') && (n.includes('edo') || n.includes('ojoon'))) ||
    s === 'alfredo-yana' ||
    (s === 'pernikahan-saya' && (n.includes('yana') || n.includes('edo') || n.includes('alfredo')))
  );
};

// Deteksi apakah daftar tamu ini adalah salinan bocoran masal dari Alfredo & Yana
const isLeakedAlfredoGuestList = (list: InvitedGuest[], meta?: any): boolean => {
  // Undangan baru dengan jumlah tamu sedikit (< 8 tamu) tidak pernah dianggap bocoran
  if (!Array.isArray(list) || list.length < 8) return false;
  if (isSampleGuestList(list)) return false;

  const threshold = Math.max(8, Math.floor(list.length * 0.6));

  // 1. Cek terhadap primary_guest_records di metadata Supabase Auth
  if (meta) {
    const primary = Array.isArray(meta.primary_guest_records) ? meta.primary_guest_records : [];
    if (primary.length >= 8) {
      const primaryNames = new Set(
        primary.map((g: any) => (g && typeof g.name === 'string' ? g.name.trim().toLowerCase() : '')).filter(Boolean)
      );
      const matchCount = list.filter((g) => primaryNames.has((g.name || '').trim().toLowerCase())).length;
      if (matchCount >= threshold) {
        return true;
      }
    }
  }

  // 2. Cek terhadap legacy keys di browser localStorage
  try {
    for (let i = 0; i < localStorage.length; i++) {
      const key = localStorage.key(i);
      if (
        key &&
        (key.startsWith('guest_records_v2_owner_') ||
          key.startsWith('guest_records_v2_user_') ||
          key.includes('alfredo') ||
          key.includes('yana'))
      ) {
        const raw = localStorage.getItem(key);
        if (raw) {
          try {
            const parsed = JSON.parse(raw);
            if (Array.isArray(parsed) && parsed.length >= 8) {
              const legacyNames = new Set(
                parsed.map((g: any) => (g && typeof g.name === 'string' ? g.name.trim().toLowerCase() : '')).filter(Boolean)
              );
              const matchCount = list.filter((g) => legacyNames.has((g.name || '').trim().toLowerCase())).length;
              if (matchCount >= threshold) {
                return true;
              }
            }
          } catch {}
        }
      }
    }
  } catch {}

  return false;
};

// Kunci penyimpanan lokal yang terisolasi penuh per ID undangan (tanpa key global owner)
export const getGuestStorageKey = (cust: Customer): string =>
  `guest_records_v3_${getCustomerStorageId(cust)}`;

export const getBaseUrlStorageKey = (cust: Customer): string =>
  `base_url_v3_${getCustomerStorageId(cust)}`;

export const getWaTemplateStorageKey = (cust: Customer): string =>
  `wa_template_v3_${getCustomerStorageId(cust)}`;

// Bersihkan kunci-kunci v2 lama yang bocor di localStorage
const purgeLegacyLeakedLocalStorage = (cust: Customer, userId?: string) => {
  try {
    const ownerId = cust.owner_id || userId;
    if (ownerId) {
      localStorage.removeItem(`guest_records_v2_owner_${ownerId}`);
      localStorage.removeItem(`base_url_owner_${ownerId}`);
    }
    if (!isAlfredoYanaCustomer(cust)) {
      if (cust.id) {
        localStorage.removeItem(`guest_records_v2_${cust.id}`);
        localStorage.removeItem(`guest_names_${cust.id}`);
      }
      if (cust.slug) {
        localStorage.removeItem(`guest_records_v2_${cust.slug}`);
        localStorage.removeItem(`guest_names_${cust.slug}`);
      }
      if (ownerId && cust.id) {
        localStorage.removeItem(`guest_records_v2_owner_${ownerId}_${cust.id}`);
      }
      if (ownerId && cust.slug) {
        localStorage.removeItem(`guest_records_v2_owner_${ownerId}_${cust.slug}`);
      }
    }
  } catch {
    // Abaikan error storage
  }
};

// Muat Base URL yang tersimpan khusus untuk dashboard pengantin ini saja
export const loadStoredBaseUrl = (cust: Customer, userId?: string): string => {
  try {
    const key = getBaseUrlStorageKey(cust);
    const savedV3 = localStorage.getItem(key);
    if (savedV3 !== null) {
      // Jika BUKAN Alfredo & Yana tapi URL mengandung alfredo/yana/edo, itu adalah bocoran
      if (!isAlfredoYanaCustomer(cust)) {
        const lower = savedV3.toLowerCase();
        if (lower.includes('alfredo') || lower.includes('yana') || lower.includes('ojoon')) {
          localStorage.removeItem(key);
          return '';
        }
      }
      return savedV3;
    }

    // Migrasi v2 hanya jika milik Alfredo & Yana atau URL memang mengandung slug pasangan ini
    const oldVal =
      localStorage.getItem(`base_url_${cust.id}`) ||
      (cust.slug ? localStorage.getItem(`base_url_${cust.slug}`) : null);

    if (oldVal && oldVal.trim() !== '') {
      const lowerUrl = oldVal.toLowerCase();
      const slugMatch = cust.slug && lowerUrl.includes(cust.slug.toLowerCase());
      if (isAlfredoYanaCustomer(cust) || slugMatch) {
        localStorage.setItem(key, oldVal);
        return oldVal;
      }
    }

    purgeLegacyLeakedLocalStorage(cust, userId);
  } catch (e) {
    console.error('Error loading base url:', e);
  }
  return '';
};

// Simpan Base URL khusus untuk dashboard pengantin ini saja
export const saveBaseUrlForCustomer = (cust: Customer, url: string, _userId?: string) => {
  try {
    localStorage.setItem(getBaseUrlStorageKey(cust), url);
  } catch (e) {
    console.error('Error saving base url:', e);
  }
};

// Muat daftar tamu yang tersimpan di browser khusus untuk dashboard pengantin ini saja
export const loadStoredGuests = (cust: Customer, userId?: string): InvitedGuest[] => {
  try {
    const v3Key = getGuestStorageKey(cust);
    const savedV3 = localStorage.getItem(v3Key);
    if (savedV3 !== null) {
      try {
        const parsed = JSON.parse(savedV3);
        if (Array.isArray(parsed)) {
          // Jika BUKAN Alfredo & Yana, periksa apakah list tersimpan adalah bocoran dari Alfredo & Yana
          if (!isAlfredoYanaCustomer(cust) && isLeakedAlfredoGuestList(parsed)) {
            localStorage.removeItem(v3Key);
            return [];
          }
          return parsed;
        }
      } catch {
        // Abaikan json yang korup
      }
    }

    // Migrasi data lama v2 HANYA untuk dashboard Alfredo & Yana
    if (isAlfredoYanaCustomer(cust)) {
      const ownerId = cust.owner_id || userId;
      const v2Candidates = [
        cust.id ? `guest_records_v2_${cust.id}` : '',
        cust.slug ? `guest_records_v2_${cust.slug}` : '',
        ownerId && cust.id ? `guest_records_v2_owner_${ownerId}_${cust.id}` : '',
        ownerId && cust.slug ? `guest_records_v2_owner_${ownerId}_${cust.slug}` : '',
        ownerId ? `guest_records_v2_owner_${ownerId}` : '',
      ].filter(Boolean);

      for (const k of v2Candidates) {
        const raw = localStorage.getItem(k);
        if (raw) {
          try {
            const parsed = JSON.parse(raw);
            if (Array.isArray(parsed) && parsed.length > 0) {
              localStorage.setItem(v3Key, JSON.stringify(parsed));
              return parsed;
            }
          } catch {
            // Abaikan
          }
        }
      }
    } else {
      // Untuk semua akun/dashboard pengantin lain, bersihkan bocoran data v2
      purgeLegacyLeakedLocalStorage(cust, userId);
    }
  } catch (e) {
    console.error('Error loading guests:', e);
  }

  // Khusus akun demo romeo-juliet sediakan data contoh awal
  if (cust.slug === 'romeo-juliet' || cust.id.includes('demo')) {
    return [
      {
        id: 'demo-1',
        name: 'Rian Pratama',
        phone: '081234567890',
        max_guests: 2,
        category: 'VIP',
        group_name: 'Sahabat Dekat',
        table_id: 'tbl-vip-1',
      },
      {
        id: 'demo-2',
        name: 'Dimas Setiawan',
        phone: '085712345678',
        max_guests: 2,
        category: 'Reguler',
        group_name: 'Teman Kuliah',
        table_id: 'tbl-reg-1',
      },
    ];
  }

  return [];
};

// Simpan daftar tamu khusus untuk dashboard pengantin ini saja ke browser
export const saveGuestsForCustomer = (
  cust: Customer,
  guestList: InvitedGuest[],
  _userId?: string
) => {
  try {
    const jsonStr = JSON.stringify(guestList);
    localStorage.setItem(getGuestStorageKey(cust), jsonStr);
  } catch (e) {
    console.error('Error saving guests:', e);
  }
};

// ==============================================================================
// SINKRONISASI CLOUD TERISOLASI PER CUSTOMER ID (V3)
// ==============================================================================

// Muat daftar tamu langsung dari cloud khusus untuk customer.id ini saja.
// null = GAGAL dibaca (jangan dianggap kosong), [] = benar-benar kosong.
export const loadGuestsFromCloud = async (cust: Customer): Promise<InvitedGuest[] | null> => {
  try {
    const supabase = getSupabase();
    const custId = getCustomerStorageId(cust);
    const sharedConfig = await loadSharedConfigFromCloud(cust);
    const sharedMeta = sharedConfig.guestMeta || {};
    if (sharedConfig.tables && sharedConfig.tables.length > 0) {
      localStorage.setItem(`tables_v3_${custId}`, JSON.stringify(sharedConfig.tables));
    }

    // 1. Baca utama dari tabel public.guests (terfilter ketat berdasarkan customer_id)
    try {
      const { data: dbGuests, error: dbErr } = await supabase
        .from('guests')
        .select('id, name, phone, code, opened_at')
        .eq('customer_id', cust.id)
        .neq('code', RESERVED_CONFIG_CODE);
      if (dbErr || !dbGuests) return null;

      if (dbGuests.length > 0) {
        const localList = loadStoredGuests(cust);
        const localMap = new Map<string, InvitedGuest>();
        localList.forEach((g) => {
          localMap.set(g.name.trim().toLowerCase(), g);
        });

        return dbGuests.map((g: any) => {
          const lowerKey = (g.name || '').trim().toLowerCase();
          const localGuest = localMap.get(lowerKey);
          // Cloud jadi acuan (pengantin & WO bisa beda perangkat). Cari lewat kode dulu agar dua tamu
          // bernama mirip ("vincent" & "Vincent") tidak tertukar; browser hanya cadangan.
          const ext = (g.code ? sharedMeta[g.code] : undefined) || sharedMeta[lowerKey];
          const cloudQuota = decodeGuestQuota(g.code);
          const localQuota = localGuest?.max_guests;
          const resolvedQuota = cloudQuota || ext?.max_guests || localQuota || 2;
          const isGroup =
            g.phone === 'GROUP_WA' || Boolean(localGuest?.is_group) || Boolean(ext?.is_group);
          // Aplikasi QR Check-In hanya menulis seat_numbers ("A1-03, A1-04") saat memindah kursi;
          // jadikan itu acuan agar seat_indices lama tidak membuat posisi kursi melenceng.
          const seatIdxFromCodes = (ext?.seat_numbers || '')
            .split(',')
            .map((s) => parseInt(s.trim().split('-').pop() || '', 10))
            .filter((n) => n > 0);
          return {
            id: g.id || `db-${Date.now()}-${Math.random().toString(36).substring(2, 6)}`,
            name: g.name,
            phone: g.phone === 'GROUP_WA' ? '' : (g.phone || ''),
            code: g.code,
            opened_at: g.opened_at || null,
            max_guests: resolvedQuota,
            category: ext?.category || localGuest?.category || 'Reguler',
            group_name: ext?.group_name ?? localGuest?.group_name ?? '',
            is_group: isGroup,
            table_id: ext ? ext.table_id || '' : localGuest?.table_id ?? '',
            seat_numbers: ext ? ext.seat_numbers : localGuest?.seat_numbers,
            seat_indices: ext
              ? seatIdxFromCodes.length
                ? seatIdxFromCodes
                : ext.seat_indices
              : localGuest?.seat_indices,
            event_filter: (ext?.event_filter || localGuest?.event_filter || 'all') as any,
            hide_gift: ext ? Boolean(ext.hide_gift) : Boolean(localGuest?.hide_gift),
          };
        });
      }
    } catch {
      return null;
    }

    // 2. Fallback migrasi legacy dari user_metadata jika tabel public.guests masih kosong
    try {
      const { data: { session } } = await supabase.auth.getSession();
      const user = session?.user;
      if (user && user.user_metadata) {
        const meta = user.user_metadata;
        const guestRecordsV3 = meta.guest_records_v3;

        if (
          guestRecordsV3 &&
          typeof guestRecordsV3 === 'object' &&
          Object.prototype.hasOwnProperty.call(guestRecordsV3, custId)
        ) {
          const list = guestRecordsV3[custId];
          if (Array.isArray(list) && list.length > 0) {
            if (!isAlfredoYanaCustomer(cust) && isLeakedAlfredoGuestList(list, meta)) {
              localStorage.removeItem(getGuestStorageKey(cust));
              return [];
            }
            const migrated = list.map((g: InvitedGuest) => {
              const ext = sharedMeta[g.name?.trim().toLowerCase()] || (g.code ? sharedMeta[g.code] : undefined);
              return {
                ...g,
                category: g.category || ext?.category || 'Reguler',
                group_name: g.group_name ?? ext?.group_name ?? '',
                table_id: g.table_id ?? ext?.table_id ?? '',
              };
            });
            setSyncedGuests(cust, []);
            await saveGuestsToCloud(cust, migrated);
            return migrated;
          }
        }
      }
    } catch (metaErr) {
      console.warn('Could not read user_metadata:', metaErr);
    }
  } catch (e) {
    console.warn('Error loading guests from cloud:', e);
    return null;
  }
  return [];
};

// Simpan daftar tamu secara permanen khusus untuk customer.id ini saja
const cloudGuestSaveQueues = new Map<string, Promise<boolean>>();

const buildGuestMeta = (g: InvitedGuest): GuestExtendedMeta => ({
  category: g.category || 'Reguler',
  group_name: g.group_name || '',
  is_group: Boolean(g.is_group),
  table_id: g.table_id || '',
  seat_numbers: g.seat_numbers || undefined,
  seat_indices: Array.isArray(g.seat_indices) ? g.seat_indices : undefined,
  max_guests: g.max_guests && g.max_guests > 0 ? g.max_guests : 2,
  event_filter: g.event_filter || 'all',
  hide_gift: g.hide_gift || undefined,
});

/** Hanya kolom meta yang berubah, agar kolom lain (mis. kursi yang baru diatur WO) tidak ikut tertimpa. */
const guestMetaSets = (prev: InvitedGuest | undefined, g: InvitedGuest): GuestMetaSet[] => {
  const full = buildGuestMeta(g);
  const old: Record<string, unknown> = prev ? { ...buildGuestMeta(prev) } : {};
  const meta = Object.fromEntries(
    Object.entries(full).filter(([k, v]) => !prev || JSON.stringify(old[k]) !== JSON.stringify(v))
  ) as GuestExtendedMeta;
  return [
    { key: nameKey(g), from: prev && nameKey(prev), meta, full },
    ...(g.code ? [{ key: g.code, from: prev?.code, meta, full }] : []),
  ];
};

// Daftar terakhir yang diketahui sama dengan cloud, per akun. Simpan = kirim selisih terhadap daftar ini.
const syncedGuests = new Map<string, InvitedGuest[]>();
export const setSyncedGuests = (cust: Customer, list: InvitedGuest[]) =>
  syncedGuests.set(getCustomerStorageId(cust), list);

// Perubahan yang belum sampai ke cloud; dikirim ulang saat halaman dibuka lagi.
const getPendingKey = (cust: Customer) => `guests_pending_v1_${getCustomerStorageId(cust)}`;
type PendingSave = { base: InvitedGuest[]; next: InvitedGuest[] };
export const loadPendingSave = (cust: Customer): PendingSave | null => {
  try {
    const p = JSON.parse(localStorage.getItem(getPendingKey(cust)) || 'null');
    return p && Array.isArray(p.base) && Array.isArray(p.next) ? p : null;
  } catch {
    return null;
  }
};
const storePendingSave = (cust: Customer, pending: PendingSave | null) => {
  try {
    if (pending) localStorage.setItem(getPendingKey(cust), JSON.stringify(pending));
    else localStorage.removeItem(getPendingKey(cust));
  } catch (e) {
    console.warn('Could not store pending guest save:', e);
  }
};

const withValidCode = (g: InvitedGuest): InvitedGuest & { code: string } => {
  const quota = g.max_guests && g.max_guests > 0 ? g.max_guests : 2;
  const ok = g.code && decodeGuestCode(g.code) === g.name.trim() && decodeGuestQuota(g.code) === quota;
  return { ...g, code: ok ? g.code! : encodeGuestCode(g.name, quota) };
};
const nameKey = (g: InvitedGuest) => g.name.trim().toLowerCase();
const chunk = <T,>(list: T[], size: number): T[][] =>
  Array.from({ length: Math.ceil(list.length / size) }, (_, i) => list.slice(i * size, (i + 1) * size));

/**
 * Kirim HANYA tamu yang ditambah, diubah, atau dihapus di perangkat ini.
 * Jangan pernah hapus-semua-lalu-isi-ulang: daftar di perangkat lain bisa lebih baru.
 * Aman diulang; penghapusan dijalankan terakhir agar kegagalan di tengah tidak menghilangkan tamu.
 */
const runSaveGuestsToCloud = async (
  cust: Customer,
  base: InvitedGuest[],
  next: (InvitedGuest & { code: string })[]
): Promise<boolean> => {
  try {
    const supabase = getSupabase();
    const baseById = new Map(base.map((g) => [g.id, g]));
    const nextIds = new Set(next.map((g) => g.id));
    const removed = base.filter((g) => !nextIds.has(g.id));
    const removedOpened = new Map(removed.map((g) => [nameKey(g), g.opened_at]));

    const toRow = (g: InvitedGuest) => ({
      customer_id: cust.id,
      name: g.name,
      phone: g.is_group ? 'GROUP_WA' : g.phone || '',
      code: g.code,
    });
    const rowText = (g: InvitedGuest) => JSON.stringify(toRow(g));
    const metaText = (g: InvitedGuest) => JSON.stringify(buildGuestMeta(g));

    const added = next.filter((g) => !baseById.has(g.id));
    const changed = next.filter((g) => {
      const prev = baseById.get(g.id);
      return prev && (rowText(prev) !== rowText(g) || metaText(prev) !== metaText(g));
    });

    const inserts = [...added];
    for (const g of changed) {
      const prev = baseById.get(g.id)!;
      if (rowText(prev) === rowText(g)) continue;
      const { name, phone, code } = toRow(g);
      const query = supabase.from('guests').update({ name, phone, code }).eq('customer_id', cust.id);
      const { data, error } = await (prev.code ? query.eq('code', prev.code) : query.eq('id', prev.id)).select('id');
      if (error) throw error;
      if (!data?.length) inserts.push(g); // barisnya sudah tidak ada di cloud: isi kembali
    }

    for (const part of chunk(inserts, 200)) {
      const rows = part.map((g) => ({
        ...toRow(g),
        opened_at: g.opened_at || removedOpened.get(nameKey(g)) || null,
      }));
      const { error } = await supabase
        .from('guests')
        .upsert(rows, { onConflict: 'customer_id,code', ignoreDuplicates: true });
      if (error) throw error;
    }

    const usedNames = new Set(next.map(nameKey));
    const usedCodes = new Set(next.map((g) => g.code));
    const staleKeys = [...removed, ...changed.map((g) => baseById.get(g.id)!)]
      .flatMap((g) => [usedNames.has(nameKey(g)) ? '' : nameKey(g), !g.code || usedCodes.has(g.code) ? '' : g.code])
      .filter(Boolean);
    const sets = [...added, ...changed].flatMap((g) => guestMetaSets(baseById.get(g.id), g));
    if (!(await patchGuestMetaInCloud(cust, sets, staleKeys))) return false;

    const removedCodes = removed.map((g) => g.code).filter((c): c is string => Boolean(c) && !usedCodes.has(c!));
    for (const codes of chunk(removedCodes, 50)) {
      const { error } = await supabase
        .from('guests')
        .delete()
        .eq('customer_id', cust.id)
        .neq('code', RESERVED_CONFIG_CODE)
        .in('code', codes);
      if (error) throw error;
    }
    return true;
  } catch (e) {
    console.error('Error saving guests to cloud:', e);
    return false;
  }
};

/** Jalankan penyimpanan cloud satu per satu per akun agar tidak saling menimpa. */
export const enqueueCloudSave = (cust: Customer, task: () => Promise<boolean>): Promise<boolean> => {
  const key = cust.id || cust.slug || 'default';
  const prev = cloudGuestSaveQueues.get(key) || Promise.resolve(true);
  const next = prev.catch(() => true).then(task);
  cloudGuestSaveQueues.set(key, next);
  return next;
};

const latestSaves = new Map<string, InvitedGuest[]>();
export const saveGuestsToCloud = (cust: Customer, guestList: InvitedGuest[]): Promise<boolean> => {
  if (!cust.id || cust.id.includes('demo')) return Promise.resolve(true);
  const key = getCustomerStorageId(cust);
  const next = guestList.map(withValidCode);
  latestSaves.set(key, next);
  storePendingSave(cust, { base: syncedGuests.get(key) ?? [], next });
  return enqueueCloudSave(cust, async () => {
    const ok = await runSaveGuestsToCloud(cust, syncedGuests.get(key) ?? [], next);
    if (ok) {
      syncedGuests.set(key, next);
      // Masih ada simpanan yang lebih baru di antrean? Simpan selisih sisanya saja.
      const latest = latestSaves.get(key)!;
      storePendingSave(cust, latest === next ? null : { base: next, next: latest });
    }
    return ok;
  });
};

/** Tunggu antrean simpan, kirim ulang yang tertunda, lalu baca cloud. null = gagal, daftar layar dipertahankan. */
const syncAndLoadGuests = async (cust: Customer): Promise<InvitedGuest[] | null> => {
  const key = cust.id || cust.slug || 'default';
  for (;;) {
    await cloudGuestSaveQueues.get(key);
    const pending = loadPendingSave(cust);
    if (pending) {
      setSyncedGuests(cust, pending.base);
      if (!(await saveGuestsToCloud(cust, pending.next))) return null;
    }
    const before = cloudGuestSaveQueues.get(key);
    const list = await loadGuestsFromCloud(cust);
    // Ada tamu ditambah/diubah selagi memuat → baca ulang agar tidak hilang dari layar
    if (cloudGuestSaveQueues.get(key) === before) return list;
  }
};

export interface SeatingState extends FloorPlan {
  guests: InvitedGuest[];
}

/**
 * Simpan perubahan meja, denah & kursi saja (selisih terhadap `baseline`): hanya baris konfigurasi yang
 * diperbarui. Baris tamu (nama, nomor, kode, opened_at) tidak disentuh.
 */
export const saveSeatingToCloud = (
  cust: Customer,
  baseline: { current: SeatingState },
  next: SeatingState
): Promise<boolean> =>
  enqueueCloudSave(cust, async () => {
    const base = baseline.current;
    const baseById = new Map(base.guests.map((g) => [g.id, g]));
    const sets = next.guests
      .filter((g) => {
        const prev = baseById.get(g.id);
        return !prev || JSON.stringify(buildGuestMeta(prev)) !== JSON.stringify(buildGuestMeta(g));
      })
      .flatMap((g) => guestMetaSets(baseById.get(g.id), g));
    const ok = await saveFloorPlanToCloud(cust, base, next, sets);
    if (ok) baseline.current = next;
    return ok;
  });

export const loadBaseUrlFromCloud = async (cust: Customer): Promise<string | null> => {
  try {
    const supabase = getSupabase();
    const custId = getCustomerStorageId(cust);
    const { data: { user } } = await supabase.auth.getUser();
    const meta = user?.user_metadata;
    if (!meta) return null;

    if (
      meta.base_urls_v3 &&
      typeof meta.base_urls_v3 === 'object' &&
      typeof meta.base_urls_v3[custId] === 'string'
    ) {
      const saved = meta.base_urls_v3[custId];
      // Jika BUKAN Alfredo & Yana tapi URL mengandung alfredo/yana/edo, bersihkan
      if (!isAlfredoYanaCustomer(cust)) {
        const lower = saved.toLowerCase();
        if (lower.includes('alfredo') || lower.includes('yana') || lower.includes('ojoon')) {
          await saveBaseUrlToCloud(cust, '');
          return '';
        }
      }
      return saved;
    }

    // Migrasi v2 hanya jika milik Alfredo & Yana atau URL sesuai dengan slug pasangan ini
    if (meta.base_urls && typeof meta.base_urls === 'object') {
      const oldUrl = meta.base_urls[cust.id] || (cust.slug ? meta.base_urls[cust.slug] : null);
      if (typeof oldUrl === 'string' && oldUrl.trim() !== '') {
        const slugMatch = cust.slug && oldUrl.toLowerCase().includes(cust.slug.toLowerCase());
        if (isAlfredoYanaCustomer(cust) || slugMatch) {
          await saveBaseUrlToCloud(cust, oldUrl);
          return oldUrl;
        }
      }
    }
  } catch {}
  return null;
};

export const saveBaseUrlToCloud = async (cust: Customer, url: string) => {
  try {
    const supabase = getSupabase();
    const custId = getCustomerStorageId(cust);
    const { data: { user } } = await supabase.auth.getUser();
    if (user) {
      const meta = user.user_metadata || {};
      const baseUrlsV3 =
        meta.base_urls_v3 && typeof meta.base_urls_v3 === 'object' ? meta.base_urls_v3 : {};
      const { error: updErr } = await supabase.auth.updateUser({
        data: {
          ...meta,
          base_urls_v3: {
            ...baseUrlsV3,
            [custId]: url,
          },
        },
      });
      if (updErr) {
        console.warn('[saveBaseUrlToCloud] Error updating user metadata:', updErr.message);
      }
    }
  } catch {}
};

export const loadWaTemplateFromCloud = async (cust: Customer): Promise<string | null> => {
  try {
    const supabase = getSupabase();
    const custId = getCustomerStorageId(cust);
    const { data: { user } } = await supabase.auth.getUser();
    const meta = user?.user_metadata;
    if (meta?.wa_templates_v3 && typeof meta.wa_templates_v3[custId] === 'string') {
      return normalizeLineBreaks(meta.wa_templates_v3[custId]);
    }
  } catch {}
  return null;
};

export const saveWaTemplateToCloud = async (cust: Customer, template: string) => {
  try {
    const supabase = getSupabase();
    const custId = getCustomerStorageId(cust);
    const normalizedTemplate = normalizeLineBreaks(template);
    const { data: { user } } = await supabase.auth.getUser();
    if (user) {
      const meta = user.user_metadata || {};
      const templatesV3 =
        meta.wa_templates_v3 && typeof meta.wa_templates_v3 === 'object'
          ? meta.wa_templates_v3
          : {};
      await supabase.auth.updateUser({
        data: {
          ...meta,
          wa_templates_v3: {
            ...templatesV3,
            [custId]: normalizedTemplate,
          },
        },
      });
    }
  } catch {}
};

export const GuestLinksTab: React.FC<GuestLinksTabProps> = ({
  customer,
  userEmail,
  userId,
  hasQrCheckin = isQrCheckinEnabled(customer),
  hasTableManagement = isTableManagementEnabled(customer),
  hasGuestCategory = isGuestCategoryEnabled(customer),
  hasEventFilter = isEventFilterEnabled(customer),
}) => {
  const codesStorageKey = `guest_codes_${customer.id}`;
  const templateStorageKey = getWaTemplateStorageKey(customer);
  const linkFormatStorageKey = `link_format_${customer.id}`;

  const previewBaseUrl = getBaseUrlPreviewFormat(customer);

  // Tur panduan: tampil otomatis sekali untuk tiap akun, bisa diulang lewat tombol "Lihat Panduan".
  // shortcut: tanda "sudah dilihat" disimpan per browser (localStorage), bukan di akun cloud.
  const tourSeenKey = `joyever_tour_tautan_v1_${userId || customer.id}`;
  const [showTour, setShowTour] = useState(false);
  useEffect(() => {
    // Dari tombol "Mulai Panduan" (Tutorial) tur selalu tampil, walau sudah pernah dilihat
    const fromTutorial = sessionStorage.getItem(TOUR_START_KEY) === '1';
    if (!fromTutorial && localStorage.getItem(tourSeenKey)) return;
    const t = setTimeout(() => {
      sessionStorage.removeItem(TOUR_START_KEY); // hapus di sini, bukan di awal: efek bisa jalan 2x (StrictMode)
      setShowTour(true);
    }, 500); // tunggu tata letak selesai
    return () => clearTimeout(t);
  }, [tourSeenKey]);
  const closeTour = () => {
    localStorage.setItem(tourSeenKey, '1');
    setShowTour(false);
  };

  // Status sinkronisasi ke akun Supabase Cloud
  const [syncStatus, setSyncStatus] = useState<'synced' | 'saving' | 'offline'>('synced');

  // Initial guest list loader tersimpan khusus per customer.id
  const [guests, setGuests] = useState<InvitedGuest[]>(() =>
    loadStoredGuests(customer, userId || undefined)
  );

  // Base URL text box
  const [baseUrl, setBaseUrl] = useState<string>(() =>
    loadStoredBaseUrl(customer, userId || undefined) || previewBaseUrl
  );

  const [linkFormat, setLinkFormat] = useState<'random' | 'named'>(() => {
    return (localStorage.getItem(linkFormatStorageKey) as 'random' | 'named') || 'random';
  });

  const [waTemplate, setWaTemplate] = useState<string>(() => {
    return normalizeLineBreaks(localStorage.getItem(templateStorageKey) || DEFAULT_WA_TEMPLATE);
  });

  // Modal & Form States
  const [showAddModal, setShowAddModal] = useState<boolean>(false);
  const [showBatchModal, setShowBatchModal] = useState<boolean>(false);
  const [showTemplateModal, setShowTemplateModal] = useState<boolean>(false);
  const [showSettingsModal, setShowSettingsModal] = useState<boolean>(false);

  const [editingGuest, setEditingGuest] = useState<InvitedGuest | null>(null);
  const [qrPreviewGuest, setQrPreviewGuest] = useState<any | null>(null);

  // Tables list for assigning guests to tables
  const [tables, setTables] = useState<WeddingTable[]>(() => loadStoredTables(customer));

  // Quick Inline Add in Step 1
  const [quickName, setQuickName] = useState<string>('');
  const [quickPhone, setQuickPhone] = useState<string>('');
  const [quickIsGroup, setQuickIsGroup] = useState<boolean>(false);
  const [quickMaxGuests, setQuickMaxGuests] = useState<number | ''>(2);
  const [quickIsCustomPax, setQuickIsCustomPax] = useState<boolean>(false);
  const [quickCategory, setQuickCategory] = useState<GuestCategory>('Reguler');
  const [quickTableId, setQuickTableId] = useState<string>('');
  const [quickEventFilter, setQuickEventFilter] = useState<string>('all');
  const [quickHideGift, setQuickHideGift] = useState(false);
  const giftFilterOn =
    GIFT_FILTER_CUSTOMERS.includes(customer.id) || GIFT_FILTER_CUSTOMERS.includes(customer.slug || '');
  const [eventSessions, setEventSessions] = useState<EventSessionItem[]>(() =>
    loadStoredEventSessions(customer)
  );
  const [showEventModal, setShowEventModal] = useState<boolean>(false);
  const [editingSessions, setEditingSessions] = useState<EventSessionItem[]>([]);

  // Active QR Check-In Feature Flag
  const [activeQrCheckin, setActiveQrCheckin] = useState<boolean>(() => {
    return Boolean(hasQrCheckin || isQrCheckinEnabled(customer));
  });

  useEffect(() => {
    setActiveQrCheckin(Boolean(hasQrCheckin || isQrCheckinEnabled(customer)));
  }, [hasQrCheckin, customer]);

  // Active Guest Category (VIP / VVIP / Reguler) Feature Flag
  const [activeGuestCategory, setActiveGuestCategory] = useState<boolean>(() => {
    return Boolean(hasGuestCategory || isGuestCategoryEnabled(customer));
  });

  useEffect(() => {
    setActiveGuestCategory(Boolean(hasGuestCategory || isGuestCategoryEnabled(customer)));
  }, [hasGuestCategory, customer]);

  // Active Event Filter Feature Flag
  const [activeEventFilter, setActiveEventFilter] = useState<boolean>(() => {
    return Boolean(hasEventFilter || isEventFilterEnabled(customer));
  });

  useEffect(() => {
    setActiveEventFilter(Boolean(hasEventFilter || isEventFilterEnabled(customer)));
  }, [hasEventFilter, customer]);

  useEffect(() => {
    const handleFeatureEvent = (e: Event) => {
      const customEvent = e as CustomEvent;
      if (customEvent.detail) {
        const { customerId, slug, feature, enabled } = customEvent.detail;
        if (customerId === customer.id || slug === customer.slug || !customerId) {
          if (feature === 'eventFilter') {
            setActiveEventFilter(Boolean(enabled));
          } else if (feature === 'guestCategory') {
            setActiveGuestCategory(Boolean(enabled));
          } else if (feature === 'qrCheckin') {
            setActiveQrCheckin(Boolean(enabled));
          }
        }
      }
    };
    window.addEventListener('joyever:feature-toggled', handleFeatureEvent);
    return () => window.removeEventListener('joyever:feature-toggled', handleFeatureEvent);
  }, [customer.id, customer.slug]);

  // Form Fields for Add / Edit modal
  const [inputName, setInputName] = useState<string>('');
  const [inputPhone, setInputPhone] = useState<string>('');
  const [inputIsGroup, setInputIsGroup] = useState<boolean>(false);
  const [inputMaxGuests, setInputMaxGuests] = useState<number | ''>(2);
  const [inputIsCustomPax, setInputIsCustomPax] = useState<boolean>(false);
  const [inputCategory, setInputCategory] = useState<GuestCategory>('Reguler');
  const [inputTableId, setInputTableId] = useState<string>('');
  const [inputEventFilter, setInputEventFilter] = useState<string>('all');
  const [formError, setFormError] = useState<string | null>(null);

  // Batch Import Text & Options
  const [batchText, setBatchText] = useState<string>('');
  const [batchEventFilter, setBatchEventFilter] = useState<string>('all');
  const [batchHideGift, setBatchHideGift] = useState(false);
  const [replaceExisting, setReplaceExisting] = useState<boolean>(false);

  // Search & Filter
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [filterCategory, setFilterCategory] = useState<'all' | GuestCategory>('all');

  // RSVP Status Check
  const [existingRsvps, setExistingRsvps] = useState<Rsvp[]>([]);
  const [loadingRsvps, setLoadingRsvps] = useState<boolean>(false);
  const [copiedId, setCopiedId] = useState<string | null>(null);

  // Sinkronisasi data lokal & cloud secara otomatis saat customer dipilih/berubah
  useEffect(() => {
    let isCancelled = false;
    const currentTemplateKey = getWaTemplateStorageKey(customer);

    // 1. Muat data lokal seketika dari cache browser (terisolasi per customer.id)
    const pending = loadPendingSave(customer);
    const localGuests = pending?.next ?? loadStoredGuests(customer, userId || undefined);
    setGuests(localGuests);
    setSyncedGuests(customer, pending?.base ?? localGuests);
    if (pending) setSyncStatus('saving');
    setTables(loadStoredTables(customer));
    setEventSessions(loadStoredEventSessions(customer));

    const localUrl = loadStoredBaseUrl(customer, userId || undefined);
    setBaseUrl(localUrl || getBaseUrlPreviewFormat(customer));

    const localTemplate = normalizeLineBreaks(
      localStorage.getItem(currentTemplateKey) || DEFAULT_WA_TEMPLATE
    );
    setWaTemplate(localTemplate);

    // 2. Sinkronkan dengan Supabase Cloud khusus untuk customer.id ini
    const syncFromCloud = async () => {
      try {
        const sharedConfig = await loadSharedConfigFromCloud(customer);
        if (!isCancelled && typeof sharedConfig.qrCheckinEnabled === 'boolean') {
          setActiveQrCheckin(sharedConfig.qrCheckinEnabled);
        }
        if (!isCancelled && Array.isArray(sharedConfig.eventSessions)) {
          setEventSessions(sharedConfig.eventSessions);
        }
        if (!isCancelled && typeof sharedConfig.eventFilterEnabled === 'boolean') {
          setActiveEventFilter(sharedConfig.eventFilterEnabled);
        }
        if (!isCancelled && typeof sharedConfig.guestCategoryEnabled === 'boolean') {
          setActiveGuestCategory(sharedConfig.guestCategoryEnabled);
        }

        const cloudGuests = await syncAndLoadGuests(customer);
        if (isCancelled) return;
        setTables(loadStoredTables(customer));

        if (cloudGuests === null) {
          // Gagal memuat: tetap tampilkan daftar di perangkat ini, JANGAN unggah ke cloud
          setSyncStatus('offline');
        } else if (cloudGuests.length > 0) {
          setSyncedGuests(customer, cloudGuests);
          let needsCloudCodeSync = false;
          const normalizedCloudGuests = cloudGuests.map((g) => {
            const cleanName = (g.name || '').trim();
            const quota = g.max_guests && g.max_guests > 0 ? g.max_guests : 2;
            if (
              !g.code ||
              decodeGuestCode(g.code) !== cleanName ||
              decodeGuestQuota(g.code) !== quota
            ) {
              needsCloudCodeSync = true;
              return { ...g, max_guests: quota, code: encodeGuestCode(cleanName, quota) };
            }
            return { ...g, max_guests: quota };
          });
          setGuests(normalizedCloudGuests);
          saveGuestsForCustomer(customer, normalizedCloudGuests, userId || undefined);
          if (needsCloudCodeSync) {
            await saveGuestsToCloud(customer, normalizedCloudGuests);
          }
          setSyncStatus('synced');
        } else if (localGuests.length > 0 && !isSampleGuestList(localGuests)) {
          // Ada data lokal v3 untuk customer ini tapi di cloud belum ada, upload ke cloud
          setSyncStatus('saving');
          setSyncedGuests(customer, []);
          const ok = await saveGuestsToCloud(customer, localGuests);
          if (!isCancelled) setSyncStatus(ok ? 'synced' : 'offline');
        } else {
          setSyncedGuests(customer, []);
          setGuests([]);
          saveGuestsForCustomer(customer, [], userId || undefined);
          setSyncStatus('synced');
        }

        const cloudUrl = await loadBaseUrlFromCloud(customer);
        if (!isCancelled && cloudUrl) {
          setBaseUrl(cloudUrl);
          saveBaseUrlForCustomer(customer, cloudUrl, userId || undefined);
        } else if (localUrl) {
          await saveBaseUrlToCloud(customer, localUrl);
        }

        const cloudTemplate = await loadWaTemplateFromCloud(customer);
        if (!isCancelled && cloudTemplate) {
          const normalizedCloud = normalizeLineBreaks(cloudTemplate);
          setWaTemplate(normalizedCloud);
          localStorage.setItem(currentTemplateKey, normalizedCloud);
        } else if (localTemplate && localTemplate !== normalizeLineBreaks(DEFAULT_WA_TEMPLATE)) {
          await saveWaTemplateToCloud(customer, localTemplate);
        }
      } catch (err) {
        console.warn('Sync cloud error:', err);
      }
    };

    syncFromCloud();

    return () => {
      isCancelled = true;
    };
  }, [customer.id, customer.slug, customer.owner_id, userId]);

  // Fungsi terpusat: Perbarui tamu di state, localStorage, dan akun Supabase Cloud
  const updateAndPersistGuests = useCallback(
    async (nextList: InvitedGuest[]) => {
      setGuests(nextList);
      saveGuestsForCustomer(customer, nextList, userId || undefined);
      setSyncStatus('saving');
      const ok = await saveGuestsToCloud(customer, nextList);
      setSyncStatus(ok ? 'synced' : 'offline');
      if (!ok) {
        showToast('Belum tersimpan ke akun. Cek internet, lalu muat ulang halaman ini. Perubahan Anda akan dikirim ulang.', 'error');
      }
    },
    [customer, userId]
  );

  const baseUrlDebounceRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const handleBaseUrlChange = (val: string) => {
    setBaseUrl(val);
    saveBaseUrlForCustomer(customer, val, userId || undefined);

    if (baseUrlDebounceRef.current) {
      clearTimeout(baseUrlDebounceRef.current);
    }
    baseUrlDebounceRef.current = setTimeout(() => {
      saveBaseUrlToCloud(customer, val);
    }, 1500);
  };

  const handleBaseUrlBlur = () => {
    if (baseUrlDebounceRef.current) {
      clearTimeout(baseUrlDebounceRef.current);
    }
    saveBaseUrlToCloud(customer, baseUrl);
  };

  useEffect(() => {
    localStorage.setItem(linkFormatStorageKey, linkFormat);
  }, [linkFormatStorageKey, linkFormat]);

  // Batas perangkat (undangan pribadi): 0 = nonaktif. Saat aktif, hanya link berkode yang berlaku.
  const [guestOpensMap, setGuestOpensMap] = useState<Map<string, string>>(new Map());
  const [deviceLimit, setDeviceLimit] = useState(0);
  const [deviceCounts, setDeviceCounts] = useState<Map<string, number>>(new Map());
  const fetchDeviceCounts = useCallback(async () => {
    if (!customer?.id || customer.id.includes('demo')) return;
    const { data, error } = await getSupabase()
      .from('guest_devices')
      .select('guest_code')
      .eq('customer_id', customer.id);
    if (error || !Array.isArray(data)) return; // tabel belum dibuat → abaikan
    const map = new Map<string, number>();
    data.forEach((r: { guest_code: string }) => map.set(r.guest_code, (map.get(r.guest_code) || 0) + 1));
    setDeviceCounts(map);
  }, [customer?.id]);

  useEffect(() => {
    let alive = true;
    loadDeviceLimitFromCloud(customer).then((n) => alive && setDeviceLimit(n));
    return () => {
      alive = false;
    };
  }, [customer]);

  useEffect(() => {
    if (deviceLimit > 0 && linkFormat === 'named') setLinkFormat('random');
  }, [deviceLimit, linkFormat]);

  // Muat ulang hitungan HP: saat diaktifkan, saat tab dibuka lagi, dan saat ada tamu baru membuka undangan
  useEffect(() => {
    if (deviceLimit === 0) return;
    fetchDeviceCounts();
    const onVisible = () => document.visibilityState === 'visible' && fetchDeviceCounts();
    document.addEventListener('visibilitychange', onVisible);
    return () => document.removeEventListener('visibilitychange', onVisible);
  }, [deviceLimit, fetchDeviceCounts, guestOpensMap]);

  const handleDeviceLimitChange = async (next: number) => {
    if (next === deviceLimit) return;
    if (
      next > 0 &&
      linkFormat === 'named' &&
      !window.confirm(
        'Anda sedang memakai Link Nama.\n\nLink Nama yang sudah terlanjur dikirim tidak bisa dibuka lagi. Setelah ini, kirim ulang link baru ke tamu tersebut. Lanjutkan?'
      )
    ) {
      return;
    }
    const prev = deviceLimit;
    setDeviceLimit(next);
    const ok = await enqueueCloudSave(customer, () => saveDeviceLimitToCloud(customer, next));
    if (ok) {
      showToast(next === 0 ? 'Link undangan tidak lagi dibatasi.' : `Setiap link tamu kini hanya bisa dibuka di ${next} HP.`, 'success');
    } else {
      setDeviceLimit(prev);
      showToast('Gagal menyimpan. Periksa koneksi internet lalu coba lagi.', 'error');
    }
  };

  const handleResetDevices = async (guestName: string, code: string) => {
    if (!deviceCounts.get(code)) {
      showToast(`${guestName} belum membuka undangan di HP mana pun, jadi belum perlu direset.`, 'info');
      return;
    }
    if (!window.confirm(`Reset akses ${guestName}?\n\n${guestName} bisa membuka undangan lagi dari HP mana pun (sesuai batas).`)) return;
    const { error } = await getSupabase()
      .from('guest_devices')
      .delete()
      .eq('customer_id', customer.id)
      .eq('guest_code', code);
    if (error) {
      showToast('Gagal mereset. Coba lagi.', 'error');
      return;
    }
    showToast(`Akses ${guestName} sudah dibuka kembali.`, 'success');
    fetchDeviceCounts();
  };

  const [filterStatus, setFilterStatus] = useState<'all' | 'unopened' | 'opened' | 'rsvped'>('all');

  // Fetch RSVPs to match confirmation status
  const fetchExistingRsvps = useCallback(async () => {
    if (!customer?.id) return;
    setLoadingRsvps(true);
    try {
      const supabase = getSupabase();
      const { data, error } = await supabase
        .from('rsvps')
        .select('id, name, guest_param, attendance, guests, created_at')
        .eq('customer_id', customer.id);

      if (error) {
        console.error('Error fetching RSVPs for links matching:', error.message);
        return;
      }
      setExistingRsvps((data as Rsvp[]) || []);
    } catch (err) {
      console.error('Error:', err);
    } finally {
      setLoadingRsvps(false);
    }
  }, [customer?.id]);

  // Fetch guest opened timestamps from public.guests table. Setelah pemuatan pertama, hanya yang baru dibuka.
  const lastOpenRef = useRef<{ id: string; at: string }>({ id: '', at: '' });
  const fetchGuestOpens = useCallback(async () => {
    if (!customer?.id) return;
    const since = lastOpenRef.current.id === customer.id ? lastOpenRef.current.at : '';
    try {
      const supabase = getSupabase();
      const query = supabase
        .from('guests')
        .select('name, code, opened_at')
        .eq('customer_id', customer.id)
        .neq('code', RESERVED_CONFIG_CODE);
      const { data, error } = await (since ? query.gt('opened_at', since) : query.not('opened_at', 'is', null));

      if (!error && Array.isArray(data) && (data.length > 0 || !since)) {
        lastOpenRef.current = {
          id: customer.id,
          at: data.reduce((max: string, row: any) => (row.opened_at > max ? row.opened_at : max), since),
        };
        setGuestOpensMap((prev) => {
          const map = new Map<string, string>(since ? prev : []);
          data.forEach((row: any) => {
            if (row.code) map.set(row.code, row.opened_at);
            if (row.name) map.set(row.name.trim().toLowerCase(), row.opened_at);
          });
          return map;
        });
      }
    } catch (err) {
      console.warn('Error fetching guest opens:', err);
    }
  }, [customer?.id]);

  useEffect(() => {
    fetchExistingRsvps();
  }, [fetchExistingRsvps]);
  useRsvpRefresh(customer?.id, fetchExistingRsvps);

  // Status "dibuka": cek tiap menit selagi halaman dilihat (tanpa realtime tabel guests, karena
  // setiap perubahan di sana ikut mengirim seluruh isi konfigurasi ke semua perangkat)
  useEffect(() => {
    fetchGuestOpens();
    const check = () => {
      if (!document.hidden) fetchGuestOpens();
    };
    const timer = window.setInterval(check, 60_000);
    document.addEventListener('visibilitychange', check);
    return () => {
      clearInterval(timer);
      document.removeEventListener('visibilitychange', check);
    };
  }, [fetchGuestOpens]);

  // Enriched Guests with generated links, codes, and RSVP status
  const enrichedGuests = useMemo(() => {
    let savedCodes: Record<string, string> = {};
    try {
      savedCodes = JSON.parse(localStorage.getItem(codesStorageKey) || '{}');
    } catch {
      savedCodes = {};
    }

    let codesUpdated = false;
    const currentCodes: Record<string, string> = { ...savedCodes };

    const isValidGuestCode = (c: string | undefined, cleanName: string, quota: number): boolean => {
      if (!c) return false;
      return decodeGuestCode(c) === cleanName && decodeGuestQuota(c) === quota;
    };

    guests.forEach((g) => {
      const cleanName = g.name.trim();
      const quota = g.max_guests && g.max_guests > 0 ? g.max_guests : 2;
      if (isValidGuestCode(g.code, cleanName, quota)) {
        if (currentCodes[cleanName] !== g.code) {
          currentCodes[cleanName] = g.code!;
          codesUpdated = true;
        }
      } else if (!isValidGuestCode(currentCodes[cleanName], cleanName, quota)) {
        currentCodes[cleanName] = encodeGuestCode(cleanName, quota);
        codesUpdated = true;
      }
    });

    if (codesUpdated) {
      localStorage.setItem(codesStorageKey, JSON.stringify(currentCodes));
    }

    const invitedCodes = new Set<string>();
    const invitedNames = new Set<string>();
    guests.forEach((g) => {
      const cleanName = g.name.trim();
      const lowerN = cleanName.toLowerCase();
      if (lowerN) invitedNames.add(lowerN);
      const resolvedCode = currentCodes[cleanName] || g.code;
      if (resolvedCode) invitedCodes.add(resolvedCode.trim().toLowerCase());
    });

    const rsvpByParam = new Map<string, Rsvp>();
    const rsvpBySafeExactName = new Map<string, Rsvp>();
    existingRsvps.forEach((r) => {
      const gp = (r.guest_param || '').trim().toLowerCase();
      if (gp.startsWith('group:')) return;
      if (gp && !rsvpByParam.has(gp)) {
        rsvpByParam.set(gp, r);
      }
      if (r.name) {
        const rName = r.name.trim().toLowerCase();
        const decodedGp = gp ? (decodeGuestCode((r.guest_param || '').trim()) || '').trim().toLowerCase() : '';
        const boundToOtherGuest =
          Boolean(gp) &&
          gp !== rName &&
          (invitedCodes.has(gp) || invitedNames.has(gp) || (Boolean(decodedGp) && decodedGp !== rName));
        if (!boundToOtherGuest && !rsvpBySafeExactName.has(rName)) {
          rsvpBySafeExactName.set(rName, r);
        }
      }
    });

    let cleanBase = baseUrl.trim().replace(/\/+$/, '');
    if (cleanBase && !cleanBase.startsWith('http://') && !cleanBase.startsWith('https://')) {
      cleanBase = `https://${cleanBase}`;
    }
    const effectiveBase = cleanBase || previewBaseUrl.replace(/\/+$/, '');

    const tableMap = new Map<string, WeddingTable>();
    tables.forEach((t) => tableMap.set(t.id, t));

    return guests.map((guest) => {
      const cleanName = guest.name.trim();
      const quota = guest.max_guests && guest.max_guests > 0 ? guest.max_guests : 2;
      const code = currentCodes[cleanName] || guest.code || encodeGuestCode(cleanName, quota);
      const separator = effectiveBase.includes('?') ? '&' : '?';

      // Link acak kini murni kode rahasia (?c=...) tanpa membocorkan parameter &pax=
      const eventParam = activeEventFilter
        ? formatEventFilterParam(guest.event_filter, eventSessions)
        : '';

      // Hanya tambahkan kode kategori singkat (&k=v / &k=vv) bila fitur Kategori Tamu aktif dan bukan Reguler
      const categoryParam =
        activeGuestCategory && guest.category && guest.category !== 'Reguler'
          ? guest.category === 'VVIP'
            ? '&k=vv'
            : guest.category === 'VIP'
            ? '&k=v'
            : ''
          : '';

      const groupParam = guest.is_group ? '&g=1' : '';
      const link =
        linkFormat === 'random'
          ? `${effectiveBase}${separator}c=${code}${groupParam}${eventParam}${categoryParam}`
          : `${effectiveBase}${separator}to=${encodeURIComponent(guest.name).replace(/%20/g, '+')}&pax=${quota}${groupParam}${eventParam}${categoryParam}`;

      const lowerName = guest.name.trim().toLowerCase();
      const lowerCode = code.toLowerCase();

      // Match all RSVPs belonging to this group if guest.is_group is true
      const groupRsvps: Rsvp[] = guest.is_group
        ? existingRsvps.filter((r) => {
            const gp = (r.guest_param || '').trim().toLowerCase();
            return (
              gp === `group:${lowerName}` ||
              gp === lowerCode ||
              gp === lowerName
            );
          })
        : [];

      const rsvpRow = guest.is_group
        ? groupRsvps[0]
        : rsvpByParam.get(lowerCode) ||
          rsvpByParam.get(lowerName) ||
          rsvpBySafeExactName.get(lowerName);

      const isRsvped = guest.is_group ? groupRsvps.length > 0 : Boolean(rsvpRow);
      const totalGroupPax = guest.is_group
        ? groupRsvps.reduce((sum, r) => sum + (r.attendance === 'tidak_hadir' ? 0 : (Number(r.guests) || 1)), 0)
        : 0;

      const openedAt = guest.opened_at || guestOpensMap.get(code) || guestOpensMap.get(lowerName) || null;
      const isOpened = Boolean(openedAt);

      const status: 'rsvped' | 'opened' | 'unopened' = isRsvped ? 'rsvped' : isOpened ? 'opened' : 'unopened';
      const category: GuestCategory = guest.category || 'Reguler';
      const assignedTable = guest.table_id ? tableMap.get(guest.table_id) || null : null;
      const passId = generateGuestPassId(cleanName, customer.slug || customer.couple_names);

      return {
        ...guest,
        code,
        link,
        isRsvped,
        isOpened,
        openedAt,
        openedAtFormatted: formatOpenedTime(openedAt),
        status,
        rsvpAttendance: rsvpRow?.attendance || null,
        rsvpGuests: guest.is_group ? totalGroupPax : (rsvpRow?.guests || null),
        groupRsvps,
        max_guests: quota,
        category,
        assignedTable,
        passId,
      };
    });
  }, [guests, tables, baseUrl, previewBaseUrl, existingRsvps, guestOpensMap, linkFormat, codesStorageKey, activeEventFilter, activeGuestCategory, eventSessions]);

  // Filtered guest list based on search, phone filter, category, and 3-state status
  const filteredGuests = useMemo(() => {
    return enrichedGuests.filter((g) => {
      const query = searchQuery.trim().toLowerCase();
      const matchSearch =
        !query ||
        g.name.toLowerCase().includes(query) ||
        g.phone.toLowerCase().includes(query) ||
        normalizePhoneNumber(g.phone).includes(query) ||
        (g.group_name && g.group_name.toLowerCase().includes(query)) ||
        (g.passId && g.passId.toLowerCase().includes(query));

      const matchCategory = filterCategory === 'all' || g.category === filterCategory;

      const matchStatus =
        filterStatus === 'all' ||
        (filterStatus === 'unopened' && g.status === 'unopened') ||
        (filterStatus === 'opened' && g.status === 'opened') ||
        (filterStatus === 'rsvped' && g.status === 'rsvped');

      return matchSearch && matchCategory && matchStatus;
    });
  }, [enrichedGuests, searchQuery, filterCategory, filterStatus]);

  const totalGuests = guests.length;
  const unopenedCount = useMemo(() => {
    return enrichedGuests.filter((g) => g.status === 'unopened').length;
  }, [enrichedGuests]);
  const openedCount = useMemo(() => {
    return enrichedGuests.filter((g) => g.status === 'opened').length;
  }, [enrichedGuests]);
  const rsvpedCount = useMemo(() => {
    return enrichedGuests.filter((g) => g.status === 'rsvped').length;
  }, [enrichedGuests]);

  // Clipboard Helpers
  const copyToClipboard = async (text: string, id: string) => {
    const ok = await copyTextSafe(text);
    if (!ok) {
      showToast('Gagal menyalin otomatis. Silakan tahan teks link untuk menyalin.', 'error');
      return;
    }
    setCopiedId(id);
    showToast('Tautan undangan berhasil disalin!', 'success');
    setTimeout(() => setCopiedId(null), 2000);
  };

  const handleCopyAllLinks = async () => {
    if (enrichedGuests.length === 0) return;
    const rawHost = baseUrl.trim().replace(/^https?:\/\//i, '').split(/[/?#]/)[0].trim();
    const validCustomHost =
      rawHost && rawHost.includes('.') && rawHost !== 'joyever.id' && rawHost !== 'www.joyever.id'
        ? rawHost
        : '';
    const invitationHost =
      customer.domain ||
      validCustomHost ||
      (customer.slug ? `${customer.slug}.joyever.id` : 'demo-joyfulday.joyever.id');

    const formatted = enrichedGuests
      .map((g) => {
        if (activeQrCheckin) {
          if (g.is_group) {
            return `${g.name}: ${g.link}`;
          }
          const qrBarcodeUrl = buildGuestQrPayload({
            coupleNames: customer.couple_names,
            slug: customer.slug,
            guestName: g.name,
            code: g.code,
            passId: g.passId,
            maxGuests: g.max_guests,
            category: g.category,
            tableName: g.assignedTable?.name,
            invitationLink: invitationHost,
          });
          return `${g.name}: ${g.link}\nQR CODE: ${qrBarcodeUrl}`;
        }
        const phoneStr = g.phone ? ` (${formatPhoneNumber(g.phone)})` : '';
        return `${g.name}${phoneStr}: ${g.link}`;
      })
      .join('\n\n');
    const ok = await copyTextSafe(formatted);
    if (!ok) {
      showToast('Gagal menyalin daftar tautan di browser ini.', 'error');
      return;
    }
    showToast(
      activeQrCheckin
        ? `Berhasil menyalin ${enrichedGuests.length} tautan undangan & QR Code ke clipboard!`
        : `Berhasil menyalin ${enrichedGuests.length} tautan tamu ke clipboard!`,
      'success'
    );
  };

  // WhatsApp Direct Link Generator
  const generateWhatsAppUrl = (name: string, phone: string, link: string) => {
    const cleanGuestName = normalizeLineBreaks(name).trim();
    const text = normalizeLineBreaks(
      normalizeLineBreaks(waTemplate)
        .replace(/\{nama\}|\{tamu[_\s]+undangan\}|\{nama[_\s]+tamu\}/gi, cleanGuestName)
        .replace(/\{link\}/gi, link)
        .replace(/\{pasangan\}/gi, customer.couple_names || 'Pengantin')
    );

    const clean = normalizePhoneNumber(phone);
    if (clean) {
      return `https://wa.me/${clean}?text=${encodeURIComponent(text)}`;
    }
    return `https://wa.me/?text=${encodeURIComponent(text)}`;
  };

  // Quick Add Handler from Step 1
  const handleQuickAdd = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = quickName.trim();
    if (!trimmed) return;

    const finalQuickPax = typeof quickMaxGuests === 'number' && quickMaxGuests > 0 ? quickMaxGuests : 2;
    const newGuest: InvitedGuest = {
      id: `guest-${Date.now()}-${Math.random().toString(36).substring(2, 7)}`,
      name: trimmed,
      phone: quickIsGroup ? '' : quickPhone.trim(),
      is_group: quickIsGroup,
      max_guests: finalQuickPax,
      category: activeGuestCategory ? quickCategory : 'Reguler',
      table_id: quickTableId || undefined,
      event_filter: activeEventFilter ? quickEventFilter : 'all',
      hide_gift: giftFilterOn && quickHideGift ? true : undefined,
      code: encodeGuestCode(trimmed, finalQuickPax),
    };

    const nextList = [newGuest, ...guests];
    updateAndPersistGuests(nextList);
    setQuickName('');
    setQuickPhone('');
    setQuickMaxGuests(2);
    setQuickIsCustomPax(false);
    setQuickCategory('Reguler');
    setQuickTableId('');
    setQuickEventFilter('all');
    setQuickHideGift(false);
    showToast(
      quickIsGroup
        ? `Tautan Grup "${trimmed}" (Maks: ${finalQuickPax} Pax/Anggota) berhasil dibuat!`
        : `Tamu "${trimmed}" (${quickCategory} • Jatah: ${finalQuickPax} Tamu) berhasil ditambahkan!`,
      'success'
    );
  };

  // Quick Change Guest Category, Table, or Event inline
  const handleQuickAssignTable = (guestId: string, tableId: string) => {
    const nextList = guests.map((g) =>
      g.id === guestId ? { ...g, table_id: tableId || undefined } : g
    );
    updateAndPersistGuests(nextList);
    showToast('Penempatan meja tamu berhasil diperbarui!', 'success');
  };

  const handleToggleHideGift = (guestId: string) => {
    const target = guests.find((g) => g.id === guestId);
    if (!target) return;
    const next = !target.hide_gift;
    updateAndPersistGuests(guests.map((g) => (g.id === guestId ? { ...g, hide_gift: next || undefined } : g)));
    showToast(
      next ? `Wedding Gift disembunyikan untuk "${target.name}"` : `Wedding Gift ditampilkan lagi untuk "${target.name}"`,
      'success'
    );
  };

  const handleQuickAssignEventFilter = (guestId: string, eventFilter: string) => {
    const nextList = guests.map((g) =>
      g.id === guestId ? { ...g, event_filter: eventFilter } : g
    );
    updateAndPersistGuests(nextList);
    const label = formatEventFilterLabel(eventFilter, eventSessions);
    showToast(`Tamu diundang ke: "${label}"`, 'success');
  };

  const handleOpenEventModal = () => {
    setEditingSessions(eventSessions.map((s) => ({ ...s })));
    setShowEventModal(true);
  };

  const handleSaveEventSessions = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = withFormerNames(
      eventSessions,
      editingSessions.map((s, idx) => ({
        id: s.id || `ev-${idx + 1}-${Date.now()}`,
        label: s.label.trim() || `Acara ${idx + 1}`,
        code: s.code || (idx === 0 ? 'a' : idx === 1 ? 'r' : String(idx + 1)),
      }))
    );
    if (cleaned.length === 0) return;
    setEventSessions(cleaned);
    setShowEventModal(false);
    const ok = await enqueueCloudSave(customer, () => saveEventSessionsToCloud(customer, cleaned));
    showToast(
      ok ? 'Daftar acara berhasil disimpan!' : 'Gagal menyimpan daftar acara. Cek internet lalu coba lagi.',
      ok ? 'success' : 'error'
    );
  };

  const handleQuickAssignCategory = (guestId: string, category: GuestCategory) => {
    const nextList = guests.map((g) =>
      g.id === guestId ? { ...g, category } : g
    );
    updateAndPersistGuests(nextList);
    showToast(`Status tamu diubah menjadi: "${category}"`, 'success');
  };

  // Edit Handler for modal
  const handleOpenEditModal = (guest: InvitedGuest) => {
    setEditingGuest(guest);
    setInputName(guest.name);
    setInputPhone(guest.phone);
    setInputIsGroup(Boolean(guest.is_group));
    const guestPax = guest.max_guests && guest.max_guests > 0 ? guest.max_guests : 2;
    setInputMaxGuests(guestPax);
    setInputIsCustomPax(guestPax > 10);
    setInputCategory(guest.category || 'Reguler');
    setInputTableId(guest.table_id || '');
    setInputEventFilter(guest.event_filter || 'all');
    setFormError(null);
    setShowAddModal(true);
  };

  const handleSaveGuest = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmedName = inputName.trim();
    if (!trimmedName) {
      setFormError('Nama wajib diisi.');
      return;
    }

    let nextList: InvitedGuest[];
    const finalInputPax = typeof inputMaxGuests === 'number' && inputMaxGuests > 0 ? inputMaxGuests : 2;
    if (editingGuest) {
      nextList = guests.map((g) => {
        if (g.id !== editingGuest.id) return g;
        const nextTableId = inputTableId || undefined;
        const keepSeats =
          nextTableId &&
          nextTableId === g.table_id &&
          finalInputPax === (g.max_guests || 2);
        return {
          ...g,
          name: trimmedName,
          phone: inputIsGroup ? '' : inputPhone.trim(),
          is_group: inputIsGroup,
          max_guests: finalInputPax,
          category: inputCategory,
          table_id: nextTableId,
          seat_indices: keepSeats ? g.seat_indices : undefined,
          seat_numbers: keepSeats ? g.seat_numbers : undefined,
          event_filter: activeEventFilter ? inputEventFilter : 'all',
          code: encodeGuestCode(trimmedName, finalInputPax),
        };
      });
      showToast(`Data "${trimmedName}" berhasil diperbarui`, 'success');
    } else {
      const newGuest: InvitedGuest = {
        id: `guest-${Date.now()}-${Math.random().toString(36).substring(2, 7)}`,
        name: trimmedName,
        phone: inputIsGroup ? '' : inputPhone.trim(),
        is_group: inputIsGroup,
        max_guests: finalInputPax,
        category: inputCategory,
        table_id: inputTableId || undefined,
        event_filter: activeEventFilter ? inputEventFilter : 'all',
        code: encodeGuestCode(trimmedName, finalInputPax),
      };
      nextList = [newGuest, ...guests];
      showToast(`Tamu "${trimmedName}" berhasil ditambahkan`, 'success');
    }

    updateAndPersistGuests(nextList);
    setShowAddModal(false);
  };

  const handleDeleteGuest = (id: string, name: string) => {
    if (window.confirm(`Hapus "${name}" dari daftar tamu?`)) {
      const nextList = guests.filter((g) => g.id !== id);
      updateAndPersistGuests(nextList);
      showToast(`Tamu "${name}" telah dihapus`, 'info');
    }
  };

  const handleClearAllGuests = () => {
    if (guests.length === 0) return;
    if (
      window.confirm(
        `Hapus semua ${guests.length} tamu dari daftar undangan ${
          customer.couple_names || customer.slug
        }?`
      )
    ) {
      updateAndPersistGuests([]);
      showToast('Seluruh daftar tamu telah dikosongkan', 'info');
    }
  };

  const handleOpenBatchModal = () => {
    setBatchText('');
    setReplaceExisting(guests.length === 0 || isSampleGuestList(guests));
    setShowBatchModal(true);
  };

  // Batch Import Handler
  const handleImportBatch = () => {
    const lines = normalizeLineBreaks(batchText)
      .split('\n')
      .map((l) => l.trim())
      .filter(Boolean);

    if (lines.length === 0) return;

    const parseQuota = (val?: string) => {
      if (!val) return 2;
      const num = parseInt(val.trim(), 10);
      return isNaN(num) ? 2 : Math.min(Math.max(num, 1), 500);
    };

    const isLikelyPhone = (val: string) => {
      const trimmed = val.trim();
      if (!trimmed || /[a-zA-Z]/.test(trimmed)) return false;
      const digits = trimmed.replace(/[^0-9]/g, '');
      return digits.length >= 6;
    };

    const imported: InvitedGuest[] = lines.map((line, idx) => {
      let name = line;
      let phone = '';
      let maxGuests = 2;

      if (line.includes('\t')) {
        const parts = line.split('\t');
        name = parts[0].trim();
        phone = parts[1] ? parts[1].trim() : '';
        maxGuests = parseQuota(parts[2]);
      } else if (line.includes(';')) {
        const parts = line.split(';');
        name = parts[0].trim();
        phone = parts[1] ? parts[1].trim() : '';
        maxGuests = parseQuota(parts[2]);
      } else if (line.includes(' - ')) {
        const parts = line.split(' - ');
        name = parts[0].trim();
        phone = parts[1] ? parts[1].trim() : '';
        maxGuests = parseQuota(parts[2]);
      } else if (line.includes(',')) {
        const parts = line.split(',').map((p) => p.trim());
        // Preserve commas inside guest names/titles (e.g. "Budi Santoso, S.Kom." or "Dr. Andi, M.Si.")
        // Only peel off trailing quota / phone columns when they actually look like quota/phone.
        if (parts.length >= 2 && /^\d{1,3}$/.test(parts[parts.length - 1])) {
          maxGuests = parseQuota(parts.pop());
        }
        if (parts.length >= 2 && (parts[parts.length - 1] === '' || isLikelyPhone(parts[parts.length - 1]))) {
          phone = parts.pop() || '';
        }
        name = parts.join(', ').trim();
      }

      name = name.replace(/^(\d+[\.\)]\s*|[-•*]\s*)/, '').trim();

      return {
        id: `batch-${Date.now()}-${idx}-${Math.random().toString(36).substring(2, 6)}`,
        name,
        phone,
        max_guests: maxGuests,
        event_filter: activeEventFilter ? batchEventFilter : 'all',
        hide_gift: giftFilterOn && batchHideGift ? true : undefined,
        code: encodeGuestCode(name, maxGuests),
      };
    });

    const shouldReplace = replaceExisting || (guests.length > 0 && isSampleGuestList(guests));
    const nextList = shouldReplace ? imported : [...guests, ...imported];

    updateAndPersistGuests(nextList);
    setBatchText('');
    setBatchHideGift(false);
    setShowBatchModal(false);
    showToast(`Berhasil menambahkan ${imported.length} tamu!`, 'success');
  };

  return (
    <div className="space-y-6">
      {showTour && <OnboardingTour steps={TAUTAN_TOUR_STEPS} onClose={closeTour} />}

      {/* Header & Aksi Sekunder */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-xl sm:text-2xl font-bold text-[#0e2c34] flex items-center gap-2">
            <MessageCircle className="w-6 h-6 text-emerald-600" />
            <span>Kirim Undangan via WhatsApp</span>
          </h1>
          <div className="flex flex-wrap items-center gap-2 mt-1">
            <button
              type="button"
              onClick={() => setShowTour(true)}
              className="inline-flex items-center gap-1.5 text-[11px] font-bold text-[#0f3b47] bg-[#f0ebd9] hover:bg-[#e6deca] border border-[#ded4be] px-2.5 py-1 rounded-full transition"
            >
              <CircleHelp className="w-3.5 h-3.5" />
              <span>Lihat Panduan</span>
            </button>
            {syncStatus === 'saving' && (
              <span className="inline-flex items-center gap-1.5 text-[11px] text-teal-700 font-medium bg-teal-50 border border-teal-200/60 px-2 py-0.5 rounded-full">
                <RotateCw className="w-3 h-3 animate-spin text-teal-600" />
                <span>Menyimpan ke akun...</span>
              </span>
            )}
            {syncStatus === 'synced' && (
              <span className="inline-flex items-center gap-1.5 text-[11px] text-emerald-700 font-medium bg-emerald-50 border border-emerald-200/60 px-2.5 py-0.5 rounded-full" title="Daftar tamu tersimpan aman di akun Anda (bahkan saat logout & login lagi)">
                <CheckCircle2 className="w-3 h-3 text-emerald-600" />
                <span>Tersimpan di akun {userEmail ? `(${userEmail})` : ''}</span>
              </span>
            )}
            {syncStatus === 'offline' && (
              <span className="inline-flex items-center gap-1.5 text-[11px] text-amber-700 font-medium bg-amber-50 border border-amber-200 px-2.5 py-0.5 rounded-full">
                <AlertTriangle className="w-3 h-3 text-amber-600" />
                <span>Belum tersambung ke akun. Cek internet, lalu muat ulang halaman.</span>
              </span>
            )}
          </div>
        </div>

        {/* Tombol Alat Undangan Melebar ke Samping di Atas Poin 1 */}
        <div className="flex items-center gap-2 sm:gap-2.5">
          <button
            type="button"
            data-tour="tour-batch"
            onClick={handleOpenBatchModal}
            className="flex-1 sm:flex-initial inline-flex items-center justify-center gap-2 px-3 sm:px-3.5 py-2.5 sm:py-2 rounded-xl text-xs font-bold text-[#0f3b47] bg-[#f0ebd9] hover:bg-[#e6deca] border border-[#ded4be] transition shadow-xs whitespace-nowrap"
          >
            <BookUser className="w-3.5 h-3.5 text-[#0f3b47] shrink-0" />
            <span>Tempel Banyak<span className="hidden sm:inline"> Sekaligus</span></span>
          </button>

          <button
            type="button"
            onClick={handleCopyAllLinks}
            disabled={guests.length === 0}
            className="flex-1 sm:flex-initial inline-flex items-center justify-center gap-2 px-3 sm:px-3.5 py-2.5 sm:py-2 rounded-xl text-xs font-bold text-[#0e2c34] bg-[#f0ebd9] hover:bg-[#e6deca] border border-[#ded4be] disabled:opacity-40 transition shadow-xs whitespace-nowrap"
          >
            <Copy className="w-3.5 h-3.5 text-[#0f3b47] shrink-0" />
            <span>Salin Semua<span className="hidden sm:inline"> Tautan</span></span>
          </button>

          <button
            type="button"
            onClick={fetchExistingRsvps}
            className="p-2.5 sm:p-2 rounded-xl bg-[#fffdfa] border border-[#ded4be] text-[#52717b] hover:text-[#0e2c34] hover:bg-[#f0ebd9] transition shadow-xs shrink-0 sm:ml-auto"
            title="Refresh status konfirmasi tamu"
            aria-label="Refresh status konfirmasi tamu"
          >
            <RotateCw className={`w-4 h-4 ${loadingRsvps ? 'animate-spin' : ''}`} />
          </button>
        </div>
      </div>

      {/* LANGKAH 1: Tempel / Input Nama Tamu */}
      <div className="bg-[#fffdfa] border border-[#e5dcce] rounded-3xl p-5 sm:p-6 shadow-xs space-y-4 transition-all duration-200 hover:shadow-md hover:border-[#cdbe9f]">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 border-b border-[#eee5d4] pb-3">
          <h2 className="text-base font-bold text-[#0e2c34] flex items-center gap-2">
            <span className="w-6 h-6 rounded-full bg-[#0f3b47] text-white text-xs flex items-center justify-center font-bold">1</span>
            <span>Tempel & Tambah Nama Tamu</span>
          </h2>

          <div className="flex flex-wrap items-center gap-2">
            <div data-tour="tour-type" className="flex w-full sm:w-auto rounded-xl border border-[#ded4be] p-0.5 bg-[#faf6ee] text-xs" role="group" aria-label="Pilih tipe undangan">
              <button
                type="button"
                onClick={() => setQuickIsGroup(false)}
                className={`flex-1 sm:flex-initial inline-flex items-center justify-center gap-1.5 px-3 py-2 sm:py-1.5 rounded-lg font-bold transition cursor-pointer ${
                  !quickIsGroup
                    ? 'bg-[#0f3b47] text-white shadow-xs'
                    : 'text-[#52717b] hover:text-[#0e2c34]'
                }`}
              >
                <UserPlus className="w-3.5 h-3.5" />
                <span>Tamu Individu</span>
              </button>
              <button
                type="button"
                onClick={() => setQuickIsGroup(true)}
                className={`flex-1 sm:flex-initial inline-flex items-center justify-center gap-1.5 px-3 py-2 sm:py-1.5 rounded-lg font-bold transition cursor-pointer ${
                  quickIsGroup
                    ? 'bg-[#0f3b47] text-white shadow-xs'
                    : 'text-[#52717b] hover:text-[#0e2c34]'
                }`}
              >
                <Users className="w-3.5 h-3.5" />
                <span>Grup WhatsApp</span>
              </button>
            </div>

            {activeEventFilter && (
              <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11px] font-bold bg-amber-50 text-amber-800 border border-amber-200">
                <Filter className="w-3 h-3 text-amber-600" />
                <span>Filter Acara Aktif</span>
              </span>
            )}
          </div>
        </div>

        {quickIsGroup && (
          <div className="p-3 rounded-2xl bg-[#f0ebd9]/80 border border-[#ded4be] text-xs text-[#2b4c56] leading-relaxed">
            <strong className="text-[#0e2c34]">Mode Grup WhatsApp:</strong> Satu tautan grup dapat dibagikan langsung ke grup WA tanpa nomor telepon. Saat anggota grup membuka tautan, masing-masing mengisi namanya sendiri pada form RSVP sehingga kehadiran, jumlah pax, dan ucapan tercatat terpisah.
          </div>
        )}

        {/* Quick inline add form */}
        <form data-tour="tour-form" onSubmit={handleQuickAdd} className="grid grid-cols-1 sm:grid-cols-12 gap-2.5 pt-1">
          <div
            className={
              quickIsGroup
                ? activeGuestCategory && activeEventFilter
                  ? 'sm:col-span-4'
                  : activeGuestCategory || activeEventFilter
                  ? 'sm:col-span-6'
                  : 'sm:col-span-8'
                : activeGuestCategory && activeEventFilter
                ? 'sm:col-span-3'
                : activeGuestCategory || activeEventFilter
                ? 'sm:col-span-4'
                : 'sm:col-span-5'
            }
          >
            <input
              type="text"
              autoComplete="name"
              placeholder={
                quickIsGroup
                  ? 'Ketik Nama Grup WA (contoh: Grup ABC / Alumni SMA)'
                  : 'Ketik Nama Tamu (contoh: Budi & Keluarga)'
              }
              value={quickName}
              onChange={(e) => setQuickName(e.target.value)}
              className="w-full px-3.5 py-2 rounded-xl bg-[#faf6ee] border border-[#ded4be] text-xs text-[#0e2c34] placeholder-[#819ea7] focus:outline-none focus:ring-2 focus:ring-[#0f3b47]"
            />
          </div>

          {!quickIsGroup && (
            <div className={activeGuestCategory && activeEventFilter ? 'sm:col-span-2' : 'sm:col-span-3'}>
              <div className="relative">
                <Phone className="w-3.5 h-3.5 text-[#819ea7] absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="tel"
                  autoComplete="tel"
                  placeholder="Nomor WA (contoh: 08123456789)"
                  value={quickPhone}
                  onChange={(e) => setQuickPhone(e.target.value)}
                  className="w-full pl-8 pr-3.5 py-2 rounded-xl bg-[#faf6ee] border border-[#ded4be] text-xs text-[#0e2c34] placeholder-[#819ea7] focus:outline-none focus:ring-2 focus:ring-[#0f3b47]"
                />
              </div>
            </div>
          )}

          {activeGuestCategory && (
            <div className="sm:col-span-2">
              <select
                value={quickCategory}
                onChange={(e) => setQuickCategory(e.target.value as GuestCategory)}
                className="w-full px-2.5 py-2 rounded-xl bg-[#faf6ee] border border-[#ded4be] text-xs text-[#0e2c34] font-semibold focus:outline-none focus:ring-2 focus:ring-[#0f3b47]"
                title="Kategori Tamu (Reguler / VIP / VVIP)"
              >
                <option value="Reguler">Reguler</option>
                <option value="VIP">VIP</option>
                <option value="VVIP">VVIP</option>
              </select>
            </div>
          )}

          <div className="sm:col-span-2">
            <div className="flex items-center gap-1">
              <select
                value={quickIsCustomPax ? 'custom' : quickMaxGuests}
                onChange={(e) => {
                  if (e.target.value === 'custom') {
                    setQuickIsCustomPax(true);
                    if (typeof quickMaxGuests === 'number' && quickMaxGuests <= 10) setQuickMaxGuests(15);
                  } else {
                    setQuickIsCustomPax(false);
                    setQuickMaxGuests(parseInt(e.target.value, 10) || 2);
                  }
                }}
                className="w-full px-2 py-2 rounded-xl bg-[#faf6ee] border border-[#ded4be] text-xs text-[#0e2c34] font-semibold focus:outline-none focus:ring-2 focus:ring-[#0f3b47]"
                title={
                  quickIsGroup
                    ? 'Jatah Maksimal Pax per Anggota Grup pada RSVP'
                    : 'Jatah Maksimal Tamu pada RSVP (1 s/d 10 atau Ketik Sendiri)'
                }
              >
                <option value={1}>{quickIsGroup ? 'Maks 1 Pax / Anggota' : '1 Tamu'}</option>
                <option value={2}>{quickIsGroup ? 'Maks 2 Pax / Anggota' : '2 Tamu (Default)'}</option>
                <option value={3}>{quickIsGroup ? 'Maks 3 Pax / Anggota' : '3 Tamu'}</option>
                <option value={4}>{quickIsGroup ? 'Maks 4 Pax / Anggota' : '4 Tamu'}</option>
                <option value={5}>{quickIsGroup ? 'Maks 5 Pax / Anggota' : '5 Tamu'}</option>
                <option value={6}>{quickIsGroup ? 'Maks 6 Pax / Anggota' : '6 Tamu'}</option>
                <option value={7}>{quickIsGroup ? 'Maks 7 Pax / Anggota' : '7 Tamu'}</option>
                <option value={8}>{quickIsGroup ? 'Maks 8 Pax / Anggota' : '8 Tamu'}</option>
                <option value={9}>{quickIsGroup ? 'Maks 9 Pax / Anggota' : '9 Tamu'}</option>
                <option value={10}>{quickIsGroup ? 'Maks 10 Pax / Anggota' : '10 Tamu'}</option>
                <option value="custom">Lainnya...</option>
              </select>
              {quickIsCustomPax && (
                <input
                  type="number"
                  min="1"
                  max="500"
                  value={quickMaxGuests}
                  onChange={(e) => {
                    const val = e.target.value;
                    if (val === '') {
                      setQuickMaxGuests('');
                    } else {
                      const num = parseInt(val, 10);
                      if (!isNaN(num)) {
                        setQuickMaxGuests(Math.min(500, Math.max(0, num)));
                      }
                    }
                  }}
                  onBlur={() => {
                    if (quickMaxGuests === '' || quickMaxGuests < 1) {
                      setQuickMaxGuests(1);
                    }
                  }}
                  placeholder="Pax"
                  className="w-16 px-2 py-2 rounded-xl bg-[#fffdfa] border border-[#0f3b47] text-xs text-[#0e2c34] font-bold text-center focus:outline-none focus:ring-2 focus:ring-[#0f3b47]"
                  title="Ketik jumlah kuota pax bebas (1 s/d 500)"
                />
              )}
            </div>
          </div>

          {activeEventFilter && (
            <div className="sm:col-span-2">
              <select
                value={quickEventFilter}
                onChange={(e) => {
                  if (e.target.value === '__CUSTOMIZE__') {
                    handleOpenEventModal();
                    return;
                  }
                  setQuickEventFilter(e.target.value);
                }}
                className="w-full px-2 py-2 rounded-xl bg-[#faf6ee] border border-[#ded4be] text-xs text-[#0e2c34] font-semibold focus:outline-none focus:ring-2 focus:ring-[#0f3b47]"
                title="Pilih Acara yang Diundang"
              >
                <option value="all">Semua Acara</option>
                {eventSessions.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.label}
                  </option>
                ))}
                <option value="__CUSTOMIZE__">+ Ubah / Tambah Acara...</option>
              </select>
            </div>
          )}

          <div className="sm:col-span-2">
            <button
              type="submit"
              data-tour="tour-add"
              disabled={!quickName.trim()}
              className="w-full inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-xl text-xs font-bold text-white bg-[#0f3b47] hover:bg-[#154e5e] disabled:opacity-40 transition shadow-xs whitespace-nowrap cursor-pointer"
              title={quickIsGroup ? 'Buat tautan grup WhatsApp' : 'Tambahkan tamu ini ke daftar'}
            >
              {quickIsGroup ? <Users className="w-3.5 h-3.5 shrink-0" /> : <UserPlus className="w-3.5 h-3.5 shrink-0" />}
              <span>{quickIsGroup ? 'Buat Link Grup' : 'Tambah Tamu'}</span>
            </button>
          </div>

          {giftFilterOn && (
            <label className="sm:col-span-12 inline-flex items-center gap-2.5 min-h-[44px] px-3 rounded-xl bg-[#faf6ee] border border-[#ded4be] text-xs text-[#0e2c34] cursor-pointer select-none">
              <input
                type="checkbox"
                checked={quickHideGift}
                onChange={(e) => setQuickHideGift(e.target.checked)}
                className="w-4 h-4 accent-[#0f3b47] cursor-pointer"
              />
              <Gift className="w-4 h-4 text-[#52717b] shrink-0" aria-hidden="true" />
              <span>
                <strong>Sembunyikan Wedding Gift</strong> untuk {quickIsGroup ? 'grup' : 'tamu'} ini
                <span className="text-[#52717b]"> (bagian amplop digital & kado tidak tampil di undangannya)</span>
              </span>
            </label>
          )}
        </form>
      </div>

      {/* LANGKAH 2: Cek & Atur Tautan Undangan */}
      <div className="bg-[#fffdfa] border border-[#e5dcce] rounded-3xl p-5 sm:p-6 shadow-xs space-y-4 transition-all duration-200 hover:shadow-md hover:border-[#cdbe9f]">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-[#eee5d4] pb-3">
          <div>
            <h2 className="text-base font-bold text-[#0e2c34] flex items-center gap-2">
              <span className="w-6 h-6 rounded-full bg-[#0f3b47] text-white text-xs flex items-center justify-center font-bold">2</span>
              <span>Cek & Atur Tautan Undangan</span>
            </h2>
          </div>

          <div className="flex items-center gap-2">
            <span className="text-[11px] text-[#52717b] font-medium hidden sm:inline">Format Tautan:</span>
            <div className="flex w-full sm:w-auto rounded-xl border border-[#ded4be] p-0.5 bg-[#faf6ee] text-xs">
              <button
                type="button"
                onClick={() => setLinkFormat('random')}
                className={`flex-1 sm:flex-initial px-2.5 py-2 sm:py-1 rounded-lg font-bold transition ${
                  linkFormat === 'random'
                    ? 'bg-[#0f3b47] text-white shadow-xs'
                    : 'text-[#52717b] hover:text-[#0e2c34]'
                }`}
              >
                Link Kode Acak
              </button>
              {deviceLimit === 0 && (
                <button
                  type="button"
                  onClick={() => setLinkFormat('named')}
                  className={`flex-1 sm:flex-initial px-2.5 py-2 sm:py-1 rounded-lg font-bold transition ${
                    linkFormat === 'named'
                      ? 'bg-[#0f3b47] text-white shadow-xs'
                      : 'text-[#52717b] hover:text-[#0e2c34]'
                  }`}
                >
                  Link Nama
                </button>
              )}
            </div>
          </div>
        </div>

        <p className="text-xs text-[#52717b] leading-relaxed -mt-1">
          {linkFormat === 'random' ? (
            <>
              <b className="text-[#0e2c34]">Link Kode Acak</b> (disarankan): nama tamu disamarkan menjadi kode, jadi link tidak bisa diubah orang lain.
            </>
          ) : (
            <>
              <b className="text-[#0e2c34]">Link Nama</b>: nama tamu tertulis jelas di link, contoh <span className="font-mono">…?to=Budi+Santoso</span>. Mudah dibaca, tapi nama di link bisa diganti siapa saja.
            </>
          )}
        </p>

        {/* Undangan Pribadi: batas HP per link */}
        <div className="rounded-2xl border border-[#e5dcce] bg-[#faf6ee] p-4 space-y-3">
          <div className="flex items-start gap-3">
            <span className="shrink-0 w-9 h-9 rounded-full bg-[#0f3b47] text-white flex items-center justify-center">
              <Lock className="w-4 h-4" aria-hidden="true" />
            </span>
            <div>
              <p className="text-sm font-bold text-[#0e2c34]">Batasi HP yang Bisa Membuka Undangan</p>
              <p className="text-xs text-[#52717b] leading-relaxed mt-0.5">
                Supaya link undangan pribadi tidak disebar ke orang lain.
              </p>
            </div>
          </div>

          <div className="grid gap-2 sm:grid-cols-3" role="radiogroup" aria-label="Batas HP per link undangan">
            {[
              { v: 0, label: 'Tidak dibatasi', desc: 'Link bisa dibuka siapa saja yang menerimanya.' },
              { v: 1, label: '1 HP', desc: 'Hanya HP pertama yang membuka link.' },
              { v: 2, label: '2 HP', desc: 'Lebih longgar, misal untuk suami & istri.', tag: 'Disarankan' },
            ].map((o) => {
              const active = deviceLimit === o.v;
              return (
                <button
                  key={o.v}
                  type="button"
                  role="radio"
                  aria-checked={active}
                  onClick={() => handleDeviceLimitChange(o.v)}
                  className={`min-h-[44px] flex items-start gap-2.5 text-left p-3 rounded-xl border transition ${
                    active
                      ? 'bg-[#0f3b47] text-white border-[#0f3b47] shadow-xs'
                      : 'bg-white text-[#0e2c34] border-[#ded4be] hover:bg-[#f0ebd9]'
                  }`}
                >
                  <span
                    aria-hidden="true"
                    className={`mt-0.5 shrink-0 w-4 h-4 rounded-full border-2 flex items-center justify-center ${
                      active ? 'border-white' : 'border-[#9fb2b7]'
                    }`}
                  >
                    {active && <span className="w-2 h-2 rounded-full bg-white" />}
                  </span>
                  <span className="min-w-0">
                    <span className="flex items-center gap-1.5 flex-wrap">
                      <span className="text-sm font-bold">{o.label}</span>
                      {o.tag && (
                        <span
                          className={`text-[10px] font-bold px-1.5 py-0.5 rounded-full ${
                            active ? 'bg-white/20 text-white' : 'bg-[#e6efe9] text-[#1f5b3a]'
                          }`}
                        >
                          {o.tag}
                        </span>
                      )}
                    </span>
                    <span className={`block text-xs leading-snug mt-0.5 ${active ? 'text-white/85' : 'text-[#52717b]'}`}>
                      {o.desc}
                    </span>
                  </span>
                </button>
              );
            })}
          </div>

          {deviceLimit > 0 && (
            <ul className="text-xs text-[#5c3d0f] bg-[#fdf3e1] border border-[#f0d9b0] rounded-xl px-3 py-2.5 leading-relaxed space-y-1 list-disc pl-7">
              <li>Link otomatis memakai <b>Link Kode Acak</b>.</li>
              <li>Buka dari WhatsApp lalu pindah ke Chrome/Safari dihitung <b>2 HP</b>.</li>
              <li>Tamu tidak bisa membuka? Tekan <b>Reset</b> di samping namanya.</li>
              <li>Link grup WhatsApp tidak ikut dibatasi.</li>
            </ul>
          )}
        </div>

        {/* Kotak Link Undangan (Base URL) */}
        <div data-tour="tour-baseurl" className="space-y-1.5">
          <div className="flex items-center justify-between">
            <label className="block text-xs font-bold text-[#0e2c34]">
              Link Undangan (Base URL)
            </label>
            {baseUrl.trim().replace(/^https?:\/\//i, '').replace(/\/+$/, '') !== previewBaseUrl.replace(/^https?:\/\//i, '') && (
              <button
                type="button"
                onClick={() => handleBaseUrlChange(previewBaseUrl)}
                className="text-[11px] text-rose-700 hover:underline font-medium min-h-[32px]"
                title="Kembalikan ke link otomatis"
              >
                Kembalikan otomatis
              </button>
            )}
          </div>
          <input
            type="text"
            value={baseUrl}
            onChange={(e) => handleBaseUrlChange(e.target.value)}
            onBlur={handleBaseUrlBlur}
            placeholder="masukkan link undangan anda (namapasangan.joyever.id)"
            className="w-full px-3.5 py-2.5 rounded-xl bg-[#faf6ee] border border-[#ded4be] text-xs font-mono text-[#0e2c34] placeholder-[#819ea7] focus:outline-none focus:ring-2 focus:ring-[#0f3b47]"
          />
          <p className="text-[11px] text-[#52717b] leading-relaxed">
            Sudah terisi otomatis. Ubah hanya jika link undangan Anda berbeda.
          </p>
        </div>
      </div>

      {/* LANGKAH 3: Daftar Tamu & Kirim via WhatsApp */}
      <div className="bg-[#fffdfa] border border-[#e5dcce] rounded-3xl p-5 sm:p-6 shadow-xs space-y-4 transition-all duration-200 hover:shadow-md hover:border-[#cdbe9f]">
        {/* Section Header */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-[#eee5d4] pb-3">
          <div>
            <h2 className="text-base font-bold text-[#0e2c34] flex items-center gap-2">
              <span className="w-6 h-6 rounded-full bg-emerald-600 text-white text-xs flex items-center justify-center font-bold">3</span>
              <span>Daftar Tamu & Kirim via WhatsApp</span>
            </h2>
          </div>

          <div className="flex items-center gap-2 text-xs">
            <button
              type="button"
              data-tour="tour-template"
              onClick={() => setShowTemplateModal(true)}
              className="flex-1 sm:flex-initial inline-flex items-center justify-center gap-1.5 px-3 py-2.5 sm:py-1.5 rounded-xl text-xs font-bold text-[#0e2c34] bg-[#f0ebd9] hover:bg-[#e6deca] border border-[#ded4be] transition shadow-xs whitespace-nowrap"
              title="Ubah template kata-kata pesan WhatsApp untuk tamu"
            >
              <MessageCircle className="w-3.5 h-3.5 text-emerald-700 shrink-0" />
              <span>Ubah Template Pesan<span className="hidden sm:inline"> WhatsApp</span></span>
            </button>

            {guests.length > 0 && (
              <button
                type="button"
                onClick={handleClearAllGuests}
                className="p-2.5 sm:p-2 rounded-xl border border-rose-200 text-rose-700 hover:bg-rose-50 transition shrink-0"
                title="Kosongkan daftar tamu"
                aria-label="Kosongkan daftar tamu"
              >
                <Trash2 className="w-3.5 h-3.5" />
              </button>
            )}
          </div>
        </div>

        {/* Search & Filter */}
        <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-3">
          <div className="relative flex-1 max-w-sm">
            <Search className="w-4 h-4 text-[#73929c] absolute left-3.5 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder={
                activeQrCheckin
                  ? 'Cari nama, nomor WA, grup, atau kode pass...'
                  : 'Cari nama, nomor WA, atau grup...'
              }
              className="w-full pl-9 pr-3.5 py-2 rounded-xl bg-[#faf6ee] border border-[#ded4be] text-xs text-[#0e2c34] placeholder-[#819ea7] focus:outline-none focus:ring-2 focus:ring-[#0f3b47]"
            />
            {searchQuery && (
              <button
                type="button"
                onClick={() => setSearchQuery('')}
                className="absolute right-3 top-1/2 -translate-y-1/2 text-xs text-[#819ea7] hover:text-[#0e2c34]"
              >
                ✕
              </button>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <span className="text-[11px] text-[#52717b] font-medium hidden sm:inline">Filter:</span>
            {activeGuestCategory && (
              <select
                value={filterCategory}
                onChange={(e) => setFilterCategory(e.target.value as any)}
                className="flex-1 sm:flex-initial min-w-0 px-3 py-2.5 sm:py-2 rounded-xl bg-[#faf6ee] border border-[#ded4be] text-xs text-[#0e2c34] font-medium focus:outline-none focus:ring-2 focus:ring-[#0f3b47]"
              >
                <option value="all">Semua Kategori</option>
                <option value="VVIP">👑 VVIP</option>
                <option value="VIP">★ VIP</option>
                <option value="Reguler">Reguler</option>
              </select>
            )}

            <select
              value={filterStatus}
              onChange={(e) => setFilterStatus(e.target.value as any)}
              className="flex-1 sm:flex-initial min-w-0 px-3 py-2.5 sm:py-2 rounded-xl bg-[#faf6ee] border border-[#ded4be] text-xs text-[#0e2c34] font-medium focus:outline-none focus:ring-2 focus:ring-[#0f3b47]"
              title="Filter Status Undangan Tamu"
            >
              <option value="all">Semua Status ({totalGuests})</option>
              <option value="unopened">✉ Belum Dibuka ({unopenedCount})</option>
              <option value="opened">👁 Sudah Dibuka (Belum RSVP) ({openedCount})</option>
              <option value="rsvped">✓ Sudah Konfirmasi ({rsvpedCount})</option>
            </select>
          </div>
        </div>

        {/* Daftar Tamu dengan Tombol WhatsApp sebagai Aksi Utama */}
        {filteredGuests.length === 0 ? (
          <div data-tour="tour-send tour-copy" className="py-12 text-center space-y-3 bg-[#faf6ee] rounded-2xl border border-[#ded4be]">
            <Users className="w-10 h-10 text-[#85a1ab] mx-auto" />
            <h3 className="text-sm font-bold text-[#0e2c34]">Belum ada tamu di daftar ini</h3>
            <p className="text-xs text-[#52717b] max-w-sm mx-auto">
              {searchQuery
                ? `Tidak ditemukan tamu dengan pencarian "${searchQuery}".`
                : 'Silakan ketik nama tamu di kotak langkah 1 di atas atau gunakan tombol Tempel Banyak Sekaligus.'}
            </p>
          </div>
        ) : (
          <div className="space-y-3">
            {filteredGuests.map((guest) => {
              const isCopied = copiedId === guest.id;
              const hasPhone = !!normalizePhoneNumber(guest.phone);
              const waUrl = generateWhatsAppUrl(guest.name, guest.phone, guest.link);

              const catBadgeClass =
                guest.category === 'VVIP'
                  ? 'bg-amber-950 text-amber-200 border-amber-700'
                  : guest.category === 'VIP'
                  ? 'bg-amber-100 text-amber-900 border-amber-300'
                  : 'bg-[#ebe3cf] text-[#2b4c56] border-[#d5c8ad]';

              return (
                <div
                  key={guest.id}
                  className="p-4 rounded-2xl bg-[#faf6ee] border border-[#ded4be] transition-all duration-200 hover:shadow-sm hover:border-[#cdbe9f] hover:bg-[#f6f0e2] flex flex-col sm:flex-row sm:items-center justify-between gap-4"
                >
                  {/* Info Tamu & Tautan */}
                  <div className="space-y-2 flex-1 min-w-0">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="font-bold text-sm text-[#0e2c34] truncate">
                        {guest.name}
                      </span>

                      {guest.is_group && (
                        <span className="inline-flex items-center gap-1 text-[10px] font-bold text-[#0f3b47] bg-[#e6f0f2] px-2 py-0.5 rounded-md border border-[#c4dce1]">
                          <Users className="w-3 h-3 text-[#0f3b47]" />
                          <span>Grup WhatsApp</span>
                        </span>
                      )}

                      {/* Inline Quick Kategori Tamu Selector */}
                      {activeGuestCategory && (
                        <div
                          className={`inline-flex items-center gap-1 text-[10px] font-bold px-2 py-0.5 rounded-md border ${catBadgeClass}`}
                          title="Ubah Status Kategori Tamu (Reguler / VIP / VVIP)"
                        >
                          <Crown className="w-3 h-3 shrink-0" />
                          <select
                            value={guest.category || 'Reguler'}
                            onChange={(e) => handleQuickAssignCategory(guest.id, e.target.value as GuestCategory)}
                            className="bg-transparent text-inherit font-bold focus:outline-none cursor-pointer text-[10px] pr-0.5"
                            title="Pilih Status Tamu (Reguler / VIP / VVIP)"
                          >
                            <option value="Reguler" className="text-[#0e2c34] bg-white">Reguler</option>
                            <option value="VIP" className="text-[#0e2c34] bg-white">VIP</option>
                            <option value="VVIP" className="text-[#0e2c34] bg-white">VVIP</option>
                          </select>
                        </div>
                      )}

                      <span className="inline-flex items-center gap-1 text-[11px] font-bold text-[#0f3b47] bg-[#f0ebd9] px-2 py-0.5 rounded-md border border-[#ded4be]" title="Jatah maksimal tamu pada formulir RSVP">
                        <Users className="w-3 h-3 text-[#0f3b47]" />
                        <span>
                          {guest.is_group
                            ? `Maks: ${guest.max_guests && guest.max_guests > 0 ? guest.max_guests : 2} Pax / Anggota`
                            : `Jatah: ${guest.max_guests && guest.max_guests > 0 ? guest.max_guests : 2} Tamu`}
                        </span>
                      </span>

                      {/* Quick Table Selector */}
                      {hasTableManagement && (
                        <div className="inline-flex items-center gap-1 bg-white/90 border border-[#d6cbb5] rounded-md px-2 py-0.5 text-[11px]">
                          <Armchair className="w-3 h-3 text-[#0f3b47]" />
                          <select
                            value={guest.table_id || ''}
                            onChange={(e) => handleQuickAssignTable(guest.id, e.target.value)}
                            className="bg-transparent text-[#0e2c34] font-semibold focus:outline-none cursor-pointer text-[11px]"
                            title="Pilih Meja untuk Tamu Ini"
                          >
                            <option value="">Belum Ada Meja</option>
                            {tables.map((t) => (
                              <option key={t.id} value={t.id}>
                                MEJA {t.code || t.name} ({t.capacity} Kursi)
                              </option>
                            ))}
                          </select>
                        </div>
                      )}

                      {/* Quick Event Filter Selector */}
                      {activeEventFilter && (
                        <div className="inline-flex items-center gap-1 bg-white/90 border border-[#d6cbb5] rounded-md px-2 py-0.5 text-[11px]">
                          <Filter className="w-3 h-3 text-rose-700 shrink-0" />
                          <select
                            value={guest.event_filter || 'all'}
                            onChange={(e) => handleQuickAssignEventFilter(guest.id, e.target.value)}
                            className="bg-transparent text-[#0e2c34] font-semibold focus:outline-none cursor-pointer text-[11px] max-w-[140px]"
                            title="Pilih Acara yang Diundang"
                          >
                            <option value="all">Semua Acara</option>
                            {eventSessions.map((s) => (
                              <option key={s.id} value={s.id}>
                                {s.label}
                              </option>
                            ))}
                            {guest.event_filter &&
                              guest.event_filter !== 'all' &&
                              !eventSessions.some((s) => s.id === guest.event_filter) && (
                                <option value={guest.event_filter}>
                                  {formatEventFilterLabel(guest.event_filter, eventSessions)}
                                </option>
                              )}
                          </select>
                        </div>
                      )}

                      {!guest.is_group && (
                        hasPhone ? (
                          <span className="inline-flex items-center gap-1 font-mono text-[11px] text-teal-900 bg-teal-50 px-2 py-0.5 rounded-md border border-teal-200">
                            <Phone className="w-3 h-3 text-teal-700" />
                            <span>{formatPhoneNumber(guest.phone)}</span>
                          </span>
                        ) : (
                          <button
                            type="button"
                            onClick={() => handleOpenEditModal(guest)}
                            className="text-[10px] text-amber-900 bg-amber-50 hover:bg-amber-100 px-2 py-0.5 rounded-md border border-amber-200 font-medium transition cursor-pointer"
                          >
                            + Isi Nomor WA
                          </button>
                        )
                      )}

                      {guest.status === 'rsvped' ? (
                        guest.is_group ? (
                          <span className="inline-flex items-center gap-1 text-[10px] font-bold text-[#D1FAE5] bg-[#064E3B] px-2 py-0.5 rounded-md border border-[#047857]/40 whitespace-nowrap">
                            <CheckCircle2 className="w-3 h-3 text-[#34D399]" />
                            <span>
                              {guest.groupRsvps?.length || 1} Anggota Konfirmasi ({guest.rsvpGuests || 0} Pax)
                            </span>
                          </span>
                        ) : guest.rsvpAttendance === 'tidak_hadir' ? (
                          <span className="inline-flex items-center gap-1 text-[10px] font-bold text-[#FFE4E6] bg-[#881337] px-2 py-0.5 rounded-md border border-[#BE123C]/40 whitespace-nowrap">
                            <XCircle className="w-3 h-3 text-[#FDA4AF]" />
                            <span>Tidak Hadir</span>
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1 text-[10px] font-bold text-[#D1FAE5] bg-[#064E3B] px-2 py-0.5 rounded-md border border-[#047857]/40 whitespace-nowrap">
                            <CheckCircle2 className="w-3 h-3 text-[#34D399]" />
                            <span>Sudah Konfirmasi {guest.rsvpGuests ? `(${guest.rsvpGuests} Pax)` : ''}</span>
                          </span>
                        )
                      ) : guest.status === 'opened' ? (
                        <span
                          className="inline-flex items-center gap-1 text-[10px] font-bold text-[#FEF3C7] bg-[#78350F] px-2 py-0.5 rounded-md border border-[#B45309]/40 whitespace-nowrap shadow-xs"
                          title={`Tamu telah membuka undangan pada ${guest.openedAtFormatted || ''}`}
                        >
                          <Eye className="w-3 h-3 text-[#FBBF24]" />
                          <span>Dibuka {guest.openedAtFormatted ? `| ${guest.openedAtFormatted}` : ''} (Belum RSVP)</span>
                        </span>
                      ) : (
                        <span
                          className="inline-flex items-center gap-1 text-[10px] font-medium text-slate-700 bg-slate-800/10 px-2 py-0.5 rounded-md border border-slate-300/60 whitespace-nowrap"
                          title="Tamu belum pernah membuka link undangan ini"
                        >
                          <Mail className="w-3 h-3 text-slate-500" />
                          <span>Belum Dibuka</span>
                        </span>
                      )}
                      {deviceLimit > 0 && !guest.is_group && (() => {
                        const used = Math.min(deviceCounts.get(guest.code) || 0, deviceLimit);
                        const full = used >= deviceLimit;
                        return (
                          <span
                            className={`inline-flex items-center gap-1.5 text-[11px] font-bold pl-2 pr-1 py-0.5 rounded-full border whitespace-nowrap ${
                              full
                                ? 'bg-[#fdf3e1] text-[#7a4b12] border-[#e8c98f]'
                                : 'bg-[#e8f0f2] text-[#0f3b47] border-[#b9cfd5]'
                            }`}
                            title={full ? 'Batas HP sudah penuh. HP lain tidak bisa membuka link ini.' : 'Jumlah HP yang sudah membuka link ini'}
                          >
                            <Smartphone className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                            <span>
                              {used}/{deviceLimit} HP{full ? ' · Penuh' : ''}
                            </span>
                            {(
                              <button
                                type="button"
                                onClick={() => handleResetDevices(guest.name, guest.code)}
                                aria-label={`Reset HP untuk ${guest.name}`}
                                className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-white border border-current/30 text-[10px] font-bold hover:bg-[#faf6ee]"
                              >
                                <RotateCw className="w-3 h-3" aria-hidden="true" />
                                Reset
                              </button>
                            )}
                          </span>
                        );
                      })()}
                      {giftFilterOn && (
                        <button
                          type="button"
                          onClick={() => handleToggleHideGift(guest.id)}
                          aria-pressed={Boolean(guest.hide_gift)}
                          title="Klik untuk menampilkan / menyembunyikan Wedding Gift di undangan tamu ini"
                          className={`inline-flex items-center gap-1.5 text-[11px] font-bold px-2.5 py-0.5 min-h-[26px] rounded-full border whitespace-nowrap cursor-pointer transition ${
                            guest.hide_gift
                              ? 'bg-[#fdf3e1] text-[#7a4b12] border-[#e8c98f] hover:bg-[#fbe9c8]'
                              : 'bg-white text-[#52717b] border-[#ded4be] hover:bg-[#faf6ee]'
                          }`}
                        >
                          <Gift className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                          <span>{guest.hide_gift ? 'Gift: Disembunyikan' : 'Gift: Tampil'}</span>
                        </button>
                      )}
                    </div>

                    {/* Preview Tautan Undangan & Kode QR Pass */}
                    <div
                      data-tour={guest.id === filteredGuests[0].id ? 'tour-copy' : undefined}
                      className="flex items-center gap-2 flex-wrap"
                    >
                      <span
                        className="text-[11px] font-mono text-[#52717b] truncate min-w-0 flex-1 sm:flex-initial max-w-sm sm:max-w-md bg-white/70 px-2 py-0.5 rounded border border-[#ded4be]"
                        title={guest.link}
                      >
                        {guest.link}
                      </span>
                      <button
                        type="button"
                        onClick={() => copyToClipboard(guest.link, guest.id)}
                        className="min-w-[40px] min-h-[40px] sm:min-w-0 sm:min-h-0 p-2 sm:p-1.5 -my-1.5 sm:my-0 rounded-lg text-[#52717b] hover:text-[#0e2c34] hover:bg-[#f0ebd9] active:bg-[#e5dec8] transition shrink-0 cursor-pointer touch-manipulation inline-flex items-center justify-center"
                        title="Salin tautan ini"
                        aria-label="Salin tautan ini"
                      >
                        {isCopied ? <Check className="w-3.5 h-3.5 text-teal-700" /> : <Copy className="w-3.5 h-3.5" />}
                      </button>

                      {activeQrCheckin && !guest.is_group && (
                        <button
                          type="button"
                          onClick={() => setQrPreviewGuest(guest)}
                          className="inline-flex items-center gap-1 text-[10px] font-mono font-bold text-[#0f3b47] bg-[#f0ebd9] hover:bg-[#e5dec8] px-2 py-0.5 rounded border border-[#d5c8ad] transition cursor-pointer"
                          title="Lihat Kode & QR Entrance Pass Tamu"
                        >
                          <QrCode className="w-3 h-3" />
                          <span>{guest.passId}</span>
                        </button>
                      )}
                    </div>

                    {/* Daftar Anggota Grup yang Sudah Konfirmasi RSVP */}
                    {guest.is_group && guest.groupRsvps && guest.groupRsvps.length > 0 && (
                      <div className="pt-1.5 flex flex-wrap items-center gap-1.5">
                        <span className="text-[10px] font-bold text-[#52717b]">Anggota tercatat:</span>
                        {guest.groupRsvps.map((memberRsvp: Rsvp) => {
                          const memberPassId = generateGuestPassId(
                            memberRsvp.name,
                            customer.slug || customer.couple_names
                          );
                          const memberCode = encodeGuestCode(memberRsvp.name, memberRsvp.guests || 2);
                          return (
                            <span
                              key={memberRsvp.id}
                              className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-lg bg-[#fffdfa] border border-[#d5c8ad] text-[11px] text-[#0e2c34]"
                            >
                              <span className="font-bold">{memberRsvp.name}</span>
                              <span className="text-[10px] text-[#52717b]">
                                ({memberRsvp.attendance === 'tidak_hadir' ? 'Tidak Hadir' : `${memberRsvp.guests} Pax`})
                              </span>
                              {activeQrCheckin && memberRsvp.attendance !== 'tidak_hadir' && (
                                <button
                                  type="button"
                                  onClick={() =>
                                    setQrPreviewGuest({
                                      ...guest,
                                      name: memberRsvp.name,
                                      code: memberCode,
                                      passId: memberPassId,
                                      max_guests: memberRsvp.guests || 2,
                                    })
                                  }
                                  className="inline-flex items-center gap-0.5 text-[10px] font-mono font-bold text-[#0f3b47] hover:underline cursor-pointer"
                                  title={`Lihat QR Pass untuk ${memberRsvp.name}`}
                                >
                                  <QrCode className="w-2.5 h-2.5" />
                                  <span>{memberPassId}</span>
                                </button>
                              )}
                            </span>
                          );
                        })}
                      </div>
                    )}
                  </div>

                  {/* AKSI UTAMA: Tombol WhatsApp yang Menonjol */}
                  <div className="flex items-center gap-1.5 sm:gap-2 shrink-0 self-stretch sm:self-auto justify-end pt-3 sm:pt-0 border-t border-[#eee5d4] sm:border-0">
                    <a
                      href={waUrl}
                      data-tour={guest.id === filteredGuests[0].id ? 'tour-send' : undefined}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="flex-1 sm:flex-initial inline-flex items-center justify-center gap-2 px-4 py-3 sm:py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 active:scale-95 text-white font-bold text-xs shadow-xs transition"
                      title={
                        guest.is_group
                          ? `Bagikan tautan grup "${guest.name}" ke Grup WhatsApp`
                          : hasPhone
                          ? `Buka WhatsApp langsung ke ${formatPhoneNumber(guest.phone)}`
                          : 'Kirim via WhatsApp (Pilih kontak manual di WA)'
                      }
                    >
                      <MessageCircle className="w-4 h-4 fill-white text-emerald-600" />
                      <span>{guest.is_group ? 'Bagikan ke Grup WA' : 'Kirim via WhatsApp'}</span>
                      <Send className="hidden sm:block w-3.5 h-3.5 opacity-80" />
                    </a>

                    {/* Aksi Tambahan: Edit & Hapus (mobile: ikon ringan agar tombol WA tetap fokus utama) */}
                    <button
                      type="button"
                      onClick={() => handleOpenEditModal(guest)}
                      className="p-3 sm:p-2 rounded-xl border border-transparent sm:bg-[#f0ebd9] hover:bg-[#e6deca] sm:border-[#ded4be] text-[#52717b] hover:text-[#0e2c34] transition"
                      title="Edit nama, kategori, atau meja"
                      aria-label={`Edit ${guest.name}`}
                    >
                      <Edit3 className="w-4 h-4 sm:w-3.5 sm:h-3.5" />
                    </button>

                    <button
                      type="button"
                      onClick={() => handleDeleteGuest(guest.id, guest.name)}
                      className="p-3 sm:p-2 rounded-xl border border-transparent sm:bg-rose-50 hover:bg-rose-100 sm:border-rose-200 text-rose-600 sm:text-rose-700 transition"
                      title="Hapus tamu"
                      aria-label={`Hapus ${guest.name}`}
                    >
                      <Trash2 className="w-4 h-4 sm:w-3.5 sm:h-3.5" />
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Modal Preview QR Pass Tamu (Hanya untuk akun yang mengaktifkan QR Check-In) */}
      {activeQrCheckin && qrPreviewGuest && (
        <EntrancePassModal
          guest={{
            name: qrPreviewGuest.name,
            code: qrPreviewGuest.code,
            passId: qrPreviewGuest.passId,
            max_guests: qrPreviewGuest.max_guests,
            category: qrPreviewGuest.category,
            table_id: qrPreviewGuest.table_id,
            tableName: qrPreviewGuest.assignedTable?.name,
            invitationLink: qrPreviewGuest.link,
          }}
          customer={customer}
          tableName={qrPreviewGuest.assignedTable?.name}
          invitationLink={qrPreviewGuest.link}
          onClose={() => setQrPreviewGuest(null)}
        />
      )}

      {/* Modal Import Massal */}
      {showBatchModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-xs">
          <div className="bg-[#fffdfa] border border-[#ded4be] rounded-3xl w-full max-w-lg p-6 shadow-xl space-y-4">
            <div className="flex items-center justify-between border-b border-[#eee5d4] pb-3">
              <div className="flex items-center gap-2 text-[#0e2c34]">
                <BookUser className="w-5 h-5 text-[#0f3b47]" />
                <h3 className="text-base font-bold text-[#0e2c34]">Tempel Daftar Tamu Sekaligus</h3>
              </div>
              <button
                type="button"
                onClick={() => setShowBatchModal(false)}
                className="text-[#6d8a93] hover:text-[#0e2c34] text-sm p-1"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <p className="text-xs text-[#52717b] leading-relaxed">
              Salin dan tempel daftar tamu Anda di sini (satu baris per tamu). Format: <code className="text-[#0e2c34] font-bold">Nama, Nomor HP, Jatah Tamu</code> (nomor HP &amp; jatah tamu opsional, jatah default 2 orang) atau cukup <code className="text-[#0e2c34] font-bold">Nama</code> saja jika belum ada nomor.
            </p>

            <textarea
              rows={8}
              value={batchText}
              onChange={(e) => setBatchText(e.target.value)}
              placeholder={`Budi Santoso, 081234567890, 2\nSiti Aminah & Keluarga, 085712345678, 4\nDr. Hendra Wijaya, 081987654321, 1\nReza Fahlevi`}
              className="w-full px-3.5 py-2.5 rounded-xl bg-[#faf6ee] border border-[#ded4be] text-[#0e2c34] text-xs leading-relaxed font-mono focus:outline-none focus:ring-2 focus:ring-[#0f3b47]"
            />

            {activeEventFilter && (
              <div className="bg-[#f0ebd9] border border-[#ded4be] rounded-2xl p-3 space-y-1.5">
                <label className="block text-xs font-bold text-[#0e2c34] flex items-center gap-1.5">
                  <Filter className="w-3.5 h-3.5 text-[#0f3b47]" />
                  <span>Pilihan Acara untuk Tamu yang Ditempel:</span>
                </label>
                <select
                  value={batchEventFilter}
                  onChange={(e) => {
                    if (e.target.value === '__CUSTOMIZE__') {
                      handleOpenEventModal();
                      return;
                    }
                    setBatchEventFilter(e.target.value);
                  }}
                  className="w-full px-3 py-2 rounded-xl bg-[#fffdfa] border border-[#ded4be] text-xs font-semibold text-[#0e2c34] focus:outline-none focus:ring-2 focus:ring-[#0f3b47]"
                >
                  <option value="all">Semua Acara (Standar)</option>
                  {eventSessions.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.label} Saja (&e={s.code})
                    </option>
                  ))}
                  <option value="__CUSTOMIZE__">+ Ubah / Tambah Acara...</option>
                </select>
                <p className="text-[10px] text-[#52717b] leading-tight">
                  Semua nama tamu yang ditempel sekaligus akan disetel ke pilihan acara ini.
                </p>
              </div>
            )}

            {giftFilterOn && (
              <div className="bg-[#faf6ee] border border-[#ded4be] rounded-2xl p-3">
                <label className="flex items-start gap-2.5 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={batchHideGift}
                    onChange={(e) => setBatchHideGift(e.target.checked)}
                    className="mt-0.5 w-4 h-4 accent-[#0f3b47] cursor-pointer"
                  />
                  <div className="text-xs">
                    <span className="font-bold text-[#0e2c34] block">Sembunyikan Wedding Gift untuk semua nama ini</span>
                    <span className="text-[11px] text-[#52717b] block leading-tight">
                      Tamu campuran? Tempel dua kali: sekali tanpa centang, sekali dengan centang.
                    </span>
                  </div>
                </label>
              </div>
            )}

            <div className="bg-[#f0ebd9] border border-[#ded4be] rounded-2xl p-3">
              <label className="flex items-start gap-2.5 cursor-pointer">
                <input
                  type="checkbox"
                  checked={replaceExisting}
                  onChange={(e) => setReplaceExisting(e.target.checked)}
                  className="mt-0.5 rounded border-[#ded4be] text-[#0f3b47] focus:ring-[#0f3b47]"
                />
                <div className="text-xs">
                  <span className="font-bold text-[#0e2c34] block">
                    Gantikan seluruh daftar tamu yang ada saat ini
                  </span>
                  <span className="text-[11px] text-[#52717b] block leading-tight">
                    {replaceExisting
                      ? 'Daftar lama akan digantikan seluruhnya oleh teks baru ini.'
                      : 'Daftar baru akan ditambahkan ke tamu yang sudah ada.'}
                  </span>
                </div>
              </label>
            </div>

            <div className="flex items-center justify-between pt-1">
              <span className="text-[11px] text-[#52717b]">
                {batchText.split('\n').filter((l) => l.trim()).length} baris terdeteksi
              </span>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setShowBatchModal(false)}
                  className="px-4 py-2 rounded-xl text-xs font-semibold text-[#52717b] hover:bg-[#f0ebd9] transition"
                >
                  Batal
                </button>
                <button
                  type="button"
                  onClick={handleImportBatch}
                  disabled={!batchText.trim()}
                  className="px-4 py-2 rounded-xl text-xs font-bold text-white bg-[#0f3b47] hover:bg-[#154e5e] disabled:opacity-40 transition shadow-xs"
                >
                  {replaceExisting ? 'Ganti Daftar' : 'Tambahkan'}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Modal Tambah / Edit Tamu */}
      {showAddModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-xs">
          <div className="bg-[#fffdfa] border border-[#ded4be] rounded-3xl w-full max-w-md p-6 shadow-xl space-y-4">
            <div className="flex items-center justify-between border-b border-[#eee5d4] pb-3">
              <div className="flex items-center gap-2 text-[#0e2c34]">
                <UserPlus className="w-5 h-5 text-teal-700" />
                <h3 className="text-base font-bold text-[#0e2c34]">
                  {editingGuest ? 'Edit Data Tamu' : 'Tambah Tamu Baru'}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setShowAddModal(false)}
                className="text-[#6d8a93] hover:text-[#0e2c34] text-sm p-1"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {formError && (
              <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-800 text-xs">
                {formError}
              </div>
            )}

            <form onSubmit={handleSaveGuest} className="space-y-3.5">
              <div>
                <label className="block text-xs font-bold text-[#0e2c34] mb-1">
                  Tipe Undangan
                </label>
                <div className="grid grid-cols-2 gap-2 p-1 rounded-xl bg-[#faf6ee] border border-[#ded4be]">
                  <button
                    type="button"
                    onClick={() => setInputIsGroup(false)}
                    className={`inline-flex items-center justify-center gap-1.5 py-1.5 rounded-lg text-xs font-bold transition cursor-pointer ${
                      !inputIsGroup
                        ? 'bg-[#0f3b47] text-white shadow-xs'
                        : 'text-[#52717b] hover:text-[#0e2c34]'
                    }`}
                  >
                    <UserPlus className="w-3.5 h-3.5" />
                    <span>Tamu Individu</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setInputIsGroup(true)}
                    className={`inline-flex items-center justify-center gap-1.5 py-1.5 rounded-lg text-xs font-bold transition cursor-pointer ${
                      inputIsGroup
                        ? 'bg-[#0f3b47] text-white shadow-xs'
                        : 'text-[#52717b] hover:text-[#0e2c34]'
                    }`}
                  >
                    <Users className="w-3.5 h-3.5" />
                    <span>Grup WhatsApp</span>
                  </button>
                </div>
              </div>

              <div>
                <label className="block text-xs font-bold text-[#0e2c34] mb-1">
                  {inputIsGroup ? 'Nama Grup WhatsApp' : 'Nama Tamu'} <span className="text-rose-600">*</span>
                </label>
                <input
                  type="text"
                  required
                  value={inputName}
                  onChange={(e) => setInputName(e.target.value)}
                  placeholder={
                    inputIsGroup
                      ? 'Contoh: Grup ABC / Alumni SMA'
                      : 'Contoh: Budi Santoso & Keluarga'
                  }
                  className="w-full px-3.5 py-2 rounded-xl bg-[#faf6ee] border border-[#ded4be] text-[#0e2c34] text-xs placeholder-[#819ea7] focus:outline-none focus:ring-2 focus:ring-[#0f3b47]"
                  autoFocus
                />
              </div>

              {activeGuestCategory && (
                <div>
                  <label className="block text-xs font-bold text-[#0e2c34] mb-1">
                    Kategori Tamu
                  </label>
                  <select
                    value={inputCategory}
                    onChange={(e) => setInputCategory(e.target.value as GuestCategory)}
                    className="w-full px-3 py-2 rounded-xl bg-[#faf6ee] border border-[#ded4be] text-[#0e2c34] text-xs font-semibold focus:outline-none focus:ring-2 focus:ring-[#0f3b47]"
                  >
                    <option value="Reguler">Reguler</option>
                    <option value="VIP">VIP</option>
                    <option value="VVIP">VVIP</option>
                  </select>
                </div>
              )}

              <div>
                <label className="block text-xs font-bold text-[#0e2c34] mb-1">
                  {inputIsGroup ? 'Jatah Maksimal Pax per Anggota Grup' : 'Jatah Tamu Maks.'}
                </label>
                <select
                  value={inputIsCustomPax ? 'custom' : inputMaxGuests}
                  onChange={(e) => {
                    if (e.target.value === 'custom') {
                      setInputIsCustomPax(true);
                      if (typeof inputMaxGuests === 'number' && inputMaxGuests <= 10) setInputMaxGuests(15);
                    } else {
                      setInputIsCustomPax(false);
                      setInputMaxGuests(parseInt(e.target.value, 10) || 2);
                    }
                  }}
                  className="w-full px-3 py-2 rounded-xl bg-[#faf6ee] border border-[#ded4be] text-[#0e2c34] text-xs font-semibold focus:outline-none focus:ring-2 focus:ring-[#0f3b47]"
                >
                  <option value={1}>1 Orang</option>
                  <option value={2}>2 Orang (Default)</option>
                  <option value={3}>3 Orang</option>
                  <option value={4}>4 Orang</option>
                  <option value={5}>5 Orang</option>
                  <option value={6}>6 Orang</option>
                  <option value={7}>7 Orang</option>
                  <option value={8}>8 Orang</option>
                  <option value={9}>9 Orang</option>
                  <option value={10}>10 Orang</option>
                  <option value="custom">Lainnya (Ketik Sendiri...)</option>
                </select>
                {inputIsCustomPax && (
                  <input
                    type="number"
                    min="1"
                    max="500"
                    value={inputMaxGuests}
                    onChange={(e) => {
                      const val = e.target.value;
                      if (val === '') {
                        setInputMaxGuests('');
                      } else {
                        const num = parseInt(val, 10);
                        if (!isNaN(num)) {
                          setInputMaxGuests(Math.min(500, Math.max(0, num)));
                        }
                      }
                    }}
                    onBlur={() => {
                      if (inputMaxGuests === '' || inputMaxGuests < 1) {
                        setInputMaxGuests(1);
                      }
                    }}
                    placeholder="Ketik jumlah tamu (misal: 15)"
                    className="w-full px-3 py-2 mt-1.5 rounded-xl bg-white border border-[#0f3b47] text-[#0e2c34] text-xs font-bold focus:outline-none focus:ring-2 focus:ring-[#0f3b47]"
                  />
                )}
              </div>

              {activeQrCheckin && (
                <div>
                  <label className="block text-xs font-bold text-[#0e2c34] mb-1">
                    Penempatan Meja
                  </label>
                  <select
                    value={inputTableId}
                    onChange={(e) => setInputTableId(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl bg-[#faf6ee] border border-[#ded4be] text-[#0e2c34] text-xs font-semibold focus:outline-none focus:ring-2 focus:ring-[#0f3b47]"
                  >
                    <option value="">Belum Ditentukan</option>
                    {tables.map((t) => (
                      <option key={t.id} value={t.id}>
                        MEJA {t.code || t.name} ({t.capacity} Kursi)
                      </option>
                    ))}
                  </select>
                </div>
              )}

              {activeEventFilter && (
                <div>
                  <div className="flex items-center justify-between mb-1.5">
                    <label className="block text-xs font-bold text-[#0e2c34]">
                      Pilihan Acara yang Diundang
                    </label>
                    <button
                      type="button"
                      onClick={handleOpenEventModal}
                      className="text-[11px] font-bold text-[#0f3b47] hover:underline"
                    >
                      Ubah Nama Acara
                    </button>
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    <button
                      type="button"
                      onClick={() => setInputEventFilter('all')}
                      className={`px-3 py-1.5 rounded-xl text-xs font-semibold border transition ${
                        !inputEventFilter || inputEventFilter === 'all'
                          ? 'bg-[#0f3b47] text-white border-[#0f3b47]'
                          : 'bg-[#faf6ee] text-[#0e2c34] border-[#ded4be] hover:bg-[#f0ebd9]'
                      }`}
                    >
                      Semua Acara
                    </button>
                    {eventSessions.map((s) => {
                      const selectedIds =
                        !inputEventFilter || inputEventFilter === 'all'
                          ? []
                          : inputEventFilter.split(',').map((v) => v.trim()).filter(Boolean);
                      const isChecked = selectedIds.includes(s.id);
                      return (
                        <button
                          key={s.id}
                          type="button"
                          onClick={() => {
                            if (selectedIds.length === 0) {
                              setInputEventFilter(s.id);
                              return;
                            }
                            const next = isChecked
                              ? selectedIds.filter((id) => id !== s.id)
                              : [...selectedIds, s.id];
                            if (next.length === 0 || next.length >= eventSessions.length) {
                              setInputEventFilter('all');
                            } else {
                              setInputEventFilter(next.join(','));
                            }
                          }}
                          className={`px-3 py-1.5 rounded-xl text-xs font-semibold border transition ${
                            isChecked
                              ? 'bg-[#0f3b47] text-white border-[#0f3b47]'
                              : 'bg-[#faf6ee] text-[#0e2c34] border-[#ded4be] hover:bg-[#f0ebd9]'
                          }`}
                        >
                          {s.label}
                        </button>
                      );
                    })}
                  </div>
                  <p className="text-[10px] text-[#5e7d87] mt-1">
                    Bisa pilih 1 acara, beberapa acara sekaligus, atau Semua Acara.
                  </p>
                </div>
              )}

              {!inputIsGroup && (
                <div>
                  <label className="block text-xs font-bold text-[#0e2c34] mb-1">
                    Nomor WhatsApp / HP
                  </label>
                  <div className="relative">
                    <Phone className="w-4 h-4 text-[#819ea7] absolute left-3.5 top-1/2 -translate-y-1/2" />
                    <input
                      type="tel"
                      value={inputPhone}
                      onChange={(e) => setInputPhone(e.target.value)}
                      placeholder="Contoh: 081234567890 atau 6281234567890"
                      className="w-full pl-9 pr-3.5 py-2 rounded-xl bg-[#faf6ee] border border-[#ded4be] text-[#0e2c34] text-xs placeholder-[#819ea7] focus:outline-none focus:ring-2 focus:ring-[#0f3b47]"
                    />
                  </div>
                </div>
              )}

              <div className="flex items-center justify-end gap-2 pt-3 border-t border-[#eee5d4]">
                <button
                  type="button"
                  onClick={() => setShowAddModal(false)}
                  className="px-4 py-2 rounded-xl text-xs font-semibold text-[#52717b] hover:bg-[#f0ebd9] transition"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  className="px-5 py-2 rounded-xl text-xs font-bold text-white bg-[#0f3b47] hover:bg-[#154e5e] transition shadow-xs"
                >
                  {editingGuest ? 'Simpan Perubahan' : 'Tambah Tamu'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Modal Template Pesan WhatsApp */}
      {showTemplateModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-xs">
          <div className="bg-[#fffdfa] border border-[#ded4be] rounded-3xl w-full max-w-lg p-6 shadow-xl space-y-4">
            <div className="flex items-center justify-between border-b border-[#eee5d4] pb-3">
              <div className="flex items-center gap-2 text-[#0e2c34]">
                <MessageCircle className="w-5 h-5 text-emerald-600" />
                <h3 className="text-base font-bold text-[#0e2c34]">Edit Template Pesan WhatsApp</h3>
              </div>
              <button
                type="button"
                onClick={() => setShowTemplateModal(false)}
                className="text-[#6d8a93] hover:text-[#0e2c34] text-sm p-1"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <p className="text-xs text-[#52717b] leading-relaxed">
              Jangan ubah <code className="text-[#0e2c34] font-mono font-bold">{"{nama}"}</code> dan <code className="text-[#0e2c34] font-mono font-bold">{"{link}"}</code> karena nama dan link otomatis terisi, teks yang lain silahkan diubah
            </p>

            <textarea
              rows={8}
              value={waTemplate}
              onChange={(e) => setWaTemplate(e.target.value)}
              className="w-full px-3.5 py-2.5 rounded-xl bg-[#faf6ee] border border-[#ded4be] text-[#0e2c34] text-xs leading-relaxed font-sans focus:outline-none focus:ring-2 focus:ring-[#0f3b47]"
            />

            <div className="flex items-center justify-between pt-2">
              <button
                type="button"
                onClick={() => {
                  setWaTemplate(DEFAULT_WA_TEMPLATE);
                  showToast('Template dikembalikan ke teks awal', 'info');
                }}
                className="text-xs text-[#52717b] hover:text-[#0e2c34] font-medium underline"
              >
                Reset ke template awal
              </button>
              <button
                type="button"
                onClick={() => {
                  const cleanedTemplate = normalizeLineBreaks(waTemplate);
                  setWaTemplate(cleanedTemplate);
                  localStorage.setItem(templateStorageKey, cleanedTemplate);
                  saveWaTemplateToCloud(customer, cleanedTemplate);
                  setShowTemplateModal(false);
                  showToast('Template pesan WhatsApp disimpan!', 'success');
                }}
                className="px-4 py-2 rounded-xl text-xs font-bold text-white bg-[#0f3b47] hover:bg-[#154e5e] transition shadow-xs"
              >
                Simpan & Selesai
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Modal Pengaturan Format & Base URL */}
      {showSettingsModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-xs">
          <div className="bg-[#fffdfa] border border-[#ded4be] rounded-3xl w-full max-w-md p-6 shadow-xl space-y-4">
            <div className="flex items-center justify-between border-b border-[#eee5d4] pb-3">
              <div className="flex items-center gap-2 text-[#0e2c34]">
                <Sliders className="w-5 h-5 text-[#0f3b47]" />
                <h3 className="text-base font-bold text-[#0e2c34]">Pengaturan Tautan Undangan</h3>
              </div>
              <button
                type="button"
                onClick={() => setShowSettingsModal(false)}
                className="text-[#6d8a93] hover:text-[#0e2c34] text-sm p-1"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="space-y-4 text-xs">
              <div>
                <label className="block font-bold text-[#0e2c34] mb-1">
                  Base URL Undangan
                </label>
                <input
                  type="text"
                  value={baseUrl}
                  onChange={(e) => handleBaseUrlChange(e.target.value)}
                  onBlur={handleBaseUrlBlur}
                  placeholder="masukkan link undangan anda (namapasangan.joyever.id)"
                  className="w-full px-3 py-2 rounded-xl bg-[#faf6ee] border border-[#ded4be] text-xs font-mono text-[#0e2c34] placeholder-[#819ea7] focus:outline-none focus:ring-2 focus:ring-[#0f3b47]"
                />
                <p className="text-[11px] text-[#52717b] mt-1 leading-relaxed">
                  Arahan: <span className="text-[#0e2c34] font-medium">masukkan link undangan anda (namapasangan.joyever.id)</span>
                </p>
              </div>

              <div>
                <label className="block font-bold text-[#0e2c34] mb-1">
                  Format Parameter Tautan
                </label>
                <div className="grid grid-cols-2 gap-2 pt-1">
                  <button
                    type="button"
                    onClick={() => setLinkFormat('random')}
                    className={`p-3 rounded-xl border text-left transition ${
                      linkFormat === 'random'
                        ? 'bg-[#0f3b47] text-white border-[#0f3b47] shadow-xs'
                        : 'bg-[#faf6ee] text-[#0e2c34] border-[#ded4be] hover:bg-[#f0ebd9]'
                    }`}
                  >
                    <span className="font-bold block text-xs">Link Kode Acak</span>
                    <span className="text-[10px] opacity-80 block mt-0.5">Nama tamu jadi kode acak. Disarankan</span>
                  </button>

                  {deviceLimit === 0 ? (
                    <button
                      type="button"
                      onClick={() => setLinkFormat('named')}
                      className={`p-3 rounded-xl border text-left transition ${
                        linkFormat === 'named'
                          ? 'bg-[#0f3b47] text-white border-[#0f3b47] shadow-xs'
                          : 'bg-[#faf6ee] text-[#0e2c34] border-[#ded4be] hover:bg-[#f0ebd9]'
                      }`}
                    >
                      <span className="font-bold block text-xs">Link Nama</span>
                      <span className="text-[10px] opacity-80 block mt-0.5">Nama tertulis jelas di link</span>
                    </button>
                  ) : (
                    <div className="p-3 rounded-xl border border-dashed border-[#ded4be] text-[10px] text-[#52717b] leading-relaxed">
                      <span className="font-bold block text-xs text-[#0e2c34]">Link Nama</span>
                      Tidak tersedia saat jumlah HP dibatasi
                    </div>
                  )}
                </div>
              </div>
            </div>

            <div className="flex justify-end pt-2 border-t border-[#eee5d4]">
              <button
                type="button"
                onClick={() => setShowSettingsModal(false)}
                className="px-5 py-2 rounded-xl text-xs font-bold text-white bg-[#0f3b47] hover:bg-[#154e5e] transition"
              >
                Tutup & Simpan
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Modal Atur Nama & Daftar Acara */}
      {showEventModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-xs">
          <div className="bg-[#fffdfa] border border-[#ded4be] rounded-3xl w-full max-w-md p-6 shadow-xl space-y-4">
            <div className="flex items-center justify-between border-b border-[#eee5d4] pb-3">
              <div>
                <h3 className="text-base font-bold text-[#0e2c34]">
                  Atur Nama & Daftar Acara
                </h3>
                <p className="text-[11px] text-[#5e7d87]">
                  Sesuaikan nama acara pernikahan Anda (mis. Acara Adat, Ngunduh Mantu, Ramah Tamah).
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowEventModal(false)}
                className="text-[#6d8a93] hover:text-[#0e2c34] p-1"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleSaveEventSessions} className="space-y-3 text-xs">
              <div className="space-y-2 max-h-64 overflow-y-auto pr-1">
                {editingSessions.map((sess, idx) => (
                  <div key={sess.id} className="flex items-center gap-2">
                    <span className="w-6 text-center font-mono font-bold text-[#5e7d87]">
                      {idx + 1}.
                    </span>
                    <input
                      type="text"
                      required
                      value={sess.label}
                      onChange={(e) =>
                        setEditingSessions((prev) =>
                          prev.map((item, i) =>
                            i === idx ? { ...item, label: e.target.value } : item
                          )
                        )
                      }
                      placeholder={`Nama Acara ${idx + 1}`}
                      className="flex-1 px-3 py-2 rounded-xl bg-[#faf6ee] border border-[#ded4be] text-[#0e2c34] font-semibold focus:outline-none focus:ring-2 focus:ring-[#0f3b47]"
                    />
                    {editingSessions.length > 1 && (
                      <button
                        type="button"
                        onClick={() =>
                          setEditingSessions((prev) => prev.filter((_, i) => i !== idx))
                        }
                        className="p-2 rounded-xl bg-rose-50 hover:bg-rose-100 text-rose-700"
                        title="Hapus acara ini"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>
                ))}
              </div>

              <div className="flex items-center justify-between pt-1">
                <button
                  type="button"
                  onClick={() =>
                    setEditingSessions((prev) => {
                      const nextIdx = prev.length + 1;
                      return [
                        ...prev,
                        {
                          id: `ev-${nextIdx}-${Date.now()}`,
                          label: `Acara ${nextIdx}`,
                          code: String(nextIdx),
                        },
                      ];
                    })
                  }
                  className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl bg-[#f0ebd9] hover:bg-[#e5dec8] text-[#0e2c34] font-bold"
                >
                  <UserPlus className="w-3.5 h-3.5" />
                  <span>+ Tambah Acara</span>
                </button>

                <button
                  type="button"
                  onClick={() => setEditingSessions(DEFAULT_EVENT_SESSIONS.map((s) => ({ ...s })))}
                  className="text-[11px] font-semibold text-[#5e7d87] hover:text-[#0e2c34] underline"
                >
                  Reset ke Akad & Resepsi
                </button>
              </div>

              <div className="flex items-center justify-end gap-2 pt-3 border-t border-[#eee5d4]">
                <button
                  type="button"
                  onClick={() => setShowEventModal(false)}
                  className="px-4 py-2 rounded-xl font-semibold text-[#52717b] hover:bg-[#f0ebd9]"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  className="px-5 py-2 rounded-xl font-bold text-white bg-[#0f3b47] hover:bg-[#154e5e]"
                >
                  Simpan Acara
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
