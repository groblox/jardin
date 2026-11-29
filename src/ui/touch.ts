// Touch-screen awareness for instructions and hit sizes.

const mq = (q: string) => typeof window !== 'undefined' && !!window.matchMedia?.(q).matches;

/** Primary input is a finger (phones, tablets). */
export const isTouch = mq('(pointer: coarse)');
/** "Click"/"click" on a mouse, "Tap"/"tap" on a touch screen. */
export const Click = isTouch ? 'Tap' : 'Click';
export const click = isTouch ? 'tap' : 'click';
/** Phone-width layout (matches the 900 px breakpoint in styles.css). */
export const isNarrow = () => mq('(max-width: 900px)');
