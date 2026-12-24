// The shade at the date and time chosen in the sun controls.
import { useMemo } from 'react';
import { localInstant } from '../../../core/shared/util.ts';
import { chooseCellFt, instantShade } from '../../../core/sun/sunmap.ts';
import { useGarden } from '../../state/garden.tsx';
import type { SiteEditor } from './useSiteEditor.ts';

/** The chosen date and time, read as the garden's own local time. */
export function useMoment({ shadeDate, shadeMinutes }: Pick<SiteEditor, 'shadeDate' | 'shadeMinutes'>): Date {
  const { weather } = useGarden();
  return useMemo(() => localInstant(shadeDate, shadeMinutes, weather?.timezone), [shadeDate, shadeMinutes, weather?.timezone]);
}

/** `maxCells` sets how fine the picture is. */
export function useShadeNow(editor: Pick<SiteEditor, 'shadeDate' | 'shadeMinutes'>, on: boolean, maxCells = 6000) {
  const { shadeSite } = useGarden();
  const moment = useMoment(editor);
  return useMemo(() => {
    if (!on) return null;
    const cellFt = chooseCellFt(shadeSite, maxCells);
    return { ...instantShade(shadeSite, moment, cellFt), cellFt };
  }, [on, shadeSite, moment, maxCells]);
}
