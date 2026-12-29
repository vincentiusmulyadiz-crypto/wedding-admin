import React, { useState, useEffect } from 'react';
import type { Customer } from '../types/database';
import { getSupabase } from '../lib/supabase';
import { copyTextSafe } from '../lib/format';
import { formatDateIndonesian } from '../lib/format';
import {
  isQrCheckinEnabled,
  isTableManagementEnabled,
  isGuestCategoryEnabled,
  isEventFilterEnabled,
  isGiftConfirmEnabled,
  setCustomerFeatureToggle,
} from '../lib/tableSync';
import {
  Shield,
  Plus,
  Edit2,
  Copy,
  Check,
  Calendar,
  Heart,
  Globe,
  Loader2,
  AlertCircle,
  QrCode,
  Armchair,
  Crown,
  Filter,
  HandHeart,
  Search,
  X,
} from 'lucide-react';

interface CustomerAdminTabProps {
  customers: Customer[];
  onRefreshCustomers: () => void;
  currentUserId: string;
}

export const CustomerAdminTab: React.FC<CustomerAdminTabProps> = ({
  customers,
  onRefreshCustomers,
  currentUserId,
}) => {
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [search, setSearch] = useState('');
  const q = search.trim().toLowerCase();
  const shownCustomers = q
    ? customers.filter((c) => `${c.couple_names || ''} ${c.slug || ''}`.toLowerCase().includes(q))
    : customers;
  const [featureMap, setFeatureMap] = useState<
    Record<
      string,
      {
        qrCheckin: boolean;
        tableManagement: boolean;
        guestCategory: boolean;
        eventFilter: boolean;
        giftConfirm: boolean;
      }
    >
  >({});
  const [togglingMap, setTogglingMap] = useState<Record<string, boolean>>({});

  useEffect(() => {
    const initialMap: Record<
      string,
      {
        qrCheckin: boolean;
        tableManagement: boolean;
        guestCategory: boolean;
        eventFilter: boolean;
        giftConfirm: boolean;
      }
    > = {};
    customers.forEach((c) => {
      initialMap[c.id] = {
        qrCheckin: isQrCheckinEnabled(c),
        tableManagement: isTableManagementEnabled(c),
        guestCategory: isGuestCategoryEnabled(c),
        eventFilter: isEventFilterEnabled(c),
        giftConfirm: isGiftConfirmEnabled(c),
      };
    });
    setFeatureMap(initialMap);
  }, [customers]);

  const handleToggleFeature = async (
    customer: Customer,
    feature: 'qrCheckin' | 'tableManagement' | 'guestCategory' | 'eventFilter' | 'giftConfirm'
  ) => {
    const currentFlags = featureMap[customer.id] || {
      qrCheckin: isQrCheckinEnabled(customer),
      tableManagement: isTableManagementEnabled(customer),
      guestCategory: isGuestCategoryEnabled(customer),
      eventFilter: isEventFilterEnabled(customer),
      giftConfirm: isGiftConfirmEnabled(customer),
    };
    const nextVal = !currentFlags[feature];
    const key = `${customer.id}_${feature}`;
    setTogglingMap((prev) => ({ ...prev, [key]: true }));
    try {
      await setCustomerFeatureToggle(customer, feature, nextVal);
      setFeatureMap((prev) => ({
        ...prev,
        [customer.id]: {
          ...currentFlags,
          [feature]: nextVal,
        },
      }));
    } catch (err) {
      console.error(`Failed to toggle ${feature}:`, err);
      window.alert('Gagal menyimpan. Cek internet lalu coba lagi.');
    } finally {
      setTogglingMap((prev) => ({ ...prev, [key]: false }));
    }
  };

  const [showAddModal, setShowAddModal] = useState<boolean>(false);
  const [newSlug, setNewSlug] = useState<string>('');
  const [newCoupleNames, setNewCoupleNames] = useState<string>('');
  const [newEventDate, setNewEventDate] = useState<string>('');
  const [newOwnerId, setNewOwnerId] = useState<string>('');
  const [adding, setAdding] = useState<boolean>(false);
  const [addError, setAddError] = useState<string | null>(null);

  const [editingCustomer, setEditingCustomer] = useState<Customer | null>(null);
  const [editCoupleNames, setEditCoupleNames] = useState<string>('');
  const [editEventDate, setEditEventDate] = useState<string>('');
  const [editOwnerId, setEditOwnerId] = useState<string>('');
  const [updating, setUpdating] = useState<boolean>(false);
  const [editError, setEditError] = useState<string | null>(null);

  const copyToClipboard = async (text: string, id: string) => {
    const ok = await copyTextSafe(text);
    if (!ok) return;
    setCopiedId(id);
    setTimeout(() => setCopiedId(null), 2000);
  };

  const handleOpenEdit = (customer: Customer) => {
    setEditingCustomer(customer);
    setEditCoupleNames(customer.couple_names);
    const d = customer.event_date ? customer.event_date.slice(0, 10) : '';
    setEditEventDate(d);
    setEditOwnerId(customer.owner_id || '');
    setEditError(null);
  };

  const handleAddSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setAddError(null);

    const cleanSlug = newSlug.trim().toLowerCase().replace(/[^a-z0-9-_]/g, '-');
    if (!cleanSlug) {
      setAddError('Slug tautan tidak boleh kosong.');
      return;
    }
    if (!newCoupleNames.trim()) {
      setAddError('Nama pasangan tidak boleh kosong.');
      return;
    }
    if (!newEventDate) {
      setAddError('Tanggal acara harus diisi.');
      return;
    }

    setAdding(true);
    try {
      const supabase = getSupabase();
      const targetOwnerId = newOwnerId.trim() || currentUserId;
      const { error } = await supabase.from('customers').insert([
        {
          slug: cleanSlug,
          couple_names: newCoupleNames.trim(),
          event_date: newEventDate,
          owner_id: targetOwnerId,
        },
      ]);

      if (error) {
        if (error.message.includes('unique') || error.message.includes('duplicate')) {
          setAddError('Slug tautan ini sudah digunakan oleh undangan lain. Silakan gunakan slug lain.');
        } else {
          setAddError('Gagal menambahkan undangan: ' + error.message);
        }
        return;
      }

      setNewSlug('');
      setNewCoupleNames('');
      setNewEventDate('');
      setNewOwnerId('');
      setShowAddModal(false);
      onRefreshCustomers();
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Terjadi kesalahan sistem';
      setAddError(msg);
    } finally {
      setAdding(false);
    }
  };

  const handleEditSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingCustomer) return;
    setEditError(null);

    if (!editCoupleNames.trim()) {
      setEditError('Nama pasangan tidak boleh kosong.');
      return;
    }
    if (!editEventDate) {
      setEditError('Tanggal acara harus diisi.');
      return;
    }

    setUpdating(true);
    try {
      const supabase = getSupabase();
      const updatePayload: Record<string, any> = {
        couple_names: editCoupleNames.trim(),
        event_date: editEventDate,
      };
      if (editOwnerId.trim()) {
        updatePayload.owner_id = editOwnerId.trim();
      }

      const { error } = await supabase
        .from('customers')
        .update(updatePayload)
        .eq('id', editingCustomer.id);

      if (error) {
        setEditError('Gagal memperbarui undangan: ' + error.message);
        return;
      }

      setEditingCustomer(null);
      onRefreshCustomers();
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Terjadi kesalahan sistem';
      setEditError(msg);
    } finally {
      setUpdating(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-amber-100 border border-amber-300 text-amber-900 text-xs font-bold mb-2">
            <Shield className="w-3.5 h-3.5" />
            <span>Hak Akses Khusus Administrator</span>
          </div>
          <h1 className="text-xl sm:text-2xl font-bold text-[#0f3b47]">
            Kelola Daftar Undangan (Customers)
          </h1>
          <p className="text-xs text-[#5e7d87]">
            Lihat, tambah pelanggan baru, atau ubah nama pengantin dan tanggal acara
          </p>
        </div>

        <button
          type="button"
          onClick={() => {
            setAddError(null);
            setShowAddModal(true);
          }}
          className="inline-flex items-center gap-2 px-3.5 py-2 rounded-xl text-xs font-bold text-[#fffdf8] bg-[#0f3b47] hover:bg-[#154e5e] shadow-xs transition"
        >
          <Plus className="w-4 h-4 text-[#fffdf8]" />
          <span>Tambah Undangan Baru</span>
        </button>
      </div>

      {/* Pencarian */}
      <div className="relative">
        <Search className="w-4 h-4 text-[#819ea7] absolute left-3.5 top-1/2 -translate-y-1/2" aria-hidden="true" />
        <input
          type="text"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Cari nama pasangan atau slug..."
          aria-label="Cari undangan"
          className="w-full min-h-[44px] pl-10 pr-10 rounded-xl bg-[#fffdf9] border border-[#e3dac8] text-sm text-[#0f3b47] placeholder-[#819ea7] focus:outline-none focus:ring-2 focus:ring-[#0f3b47]"
        />
        {search && (
          <button
            type="button"
            onClick={() => setSearch('')}
            aria-label="Hapus pencarian"
            className="absolute right-1.5 top-1/2 -translate-y-1/2 w-9 h-9 inline-flex items-center justify-center rounded-lg text-[#5e7d87] hover:bg-[#f0ebd9]"
          >
            <X className="w-4 h-4" />
          </button>
        )}
      </div>
      {q && (
        <p className="text-xs text-[#5e7d87] -mt-3">
          {shownCustomers.length ? `${shownCustomers.length} dari ${customers.length} undangan` : `Tidak ada undangan yang cocok dengan "${search.trim()}"`}
        </p>
      )}

      {/* Customer List */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        {shownCustomers.map((c) => {
          const isCopied = copiedId === c.id;
          return (
            <div
              key={c.id}
              className="bg-[#fffdf9] border border-[#e3dac8] rounded-2xl p-5 space-y-4 shadow-xs transition-all duration-200 hover:shadow-md hover:border-[#cdbe9f] hover:-translate-y-0.5"
            >
              <div className="flex items-start justify-between gap-3">
                <div className="space-y-1">
                  <h3 className="font-bold text-base text-[#0f3b47] flex items-center gap-2">
                    <Heart className="w-4 h-4 text-pink-600 fill-pink-600/20" />
                    <span>{c.couple_names}</span>
                  </h3>
                  <div className="flex items-center gap-1.5 text-xs text-[#0f3b47] font-mono font-bold">
                    <Globe className="w-3.5 h-3.5" />
                    <span>/{c.slug}</span>
                  </div>
                </div>

                <button
                  type="button"
                  onClick={() => handleOpenEdit(c)}
                  className="p-2 rounded-xl bg-[#f0ebd9] hover:bg-[#e6deca] text-[#0f3b47] border border-[#d8cdb8] transition"
                  title="Edit data pasangan"
                >
                  <Edit2 className="w-4 h-4" />
                </button>
              </div>

              <div className="p-3 bg-[#faf6ee] rounded-xl border border-[#e3dac8] space-y-2 text-xs">
                <div className="flex items-center justify-between text-[#2c4e57]">
                  <span className="flex items-center gap-1.5 text-[#5e7d87] font-medium">
                    <Calendar className="w-3.5 h-3.5" /> Tanggal Acara:
                  </span>
                  <span className="font-bold text-[#0f3b47]">
                    {formatDateIndonesian(c.event_date)}
                  </span>
                </div>

                <div className="flex items-center justify-between gap-2 pt-1 border-t border-[#ede5d4]">
                  <span className="text-[#6d8a93] font-mono text-[11px]">ID Undangan:</span>
                  <div className="flex items-center gap-1.5">
                    <span className="font-mono text-[11px] text-[#42646e] max-w-[150px] truncate">
                      {c.id}
                    </span>
                    <button
                      type="button"
                      onClick={() => copyToClipboard(c.id, c.id)}
                      className={`p-1 rounded-md text-[10px] font-bold transition ${
                        isCopied
                          ? 'bg-emerald-100 text-emerald-800'
                          : 'bg-[#f0ebd9] text-[#0f3b47] hover:bg-[#e6dfcb]'
                      }`}
                      title="Salin ID Pelanggan"
                    >
                      {isCopied ? <Check className="w-3 h-3 text-emerald-700" /> : <Copy className="w-3 h-3" />}
                    </button>
                  </div>
                </div>

                {/* 3 Fitur Terhubung: QR Check-In, Management Table, Kategori Tamu */}
                {(() => {
                  const flags = featureMap[c.id] || {
                    qrCheckin: isQrCheckinEnabled(c),
                    tableManagement: isTableManagementEnabled(c),
                    guestCategory: isGuestCategoryEnabled(c),
                    eventFilter: isEventFilterEnabled(c),
                    giftConfirm: isGiftConfirmEnabled(c),
                  };
                  const isBusyQr = togglingMap[`${c.id}_qrCheckin`];
                  const isBusyTable = togglingMap[`${c.id}_tableManagement`];
                  const isBusyCat = togglingMap[`${c.id}_guestCategory`];
                  const isBusyEvent = togglingMap[`${c.id}_eventFilter`];
                  const isBusyGift = togglingMap[`${c.id}_giftConfirm`];

                  return (
                    <div className="pt-2.5 border-t border-[#ede5d4] space-y-2">
                      <div className="flex items-center justify-between">
                        <span className="text-[10px] font-extrabold text-[#0f3b47] uppercase tracking-wider">
                          Fitur & Akses Terhubung:
                        </span>
                        <span className="text-[9px] text-emerald-700 font-semibold bg-emerald-50 px-2 py-0.5 rounded-full border border-emerald-200">
                          Sinkron ke QR Check-In & Undangan
                        </span>
                      </div>

                      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-2">
                        {/* 1. Toggle QR Check-In */}
                        <div
                          className={`p-2.5 rounded-xl border flex flex-col justify-between transition-all ${
                            flags.qrCheckin
                              ? 'bg-[#fffdfa] border-emerald-300 shadow-2xs'
                              : 'bg-[#f4efe3] border-[#ded4be] opacity-75'
                          }`}
                        >
                          <div className="flex items-center gap-1.5 mb-1.5">
                            <QrCode
                              className={`w-3.5 h-3.5 ${
                                flags.qrCheckin ? 'text-emerald-700' : 'text-[#6a8790]'
                              }`}
                            />
                            <span className="font-bold text-[11px] text-[#0f3b47]">
                              QR Check-In
                            </span>
                          </div>

                          <div className="flex items-center justify-between pt-1 border-t border-[#ede5d4]">
                            <span
                              className={`text-[10px] font-extrabold ${
                                flags.qrCheckin ? 'text-emerald-700' : 'text-[#6d8a93]'
                              }`}
                            >
                              {flags.qrCheckin ? 'Aktif' : 'Off'}
                            </span>
                            <button
                              type="button"
                              disabled={isBusyQr}
                              onClick={() => handleToggleFeature(c, 'qrCheckin')}
                              className={`relative inline-flex h-5 w-9 shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors duration-200 ease-in-out items-center px-0.5 ${
                                flags.qrCheckin ? 'bg-emerald-600' : 'bg-[#c5b89e]'
                              } disabled:opacity-50`}
                              title="Aktifkan / Nonaktifkan Fitur QR Check-In"
                            >
                              <span
                                className={`inline-block h-3.5 w-3.5 transform rounded-full bg-white shadow-xs transition duration-200 ease-in-out ${
                                  flags.qrCheckin ? 'translate-x-4' : 'translate-x-0'
                                }`}
                              />
                            </button>
                          </div>
                        </div>

                        {/* 2. Toggle Management Table */}
                        <div
                          className={`p-2.5 rounded-xl border flex flex-col justify-between transition-all ${
                            flags.tableManagement
                              ? 'bg-[#fffdfa] border-amber-300 shadow-2xs'
                              : 'bg-[#f4efe3] border-[#ded4be] opacity-75'
                          }`}
                        >
                          <div className="flex items-center gap-1.5 mb-1.5">
                            <Armchair
                              className={`w-3.5 h-3.5 ${
                                flags.tableManagement ? 'text-amber-600' : 'text-[#6a8790]'
                              }`}
                            />
                            <span className="font-bold text-[11px] text-[#0f3b47]">
                              Table Mgmt
                            </span>
                          </div>

                          <div className="flex items-center justify-between pt-1 border-t border-[#ede5d4]">
                            <span
                              className={`text-[10px] font-extrabold ${
                                flags.tableManagement ? 'text-amber-700' : 'text-[#6d8a93]'
                              }`}
                            >
                              {flags.tableManagement ? 'Aktif' : 'Off'}
                            </span>
                            <button
                              type="button"
                              disabled={isBusyTable}
                              onClick={() => handleToggleFeature(c, 'tableManagement')}
                              className={`relative inline-flex h-5 w-9 shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors duration-200 ease-in-out items-center px-0.5 ${
                                flags.tableManagement ? 'bg-amber-600' : 'bg-[#c5b89e]'
                              } disabled:opacity-50`}
                              title="Aktifkan / Nonaktifkan Management Table (Sistem Meja)"
                            >
                              <span
                                className={`inline-block h-3.5 w-3.5 transform rounded-full bg-white shadow-xs transition duration-200 ease-in-out ${
                                  flags.tableManagement ? 'translate-x-4' : 'translate-x-0'
                                }`}
                              />
                            </button>
                          </div>
                        </div>

                        {/* 3. Toggle Kategori Tamu */}
                        <div
                          className={`p-2.5 rounded-xl border flex flex-col justify-between transition-all ${
                            flags.guestCategory
                              ? 'bg-[#fffdfa] border-indigo-300 shadow-2xs'
                              : 'bg-[#f4efe3] border-[#ded4be] opacity-75'
                          }`}
                        >
                          <div className="flex items-center gap-1.5 mb-1.5">
                            <Crown
                              className={`w-3.5 h-3.5 ${
                                flags.guestCategory ? 'text-indigo-600' : 'text-[#6a8790]'
                              }`}
                            />
                            <span className="font-bold text-[11px] text-[#0f3b47]">
                              Kategori
                            </span>
                          </div>

                          <div className="flex items-center justify-between pt-1 border-t border-[#ede5d4]">
                            <span
                              className={`text-[10px] font-extrabold ${
                                flags.guestCategory ? 'text-indigo-700' : 'text-[#6d8a93]'
                              }`}
                            >
                              {flags.guestCategory ? 'Aktif' : 'Off'}
                            </span>
                            <button
                              type="button"
                              disabled={isBusyCat}
                              onClick={() => handleToggleFeature(c, 'guestCategory')}
                              className={`relative inline-flex h-5 w-9 shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors duration-200 ease-in-out items-center px-0.5 ${
                                flags.guestCategory ? 'bg-indigo-600' : 'bg-[#c5b89e]'
                              } disabled:opacity-50`}
                              title="Aktifkan / Nonaktifkan Kategori Tamu (VVIP, VIP, Reguler)"
                            >
                              <span
                                className={`inline-block h-3.5 w-3.5 transform rounded-full bg-white shadow-xs transition duration-200 ease-in-out ${
                                  flags.guestCategory ? 'translate-x-4' : 'translate-x-0'
                                }`}
                              />
                            </button>
                          </div>
                        </div>

                        {/* 4. Toggle Filter Acara */}
                        <div
                          className={`p-2.5 rounded-xl border flex flex-col justify-between transition-all ${
                            flags.eventFilter
                              ? 'bg-[#fffdfa] border-rose-300 shadow-2xs'
                              : 'bg-[#f4efe3] border-[#ded4be] opacity-75'
                          }`}
                        >
                          <div className="flex items-center gap-1.5 mb-1.5">
                            <Filter
                              className={`w-3.5 h-3.5 ${
                                flags.eventFilter ? 'text-rose-600' : 'text-[#6a8790]'
                              }`}
                            />
                            <span className="font-bold text-[11px] text-[#0f3b47]">
                              Filter Acara
                            </span>
                          </div>

                          <div className="flex items-center justify-between pt-1 border-t border-[#ede5d4]">
                            <span
                              className={`text-[10px] font-extrabold ${
                                flags.eventFilter ? 'text-rose-700' : 'text-[#6d8a93]'
                              }`}
                            >
                              {flags.eventFilter ? 'Aktif' : 'Off'}
                            </span>
                            <button
                              type="button"
                              disabled={isBusyEvent}
                              onClick={() => handleToggleFeature(c, 'eventFilter')}
                              className={`relative inline-flex h-5 w-9 shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors duration-200 ease-in-out items-center px-0.5 ${
                                flags.eventFilter ? 'bg-rose-600' : 'bg-[#c5b89e]'
                              } disabled:opacity-50`}
                              title="Aktifkan / Nonaktifkan Filter Acara (Akad / Resepsi / Keduanya)"
                            >
                              <span
                                className={`inline-block h-3.5 w-3.5 transform rounded-full bg-white shadow-xs transition duration-200 ease-in-out ${
                                  flags.eventFilter ? 'translate-x-4' : 'translate-x-0'
                                }`}
                              />
                            </button>
                          </div>
                        </div>
                        {/* 5. Toggle Tanda Kasih (halaman konfirmasi amplop digital) - terpisah dari 'Sembunyikan Wedding Gift' per tamu */}
                        <div
                          className={`p-2.5 rounded-xl border flex flex-col justify-between transition-all ${
                            flags.giftConfirm
                              ? 'bg-[#fffdfa] border-teal-300 shadow-2xs'
                              : 'bg-[#f4efe3] border-[#ded4be] opacity-75'
                          }`}
                        >
                          <div className="flex items-center gap-1.5 mb-1.5">
                            <HandHeart
                              className={`w-3.5 h-3.5 ${
                                flags.giftConfirm ? 'text-teal-700' : 'text-[#6a8790]'
                              }`}
                            />
                            <span className="font-bold text-[11px] text-[#0f3b47]">
                              Tanda Kasih
                            </span>
                          </div>

                          <div className="flex items-center justify-between pt-1 border-t border-[#ede5d4]">
                            <span
                              className={`text-[10px] font-extrabold ${
                                flags.giftConfirm ? 'text-teal-700' : 'text-[#6d8a93]'
                              }`}
                            >
                              {flags.giftConfirm ? 'Aktif' : 'Off'}
                            </span>
                            <button
                              type="button"
                              disabled={isBusyGift}
                              onClick={() => handleToggleFeature(c, 'giftConfirm')}
                              className={`relative inline-flex h-5 w-9 shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors duration-200 ease-in-out items-center px-0.5 ${
                                flags.giftConfirm ? 'bg-teal-700' : 'bg-[#c5b89e]'
                              } disabled:opacity-50`}
                              title="Aktifkan / Nonaktifkan halaman Tanda Kasih (konfirmasi amplop digital)"
                            >
                              <span
                                className={`inline-block h-3.5 w-3.5 transform rounded-full bg-white shadow-xs transition duration-200 ease-in-out ${
                                  flags.giftConfirm ? 'translate-x-4' : 'translate-x-0'
                                }`}
                              />
                            </button>
                          </div>
                        </div>                      </div>
                    </div>
                  );
                })()}
              </div>
            </div>
          );
        })}
      </div>

      {/* Add Customer Modal */}
      {showAddModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-xs">
          <div className="bg-[#fffdf9] border border-[#e3dac8] rounded-3xl w-full max-w-md p-6 shadow-xl space-y-5">
            <div className="flex items-center justify-between border-b border-[#eee5d4] pb-3">
              <h3 className="text-base font-bold text-[#0f3b47]">Tambah Undangan Baru</h3>
              <button
                type="button"
                onClick={() => setShowAddModal(false)}
                className="text-[#6d8a93] hover:text-[#0f3b47] text-xs px-2 py-1 font-bold"
              >
                ✕
              </button>
            </div>

            {addError && (
              <div className="p-3 bg-rose-50 border border-rose-200 rounded-xl text-rose-800 text-xs flex items-center gap-2">
                <AlertCircle className="w-4 h-4 shrink-0" />
                <span>{addError}</span>
              </div>
            )}

            <form onSubmit={handleAddSubmit} className="space-y-4 text-xs">
              <div>
                <label className="block text-[#1f404b] font-bold mb-1.5">
                  Nama Pasangan (couple_names)
                </label>
                <input
                  type="text"
                  required
                  placeholder="Romeo & Juliet"
                  value={newCoupleNames}
                  onChange={(e) => setNewCoupleNames(e.target.value)}
                  className="w-full px-3.5 py-2.5 rounded-xl bg-[#faf6ee] border border-[#d8cdb8] text-[#0d2e37] placeholder-[#819ea7] focus:outline-none focus:ring-2 focus:ring-[#0f3b47]"
                />
              </div>

              <div>
                <label className="block text-[#1f404b] font-bold mb-1.5">
                  Slug Tautan (slug)
                </label>
                <input
                  type="text"
                  required
                  placeholder="romeo-juliet"
                  value={newSlug}
                  onChange={(e) => setNewSlug(e.target.value)}
                  className="w-full px-3.5 py-2.5 rounded-xl bg-[#faf6ee] border border-[#d8cdb8] text-[#0d2e37] placeholder-[#819ea7] font-mono focus:outline-none focus:ring-2 focus:ring-[#0f3b47]"
                />
                <p className="text-[11px] text-[#6d8a93] mt-1">Hanya huruf kecil, angka, dan strip.</p>
              </div>

              <div>
                <label className="block text-[#1f404b] font-bold mb-1.5">
                  Tanggal Acara (event_date)
                </label>
                <input
                  type="date"
                  required
                  value={newEventDate}
                  onChange={(e) => setNewEventDate(e.target.value)}
                  className="w-full px-3.5 py-2.5 rounded-xl bg-[#faf6ee] border border-[#d8cdb8] text-[#0d2e37] focus:outline-none focus:ring-2 focus:ring-[#0f3b47]"
                />
              </div>

              <div>
                <label className="block text-[#1f404b] font-bold mb-1.5 flex items-center justify-between">
                  <span>UID Akun Klien / Pengantin (owner_id)</span>
                  <span className="text-[10px] text-[#6d8a93] font-normal">Opsional</span>
                </label>
                <input
                  type="text"
                  placeholder="Contoh: 78b69efa-abcc-46a0-a82f-fac165d69989"
                  value={newOwnerId}
                  onChange={(e) => setNewOwnerId(e.target.value)}
                  className="w-full px-3.5 py-2.5 rounded-xl bg-[#faf6ee] border border-[#d8cdb8] text-[#0d2e37] placeholder-[#819ea7] font-mono text-xs focus:outline-none focus:ring-2 focus:ring-[#0f3b47]"
                />
                <p className="text-[11px] text-[#6d8a93] mt-1 leading-relaxed">
                  Tempelkan UID dari menu <strong>Supabase &gt; Authentication &gt; Users</strong> agar akun pengantin langsung terhubung tanpa perlu SQL manual. Jika dikosongkan, otomatis menggunakan akun Anda.
                </p>
              </div>

              <div className="flex justify-end gap-2.5 pt-3">
                <button
                  type="button"
                  onClick={() => setShowAddModal(false)}
                  className="px-4 py-2 rounded-xl text-[#3d5e68] hover:text-[#0f3b47] bg-[#f0ebd9] hover:bg-[#e7e0cc] font-semibold"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  disabled={adding}
                  className="px-4 py-2 rounded-xl font-bold text-[#fffdf8] bg-[#0f3b47] hover:bg-[#154e5e] flex items-center gap-1.5 disabled:opacity-50"
                >
                  {adding && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                  <span>{adding ? 'Menyimpan...' : 'Simpan Undangan'}</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Edit Customer Modal */}
      {editingCustomer && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-xs">
          <div className="bg-[#fffdf9] border border-[#e3dac8] rounded-3xl w-full max-w-md p-6 shadow-xl space-y-5">
            <div className="flex items-center justify-between border-b border-[#eee5d4] pb-3">
              <div>
                <h3 className="text-base font-bold text-[#0f3b47]">Edit Undangan</h3>
                <p className="text-[11px] text-[#5e7d87] font-mono">/{editingCustomer.slug}</p>
              </div>
              <button
                type="button"
                onClick={() => setEditingCustomer(null)}
                className="text-[#6d8a93] hover:text-[#0f3b47] text-xs px-2 py-1 font-bold"
              >
                ✕
              </button>
            </div>

            {editError && (
              <div className="p-3 bg-rose-50 border border-rose-200 rounded-xl text-rose-800 text-xs flex items-center gap-2">
                <AlertCircle className="w-4 h-4 shrink-0" />
                <span>{editError}</span>
              </div>
            )}

            <form onSubmit={handleEditSubmit} className="space-y-4 text-xs">
              <div>
                <label className="block text-[#1f404b] font-bold mb-1.5">
                  Nama Pasangan (couple_names)
                </label>
                <input
                  type="text"
                  required
                  value={editCoupleNames}
                  onChange={(e) => setEditCoupleNames(e.target.value)}
                  className="w-full px-3.5 py-2.5 rounded-xl bg-[#faf6ee] border border-[#d8cdb8] text-[#0d2e37] focus:outline-none focus:ring-2 focus:ring-[#0f3b47]"
                />
              </div>

              <div>
                <label className="block text-[#1f404b] font-bold mb-1.5">
                  Tanggal Acara (event_date)
                </label>
                <input
                  type="date"
                  required
                  value={editEventDate}
                  onChange={(e) => setEditEventDate(e.target.value)}
                  className="w-full px-3.5 py-2.5 rounded-xl bg-[#faf6ee] border border-[#d8cdb8] text-[#0d2e37] focus:outline-none focus:ring-2 focus:ring-[#0f3b47]"
                />
              </div>

              <div>
                <label className="block text-[#1f404b] font-bold mb-1.5 flex items-center justify-between">
                  <span>UID Akun Pengantin (owner_id)</span>
                  <span className="text-[10px] text-[#6d8a93] font-normal">Hubungkan Akun</span>
                </label>
                <input
                  type="text"
                  placeholder="Contoh: 78b69efa-abcc-46a0-a82f-fac165d69989"
                  value={editOwnerId}
                  onChange={(e) => setEditOwnerId(e.target.value)}
                  className="w-full px-3.5 py-2.5 rounded-xl bg-[#faf6ee] border border-[#d8cdb8] text-[#0d2e37] placeholder-[#819ea7] font-mono text-xs focus:outline-none focus:ring-2 focus:ring-[#0f3b47]"
                />
                <p className="text-[11px] text-[#6d8a93] mt-1 leading-relaxed">
                  Ubah atau tempelkan UID akun pengantin agar hanya akun tersebut yang dapat mengakses data ini.
                </p>
              </div>

              <div className="flex justify-end gap-2.5 pt-3">
                <button
                  type="button"
                  onClick={() => setEditingCustomer(null)}
                  className="px-4 py-2 rounded-xl text-[#3d5e68] hover:text-[#0f3b47] bg-[#f0ebd9] hover:bg-[#e7e0cc] font-semibold"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  disabled={updating}
                  className="px-4 py-2 rounded-xl font-bold text-[#fffdf8] bg-[#0f3b47] hover:bg-[#154e5e] flex items-center gap-1.5 disabled:opacity-50"
                >
                  {updating && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                  <span>{updating ? 'Menyimpan...' : 'Perbarui'}</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
