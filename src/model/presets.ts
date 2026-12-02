import { exteriorWalls } from './geometry';
import type { Layout } from './types';

export const LABEL_PRESETS = ['35°F Cooler', '0°F Freezer', '-10°F Freezer', 'Dry Storage'];

export const OPTIONS = [
  '3-Phase Electrical',
  'Interior Door Ramp',
  'Exterior Lighting',
  'Digital Thermometer w/ Temp. Alarm',
  'Shelving Package',
  'Glass Display Doors',
  'Exterior Door Ramp',
  'Custom Exterior Finish',
  'Pallet-jack Floor',
  'Floor Drain (Coolers Only)',
  'Door View Window',
  'Temp. Recorder',
];

const L = 22 * 12;
const W = 16 * 12;

export interface Preset {
  id: string;
  name: string;
  build: () => Layout;
}

export const PRESETS: Preset[] = [
  {
    id: 'single',
    name: 'Single compartment',
    build: () => ({
      length: L,
      width: W,
      walls: exteriorWalls(L, W),
      doors: [{ id: 'd1', wallId: 'bottom', offset: 114, width: 36, hinge: 'start', swing: 1 }],
      labels: [{ id: 'l1', text: '35°F Cooler', x: L / 2, y: W / 2 }],
      options: [],
    }),
  },
  {
    id: 'combo',
    name: 'Cooler / freezer combo',
    build: () => ({
      length: L,
      width: W,
      walls: [...exteriorWalls(L, W), { id: 'w1', o: 'v', pos: 132, start: 0, end: W, exterior: false }],
      doors: [
        { id: 'd1', wallId: 'bottom', offset: 48, width: 36, hinge: 'start', swing: 1 },
        { id: 'd2', wallId: 'w1', offset: 120, width: 36, hinge: 'end', swing: 1 },
      ],
      labels: [
        { id: 'l1', text: '35°F Cooler', x: 66, y: 72 },
        { id: 'l2', text: '0°F Freezer', x: 198, y: 72 },
      ],
      options: [],
    }),
  },
  {
    id: 'three',
    name: 'Three compartment',
    build: () => ({
      length: L,
      width: W,
      walls: [
        ...exteriorWalls(L, W),
        { id: 'w1', o: 'v', pos: 132, start: 0, end: W, exterior: false },
        { id: 'w2', o: 'h', pos: 96, start: 132, end: L, exterior: false },
      ],
      doors: [
        { id: 'd1', wallId: 'bottom', offset: 48, width: 36, hinge: 'start', swing: 1 },
        { id: 'd2', wallId: 'w1', offset: 132, width: 36, hinge: 'end', swing: 1 },
        { id: 'd3', wallId: 'w1', offset: 36, width: 36, hinge: 'start', swing: 1 },
      ],
      labels: [
        { id: 'l1', text: 'Dry Storage', x: 66, y: 72 },
        { id: 'l2', text: '35°F Cooler', x: 198, y: 48 },
        { id: 'l3', text: '0°F Freezer', x: 198, y: 144 },
      ],
      options: [],
    }),
  },
];

/** Legacy `?Config=` links: 4 had one partition, 5 was an empty box. */
export function presetFromUrl(): Layout | null {
  const c = new URLSearchParams(window.location.search).get('Config');
  if (c === '4') return PRESETS[1].build();
  if (c === '5') return PRESETS[0].build();
  return null;
}
