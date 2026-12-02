/**
 * All measurements are whole inches. The origin (0, 0) is the top-left
 * corner of the cooler; x runs along the length, y along the width.
 * Walls are stored by their centerline.
 */

export type Orientation = 'h' | 'v';

export interface Wall {
  id: string;
  /** 'h' = horizontal (runs along x), 'v' = vertical (runs along y). */
  o: Orientation;
  /** y for a horizontal wall, x for a vertical wall. */
  pos: number;
  /** Extent along the wall's own axis (x for 'h', y for 'v'), start < end. */
  start: number;
  end: number;
  exterior: boolean;
}

export type Hinge = 'start' | 'end';

export interface Door {
  id: string;
  wallId: string;
  /** Low edge of the opening, measured on the host wall's axis. */
  offset: number;
  /** Clear opening width in inches (36, 48, 54...). */
  width: number;
  /** Which jamb the door is hinged on: the low ('start') or high ('end') side. */
  hinge: Hinge;
  /** Which way the leaf swings, along the wall's normal axis: +1 = +y / +x. */
  swing: 1 | -1;
}

export interface Label {
  id: string;
  text: string;
  x: number;
  y: number;
}

export interface Layout {
  length: number;
  width: number;
  walls: Wall[];
  doors: Door[];
  labels: Label[];
  options: string[];
}

export interface Rect {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}

export interface Room extends Rect {
  /** Stable-ish key: the top-left corner. */
  key: string;
  /** False if the room is not a plain rectangle (L-shaped, etc). */
  rect: boolean;
}

export type Selection =
  | { kind: 'wall'; id: string }
  | { kind: 'door'; id: string }
  | { kind: 'label'; id: string }
  | { kind: 'room'; x: number; y: number }
  | null;
