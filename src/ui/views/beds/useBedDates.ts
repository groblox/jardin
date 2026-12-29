// The season and the day the bed grid shows.
import { useEffect, useRef, useState } from 'react';
import type { Bed, BedPlanting } from '../../../core/model/types.ts';
import { plantingInterval, seasonToShow } from '../../../core/planning/occupancy.ts';
import { seasonFor } from '../../../core/planning/schedule.ts';
import { addDays } from '../../../core/shared/util.ts';
import { useGarden } from '../../state/garden.tsx';
import { useSeasonLink } from '../../state/useSeasonLink.ts';

/** The grid's dates run from ten weeks before the last frost to six after the first. */
const LEAD_DAYS = 70;
const TAIL_DAYS = 45;

export type BedDates = ReturnType<typeof useBedDates>;

export function useBedDates(bed: Bed) {
  const { garden, urlSeason, todayDate: today } = useGarden();
  const { site } = garden;
  const range = (year: number) => {
    const { lastFrost, firstFrost } = seasonFor(site, year);
    return { lastFrost, firstFrost, start: addDays(lastFrost, -LEAD_DAYS), end: addDays(firstFrost, TAIL_DAYS) };
  };

  // Open each bed on the season that's in its ground now (fall crops in November), else the one being
  // planned — which is next year's as soon as that has a plan and this year's is empty.
  const seasonForBed = () => {
    const year = today.getFullYear();
    const { start, end } = range(year);
    const growing = bed.plantings.some((p) => p.season === year && p.plantedOn && !p.removedOn);
    return today >= start && today <= end && growing ? year : seasonToShow(site, today, bed.plantings, garden.beds.flatMap((b) => b.plantings));
  };
  const [season, setSeason] = useState(() => urlSeason ?? seasonForBed());
  // A season picked by hand (or named by a link) stays put while moving between beds (planning next year
  // bed by bed); until then each bed opens on its own.
  const picked = useRef(urlSeason != null);
  const pickSeason = (year: number) => {
    picked.current = true;
    setSeason(year);
  };
  useSeasonLink(season, pickSeason);
  useEffect(() => {
    if (!picked.current) setSeason(seasonForBed());
  }, [bed.id]); // eslint-disable-line react-hooks/exhaustive-deps

  const { lastFrost, firstFrost, start, end } = range(season);
  const clampDay = (d: Date) => (d < start ? start : d > end ? end : d);
  const openingDay = () => (today >= start && today <= end ? today : addDays(lastFrost, -56));
  const [view, setView] = useState<Date>(openingDay);
  // A new season starts at its opening day. Only an actual change: effects run again each time the
  // (kept-mounted) Beds page is shown, and the day you left it on should still be there.
  const shownSeason = useRef(season);
  const asked = useRef<{ season: number; day: Date } | null>(null);
  useEffect(() => {
    if (shownSeason.current === season) return;
    shownSeason.current = season;
    const want = asked.current;
    asked.current = null;
    setView(want?.season === season ? clampDay(want.day) : openingDay());
  }, [season]); // eslint-disable-line react-hooks/exhaustive-deps

  return {
    season,
    pickSeason,
    view,
    setView,
    /** Show a day, or the nearest one the season has. */
    showDay: (d: Date) => {
      const day = clampDay(d);
      setView(day);
      return day;
    },
    /** Show the season a planting belongs to, on the day it goes in. */
    showPlanting: (p: BedPlanting) => {
      const day = plantingInterval(p, site).start;
      asked.current = { season: p.season, day };
      pickSeason(p.season);
      if (p.season === season) setView(clampDay(day));
    },
    start, end, lastFrost, firstFrost,
  };
}
