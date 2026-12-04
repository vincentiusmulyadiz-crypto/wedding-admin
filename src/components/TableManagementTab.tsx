import React, { useState, useEffect, useMemo } from 'react';
import type { Customer } from '../types/database';
import {
  type WeddingTable,
  type TableShape,
  type GuestCategory,
  type FloorElement,
  loadStoredTables,
  saveStoredTables,
  loadStoredFloorElements,
  loadStoredEventSessions,
  type EventSessionItem,
  saveSharedConfigToCloud,
  loadSharedConfigFromCloud,
  formatSeatCode,
  getShapePrefix,
  findSmartTablePosition,
  getOccupiedSeatsForTable,
  allocateTableSeats,
} from '../lib/tableSync';
import { TableFloorPlan } from './TableFloorPlan';
import {
  type InvitedGuest,
  loadStoredGuests,
  saveGuestsForCustomer,
  saveGuestsToCloud,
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
} from 'lucide-react';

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
  const [savingStatus, setSavingStatus] = useState<'saved' | 'saving'>('saved');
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

  useEffect(() => {
    let isCancelled = false;
    setTables(loadStoredTables(customer));
    setFloorElements(loadStoredFloorElements(customer));
    setEventSessions(loadStoredEventSessions(customer));
    setGuests(loadStoredGuests(customer, userId || undefined));

    const syncData = async () => {
      const shared = await loadSharedConfigFromCloud(customer);
      if (!isCancelled && shared.tables && shared.tables.length > 0) {
        setTables(shared.tables);
      }
      if (!isCancelled && shared.floorElements) {
        setFloorElements(shared.floorElements);
      }
      if (!isCancelled && Array.isArray(shared.eventSessions)) {
        setEventSessions(shared.eventSessions);
      }
      const cloudGuests = await loadGuestsFromCloud(customer);
      if (!isCancelled && cloudGuests && cloudGuests.length > 0) {
        setGuests(cloudGuests);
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
    await saveGuestsToCloud(customer, nextGuests);
    setSavingStatus('saved');
  };

  const handleCommitLayout = async (
    nextTables: WeddingTable[],
    nextElements: FloorElement[]
  ) => {
    setTables(nextTables);
    setFloorElements(nextElements);
    setSavingStatus('saving');
    await saveSharedConfigToCloud(customer, nextTables, undefined, nextElements);
    setSavingStatus('saved');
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

  const handleUpdateTableCapacity = async (tableId: string, nextCapacity: number) => {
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

    const paxA = guestA.max_guests && guestA.max_guests > 0 ? guestA.max_guests : 2;
    const paxB = guestB.max_guests && guestB.max_guests > 0 ? guestB.max_guests : 2;
    const startA = guestA.seat_indices?.[0] || 1;
    const startB = guestB.seat_indices?.[0] || 1;

    const ignore = new Set([guestA.id, guestB.id]);
    const occB = getOccupiedSeatsForTable(tableB.id, guests, ignore);
    const allocA = allocateTableSeats(tableB, paxA, occB, startB);
    const sameTableExtra = tableA.id === tableB.id ? new Set(allocA.indices) : undefined;
    const occA = getOccupiedSeatsForTable(tableA.id, guests, ignore, sameTableExtra);
    const allocB = allocateTableSeats(tableA, paxB, occA, startA);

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
    if (editingTable) {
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
    await persistTablesAndGuests(nextTables, guests);
  };

  const handleDeleteTable = async (tbl: WeddingTable) => {
    if (!window.confirm(`Hapus "${tbl.name}"? Tamu di meja ini akan dilepas dari meja.`)) return;
    const nextTables = tables.filter((t) => t.id !== tbl.id);
    const nextGuests = guests.map((g) =>
      g.table_id === tbl.id ? { ...g, table_id: undefined } : g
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
    const pax = targetGuest?.max_guests && targetGuest.max_guests > 0 ? targetGuest.max_guests : 2;
    const targetTable = tableId ? tables.find((t) => t.id === tableId) : undefined;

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

  const handleAutoAssignGuests = async () => {
    if (tables.length === 0) {
      showToast('Tambahkan minimal 1 meja dulu (atau pilih Template Denah).', 'info');
      return;
    }
    const pending = guests.filter(
      (g) => !g.table_id || !tables.some((t) => t.id === g.table_id)
    );
    if (pending.length === 0) {
      showToast('Semua tamu sudah mendapat meja.', 'info');
      return;
    }

    // Track occupied 1-based seats per table using shared helper
    const occupiedByTable = new Map<string, Set<number>>();
    tables.forEach((t) =>
      occupiedByTable.set(t.id, getOccupiedSeatsForTable(t.id, guests))
    );

    const getFreeSeats = (tbl: WeddingTable) => {
      const occ = occupiedByTable.get(tbl.id)!;
      const free: number[] = [];
      for (let s = 1; s <= tbl.capacity; s++) {
        if (!occ.has(s)) free.push(s);
      }
      return free;
    };

    let placedCount = 0;
    const assignments = new Map<
      string,
      { table_id: string; seat_indices: number[]; seat_numbers: string }
    >();

    // Sort priority: VVIP -> VIP -> Reguler if category enabled
    const catRank = (c?: string) => (c === 'VVIP' ? 0 : c === 'VIP' ? 1 : 2);
    const orderedPending = hasGuestCategory
      ? [...pending].sort((a, b) => catRank(a.category) - catRank(b.category))
      : pending;

    for (const guest of orderedPending) {
      const pax = guest.max_guests && guest.max_guests > 0 ? guest.max_guests : 2;
      const candidateTables = hasGuestCategory
        ? [
            ...tables.filter((t) => t.category === (guest.category || 'Reguler')),
            ...tables.filter((t) => t.category !== (guest.category || 'Reguler')),
          ]
        : tables;

      let chosenTable: WeddingTable | null = null;
      let chosenSeats: number[] = [];

      for (const tbl of candidateTables) {
        const free = getFreeSeats(tbl);
        if (free.length >= pax) {
          chosenTable = tbl;
          chosenSeats = free.slice(0, pax);
          break;
        }
      }

      if (chosenTable && chosenSeats.length > 0) {
        const occ = occupiedByTable.get(chosenTable.id)!;
        chosenSeats.forEach((s) => occ.add(s));
        const code = chosenTable.code || chosenTable.name || 'A1';
        assignments.set(guest.id, {
          table_id: chosenTable.id,
          seat_indices: chosenSeats,
          seat_numbers: chosenSeats.map((s) => formatSeatCode(code, s)).join(', '),
        });
        placedCount++;
      }
    }

    if (placedCount === 0) {
      showToast('Kursi di semua meja penuh. Tambah meja atau perbesar kapasitas kursi.', 'info');
      return;
    }

    const nextGuests = guests.map((g) => {
      const patch = assignments.get(g.id);
      return patch ? { ...g, ...patch } : g;
    });

    await persistTablesAndGuests(tables, nextGuests);
    const leftover = pending.length - placedCount;
    showToast(
      leftover > 0
        ? `${placedCount} tamu ditempatkan otomatis (${leftover} tamu belum muat — tambah meja lagi).`
        : `${placedCount} tamu berhasil ditempatkan otomatis ke meja!`,
      'success'
    );
  };

  // Enrich tables with seated guests and seat numbers
  const enrichedTables = useMemo(() => {
    return tables
      .filter((t) => {
        const matchSearch =
          !searchQuery.trim() ||
          t.name.toLowerCase().includes(searchQuery.toLowerCase()) ||
          (t.notes && t.notes.toLowerCase().includes(searchQuery.toLowerCase()));
        const matchSession = filterSession === 'all' || t.session === filterSession;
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
          const pax = g.max_guests && g.max_guests > 0 ? g.max_guests : 2;
          totalPax += pax;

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

          return {
            ...g,
            pax,
            seatIndices,
            seatLabel,
          };
        });
        return {
          ...tbl,
          seatedBreakdown,
          filledSeats: totalPax,
          availableSeats: Math.max(0, tbl.capacity - totalPax),
        };
      });
  }, [tables, guests, searchQuery, filterSession]);

  const totalCapacity = useMemo(
    () => tables.reduce((acc, t) => acc + t.capacity, 0),
    [tables]
  );
  const totalFilled = useMemo(
    () =>
      guests
        .filter((g) => g.table_id && tables.some((t) => t.id === g.table_id))
        .reduce((acc, g) => acc + (g.max_guests && g.max_guests > 0 ? g.max_guests : 2), 0),
    [guests, tables]
  );
  const unassignedGuests = useMemo(
    () => guests.filter((g) => !g.table_id || !tables.some((t) => t.id === g.table_id)),
    [guests, tables]
  );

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
            {viewMode === 'floor' ? 'Tarik ke kursi di denah' : 'Klik Atur Kursi di meja'}
          </span>
        </div>
      </div>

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
              <option value="Semua Sesi">Semua Sesi</option>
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
                        className="p-1.5 rounded-lg bg-[#f0ebd9] hover:bg-[#e5dec8] text-[#0e2c34] border border-[#ded4be] transition"
                        title="Edit meja"
                      >
                        <Edit3 className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => handleDeleteTable(tbl)}
                        className="p-1.5 rounded-lg bg-rose-50 hover:bg-rose-100 text-rose-700 border border-rose-200 transition"
                        title="Hapus meja"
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
                            </div>
                            <button
                              type="button"
                              onClick={() => handleAssignGuestToTable(item.id, undefined)}
                              className="text-rose-600 hover:text-rose-800 p-0.5 shrink-0"
                              title="Lepas tamu dari meja ini"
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
                    <span className="font-black font-mono text-xs">TIPE A</span>
                    <span className="text-[9px] opacity-80">Meja Bundar</span>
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
                    <span className="font-black font-mono text-xs">TIPE B</span>
                    <span className="text-[9px] opacity-80">Persegi Panjang</span>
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
                    <span className="font-black font-mono text-xs">TIPE C</span>
                    <span className="text-[9px] opacity-80">Persegi Sama Sisi</span>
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
                .map((g) => {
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
                          {g.max_guests || 2} pax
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
                      ) : (
                        <button
                          type="button"
                          onClick={() => {
                            handleAssignGuestToTable(g.id, assigningTable.id, preferredAssignSeat);
                            setPreferredAssignSeat(undefined);
                          }}
                          className="px-3 py-1 rounded-lg bg-[#0f3b47] text-white font-bold text-[11px] hover:bg-[#154e5e]"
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
