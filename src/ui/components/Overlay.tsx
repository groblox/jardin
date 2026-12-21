import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { Icon } from './Icon.tsx';

/**
 * Shared accessible bottom sheet (mobile <= 900px) / centered modal sheet (desktop).
 * Supports Escape to close, backdrop click, drag handle bar, smooth scroll, and safe-area padding.
 */
export function BottomSheet({
  open,
  onClose,
  title,
  subtitle,
  footer,
  className = '',
  children,
}: {
  open: boolean;
  onClose: () => void;
  title: ReactNode;
  subtitle?: ReactNode;
  footer?: ReactNode;
  className?: string;
  children: ReactNode;
}) {
  const panelRef = useRef<HTMLDivElement>(null);

  // A modal sheet takes the keyboard focus while open and gives it back to what opened it.
  useEffect(() => {
    if (!open) return;
    const opener = document.activeElement as HTMLElement | null;
    const panel = panelRef.current;
    if (panel && !panel.contains(document.activeElement)) panel.focus({ preventScroll: true });
    return () => {
      // Only if focus is still in the sheet (or nowhere): a pick that moved it elsewhere keeps it there.
      const now = document.activeElement;
      if (opener?.isConnected && (!now || now === document.body || panel?.contains(now))) opener.focus({ preventScroll: true });
    };
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        onClose();
      }
      // Tab stays inside the sheet.
      if (e.key !== 'Tab' || !panelRef.current) return;
      const items = [...panelRef.current.querySelectorAll<HTMLElement>('button, [href], input, select, textarea, summary, [tabindex]')]
        .filter((el) => el.tabIndex >= 0 && !(el as HTMLButtonElement).disabled && (el.checkVisibility?.() ?? el.offsetParent !== null));
      if (!items.length) return;
      const first = items[0];
      const last = items[items.length - 1];
      const at = document.activeElement;
      const outside = !panelRef.current.contains(at) || at === panelRef.current;
      if (e.shiftKey ? at === first || outside : at === last || !panelRef.current.contains(at)) {
        e.preventDefault();
        (e.shiftKey ? last : first).focus();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener('keydown', onKey);
    };
  }, [open, onClose]);

  if (!open) return null;

  return (
    <div className="bs-overlay" role="presentation" onClick={onClose}>
      <div
        ref={panelRef}
        className={`bs-panel ${className}`}
        role="dialog"
        aria-modal="true"
        aria-label={typeof title === 'string' ? title : 'Panel'}
        tabIndex={-1}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="bs-handle" aria-hidden="true" />
        <header className="bs-head">
          <div className="bs-titles">
            <h2 className="bs-title">{title}</h2>
            {subtitle && <div className="bs-sub muted small">{subtitle}</div>}
          </div>
          <button type="button" className="icon-btn bs-close" onClick={onClose} aria-label="Close">
            <Icon name="close" size={18} />
          </button>
        </header>
        <div className="bs-body">{children}</div>
        {footer && <footer className="bs-foot">{footer}</footer>}
      </div>
    </div>
  );
}

export type ActionMenuEntry =
  | { kind?: 'item'; id: string; label: string; onSelect: () => void; danger?: boolean; disabled?: boolean; title?: string }
  | { kind: 'chips'; id: string; label: string; choices: { id: string; label: string; onSelect: () => void }[] }
  | { kind: 'divider'; id: string };

/**
 * Compact `•••` overflow menu with viewport-clamped fixed positioning.
 * Closes on Escape, outside click, scroll, resize, or item selection.
 */
export function ActionMenu({
  label,
  items,
  className = '',
}: {
  label: string;
  items: ActionMenuEntry[];
  className?: string;
}) {
  const [open, setOpen] = useState(false);
  const wrapRef = useRef<HTMLSpanElement>(null);
  const btnRef = useRef<HTMLButtonElement>(null);
  const popRef = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState<{ left: number; top: number; maxHeight: number } | null>(null);

  useLayoutEffect(() => {
    if (!open || !btnRef.current || !popRef.current) return;
    const b = btnRef.current.getBoundingClientRect();
    const p = popRef.current.getBoundingClientRect();
    const vw = document.documentElement.clientWidth;
    const vh = window.innerHeight;
    const left = Math.max(8, Math.min(b.right - p.width, vw - p.width - 8));
    const below = vh - (b.bottom + 6) - 8;
    const above = b.top - 6 - 8;
    if (p.height <= below || below >= above) {
      const top = b.bottom + 6;
      setPos({ left, top, maxHeight: Math.max(160, vh - top - 8) });
    } else {
      const top = Math.max(8, b.top - p.height - 6);
      setPos({ left, top, maxHeight: Math.max(160, b.top - top - 6) });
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
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        setOpen(false);
        btnRef.current?.focus();
        return;
      }
      if (e.key === 'Tab') {
        setOpen(false);
        btnRef.current?.focus();
        return;
      }
      if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp' && e.key !== 'Home' && e.key !== 'End') return;
      const items = [...(popRef.current?.querySelectorAll<HTMLButtonElement>('[role="menuitem"]:not(:disabled)') ?? [])];
      if (!items.length) return;
      e.preventDefault();
      const i = items.indexOf(document.activeElement as HTMLButtonElement);
      const j = e.key === 'Home' ? 0 : e.key === 'End' || (e.key === 'ArrowUp' && i < 0) ? items.length - 1 : (i + (e.key === 'ArrowDown' ? 1 : -1) + items.length) % items.length;
      items[j].focus();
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

  // Once placed (a hidden element can't take focus), start on the first action.
  const placed = !!pos;
  useEffect(() => {
    if (placed) popRef.current?.querySelector<HTMLElement>('[role="menuitem"]:not(:disabled)')?.focus({ preventScroll: true });
  }, [placed]);

  if (!items.length) return null;

  return (
    <span ref={wrapRef} className={`am-wrap ${className}`}>
      <button
        ref={btnRef}
        type="button"
        className={`icon-btn am-trigger ${open ? 'active' : ''}`}
        aria-label={label}
        aria-haspopup="menu"
        aria-expanded={open}
        title={label}
        onClick={(e) => {
          e.stopPropagation();
          setOpen((o) => !o);
        }}
      >
        <Icon name="ellipsis" size={18} />
      </button>
      {open && (
        <div
          ref={popRef}
          className="am-pop"
          role="menu"
          aria-label={label}
          style={pos ? { left: pos.left, top: pos.top, maxHeight: pos.maxHeight } : { left: 0, top: 0, visibility: 'hidden' }}
          onClick={(e) => e.stopPropagation()}
        >
          {items.map((entry) => {
            if (entry.kind === 'divider') return <div key={entry.id} className="am-div" role="separator" />;
            if (entry.kind === 'chips') {
              return (
                <div key={entry.id} className="am-chips-group" role="group" aria-label={entry.label}>
                  <span className="am-group-label muted small">{entry.label}</span>
                  <div className="am-chips">
                    {entry.choices.map((c) => (
                      <button
                        key={c.id}
                        type="button"
                        role="menuitem"
                        className="chip small"
                        onClick={() => {
                          setOpen(false);
                          c.onSelect();
                        }}
                      >
                        {c.label}
                      </button>
                    ))}
                  </div>
                </div>
              );
            }
            return (
              <button
                key={entry.id}
                type="button"
                role="menuitem"
                className={`am-item ${entry.danger ? 'danger' : ''}`}
                disabled={entry.disabled}
                title={entry.title}
                onClick={() => {
                  setOpen(false);
                  entry.onSelect();
                }}
              >
                {entry.label}
              </button>
            );
          })}
        </div>
      )}
    </span>
  );
}
