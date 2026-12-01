'use client';

import { useEffect, useRef, type ReactNode } from 'react';

/** Dialog modal dengan latar blur glass: menutup via tombol ×, Escape, atau klik overlay. */
export function Modal({ terbuka, tutup, judul, lebar = 'max-w-[680px]', children }: {
  terbuka: boolean; tutup: () => void; judul: string; lebar?: string; children: ReactNode;
}) {
  const panel = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!terbuka) return;
    const fokusSebelumnya = document.activeElement as HTMLElement | null;
    const scrollSebelumnya = document.body.style.overflow;
    const esc = (e: KeyboardEvent) => { if (e.key === 'Escape') tutup(); };
    document.addEventListener('keydown', esc);
    document.body.style.overflow = 'hidden'; // kunci scroll latar saat modal terbuka
    panel.current?.focus();
    return () => {
      document.removeEventListener('keydown', esc);
      document.body.style.overflow = scrollSebelumnya; // aman untuk modal bertumpuk
      fokusSebelumnya?.focus();
    };
  }, [terbuka, tutup]);

  if (!terbuka) return null;
  return (
    <div role="presentation" onClick={tutup}
      className="fixed inset-0 z-50 flex items-center justify-center bg-ink/30 p-4 backdrop-blur-md">
      <div ref={panel} role="dialog" aria-modal="true" aria-label={judul} tabIndex={-1} onClick={(e) => e.stopPropagation()}
        className={`scrollbar-halus max-h-[90vh] w-full overflow-y-auto rounded-[28px] bg-white px-6 py-6 shadow-2xl outline-none sm:px-10 sm:py-8 ${lebar}`}>
        <div className="flex items-start justify-between gap-4">
          <h2 className="m-0 font-display text-[22px] font-bold tracking-[-0.02em]">{judul}</h2>
          <button type="button" onClick={tutup} aria-label="Tutup dialog"
            className="flex size-10 shrink-0 cursor-pointer items-center justify-center rounded-full border-[1.5px] border-line bg-white text-[15px] font-bold text-muted hover:bg-mist">
            ✕
          </button>
        </div>
        <div className="mt-4">{children}</div>
      </div>
    </div>
  );
}
