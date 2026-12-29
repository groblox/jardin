// Which page, bed and season are open, kept in step with the address (#/water?bed=…): a notification or a
// bookmark opens right there, and the address follows as you move around.
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import type { SetupStepId } from '../../core/model/types.ts';
import { buildHash, parseHash, tabUsesBed, tabUsesSeason, type LinkTarget } from '../../core/model/links.ts';
import { loadTab, saveTab } from '../prefs.ts';

export type Tab = LinkTarget['tab'];

export function useNavigation(ready: boolean, hasBed: (id: string) => boolean) {
  const [tab, setTabState] = useState<Tab>(loadTab);
  const [selectedBedId, setSelectedBedId] = useState<string | null>(null);
  const [urlSeason, setUrlSeasonState] = useState<number | null>(null);
  const [pendingSiteStep, setPendingSiteStep] = useState<SetupStepId | null>(null);
  const [pendingBrush, setPendingBrush] = useState<string | null>(null);
  const [pendingPlanting, setPendingPlanting] = useState<{ bedId: string; plantingId: string } | null>(null);
  const [linkReady, setLinkReady] = useState(false);
  const urlSeasonRef = useRef<number | null>(null);
  const hasBedRef = useRef(hasBed);
  hasBedRef.current = hasBed;

  // Pages stay mounted between visits (App.tsx), so each also gets back its own scroll position.
  const tabRef = useRef(tab);
  tabRef.current = tab;
  const scrolled = useRef<Partial<Record<Tab, number>>>({});
  useLayoutEffect(() => {
    window.scrollTo(0, scrolled.current[tab] ?? 0);
  }, [tab]);

  const actions = useMemo(() => {
    /** Choosing the page you are already on goes back to its top. */
    const setTab = (t: Tab) => {
      if (t === tabRef.current) window.scrollTo(0, 0);
      else scrolled.current[tabRef.current] = window.scrollY;
      setTabState(t);
      saveTab(t);
    };
    const setUrlSeason = (year: number | null) => {
      urlSeasonRef.current = year;
      setUrlSeasonState(year);
    };
    return {
      setTab,
      setUrlSeason,
      setSelectedBedId,
      setPendingBrush,
      setPendingPlanting,
      clearPendingSiteStep: () => setPendingSiteStep(null),
      /** Open Site & sun at a particular setup step. */
      openSiteStep(step: SetupStepId) {
        setPendingSiteStep(step);
        setTab('site');
      },
      /** Open Beds with this crop picked, ready to plant. */
      openBedsWithPlant(plantId: string, season?: number) {
        if (season != null) setUrlSeason(season);
        setPendingBrush(plantId);
        setTab('beds');
      },
      /** Open Beds with this planting selected and the date on the day it goes in. */
      openBedsAtPlanting(bedId: string, plantingId: string, season: number) {
        setSelectedBedId(bedId);
        setUrlSeason(season);
        setPendingPlanting({ bedId, plantingId });
        setTab('beds');
      },
    };
  }, []);

  const follow = useCallback(() => {
    const target = parseHash(window.location.hash);
    if (!target) return;
    actions.setTab(target.tab);
    if (target.bed && hasBedRef.current(target.bed)) setSelectedBedId(target.bed);
    // A link that names no season leaves the season alone: clearing it here would erase the one the open
    // page has just reported.
    if (target.season != null) actions.setUrlSeason(target.season);
  }, [actions]);
  useEffect(() => {
    if (!ready) return;
    follow();
    setLinkReady(true);
    window.addEventListener('hashchange', follow); // a link opened in a tab that is already running
    return () => window.removeEventListener('hashchange', follow);
  }, [ready, follow]);
  useEffect(() => {
    if (!linkReady) return;
    const hash = buildHash({ tab, bed: tabUsesBed(tab) ? (selectedBedId ?? undefined) : undefined, season: tabUsesSeason(tab) ? (urlSeason ?? undefined) : undefined });
    if (window.location.hash !== hash) window.history.replaceState(null, '', window.location.pathname + window.location.search + hash);
  }, [linkReady, tab, selectedBedId, urlSeason]);

  return useMemo(
    () => ({
      tab, selectedBedId, ...actions,
      /** The season Beds and Plan are showing (null = their own default). */
      urlSeason,
      /** The same, readable at once from an effect: a hidden page's effects run again with values from before it was hidden. */
      urlSeasonRef: urlSeasonRef as { readonly current: number | null },
      /** Asked for from another page, and waiting for the page concerned to act on it. */
      pendingSiteStep, pendingBrush, pendingPlanting,
    }),
    [tab, selectedBedId, actions, urlSeason, pendingSiteStep, pendingBrush, pendingPlanting],
  );
}
