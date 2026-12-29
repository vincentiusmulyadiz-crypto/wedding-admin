import { useEffect, useRef } from 'react';
import { getSupabase } from './supabase';

const FALLBACK_MS = 30_000; // sambungan realtime putus
const LIVE_MS = 5 * 60_000; // realtime aktif: cukup sebagai pengaman

/**
 * Muat ulang saat ada RSVP berubah, hemat egress: tidak mengunduh apa pun selagi tab tidak dilihat,
 * lalu memperbarui saat tab dibuka lagi. Pemuatan pertama tetap dilakukan komponen.
 */
export function useRsvpRefresh(customerId: string | undefined, refresh: () => void, onInsert?: () => void) {
  const callbacks = useRef({ refresh, onInsert });
  callbacks.current = { refresh, onInsert };

  useEffect(() => {
    if (!customerId) return;
    let live = false;
    let wasDown = false;
    let dirty = false;
    let last = Date.now();
    let pending: number | undefined;

    const run = () => {
      dirty = false;
      last = Date.now();
      callbacks.current.refresh();
    };
    const onChange = () => {
      if (document.hidden) {
        dirty = true;
        return;
      }
      // Satu RSVP bisa berupa hapus + tambah: gabungkan jadi satu kali muat
      pending ??= window.setTimeout(() => {
        pending = undefined;
        run();
      }, 400);
    };
    const onVisible = () => {
      if (!document.hidden && (dirty || Date.now() - last >= FALLBACK_MS)) run();
    };

    const supabase = getSupabase();
    const channel = supabase
      .channel(`realtime-rsvps-${customerId}-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`)
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'rsvps', filter: `customer_id=eq.${customerId}` },
        (p) => {
          if (p.eventType === 'INSERT') callbacks.current.onInsert?.();
          onChange();
        }
      )
      .subscribe((status) => {
        live = status === 'SUBSCRIBED';
        if (live && wasDown) onChange(); // mungkin ada RSVP yang terlewat selagi putus
        wasDown = !live;
      });

    const timer = window.setInterval(() => {
      if (!document.hidden && Date.now() - last >= (live ? LIVE_MS : FALLBACK_MS)) run();
    }, FALLBACK_MS);
    document.addEventListener('visibilitychange', onVisible);

    return () => {
      clearInterval(timer);
      clearTimeout(pending);
      document.removeEventListener('visibilitychange', onVisible);
      supabase.removeChannel(channel);
    };
  }, [customerId]);
}
