// Shade inside one bed, against its own sunniest square. A bed lit evenly shows plain soil.
import { useMemo, useState } from 'react';
import type { BedEditor } from './useBedEditor.ts';

export type BedShade = ReturnType<typeof useBedShade>;

export function useBedShade({ bed, sunAt }: BedEditor) {
  const [wanted, setWanted] = useState(true);
  const grid = useMemo(() => {
    const w = Math.round(bed.widthFt);
    return sunAt ? Array.from({ length: w * Math.round(bed.lengthFt) }, (_, i) => sunAt(i % w, Math.floor(i / w))) : [];
  }, [bed, sunAt]);
  const most = grid.length ? Math.max(...grid) : 0;
  const varies = grid.length > 0 && most - Math.min(...grid) >= 1;
  return {
    varies,
    wanted,
    setWanted,
    shown: wanted && varies,
    /** The average hours of sun over some squares, and how far short of the sunniest that is. */
    over(squares: number[]): { hours?: number; deficit: number } {
      const suns = squares.map((i) => grid[i]).filter((v) => v != null);
      if (!suns.length) return { deficit: 0 };
      const hours = suns.reduce((a, b) => a + b, 0) / suns.length;
      return { hours, deficit: most - hours };
    },
  };
}
