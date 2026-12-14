import { useEffect, useRef, useState, type ReactNode } from 'react';

export function Field({ label, children, hint }: { label: string; children: ReactNode; hint?: ReactNode }) {
  return (
    <label className="field">
      <span className="field-label">{label}</span>
      {children}
      {hint && <span className="field-hint">{hint}</span>}
    </label>
  );
}

/** The number a NumberInput commits for `text`: clamped to [min, max]; null when it isn't a number. */
export function clampedNumber(text: string, min?: number, max?: number): number | null {
  const v = parseFloat(text);
  if (!Number.isFinite(v)) return null;
  return Math.min(max ?? Infinity, Math.max(min ?? -Infinity, v));
}

/**
 * Numeric input. What you type is committed, clamped to min/max, on blur or Enter (and when the
 * spinner arrows are used) — never keystroke by keystroke, so typing "12" doesn't pass through "1",
 * and a flow of 0 or a pH of 40 can't be entered. Text that isn't a number puts the old value back.
 */
export function NumberInput({ value, onChange, onClear, placeholder, step = 1, min, max, suffix, label }: {
  value: number; onChange: (v: number) => void; step?: number; min?: number; max?: number; suffix?: string; label?: string;
  /** Allows the field to be emptied (back to a default, shown as `placeholder`). Without it the old value returns. */
  onClear?: () => void; placeholder?: string;
}) {
  const shown = Number.isFinite(value) ? String(+value.toFixed(4)) : '';
  const [text, setText] = useState(shown);
  const focused = useRef(false);
  useEffect(() => {
    if (!focused.current) setText(shown);
  }, [shown]);
  const commit = (t: string) => {
    if (onClear && !t.trim()) {
      if (shown) onClear();
      return setText('');
    }
    const c = clampedNumber(t, min, max);
    if (c == null) return setText(shown);
    if (c !== value) onChange(c);
    setText(String(+c.toFixed(4)));
  };
  return (
    <span className="num-input">
      <input
        type="number" inputMode="decimal" value={text} placeholder={placeholder} step={step} min={min} max={max} aria-label={label}
        onFocus={() => (focused.current = true)}
        onBlur={(e) => {
          focused.current = false;
          // A half-typed number reads as empty; that is a mistake to undo, not a request to clear.
          if (e.target.validity.badInput) setText(shown);
          else commit(text);
        }}
        onKeyDown={(e) => { if (e.key === 'Enter') (e.target as HTMLInputElement).blur(); }}
        onChange={(e) => {
          setText(e.target.value);
          // A spinner click or arrow key (an input event with no inputType; typing always has one) steps
          // to a valid value: apply it straight away, so turning a map or a photo still previews live.
          if (!(e.nativeEvent as InputEvent).inputType) commit(e.target.value);
        }}
      />
      {suffix && <span className="suffix">{suffix}</span>}
    </span>
  );
}

export function Status({ tone, quiet, children }: { tone: 'good' | 'warning' | 'serious' | 'critical' | 'info'; quiet?: boolean; children: ReactNode }) {
  // Suppress noisy decorative green check circles on default healthy states; keep colored icons for actionable / non-default states.
  const hideIcon = quiet ?? tone === 'good';
  const icon = { good: '✓', warning: '!', serious: '!', critical: '✕', info: 'i' }[tone];
  return (
    <span className={`status status-${tone}${hideIcon ? ' status-quiet' : ''}`}>
      {!hideIcon && <span className="status-icon" aria-hidden="true">{icon}</span>}
      {children}
    </span>
  );
}
