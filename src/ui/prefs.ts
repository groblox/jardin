// Small per-browser conveniences. Nothing here is garden data: if storage is blocked the page just
// starts from its defaults each time.
import { LINK_TABS, type LinkTab } from '../core/model/links.ts';

const TAB = 'jardin.tab';
const LAST_KIND = 'jardin.lastLogKind';
const PLAN_SECTIONS = 'jardin.planSections';

/** Any small choice, kept as JSON under `jardin.<name>`. */
export function loadPref<T>(name: string, fallback: T): T {
  try {
    const text = localStorage.getItem(`jardin.${name}`);
    return text == null ? fallback : (JSON.parse(text) as T);
  } catch {
    return fallback;
  }
}

export function savePref(name: string, value: unknown): void {
  try {
    localStorage.setItem(`jardin.${name}`, JSON.stringify(value));
  } catch {
    /* storage unavailable */
  }
}

/** The page that was open last. */
export function loadTab(): LinkTab {
  try {
    const t = localStorage.getItem(TAB);
    // The simulator now lives inside Plan.
    if (t === 'simulate') return 'plan';
    return LINK_TABS.find((x) => x === t) ?? 'today';
  } catch {
    return 'today';
  }
}

export function saveTab(tab: LinkTab): void {
  try {
    localStorage.setItem(TAB, tab);
  } catch {
    /* storage unavailable */
  }
}

/** The journal entry type used last, in the quick note or the Journal. */
export function loadLastKind(): string | null {
  try {
    return localStorage.getItem(LAST_KIND);
  } catch {
    return null;
  }
}

export function saveLastKind(kind: string): void {
  try {
    localStorage.setItem(LAST_KIND, kind);
  } catch {
    /* storage unavailable */
  }
}

/** Remembered open/closed state of collapsible cards on PlanView. */
export function loadPlanSections(): Record<string, boolean> {
  try {
    const raw = localStorage.getItem(PLAN_SECTIONS);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

export function savePlanSection(id: string, open: boolean): void {
  try {
    const cur = loadPlanSections();
    cur[id] = open;
    localStorage.setItem(PLAN_SECTIONS, JSON.stringify(cur));
  } catch {
    /* storage unavailable */
  }
}

export type ThemeChoice = 'system' | 'light' | 'dark';
const THEME = 'jardin.theme';

/** Light, dark, or follow the device (the default). */
export function loadTheme(): ThemeChoice {
  try {
    const v = localStorage.getItem(THEME);
    return v === 'light' || v === 'dark' ? v : 'system';
  } catch {
    return 'system';
  }
}

/** Sets data-theme on <html>, which styles.css (and canvas drawing, via useThemeVersion) follows. */
export function applyTheme(t: ThemeChoice): void {
  const el = document.documentElement;
  if (t === 'system') el.removeAttribute('data-theme');
  else el.setAttribute('data-theme', t);
  // The browser's bar (phones) takes the top bar's colour: each scheme's own, or the chosen one for both.
  const bar = { light: '#fcfcfb', dark: '#1a1a19' };
  document.querySelectorAll('meta[name="theme-color"]').forEach((m) => {
    const scheme = m.getAttribute('media')?.includes('dark') ? 'dark' : 'light';
    m.setAttribute('content', bar[t === 'system' ? scheme : t]);
  });
}

export function saveTheme(t: ThemeChoice): void {
  try {
    if (t === 'system') localStorage.removeItem(THEME);
    else localStorage.setItem(THEME, t);
  } catch {
    /* storage unavailable: the choice lasts until the page is reloaded */
  }
  applyTheme(t);
}
