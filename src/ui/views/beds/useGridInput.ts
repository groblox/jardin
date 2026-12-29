// Fingers, mice and keyboards on the bed grid. A mouse or pen paints across squares while its button is
// held; a finger keeps one tap to one square, so it can still scroll the page. Pressing and holding a
// planted square (or right-clicking it) opens its menu.
import { useEffect, useRef, type KeyboardEvent, type MouseEvent, type PointerEvent as ReactPointerEvent } from 'react';
import type { Square } from '../../../core/planning/place.ts';
import { newStroke, type BedEditor } from './useBedEditor.ts';

/** How long a press on a planted square takes to open its menu. */
const HOLD_MS = 480;
/** A press that moves further than this is a scroll or a drag, not a hold. */
const HOLD_SLOP_PX = 8;

const tileUnder = (el: Element | null) => el?.closest<HTMLElement>('.sq[data-c]') ?? null;
const extent = (el: HTMLElement) => ({
  col: Number(el.dataset.c), row: Number(el.dataset.r), cols: Number(el.dataset.cw ?? 1), rows: Number(el.dataset.rh ?? 1),
});
/** The square of a tile under a screen point (a big crop's tile covers several). */
function squareIn(el: HTMLElement, x: number, y: number): Square {
  const { col, row, cols, rows } = extent(el);
  const b = el.getBoundingClientRect();
  const part = (v: number, lo: number, len: number, n: number) => Math.min(n - 1, Math.max(0, Math.floor(((v - lo) / len) * n)));
  return { col: col + part(x, b.left, b.width, cols), row: row + part(y, b.top, b.height, rows) };
}
const squareAt = (x: number, y: number) => {
  const el = tileUnder(document.elementFromPoint(x, y));
  return el && squareIn(el, x, y);
};

/** Run handlers until the pointer lifts. */
function followPointer(move: (e: PointerEvent) => void, up: () => void): () => void {
  const stop = () => {
    window.removeEventListener('pointermove', move);
    window.removeEventListener('pointerup', end);
    window.removeEventListener('pointercancel', end);
  };
  const end = () => {
    stop();
    up();
  };
  window.addEventListener('pointermove', move);
  window.addEventListener('pointerup', end);
  window.addEventListener('pointercancel', end);
  return stop;
}

export function useGridInput(ed: BedEditor) {
  const { bed, brush, moving, menu } = ed;
  const cancelHold = useRef<(() => void) | null>(null);
  /** The click that ends a press-and-hold or a stroke has already been dealt with. */
  const spent = useRef(false);
  useEffect(() => () => cancelHold.current?.(), []);

  const openMenu = (at: Square, plantingId: string, el: HTMLElement) => {
    const { left, top, right, bottom } = el.getBoundingClientRect();
    ed.setMenu({ ...at, plantingId, el, rect: { left, top, right, bottom } });
  };
  const startHold = (e: ReactPointerEvent) => {
    const el = tileUnder(e.target as Element);
    const at = el && squareIn(el, e.clientX, e.clientY);
    const id = at && ed.plantingAt(at);
    if (!el || !at || !id) return;
    const from = { x: e.clientX, y: e.clientY };
    el.classList.add('holding');
    const cancel = () => {
      window.clearTimeout(timer);
      el.classList.remove('holding');
      stop();
      cancelHold.current = null;
    };
    const stop = followPointer((ev) => {
      if (Math.hypot(ev.clientX - from.x, ev.clientY - from.y) > HOLD_SLOP_PX) cancel();
    }, () => cancel());
    const timer = window.setTimeout(() => {
      cancel();
      spent.current = true;
      navigator.vibrate?.(10);
      openMenu(at, id, el);
    }, HOLD_MS);
    cancelHold.current = cancel;
  };
  const startStroke = (at: Square) => {
    const stroke = newStroke();
    spent.current = true;
    ed.paint(at, stroke, false);
    followPointer((ev) => {
      const over = squareAt(ev.clientX, ev.clientY);
      if (over) ed.paint(over, stroke, true);
    }, () => ed.finish(stroke));
  };

  return {
    /** A square is pressed: move there, plant there, or open it. */
    press: (at: Square, viaKeyboard: boolean) => {
      if (!viaKeyboard && spent.current) {
        spent.current = false;
        return;
      }
      if (moving) return ed.moveTo(at);
      if (!brush) return ed.openSquare(at);
      const stroke = newStroke();
      ed.paint(at, stroke, false);
      ed.finish(stroke);
    },
    squareIn,
    handlers: {
      onPointerDown: (e: ReactPointerEvent) => {
        spent.current = false;
        cancelHold.current?.();
        const touch = e.pointerType === 'touch';
        // A held mouse button paints with a brush, so with one picked, right-click opens the menu instead.
        if (e.button === 0 && !moving && (!brush || touch)) startHold(e);
        if (!brush || touch || e.button > 0) return;
        const at = squareAt(e.clientX, e.clientY);
        if (!at) return;
        e.preventDefault();
        startStroke(at);
      },
      // Right-click, a long press the browser reports itself (Android), or the menu key / Shift+F10.
      onContextMenu: (e: MouseEvent) => {
        const el = tileUnder(e.target as Element);
        if (!el) return;
        const at = e.clientX || e.clientY ? squareIn(el, e.clientX, e.clientY) : { col: extent(el).col, row: extent(el).row };
        const id = ed.plantingAt(at);
        if (!id) return;
        e.preventDefault();
        cancelHold.current?.();
        if (menu?.plantingId === id && menu.col === at.col && menu.row === at.row) return;
        openMenu(at, id, el);
      },
      /** Arrow keys, Home and End move between squares. */
      onKeyDown: (e: KeyboardEvent<HTMLElement>) => {
        const el = tileUnder(e.target as Element);
        if (!el) return;
        const from = extent(el);
        const right = Math.round(bed.widthFt) - 1;
        const bottom = Math.round(bed.lengthFt) - 1;
        const to = {
          ArrowRight: { col: Math.min(right, from.col + from.cols), row: from.row },
          ArrowLeft: { col: Math.max(0, from.col - 1), row: from.row },
          ArrowDown: { col: from.col, row: Math.min(bottom, from.row + from.rows) },
          ArrowUp: { col: from.col, row: Math.max(0, from.row - 1) },
          Home: { col: 0, row: e.ctrlKey ? 0 : from.row },
          End: { col: right, row: e.ctrlKey ? bottom : from.row },
        }[e.key];
        if (!to) return;
        e.preventDefault();
        for (const sq of e.currentTarget.querySelectorAll<HTMLElement>('.sq[data-c]')) {
          const x = extent(sq);
          if (to.col >= x.col && to.col < x.col + x.cols && to.row >= x.row && to.row < x.row + x.rows) return sq.focus();
        }
      },
    },
  };
}
