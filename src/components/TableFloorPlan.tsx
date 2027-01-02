import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  type WeddingTable,
  type TableShape,
  type FloorElement,
  type FloorElementKind,
  formatSeatCode,
  getTableCanvasDimensions,
  findSmartTablePosition,
  findSmartElementPosition,
} from '../lib/tableSync';
import type { EventSessionItem } from '../lib/eventSessions';
import type { InvitedGuest } from './GuestLinksTab';
import {
  Search,
  ZoomIn,
  ZoomOut,
  RotateCw,
  Trash2,
  Edit3,
  X,
  Copy,
  Maximize2,
  Crown,
  Utensils,
  Landmark,
  DoorOpen,
  Camera,
  Square,
  GripVertical,
  Minus,
  Plus,
  Check,
  LayoutTemplate,
  Users,
  ChevronDown,
  RotateCcw,
  Wand2,
  Undo2,
} from 'lucide-react';

interface EnrichedTable extends WeddingTable {
  seatedBreakdown: (InvitedGuest & { pax: number; seatIndices: number[]; seatLabel: string })[];
  filledSeats: number;
  availableSeats: number;
}

interface TableFloorPlanProps {
  tables: EnrichedTable[];
  allTables: WeddingTable[];
  floorElements: FloorElement[];
  unassignedGuests: InvitedGuest[];
  hasGuestCategory?: boolean;
  eventSessions: EventSessionItem[];
  filterSession: string;
  onChangeFilterSession: (session: string) => void;
  savingStatus: 'saved' | 'saving' | 'error';
  onCommitLayout: (nextTables: WeddingTable[], nextElements: FloorElement[]) => void;
  onQuickAddTable: (shape: TableShape, capacity: number, x: number, y: number) => void;
  onUpdateTableCapacity: (tableId: string, nextCapacity: number) => void;
  onDuplicateTable: (tbl: WeddingTable) => void;
  onEditTable: (tbl: WeddingTable) => void;
  onDeleteTable: (tbl: WeddingTable) => void;
  onOpenSeatList: (tbl: WeddingTable) => void;
  onAssignGuest: (guestId: string, tableId: string | undefined, preferredStartSeat?: number) => void;
  onSwapGuests: (guestAId: string, guestBId: string) => void;
  onAutoAssignGuests: () => void;
}

const CANVAS_W = 1440;
const CANVAS_H = 920;
const FLOOR_PRESETS: {
  id: string;
  name: string;
  desc: string;
  elements: Omit<FloorElement, 'id'>[];
  tableSlots: { x: number; y: number; shape: TableShape; capacity: number }[];
}[] = [
  {
    id: 'ballroom',
    name: 'Gedung / Ballroom',
    desc: 'Pelaminan tengah, 2 stand makanan, karpet tengah',
    elements: [
      { kind: 'stage', label: 'Pelaminan / Panggung', x: 430, y: 40, width: 340, height: 96, rotation: 0, color: 'navy' },
      { kind: 'food', label: 'Stand Makanan 1', x: 64, y: 200, width: 144, height: 220, rotation: 0, color: 'sand' },
      { kind: 'food', label: 'Stand Makanan 2', x: 992, y: 200, width: 144, height: 220, rotation: 0, color: 'sand' },
      { kind: 'photobooth', label: 'Photo Booth', x: 64, y: 544, width: 168, height: 96, rotation: 0, color: 'terracotta' },
      { kind: 'entrance', label: 'Pintu Masuk & Buku Tamu', x: 470, y: 632, width: 260, height: 56, rotation: 0, color: 'sage' },
    ],
    tableSlots: [
      { x: 380, y: 240, shape: 'round', capacity: 8 },
      { x: 820, y: 240, shape: 'round', capacity: 8 },
      { x: 380, y: 430, shape: 'round', capacity: 8 },
      { x: 820, y: 430, shape: 'round', capacity: 8 },
      { x: 240, y: 430, shape: 'round', capacity: 8 },
      { x: 960, y: 430, shape: 'round', capacity: 8 },
    ],
  },
  {
    id: 'intimate',
    name: 'Intimate / Round Table',
    desc: 'Meja bundar hangat menghadap pelaminan',
    elements: [
      { kind: 'stage', label: 'Pelaminan / Panggung', x: 410, y: 40, width: 300, height: 88, rotation: 0, color: 'navy' },
      { kind: 'food', label: 'Buffet & Pondokan', x: 896, y: 176, width: 168, height: 240, rotation: 0, color: 'sand' },
      { kind: 'photobooth', label: 'Photo Booth', x: 896, y: 464, width: 168, height: 96, rotation: 0, color: 'terracotta' },
      { kind: 'entrance', label: 'Pintu Masuk', x: 450, y: 616, width: 220, height: 56, rotation: 0, color: 'sage' },
    ],
    tableSlots: [
      { x: 280, y: 232, shape: 'round', capacity: 8 },
      { x: 560, y: 232, shape: 'round', capacity: 8 },
      { x: 760, y: 232, shape: 'round', capacity: 8 },
      { x: 280, y: 432, shape: 'round', capacity: 8 },
      { x: 560, y: 432, shape: 'round', capacity: 8 },
      { x: 760, y: 432, shape: 'round', capacity: 8 },
    ],
  },
  {
    id: 'outdoor',
    name: 'Outdoor / Garden Party',
    desc: 'Kombinasi meja panjang keluarga & meja bundar santai',
    elements: [
      { kind: 'stage', label: 'Panggung / Altar', x: 410, y: 40, width: 320, height: 88, rotation: 0, color: 'navy' },
      { kind: 'food', label: 'Pondokan Makanan', x: 880, y: 184, width: 176, height: 232, rotation: 0, color: 'sand' },
      { kind: 'box', label: 'Area Musik / Akustik', x: 80, y: 184, width: 160, height: 112, rotation: 0, color: 'slate' },
      { kind: 'photobooth', label: 'Photo Booth', x: 80, y: 480, width: 160, height: 96, rotation: 0, color: 'terracotta' },
      { kind: 'entrance', label: 'Pintu Masuk Taman', x: 460, y: 616, width: 232, height: 56, rotation: 0, color: 'sage' },
    ],
    tableSlots: [
      { x: 570, y: 224, shape: 'rect', capacity: 10 },
      { x: 570, y: 376, shape: 'rect', capacity: 10 },
      { x: 340, y: 300, shape: 'round', capacity: 8 },
      { x: 340, y: 488, shape: 'round', capacity: 8 },
      { x: 780, y: 488, shape: 'round', capacity: 8 },
    ],
  },
];

const TableShapeGlyph: React.FC<{ shape: TableShape }> = ({ shape }) => {
  if (shape === 'round') {
    return (
      <span className="w-6 h-6 rounded-full bg-[#dce6de] border-[1.75px] border-[#5f7868] inline-block shrink-0 shadow-2xs" />
    );
  }
  if (shape === 'rect') {
    return (
      <span className="w-8 h-5 rounded-md bg-[#dce6de] border-[1.75px] border-[#5f7868] inline-block shrink-0 shadow-2xs" />
    );
  }
  return (
    <span className="w-6 h-6 rounded-md bg-[#dce6de] border-[1.75px] border-[#5f7868] inline-block shrink-0 shadow-2xs" />
  );
};

const SNAP = 8;

const snapVal = (v: number) => Math.round(v / SNAP) * SNAP;
const clamp = (v: number, min: number, max: number) => Math.max(min, Math.min(max, v));

const ELEMENT_PRESETS: {
  kind: FloorElementKind;
  label: string;
  shortLabel: string;
  width: number;
  height: number;
  color: string;
  icon: React.FC<{ className?: string }>;
}[] = [
  {
    kind: 'stage',
    label: 'Panggung / Pelaminan',
    shortLabel: 'Panggung',
    width: 320,
    height: 96,
    color: 'navy',
    icon: Landmark,
  },
  {
    kind: 'food',
    label: 'Stand Makanan',
    shortLabel: 'Makanan',
    width: 168,
    height: 112,
    color: 'sand',
    icon: Utensils,
  },
  {
    kind: 'entrance',
    label: 'Pintu Masuk',
    shortLabel: 'Pintu',
    width: 200,
    height: 56,
    color: 'sage',
    icon: DoorOpen,
  },
  {
    kind: 'photobooth',
    label: 'Photo Booth',
    shortLabel: 'Foto',
    width: 160,
    height: 96,
    color: 'terracotta',
    icon: Camera,
  },
  {
    kind: 'box',
    label: 'Kotak Area',
    shortLabel: 'Kotak',
    width: 176,
    height: 112,
    color: 'slate',
    icon: Square,
  },
];

const ELEMENT_COLORS: Record<
  string,
  { bg: string; border: string; text: string; swatch: string; label: string }
> = {
  navy: {
    bg: 'bg-[#0f3b47]/10',
    border: 'border-[#0f3b47]/45',
    text: 'text-[#0e2c34]',
    swatch: '#0f3b47',
    label: 'Navy',
  },
  sand: {
    bg: 'bg-[#ebe1cd]',
    border: 'border-[#c8b691]',
    text: 'text-[#4a3c22]',
    swatch: '#d6c49e',
    label: 'Sand',
  },
  sage: {
    bg: 'bg-[#dde7df]',
    border: 'border-[#9eb7a4]',
    text: 'text-[#213d29]',
    swatch: '#9eb7a4',
    label: 'Sage',
  },
  terracotta: {
    bg: 'bg-[#f1dfd8]',
    border: 'border-[#cfa291]',
    text: 'text-[#5b2a1b]',
    swatch: '#c98872',
    label: 'Terracotta',
  },
  slate: {
    bg: 'bg-[#e6eaee]',
    border: 'border-[#aebbc7]',
    text: 'text-[#253646]',
    swatch: '#94a3b8',
    label: 'Slate',
  },
};

const SEAT_PALETTE = [
  '#0f3b47',
  '#9b5d47',
  '#5e7d63',
  '#9c7a3c',
  '#4f6a82',
  '#7d5466',
];

function getInitials(name: string): string {
  const parts = (name || '').trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return '?';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
}

function getDefaultTablePos(index: number): { x: number; y: number } {
  const col = index % 4;
  const row = Math.floor(index / 4);
  return {
    x: 220 + col * 220,
    y: 250 + row * 210,
  };
}

function getTableDimensions(tbl: WeddingTable): { w: number; h: number } {
  return getTableCanvasDimensions(tbl.shape, tbl.capacity);
}

type Selection =
  | { type: 'table'; id: string }
  | { type: 'element'; id: string }
  | null;

type Interaction =
  | {
      mode: 'pan';
      pointerId: number;
      startClientX: number;
      startClientY: number;
      startPanX: number;
      startPanY: number;
      moved: boolean;
    }
  | {
      mode: 'drag-table';
      pointerId: number;
      id: string;
      startClientX: number;
      startClientY: number;
      startX: number;
      startY: number;
      moved: boolean;
    }
  | {
      mode: 'rotate-table';
      pointerId: number;
      id: string;
      centerX: number;
      centerY: number;
      moved: boolean;
    }
  | {
      mode: 'drag-el';
      pointerId: number;
      id: string;
      startClientX: number;
      startClientY: number;
      startX: number;
      startY: number;
      moved: boolean;
    }
  | {
      mode: 'resize-el';
      pointerId: number;
      id: string;
      handle: 'nw' | 'ne' | 'sw' | 'se';
      startClientX: number;
      startClientY: number;
      origX: number;
      origY: number;
      origW: number;
      origH: number;
      rotation: number;
      moved: boolean;
    }
  | {
      mode: 'rotate-el';
      pointerId: number;
      id: string;
      centerX: number;
      centerY: number;
      moved: boolean;
    };

export const TableFloorPlan: React.FC<TableFloorPlanProps> = ({
  tables,
  allTables,
  floorElements,
  unassignedGuests,
  hasGuestCategory = false,
  eventSessions,
  filterSession,
  onChangeFilterSession,
  savingStatus,
  onCommitLayout,
  onQuickAddTable,
  onUpdateTableCapacity,
  onDuplicateTable,
  onEditTable,
  onDeleteTable,
  onOpenSeatList,
  onAssignGuest,
  onSwapGuests,
  onAutoAssignGuests,
}) => {
  const viewportRef = useRef<HTMLDivElement>(null);

  // Local working copies during pointer drag so UI stays 60fps with zero network spam
  const [localTables, setLocalTables] = useState<WeddingTable[]>(allTables);
  const [localElements, setLocalElements] = useState<FloorElement[]>(floorElements);
  const localTablesRef = useRef(localTables);
  const localElementsRef = useRef(localElements);
  localTablesRef.current = localTables;
  localElementsRef.current = localElements;

  useEffect(() => {
    setLocalTables(allTables);
  }, [allTables]);

  useEffect(() => {
    setLocalElements(floorElements);
  }, [floorElements]);

  // Camera state
  const [zoom, setZoom] = useState<number>(0.85);
  const [pan, setPan] = useState<{ x: number; y: number }>({ x: 24, y: 16 });
  const zoomRef = useRef(zoom);
  zoomRef.current = zoom;

  // Selection & sidebar guest state
  const [selection, setSelection] = useState<Selection>(null);
  const [selectedGuestId, setSelectedGuestId] = useState<string | null>(null);
  const [dragOverTableId, setDragOverTableId] = useState<string | null>(null);
  const [dragOverSeat, setDragOverSeat] = useState<{ tableId: string; seatIndex: number } | null>(null);
  const [sidebarSearch, setSidebarSearch] = useState('');
  const [canvasGuestSearch, setCanvasGuestSearch] = useState('');
  const [highlightedGuestId, setHighlightedGuestId] = useState<string | null>(null);
  const [showSidebar, setShowSidebar] = useState(true);
  const [showPresetMenu, setShowPresetMenu] = useState(false);
  const [undoHistory, setUndoHistory] = useState<
    { tables: WeddingTable[]; elements: FloorElement[] }[]
  >([]);
  const undoHistoryRef = useRef<{ tables: WeddingTable[]; elements: FloorElement[] }[]>([]);

  const pushUndoSnapshot = (
    snapTables: WeddingTable[] = localTablesRef.current,
    snapElements: FloorElement[] = localElementsRef.current
  ) => {
    const nextStack = [
      ...undoHistoryRef.current.slice(-19),
      {
        tables: snapTables.map((t) => ({ ...t })),
        elements: snapElements.map((el) => ({ ...el })),
      },
    ];
    undoHistoryRef.current = nextStack;
    setUndoHistory(nextStack);
  };

  const handleUndo = () => {
    const stack = undoHistoryRef.current;
    if (stack.length === 0) return;
    const last = stack[stack.length - 1];
    const nextStack = stack.slice(0, -1);
    undoHistoryRef.current = nextStack;
    setUndoHistory(nextStack);
    setLocalTables(last.tables);
    setLocalElements(last.elements);
    setSelection(null);
    onCommitLayout(last.tables, last.elements);
  };

  // Quick-add table seat steppers
  const [roundCap, setRoundCap] = useState(8);
  const [rectCap, setRectCap] = useState(10);
  const [squareCap, setSquareCap] = useState(4);

  const interactionRef = useRef<Interaction | null>(null);
  const dragSnapshotRef = useRef<{ tables: WeddingTable[]; elements: FloorElement[] } | null>(null);

  // Map enriched table metadata by id
  const enrichedById = useMemo(() => {
    const map = new Map<string, EnrichedTable>();
    tables.forEach((t) => map.set(t.id, t));
    return map;
  }, [tables]);

  // Visible tables merged with live drag coordinates
  const visibleTables = useMemo(() => {
    const visibleIds = new Set(tables.map((t) => t.id));
    return localTables
      .filter((t) => visibleIds.has(t.id))
      .map((t, idx) => {
        const def = getDefaultTablePos(idx);
        const enriched = enrichedById.get(t.id);
        return {
          ...t,
          x: typeof t.x === 'number' ? t.x : def.x,
          y: typeof t.y === 'number' ? t.y : def.y,
          rotation: typeof t.rotation === 'number' ? t.rotation : 0,
          seatedBreakdown: enriched?.seatedBreakdown || [],
          filledSeats: enriched?.filledSeats || 0,
          availableSeats: enriched?.availableSeats ?? t.capacity,
        };
      });
  }, [localTables, tables, enrichedById]);

  const filteredSidebarGuests = useMemo(() => {
    const q = sidebarSearch.trim().toLowerCase();
    if (!q) return unassignedGuests;
    return unassignedGuests.filter(
      (g) =>
        g.name.toLowerCase().includes(q) ||
        (g.category && g.category.toLowerCase().includes(q)) ||
        (g.group_name && g.group_name.toLowerCase().includes(q))
    );
  }, [unassignedGuests, sidebarSearch]);

  const selectedGuest = useMemo(() => {
    if (!selectedGuestId) return null;
    const fromUnassigned = unassignedGuests.find((g) => g.id === selectedGuestId);
    if (fromUnassigned) return fromUnassigned;
    for (const t of tables) {
      const found = t.seatedBreakdown.find((g) => g.id === selectedGuestId);
      if (found) return found;
    }
    return null;
  }, [unassignedGuests, tables, selectedGuestId]);

  const seatedGuestMatches = useMemo(() => {
    const q = canvasGuestSearch.trim().toLowerCase();
    if (!q) return [];
    const results: {
      guestId: string;
      name: string;
      pax: number;
      tableId: string;
      tableCode: string;
      seatLabel: string;
    }[] = [];
    tables.forEach((tbl) => {
      tbl.seatedBreakdown.forEach((g) => {
        if (g.name.toLowerCase().includes(q)) {
          results.push({
            guestId: g.id,
            name: g.name,
            pax: g.pax,
            tableId: tbl.id,
            tableCode: tbl.code || tbl.name,
            seatLabel: g.seatLabel,
          });
        }
      });
    });
    return results.slice(0, 8);
  }, [tables, canvasGuestSearch]);

  // Keyboard shortcuts: Escape clears selection, Delete removes selected venue element, Ctrl+Z undoes
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const isTyping =
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.isContentEditable);
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z' && !isTyping) {
        e.preventDefault();
        handleUndo();
        return;
      }
      if (e.key === 'Escape') {
        setSelection(null);
        setSelectedGuestId(null);
        setHighlightedGuestId(null);
      } else if ((e.key === 'Delete' || e.key === 'Backspace') && !isTyping) {
        if (selection?.type === 'element') {
          e.preventDefault();
          pushUndoSnapshot();
          const nextEls = localElementsRef.current.filter((el) => el.id !== selection.id);
          setLocalElements(nextEls);
          setSelection(null);
          onCommitLayout(localTablesRef.current, nextEls);
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [selection, onCommitLayout]);

  const handleResetView = () => {
    const vp = viewportRef.current;
    if (!vp) {
      setZoom(0.85);
      setPan({ x: 24, y: 16 });
      return;
    }
    const rect = vp.getBoundingClientRect();
    const fitZoom = clamp(Math.min((rect.width - 48) / 1180, (rect.height - 48) / 760), 0.5, 1.05);
    setZoom(Number(fitZoom.toFixed(2)));
    setPan({ x: 24, y: 16 });
  };

  const handleAddPresetElement = (kind: FloorElementKind) => {
    pushUndoSnapshot();
    const preset = ELEMENT_PRESETS.find((p) => p.kind === kind) || ELEMENT_PRESETS[4];
    const sameKindCount = localElements.filter((el) => el.kind === kind).length;
    const pos = findSmartElementPosition(
      kind,
      preset.width,
      preset.height,
      localTables,
      localElements
    );
    const newEl: FloorElement = {
      id: `el-${kind}-${Date.now()}`,
      kind,
      label: sameKindCount > 0 ? `${preset.label} ${sameKindCount + 1}` : preset.label,
      x: pos.x,
      y: pos.y,
      width: preset.width,
      height: preset.height,
      rotation: 0,
      color: preset.color,
    };
    const nextEls = [...localElements, newEl];
    setLocalElements(nextEls);
    setSelection({ type: 'element', id: newEl.id });
    onCommitLayout(localTables, nextEls);
  };

  const handleQuickCreateTable = (shape: TableShape, cap: number) => {
    pushUndoSnapshot();
    const pos = findSmartTablePosition(shape, cap, localTables, localElements);
    onQuickAddTable(shape, cap, pos.x, pos.y);
  };

  const handleApplyPreset = (presetId: string) => {
    const preset = FLOOR_PRESETS.find((p) => p.id === presetId);
    if (!preset) return;
    setShowPresetMenu(false);

    if (
      (localElements.length > 0 || localTables.length > 0) &&
      !window.confirm(`Terapkan contoh denah "${preset.name}"? Posisi area & meja akan diatur ulang sesuai contoh.`)
    ) {
      return;
    }

    const now = Date.now();
    const nextElements: FloorElement[] = preset.elements.map((el, idx) => ({
      ...el,
      id: `el-preset-${preset.id}-${idx}-${now}`,
    }));

    let nextTables: WeddingTable[];
    if (localTables.length > 0) {
      nextTables = localTables.map((tbl, idx) => {
        const slot = preset.tableSlots[idx % preset.tableSlots.length];
        const rowShift = Math.floor(idx / preset.tableSlots.length) * 40;
        return {
          ...tbl,
          x: slot.x + rowShift,
          y: slot.y + rowShift,
          rotation: 0,
        };
      });
    } else {
      let aCount = 0;
      let bCount = 0;
      let cCount = 0;
      nextTables = preset.tableSlots.map((slot, idx) => {
        const code =
          slot.shape === 'round'
            ? `A${++aCount}`
            : slot.shape === 'rect'
            ? `B${++bCount}`
            : `C${++cCount}`;
        return {
          id: `tbl-${code.toLowerCase()}-${now + idx}`,
          code,
          name: code,
          shape: slot.shape,
          capacity: slot.capacity,
          category: 'Reguler',
          session: 'Semua Sesi',
          x: slot.x,
          y: slot.y,
          rotation: 0,
        };
      });
    }

      setLocalElements(nextElements);
      setLocalTables(nextTables);
      setSelection(null);
      handleResetView();
      pushUndoSnapshot();
      onCommitLayout(nextTables, nextElements);
  };

  const handleResetFloorPlan = () => {
    setShowPresetMenu(false);
    if (localElements.length === 0 && localTables.length === 0) return;
    if (
      !window.confirm(
        'Hapus semua meja dan area di denah untuk mulai dari awal? (Daftar tamu tidak akan terhapus)'
      )
    ) {
      return;
    }
    pushUndoSnapshot();
    setLocalElements([]);
    setLocalTables([]);
    setSelection(null);
    onCommitLayout([], []);
  };

  // Global pointer move & up handlers bound to viewport for seamless capture
  const handlePointerMove = (e: React.PointerEvent) => {
    const act = interactionRef.current;
    if (!act || act.pointerId !== e.pointerId) return;

    const z = zoomRef.current;

    if (act.mode === 'pan') {
      const dx = e.clientX - act.startClientX;
      const dy = e.clientY - act.startClientY;
      if (Math.abs(dx) > 2 || Math.abs(dy) > 2) act.moved = true;
      setPan({ x: act.startPanX + dx, y: act.startPanY + dy });
      return;
    }

    if (!dragSnapshotRef.current) {
      dragSnapshotRef.current = {
        tables: localTablesRef.current.map((t) => ({ ...t })),
        elements: localElementsRef.current.map((el) => ({ ...el })),
      };
    }

    if (act.mode === 'drag-table') {
      const dx = (e.clientX - act.startClientX) / z;
      const dy = (e.clientY - act.startClientY) / z;
      if (Math.abs(dx) > 2 || Math.abs(dy) > 2) act.moved = true;
      const nx = snapVal(clamp(act.startX + dx, 80, CANVAS_W - 80));
      const ny = snapVal(clamp(act.startY + dy, 80, CANVAS_H - 80));
      setLocalTables((prev) =>
        prev.map((t) =>
          t.id === act.id
            ? {
                ...t,
                x: nx,
                y: ny,
                rotation: typeof t.rotation === 'number' ? t.rotation : 0,
              }
            : t
        )
      );
      return;
    }

    if (act.mode === 'rotate-table') {
      act.moved = true;
      const angleRad = Math.atan2(e.clientY - act.centerY, e.clientX - act.centerX);
      let deg = Math.round(((angleRad * 180) / Math.PI + 90) / 15) * 15;
      deg = ((deg % 360) + 360) % 360;
      setLocalTables((prev) =>
        prev.map((t) => (t.id === act.id ? { ...t, rotation: deg } : t))
      );
      return;
    }

    if (act.mode === 'drag-el') {
      const dx = (e.clientX - act.startClientX) / z;
      const dy = (e.clientY - act.startClientY) / z;
      if (Math.abs(dx) > 2 || Math.abs(dy) > 2) act.moved = true;
      setLocalElements((prev) =>
        prev.map((el) => {
          if (el.id !== act.id) return el;
          const nx = snapVal(clamp(act.startX + dx, 12, CANVAS_W - el.width - 12));
          const ny = snapVal(clamp(act.startY + dy, 12, CANVAS_H - el.height - 12));
          return { ...el, x: nx, y: ny };
        })
      );
      return;
    }

    if (act.mode === 'resize-el') {
      act.moved = true;
      const rawDx = (e.clientX - act.startClientX) / z;
      const rawDy = (e.clientY - act.startClientY) / z;
      const rad = -((act.rotation || 0) * Math.PI) / 180;
      const dx = rawDx * Math.cos(rad) - rawDy * Math.sin(rad);
      const dy = rawDx * Math.sin(rad) + rawDy * Math.cos(rad);

      const minW = 80;
      const minH = 44;
      const maxW = 760;
      const maxH = 540;

      let nextX = act.origX;
      let nextY = act.origY;
      let nextW = act.origW;
      let nextH = act.origH;

      if (act.handle === 'se' || act.handle === 'ne') {
        nextW = snapVal(clamp(act.origW + dx, minW, maxW));
      } else {
        const proposedW = snapVal(clamp(act.origW - dx, minW, maxW));
        nextX = act.origX + (act.origW - proposedW);
        nextW = proposedW;
      }

      if (act.handle === 'se' || act.handle === 'sw') {
        nextH = snapVal(clamp(act.origH + dy, minH, maxH));
      } else {
        const proposedH = snapVal(clamp(act.origH - dy, minH, maxH));
        nextY = act.origY + (act.origH - proposedH);
        nextH = proposedH;
      }

      nextX = clamp(nextX, 12, CANVAS_W - nextW - 12);
      nextY = clamp(nextY, 12, CANVAS_H - nextH - 12);

      setLocalElements((prev) =>
        prev.map((el) =>
          el.id === act.id ? { ...el, x: nextX, y: nextY, width: nextW, height: nextH } : el
        )
      );
      return;
    }

    if (act.mode === 'rotate-el') {
      act.moved = true;
      const angleRad = Math.atan2(e.clientY - act.centerY, e.clientX - act.centerX);
      let deg = Math.round(((angleRad * 180) / Math.PI + 90) / 15) * 15;
      deg = ((deg % 360) + 360) % 360;
      setLocalElements((prev) =>
        prev.map((el) => (el.id === act.id ? { ...el, rotation: deg } : el))
      );
    }
  };

  const handlePointerUp = (e: React.PointerEvent) => {
    const act = interactionRef.current;
    if (!act || act.pointerId !== e.pointerId) return;
    interactionRef.current = null;
    const preDragSnap = dragSnapshotRef.current;
    dragSnapshotRef.current = null;

    if (act.mode !== 'pan' && act.moved) {
      if (preDragSnap) {
        pushUndoSnapshot(preDragSnap.tables, preDragSnap.elements);
      }
      // Ensure every table has persisted numeric x/y before committing
      const normalizedTables = localTablesRef.current.map((t, idx) => {
        const def = getDefaultTablePos(idx);
        return {
          ...t,
          x: typeof t.x === 'number' ? t.x : def.x,
          y: typeof t.y === 'number' ? t.y : def.y,
        };
      });
      setLocalTables(normalizedTables);
      onCommitLayout(normalizedTables, localElementsRef.current);
    }
  };

  const handleWheel = (e: React.WheelEvent) => {
    if (!e.ctrlKey && !e.metaKey) return;
    e.preventDefault();
    const delta = e.deltaY > 0 ? -0.08 : 0.08;
    setZoom((prev) => Number(clamp(prev + delta, 0.45, 1.65).toFixed(2)));
  };

  // Update selected venue element helpers
  const selectedTable =
    selection?.type === 'table'
      ? visibleTables.find((t) => t.id === selection.id) || null
      : null;
  const selectedElement =
    selection?.type === 'element'
      ? localElements.find((el) => el.id === selection.id) || null
      : null;

  const updateElement = (id: string, patch: Partial<FloorElement>, commitNow = true) => {
    const nextEls = localElements.map((el) => (el.id === id ? { ...el, ...patch } : el));
    setLocalElements(nextEls);
    if (commitNow) onCommitLayout(localTables, nextEls);
  };

  const handleDuplicateElement = (el: FloorElement) => {
    const copy: FloorElement = {
      ...el,
      id: `el-${el.kind}-${Date.now()}`,
      x: snapVal(clamp(el.x + 28, 12, CANVAS_W - el.width - 12)),
      y: snapVal(clamp(el.y + 28, 12, CANVAS_H - el.height - 12)),
    };
    const nextEls = [...localElements, copy];
    setLocalElements(nextEls);
    setSelection({ type: 'element', id: copy.id });
    onCommitLayout(localTables, nextEls);
  };

  const handleDeleteElement = (id: string) => {
    const nextEls = localElements.filter((el) => el.id !== id);
    setLocalElements(nextEls);
    setSelection(null);
    onCommitLayout(localTables, nextEls);
  };

  const handleRotateSelectedTable = (tblId: string, step = 45) => {
    const nextTables = localTables.map((t, idx) => {
      if (t.id !== tblId) return t;
      const def = getDefaultTablePos(idx);
      const cur = typeof t.rotation === 'number' ? t.rotation : 0;
      return {
        ...t,
        x: typeof t.x === 'number' ? t.x : def.x,
        y: typeof t.y === 'number' ? t.y : def.y,
        rotation: (cur + step) % 360,
      };
    });
    setLocalTables(nextTables);
    onCommitLayout(nextTables, localElements);
  };

  // Render seats around a table on the floor plan
  const renderCanvasTable = (
    tbl: (typeof visibleTables)[number]
  ) => {
    const isSelected = selection?.type === 'table' && selection.id === tbl.id;
    const isDropTarget = dragOverTableId === tbl.id;
    const isClickTarget = !!selectedGuest;
    const isOver = tbl.filledSeats > tbl.capacity;
    const tableCode = tbl.code || tbl.name || 'A1';
    const { w, h } = getTableDimensions(tbl);

    // Map each 1-based seat slot (0..capacity-1) to its occupant using exact seatIndices
    const seatOccupants: ({ guestId: string; name: string; color: string } | null)[] = Array.from(
      { length: tbl.capacity },
      () => null
    );
    tbl.seatedBreakdown.forEach((guest, gIdx) => {
      const color = SEAT_PALETTE[gIdx % SEAT_PALETTE.length];
      guest.seatIndices.forEach((seatNum) => {
        if (seatNum >= 1 && seatNum <= tbl.capacity) {
          seatOccupants[seatNum - 1] = {
            guestId: guest.id,
            name: guest.name,
            color,
          };
        }
      });
    });

    const renderSeatNode = (
      seatIdx: number,
      style: React.CSSProperties,
      extraClass: string
    ) => {
      const seatNum = seatIdx + 1;
      const occ = seatOccupants[seatIdx];
      const isSeatHovered =
        dragOverSeat?.tableId === tbl.id && dragOverSeat.seatIndex === seatNum;
      const isMovedGuest = !!occ && selectedGuestId === occ.guestId;

      return (
        <div
          key={seatIdx}
          draggable={!!occ}
          onDragStart={(e) => {
            if (!occ) return;
            e.stopPropagation();
            e.dataTransfer.setData('text/joyever-guest-id', occ.guestId);
            e.dataTransfer.effectAllowed = 'move';
            setSelectedGuestId(null);
          }}
          onPointerDown={(e) => {
            e.stopPropagation();
          }}
          onClick={(e) => {
            e.stopPropagation();
            if (selectedGuest) {
              if (occ && occ.guestId === selectedGuest.id) {
                setSelectedGuestId(null);
                return;
              }
              if (occ && selectedGuest.table_id) {
                onSwapGuests(selectedGuest.id, occ.guestId);
              } else {
                onAssignGuest(selectedGuest.id, tbl.id, seatNum);
              }
              setSelectedGuestId(null);
              setSelection({ type: 'table', id: tbl.id });
              return;
            }
            if (occ) {
              setSelectedGuestId(occ.guestId);
              setSelection({ type: 'table', id: tbl.id });
            } else {
              setSelection({ type: 'table', id: tbl.id });
            }
          }}
          onDragOver={(e) => {
            e.preventDefault();
            e.stopPropagation();
            e.dataTransfer.dropEffect = 'move';
            if (dragOverTableId !== tbl.id) setDragOverTableId(tbl.id);
            if (dragOverSeat?.tableId !== tbl.id || dragOverSeat.seatIndex !== seatNum) {
              setDragOverSeat({ tableId: tbl.id, seatIndex: seatNum });
            }
          }}
          onDragLeave={(e) => {
            e.stopPropagation();
            if (dragOverSeat?.tableId === tbl.id && dragOverSeat.seatIndex === seatNum) {
              setDragOverSeat(null);
            }
          }}
          onDrop={(e) => {
            e.preventDefault();
            e.stopPropagation();
            setDragOverTableId(null);
            setDragOverSeat(null);
            const guestId = e.dataTransfer.getData('text/joyever-guest-id');
            if (guestId) {
              if (occ && occ.guestId !== guestId) {
                const isDraggedSeated = tables.some((t) =>
                  t.seatedBreakdown.some((g) => g.id === guestId)
                );
                if (isDraggedSeated) {
                  onSwapGuests(guestId, occ.guestId);
                  setSelection({ type: 'table', id: tbl.id });
                  return;
                }
              }
              onAssignGuest(guestId, tbl.id, seatNum);
              setSelection({ type: 'table', id: tbl.id });
            }
          }}
          style={{
            ...style,
            backgroundColor: occ ? occ.color : isSeatHovered ? '#dfebe9' : '#fffdfa',
            borderColor: isSeatHovered
              ? '#0f3b47'
              : occ
              ? occ.color
              : selectedGuest
              ? '#0f3b47'
              : '#cbbda1',
          }}
          title={
            occ
              ? `${formatSeatCode(tableCode, seatNum)} · ${occ.name} (klik/drag ke kursi lain untuk pindah atau tukar)`
              : `${formatSeatCode(tableCode, seatNum)} · Kosong (drop/klik untuk duduk di sini)`
          }
          className={`${extraClass} border text-[9px] font-bold flex items-center justify-center shadow-2xs transition-transform ${
            occ
              ? 'text-white cursor-grab active:cursor-grabbing hover:scale-110'
              : selectedGuest
              ? 'text-[#0f3b47] cursor-pointer hover:scale-110 ring-1 ring-[#0f3b47]/40'
              : 'text-[#879fa7]'
          } ${isSeatHovered ? 'scale-125 ring-2 ring-[#0f3b47] z-20' : ''} ${
            isMovedGuest ? 'ring-2 ring-amber-400 scale-110' : ''
          } ${
            highlightedGuestId && occ?.guestId === highlightedGuestId
              ? 'ring-4 ring-amber-400 scale-125 z-20 animate-pulse'
              : ''
          }`}
        >
          {occ ? getInitials(occ.name) : seatNum}
        </div>
      );
    };

    const catRing = !hasGuestCategory
      ? 'border-[#c8b99a] bg-[#f3ede0]'
      : tbl.category === 'VVIP'
      ? 'border-amber-600 bg-[#f6ecd6]'
      : tbl.category === 'VIP'
      ? 'border-[#0f3b47]/60 bg-[#eef3f4]'
      : 'border-[#c8b99a] bg-[#f3ede0]';

    return (
      <div
        key={tbl.id}
        style={{
          left: tbl.x,
          top: tbl.y,
          width: w,
          height: h,
          transform: `translate(-50%, -50%) rotate(${tbl.rotation || 0}deg)`,
        }}
        onPointerDown={(e) => {
          e.stopPropagation();
          if (selectedGuest) {
            onAssignGuest(selectedGuest.id, tbl.id);
            setSelectedGuestId(null);
            setSelection({ type: 'table', id: tbl.id });
            return;
          }
          setSelection({ type: 'table', id: tbl.id });
          e.currentTarget.setPointerCapture(e.pointerId);
          interactionRef.current = {
            mode: 'drag-table',
            pointerId: e.pointerId,
            id: tbl.id,
            startClientX: e.clientX,
            startClientY: e.clientY,
            startX: tbl.x,
            startY: tbl.y,
            moved: false,
          };
        }}
        onDragOver={(e) => {
          e.preventDefault();
          e.dataTransfer.dropEffect = 'move';
          if (dragOverTableId !== tbl.id) setDragOverTableId(tbl.id);
        }}
        onDragLeave={() => {
          if (dragOverTableId === tbl.id) setDragOverTableId(null);
          if (dragOverSeat?.tableId === tbl.id) setDragOverSeat(null);
        }}
        onDrop={(e) => {
          e.preventDefault();
          e.stopPropagation();
          setDragOverTableId(null);
          setDragOverSeat(null);
          const guestId = e.dataTransfer.getData('text/joyever-guest-id');
          if (guestId) {
            onAssignGuest(guestId, tbl.id);
            setSelection({ type: 'table', id: tbl.id });
          }
        }}
        className={`absolute select-none touch-none flex items-center justify-center rounded-2xl transition-shadow ${
          isClickTarget ? 'cursor-pointer' : 'cursor-grab active:cursor-grabbing'
        } ${
          isDropTarget
            ? 'ring-4 ring-[#0f3b47]/50 bg-[#0f3b47]/5'
            : isSelected
            ? 'ring-2 ring-[#0f3b47] ring-offset-2 ring-offset-[#f9f6ef]'
            : isClickTarget
            ? 'ring-2 ring-dashed ring-[#0f3b47]/40 hover:ring-[#0f3b47]'
            : ''
        }`}
      >
        {/* Rotation handle when selected */}
        {isSelected && (
          <div
            onPointerDown={(e) => {
              e.stopPropagation();
              const rect = e.currentTarget.parentElement?.getBoundingClientRect();
              if (!rect) return;
              e.currentTarget.setPointerCapture(e.pointerId);
              interactionRef.current = {
                mode: 'rotate-table',
                pointerId: e.pointerId,
                id: tbl.id,
                centerX: rect.left + rect.width / 2,
                centerY: rect.top + rect.height / 2,
                moved: false,
              };
            }}
            title="Tarik untuk memutar meja"
            className="absolute -top-9 left-1/2 -translate-x-1/2 flex flex-col items-center cursor-grab active:cursor-grabbing z-20"
          >
            <div className="w-6 h-6 rounded-full bg-white border-2 border-[#0f3b47] shadow-sm flex items-center justify-center text-[#0f3b47] hover:bg-[#0f3b47] hover:text-white transition">
              <RotateCw className="w-3 h-3" />
            </div>
            <div className="w-0.5 h-3 bg-[#0f3b47]/60" />
          </div>
        )}

        {tbl.shape === 'round' && (
          <div className="relative w-full h-full flex items-center justify-center">
            {seatOccupants.map((_occ, idx) => {
              const angle = (idx / tbl.capacity) * 2 * Math.PI - Math.PI / 2;
              const radius = w * 0.41;
              const sx = Math.cos(angle) * radius;
              const sy = Math.sin(angle) * radius;
              return renderSeatNode(
                idx,
                {
                  transform: `translate(${sx}px, ${sy}px) rotate(${-(tbl.rotation || 0)}deg)`,
                },
                'absolute w-6 h-6 rounded-full'
              );
            })}
            <div
              style={{ transform: `rotate(${-(tbl.rotation || 0)}deg)` }}
              className={`w-[72px] h-[72px] rounded-full border-2 flex flex-col items-center justify-center text-center shadow-xs ${catRing}`}
            >
              <div className="flex items-center gap-0.5">
                {hasGuestCategory && tbl.category !== 'Reguler' && (
                  <Crown className="w-2.5 h-2.5 text-amber-600 shrink-0" />
                )}
                <span className="text-xs font-black text-[#0e2c34] font-mono leading-none">
                  {tableCode}
                </span>
              </div>
              <span
                className={`text-[10px] font-bold tabular-nums mt-0.5 ${
                  isOver ? 'text-rose-600' : 'text-[#4e6d77]'
                }`}
              >
                {tbl.filledSeats}/{tbl.capacity}
              </span>
            </div>
          </div>
        )}

        {tbl.shape === 'rect' && (() => {
          const topCount = Math.ceil(tbl.capacity / 2);
          const topSeats = seatOccupants.slice(0, topCount);
          const bottomSeats = seatOccupants.slice(topCount);
          return (
            <div className="w-full h-full flex flex-col items-center justify-center gap-1.5 px-2">
              <div className="flex items-center justify-center gap-1.5">
                {topSeats.map((_occ, idx) =>
                  renderSeatNode(
                    idx,
                    { transform: `rotate(${-(tbl.rotation || 0)}deg)` },
                    'w-6 h-6 rounded-full'
                  )
                )}
              </div>
              <div
                className={`w-full h-11 rounded-xl border-2 flex items-center justify-center gap-2 px-3 shadow-xs ${catRing}`}
              >
                <div
                  style={{ transform: `rotate(${-(tbl.rotation || 0)}deg)` }}
                  className="flex items-center gap-1.5"
                >
                  {hasGuestCategory && tbl.category !== 'Reguler' && (
                    <Crown className="w-3 h-3 text-amber-600 shrink-0" />
                  )}
                  <span className="text-xs font-black text-[#0e2c34] font-mono">
                    {tableCode}
                  </span>
                  <span
                    className={`text-[10px] font-bold tabular-nums ${
                      isOver ? 'text-rose-600' : 'text-[#4e6d77]'
                    }`}
                  >
                    {tbl.filledSeats}/{tbl.capacity}
                  </span>
                </div>
              </div>
              <div className="flex items-center justify-center gap-1.5">
                {bottomSeats.map((_occ, idx) =>
                  renderSeatNode(
                    topCount + idx,
                    { transform: `rotate(${-(tbl.rotation || 0)}deg)` },
                    'w-6 h-6 rounded-full'
                  )
                )}
              </div>
            </div>
          );
        })()}

        {tbl.shape === 'square' && (
          <div className="relative w-full h-full flex items-center justify-center">
            {seatOccupants.map((_occ, idx) => {
              const side = idx % 4;
              const offset = Math.floor(idx / 4);
              const dist = 52;
              const spread = offset === 0 ? 0 : offset % 2 === 1 ? -18 : 18;
              let sx = 0;
              let sy = 0;
              if (side === 0) { sx = spread; sy = -dist; }
              else if (side === 1) { sx = dist; sy = spread; }
              else if (side === 2) { sx = spread; sy = dist; }
              else { sx = -dist; sy = spread; }

              return renderSeatNode(
                idx,
                {
                  transform: `translate(${sx}px, ${sy}px) rotate(${-(tbl.rotation || 0)}deg)`,
                },
                'absolute w-6 h-6 rounded-md'
              );
            })}
            <div
              style={{ transform: `rotate(${-(tbl.rotation || 0)}deg)` }}
              className={`w-[72px] h-[72px] rounded-xl border-2 flex flex-col items-center justify-center text-center shadow-xs ${catRing}`}
            >
              <div className="flex items-center gap-0.5">
                {hasGuestCategory && tbl.category !== 'Reguler' && (
                  <Crown className="w-2.5 h-2.5 text-amber-600 shrink-0" />
                )}
                <span className="text-xs font-black text-[#0e2c34] font-mono leading-none">
                  {tableCode}
                </span>
              </div>
              <span
                className={`text-[10px] font-bold tabular-nums mt-0.5 ${
                  isOver ? 'text-rose-600' : 'text-[#4e6d77]'
                }`}
              >
                {tbl.filledSeats}/{tbl.capacity}
              </span>
            </div>
          </div>
        )}
      </div>
    );
  };

  // Render a resizable, rotatable venue element (stage, food stand, entrance, photo booth, box)
  const renderVenueElement = (el: FloorElement) => {
    const isSelected = selection?.type === 'element' && selection.id === el.id;
    const style = ELEMENT_COLORS[el.color || 'sand'] || ELEMENT_COLORS.sand;
    const preset = ELEMENT_PRESETS.find((p) => p.kind === el.kind);
    const Icon = preset?.icon || Square;

    const handles: { id: 'nw' | 'ne' | 'sw' | 'se'; pos: string; cursor: string }[] = [
      { id: 'nw', pos: '-top-1.5 -left-1.5', cursor: 'cursor-nwse-resize' },
      { id: 'ne', pos: '-top-1.5 -right-1.5', cursor: 'cursor-nesw-resize' },
      { id: 'sw', pos: '-bottom-1.5 -left-1.5', cursor: 'cursor-nesw-resize' },
      { id: 'se', pos: '-bottom-1.5 -right-1.5', cursor: 'cursor-nwse-resize' },
    ];

    return (
      <div
        key={el.id}
        style={{
          left: el.x,
          top: el.y,
          width: el.width,
          height: el.height,
          transform: `rotate(${el.rotation || 0}deg)`,
        }}
        onPointerDown={(e) => {
          e.stopPropagation();
          setSelectedGuestId(null);
          setSelection({ type: 'element', id: el.id });
          e.currentTarget.setPointerCapture(e.pointerId);
          interactionRef.current = {
            mode: 'drag-el',
            pointerId: e.pointerId,
            id: el.id,
            startClientX: e.clientX,
            startClientY: e.clientY,
            startX: el.x,
            startY: el.y,
            moved: false,
          };
        }}
        className={`absolute select-none touch-none rounded-xl border-2 flex flex-col items-center justify-center text-center px-2.5 cursor-grab active:cursor-grabbing ${style.bg} ${style.border} ${style.text} ${
          isSelected ? 'ring-2 ring-[#0f3b47] ring-offset-2 ring-offset-[#f9f6ef] z-10' : 'z-0'
        }`}
      >
        <Icon className="w-4 h-4 opacity-70 mb-0.5 shrink-0" />
        <span className="text-xs font-bold leading-tight break-words max-w-full">
          {el.label}
        </span>

        {isSelected && (
          <>
            {/* Rotate handle */}
            <div
              onPointerDown={(e) => {
                e.stopPropagation();
                const rect = e.currentTarget.parentElement?.getBoundingClientRect();
                if (!rect) return;
                e.currentTarget.setPointerCapture(e.pointerId);
                interactionRef.current = {
                  mode: 'rotate-el',
                  pointerId: e.pointerId,
                  id: el.id,
                  centerX: rect.left + rect.width / 2,
                  centerY: rect.top + rect.height / 2,
                  moved: false,
                };
              }}
              title="Tarik untuk memutar elemen"
              className="absolute -top-9 left-1/2 -translate-x-1/2 flex flex-col items-center cursor-grab active:cursor-grabbing z-20"
            >
              <div className="w-6 h-6 rounded-full bg-white border-2 border-[#0f3b47] shadow-sm flex items-center justify-center text-[#0f3b47] hover:bg-[#0f3b47] hover:text-white transition">
                <RotateCw className="w-3 h-3" />
              </div>
              <div className="w-0.5 h-3 bg-[#0f3b47]/60" />
            </div>

            {/* 4 Corner Resize Handles */}
            {handles.map((h) => (
              <div
                key={h.id}
                onPointerDown={(e) => {
                  e.stopPropagation();
                  e.currentTarget.setPointerCapture(e.pointerId);
                  interactionRef.current = {
                    mode: 'resize-el',
                    pointerId: e.pointerId,
                    id: el.id,
                    handle: h.id,
                    startClientX: e.clientX,
                    startClientY: e.clientY,
                    origX: el.x,
                    origY: el.y,
                    origW: el.width,
                    origH: el.height,
                    rotation: el.rotation || 0,
                    moved: false,
                  };
                }}
                title="Tarik sudut untuk ubah ukuran"
                className={`absolute ${h.pos} ${h.cursor} w-3.5 h-3.5 rounded-full bg-white border-2 border-[#0f3b47] shadow-xs hover:scale-125 transition z-20`}
              />
            ))}
          </>
        )}
      </div>
    );
  };

  return (
    <div className="bg-[#fffdfa] border border-[#e3dac8] rounded-3xl shadow-xs overflow-hidden flex flex-col">
      {/* Top Visual Creation Toolbar (Screenshot-inspired Card Tiles) */}
      <div className="border-b border-[#e8e0cf] bg-[#faf6ee] px-3 sm:px-4 py-3 flex flex-col xl:flex-row xl:items-center justify-between gap-3">
        {/* Group 1: Quick-add Tables */}
        <div className="flex flex-col gap-1.5 min-w-0">
          <span className="text-[10px] font-bold uppercase tracking-wider text-[#68848d]">
            Tambah Meja
          </span>
          <div className="flex items-center gap-2 overflow-x-auto pb-1 xl:pb-0 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
            {/* Round Table A */}
            <div className="inline-flex items-center gap-1.5 rounded-2xl bg-white border border-[#ded4be] p-1.5 shadow-2xs shrink-0">
              <button
                type="button"
                onClick={() => handleQuickCreateTable('round', roundCap)}
                className="px-2.5 py-1 rounded-xl hover:bg-[#f3ede0] active:scale-95 transition flex flex-col items-center gap-1 cursor-pointer"
                title="Klik untuk menambah Meja Bundar ke denah"
              >
                <TableShapeGlyph shape="round" />
                <span className="text-[11px] font-bold text-[#0e2c34] leading-none">
                  Bundar
                </span>
              </button>
              <div className="flex items-center gap-0.5 bg-[#faf6ee] border border-[#ebe3d2] rounded-xl px-1 py-1">
                <button
                  type="button"
                  onClick={() => setRoundCap((c) => Math.max(2, c - 2))}
                  className="w-6 h-6 rounded-lg flex items-center justify-center text-[#52717b] hover:bg-white hover:text-[#0e2c34]"
                  aria-label="Kurangi kursi bundar"
                >
                  <Minus className="w-3 h-3" />
                </button>
                <span className="text-xs font-bold tabular-nums text-[#0e2c34] w-5 text-center">
                  {roundCap}
                </span>
                <button
                  type="button"
                  onClick={() => setRoundCap((c) => Math.min(16, c + 2))}
                  className="w-6 h-6 rounded-lg flex items-center justify-center text-[#52717b] hover:bg-white hover:text-[#0e2c34]"
                  aria-label="Tambah kursi bundar"
                >
                  <Plus className="w-3 h-3" />
                </button>
              </div>
            </div>

            {/* Rect Table B */}
            <div className="inline-flex items-center gap-1.5 rounded-2xl bg-white border border-[#ded4be] p-1.5 shadow-2xs shrink-0">
              <button
                type="button"
                onClick={() => handleQuickCreateTable('rect', rectCap)}
                className="px-2.5 py-1 rounded-xl hover:bg-[#f3ede0] active:scale-95 transition flex flex-col items-center gap-1 cursor-pointer"
                title="Klik untuk menambah Meja Panjang ke denah"
              >
                <TableShapeGlyph shape="rect" />
                <span className="text-[11px] font-bold text-[#0e2c34] leading-none">
                  Panjang
                </span>
              </button>
              <div className="flex items-center gap-0.5 bg-[#faf6ee] border border-[#ebe3d2] rounded-xl px-1 py-1">
                <button
                  type="button"
                  onClick={() => setRectCap((c) => Math.max(4, c - 2))}
                  className="w-6 h-6 rounded-lg flex items-center justify-center text-[#52717b] hover:bg-white hover:text-[#0e2c34]"
                  aria-label="Kurangi kursi panjang"
                >
                  <Minus className="w-3 h-3" />
                </button>
                <span className="text-xs font-bold tabular-nums text-[#0e2c34] w-5 text-center">
                  {rectCap}
                </span>
                <button
                  type="button"
                  onClick={() => setRectCap((c) => Math.min(16, c + 2))}
                  className="w-6 h-6 rounded-lg flex items-center justify-center text-[#52717b] hover:bg-white hover:text-[#0e2c34]"
                  aria-label="Tambah kursi panjang"
                >
                  <Plus className="w-3 h-3" />
                </button>
              </div>
            </div>

            {/* Square Table C */}
            <div className="inline-flex items-center gap-1.5 rounded-2xl bg-white border border-[#ded4be] p-1.5 shadow-2xs shrink-0">
              <button
                type="button"
                onClick={() => handleQuickCreateTable('square', squareCap)}
                className="px-2.5 py-1 rounded-xl hover:bg-[#f3ede0] active:scale-95 transition flex flex-col items-center gap-1 cursor-pointer"
                title="Klik untuk menambah Meja Kotak ke denah"
              >
                <TableShapeGlyph shape="square" />
                <span className="text-[11px] font-bold text-[#0e2c34] leading-none">
                  Kotak
                </span>
              </button>
              <div className="flex items-center gap-0.5 bg-[#faf6ee] border border-[#ebe3d2] rounded-xl px-1 py-1">
                <button
                  type="button"
                  onClick={() => setSquareCap((c) => Math.max(4, c - 2))}
                  className="w-6 h-6 rounded-lg flex items-center justify-center text-[#52717b] hover:bg-white hover:text-[#0e2c34]"
                  aria-label="Kurangi kursi kotak"
                >
                  <Minus className="w-3 h-3" />
                </button>
                <span className="text-xs font-bold tabular-nums text-[#0e2c34] w-5 text-center">
                  {squareCap}
                </span>
                <button
                  type="button"
                  onClick={() => setSquareCap((c) => Math.min(12, c + 2))}
                  className="w-6 h-6 rounded-lg flex items-center justify-center text-[#52717b] hover:bg-white hover:text-[#0e2c34]"
                  aria-label="Tambah kursi kotak"
                >
                  <Plus className="w-3 h-3" />
                </button>
              </div>
            </div>
          </div>
        </div>

        {/* Group 2: Venue Elements + Template Denah + Reset */}
        <div className="flex flex-col gap-1.5 min-w-0">
          <span className="text-[10px] font-bold uppercase tracking-wider text-[#68848d]">
            Area Venue & Template
          </span>
          <div className="flex items-center gap-1.5 flex-wrap">
            {ELEMENT_PRESETS.map((preset) => {
              const Icon = preset.icon;
              return (
                <button
                  key={preset.kind}
                  type="button"
                  onClick={() => handleAddPresetElement(preset.kind)}
                  className="inline-flex flex-col items-center justify-center gap-1 px-2.5 py-1.5 rounded-2xl bg-white hover:bg-[#f0ebd9] active:scale-95 border border-dashed border-[#c9bba0] text-[11px] font-semibold text-[#0e2c34] transition shadow-2xs shrink-0"
                  title={`Tambahkan ${preset.label} ke denah`}
                >
                  <Icon className="w-4 h-4 text-[#0f3b47]" />
                  <span className="leading-none">{preset.shortLabel}</span>
                </button>
              );
            })}

            {/* Template Denah Dropdown */}
            <div className="relative ml-0.5">
              <button
                type="button"
                onClick={() => setShowPresetMenu((v) => !v)}
                className="inline-flex items-center gap-1.5 px-3 py-2.5 rounded-2xl bg-[#0f3b47] hover:bg-[#154e5e] text-white text-xs font-bold transition shadow-xs"
                title="Pilih 3 template denah pernikahan umum"
              >
                <LayoutTemplate className="w-3.5 h-3.5 text-[#DFD0B8]" />
                <span>Template Denah</span>
                <ChevronDown className="w-3.5 h-3.5" />
              </button>
              {showPresetMenu && (
                <div className="absolute right-0 mt-1.5 w-64 rounded-2xl bg-white border border-[#ded4be] shadow-xl p-1.5 z-40 space-y-1">
                  {FLOOR_PRESETS.map((preset) => (
                    <button
                      key={preset.id}
                      type="button"
                      onClick={() => handleApplyPreset(preset.id)}
                      className="w-full text-left px-3 py-2 rounded-xl hover:bg-[#faf6ee] transition"
                    >
                      <p className="text-xs font-bold text-[#0e2c34]">{preset.name}</p>
                      <p className="text-[10px] text-[#5e7d87] leading-snug mt-0.5">
                        {preset.desc}
                      </p>
                    </button>
                  ))}
                  {(localElements.length > 0 || localTables.length > 0) && (
                    <div className="pt-1 mt-1 border-t border-[#efe7d7]">
                      <button
                        type="button"
                        onClick={handleResetFloorPlan}
                        className="w-full text-left px-3 py-2 rounded-xl hover:bg-rose-50 text-rose-700 transition flex items-center gap-2 text-xs font-bold"
                      >
                        <RotateCcw className="w-3.5 h-3.5" />
                        <span>Hapus & Buat dari Awal</span>
                      </button>
                    </div>
                  )}
                </div>
              )}
            </div>

            {(localElements.length > 0 || localTables.length > 0) && (
              <button
                type="button"
                onClick={handleResetFloorPlan}
                className="inline-flex items-center gap-1 px-2.5 py-2.5 rounded-2xl bg-rose-50 hover:bg-rose-100 border border-rose-200 text-rose-700 text-xs font-bold transition"
                title="Hapus semua meja & area untuk buat dari awal"
              >
                <Trash2 className="w-3.5 h-3.5" />
                <span className="hidden sm:inline">Reset</span>
              </button>
            )}
          </div>
        </div>
      </div>

      {/* Subtle Helper & Sync Status Bar */}
      <div className="border-b border-[#efe7d7] bg-[#fffdfa] px-4 py-1.5 flex flex-wrap items-center justify-between gap-2 text-[11px] text-[#5e7d87]">
        <div className="flex items-center gap-3 flex-wrap">
          <button
            type="button"
            onClick={() => setShowSidebar((v) => !v)}
            className="font-bold text-[#0f3b47] hover:underline"
          >
            {showSidebar ? 'Tutup Daftar Tamu' : `Daftar Tamu (${unassignedGuests.length})`}
          </button>
          <span className="hidden sm:inline text-[#b7aa90]">•</span>
          <div className="inline-flex items-center gap-1.5">
            <span className="font-semibold text-[#52717b]">Sesi:</span>
            <select
              value={filterSession}
              onChange={(e) => onChangeFilterSession(e.target.value)}
              className="px-2 py-0.5 rounded-lg bg-[#faf6ee] border border-[#ded4be] text-[11px] font-semibold text-[#0e2c34]"
            >
              <option value="all">Semua Sesi</option>
              {eventSessions.map((s) => (
                <option key={s.id} value={s.label}>
                  {s.label}
                </option>
              ))}
            </select>
          </div>
          <span className="hidden md:inline text-[#b7aa90]">•</span>
          <span className="hidden md:inline">
            Tarik kursi ke kursi lain untuk tukar · Tarik sudut kotak untuk ubah ukuran
          </span>
        </div>
        {savingStatus === 'error' ? (
          <span className="inline-flex items-center gap-1 font-semibold text-rose-700">
            <X className="w-3.5 h-3.5" />
            <span>Gagal tersimpan — cek internet</span>
          </span>
        ) : (
          <span className="inline-flex items-center gap-1 font-semibold text-emerald-700">
            <Check className="w-3.5 h-3.5" />
            <span>{savingStatus === 'saving' ? 'Menyimpan...' : 'Tersimpan'}</span>
          </span>
        )}
      </div>

      {/* Main Two-Pane Workspace */}
      <div className="flex flex-col lg:flex-row min-h-[600px] lg:h-[680px]">
        {/* Left Sidebar: Unseated Guests */}
        {showSidebar && (
          <aside className="w-full lg:w-64 shrink-0 border-b lg:border-b-0 lg:border-r border-[#e8e0cf] bg-[#faf6ee]/70 flex flex-col max-h-60 lg:max-h-none">
            <div className="p-3 border-b border-[#e8e0cf] space-y-2">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-1.5">
                  <span className="text-xs font-bold text-[#0e2c34]">Daftar Tamu</span>
                  <span className="px-2 py-0.5 rounded-full text-[11px] font-bold tabular-nums bg-[#0f3b47] text-[#DFD0B8]">
                    {unassignedGuests.length}
                  </span>
                </div>
                {unassignedGuests.length > 0 && (
                  <button
                    type="button"
                    onClick={onAutoAssignGuests}
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-[#0f3b47] hover:bg-[#154e5e] text-white text-[11px] font-bold transition shadow-2xs"
                    title="Masukkan semua tamu yang belum dapat meja ke kursi kosong secara otomatis"
                  >
                    <Wand2 className="w-3 h-3 text-[#DFD0B8]" />
                    <span>Isi Otomatis</span>
                  </button>
                )}
              </div>
              <p className="hidden lg:block text-[11px] leading-snug text-[#5e7d87]">
                Tarik nama ke kursi, klik nama lalu klik kursi, atau klik Isi Otomatis.
              </p>
              <p className="lg:hidden text-[11px] leading-snug text-[#5e7d87]">
                Ketuk nama tamu, lalu ketuk kursi tujuan (atau klik Isi Otomatis).
              </p>
              <div className="relative">
                <Search className="w-3.5 h-3.5 text-[#7c97a0] absolute left-2.5 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={sidebarSearch}
                  onChange={(e) => setSidebarSearch(e.target.value)}
                  placeholder="Cari tamu..."
                  className="w-full pl-8 pr-2.5 py-1.5 rounded-lg bg-white border border-[#ded4be] text-xs text-[#0e2c34] placeholder-[#8aa3ac] focus:outline-none focus:ring-2 focus:ring-[#0f3b47]"
                />
              </div>
            </div>

            <div className="flex-1 overflow-y-auto p-2.5 space-y-1.5">
              {filteredSidebarGuests.length === 0 ? (
                <div className="py-8 text-center text-[11px] text-[#6d8b94]">
                  {unassignedGuests.length === 0
                    ? 'Semua tamu sudah mendapat meja.'
                    : 'Tidak ada tamu yang cocok.'}
                </div>
              ) : (
                filteredSidebarGuests.map((guest) => {
                  const pax = guest.max_guests && guest.max_guests > 0 ? guest.max_guests : 2;
                  const isPicked = selectedGuestId === guest.id;
                  return (
                    <div
                      key={guest.id}
                      draggable
                      onDragStart={(e) => {
                        e.dataTransfer.setData('text/joyever-guest-id', guest.id);
                        e.dataTransfer.effectAllowed = 'move';
                        setSelectedGuestId(null);
                      }}
                      onClick={() =>
                        setSelectedGuestId((prev) => (prev === guest.id ? null : guest.id))
                      }
                      className={`group flex items-center justify-between gap-2 px-2.5 py-2 rounded-xl border text-xs cursor-grab active:cursor-grabbing transition select-none ${
                        isPicked
                          ? 'bg-[#0f3b47] text-white border-[#0f3b47] shadow-xs'
                          : 'bg-white text-[#0e2c34] border-[#e3dac8] hover:border-[#0f3b47]/50 hover:bg-[#fffdfa]'
                      }`}
                    >
                      <div className="flex items-center gap-1.5 min-w-0">
                        <GripVertical
                          className={`w-3.5 h-3.5 shrink-0 ${
                            isPicked ? 'text-[#DFD0B8]' : 'text-[#b5a78c]'
                          }`}
                        />
                        <div className="min-w-0">
                          <p className="font-semibold truncate leading-tight">{guest.name}</p>
                          {hasGuestCategory && guest.category && guest.category !== 'Reguler' && (
                            <span
                              className={`text-[9px] font-bold uppercase ${
                                isPicked ? 'text-amber-300' : 'text-amber-700'
                              }`}
                            >
                              {guest.category}
                            </span>
                          )}
                        </div>
                      </div>
                      <span
                        className={`text-[10px] font-bold tabular-nums px-1.5 py-0.5 rounded-md shrink-0 ${
                          isPicked
                            ? 'bg-white/15 text-[#DFD0B8]'
                            : 'bg-[#f3ede0] text-[#52717b]'
                        }`}
                      >
                        {pax} pax
                      </span>
                    </div>
                  );
                })
              )}
            </div>
          </aside>
        )}

        {/* Interactive Gridded Canvas */}
        <div
          ref={viewportRef}
          onWheel={handleWheel}
          onPointerMove={handlePointerMove}
          onPointerUp={handlePointerUp}
          onPointerCancel={handlePointerUp}
          onPointerDown={(e) => {
            if (e.target !== e.currentTarget && !(e.target as HTMLElement).dataset.canvasBg) return;
            setSelection(null);
            e.currentTarget.setPointerCapture(e.pointerId);
            interactionRef.current = {
              mode: 'pan',
              pointerId: e.pointerId,
              startClientX: e.clientX,
              startClientY: e.clientY,
              startPanX: pan.x,
              startPanY: pan.y,
              moved: false,
            };
          }}
          className="relative flex-1 overflow-hidden bg-[#f7f3ea] cursor-grab active:cursor-grabbing min-h-[480px] select-none touch-none"
        >
          {/* Top-left Cari Tamu di Denah */}
          <div
            onPointerDown={(e) => e.stopPropagation()}
            className="absolute top-3 left-3 z-30 w-52 sm:w-64"
          >
            <div className="relative">
              <Search className="w-3.5 h-3.5 text-[#DFD0B8] absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={canvasGuestSearch}
                onChange={(e) => {
                  setCanvasGuestSearch(e.target.value);
                  if (!e.target.value.trim()) setHighlightedGuestId(null);
                }}
                placeholder="Cari tamu di denah..."
                className="w-full pl-8 pr-7 py-1.5 rounded-full bg-[#0f3b47] border border-[#0a2a33] text-xs font-medium text-white placeholder-[#b8c9ce] shadow-lg focus:outline-none focus:ring-2 focus:ring-[#DFD0B8]"
              />
              {canvasGuestSearch && (
                <button
                  type="button"
                  onClick={() => {
                    setCanvasGuestSearch('');
                    setHighlightedGuestId(null);
                  }}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 text-[#DFD0B8] hover:text-white"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              )}
            </div>
            {seatedGuestMatches.length > 0 && (
              <div className="mt-1.5 rounded-2xl bg-[#0f3b47] border border-[#0a2a33] shadow-xl p-1 space-y-0.5 max-h-56 overflow-y-auto">
                {seatedGuestMatches.map((m) => (
                  <button
                    key={m.guestId}
                    type="button"
                    onClick={() => {
                      setHighlightedGuestId(m.guestId);
                      setSelection({ type: 'table', id: m.tableId });
                      setCanvasGuestSearch(m.name);
                    }}
                    className="w-full text-left px-2.5 py-1.5 rounded-xl hover:bg-white/10 text-xs flex items-center justify-between gap-2"
                  >
                    <span className="font-bold text-white truncate">{m.name}</span>
                    <span className="text-[10px] font-mono font-bold text-[#0f3b47] bg-[#DFD0B8] px-1.5 py-0.5 rounded shrink-0">
                      {m.tableCode} · {m.seatLabel}
                    </span>
                  </button>
                ))}
              </div>
            )}
          </div>

          {/* Click-to-seat banner */}
          {selectedGuest && (
            <div className="absolute top-3 left-1/2 -translate-x-1/2 z-30 flex items-center gap-2 px-3.5 py-2 rounded-full bg-[#0f3b47] text-white text-xs font-semibold shadow-md">
              <span>
                Klik kursi atau meja untuk {selectedGuest.table_id ? 'memindahkan' : 'menempatkan'}{' '}
                <strong>{selectedGuest.name}</strong> ({selectedGuest.max_guests || 2} pax)
              </span>
              {selectedGuest.table_id && (
                <button
                  type="button"
                  onClick={() => {
                    onAssignGuest(selectedGuest.id, undefined);
                    setSelectedGuestId(null);
                  }}
                  className="px-2 py-0.5 rounded-full bg-rose-500/90 hover:bg-rose-500 text-[11px] font-bold text-white"
                >
                  Lepas
                </button>
              )}
              <button
                type="button"
                onClick={() => setSelectedGuestId(null)}
                className="p-0.5 rounded-full hover:bg-white/15"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          )}

          {/* Top-right Undo & Zoom Pill */}
          <div className="absolute top-3 right-3 z-30 inline-flex items-center gap-1 bg-[#0f3b47] border border-[#0a2a33] text-white rounded-full px-2 py-1 shadow-lg">
            <button
              type="button"
              onClick={handleUndo}
              disabled={undoHistory.length === 0}
              className="p-1.5 rounded-full text-[#DFD0B8] hover:bg-white/15 disabled:opacity-35 disabled:cursor-not-allowed transition"
              title="Batalkan perubahan terakhir (Undo / Ctrl+Z)"
            >
              <Undo2 className="w-3.5 h-3.5" />
            </button>
            <div className="w-px h-4 bg-white/20 mx-0.5" />
            <button
              type="button"
              onClick={() => setZoom((z) => Number(clamp(z - 0.1, 0.45, 1.65).toFixed(2)))}
              className="p-1.5 rounded-full text-white hover:bg-white/15 transition"
              title="Perkecil denah"
            >
              <ZoomOut className="w-3.5 h-3.5" />
            </button>
            <span className="text-[11px] font-bold tabular-nums text-[#DFD0B8] w-10 text-center">
              {Math.round(zoom * 100)}%
            </span>
            <button
              type="button"
              onClick={() => setZoom((z) => Number(clamp(z + 0.1, 0.45, 1.65).toFixed(2)))}
              className="p-1.5 rounded-full text-white hover:bg-white/15 transition"
              title="Perbesar denah"
            >
              <ZoomIn className="w-3.5 h-3.5" />
            </button>
            <div className="w-px h-4 bg-white/20 mx-0.5" />
            <button
              type="button"
              onClick={handleResetView}
              className="p-1.5 rounded-full text-[#DFD0B8] hover:bg-white/15 transition"
              title="Reset posisi & zoom"
            >
              <Maximize2 className="w-3.5 h-3.5" />
            </button>
          </div>

          {/* Transformed World Layer */}
          <div
            data-canvas-bg="true"
            style={{
              width: CANVAS_W,
              height: CANVAS_H,
              transform: `translate(${pan.x}px, ${pan.y}px) scale(${zoom})`,
              transformOrigin: '0 0',
              backgroundImage:
                'linear-gradient(to right, rgba(15, 59, 71, 0.065) 1px, transparent 1px), linear-gradient(to bottom, rgba(15, 59, 71, 0.065) 1px, transparent 1px)',
              backgroundSize: '24px 24px',
            }}
            className="relative bg-[#fbf8f1] border border-[#e3dac8] rounded-2xl shadow-inner"
          >
            {/* Venue Elements (behind tables) */}
            {localElements.map(renderVenueElement)}

            {/* Tables */}
            {visibleTables.map(renderCanvasTable)}

            {/* Empty Canvas Hint */}
            {visibleTables.length === 0 && localElements.length === 0 && (
              <div className="absolute inset-0 flex items-center justify-center pointer-events-none">
                <div className="bg-white/90 border border-[#e3dac8] rounded-2xl px-6 py-4 text-center shadow-xs">
                  <p className="text-sm font-bold text-[#0e2c34]">Denah Masih Kosong</p>
                  <p className="text-xs text-[#5e7d87] mt-1">
                    Klik tombol "+ Bundar", "+ Panjang", atau "+ Panggung" di atas untuk mulai.
                  </p>
                </div>
              </div>
            )}
          </div>

          {/* Bottom-Center Floating Contextual Inspector Bar */}
          {selectedElement && (
            <div
              onPointerDown={(e) => e.stopPropagation()}
              className="absolute bottom-3 left-1/2 -translate-x-1/2 z-30 max-w-[95%] bg-white/95 backdrop-blur-xs border border-[#d6c9ae] rounded-2xl px-3 py-2 shadow-lg flex flex-wrap items-center gap-2 text-xs"
            >
              <input
                type="text"
                value={selectedElement.label}
                onChange={(e) => updateElement(selectedElement.id, { label: e.target.value }, false)}
                onBlur={() => onCommitLayout(localTables, localElements)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    (e.target as HTMLInputElement).blur();
                  }
                }}
                aria-label="Nama elemen venue"
                className="w-40 sm:w-48 px-2.5 py-1 rounded-lg bg-[#faf6ee] border border-[#ded4be] font-bold text-[#0e2c34] focus:outline-none focus:ring-2 focus:ring-[#0f3b47]"
              />

              <div className="flex items-center gap-1 border-l border-[#e8e0cf] pl-2">
                {Object.entries(ELEMENT_COLORS).map(([key, c]) => (
                  <button
                    key={key}
                    type="button"
                    onClick={() => updateElement(selectedElement.id, { color: key }, true)}
                    title={`Warna ${c.label}`}
                    style={{ backgroundColor: c.swatch }}
                    className={`w-4 h-4 rounded-full border transition ${
                      (selectedElement.color || 'sand') === key
                        ? 'ring-2 ring-[#0f3b47] ring-offset-1 border-white'
                        : 'border-black/15 opacity-75 hover:opacity-100'
                    }`}
                  />
                ))}
              </div>

              <span className="text-[10px] font-mono text-[#68848d] tabular-nums hidden sm:inline">
                {Math.round(selectedElement.width)}×{Math.round(selectedElement.height)}
              </span>

              <div className="flex items-center gap-1 border-l border-[#e8e0cf] pl-2">
                <button
                  type="button"
                  onClick={() =>
                    updateElement(
                      selectedElement.id,
                      { rotation: ((selectedElement.rotation || 0) + 45) % 360 },
                      true
                    )
                  }
                  className="p-1.5 rounded-lg bg-[#faf6ee] hover:bg-[#eee6d6] text-[#0e2c34]"
                  title="Putar 45°"
                >
                  <RotateCw className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => handleDuplicateElement(selectedElement)}
                  className="p-1.5 rounded-lg bg-[#faf6ee] hover:bg-[#eee6d6] text-[#0e2c34]"
                  title="Duplikat elemen"
                >
                  <Copy className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => handleDeleteElement(selectedElement.id)}
                  className="p-1.5 rounded-lg bg-rose-50 hover:bg-rose-100 text-rose-700"
                  title="Hapus elemen"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>
          )}

          {selectedTable && (
            <div
              onPointerDown={(e) => e.stopPropagation()}
              className="absolute bottom-3 left-1/2 -translate-x-1/2 z-30 max-w-[95%] bg-white/95 backdrop-blur-xs border border-[#d6c9ae] rounded-2xl px-3 py-2 shadow-lg flex flex-col gap-2 text-xs"
            >
              <div className="flex flex-wrap items-center gap-2">
                <span className="font-mono font-black text-[#0e2c34] px-2 py-0.5 rounded-lg bg-[#f0ebd9]">
                  {selectedTable.code || selectedTable.name}
                </span>
                <span className="text-[11px] font-semibold text-[#52717b] tabular-nums">
                  {selectedTable.filledSeats}/{selectedTable.capacity} kursi
                </span>

                {/* Quick Capacity Stepper */}
                <div className="inline-flex items-center rounded-lg border border-[#ded4be] bg-[#faf6ee]">
                  <button
                    type="button"
                    onClick={() =>
                      onUpdateTableCapacity(
                        selectedTable.id,
                        Math.max(2, selectedTable.capacity - 1)
                      )
                    }
                    className="p-1 text-[#52717b] hover:text-[#0e2c34]"
                    title="Kurangi kursi"
                  >
                    <Minus className="w-3 h-3" />
                  </button>
                  <span className="text-[11px] font-bold tabular-nums px-1.5 text-[#0e2c34]">
                    {selectedTable.capacity}
                  </span>
                  <button
                    type="button"
                    onClick={() =>
                      onUpdateTableCapacity(
                        selectedTable.id,
                        Math.min(20, selectedTable.capacity + 1)
                      )
                    }
                    className="p-1 text-[#52717b] hover:text-[#0e2c34]"
                    title="Tambah kursi"
                  >
                    <Plus className="w-3 h-3" />
                  </button>
                </div>

                <div className="flex items-center gap-1 border-l border-[#e8e0cf] pl-2 flex-wrap">
                  <button
                    type="button"
                    onClick={() => onOpenSeatList(selectedTable)}
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-[#0f3b47] hover:bg-[#154e5e] text-white font-semibold"
                    title="Lihat & ubah posisi duduk tamu di meja ini"
                  >
                    <Users className="w-3 h-3" />
                    <span>Atur Kursi</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => onDuplicateTable(selectedTable)}
                    className="p-1.5 rounded-lg bg-[#faf6ee] hover:bg-[#eee6d6] text-[#0e2c34]"
                    title="Duplikat meja ini"
                  >
                    <Copy className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => handleRotateSelectedTable(selectedTable.id, 45)}
                    className="p-1.5 rounded-lg bg-[#faf6ee] hover:bg-[#eee6d6] text-[#0e2c34]"
                    title="Putar meja 45°"
                  >
                    <RotateCw className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => onEditTable(selectedTable)}
                    className="p-1.5 rounded-lg bg-[#faf6ee] hover:bg-[#eee6d6] text-[#0e2c34]"
                    title="Edit detail meja"
                  >
                    <Edit3 className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      onDeleteTable(selectedTable);
                      setSelection(null);
                    }}
                    className="p-1.5 rounded-lg bg-rose-50 hover:bg-rose-100 text-rose-700"
                    title="Hapus meja"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>

              {/* Seated guests chips with 1-click unseat */}
              {selectedTable.seatedBreakdown.length > 0 && (
                <div className="flex flex-wrap items-center gap-1 pt-1.5 border-t border-[#efe7d7] max-w-xl">
                  {selectedTable.seatedBreakdown.map((g) => (
                    <span
                      key={g.id}
                      className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-[#faf6ee] border border-[#ded4be] text-[11px] font-medium text-[#0e2c34]"
                    >
                      <span className="font-mono text-[10px] font-bold text-[#0f3b47]">
                        {g.seatLabel}
                      </span>
                      <span className="truncate max-w-[140px]">{g.name}</span>
                      <span className="text-[10px] text-[#68848d]">({g.pax} pax)</span>
                      <button
                        type="button"
                        onClick={() => onAssignGuest(g.id, undefined)}
                        className="text-rose-600 hover:text-rose-800"
                        title="Lepas tamu dari meja"
                      >
                        <X className="w-3 h-3" />
                      </button>
                    </span>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
