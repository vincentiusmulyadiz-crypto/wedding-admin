import React, { useCallback, useEffect, useMemo, useState } from 'react';
import type { Customer } from '../types/database';
import { getSupabase } from '../lib/supabase';
import { formatDateTimeIndonesian } from '../lib/format';
import { exportToCsv } from '../lib/csv';
import { showToast } from '../lib/toast';
import { HandHeart, RotateCw, Search, Download, Trash2, Loader2, AlertTriangle, Wallet, Users } from 'lucide-react';

interface GiftRow {
  id: string;
  name: string;
  amount: number;
  account_label: string;
  guest_param: string | null;
  created_at: string;
}

const rupiah = (n: number) => `Rp${Number(n || 0).toLocaleString('id-ID')}`;

/** Halaman Tanda Kasih: daftar konfirmasi tanda kasih dari undangan (tabel gift_confirmations). */
export const GiftsTab: React.FC<{ customer: Customer }> = ({ customer }) => {
  const [rows, setRows] = useState<GiftRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [query, setQuery] = useState('');

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    const { data, error: err } = await getSupabase()
      .from('gift_confirmations')
      .select('id, name, amount, account_label, guest_param, created_at')
      .eq('customer_id', customer.id)
      .order('created_at', { ascending: false });
    if (err) {
      setError(
        /relation|does not exist|42P01|permission/i.test(err.message)
          ? 'Tabel Tanda Kasih belum disiapkan. Jalankan file supabase_gift_confirmations.sql di Supabase SQL Editor.'
          : err.message
      );
      setRows([]);
    } else {
      setRows((data as GiftRow[]) || []);
    }
    setLoading(false);
  }, [customer.id]);

  useEffect(() => {
    load();
  }, [load]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return rows;
    return rows.filter((r) => r.name.toLowerCase().includes(q) || r.account_label.toLowerCase().includes(q));
  }, [rows, query]);

  const total = useMemo(() => rows.reduce((s, r) => s + Number(r.amount || 0), 0), [rows]);

  const perAccount = useMemo(() => {
    const map = new Map<string, number>();
    rows.forEach((r) => map.set(r.account_label, (map.get(r.account_label) || 0) + Number(r.amount || 0)));
    return [...map.entries()].sort((a, b) => b[1] - a[1]);
  }, [rows]);

  const handleDelete = async (row: GiftRow) => {
    if (!window.confirm(`Hapus konfirmasi dari ${row.name} (${rupiah(row.amount)})? Data tidak bisa dikembalikan.`)) return;
    const { error: err } = await getSupabase().from('gift_confirmations').delete().eq('id', row.id);
    if (err) {
      showToast('Gagal menghapus konfirmasi', 'error');
      return;
    }
    setRows((prev) => prev.filter((r) => r.id !== row.id));
    showToast('Konfirmasi dihapus');
  };

  const handleExport = () => {
    exportToCsv(
      `tanda-kasih-${customer.slug}`,
      ['Waktu', 'Nama', 'Nominal', 'Rekening Tujuan', 'Link Tamu'],
      filtered.map((r) => [formatDateTimeIndonesian(r.created_at), r.name, r.amount, r.account_label, r.guest_param || ''])
    );
  };

  return (
    <div className="space-y-5">
      {/* Header */}
      <div className="bg-[#fffdfa] border border-[#e3dac8] rounded-3xl p-5 sm:p-6 shadow-sm flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="flex items-start gap-3">
          <div className="w-11 h-11 rounded-2xl bg-teal-50 border border-teal-200 text-teal-700 flex items-center justify-center shrink-0">
            <HandHeart className="w-5 h-5" />
          </div>
          <div>
            <h2 className="text-lg font-bold text-[#0e2c34]">Tanda Kasih</h2>
            <p className="text-xs text-[#5e7d87] leading-relaxed max-w-lg">
              Konfirmasi tanda kasih yang dikirim tamu lewat undangan. Nominal diisi sendiri oleh tamu —
              cocokkan dengan mutasi rekening.
            </p>
          </div>
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={handleExport}
            disabled={!filtered.length}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-bold text-[#0f3b47] bg-[#f0ebd9] border border-[#d8cdb8] hover:bg-[#e6deca] disabled:opacity-50 transition cursor-pointer"
          >
            <Download className="w-3.5 h-3.5" /> Unduh CSV
          </button>
          <button
            type="button"
            onClick={load}
            disabled={loading}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-bold text-white bg-[#0f3b47] hover:bg-[#154e5e] transition cursor-pointer"
          >
            <RotateCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} /> Segarkan
          </button>
        </div>
      </div>

      {/* Ringkasan */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
        <div className="sm:col-span-1 rounded-2xl p-4 bg-[#0f3b47] text-white shadow-sm">
          <div className="flex items-center justify-between text-xs font-semibold text-teal-100">
            Total Terkumpul <Wallet className="w-4 h-4" />
          </div>
          <p className="text-2xl font-extrabold mt-1">{rupiah(total)}</p>
          <p className="text-[11px] text-teal-100/80">dari {rows.length} konfirmasi</p>
        </div>
        <div className="rounded-2xl p-4 bg-[#fffdfa] border border-[#e3dac8] shadow-sm">
          <div className="flex items-center justify-between text-xs font-semibold text-[#5e7d87]">
            Jumlah Pengirim <Users className="w-4 h-4" />
          </div>
          <p className="text-2xl font-extrabold text-[#0e2c34] mt-1">
            {new Set(rows.map((r) => r.name.trim().toLowerCase())).size}
          </p>
          <p className="text-[11px] text-[#6d8b94]">nama tamu unik</p>
        </div>
        <div className="rounded-2xl p-4 bg-[#fffdfa] border border-[#e3dac8] shadow-sm">
          <p className="text-xs font-semibold text-[#5e7d87] mb-1.5">Per Rekening</p>
          {perAccount.length === 0 ? (
            <p className="text-[11px] text-[#6d8b94]">Belum ada data</p>
          ) : (
            <ul className="space-y-1">
              {perAccount.map(([label, sum]) => (
                <li key={label} className="flex items-center justify-between gap-2 text-[11.5px]">
                  <span className="truncate text-[#2b4c56]">{label}</span>
                  <span className="font-bold text-[#0e2c34] shrink-0">{rupiah(sum)}</span>
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>

      {/* Daftar */}
      <div className="bg-[#fffdfa] border border-[#e3dac8] rounded-3xl shadow-sm overflow-hidden">
        <div className="p-4 border-b border-[#eee5d4]">
          <div className="relative max-w-sm">
            <Search className="w-4 h-4 text-[#66848e] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Cari nama / rekening..."
              aria-label="Cari konfirmasi"
              className="w-full pl-9 pr-3 py-2 rounded-xl border border-[#d8cdb8] bg-white text-xs text-[#0e2c34] focus:outline-none focus:border-[#0E435A]"
            />
          </div>
        </div>

        {loading ? (
          <div className="py-14 flex justify-center">
            <Loader2 className="w-6 h-6 animate-spin text-[#0f3b47]/70" />
          </div>
        ) : error ? (
          <div className="m-4 p-3.5 bg-rose-50 border border-rose-200 rounded-2xl text-rose-800 text-xs flex items-start gap-2.5">
            <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
            <span>{error}</span>
          </div>
        ) : filtered.length === 0 ? (
          <div className="py-14 text-center text-xs text-[#6d8b94]">
            {rows.length ? 'Tidak ada yang cocok dengan pencarian.' : 'Belum ada konfirmasi tanda kasih.'}
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-xs">
              <thead className="bg-[#faf6ee] text-[#5e7d87] text-left">
                <tr>
                  <th className="px-4 py-2.5 font-bold">Nama</th>
                  <th className="px-4 py-2.5 font-bold text-right">Nominal</th>
                  <th className="px-4 py-2.5 font-bold">Rekening Tujuan</th>
                  <th className="px-4 py-2.5 font-bold">Waktu</th>
                  <th className="px-4 py-2.5" aria-label="Aksi" />
                </tr>
              </thead>
              <tbody>
                {filtered.map((r) => (
                  <tr key={r.id} className="border-t border-[#f0e9da] hover:bg-[#fbf8f1]">
                    <td className="px-4 py-3">
                      <p className="font-bold text-[#0e2c34]">{r.name}</p>
                      {r.guest_param?.startsWith('GROUP:') && (
                        <span className="text-[10px] text-[#6d8b94]">{r.guest_param.slice(6)}</span>
                      )}
                    </td>
                    <td className="px-4 py-3 text-right font-extrabold text-teal-800 whitespace-nowrap">{rupiah(r.amount)}</td>
                    <td className="px-4 py-3 text-[#2b4c56] whitespace-nowrap">{r.account_label}</td>
                    <td className="px-4 py-3 text-[#6d8b94] whitespace-nowrap">{formatDateTimeIndonesian(r.created_at)}</td>
                    <td className="px-4 py-3 text-right">
                      <button
                        type="button"
                        onClick={() => handleDelete(r)}
                        aria-label={`Hapus konfirmasi ${r.name}`}
                        title="Hapus konfirmasi (mis. data uji / ganda)"
                        className="p-2 rounded-lg text-rose-600 hover:bg-rose-50 transition cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
};
