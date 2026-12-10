import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { ARTBOARD, type DrillOption } from '../lib/drills';
import { asset } from '../config';

/** The signature element: an eye-chart stack of Optician Sans rows with "20/xx" line numbers. */
export function ChartStack({
  rows,
  align = 'center',
  focusIn = false,
  label,
}: {
  rows: { text: string; row: 1 | 2 | 3 | 4 | 5 | 6; n?: string }[];
  align?: 'center' | 'left';
  focusIn?: boolean;
  label?: string;
}) {
  return (
    <div className={`chart chart--${align}`} role={label ? 'heading' : undefined} aria-level={label ? 1 : undefined} aria-label={label}>
      {rows.map((r, i) => (
        <div className="chart__line" key={i} aria-hidden={label ? true : undefined}>
          <span className={`chart__row chart__row--${r.row}${focusIn ? ' st-focus-in' : ''}`} style={focusIn ? { animationDelay: `${i * 0.08}s` } : undefined}>
            {r.text}
          </span>
          {r.n ? <span className="chart__n">{r.n}</span> : <span className="chart__n" />}
        </div>
      ))}
    </div>
  );
}

export function Lenses({ size = 22 }: { size?: number }) {
  return (
    <span className="lenses" aria-hidden="true" style={{ ['--d' as string]: `${size}px` }}>
      <span className="lens lens--one" />
      <span className="lens lens--two" />
    </span>
  );
}

const FAMILY: Record<string, string> = {
  text: '"Instrument Sans", system-ui, sans-serif',
  serif: '"Instrument Serif", Georgia, serif',
  chart: '"Optician Sans", system-ui, sans-serif',
};

/** Draws one drill option: absolutely positioned elements on a 400x500 artboard, scaled to fit. */
export function Artboard({ option, label }: { option: DrillOption; label: string }) {
  const wrap = useRef<HTMLDivElement>(null);
  const [scale, setScale] = useState(0);
  useLayoutEffect(() => {
    const el = wrap.current;
    if (!el) return;
    const ro = new ResizeObserver(([e]) => setScale(e.contentRect.width / ARTBOARD.w));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  return (
    <div className="artboard" ref={wrap} role="img" aria-label={label}>
      <div className="artboard__inner" style={{ width: ARTBOARD.w, height: ARTBOARD.h, background: option.bg, transform: `scale(${scale})`, visibility: scale ? 'visible' : 'hidden' }}>
        {option.els.map((e, i) => {
          if (e.t === 'rect') {
            return <div key={i} className="artboard__el" style={{ left: e.x, top: e.y, width: e.w, height: e.h, background: e.fill, borderRadius: e.r ?? 0 }} />;
          }
          if (e.t === 'img') {
            return (
              <div
                key={i}
                className="artboard__el"
                style={{
                  left: e.x,
                  top: e.y,
                  width: e.w,
                  height: e.h,
                  backgroundImage: `url(${asset(e.src)})`,
                  backgroundSize: `auto ${(e.zoom ?? 1) * 100}%`,
                  backgroundPosition: `${e.posX}% ${e.posY}%`,
                  backgroundRepeat: 'no-repeat',
                }}
              />
            );
          }
          return (
            <div
              key={i}
              className="artboard__el artboard__text"
              style={{
                left: e.x,
                top: e.y,
                width: e.w,
                fontFamily: FAMILY[e.family],
                fontSize: e.size,
                lineHeight: `${e.lh}px`,
                fontWeight: e.weight,
                color: e.color,
                textAlign: e.align ?? 'left',
                fontStyle: e.italic ? 'italic' : 'normal',
                letterSpacing: `${e.tracking ?? 0}em`,
                textTransform: e.family === 'chart' ? 'uppercase' : 'none',
              }}
            >
              {e.text}
            </div>
          );
        })}
      </div>
    </div>
  );
}

/** A bottom sheet. Slides up as feedback to the user's own action. */
export function Sheet({ open, onClose, labelledBy, children }: { open: boolean; onClose?: () => void; labelledBy: string; children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const prev = document.activeElement as HTMLElement | null;
    // Focus the marked control, or else the sheet itself (not the first field, which would jump its text).
    const target = ref.current?.querySelector<HTMLElement>('[data-autofocus]') ?? ref.current;
    target?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && onClose) onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('keydown', onKey);
      prev?.focus?.();
    };
  }, [open, onClose]);
  if (!open) return null;
  return (
    <div className="sheet-layer">
      <div className="sheet-scrim" onClick={onClose} />
      <div className="sheet" role="dialog" aria-modal="true" aria-labelledby={labelledBy} ref={ref} tabIndex={-1}>
        {children}
      </div>
    </div>
  );
}

export function Spinner({ label }: { label: string }) {
  return (
    <span className="spinner" role="status">
      <Lenses size={14} />
      <span>{label}</span>
    </span>
  );
}

/** Empty, offline and error states: the two-lens mark, a title, one helpful sentence and one action. */
export function EmptyState({ title, text, action }: { title: string; text: string; action?: ReactNode }) {
  return (
    <div className="empty-state">
      <Lenses size={56} />
      <h2 className="title">{title}</h2>
      <p>{text}</p>
      {action}
    </div>
  );
}
