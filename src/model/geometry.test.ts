import { describe, expect, it } from 'vitest';
import {
  addDoor,
  exteriorWalls,
  ftIn,
  removeWall,
  resize,
  rooms,
  seek,
  splitRoom,
  validate,
  withDoorAt,
  withWallAt,
} from './geometry';
import { PRESETS } from './presets';
import type { Layout } from './types';

const box = (l = 264, w = 192): Layout => ({
  length: l,
  width: w,
  walls: exteriorWalls(l, w),
  doors: [],
  labels: [],
  options: [],
});

describe('presets', () => {
  for (const p of PRESETS) {
    it(`${p.name} is valid`, () => expect(validate(p.build())).toBeNull());
  }
});

describe('rooms', () => {
  it('an empty box is one room', () => {
    expect(rooms(box())).toEqual([{ x0: 0, y0: 0, x1: 264, y1: 192, key: '0,0', rect: true }]);
  });

  it('a T layout gives three rectangular rooms', () => {
    const r = rooms(PRESETS[2].build());
    expect(r).toHaveLength(3);
    expect(r.every(x => x.rect)).toBe(true);
  });
});

describe('walls', () => {
  it('splits a room down the middle', () => {
    const l = splitRoom(box(), rooms(box())[0], 'v')!;
    const w = l.walls.find(x => !x.exterior)!;
    expect(w).toMatchObject({ o: 'v', pos: 132, start: 0, end: 192 });
  });

  it('dragging a wall moves walls attached to it', () => {
    const l = PRESETS[2].build();
    const moved = withWallAt(l, 'w1', 120);
    expect(validate(moved)).toBeNull();
    expect(moved.walls.find(w => w.id === 'w2')!.start).toBe(120);
  });

  it('dragging stops short of a parallel wall', () => {
    const l = splitRoom(box(), rooms(box())[0], 'v')!;
    const id = l.walls.find(x => !x.exterior)!.id;
    const out = seek(132, 400, v => withWallAt(l, id, v))!;
    expect(out.walls.find(w => w.id === id)!.pos).toBe(264 - 36);
  });

  it('cannot remove a wall others are anchored to', () => {
    expect(removeWall(PRESETS[2].build(), 'w1')).toMatch(/first/);
    const ok = removeWall(PRESETS[2].build(), 'w2');
    expect(typeof ok).toBe('object');
  });
});

describe('doors', () => {
  it('places a door centred on a wall', () => {
    const l = addDoor(box(), 'bottom', 36)!;
    expect(l.doors[0].offset).toBe(114);
    expect(validate(l)).toBeNull();
  });

  it('doors cannot overlap', () => {
    let l = addDoor(box(), 'bottom', 48)!;
    l = addDoor(l, 'bottom', 48)!;
    expect(l.doors).toHaveLength(2);
    expect(validate(l)).toBeNull();
    const [a, b] = l.doors;
    expect(validate(withDoorAt(l, b.id, a.offset))).toMatch(/overlap/);
  });

  it('a door cannot sit on a wall junction', () => {
    const l = PRESETS[1].build(); // partition at x=132
    expect(validate(withDoorAt(l, 'd1', 120))).toMatch(/junction/);
  });

  it('an inward swing cannot hit a nearby wall', () => {
    const l = PRESETS[1].build();
    // door on the bottom wall, swinging in, right next to the partition
    const swingIn = { ...l, doors: [{ id: 'x', wallId: 'bottom', offset: 140, width: 36, hinge: 'start' as const, swing: -1 as const }] };
    expect(validate(swingIn)).toBeNull();
    // a 48" door at offset 84 opens 84..132 — runs into the partition's junction
    expect(validate({ ...swingIn, doors: [{ ...swingIn.doors[0], offset: 84, width: 48 }] })).not.toBeNull();
  });
});

describe('resize', () => {
  it('grows the box and keeps attached walls connected', () => {
    const out = resize(PRESETS[2].build(), 300, 240);
    expect(typeof out).toBe('object');
    const l = out as Layout;
    expect(l.walls.find(w => w.id === 'w1')!.end).toBe(240);
    expect(l.walls.find(w => w.id === 'w2')!.end).toBe(300);
  });

  it('refuses a shrink that would crush a room', () => {
    expect(typeof resize(PRESETS[1].build(), 150, 192)).toBe('string');
  });
});

describe('ftIn', () => {
  it('formats', () => {
    expect(ftIn(264)).toBe("22'");
    expect(ftIn(270)).toBe(`22' 6"`);
    expect(ftIn(8)).toBe('8"');
  });
});
