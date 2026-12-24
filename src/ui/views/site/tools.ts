import type { SetupStepId } from '../../../core/model/types.ts';
import { Click, click, isTouch } from '../../touch.ts';
import type { Tool } from './useSiteEditor.ts';

export const STEP_LABEL: Record<SetupStepId, string> = { yard: 'Your yard', trees: 'Trees', heights: 'Heights', sun: 'Sun', beds: 'Beds' };
/** What can be done on the flat map in each step. */
export const STEP_TOOLS: Record<SetupStepId, Tool[]> = {
  yard: ['select', 'lot', 'measure'],
  trees: ['select', 'building', 'tree', 'fence', 'measure'],
  heights: ['select', 'measure'],
  sun: ['select', 'measure'],
  beds: ['select', 'bed', 'measure'],
};
export const TOOL_INFO: Record<Tool, { label: string; icon: string; hint: string }> = {
  select: { label: 'Select', icon: '↖', hint: '' },
  lot: { label: 'Trace lot', icon: '⬠', hint: `${Click} each corner of your property · ${click} the first corner to finish` },
  bed: { label: 'Draw bed', icon: '▦', hint: `Drag on the map to draw a bed (or ${click} for a 4×8)` },
  building: { label: 'Building', icon: '⌂', hint: `${Click} each corner of the roof · ${click} the first corner to finish${isTouch ? '' : ' (or drag a box)'}` },
  tree: { label: 'Tree', icon: '●', hint: `${Click} the middle of a tree` },
  fence: { label: 'Fence / hedge', icon: '┃', hint: 'Drag along a fence, wall or hedge' },
  measure: { label: 'Measure', icon: '↔', hint: 'Drag to measure a distance' },
};
