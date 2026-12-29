// What a hand on the map does: finding, moving, turning and removing things, and taking it back.
import { describe, expect, it } from 'vitest';
import type { Garden, Obstacle } from '../src/core/model/types.ts';
import { addBed, addObstacle, boxAt, moveThing, newBuilding, newFence, newTree, removeThing, siteThings, turnBed } from '../src/core/site/edit.ts';
import { outlineHandleAt, snapToCorner, thingAt, turnReferences } from '../src/core/site/pick.ts';
import { localInstant } from '../src/core/shared/util.ts';
import { EditHistory } from '../src/ui/state/history.ts';
import { bed, gardenWith, planting } from './support/gardens.ts';

const b = bed(4, 8, [planting('tomato')]); // corners (30, 30) and (34, 38)
const tree: Obstacle = { ...newTree(32, 34), id: 'tree' };
const house: Obstacle = { ...newBuilding(boxAt(60, 10, 20, 10)), id: 'house' };
const fence: Obstacle = { ...newFence(0, 50, 40, 50), id: 'fence' };
const yard: Garden = [tree, house, fence].reduce(addObstacle, gardenWith(b));

describe('finding things on the map', () => {
  it('takes the bed under a tree, and beside the bed the tree', () => {
    expect(thingAt(yard, 32, 34)).toEqual({ type: 'bed', id: b.id });
    expect(thingAt(yard, 38, 34)).toEqual({ type: 'obstacle', id: 'tree' });
  });

  it('reaches further for a fence with a finger than with a mouse', () => {
    expect(thingAt(yard, 10, 53)).toBeNull();
    expect(thingAt(yard, 10, 53, 4)).toEqual({ type: 'obstacle', id: 'fence' });
    expect(thingAt(yard, 45, 50, 4)).toBeNull(); // past its end
  });

  it('snaps to a corner within reach, else rounds to a tenth of a foot', () => {
    expect(snapToCorner(yard.site, 60.8, 10.6, 2)).toEqual([60, 10]);
    expect(snapToCorner(yard.site, 65.04, 15.06, 2)).toEqual([65, 15.1]);
  });

  it('offers a corner of an outline before the middle of a side', () => {
    const box = boxAt(0, 0, 10, 10);
    expect(outlineHandleAt(box, 0.5, 0, 2)).toEqual({ i: 0, mid: false });
    expect(outlineHandleAt(box, 5, 0.5, 2)).toEqual({ i: 0, mid: true });
    expect(outlineHandleAt(box, 0, 5, 2)).toEqual({ i: 3, mid: true });
    expect(outlineHandleAt(box, 5, 5, 2)).toBeNull();
  });

  it('turns a bed to the walls near it, not to those far away', () => {
    const slanted = (x: number): Obstacle => ({ ...newFence(x, 20, x + 10, 30), id: 'slanted' });
    // A bed turned by 45° or by 135° lies along the same lines.
    const slants = (x: number) => turnReferences(addObstacle(gardenWith(b), slanted(x)), b.id).filter((deg) => Math.abs(deg % 90) === 45);
    expect(slants(40)).toHaveLength(1);
    expect(slants(400)).toEqual([]);
    expect(turnReferences(yard, 'gone')).toEqual([]);
  });
});

describe('changing things on the map', () => {
  it('moves every kind of thing by its whole shape', () => {
    for (const thing of siteThings(yard)) {
      const [x, y] = thing.centre;
      const moved = siteThings(moveThing(yard, thing, 3, -2)).find((t) => t.id === thing.id)!;
      expect(moved.centre[0], thing.kind).toBeCloseTo(x + 3);
      expect(moved.centre[1], thing.kind).toBeCloseTo(y - 2);
    }
    expect(moveThing(yard, { type: 'bed', id: b.id }, 0, 0)).toBe(yard);
  });

  it('removes one thing and leaves the rest', () => {
    for (const thing of siteThings(yard)) {
      expect(siteThings(removeThing(yard, thing)).map((t) => t.id)).toEqual(siteThings(yard).map((t) => t.id).filter((id) => id !== thing.id));
    }
  });

  it('turns a bed to half degrees and keeps its plantings', () => {
    const turned = turnBed(yard, b.id, 22.6).beds[0];
    expect(turned.rotDeg).toBe(22.5);
    expect(turned.plantings).toBe(b.plantings);
    expect(turnBed(yard, b.id, 0.1).beds[0].rotDeg).toBeUndefined();
  });
});

describe('undo', () => {
  const steps = [0, 1, 2, 3].map((n) => addBed(yard, bed(1, 1, [], { name: `Step ${n}` })));

  it('goes back and forward, one step at a time', () => {
    const h = new EditHistory();
    h.record(steps[0], 0);
    h.record(steps[1], 1000);
    expect(h.undo(steps[2])).toBe(steps[1]);
    expect(h.undo(steps[1])).toBe(steps[0]);
    expect(h.undo(steps[0])).toBeUndefined();
    expect(h.redo(steps[0])).toBe(steps[1]);
    expect(h.redo(steps[1])).toBe(steps[2]);
    expect(h.canRedo).toBe(false);
  });

  it('takes a drag as one step, until something ends it', () => {
    const h = new EditHistory();
    h.record(steps[0], 0);
    h.record(steps[1], 300);
    h.record(steps[2], 900); // 600 ms after the last
    expect(h.undo(steps[3])).toBe(steps[0]);
    expect(h.canUndo).toBe(false);

    h.clear();
    h.record(steps[0], 0);
    h.endStep();
    h.record(steps[1], 100);
    expect(h.undo(steps[2])).toBe(steps[1]);
  });

  it('forgets what was undone once something new is done', () => {
    const h = new EditHistory();
    h.record(steps[0], 0);
    h.undo(steps[1]);
    h.record(steps[0], 1000);
    expect(h.canRedo).toBe(false);
  });
});

describe('the hour on the garden’s clock', () => {
  it('follows the garden, not the computer, and summer time', () => {
    const noon = (iso: string, zone: string) => localInstant(iso, 720, zone).toISOString();
    expect(noon('2027-06-15', 'America/New_York')).toBe('2027-06-15T16:00:00.000Z');
    expect(noon('2027-01-15', 'America/New_York')).toBe('2027-01-15T17:00:00.000Z');
    expect(noon('2027-01-15', 'Australia/Sydney')).toBe('2027-01-15T01:00:00.000Z');
    // The days the clocks change.
    expect(noon('2027-03-14', 'America/New_York')).toBe('2027-03-14T16:00:00.000Z');
    expect(noon('2027-11-07', 'America/New_York')).toBe('2027-11-07T17:00:00.000Z');
  });
});
