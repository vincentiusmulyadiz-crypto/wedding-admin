import React, { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { X } from 'lucide-react';

export interface TourStep {
  /** Nilai atribut data-tour pada elemen yang disorot. Kosong = popover di tengah layar. */
  target?: string;
  title: string;
  body: React.ReactNode;
}

interface OnboardingTourProps {
  steps: TourStep[];
  onClose: () => void;
}

/** Diset oleh halaman Tutorial agar tur langsung dimulai saat membuka Tautan Tamu. */
export const TOUR_START_KEY = 'joyever_tour_tautan_start';

const PAD = 8; // jarak sorotan dari tepi elemen
const GAP = 14; // jarak popover dari sorotan
const EDGE = 12; // jarak minimal popover dari tepi layar

export const OnboardingTour: React.FC<OnboardingTourProps> = ({ steps, onClose }) => {
  const [index, setIndex] = useState(0);
  const [rect, setRect] = useState<DOMRect | null>(null);
  const [pos, setPos] = useState<{ top: number; left: number; width: number } | null>(null);
  const popRef = useRef<HTMLDivElement>(null);
  const nextBtnRef = useRef<HTMLButtonElement>(null);

  const step = steps[index];
  const isLast = index === steps.length - 1;

  const findTarget = useCallback(
    () => (step.target ? document.querySelector<HTMLElement>(`[data-tour~="${step.target}"]`) : null),
    [step.target]
  );

  // Ruang ekstra di bawah halaman agar elemen paling bawah tetap bisa digulir ke tengah layar
  useEffect(() => {
    const prev = document.body.style.paddingBottom;
    document.body.style.paddingBottom = '60vh';
    return () => {
      document.body.style.paddingBottom = prev;
    };
  }, []);

  // Gulir elemen ke tengah layar setiap ganti langkah
  useEffect(() => {
    const el = findTarget();
    if (el) el.scrollIntoView({ block: 'center' }); // langsung lompat: sorotan tidak tertinggal saat menggulir
    nextBtnRef.current?.focus({ preventScroll: true });
  }, [findTarget]);

  // Ikuti posisi elemen saat scroll / resize / animasi gulir
  useEffect(() => {
    let raf = 0;
    const update = () => {
      const el = findTarget();
      const r = el?.getBoundingClientRect() ?? null;
      setRect((prev) =>
        prev && r && prev.top === r.top && prev.left === r.left && prev.width === r.width && prev.height === r.height
          ? prev
          : r && r.width > 0
          ? r
          : null
      );
      raf = requestAnimationFrame(update);
    };
    update();
    // rAF berhenti saat tab di latar belakang; scroll/resize tetap memperbarui posisi
    const onChange = () => {
      cancelAnimationFrame(raf);
      update();
    };
    window.addEventListener('scroll', onChange, true);
    window.addEventListener('resize', onChange);
    return () => {
      cancelAnimationFrame(raf);
      window.removeEventListener('scroll', onChange, true);
      window.removeEventListener('resize', onChange);
    };
  }, [findTarget]);

  // Letakkan popover di bawah / atas sorotan, dijepit agar tetap di layar
  useLayoutEffect(() => {
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    const width = Math.min(vw < 640 ? 300 : 360, vw - EDGE * 2);
    const h = popRef.current?.offsetHeight ?? 200;

    if (!rect) {
      setPos({ top: Math.max(EDGE, (vh - h) / 2), left: (vw - width) / 2, width });
      return;
    }
    const below = rect.bottom + PAD + GAP;
    const above = rect.top - PAD - GAP - h;
    let top: number;
    if (below + h <= vh - EDGE) top = below;
    else if (above >= EDGE) top = above;
    else top = vh - h - EDGE; // elemen tinggi: tempel di bawah layar
    const left = Math.min(Math.max(rect.left + rect.width / 2 - width / 2, EDGE), vw - width - EDGE);
    setPos({ top, left, width });
  }, [rect, index]);

  const next = () => (isLast ? onClose() : setIndex((i) => i + 1));
  const back = () => setIndex((i) => Math.max(0, i - 1));

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
      else if (e.key === 'ArrowRight') next();
      else if (e.key === 'ArrowLeft') back();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  // Portal ke body: wadah halaman memakai animasi/transform yang membuat `fixed` tidak menutupi layar
  return createPortal(
    <div className="fixed inset-0 z-[100]" role="dialog" aria-modal="true" aria-labelledby="tour-title">
      {/* Lapisan penahan klik: halaman di belakang tidak bisa disentuh selama tur */}
      <div className="absolute inset-0" />

      {rect ? (
        <div
          aria-hidden="true"
          className={`fixed rounded-2xl ring-2 ring-white/90 pointer-events-none`}
          style={{
            top: rect.top - PAD,
            left: rect.left - PAD,
            width: rect.width + PAD * 2,
            height: rect.height + PAD * 2,
            boxShadow: '0 0 0 9999px rgba(14, 44, 52, 0.68)',
          }}
        />
      ) : (
        <div aria-hidden="true" className="absolute inset-0 bg-[#0e2c34]/70" />
      )}

      <div
        ref={popRef}
        className={`fixed bg-[#fffdfa] rounded-2xl shadow-2xl border border-[#e5dcce] p-3.5 sm:p-5`}
        style={pos ? { top: pos.top, left: pos.left, width: pos.width } : { visibility: 'hidden' }}
      >
        <div className="flex items-center justify-between gap-3">
          <span className="text-[10px] sm:text-[11px] font-bold tracking-wide text-emerald-700 uppercase">
            Langkah {index + 1} dari {steps.length}
          </span>
          <button
            type="button"
            onClick={onClose}
            className="-my-2 -mr-2 p-2.5 rounded-xl text-[#52717b] hover:text-[#0e2c34] hover:bg-[#f0ebd9] transition"
            aria-label="Tutup panduan"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <h2 id="tour-title" className="text-sm sm:text-base font-bold text-[#0e2c34] mt-0.5">
          {step.title}
        </h2>
        <div className="text-xs sm:text-sm text-[#2b4c56] leading-relaxed mt-1">{step.body}</div>

        {/* Titik kemajuan (desktop saja; mobile cukup "Langkah x dari y") */}
        <div className="hidden sm:flex items-center gap-1.5 mt-4" aria-hidden="true">
          {steps.map((_, i) => (
            <span
              key={i}
              className={`h-1.5 rounded-full transition-all ${
                i === index ? 'w-5 bg-[#0f3b47]' : i < index ? 'w-1.5 bg-[#0f3b47]/50' : 'w-1.5 bg-[#ded4be]'
              }`}
            />
          ))}
        </div>

        <div className="flex items-center gap-2 mt-3 sm:mt-4">
          {!isLast && (
            <button
              type="button"
              onClick={onClose}
              className="min-h-10 sm:min-h-11 px-2.5 rounded-xl text-xs font-bold text-[#52717b] hover:text-[#0e2c34] transition"
            >
              Lewati
            </button>
          )}
          <div className="flex-1" />
          {index > 0 && (
            <button
              type="button"
              onClick={back}
              className="min-h-10 sm:min-h-11 px-3.5 rounded-xl text-xs font-bold text-[#0f3b47] bg-[#f0ebd9] hover:bg-[#e6deca] border border-[#ded4be] transition"
            >
              Kembali
            </button>
          )}
          <button
            ref={nextBtnRef}
            type="button"
            onClick={next}
            className="min-h-10 sm:min-h-11 px-4 sm:px-5 rounded-xl text-xs font-bold text-white bg-[#0f3b47] hover:bg-[#154e5e] transition shadow-xs"
          >
            {isLast ? 'Mengerti, mulai!' : index === 0 ? 'Mulai' : 'Lanjut'}
          </button>
        </div>
      </div>
    </div>,
    document.body
  );
};
