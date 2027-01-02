import React, { useState, useEffect, useMemo, useRef, useCallback } from 'react';
import type { Customer, Rsvp } from '../types/database';
import { getSupabase } from '../lib/supabase';
import { buildSeatNeeds, guestFitsTableSession, type SeatNeed } from '../lib/seating';
import {
  type WeddingTable,
  type TableShape,
  type GuestCategory,
  type FloorElement,
  loadStoredTables,
  saveStoredTables,
  saveStoredFloorElements,
  loadStoredFloorElements,
  loadStoredEventSessions,
  loadSharedConfigFromCloud,
  formatSeatCode,
  getShapePrefix,
  findSmartTablePosition,
  getOccupiedSeatsForTable,
  allocateTableSeats,
} from '../lib/tableSync';
import type { EventSessionItem } from '../lib/eventSessions';
import { TableFloorPlan } from './TableFloorPlan';
import {
  type InvitedGuest,
  loadStoredGuests,
  saveGuestsForCustomer,
  saveSeatingToCloud,
  type SeatingState,
  loadGuestsFromCloud,
} from './GuestLinksTab';
import { showToast } from '../lib/toast';
import {
  Armchair,
  Plus,
  Edit3,
  Trash2,
  Crown,
  Circle,
  Square,
  X,
  CheckCircle2,
  Search,
  Map as MapIcon,
  LayoutGrid,
  Users,
  Wand2,
  Printer,
  RefreshCw,
} from 'lucide-react';

const STATUS_LABEL: Record<SeatNeed['status'], string> = {
  hadir: 'Hadir',
  tidak_hadir: 'Tidak hadir',
  belum_pasti: 'Belum pasti',
  belum_rsvp: 'Belum RSVP',
};

const escapeHtml = (s: string) =>
  s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);

interface TableManagementTabProps {
  customer: Customer;
  userId?: string | null;
  hasGuestCategory?: boolean;
}

export const TableManagementTab: React.FC<TableManagementTabProps> = ({
  customer,
  userId,
  hasGuestCategory = false,
}) => {
  const [tables, setTables] = useState<WeddingTable[]>(() => loadStoredTables(customer));
  const [floorElements, setFloorElements] = useState<FloorElement[]>(() =>
    loadStoredFloorElements(customer)
  );
  const [eventSessions, setEventSessions] = useState<EventSessionItem[]>(() =>
    loadStoredEventSessions(customer)
  );
  const [guests, setGuests] = useState<InvitedGuest[]>(() =>
    loadStoredGuests(customer, userId || undefined)
  );
  const [viewMode, setViewMode] = useState<'floor' | 'cards'>(() =>
    typeof window !== 'undefined' && window.innerWidth >= 1024 ? 'floor' : 'cards'
  );
  const [savingStatus, setSavingStatus] = useState<'saved' | 'saving' | 'error'>('saved');
  const [rsvps, setRsvps] = useState<Rsvp[]>([]);
  const [autoPlan, setAutoPlan] = useState<{
    patches: Map<string, { table_id: string; seat_indices: number[]; seat_numbers: string }>;
    placed: number;
    leftover: string[];
    skippedDeclined: number;
  } | null>(null);
  const [searchQuery, setSearchQuery] = useState('');
  const [filterSession, setFilterSession] = useState<string>('all');

  // Modal Tambah/Edit Meja
  const [showTableModal, setShowTableModal] = useState(false);
  const [editingTable, setEditingTable] = useState<WeddingTable | null>(null);
  const [tableName, setTableName] = useState('');
  const [tableShape, setTableShape] = useState<TableShape>('round');
  const [tableCapacity, setTableCapacity] = useState<number>(8);
  const [tableCategory, setTableCategory] = useState<GuestCategory>('Reguler');
  const [tableSession, setTableSession] = useState<
    WeddingTable['session']
  >('Semua Sesi');
  const [tableNotes, setTableNotes] = useState('');

  // Modal Tambah Tamu ke Meja & Modal Lihat/Ubah Posisi Kursi
  const [assigningTable, setAssigningTable] = useState<WeddingTable | null>(null);
  const [preferredAssignSeat, setPreferredAssignSeat] = useState<number | undefined>(undefined);
  const [seatListTableId, setSeatListTableId] = useState<string | null>(null);
  const [guestSearch, setGuestSearch] = useState('');

  // Keadaan terakhir yang sama dengan cloud, per akun: yang dikirim hanya selisih terhadap ini
  const baselineRef = useRef<{ current: SeatingState }>({ current: { tables: [], elements: [], guests: [] } });

  useEffect(() => {
    let isCancelled = false;
    const local: SeatingState = {
      tables: loadStoredTables(customer),
      elements: loadStoredFloorElements(customer),
      guests: loadStoredGuests(customer, userId || undefined),
    };
    const baseline = { current: local };
    baselineRef.current = baseline;
    setTables(local.tables);
    setFloorElements(local.elements);
    setEventSessions(loadStoredEventSessions(customer));
    setGuests(local.guests);

    const syncData = async () => {
      const shared = await loadSharedConfigFromCloud(customer);
      if (!isCancelled && shared.tables && shared.tables.length > 0) {
        setTables(shared.tables);
        baseline.current = { ...baseline.current, tables: shared.tables };
      }
      if (!isCancelled && shared.floorElements) {
        setFloorElements(shared.floorElements);
        baseline.current = { ...baseline.current, elements: shared.floorElements };
      }
      if (!isCancelled && Array.isArray(shared.eventSessions)) {
        setEventSessions(shared.eventSessions);
      }
      const cloudGuests = await loadGuestsFromCloud(customer);
      if (!isCancelled && cloudGuests && cloudGuests.length > 0) {
        setGuests(cloudGuests);
        baseline.current = { ...baseline.current, guests: cloudGuests };
      }
    };
    syncData();

    const onSessionsUpdated = (e: Event) => {
      const detail = (e as CustomEvent).detail;
      const matchId = Boolean(customer.id && detail?.customerId === customer.id);
      const matchSlug = Boolean(customer.slug && detail?.slug === customer.slug);
      if (detail?.sessions && (matchId || matchSlug)) {
        setEventSessions(detail.sessions);
      }
    };
    window.addEventListener('joyever:sessions-updated', onSessionsUpdated);
    return () => {
      isCancelled = true;
      window.removeEventListener('joyever:sessions-updated', onSessionsUpdated);
    };
  }, [customer.id, customer.slug, userId]);

  // RSVP dibaca (tidak diubah) agar jumlah kursi mengikuti konfirmasi hadir
  const fetchRsvps = useCallback(async () => {
    if (!customer.id || customer.id.includes('demo')) return;
    const { data, error } = await getSupabase()
      .from('rsvps')
      .select('id, name, guest_param, attendance, guests, created_at')
      .eq('customer_id', customer.id);
    if (!error && Array.isArray(data)) setRsvps(data as Rsvp[]);
  }, [customer.id]);

  useEffect(() => {
    fetchRsvps();
    const onVisible = () => document.visibilityState === 'visible' && fetchRsvps();
    document.addEventListener('visibilitychange', onVisible);
    return () => document.removeEventListener('visibilitychange', onVisible);
  }, [fetchRsvps]);

  const seatNeeds = useMemo(() => {
    let savedCodes: Record<string, string> = {};
    try {
      savedCodes = JSON.parse(localStorage.getItem(`guest_codes_${customer.id}`) || '{}');
    } catch {}
    return buildSeatNeeds(guests, rsvps, savedCodes);
  }, [guests, rsvps, customer.id]);

  /** Kursi yang dibutuhkan tamu: jumlah hadir RSVP, atau jatah undangan bila belum RSVP. */
  const paxOf = (g: InvitedGuest) =>
    seatNeeds.get(g.id)?.pax ?? (g.max_guests && g.max_guests > 0 ? g.max_guests : 2);

  const freeSeatCount = (tbl: WeddingTable, ignoreIds?: Set<string>) => {
    const occ = getOccupiedSeatsForTable(tbl.id, guests, ignoreIds);
    let free = 0;
    for (let s = 1; s <= tbl.capacity; s++) if (!occ.has(s)) free++;
    return free;
  };

  const persistTablesAndGuests = async (
    nextTables: WeddingTable[],
    nextGuests: InvitedGuest[],
    nextElements: FloorElement[] = floorElements
  ) => {
    setTables(nextTables);
    setFloorElements(nextElements);
    setGuests(nextGuests);
    setSavingStatus('saving');
    saveStoredTables(customer, nextTables);
    saveGuestsForCustomer(customer, nextGuests, userId || undefined);
    const ok = await saveSeatingToCloud(customer, baselineRef.current, {
      tables: nextTables,
      elements: nextElements,
      guests: nextGuests,
    });
    setSavingStatus(ok ? 'saved' : 'error');
    if (!ok) showToast('Gagal menyimpan ke akun. Cek koneksi internet lalu coba lagi.', 'error');
  };

  const handleCommitLayout = async (
    nextTables: WeddingTable[],
    nextElements: FloorElement[]
  ) => {
    setTables(nextTables);
    setFloorElements(nextElements);
    setSavingStatus('saving');
    saveStoredTables(customer, nextTables);
    saveStoredFloorElements(customer, nextElements);
    const ok = await saveSeatingToCloud(customer, baselineRef.current, {
      tables: nextTables,
      elements: nextElements,
      guests,
    });
    setSavingStatus(ok ? 'saved' : 'error');
    if (!ok) showToast('Gagal menyimpan denah ke akun. Cek koneksi internet lalu coba lagi.', 'error');
  };

  const handleQuickAddTable = async (
    shape: TableShape,
    capacity: number,
    x: number,
    y: number
  ) => {
    const pfx = getShapePrefix(shape);
    const code = getNextAvailableCode(pfx);
    const newTbl: WeddingTable = {
      id: `tbl-${code.toLowerCase()}-${Date.now()}`,
      code,
      name: code,
      shape,
      capacity,
      category: 'Reguler',
      session: 'Semua Sesi',
      x,
      y,
      rotation: 0,
    };
    const nextTables = [...tables, newTbl];
    await handleCommitLayout(nextTables, floorElements);
    showToast(`Meja ${code} (${capacity} kursi) ditambahkan ke denah.`, 'success');
  };

  /** Nomor kursi tertinggi yang sedang dipakai di meja (0 jika kosong). */
  const highestUsedSeat = (tableId: string) =>
    Math.max(0, ...getOccupiedSeatsForTable(tableId, guests));

  const handleUpdateTableCapacity = async (tableId: string, nextCapacity: number) => {
    const used = highestUsedSeat(tableId);
    if (nextCapacity < used) {
      showToast(
        `Kursi nomor ${used} masih terisi. Pindahkan tamunya dulu sebelum mengurangi kursi.`,
        'error'
      );
      return;
    }
    const nextTables = tables.map((t) =>
      t.id === tableId ? { ...t, capacity: nextCapacity } : t
    );
    await handleCommitLayout(nextTables, floorElements);
  };

  const handleDuplicateTable = async (tbl: WeddingTable) => {
    const pfx = getShapePrefix(tbl.shape);
    const code = getNextAvailableCode(pfx);
    const baseX = typeof tbl.x === 'number' ? tbl.x : 260;
    const baseY = typeof tbl.y === 'number' ? tbl.y : 260;
    const pos = findSmartTablePosition(
      tbl.shape,
      tbl.capacity,
      tables,
      floorElements,
      { x: baseX, y: baseY }
    );
    const copy: WeddingTable = {
      ...tbl,
      id: `tbl-${code.toLowerCase()}-${Date.now()}`,
      code,
      name: code,
      x: pos.x,
      y: pos.y,
    };
    const nextTables = [...tables, copy];
    await handleCommitLayout(nextTables, floorElements);
    showToast(`Meja ${code} berhasil diduplikat!`, 'success');
  };

  const handleSwapGuests = async (guestAId: string, guestBId: string) => {
    if (guestAId === guestBId) return;
    const guestA = guests.find((g) => g.id === guestAId);
    const guestB = guests.find((g) => g.id === guestBId);
    if (!guestA || !guestB || !guestA.table_id || !guestB.table_id) return;

    const tableA = tables.find((t) => t.id === guestA.table_id);
    const tableB = tables.find((t) => t.id === guestB.table_id);
    if (!tableA || !tableB) return;

    const paxA = paxOf(guestA);
    const paxB = paxOf(guestB);
    if (paxA === 0 || paxB === 0) {
      showToast(
        `${paxA === 0 ? guestA.name : guestB.name} menjawab tidak hadir. Lepas dari meja, jangan ditukar.`,
        'info'
      );
      return;
    }
    const startA = guestA.seat_indices?.[0] || 1;
    const startB = guestB.seat_indices?.[0] || 1;

    const ignore = new Set([guestA.id, guestB.id]);
    const occB = getOccupiedSeatsForTable(tableB.id, guests, ignore);
    const allocA = allocateTableSeats(tableB, paxA, occB, startB);
    const sameTableExtra = tableA.id === tableB.id ? new Set(allocA.indices) : undefined;
    const occA = getOccupiedSeatsForTable(tableA.id, guests, ignore, sameTableExtra);
    const allocB = allocateTableSeats(tableA, paxB, occA, startA);

    // Jangan tukar bila salah satu tamu jadi duduk di kursi "lebih" (melebihi kapasitas meja)
    if (allocA.indices.some((s) => s > tableB.capacity) || allocB.indices.some((s) => s > tableA.capacity)) {
      showToast('Tidak bisa ditukar: jumlah orangnya berbeda dan kursinya tidak cukup.', 'error');
      return;
    }

    const nextGuests = guests.map((g) => {
      if (g.id === guestA.id) {
        return {
          ...g,
          table_id: tableB.id,
          seat_indices: allocA.indices,
          seat_numbers: allocA.numbers,
        };
      }
      if (g.id === guestB.id) {
        return {
          ...g,
          table_id: tableA.id,
          seat_indices: allocB.indices,
          seat_numbers: allocB.numbers,
        };
      }
      return g;
    });

    await persistTablesAndGuests(tables, nextGuests);
    showToast(`Posisi duduk ${guestA.name} & ${guestB.name} berhasil ditukar!`, 'success');
  };

  const getNextAvailableCode = (pfx: string, excludeId?: string) => {
    const existingCodes = new Set(
      tables
        .filter((t) => !excludeId || t.id !== excludeId)
        .map((t) => (t.code || t.name || '').toUpperCase())
    );
    let idx = 1;
    while (existingCodes.has(`${pfx}${idx}`)) {
      idx++;
    }
    return `${pfx}${idx}`;
  };

  const handleOpenAddTable = () => {
    setEditingTable(null);
    const pfx = getShapePrefix('round');
    const code = getNextAvailableCode(pfx);
    setTableName(code);
    setTableShape('round');
    setTableCapacity(8);
    setTableCategory('Reguler');
    setTableSession('Semua Sesi');
    setTableNotes('');
    setShowTableModal(true);
  };

  const handleOpenEditTable = (tbl: WeddingTable) => {
    setEditingTable(tbl);
    setTableName(tbl.code || tbl.name);
    setTableShape(tbl.shape);
    setTableCapacity(tbl.capacity);
    setTableCategory(tbl.category);
    setTableSession(tbl.session);
    setTableNotes(tbl.notes || '');
    setShowTableModal(true);
  };

  const handleSaveTable = async (e: React.FormEvent) => {
    e.preventDefault();
    const pfx = getShapePrefix(tableShape);
    const autoCode = getNextAvailableCode(pfx, editingTable?.id);
    const code = tableName.trim() || autoCode;

    let nextTables: WeddingTable[];
    let nextGuests = guests;
    if (editingTable) {
      const used = highestUsedSeat(editingTable.id);
      if (tableCapacity < used) {
        showToast(
          `Kursi nomor ${used} masih terisi. Pindahkan tamunya dulu sebelum mengurangi kursi.`,
          'error'
        );
        return;
      }
      // Nama/kode meja berubah: perbarui kode kursi tamu (mis. A1-01 → A5-01) agar Entrance Pass tidak basi
      if (code !== (editingTable.code || editingTable.name)) {
        nextGuests = guests.map((g) =>
          g.table_id === editingTable.id && Array.isArray(g.seat_indices) && g.seat_indices.length > 0
            ? { ...g, seat_numbers: g.seat_indices.map((s) => formatSeatCode(code, s)).join(', ') }
            : g
        );
      }
      nextTables = tables.map((t) =>
        t.id === editingTable.id
          ? {
              ...t,
              code,
              name: code,
              shape: tableShape,
              capacity: tableCapacity,
              category: tableCategory,
              session: tableSession,
              notes: tableNotes.trim() || undefined,
            }
          : t
      );
      showToast(`Meja ${code} berhasil diperbarui!`, 'success');
    } else {
      const pos = findSmartTablePosition(tableShape, tableCapacity, tables, floorElements);
      const newTbl: WeddingTable = {
        id: `tbl-${code.toLowerCase()}-${Date.now()}`,
        code,
        name: code,
        shape: tableShape,
        capacity: tableCapacity,
        category: tableCategory,
        session: tableSession,
        notes: tableNotes.trim() || undefined,
        x: pos.x,
        y: pos.y,
        rotation: 0,
      };
      nextTables = [...tables, newTbl];
      showToast(`Meja ${code} berhasil ditambahkan!`, 'success');
    }

    setShowTableModal(false);
    await persistTablesAndGuests(nextTables, nextGuests);
  };

  const handleDeleteTable = async (tbl: WeddingTable) => {
    if (!window.confirm(`Hapus "${tbl.name}"? Tamu di meja ini akan dilepas dari meja.`)) return;
    const nextTables = tables.filter((t) => t.id !== tbl.id);
    // Lepas juga nomor kursinya agar Entrance Pass tidak menampilkan kursi dari meja yang sudah dihapus
    const nextGuests = guests.map((g) =>
      g.table_id === tbl.id
        ? { ...g, table_id: undefined, seat_indices: undefined, seat_numbers: undefined }
        : g
    );
    await persistTablesAndGuests(nextTables, nextGuests);
    showToast(`Meja "${tbl.name}" telah dihapus.`, 'info');
  };

  const handleAssignGuestToTable = async (
    guestId: string,
    tableId: string | undefined,
    preferredStartSeat?: number
  ) => {
    const targetGuest = guests.find((g) => g.id === guestId);
    if (!targetGuest) return;
    const pax = paxOf(targetGuest);
    const targetTable = tableId ? tables.find((t) => t.id === tableId) : undefined;

    if (targetTable) {
      if (pax === 0) {
        showToast(`${targetGuest.name} menjawab tidak hadir, jadi tidak perlu kursi.`, 'info');
        return;
      }
      const free = freeSeatCount(targetTable, new Set([guestId]));
      if (free < pax) {
        showToast(
          `Meja ${targetTable.code || targetTable.name} hanya sisa ${free} kursi, ${targetGuest.name} butuh ${pax}.`,
          'error'
        );
        return;
      }
    }

    let assignedIndices: number[] | undefined;
    let assignedSeatNumbers: string | undefined;

    if (tableId && targetTable) {
      const occupied = getOccupiedSeatsForTable(tableId, guests, new Set([guestId]));
      const alloc = allocateTableSeats(targetTable, pax, occupied, preferredStartSeat || 1);
      assignedIndices = alloc.indices;
      assignedSeatNumbers = alloc.numbers;
    }

    const nextGuests = guests.map((g) =>
      g.id === guestId
        ? {
            ...g,
            table_id: tableId,
            seat_indices: tableId ? assignedIndices : undefined,
            seat_numbers: tableId ? assignedSeatNumbers : undefined,
          }
        : g
    );
    await persistTablesAndGuests(tables, nextGuests);
    if (tableId && assignedSeatNumbers) {
      showToast(`Tamu ditempatkan di kursi ${assignedSeatNumbers}`, 'success');
    } else {
      showToast(tableId ? 'Tamu berhasil ditempatkan ke meja!' : 'Tamu dilepas dari meja.', 'success');
    }
  };

  // Langkah 1: susun rencana (belum disimpan) lalu tampilkan pratinjau
  const handleAutoAssignGuests = () => {
    if (tables.length === 0) {
      showToast('Tambahkan minimal 1 meja dulu (atau pilih Template Denah).', 'info');
      return;
    }
    const pending = guests.filter(
      (g) => !g.table_id || !tables.some((t) => t.id === g.table_id)
    );
    const skippedDeclined = pending.filter((g) => paxOf(g) === 0).length;
    const toPlace = pending.filter((g) => paxOf(g) > 0);
    if (toPlace.length === 0) {
      showToast('Semua tamu yang hadir sudah mendapat meja.', 'info');
      return;
    }

    const occupiedByTable = new Map<string, Set<number>>();
    tables.forEach((t) => occupiedByTable.set(t.id, getOccupiedSeatsForTable(t.id, guests)));
    const getFreeSeats = (tbl: WeddingTable) => {
      const occ = occupiedByTable.get(tbl.id)!;
      const free: number[] = [];
      for (let s = 1; s <= tbl.capacity; s++) if (!occ.has(s)) free.push(s);
      return free;
    };

    // Prioritas VVIP -> VIP -> Reguler bila kategori aktif; rombongan besar dulu agar tidak terpecah sisa kursi
    const catRank = (c?: string) => (c === 'VVIP' ? 0 : c === 'VIP' ? 1 : 2);
    const ordered = [...toPlace].sort(
      (a, b) =>
        (hasGuestCategory ? catRank(a.category) - catRank(b.category) : 0) || paxOf(b) - paxOf(a)
    );

    const patches = new Map<string, { table_id: string; seat_indices: number[]; seat_numbers: string }>();
    const leftover: string[] = [];
    for (const guest of ordered) {
      const pax = paxOf(guest);
      // Hanya meja yang sesinya cocok dengan undangan tamu (mis. tamu Akad tidak ke meja khusus Resepsi)
      const fitting = tables.filter((t) => guestFitsTableSession(guest.event_filter, t, eventSessions));
      const candidates = hasGuestCategory
        ? [
            ...fitting.filter((t) => t.category === (guest.category || 'Reguler')),
            ...fitting.filter((t) => t.category !== (guest.category || 'Reguler')),
          ]
        : fitting;
      const tbl = candidates.find((t) => getFreeSeats(t).length >= pax);
      if (!tbl) {
        leftover.push(guest.name);
        continue;
      }
      const seats = getFreeSeats(tbl).slice(0, pax);
      seats.forEach((s) => occupiedByTable.get(tbl.id)!.add(s));
      const code = tbl.code || tbl.name || 'A1';
      patches.set(guest.id, {
        table_id: tbl.id,
        seat_indices: seats,
        seat_numbers: seats.map((s) => formatSeatCode(code, s)).join(', '),
      });
    }

    if (patches.size === 0) {
      showToast('Kursi di meja yang cocok sudah penuh. Tambah meja atau perbesar kapasitas kursi.', 'info');
      return;
    }
    setAutoPlan({ patches, placed: patches.size, leftover, skippedDeclined });
  };

  // Langkah 2: simpan setelah pengguna menekan "Terapkan"
  const applyAutoPlan = async () => {
    if (!autoPlan) return;
    const { patches, placed } = autoPlan;
    setAutoPlan(null);
    const nextGuests = guests.map((g) => {
      const patch = patches.get(g.id);
      return patch ? { ...g, ...patch } : g;
    });
    await persistTablesAndGuests(tables, nextGuests);
    showToast(`${placed} tamu berhasil ditempatkan otomatis ke meja!`, 'success');
  };

  // Rapikan kursi agar sesuai RSVP terbaru: lepas tamu yang tidak hadir, kurangi/tambah kursi sesuai jumlah hadir
  const rsvpAdjustments = useMemo(() => {
    const items: { guest: InvitedGuest; from: number; to: number }[] = [];
    guests.forEach((g) => {
      if (!g.table_id || !tables.some((t) => t.id === g.table_id)) return;
      const need = seatNeeds.get(g.id);
      if (!need || (need.status !== 'hadir' && need.status !== 'tidak_hadir')) return;
      const held = Array.isArray(g.seat_indices) && g.seat_indices.length > 0 ? g.seat_indices.length : need.quota;
      if (held !== need.pax) items.push({ guest: g, from: held, to: need.pax });
    });
    return items;
  }, [guests, tables, seatNeeds]);

  const handleApplyRsvpAdjustments = async () => {
    if (rsvpAdjustments.length === 0) return;
    let working = guests;
    let grownFail = 0;
    for (const { guest, to } of rsvpAdjustments) {
      const tbl = tables.find((t) => t.id === guest.table_id)!;
      const code = tbl.code || tbl.name || 'A1';
      const current = working.find((g) => g.id === guest.id)!;
      let indices: number[] | undefined;
      if (to === 0) {
        indices = undefined;
      } else {
        const held = [...(current.seat_indices || [])].sort((a, b) => a - b);
        if (held.length >= to) {
          indices = held.slice(0, to);
        } else {
          const occ = getOccupiedSeatsForTable(tbl.id, working, new Set([guest.id]));
          held.forEach((s) => occ.add(s));
          const extra: number[] = [];
          for (let s = 1; s <= tbl.capacity && held.length + extra.length < to; s++) if (!occ.has(s)) extra.push(s);
          if (held.length + extra.length < to) {
            grownFail++;
            continue; // meja tidak cukup: biarkan apa adanya, tamu ini perlu dipindah manual
          }
          indices = [...held, ...extra].sort((a, b) => a - b);
        }
      }
      working = working.map((g) =>
        g.id === guest.id
          ? indices
            ? { ...g, seat_indices: indices, seat_numbers: indices.map((s) => formatSeatCode(code, s)).join(', ') }
            : { ...g, table_id: undefined, seat_indices: undefined, seat_numbers: undefined }
          : g
      );
    }
    await persistTablesAndGuests(tables, working);
    showToast(
      grownFail > 0
        ? `Kursi disesuaikan. ${grownFail} tamu butuh kursi tambahan tapi mejanya penuh — pindahkan manual.`
        : 'Kursi sudah disesuaikan dengan RSVP terbaru.',
      grownFail > 0 ? 'info' : 'success'
    );
  };

  // Daftar tamu per meja yang siap dicetak / disimpan PDF untuk penerima tamu & WO
  const handlePrintSeating = () => {
    if (tables.length === 0) {
      showToast('Belum ada meja untuk dicetak.', 'info');
      return;
    }
    const win = window.open('', '_blank');
    if (!win) {
      showToast('Pop-up diblokir browser. Izinkan pop-up untuk mencetak.', 'error');
      return;
    }
    const sections = tables
      .map((tbl) => {
        const code = tbl.code || tbl.name;
        const seated = guests
          .filter((g) => g.table_id === tbl.id)
          .map((g) => ({ g, seats: [...(g.seat_indices || [])].sort((a, b) => a - b) }))
          .sort((a, b) => (a.seats[0] || 999) - (b.seats[0] || 999));
        const used = seated.reduce((n, s) => n + (s.seats.length || paxOf(s.g)), 0);
        const rows = seated.length
          ? seated
              .map(
                ({ g, seats }) =>
                  `<tr><td>${escapeHtml(g.seat_numbers || seats.map((s) => formatSeatCode(code, s)).join(', ') || '-')}</td><td>${escapeHtml(g.name)}</td><td>${seats.length || paxOf(g)}</td><td>${STATUS_LABEL[seatNeeds.get(g.id)?.status || 'belum_rsvp']}</td></tr>`
              )
              .join('')
          : '<tr><td colspan="4" class="empty">Belum ada tamu</td></tr>';
        return `<section><h2>Meja ${escapeHtml(code)}${tbl.notes ? ` <small>${escapeHtml(tbl.notes)}</small>` : ''}</h2><p>${used}/${tbl.capacity} kursi · ${escapeHtml(tbl.session || 'Semua Sesi')}${hasGuestCategory ? ` · ${escapeHtml(tbl.category)}` : ''}</p><table><thead><tr><th>Kursi</th><th>Nama Tamu</th><th>Orang</th><th>RSVP</th></tr></thead><tbody>${rows}</tbody></table></section>`;
      })
      .join('');
    win.document.write(`<!DOCTYPE html><html><head><meta charset="utf-8"><title>Daftar Meja - ${escapeHtml(customer.couple_names || '')}</title><style>
      body{font-family:system-ui,sans-serif;color:#0e2c34;margin:24px}h1{font-size:20px;margin:0 0 4px}
      .sub{color:#52717b;font-size:12px;margin:0 0 20px}section{break-inside:avoid;margin-bottom:22px}
      h2{font-size:15px;margin:0}h2 small{font-weight:normal;color:#52717b}section>p{font-size:11px;color:#52717b;margin:2px 0 6px}
      table{width:100%;border-collapse:collapse;font-size:12px}th,td{border:1px solid #ded4be;padding:5px 8px;text-align:left}
      th{background:#f0ebd9}td.empty{color:#8aa3ac;font-style:italic}
    </style></head><body><h1>Daftar Tamu per Meja</h1><p class="sub">${escapeHtml(customer.couple_names || '')} · ${tables.length} meja · ${totalFilled}/${totalCapacity} kursi terisi</p>${sections}<script>window.onload=()=>window.print()<\/script></body></html>`);
    win.document.close();
  };

  // Enrich tables with seated guests and seat numbers
  const enrichedTables = useMemo(() => {
    return tables
      .filter((t) => {
        const matchSearch =
          !searchQuery.trim() ||
          t.name.toLowerCase().includes(searchQuery.toLowerCase()) ||
          (t.notes && t.notes.toLowerCase().includes(searchQuery.toLowerCase()));
        // Meja "Semua Sesi" ikut tampil di setiap filter sesi
        const matchSession =
          filterSession === 'all' || t.session === filterSession || !t.session || t.session === 'Semua Sesi';
        return matchSearch && matchSession;
      })
      .map((tbl) => {
        const assignedGuests = guests.filter((g) => g.table_id === tbl.id);
        const usedSeats = new Set<number>();

        // First pass: register guests that already have explicit seat_indices
        assignedGuests.forEach((g) => {
          if (Array.isArray(g.seat_indices) && g.seat_indices.length > 0) {
            g.seat_indices.forEach((s) => usedSeats.add(s));
          }
        });

        let fallbackCursor = 1;
        let totalPax = 0;
        const seatedBreakdown = assignedGuests.map((g) => {
          const pax = g.max_guests && g.max_guests > 0 ? g.max_guests : 2; // dipakai bila data lama belum punya nomor kursi

          let seatIndices: number[];
          if (Array.isArray(g.seat_indices) && g.seat_indices.length > 0) {
            seatIndices = g.seat_indices;
          } else {
            seatIndices = [];
            for (let k = 0; k < pax; k++) {
              while (usedSeats.has(fallbackCursor)) fallbackCursor++;
              seatIndices.push(fallbackCursor);
              usedSeats.add(fallbackCursor);
              fallbackCursor++;
            }
          }

          const tblCode = tbl.code || tbl.name || 'A1';
          const sorted = [...seatIndices].sort((a, b) => a - b);
          const seatLabel =
            sorted.length <= 2
              ? sorted.map((s) => formatSeatCode(tblCode, s)).join(' & ')
              : sorted.map((s) => formatSeatCode(tblCode, s)).join(', ');

          totalPax += seatIndices.length;
          const need = seatNeeds.get(g.id);
          return {
            ...g,
            pax: seatIndices.length,
            seatIndices,
            seatLabel,
            rsvpStatus: need?.status,
            rsvpPax: need?.pax,
          };
        });
        return {
          ...tbl,
          seatedBreakdown,
          filledSeats: totalPax,
          availableSeats: Math.max(0, tbl.capacity - totalPax),
        };
      });
  }, [tables, guests, searchQuery, filterSession, seatNeeds]);

  const totalCapacity = useMemo(
    () => tables.reduce((acc, t) => acc + t.capacity, 0),
    [tables]
  );
  const totalFilled = useMemo(
    () =>
      guests
        .filter((g) => g.table_id && tables.some((t) => t.id === g.table_id))
        .reduce(
          (acc, g) =>
            acc +
            (Array.isArray(g.seat_indices) && g.seat_indices.length > 0
              ? g.seat_indices.length
              : g.max_guests && g.max_guests > 0
              ? g.max_guests
              : 2),
          0
        ),
    [guests, tables]
  );
  // Tamu yang menjawab tidak hadir tidak perlu kursi, jadi tidak masuk daftar "belum dapat meja".
  // max_guests diganti jumlah kursi yang dibutuhkan hanya untuk tampilan denah (tidak disimpan).
  const unassignedGuests = useMemo(
    () =>
      guests
        .filter((g) => !g.table_id || !tables.some((t) => t.id === g.table_id))
        .filter((g) => seatNeeds.get(g.id)?.status !== 'tidak_hadir')
        .map((g) => ({ ...g, max_guests: seatNeeds.get(g.id)?.pax ?? g.max_guests })),
    [guests, tables, seatNeeds]
  );
  const declinedUnseatedCount = guests.filter(
    (g) =>
      (!g.table_id || !tables.some((t) => t.id === g.table_id)) &&
      seatNeeds.get(g.id)?.status === 'tidak_hadir'
  ).length;

  // Helper visual kursi meja tipe A (Bundar), B (Persegi Panjang), C (Persegi Sama Sisi)
  const renderTableShapePreview = (
    tbl: WeddingTable & { seatedBreakdown: { seatIndices: number[] }[] }
  ) => {
    const tableCode = tbl.code || tbl.name || 'A1';
    const capacity = tbl.capacity;
    const occupiedSet = new Set<number>();
    tbl.seatedBreakdown.forEach((g) => g.seatIndices.forEach((s) => occupiedSet.add(s)));
    const seats = Array.from({ length: capacity }, (_, i) => occupiedSet.has(i + 1));

    if (tbl.shape === 'round') {
      return (
        <div className="relative w-32 h-32 mx-auto my-2 flex items-center justify-center">
          {seats.map((isFilled, idx) => {
            const angle = (idx / capacity) * 2 * Math.PI - Math.PI / 2;
            const radius = 50;
            const x = Math.cos(angle) * radius;
            const y = Math.sin(angle) * radius;
            return (
              <div
                key={idx}
                style={{ transform: `translate(${x}px, ${y}px)` }}
                title={`${formatSeatCode(tableCode, idx + 1)}: ${isFilled ? 'Terisi' : 'Kosong'}`}
                className={`absolute w-5 h-5 rounded-full border text-[8px] font-bold flex items-center justify-center transition ${
                  isFilled
                    ? 'bg-[#0f3b47] text-[#DFD0B8] border-[#0f3b47] shadow-xs'
                    : 'bg-[#fffdfa] text-[#7c97a0] border-[#d5c8ad]'
                }`}
              >
                {String(idx + 1).padStart(2, '0')}
              </div>
            );
          })}
          {/* Meja A (Bundar) Tengah: Menampilkan kode meja A1 */}
          <div className="w-16 h-16 rounded-full bg-[#f0ebd9] border-2 border-[#cdbe9f] flex flex-col items-center justify-center text-center shadow-inner">
            <span className="text-base font-black text-[#0f3b47] font-mono tracking-wider">{tableCode}</span>
          </div>
        </div>
      );
    }

    if (tbl.shape === 'rect') {
      const topHalf = Math.ceil(capacity / 2);
      const topSeats = seats.slice(0, topHalf);
      const bottomSeats = seats.slice(topHalf);

      return (
        <div className="w-full py-3 flex flex-col items-center justify-center gap-1.5 my-1">
          <div className="flex items-center justify-center gap-1.5">
            {topSeats.map((isFilled, idx) => (
              <div
                key={idx}
                className={`w-6 h-5 rounded-t-md border text-[8px] font-bold flex items-center justify-center ${
                  isFilled
                    ? 'bg-[#0f3b47] text-[#DFD0B8] border-[#0f3b47]'
                    : 'bg-[#fffdfa] text-[#7c97a0] border-[#d5c8ad]'
                }`}
              >
                {String(idx + 1).padStart(2, '0')}
              </div>
            ))}
          </div>

          <div className="w-36 h-10 rounded-xl bg-[#f0ebd9] border-2 border-[#cdbe9f] flex items-center justify-center shadow-inner px-3">
            <span className="text-base font-black text-[#0f3b47] font-mono tracking-wider">{tableCode}</span>
          </div>

          <div className="flex items-center justify-center gap-1.5">
            {bottomSeats.map((isFilled, idx) => (
              <div
                key={idx}
                className={`w-6 h-5 rounded-b-md border text-[8px] font-bold flex items-center justify-center ${
                  isFilled
                    ? 'bg-[#0f3b47] text-[#DFD0B8] border-[#0f3b47]'
                    : 'bg-[#fffdfa] text-[#7c97a0] border-[#d5c8ad]'
                }`}
              >
                {String(topHalf + idx + 1).padStart(2, '0')}
              </div>
            ))}
          </div>
        </div>
      );
    }

    // tbl.shape === 'square' (Tipe C - Meja Persegi Sama Sisi)
    return (
      <div className="relative w-32 h-32 mx-auto my-2 flex items-center justify-center">
        {seats.map((isFilled, idx) => {
          const side = idx % 4;
          const offset = Math.floor(idx / 4);
          const baseDist = 48;
          const spread = offset === 0 ? 0 : (offset % 2 === 1 ? -16 : 16);
          let x = 0;
          let y = 0;
          if (side === 0) { x = spread; y = -baseDist; }
          else if (side === 1) { x = baseDist; y = spread; }
          else if (side === 2) { x = spread; y = baseDist; }
          else { x = -baseDist; y = spread; }

          return (
            <div
              key={idx}
              style={{ transform: `translate(${x}px, ${y}px)` }}
              className={`absolute w-5 h-5 rounded-md border text-[8px] font-bold flex items-center justify-center ${
                isFilled
                  ? 'bg-[#0f3b47] text-[#DFD0B8] border-[#0f3b47]'
                  : 'bg-[#fffdfa] text-[#7c97a0] border-[#d5c8ad]'
              }`}
            >
              {String(idx + 1).padStart(2, '0')}
            </div>
          );
        })}
        <div className="w-16 h-16 rounded-xl bg-[#f0ebd9] border-2 border-[#cdbe9f] flex flex-col items-center justify-center text-center shadow-inner">
          <span className="text-base font-black text-[#0f3b47] font-mono tracking-wider">{tableCode}</span>
        </div>
      </div>
    );
  };

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-xl sm:text-2xl font-bold text-[#0e2c34] flex items-center gap-2">
            <Armchair className="w-6 h-6 text-[#0f3b47]" />
            <span>Atur Meja & Denah</span>
          </h1>
          <p className="text-xs text-[#52717b] mt-1">
            Atur posisi meja, panggung, stand makanan, dan kursi tamu untuk acara Anda.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 self-start sm:self-auto">
          <div className="inline-flex rounded-xl bg-[#f0ebd9] border border-[#ded4be] p-1">
            <button
              type="button"
              onClick={() => setViewMode('floor')}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-bold transition ${
                viewMode === 'floor'
                  ? 'bg-[#0f3b47] text-white shadow-2xs'
                  : 'text-[#4d6b75] hover:text-[#0e2c34]'
              }`}
            >
              <MapIcon className="w-3.5 h-3.5" />
              <span>Denah</span>
            </button>
            <button
              type="button"
              onClick={() => setViewMode('cards')}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-bold transition ${
                viewMode === 'cards'
                  ? 'bg-[#0f3b47] text-white shadow-2xs'
                  : 'text-[#4d6b75] hover:text-[#0e2c34]'
              }`}
            >
              <LayoutGrid className="w-3.5 h-3.5" />
              <span>Daftar Meja</span>
            </button>
          </div>

          {unassignedGuests.length > 0 && tables.length > 0 && (
            <button
              type="button"
              onClick={handleAutoAssignGuests}
              className="inline-flex items-center gap-1.5 px-3.5 py-2.5 rounded-xl text-xs font-bold text-[#0e2c34] bg-[#f0ebd9] hover:bg-[#e5dec8] border border-[#cdbe9f] shadow-2xs transition"
              title="Masukkan semua tamu yang belum dapat meja ke kursi kosong secara otomatis"
            >
              <Wand2 className="w-3.5 h-3.5 text-[#0f3b47]" />
              <span>Isi Otomatis</span>
            </button>
          )}

          {tables.length > 0 && (
            <button
              type="button"
              onClick={handlePrintSeating}
              className="inline-flex items-center gap-1.5 px-3.5 py-2.5 rounded-xl text-xs font-bold text-[#0e2c34] bg-[#f0ebd9] hover:bg-[#e5dec8] border border-[#cdbe9f] shadow-2xs transition"
              title="Cetak atau simpan PDF daftar tamu per meja untuk penerima tamu & WO"
            >
              <Printer className="w-3.5 h-3.5 text-[#0f3b47]" />
              <span>Cetak Daftar</span>
            </button>
          )}

          <button
            type="button"
            onClick={handleOpenAddTable}
            className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl text-xs font-bold text-white bg-[#0f3b47] hover:bg-[#154e5e] shadow-xs transition"
          >
            <Plus className="w-4 h-4" />
            <span>Tambah Meja</span>
          </button>
        </div>
      </div>

      {/* Ringkasan Statistik Ringkas & Mobile-Friendly */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-2.5 sm:gap-3.5">
        <div className="bg-[#fffdfa] border border-[#e3dac8] rounded-2xl p-3 sm:p-4 shadow-xs">
          <span className="text-[11px] font-bold text-[#5e7d87] block">Total Meja</span>
          <p className="text-xl sm:text-2xl font-extrabold text-[#0e2c34] mt-0.5 tabular-nums">
            {tables.length} Meja
          </p>
          <span className="text-[11px] text-[#6d8b94] mt-0.5 block">
            {tables.filter((t) => t.shape === 'round').length} Bundar •{' '}
            {tables.filter((t) => t.shape !== 'round').length} Persegi
          </span>
        </div>

        <div className="bg-[#fffdfa] border border-[#e3dac8] rounded-2xl p-3 sm:p-4 shadow-xs">
          <span className="text-[11px] font-bold text-[#5e7d87] block">Kursi Terisi</span>
          <p className="text-xl sm:text-2xl font-extrabold text-teal-800 mt-0.5 tabular-nums">
            {totalFilled} / {totalCapacity}
          </p>
          <div className="w-full h-1.5 bg-[#eee5d4] rounded-full overflow-hidden mt-1.5">
            <div
              className="h-full bg-[#0f3b47] rounded-full transition-all"
              style={{
                width: `${totalCapacity > 0 ? Math.min(100, Math.round((totalFilled / totalCapacity) * 100)) : 0}%`,
              }}
            />
          </div>
        </div>

        <div className="bg-[#fffdfa] border border-[#e3dac8] rounded-2xl p-3 sm:p-4 shadow-xs">
          <span className="text-[11px] font-bold text-[#5e7d87] block">Kursi Kosong</span>
          <p className="text-xl sm:text-2xl font-extrabold text-emerald-700 mt-0.5 tabular-nums">
            {Math.max(0, totalCapacity - totalFilled)} Kursi
          </p>
          <span className="text-[11px] text-[#6d8b94] mt-0.5 block">Siap ditempati</span>
        </div>

        <div className="bg-[#fffdfa] border border-[#e3dac8] rounded-2xl p-3 sm:p-4 shadow-xs">
          <span className="text-[11px] font-bold text-[#5e7d87] block">Belum Dapat Meja</span>
          <p className="text-xl sm:text-2xl font-extrabold text-amber-700 mt-0.5 tabular-nums">
            {unassignedGuests.length} Tamu
          </p>
          <span className="text-[11px] text-[#6d8b94] mt-0.5 block">
            {declinedUnseatedCount > 0
              ? `${declinedUnseatedCount} tamu tidak hadir tidak dihitung`
              : viewMode === 'floor'
              ? 'Ketuk tamu, lalu ketuk kursi'
              : 'Klik Atur Kursi di meja'}
          </span>
        </div>
      </div>

      <p className="text-[11px] text-[#52717b] -mt-2 px-1">
        Jumlah kursi tiap tamu mengikuti jawaban RSVP (jumlah yang hadir). Tamu yang belum RSVP memakai jatah undangannya.
      </p>

      {/* Kursi yang tidak lagi sesuai jawaban RSVP terbaru */}
      {rsvpAdjustments.length > 0 && (
        <div className="flex flex-col sm:flex-row sm:items-center gap-3 p-4 rounded-2xl bg-amber-50 border border-amber-200">
          <div className="flex-1 text-xs text-amber-950 leading-relaxed">
            <strong className="block text-sm">
              {rsvpAdjustments.length} tamu sudah RSVP dengan jumlah berbeda dari kursinya
            </strong>
            {rsvpAdjustments
              .slice(0, 3)
              .map(({ guest, from, to }) =>
                to === 0 ? `${guest.name}: tidak hadir (lepas ${from} kursi)` : `${guest.name}: ${from} → ${to} kursi`
              )
              .join(' · ')}
            {rsvpAdjustments.length > 3 ? ` · dan ${rsvpAdjustments.length - 3} lainnya` : ''}
          </div>
          <button
            type="button"
            onClick={handleApplyRsvpAdjustments}
            className="min-h-11 inline-flex items-center justify-center gap-1.5 px-4 rounded-xl bg-amber-600 hover:bg-amber-700 text-white text-xs font-bold transition shrink-0"
          >
            <RefreshCw className="w-3.5 h-3.5" />
            <span>Sesuaikan Kursi</span>
          </button>
        </div>
      )}

      {/* Filter & Pencarian Meja (hanya tampil di mode Daftar Meja agar Denah luas) */}
      {viewMode === 'cards' && (
        <div className="bg-[#fffdfa] border border-[#e3dac8] rounded-2xl p-3.5 flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-3">
          <div className="relative flex-1 max-w-sm">
            <Search className="w-4 h-4 text-[#73929c] absolute left-3.5 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Cari nama meja atau catatan..."
              className="w-full pl-9 pr-3.5 py-2 rounded-xl bg-[#faf6ee] border border-[#ded4be] text-xs text-[#0e2c34] placeholder-[#819ea7] focus:outline-none focus:ring-2 focus:ring-[#0f3b47]"
            />
          </div>

          <div className="flex items-center gap-2">
            <span className="text-xs text-[#52717b] font-semibold">Sesi:</span>
            <select
              value={filterSession}
              onChange={(e) => setFilterSession(e.target.value)}
              className="px-3 py-2 rounded-xl bg-[#faf6ee] border border-[#ded4be] text-xs font-semibold text-[#0e2c34]"
            >
              <option value="all">Semua Sesi</option>
              {eventSessions.map((s) => (
                <option key={s.id} value={s.label}>
                  {s.label}
                </option>
              ))}
            </select>
          </div>
        </div>
      )}

      {/* Denah Visual Interaktif atau Grid Kartu Meja */}
      {viewMode === 'floor' ? (
        <TableFloorPlan
          tables={enrichedTables}
          allTables={tables}
          floorElements={floorElements}
          unassignedGuests={unassignedGuests}
          hasGuestCategory={hasGuestCategory}
          eventSessions={eventSessions}
          filterSession={filterSession}
          onChangeFilterSession={setFilterSession}
          savingStatus={savingStatus}
          onCommitLayout={handleCommitLayout}
          onQuickAddTable={handleQuickAddTable}
          onUpdateTableCapacity={handleUpdateTableCapacity}
          onDuplicateTable={handleDuplicateTable}
          onEditTable={handleOpenEditTable}
          onDeleteTable={handleDeleteTable}
          onOpenSeatList={(tbl) => setSeatListTableId(tbl.id)}
          onAssignGuest={handleAssignGuestToTable}
          onSwapGuests={handleSwapGuests}
          onAutoAssignGuests={handleAutoAssignGuests}
        />
      ) : enrichedTables.length === 0 ? (
        <div className="bg-[#fffdfa] border border-[#e3dac8] rounded-3xl p-12 text-center space-y-3">
          <Armchair className="w-10 h-10 text-[#85a1ab] mx-auto" />
          <h3 className="text-base font-bold text-[#0e2c34]">Belum ada meja yang dibuat</h3>
          <p className="text-xs text-[#52717b] max-w-md mx-auto">
            Tambahkan meja bundar, panjang, atau kotak untuk mengatur tempat duduk tamu Anda.
          </p>
          <button
            type="button"
            onClick={handleOpenAddTable}
            className="inline-flex items-center gap-2 px-4 py-2 rounded-xl text-xs font-bold text-white bg-[#0f3b47] hover:bg-[#154e5e] transition"
          >
            <Plus className="w-4 h-4" />
            <span>Buat Meja Pertama</span>
          </button>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
          {enrichedTables.map((tbl) => {
            const isOverCapacity = tbl.filledSeats > tbl.capacity;
            const catClass =
              tbl.category === 'VVIP'
                ? 'bg-amber-950 text-amber-200 border-amber-700'
                : tbl.category === 'VIP'
                ? 'bg-amber-100 text-amber-900 border-amber-300'
                : 'bg-[#ebe3cf] text-[#0e2c34] border-[#d5c8ad]';

            return (
              <div
                key={tbl.id}
                className="bg-[#fffdfa] border border-[#e3dac8] rounded-3xl p-5 shadow-xs flex flex-col justify-between space-y-4 hover:shadow-md hover:border-[#cdbe9f] transition"
              >
                <div className="space-y-3">
                  {/* Top Row */}
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <div className="flex items-center gap-1.5 flex-wrap">
                        <span className="text-[10px] font-bold uppercase tracking-wider text-[#5e7d87]">
                          {tbl.session}
                        </span>
                        {hasGuestCategory && (
                          <>
                            <span>•</span>
                            <span
                              className={`inline-flex items-center gap-1 text-[10px] font-bold px-2 py-0.5 rounded-md border ${catClass}`}
                            >
                              <Crown className="w-2.5 h-2.5" />
                              <span>{tbl.category}</span>
                            </span>
                          </>
                        )}
                      </div>
                      <h3 className="text-base font-bold text-[#0e2c34] mt-1">{tbl.name}</h3>
                      {tbl.notes && (
                        <p className="text-[11px] text-[#5e7d87]">{tbl.notes}</p>
                      )}
                    </div>

                    <div className="flex items-center gap-1">
                      <button
                        type="button"
                        onClick={() => handleOpenEditTable(tbl)}
                        className="p-2.5 rounded-xl bg-[#f0ebd9] hover:bg-[#e5dec8] text-[#0e2c34] border border-[#ded4be] transition"
                        title="Edit meja"
                        aria-label="Edit meja"
                      >
                        <Edit3 className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => handleDeleteTable(tbl)}
                        className="p-2.5 rounded-xl bg-rose-50 hover:bg-rose-100 text-rose-700 border border-rose-200 transition"
                        title="Hapus meja"
                        aria-label="Hapus meja"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>

                  {/* Progress Bar */}
                  <div className="space-y-1">
                    <div className="flex items-center justify-between text-xs">
                      <span className="text-[#5e7d87] font-medium font-mono">
                        MEJA <strong className="text-[#0e2c34] font-black">{tbl.code || tbl.name}</strong>
                      </span>
                      <span
                        className={`font-bold ${
                          isOverCapacity ? 'text-rose-700' : 'text-[#0f3b47]'
                        }`}
                      >
                        {tbl.filledSeats}/{tbl.capacity} Kursi
                      </span>
                    </div>
                    <div className="w-full h-2 bg-[#eee5d4] rounded-full overflow-hidden">
                      <div
                        className={`h-full rounded-full transition-all ${
                          isOverCapacity ? 'bg-rose-600' : 'bg-[#0f3b47]'
                        }`}
                        style={{
                          width: `${Math.min(100, Math.round((tbl.filledSeats / tbl.capacity) * 100))}%`,
                        }}
                      />
                    </div>
                  </div>

                  {/* Visualisasi Denah Meja */}
                  <div className="bg-[#faf6ee] border border-[#eee5d4] rounded-2xl p-2">
                    {renderTableShapePreview(tbl)}
                  </div>

                  {/* Daftar Kursi & Tamu di Meja Ini */}
                  <div className="space-y-2 pt-1">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-bold text-[#0e2c34]">
                        Tamu di Meja ({tbl.seatedBreakdown.length})
                      </span>
                      <button
                        type="button"
                        onClick={() => setSeatListTableId(tbl.id)}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-[#0f3b47] hover:bg-[#154e5e] text-white text-[11px] font-bold transition shadow-2xs"
                        title="Lihat, tambah, & ubah posisi duduk tamu"
                      >
                        <Users className="w-3.5 h-3.5" />
                        <span>Atur Kursi</span>
                      </button>
                    </div>

                    {tbl.seatedBreakdown.length === 0 ? (
                      <div className="p-3 rounded-xl bg-[#faf6ee] border border-dashed border-[#d8cdb8] text-center text-[11px] text-[#6d8b94]">
                        Belum ada tamu yang ditempatkan di meja ini.
                      </div>
                    ) : (
                      <div className="space-y-1.5 max-h-44 overflow-y-auto pr-1">
                        {tbl.seatedBreakdown.map((item) => (
                          <div
                            key={item.id}
                            className="flex items-center justify-between gap-2 px-3 py-2 rounded-xl bg-[#faf6ee] border border-[#e3dac8] text-xs"
                          >
                            <div className="min-w-0">
                              <span className="font-mono text-[10px] font-bold text-[#0f3b47] bg-[#e6f0f2] px-1.5 py-0.5 rounded mr-1.5">
                                {item.seatLabel}
                              </span>
                              <span className="font-bold text-[#0e2c34] truncate">
                                {item.name}
                              </span>
                              <span className="text-[10px] text-[#5e7d87] ml-1">
                                ({item.pax} org)
                              </span>
                              {item.rsvpStatus === 'tidak_hadir' ? (
                                <span className="ml-1 text-[10px] font-bold text-rose-700">· Tidak hadir</span>
                              ) : item.rsvpStatus === 'hadir' && item.rsvpPax !== item.pax ? (
                                <span className="ml-1 text-[10px] font-bold text-amber-700">· RSVP {item.rsvpPax} org</span>
                              ) : null}
                            </div>
                            <button
                              type="button"
                              onClick={() => handleAssignGuestToTable(item.id, undefined)}
                              className="text-rose-600 hover:text-rose-800 hover:bg-rose-50 rounded-lg p-2 -my-1.5 -mr-1.5 shrink-0"
                              title="Lepas tamu dari meja ini"
                              aria-label={`Lepas ${item.name} dari meja`}
                            >
                              <X className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Pratinjau Isi Otomatis: belum disimpan sampai "Terapkan" ditekan */}
      {autoPlan && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-xs">
          <div className="bg-[#fffdfa] border border-[#ded4be] rounded-3xl w-full max-w-md p-6 shadow-xl space-y-4">
            <div className="flex items-center gap-2 border-b border-[#eee5d4] pb-3">
              <Wand2 className="w-5 h-5 text-[#0f3b47]" />
              <h3 className="text-base font-bold text-[#0e2c34]">Pratinjau Isi Otomatis</h3>
            </div>
            <ul className="space-y-2 text-xs text-[#2b4c56] leading-relaxed">
              <li>
                <strong className="text-[#0e2c34]">{autoPlan.placed} tamu</strong> akan ditempatkan ke kursi kosong,
                sesuai sesi acara{hasGuestCategory ? ' & kategori' : ''} mereka.
              </li>
              {autoPlan.leftover.length > 0 && (
                <li className="text-amber-800">
                  <strong>{autoPlan.leftover.length} tamu belum muat</strong> (
                  {autoPlan.leftover.slice(0, 3).join(', ')}
                  {autoPlan.leftover.length > 3 ? `, +${autoPlan.leftover.length - 3}` : ''}) — tambah meja atau kursi.
                </li>
              )}
              {autoPlan.skippedDeclined > 0 && (
                <li>{autoPlan.skippedDeclined} tamu yang menjawab tidak hadir dilewati.</li>
              )}
              <li className="text-[#52717b]">Tamu yang sudah punya meja tidak dipindah.</li>
            </ul>
            <div className="flex items-center justify-end gap-2 pt-3 border-t border-[#eee5d4]">
              <button
                type="button"
                onClick={() => setAutoPlan(null)}
                className="min-h-11 px-4 rounded-xl text-xs font-semibold text-[#52717b] hover:bg-[#f0ebd9]"
              >
                Batal
              </button>
              <button
                type="button"
                onClick={applyAutoPlan}
                className="min-h-11 px-5 rounded-xl text-xs font-bold text-white bg-[#0f3b47] hover:bg-[#154e5e]"
              >
                Terapkan
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Modal Tambah / Edit Meja */}
      {showTableModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-xs">
          <div className="bg-[#fffdfa] border border-[#ded4be] rounded-3xl w-full max-w-md p-6 shadow-xl space-y-4">
            <div className="flex items-center justify-between border-b border-[#eee5d4] pb-3">
              <div className="flex items-center gap-2 text-[#0e2c34]">
                <Armchair className="w-5 h-5 text-[#0f3b47]" />
                <h3 className="text-base font-bold">
                  {editingTable ? 'Edit Konfigurasi Meja' : 'Tambah Meja Baru'}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setShowTableModal(false)}
                className="text-[#6d8a93] hover:text-[#0e2c34] p-1"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleSaveTable} className="space-y-4 text-xs">
              <div>
                <label className="block font-bold text-[#0e2c34] mb-1">
                  Nama / Nomor Meja <span className="text-rose-600">*</span>
                </label>
                <input
                  type="text"
                  required
                  value={tableName}
                  onChange={(e) => setTableName(e.target.value)}
                  placeholder="Contoh: Table 1 (Keluarga Mempelai)"
                  className="w-full px-3.5 py-2.5 rounded-xl bg-[#faf6ee] border border-[#ded4be] text-[#0e2c34] focus:outline-none focus:ring-2 focus:ring-[#0f3b47]"
                />
              </div>

              {/* Pilihan Bentuk Meja: Tipe A / B / C */}
              <div>
                <label className="block font-bold text-[#0e2c34] mb-1.5">
                  Pilih Bentuk Meja
                </label>
                <div className="grid grid-cols-3 gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      setTableShape('round');
                      if (!editingTable) setTableName(getNextAvailableCode('A'));
                    }}
                    className={`p-2.5 rounded-2xl border flex flex-col items-center gap-1 transition cursor-pointer ${
                      tableShape === 'round'
                        ? 'bg-[#0f3b47] text-white border-[#0f3b47] shadow-sm'
                        : 'bg-[#faf6ee] text-[#0e2c34] border-[#ded4be] hover:bg-[#f0ebd9]'
                    }`}
                  >
                    <Circle className="w-5 h-5 text-[#DFD0B8]" />
                    <span className="font-bold text-xs">Bundar</span>
                    <span className="text-[10px] opacity-80">Kode A</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      setTableShape('rect');
                      if (!editingTable) setTableName(getNextAvailableCode('B'));
                    }}
                    className={`p-2.5 rounded-2xl border flex flex-col items-center gap-1 transition cursor-pointer ${
                      tableShape === 'rect'
                        ? 'bg-[#0f3b47] text-white border-[#0f3b47] shadow-sm'
                        : 'bg-[#faf6ee] text-[#0e2c34] border-[#ded4be] hover:bg-[#f0ebd9]'
                    }`}
                  >
                    <Square className="w-5 h-5 text-[#DFD0B8]" />
                    <span className="font-bold text-xs">Panjang</span>
                    <span className="text-[10px] opacity-80">Kode B</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      setTableShape('square');
                      if (!editingTable) setTableName(getNextAvailableCode('C'));
                    }}
                    className={`p-2.5 rounded-2xl border flex flex-col items-center gap-1 transition cursor-pointer ${
                      tableShape === 'square'
                        ? 'bg-[#0f3b47] text-white border-[#0f3b47] shadow-sm'
                        : 'bg-[#faf6ee] text-[#0e2c34] border-[#ded4be] hover:bg-[#f0ebd9]'
                    }`}
                  >
                    <Square className="w-5 h-5 text-emerald-400" />
                    <span className="font-bold text-xs">Kotak</span>
                    <span className="text-[10px] opacity-80">Kode C</span>
                  </button>
                </div>
              </div>

              <div className={`grid ${hasGuestCategory ? 'grid-cols-2' : 'grid-cols-1'} gap-3`}>
                <div>
                  <label className="block font-bold text-[#0e2c34] mb-1">
                    Kapasitas Kursi
                  </label>
                  <select
                    value={tableCapacity}
                    onChange={(e) => setTableCapacity(parseInt(e.target.value, 10) || 8)}
                    className="w-full px-3 py-2 rounded-xl bg-[#faf6ee] border border-[#ded4be] text-[#0e2c34] font-semibold"
                  >
                    {[4, 5, 6, 8, 10, 12, 14, 16].map((num) => (
                      <option key={num} value={num}>
                        {num} Kursi
                      </option>
                    ))}
                  </select>
                </div>

                {hasGuestCategory && (
                  <div>
                    <label className="block font-bold text-[#0e2c34] mb-1">
                      Kategori Meja
                    </label>
                    <select
                      value={tableCategory}
                      onChange={(e) => setTableCategory(e.target.value as GuestCategory)}
                      className="w-full px-3 py-2 rounded-xl bg-[#faf6ee] border border-[#ded4be] text-[#0e2c34] font-semibold"
                    >
                      <option value="VVIP">VVIP</option>
                      <option value="VIP">VIP</option>
                      <option value="Reguler">Reguler</option>
                    </select>
                  </div>
                )}
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block font-bold text-[#0e2c34] mb-1">
                    Sesi Acara
                  </label>
                  <select
                    value={tableSession}
                    onChange={(e) => setTableSession(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl bg-[#faf6ee] border border-[#ded4be] text-[#0e2c34] font-semibold"
                  >
                    <option value="Semua Sesi">Semua Sesi</option>
                    {eventSessions.map((s) => (
                      <option key={s.id} value={s.label}>
                        {s.label}
                      </option>
                    ))}
                    {tableSession &&
                      tableSession !== 'Semua Sesi' &&
                      !eventSessions.some((s) => s.label === tableSession) && (
                        <option value={tableSession}>{tableSession}</option>
                      )}
                  </select>
                </div>

                <div>
                  <label className="block font-bold text-[#0e2c34] mb-1">
                    Catatan Lokasi
                  </label>
                  <input
                    type="text"
                    value={tableNotes}
                    onChange={(e) => setTableNotes(e.target.value)}
                    placeholder="Misal: Dekat Pelaminan"
                    className="w-full px-3 py-2 rounded-xl bg-[#faf6ee] border border-[#ded4be] text-[#0e2c34]"
                  />
                </div>
              </div>

              <div className="flex items-center justify-end gap-2 pt-3 border-t border-[#eee5d4]">
                <button
                  type="button"
                  onClick={() => setShowTableModal(false)}
                  className="px-4 py-2 rounded-xl font-semibold text-[#52717b] hover:bg-[#f0ebd9]"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  className="px-5 py-2 rounded-xl font-bold text-white bg-[#0f3b47] hover:bg-[#154e5e]"
                >
                  {editingTable ? 'Simpan Meja' : 'Tambah Meja'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Modal Tambah Tamu ke Meja */}
      {assigningTable && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-xs">
          <div className="bg-[#fffdfa] border border-[#ded4be] rounded-3xl w-full max-w-md p-6 shadow-xl space-y-4">
            <div className="flex items-center justify-between border-b border-[#eee5d4] pb-3">
              <div>
                <h3 className="text-sm font-bold text-[#0e2c34]">
                  Tambah tamu ke {assigningTable.code || assigningTable.name}
                </h3>
                <p className="text-[11px] text-[#5e7d87]">
                  {preferredAssignSeat
                    ? `Akan ditempatkan mulai Kursi ${preferredAssignSeat}`
                    : 'Pilih tamu untuk duduk di meja ini'}
                </p>
              </div>
              <button
                type="button"
                onClick={() => {
                  setAssigningTable(null);
                  setPreferredAssignSeat(undefined);
                }}
                className="text-[#6d8a93] hover:text-[#0e2c34] p-1"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="relative">
              <Search className="w-4 h-4 text-[#73929c] absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={guestSearch}
                onChange={(e) => setGuestSearch(e.target.value)}
                placeholder="Cari nama tamu..."
                className="w-full pl-9 pr-3 py-2 rounded-xl bg-[#faf6ee] border border-[#ded4be] text-xs text-[#0e2c34]"
              />
            </div>

            <div className="max-h-72 overflow-y-auto space-y-2 pr-1">
              {guests
                .filter(
                  (g) =>
                    !guestSearch.trim() ||
                    g.name.toLowerCase().includes(guestSearch.toLowerCase())
                )
                // Tamu yang belum dapat meja tampil paling atas, yang tidak hadir paling bawah
                .map((g) => {
                  const seated = Boolean(g.table_id && tables.some((t) => t.id === g.table_id));
                  const declined = seatNeeds.get(g.id)?.status === 'tidak_hadir';
                  return { g, rank: declined ? 2 : seated ? 1 : 0 };
                })
                .sort((a, b) => a.rank - b.rank)
                .map(({ g }) => {
                  const need = seatNeeds.get(g.id);
                  const isAssignedHere = g.table_id === assigningTable.id;
                  const otherTable =
                    g.table_id && g.table_id !== assigningTable.id
                      ? tables.find((t) => t.id === g.table_id)
                      : null;

                  return (
                    <div
                      key={g.id}
                      className="flex items-center justify-between gap-2 p-3 rounded-xl bg-[#faf6ee] border border-[#ded4be] text-xs"
                    >
                      <div className="min-w-0">
                        <p className="font-bold text-[#0e2c34] truncate">{g.name}</p>
                        <p className="text-[10px] text-[#5e7d87]">
                          {hasGuestCategory ? `${g.category || 'Reguler'} • ` : ''}
                          {need ? `${need.pax} kursi • ${STATUS_LABEL[need.status]}` : `${g.max_guests || 2} pax`}
                          {otherTable ? ` • Di meja ${otherTable.code || otherTable.name}` : ''}
                        </p>
                      </div>

                      {isAssignedHere ? (
                        <button
                          type="button"
                          onClick={() => handleAssignGuestToTable(g.id, undefined)}
                          className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-emerald-100 text-emerald-900 border border-emerald-300 font-bold text-[11px]"
                        >
                          <CheckCircle2 className="w-3 h-3" />
                          <span>Duduk di sini</span>
                        </button>
                      ) : need?.status === 'tidak_hadir' ? (
                        <span className="text-[11px] font-semibold text-rose-700 shrink-0">Tidak hadir</span>
                      ) : (
                        <button
                          type="button"
                          onClick={() => {
                            handleAssignGuestToTable(g.id, assigningTable.id, preferredAssignSeat);
                            setPreferredAssignSeat(undefined);
                          }}
                          className="px-3 py-2 rounded-lg bg-[#0f3b47] text-white font-bold text-[11px] hover:bg-[#154e5e] shrink-0"
                        >
                          + Pilih
                        </button>
                      )}
                    </div>
                  );
                })}
            </div>

            <div className="flex items-center justify-between pt-2 border-t border-[#eee5d4]">
              <button
                type="button"
                onClick={() => {
                  const target = assigningTable;
                  setAssigningTable(null);
                  setPreferredAssignSeat(undefined);
                  setSeatListTableId(target.id);
                }}
                className="text-xs font-bold text-[#0f3b47] hover:underline"
              >
                Lihat & Atur Kursi Meja Ini
              </button>
              <button
                type="button"
                onClick={() => {
                  setAssigningTable(null);
                  setPreferredAssignSeat(undefined);
                }}
                className="px-5 py-2 rounded-xl text-xs font-bold text-white bg-[#0f3b47]"
              >
                Selesai
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Modal Lihat & Ubah Posisi Kursi Tamu di Meja */}
      {seatListTableId && (() => {
        const activeTbl = enrichedTables.find((t) => t.id === seatListTableId);
        if (!activeTbl) return null;
        const tblCode = activeTbl.code || activeTbl.name;
        const maxSeatSlot = Math.max(
          activeTbl.capacity,
          ...activeTbl.seatedBreakdown.flatMap((g) => g.seatIndices)
        );
        const seatOwner = new Map<number, (typeof activeTbl.seatedBreakdown)[number]>();
        activeTbl.seatedBreakdown.forEach((g) => {
          g.seatIndices.forEach((s) => seatOwner.set(s, g));
        });

        return (
          <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-xs">
            <div className="bg-[#fffdfa] border border-[#ded4be] rounded-3xl w-full max-w-lg p-6 shadow-xl space-y-4">
              <div className="flex items-center justify-between border-b border-[#eee5d4] pb-3">
                <div>
                  <h3 className="text-base font-bold text-[#0e2c34]">
                    Kursi & Tamu di Meja {tblCode}
                  </h3>
                  <p className="text-[11px] text-[#5e7d87]">
                    {activeTbl.filledSeats}/{activeTbl.capacity} kursi terisi · Ubah nomor kursi langsung dari daftar di bawah
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setSeatListTableId(null)}
                  className="text-[#6d8a93] hover:text-[#0e2c34] p-1"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              {/* Daftar Kursi bernomor 1..N */}
              <div className="max-h-80 overflow-y-auto space-y-1.5 pr-1">
                {Array.from({ length: maxSeatSlot }, (_, i) => i + 1).map((seatNum) => {
                  const occ = seatOwner.get(seatNum);
                  const isFirstSeatOfGuest = occ ? occ.seatIndices[0] === seatNum : false;

                  return (
                    <div
                      key={seatNum}
                      className={`flex items-center justify-between gap-2 px-3 py-2 rounded-xl border text-xs ${
                        occ
                          ? 'bg-[#faf6ee] border-[#ded4be]'
                          : 'bg-white border-dashed border-[#ded4be]'
                      }`}
                    >
                      <div className="flex items-center gap-2.5 min-w-0">
                        <span
                          className={`min-w-[60px] shrink-0 text-center font-mono text-[11px] font-bold px-2 py-1 rounded-lg ${
                            occ
                              ? 'bg-[#0f3b47] text-[#DFD0B8]'
                              : 'bg-[#f3ede0] text-[#6d8b94]'
                          }`}
                        >
                          {formatSeatCode(tblCode, seatNum)}
                        </span>
                        {occ ? (
                          <div className="min-w-0">
                            <p className="font-bold text-[#0e2c34] truncate">
                              {occ.name}
                            </p>
                            <p className="text-[10px] text-[#5e7d87]">
                              {occ.pax} pax · {occ.seatLabel}
                            </p>
                          </div>
                        ) : (
                          <span className="text-[11px] text-[#8aa3ac]">Kosong</span>
                        )}
                      </div>

                      {occ ? (
                        isFirstSeatOfGuest ? (
                          <div className="flex items-center gap-1.5 shrink-0">
                            <select
                              value={seatNum}
                              onChange={(e) => {
                                const targetSeat = parseInt(e.target.value, 10);
                                if (targetSeat && targetSeat !== seatNum) {
                                  handleAssignGuestToTable(occ.id, activeTbl.id, targetSeat);
                                }
                              }}
                              aria-label={`Pindahkan ${occ.name} ke kursi`}
                              className="px-2 py-1 rounded-lg bg-white border border-[#ded4be] text-[11px] font-semibold text-[#0e2c34]"
                            >
                              {Array.from({ length: activeTbl.capacity }, (_, k) => k + 1).map(
                                (opt) => (
                                  <option key={opt} value={opt}>
                                    {formatSeatCode(tblCode, opt)}
                                  </option>
                                )
                              )}
                            </select>
                            <button
                              type="button"
                              onClick={() => handleAssignGuestToTable(occ.id, undefined)}
                              className="px-2 py-1 rounded-lg bg-rose-50 hover:bg-rose-100 text-rose-700 text-[11px] font-semibold"
                              title="Lepas tamu dari meja"
                            >
                              Lepas
                            </button>
                          </div>
                        ) : (
                          <span className="text-[10px] text-[#8aa3ac] italic shrink-0">
                            (Lanjutan {occ.name.split(' ')[0]})
                          </span>
                        )
                      ) : (
                        <button
                          type="button"
                          onClick={() => {
                            setSeatListTableId(null);
                            setPreferredAssignSeat(seatNum);
                            setAssigningTable(activeTbl);
                            setGuestSearch('');
                          }}
                          className="px-2.5 py-1 rounded-lg bg-[#f0ebd9] hover:bg-[#e4dcc6] text-[#0e2c34] text-[11px] font-bold shrink-0"
                        >
                          + Isi Kursi
                        </button>
                      )}
                    </div>
                  );
                })}
              </div>

              <div className="flex items-center justify-end pt-2 border-t border-[#eee5d4]">
                <button
                  type="button"
                  onClick={() => setSeatListTableId(null)}
                  className="px-5 py-2 rounded-xl text-xs font-bold text-white bg-[#0f3b47]"
                >
                  Selesai
                </button>
              </div>
            </div>
          </div>
        );
      })()}
    </div>
  );
};
