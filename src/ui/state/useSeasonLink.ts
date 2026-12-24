import { useEffect, useRef } from 'react';
import { useGarden } from './garden.tsx';

/**
 * Keeps a view's season and the season in the page address in step, both ways: the view reports the
 * season it shows, and a season set from outside (a link, another page, "open this planting") moves it.
 *
 * Views stay mounted while hidden and run their effects again when shown. If the address changed in the
 * meantime, a plain "report mine" + "follow theirs" pair of effects fires together and the two then
 * chase each other for ever (Beds → Plan → another season → Beds crashed the Beds page). So the view
 * remembers the address value it last agreed with: it only reports while that still stands, and only
 * follows a value it has not seen. The address is read through a ref because those re-run effects may
 * still hold the value from before the view was hidden.
 */
export function useSeasonLink(season: number, follow: (year: number) => void): void {
  const { urlSeason, urlSeasonRef, setUrlSeason } = useGarden();
  const seen = useRef(urlSeasonRef.current);
  // Report (declared first: on a return it must leave an outside change for the next effect to accept).
  useEffect(() => {
    const now = urlSeasonRef.current;
    if (now != null && seen.current !== now) return; // an outside season is waiting to be followed
    seen.current = season;
    setUrlSeason(season);
  }, [season]); // eslint-disable-line react-hooks/exhaustive-deps
  // Follow.
  useEffect(() => {
    const now = urlSeasonRef.current;
    if (now === seen.current) return;
    if (now == null) {
      // The address lost its season (nothing asked for one): say what is showing.
      seen.current = season;
      setUrlSeason(season);
      return;
    }
    seen.current = now;
    if (now !== season) follow(now);
  }, [urlSeason]); // eslint-disable-line react-hooks/exhaustive-deps
}
