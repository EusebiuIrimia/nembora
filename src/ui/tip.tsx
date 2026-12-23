import { useEffect, useRef, useState } from 'preact/hooks';
import type { ComponentChildren } from 'preact';
import type { Bag } from '../game/types';
import { Cost } from './icons';

export interface TipInfo { title: string; text?: string; cost?: Partial<Bag>; note?: string }
interface Shown extends TipInfo { x: number; y: number; below: boolean }
let show: (t: Shown | null) => void = () => {};
export const hideTip = () => show(null);
export const showTipAt = (x: number, y: number, t: TipInfo) => show({ ...t, x, y, below: y < 190 });

/** Il riquadro unico delle spiegazioni, montato una volta sola. */
export function TipLayer() {
  const [t, set] = useState<Shown | null>(null);
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => { show = set; return () => { show = () => {}; }; }, []);
  useEffect(() => {
    if (!t || !box.current) return;
    // Resta dentro lo schermo anche vicino ai bordi.
    const w = box.current.offsetWidth / 2 + 8;
    box.current.style.left = Math.max(w, Math.min(innerWidth - w, t.x)) + 'px';
  }, [t]);
  if (!t) return null;
  return (
    <div ref={box} class={'spiega' + (t.below ? ' sotto' : '')} role="tooltip" style={{ left: t.x + 'px', top: t.y + 'px' }}>
      <b>{t.title}</b>{t.cost && <span class="prezzo">Costa <Cost c={t.cost} size={18} /></span>}
      {t.text && <p>{t.text}</p>}{t.note && <p class="serve">{t.note}</p>}
    </div>
  );
}

/** Spiega un comando: al passaggio del mouse, da tastiera, tenendo premuto o toccandolo quando è spento. */
export function Tip({ children, class: cls = '', ...info }: TipInfo & { children: ComponentChildren; class?: string }) {
  const el = useRef<HTMLSpanElement>(null), timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined), long = useRef(false);
  const open = () => {
    if (!el.current) return;
    const r = el.current.getBoundingClientRect(), below = r.top < 190;
    show({ ...info, x: r.left + r.width / 2, y: below ? r.bottom + 8 : r.top - 8, below });
  };
  const later = (ms: number, f = open) => { clearTimeout(timer.current); timer.current = setTimeout(f, ms); };
  const close = () => { clearTimeout(timer.current); hideTip(); };
  useEffect(() => close, []);
  return (
    <span ref={el} class={'con-spiega ' + cls}
      onPointerEnter={(e) => e.pointerType === 'mouse' && later(250)} onPointerLeave={(e) => { if (e.pointerType === 'mouse') close(); else clearTimeout(timer.current); }}
      onPointerDown={(e) => { long.current = false; if (e.pointerType === 'mouse') close(); else later(450, () => { long.current = true; open(); later(3500, hideTip); }); }}
      onPointerUp={(e) => { if (e.pointerType !== 'mouse' && !long.current) clearTimeout(timer.current); }}
      onContextMenu={(e) => { if (long.current) e.preventDefault(); }}
      onClickCapture={(e) => { if (long.current) { long.current = false; e.stopPropagation(); e.preventDefault(); } }}
      onClick={(e) => { if (el.current?.querySelector('button:disabled') && !(e.target as Element).closest('button')) { open(); later(3500, hideTip); } }}
      onFocusCapture={(e) => (e.target as Element).matches(':focus-visible') && open()} onBlurCapture={close}>
      {children}
    </span>
  );
}
