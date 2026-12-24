import type { KeyboardEvent } from 'react';

/** Arrow keys, Home and End move along the buttons of a toolbar. */
export function moveFocus(e: KeyboardEvent<HTMLElement>) {
  const buttons = [...e.currentTarget.querySelectorAll('button')];
  const i = buttons.indexOf(document.activeElement as HTMLButtonElement);
  const to = { ArrowRight: i + 1, ArrowLeft: i - 1 + buttons.length, Home: 0, End: buttons.length - 1 }[e.key];
  if (i < 0 || to === undefined) return;
  e.preventDefault();
  buttons[to % buttons.length].focus();
}
