import { useEffect, useLayoutEffect, useRef, useState, type MouseEvent, type ReactNode } from 'react';
import { Icon, type IconName } from './Icon.tsx';
import { loadPlanSections, savePlanSection } from '../prefs.ts';

/** Title row shared by every page: title + optional help popover on the left, page actions on the right. */
export function PageHeader({ title, sub, actions, lead, help }: { title: ReactNode; sub?: ReactNode; actions?: ReactNode; lead?: ReactNode; help?: ReactNode }) {
  return (
    <header className="page-head">
      <div className="page-head-row">
        <div className="page-title">
          {lead}
          <h1 className="page-h1">{title}</h1>
          {help}
        </div>
        {actions && <div className="page-actions">{actions}</div>}
      </div>
      {sub && <p className="page-sub">{sub}</p>}
    </header>
  );
}

/** What a page is for, and the one thing to do next, when it has nothing to show yet. */
export function EmptyState({ icon, title, children, actions }: { icon: IconName; title: ReactNode; children?: ReactNode; actions?: ReactNode }) {
  return (
    <section className="card empty-state">
      <span className="empty-icon"><Icon name={icon} size={28} /></span>
      <h2>{title}</h2>
      {children && <div className="empty-body">{children}</div>}
      {actions && <div className="empty-actions">{actions}</div>}
    </section>
  );
}

/** ‹ 2027 season › */
export function SeasonPicker({ year, onChange, label = 'season', max }: { year: number; onChange: (y: number) => void; label?: string; max?: number }) {
  return (
    <div className="season-picker" role="group" aria-label={`Choose ${label}`}>
      <button onClick={() => onChange(year - 1)} aria-label={`Previous ${label}`}><Icon name="left" size={16} /></button>
      <span className="tabular">{year} {label}</span>
      <button onClick={() => onChange(year + 1)} aria-label={`Next ${label}`} disabled={max != null && year >= max}><Icon name="right" size={16} /></button>
    </div>
  );
}

/** Temporarily open all collapsible plan sections and task months while printing. */
export function openAllForPrint(): () => void {
  const closed: HTMLDetailsElement[] = [];
  document.querySelectorAll<HTMLDetailsElement>('.plan-section, .task-month').forEach((d) => {
    if (!d.open) {
      d.dataset.printOpen = '1';
      d.open = true;
      closed.push(d);
    }
  });
  return () => {
    closed.forEach((d) => {
      delete d.dataset.printOpen;
      d.open = false;
    });
  };
}

/** Collapsible card on PlanView with a one-line summary and remembered open/closed state. */
export function PlanSection({
  id,
  title,
  summary,
  defaultOpen = false,
  forceOpen = false,
  className = '',
  children,
}: {
  id: string;
  title: ReactNode;
  summary?: ReactNode;
  defaultOpen?: boolean;
  forceOpen?: boolean;
  className?: string;
  children: ReactNode;
}) {
  const [open, setOpen] = useState<boolean>(() => {
    const saved = loadPlanSections();
    return id in saved ? !!saved[id] : defaultOpen;
  });
  useEffect(() => {
    if (forceOpen && !open) {
      setOpen(true);
      savePlanSection(id, true);
    }
  }, [forceOpen, open, id]);
  const toggle = (e: MouseEvent) => {
    e.preventDefault();
    const next = !open;
    setOpen(next);
    savePlanSection(id, next);
  };
  return (
    <details className={`hairline-disclosure plan-section ${className}`} open={open || forceOpen}>
      <summary className="plan-section-head" onClick={toggle}>
        <span className="plan-section-title">{title}</span>
        {summary && <span className="plan-section-sub muted small">{summary}</span>}
      </summary>
      <div className="plan-section-body">{children}</div>
    </details>
  );
}

/** Compact '?' button that opens a viewport-clamped help popover. */
export function HelpTip({ label, children }: { label: string; children: ReactNode }) {
  const [open, setOpen] = useState(false);
  const wrapRef = useRef<HTMLSpanElement>(null);
  const btnRef = useRef<HTMLButtonElement>(null);
  const popRef = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState<{ left: number; top?: number; bottom?: number; maxHeight: number } | null>(null);

  useLayoutEffect(() => {
    if (!open || !btnRef.current || !popRef.current) return;
    const b = btnRef.current.getBoundingClientRect();
    const p = popRef.current.getBoundingClientRect();
    const vw = document.documentElement.clientWidth;
    const vh = window.innerHeight;
    const left = Math.max(8, Math.min(b.right - p.width, vw - p.width - 8));
    const below = vh - (b.bottom + 6) - 8;
    const above = b.top - 6 - 8;
    // Content can grow after it opens (a growing guide inside), so a short popover only goes below when
    // there is some room to spare there; above the button it hangs from the bottom and grows upwards.
    if (below >= above || below >= Math.max(p.height, Math.min(320, above))) {
      setPos({ left, top: b.bottom + 6, maxHeight: Math.max(160, below) });
    } else {
      setPos({ left, bottom: vh - b.top + 6, maxHeight: Math.max(160, above) });
    }
  }, [open]);

  useEffect(() => {
    if (!open) {
      setPos(null);
      return;
    }
    const onDown = (e: PointerEvent) => {
      if (!wrapRef.current?.contains(e.target as Node)) setOpen(false);
    };
    // Escape closes only this popover: taken on the way down, before the page or a sheet acts on it.
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      e.stopPropagation();
      setOpen(false);
      btnRef.current?.focus();
    };
    const onScroll = (e: Event) => {
      if (!popRef.current?.contains(e.target as Node)) setOpen(false);
    };
    const onResize = () => setOpen(false);
    document.addEventListener('pointerdown', onDown, true);
    window.addEventListener('keydown', onKey, true);
    window.addEventListener('scroll', onScroll, true);
    window.addEventListener('resize', onResize);
    return () => {
      document.removeEventListener('pointerdown', onDown, true);
      window.removeEventListener('keydown', onKey, true);
      window.removeEventListener('scroll', onScroll, true);
      window.removeEventListener('resize', onResize);
    };
  }, [open]);

  return (
    <span ref={wrapRef} className="help-tip-wrap no-print">
      <button
        ref={btnRef}
        type="button"
        className={`help-tip-btn ${open ? 'active' : ''}`}
        aria-label={label}
        aria-expanded={open}
        title={label}
        onClick={() => setOpen((o) => !o)}
      >
        ?
      </button>
      {open && (
        <div
          ref={popRef}
          className="help-tip-pop small"
          role="dialog"
          aria-label={label}
          style={pos ? { left: pos.left, top: pos.top ?? 'auto', bottom: pos.bottom, maxHeight: pos.maxHeight } : { left: 0, top: 0, visibility: 'hidden' }}
        >
          {children}
        </div>
      )}
    </span>
  );
}
