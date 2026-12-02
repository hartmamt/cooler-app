import type { Door, Layout, Orientation, Rect, Room, Wall } from './types';

/** Insulated panel thickness. */
export const WALL_T = 4;
/** Minimum clear distance between two parallel walls (and minimum room size). */
export const MIN_GAP = 36;
/** Shortest interior wall allowed. */
export const MIN_WALL = 36;
/** Minimum distance from a door opening to a corner or a wall junction. */
export const DOOR_CLEAR = 4;
/** Minimum distance between two door openings on the same wall. */
export const DOOR_GAP = 6;
export const MIN_SIZE = 72;
export const MAX_SIZE = 720;
export const DOOR_SIZES = [36, 48, 54] as const;

let idCounter = 0;
export const newId = (prefix: string) =>
  `${prefix}${Date.now().toString(36)}${(idCounter++).toString(36)}`;

export const contains = (w: Wall, along: number) => along >= w.start && along <= w.end;

export const wallById = (layout: Layout, id: string) => layout.walls.find(w => w.id === id);

/** Exterior walls of a length x width box. */
export function exteriorWalls(length: number, width: number): Wall[] {
  return [
    { id: 'top', o: 'h', pos: 0, start: 0, end: length, exterior: true },
    { id: 'bottom', o: 'h', pos: width, start: 0, end: length, exterior: true },
    { id: 'left', o: 'v', pos: 0, start: 0, end: width, exterior: true },
    { id: 'right', o: 'v', pos: length, start: 0, end: width, exterior: true },
  ];
}

/** Walls that have an endpoint resting on `w` (T-junctions). */
export function attachedTo(walls: Wall[], w: Wall): Wall[] {
  return walls.filter(
    o => o.id !== w.id && o.o !== w.o && contains(w, o.pos) && (o.start === w.pos || o.end === w.pos)
  );
}

/** Positions (on w's axis) where other walls meet w, excluding w's own ends. */
export function junctions(walls: Wall[], w: Wall): number[] {
  return attachedTo(walls, w)
    .map(o => o.pos)
    .filter(p => p > w.start && p < w.end);
}

/** The square a door leaf sweeps through when it opens. */
export function swingRect(door: Door, host: Wall): Rect {
  const lo = door.offset;
  const hi = door.offset + door.width;
  const n0 = door.swing === 1 ? host.pos : host.pos - door.width;
  const n1 = door.swing === 1 ? host.pos + door.width : host.pos;
  return host.o === 'h' ? { x0: lo, x1: hi, y0: n0, y1: n1 } : { x0: n0, x1: n1, y0: lo, y1: hi };
}

const rectsOverlap = (a: Rect, b: Rect) =>
  a.x0 < b.x1 && b.x0 < a.x1 && a.y0 < b.y1 && b.y0 < a.y1;

/** Does the wall (as a thick panel) cut into the open rectangle? */
function wallHitsRect(w: Wall, r: Rect): boolean {
  const half = WALL_T / 2;
  if (w.o === 'h') {
    return w.pos + half > r.y0 && w.pos - half < r.y1 && w.end > r.x0 && w.start < r.x1;
  }
  return w.pos + half > r.x0 && w.pos - half < r.x1 && w.end > r.y0 && w.start < r.y1;
}

/** "in" for exterior walls means toward the inside of the box. */
export function inwardSwing(host: Wall, layout: Layout): 1 | -1 {
  const far = host.o === 'h' ? layout.width : layout.length;
  return host.pos * 2 < far ? 1 : -1;
}

/**
 * Returns null if the layout is buildable, otherwise a human-readable reason.
 * Every edit is checked against this, so the rules live in one place.
 */
export function validate(layout: Layout): string | null {
  const { walls, doors, length: L, width: W } = layout;
  if (L < MIN_SIZE || W < MIN_SIZE || L > MAX_SIZE || W > MAX_SIZE) {
    return `Size must be between ${MIN_SIZE / 12} and ${MAX_SIZE / 12} ft`;
  }

  for (const w of walls) {
    if (w.start >= w.end) return 'Wall has no length';
    const [axisMax, posMax] = w.o === 'h' ? [L, W] : [W, L];
    if (w.pos < 0 || w.pos > posMax || w.start < 0 || w.end > axisMax) return 'Wall is outside the cooler';
    if (w.exterior) continue;
    if (w.end - w.start < MIN_WALL) return 'Wall would be too short';
    for (const e of [w.start, w.end]) {
      const supported = walls.some(p => p.o !== w.o && p.pos === e && contains(p, w.pos));
      if (!supported) return 'Wall must end on another wall';
    }
  }

  for (let i = 0; i < walls.length; i++) {
    for (let j = i + 1; j < walls.length; j++) {
      const a = walls[i];
      const b = walls[j];
      if (a.o === b.o) {
        const overlap = a.start <= b.end && b.start <= a.end;
        if (overlap && Math.abs(a.pos - b.pos) < MIN_GAP) {
          return `Walls must be at least ${MIN_GAP / 12} ft apart`;
        }
      } else if (a.pos > b.start && a.pos < b.end && b.pos > a.start && b.pos < a.end) {
        return 'Walls cannot cross';
      }
    }
  }

  const rects = new Map<string, Rect>();
  for (const d of doors) {
    const host = wallById(layout, d.wallId);
    if (!host) return 'Door is not on a wall';
    const lo = d.offset;
    const hi = d.offset + d.width;
    if (lo < host.start + DOOR_CLEAR || hi > host.end - DOOR_CLEAR) return 'Door runs past the end of the wall';
    for (const j of junctions(walls, host)) {
      if (j > lo - DOOR_CLEAR && j < hi + DOOR_CLEAR) return 'Door would overlap a wall junction';
    }
    for (const o of doors) {
      if (o.id === d.id || o.wallId !== d.wallId) continue;
      if (lo < o.offset + o.width + DOOR_GAP && o.offset < hi + DOOR_GAP) return 'Doors would overlap';
    }
    const r = swingRect(d, host);
    for (const w of walls) {
      if (w.id !== host.id && wallHitsRect(w, r)) return 'Door swing would hit a wall';
    }
    rects.set(d.id, r);
  }
  for (let i = 0; i < doors.length; i++) {
    for (let j = i + 1; j < doors.length; j++) {
      if (rectsOverlap(rects.get(doors[i].id)!, rects.get(doors[j].id)!)) return 'Door swings would collide';
    }
  }
  return null;
}

export const isValid = (layout: Layout) => validate(layout) === null;

/**
 * Walk from `from` toward `to` one inch at a time and return the furthest
 * valid layout. Stepping (rather than jumping) means a dragged item stops
 * at an obstacle instead of tunnelling through it.
 */
export function seek(from: number, to: number, make: (v: number) => Layout): Layout | null {
  let best: Layout | null = null;
  const start = make(from);
  if (isValid(start)) best = start;
  const dir = Math.sign(to - from);
  if (!dir) return best;
  for (let v = from + dir; dir > 0 ? v <= to : v >= to; v += dir) {
    const next = make(v);
    if (!isValid(next)) break;
    best = next;
  }
  return best;
}

/** Search outward from `center` for the nearest value that yields a valid layout. */
export function nearestValid(
  center: number,
  min: number,
  max: number,
  make: (v: number) => Layout
): Layout | null {
  const c = Math.round(center);
  for (let k = 0; c - k >= min || c + k <= max; k++) {
    for (const v of k === 0 ? [c] : [c + k, c - k]) {
      if (v < min || v > max) continue;
      const next = make(v);
      if (isValid(next)) return next;
    }
  }
  return null;
}

/* ------------------------------------------------------------------ */
/* Edits. Each returns a new layout; callers validate or seek.         */
/* ------------------------------------------------------------------ */

/** Move a wall, dragging the ends of any walls that meet it along with it. */
export function withWallAt(layout: Layout, id: string, pos: number): Layout {
  const w = wallById(layout, id);
  if (!w || w.exterior) return layout;
  const old = w.pos;
  return {
    ...layout,
    walls: layout.walls.map(o => {
      if (o.id === id) return { ...o, pos };
      if (o.o !== w.o && contains(w, o.pos) && (o.start === old || o.end === old)) {
        return {
          ...o,
          start: o.start === old ? pos : o.start,
          end: o.end === old ? pos : o.end,
        };
      }
      return o;
    }),
  };
}

export function withDoorAt(layout: Layout, id: string, offset: number): Layout {
  return { ...layout, doors: layout.doors.map(d => (d.id === id ? { ...d, offset } : d)) };
}

export function withLabelAt(layout: Layout, id: string, x: number, y: number): Layout {
  const cx = Math.min(Math.max(x, 0), layout.length);
  const cy = Math.min(Math.max(y, 0), layout.width);
  return { ...layout, labels: layout.labels.map(l => (l.id === id ? { ...l, x: cx, y: cy } : l)) };
}

export function updateDoor(layout: Layout, id: string, patch: Partial<Door>): Layout {
  return { ...layout, doors: layout.doors.map(d => (d.id === id ? { ...d, ...patch } : d)) };
}

/** Place a new door as close to the middle of `wallId` as the rules allow. */
export function addDoor(layout: Layout, wallId: string, width: number): Layout | null {
  const host = wallById(layout, wallId);
  if (!host) return null;
  const id = newId('d');
  const candidates: Array<1 | -1> = host.exterior
    ? [(-inwardSwing(host, layout)) as 1 | -1, inwardSwing(host, layout)]
    : [1, -1];
  const mid = (host.start + host.end - width) / 2;
  for (const swing of candidates) {
    for (const hinge of ['start', 'end'] as const) {
      const door: Door = { id, wallId, offset: 0, width, hinge, swing };
      const found = nearestValid(mid, host.start, host.end - width, v =>
        withDoorAt({ ...layout, doors: [...layout.doors, door] }, id, v)
      );
      if (found) return found;
    }
  }
  return null;
}

/** Split a room with a new wall of orientation `o`, as near its middle as allowed. */
export function splitRoom(layout: Layout, room: Room, o: Orientation): Layout | null {
  const id = newId('w');
  const [lo, hi, s, e] =
    o === 'v' ? [room.x0, room.x1, room.y0, room.y1] : [room.y0, room.y1, room.x0, room.x1];
  const make = (pos: number): Layout => ({
    ...layout,
    walls: [...layout.walls, { id, o, pos, start: s, end: e, exterior: false }],
  });
  return nearestValid((lo + hi) / 2, lo + 1, hi - 1, make);
}

/** Remove an interior wall. Refuses if other walls are anchored to it. */
export function removeWall(layout: Layout, id: string): Layout | string {
  const w = wallById(layout, id);
  if (!w) return layout;
  if (w.exterior) return 'Exterior walls cannot be removed';
  if (attachedTo(layout.walls, w).length) return 'Remove the walls that meet this one first';
  const next: Layout = {
    ...layout,
    walls: layout.walls.filter(o => o.id !== id),
    doors: layout.doors.filter(d => d.wallId !== id),
  };
  // Removing a wall can only free up space, but double-check anyway.
  return validate(next) ?? next;
}

/** Resize the box. Interior walls keep their positions; walls on the moved sides follow. */
export function resize(layout: Layout, length: number, width: number): Layout | string {
  const { length: L0, width: W0 } = layout;
  const walls = layout.walls.map(w => {
    if (w.id === 'right') return { ...w, pos: length, end: width };
    if (w.id === 'bottom') return { ...w, pos: width, end: length };
    if (w.id === 'top') return { ...w, end: length };
    if (w.id === 'left') return { ...w, end: width };
    const far = w.o === 'h' ? L0 : W0;
    const next = w.o === 'h' ? length : width;
    return { ...w, end: w.end === far ? next : w.end };
  });
  const next = { ...layout, length, width, walls };
  const problem = validate(next);
  if (problem) return `Can't resize to that: ${problem.toLowerCase()}. Move or remove items first.`;
  return next;
}

/* ------------------------------------------------------------------ */
/* Rooms: flood-fill the grid formed by all wall lines.               */
/* ------------------------------------------------------------------ */

export function rooms(layout: Layout): Room[] {
  const xs = [...new Set(layout.walls.filter(w => w.o === 'v').map(w => w.pos))].sort((a, b) => a - b);
  const ys = [...new Set(layout.walls.filter(w => w.o === 'h').map(w => w.pos))].sort((a, b) => a - b);
  const nx = xs.length - 1;
  const ny = ys.length - 1;
  if (nx < 1 || ny < 1) return [];

  const parent = Array.from({ length: nx * ny }, (_, i) => i);
  const find = (i: number): number => (parent[i] === i ? i : (parent[i] = find(parent[i])));
  const union = (a: number, b: number) => {
    parent[find(a)] = find(b);
  };
  const cell = (i: number, j: number) => j * nx + i;
  const vWalls = layout.walls.filter(w => w.o === 'v');
  const hWalls = layout.walls.filter(w => w.o === 'h');

  for (let j = 0; j < ny; j++) {
    for (let i = 0; i < nx; i++) {
      if (i + 1 < nx) {
        const x = xs[i + 1];
        const blocked = vWalls.some(w => w.pos === x && w.start <= ys[j] && w.end >= ys[j + 1]);
        if (!blocked) union(cell(i, j), cell(i + 1, j));
      }
      if (j + 1 < ny) {
        const y = ys[j + 1];
        const blocked = hWalls.some(w => w.pos === y && w.start <= xs[i] && w.end >= xs[i + 1]);
        if (!blocked) union(cell(i, j), cell(i, j + 1));
      }
    }
  }

  const groups = new Map<number, Array<[number, number]>>();
  for (let j = 0; j < ny; j++) {
    for (let i = 0; i < nx; i++) {
      const r = find(cell(i, j));
      if (!groups.has(r)) groups.set(r, []);
      groups.get(r)!.push([i, j]);
    }
  }

  return [...groups.values()].map(cells => {
    const is = cells.map(c => c[0]);
    const js = cells.map(c => c[1]);
    const i0 = Math.min(...is);
    const i1 = Math.max(...is) + 1;
    const j0 = Math.min(...js);
    const j1 = Math.max(...js) + 1;
    return {
      x0: xs[i0],
      x1: xs[i1],
      y0: ys[j0],
      y1: ys[j1],
      key: `${xs[i0]},${ys[j0]}`,
      rect: cells.length === (i1 - i0) * (j1 - j0),
    };
  });
}

export const roomAt = (all: Room[], x: number, y: number) =>
  all.find(r => x > r.x0 && x < r.x1 && y > r.y0 && y < r.y1);

export const largestRoom = (all: Room[]) =>
  all.reduce<Room | undefined>(
    (best, r) => (!best || (r.x1 - r.x0) * (r.y1 - r.y0) > (best.x1 - best.x0) * (best.y1 - best.y0) ? r : best),
    undefined
  );

/* ------------------------------------------------------------------ */
/* Formatting                                                          */
/* ------------------------------------------------------------------ */

export function ftIn(inches: number): string {
  const total = Math.round(Math.abs(inches));
  const ft = Math.floor(total / 12);
  const inch = total % 12;
  if (ft === 0) return `${inch}"`;
  return inch ? `${ft}' ${inch}"` : `${ft}'`;
}

export const sqFt = (r: Rect) => ((r.x1 - r.x0) * (r.y1 - r.y0)) / 144;
