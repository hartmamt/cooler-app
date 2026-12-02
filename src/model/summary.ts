import { ftIn, roomAt, rooms, sqFt, wallById, WALL_T } from './geometry';
import type { Door, Layout, Room } from './types';

const SIDE_NAMES: Record<string, string> = {
  top: 'back wall',
  bottom: 'front wall',
  left: 'left wall',
  right: 'right wall',
};

export function roomName(layout: Layout, room: Room, index: number): string {
  const label = layout.labels.find(l => l.x > room.x0 && l.x < room.x1 && l.y > room.y0 && l.y < room.y1);
  return label ? label.text : `Compartment ${index + 1}`;
}

export function wallName(layout: Layout, wallId: string): string {
  if (SIDE_NAMES[wallId]) return SIDE_NAMES[wallId];
  const w = wallById(layout, wallId);
  if (!w) return 'wall';
  return `${w.o === 'v' ? 'cross' : 'lengthwise'} partition`;
}

export function describeDoor(layout: Layout, door: Door): string {
  const host = wallById(layout, door.wallId)!;
  const hinge =
    host.o === 'h' ? (door.hinge === 'start' ? 'left' : 'right') : door.hinge === 'start' ? 'back' : 'front';
  let swing: string;
  if (host.exterior) {
    const far = host.o === 'h' ? layout.width : layout.length;
    const inward = host.pos * 2 < far ? 1 : -1;
    swing = door.swing === inward ? 'swings in' : 'swings out';
  } else {
    const all = rooms(layout);
    const c = (door.offset * 2 + door.width) / 2;
    const probe = door.swing * (WALL_T + 1);
    const r = host.o === 'h' ? roomAt(all, c, host.pos + probe) : roomAt(all, host.pos + probe, c);
    swing = r ? `swings into ${roomName(layout, r, all.indexOf(r))}` : 'swing';
  }
  return `${door.width}" door on ${wallName(layout, door.wallId)}, hinged ${hinge}, ${swing}`;
}

/** Plain-text spec for a quote request. */
export function summarize(layout: Layout): string {
  const all = rooms(layout);
  const box = { x0: 0, y0: 0, x1: layout.length, y1: layout.width };
  const lines = [
    `Walk-in: ${ftIn(layout.length)} long × ${ftIn(layout.width)} wide (${Math.round(sqFt(box))} sq ft footprint)`,
    '',
    `Compartments (${all.length}):`,
    ...all.map(
      (r, i) =>
        `  • ${roomName(layout, r, i)}: ${ftIn(r.x1 - r.x0 - WALL_T)} × ${ftIn(r.y1 - r.y0 - WALL_T)} inside, about ${Math.round(sqFt({ x0: 0, y0: 0, x1: r.x1 - r.x0 - WALL_T, y1: r.y1 - r.y0 - WALL_T }))} sq ft`
    ),
    '',
    `Doors (${layout.doors.length}):`,
    ...(layout.doors.length ? layout.doors.map(d => `  • ${describeDoor(layout, d)}`) : ['  • none']),
    '',
    'Options:',
    ...(layout.options.length ? layout.options.map(o => `  • ${o}`) : ['  • none']),
  ];
  return lines.join('\n');
}
