import { forwardRef, useImperativeHandle, useMemo, useRef, type PointerEvent as RPointerEvent } from 'react';
import {
  WALL_T,
  ftIn,
  junctions,
  roomAt,
  rooms as computeRooms,
  seek,
  swingRect,
  wallById,
  withDoorAt,
  withLabelAt,
  withWallAt,
} from '../model/geometry';
import type { Door, Layout, Room, Selection, Wall } from '../model/types';

interface Props {
  layout: Layout;
  selection: Selection;
  onSelect: (s: Selection) => void;
  /** Live update while dragging; not recorded in undo history. */
  onPreview: (l: Layout) => void;
  /** Drag finished: record `base` as the undo point. */
  onCommit: (base: Layout) => void;
}

export interface PlanHandle {
  svg: SVGSVGElement | null;
}

type Drag = {
  kind: 'wall' | 'door' | 'label';
  id: string;
  base: Layout;
  x: number;
  y: number;
  moved: boolean;
};

const C = {
  ink: 'var(--ink)',
  paper: 'var(--plan-bg)',
  dim: 'var(--dim)',
  accent: 'var(--accent)',
  accentSoft: 'var(--accent-soft)',
  muted: 'var(--muted)',
};

export const Plan = forwardRef<PlanHandle, Props>(function Plan(
  { layout, selection, onSelect, onPreview, onCommit },
  ref
) {
  const svgRef = useRef<SVGSVGElement>(null);
  const drag = useRef<Drag | null>(null);
  const latest = useRef(layout);
  latest.current = layout;
  useImperativeHandle(ref, () => ({ get svg() { return svgRef.current; } }), []);

  const { length: L, width: W } = layout;
  const S = Math.max(L, W);
  const fs = Math.min(Math.max(S / 34, 5), 16);
  const tier = fs * 2.3;
  const outwardMax = Math.max(
    0,
    ...layout.doors
      .filter(d => {
        const h = wallById(layout, d.wallId);
        return h?.exterior && d.swing !== (h.pos === 0 ? 1 : -1);
      })
      .map(d => d.width)
  );
  const M = tier * 2 + fs * 1.5 + outwardMax;
  const allRooms = useMemo(() => computeRooms(layout), [layout]);

  const toPlan = (e: { clientX: number; clientY: number }) => {
    const svg = svgRef.current!;
    const m = svg.getScreenCTM();
    if (!m) return { x: 0, y: 0 };
    const p = new DOMPoint(e.clientX, e.clientY).matrixTransform(m.inverse());
    return { x: p.x, y: p.y };
  };

  const begin = (e: RPointerEvent, kind: Drag['kind'], id: string) => {
    e.stopPropagation();
    if (e.button !== 0) return;
    const p = toPlan(e);
    drag.current = { kind, id, base: layout, x: p.x, y: p.y, moved: false };
    svgRef.current?.setPointerCapture(e.pointerId);
    onSelect({ kind, id });
  };

  const move = (e: RPointerEvent) => {
    const d = drag.current;
    if (!d) return;
    const p = toPlan(e);
    const dx = Math.round(p.x - d.x);
    const dy = Math.round(p.y - d.y);
    if (!d.moved && Math.abs(dx) < 1 && Math.abs(dy) < 1) return;
    d.moved = true;
    const cur = latest.current;

    if (d.kind === 'label') {
      const l = d.base.labels.find(x => x.id === d.id);
      if (l) onPreview(withLabelAt(d.base, d.id, l.x + dx, l.y + dy));
      return;
    }
    if (d.kind === 'wall') {
      const w0 = wallById(d.base, d.id)!;
      const now = wallById(cur, d.id)!.pos;
      const target = w0.pos + (w0.o === 'h' ? dy : dx);
      const next = seek(now, target, v => withWallAt(d.base, d.id, v));
      if (next && next !== cur) onPreview(next);
      return;
    }
    const door0 = d.base.doors.find(x => x.id === d.id)!;
    const host = wallById(d.base, door0.wallId)!;
    const now = cur.doors.find(x => x.id === d.id)!.offset;
    const target = door0.offset + (host.o === 'h' ? dx : dy);
    const next = seek(now, target, v => withDoorAt(d.base, d.id, v));
    if (next) onPreview(next);
  };

  const end = (e: RPointerEvent) => {
    const d = drag.current;
    drag.current = null;
    if (svgRef.current?.hasPointerCapture(e.pointerId)) svgRef.current.releasePointerCapture(e.pointerId);
    if (d?.moved && latest.current !== d.base) onCommit(d.base);
  };

  const selected = (kind: string, id: string) =>
    selection != null && selection.kind === kind && 'id' in selection && selection.id === id;
  const selRoom =
    selection?.kind === 'room' ? roomAt(allRooms, selection.x, selection.y) : undefined;

  /* ---------- dimensions ---------- */
  const dims: JSX.Element[] = [];
  const sides: Array<{ wall: Wall; side: -1 | 1 }> = [
    { wall: wallById(layout, 'top')!, side: -1 },
    { wall: wallById(layout, 'bottom')!, side: 1 },
    { wall: wallById(layout, 'left')!, side: -1 },
    { wall: wallById(layout, 'right')!, side: 1 },
  ];
  for (const { wall, side } of sides) {
    const pts = new Set<number>([wall.start, wall.end, ...junctions(layout.walls, wall)]);
    for (const d of layout.doors) {
      if (d.wallId === wall.id) {
        pts.add(d.offset);
        pts.add(d.offset + d.width);
      }
    }
    const sorted = [...pts].sort((a, b) => a - b);
    // push dimensions clear of any door that swings outward on this side
    const outward = Math.max(
      0,
      ...layout.doors.filter(d => d.wallId === wall.id && d.swing === side).map(d => d.width)
    );
    const base = wall.pos + side * outward;
    const at = base + side * tier;
    if (sorted.length > 2) {
      for (let i = 0; i < sorted.length - 1; i++) {
        dims.push(
          <Dim key={`${wall.id}-c${i}`} o={wall.o} a={sorted[i]} b={sorted[i + 1]} at={at} fs={fs * 0.85} side={side} />
        );
      }
    }
    if (wall.id === 'top' || wall.id === 'left' || sorted.length === 2) {
      const at2 = sorted.length > 2 ? base + side * tier * 2 : at;
      dims.push(<Dim key={`${wall.id}-all`} o={wall.o} a={wall.start} b={wall.end} at={at2} fs={fs} side={side} strong />);
    }
  }

  return (
    <svg
      ref={svgRef}
      className="plan"
      viewBox={`${-M} ${-M} ${L + 2 * M} ${W + 2 * M}`}
      onPointerMove={move}
      onPointerUp={end}
      onPointerCancel={end}
      onPointerDown={() => onSelect(null)}
      role="img"
      aria-label={`Floor plan, ${ftIn(L)} by ${ftIn(W)}`}
    >
      <rect x={-M} y={-M} width={L + 2 * M} height={W + 2 * M} style={{ fill: C.paper }} />
      <Grid L={L} W={W} />

      {allRooms.map(r => (
        <RoomShape
          key={r.key}
          room={r}
          fs={fs}
          active={selRoom?.key === r.key}
          onDown={e => {
            e.stopPropagation();
            const p = toPlan(e);
            onSelect({ kind: 'room', x: p.x, y: p.y });
          }}
        />
      ))}

      {layout.walls.map(w => (
        <line
          key={w.id}
          {...wallLine(w)}
          strokeWidth={WALL_T}
          strokeLinecap="square"
          style={{ stroke: selected('wall', w.id) ? C.accent : C.ink }}
        />
      ))}

      {layout.doors.map(d => (
        <DoorShape key={d.id} door={d} host={wallById(layout, d.wallId)!} active={selected('door', d.id)} fs={fs} />
      ))}

      {dims}

      {/* hit targets sit above the drawing */}
      {layout.walls.map(w => (
        <line
          key={`hit-${w.id}`}
          className={`hit ui-only ${w.exterior ? '' : w.o === 'h' ? 'drag-ns' : 'drag-ew'}`}
          {...wallLine(w)}
          strokeWidth={Math.max(WALL_T * 3, fs * 1.6)}
          onPointerDown={e => (w.exterior ? (e.stopPropagation(), onSelect({ kind: 'wall', id: w.id })) : begin(e, 'wall', w.id))}
        />
      ))}
      {layout.doors.map(d => {
        const host = wallById(layout, d.wallId)!;
        const r = swingRect(d, host);
        return (
          <rect
            key={`hit-${d.id}`}
            className={`hit ui-only ${host.o === 'h' ? 'drag-ew' : 'drag-ns'}`}
            x={r.x0}
            y={r.y0}
            width={r.x1 - r.x0}
            height={r.y1 - r.y0}
            onPointerDown={e => begin(e, 'door', d.id)}
          />
        );
      })}

      {layout.labels.map(l => {
        const active = selected('label', l.id);
        const w = l.text.length * fs * 0.62 + fs * 1.2;
        return (
          <g key={l.id} className="label-g" onPointerDown={e => begin(e, 'label', l.id)}>
            <rect
              x={l.x - w / 2}
              y={l.y - fs * 0.95}
              width={w}
              height={fs * 1.9}
              rx={fs * 0.3}
              style={{
                fill: C.paper,
                stroke: active ? C.accent : C.muted,
                strokeWidth: active ? fs * 0.14 : fs * 0.07,
              }}
            />
            <text
              x={l.x}
              y={l.y}
              fontSize={fs}
              textAnchor="middle"
              dominantBaseline="central"
              fontWeight={600}
              style={{ fill: active ? C.accent : C.ink }}
            >
              {l.text}
            </text>
          </g>
        );
      })}
    </svg>
  );
});

const wallLine = (w: Wall) =>
  w.o === 'h'
    ? { x1: w.start, y1: w.pos, x2: w.end, y2: w.pos }
    : { x1: w.pos, y1: w.start, x2: w.pos, y2: w.end };

function Grid({ L, W }: { L: number; W: number }) {
  // one line per foot, darker every 5 ft
  const lines: JSX.Element[] = [];
  for (let x = 12; x < L; x += 12) {
    lines.push(<line key={`x${x}`} x1={x} y1={0} x2={x} y2={W} strokeWidth={x % 60 ? 0.35 : 0.7} />);
  }
  for (let y = 12; y < W; y += 12) {
    lines.push(<line key={`y${y}`} x1={0} y1={y} x2={L} y2={y} strokeWidth={y % 60 ? 0.35 : 0.7} />);
  }
  return <g style={{ stroke: 'var(--grid)' }}>{lines}</g>;
}

function RoomShape({
  room,
  fs,
  active,
  onDown,
}: {
  room: Room;
  fs: number;
  active: boolean;
  onDown: (e: RPointerEvent) => void;
}) {
  const w = room.x1 - room.x0;
  const h = room.y1 - room.y0;
  const small = fs * 0.8;
  const label = `${ftIn(w - WALL_T)} × ${ftIn(h - WALL_T)} inside`;
  return (
    <g>
      <rect
        className="room"
        x={room.x0}
        y={room.y0}
        width={w}
        height={h}
        style={{ fill: active ? C.accentSoft : 'transparent' }}
        onPointerDown={onDown}
      />
      {room.rect && w > label.length * small * 0.56 + WALL_T * 2 && h > small * 5 && (
        <text
          x={room.x0 + w / 2}
          y={room.y1 - WALL_T - small * 1.1}
          fontSize={small}
          textAnchor="middle"
          className="mono"
          style={{ fill: C.muted, pointerEvents: 'none' }}
        >
          {label}
        </text>
      )}
    </g>
  );
}

function DoorShape({ door, host, active, fs }: { door: Door; host: Wall; active: boolean; fs: number }) {
  const lo = door.offset;
  const hi = door.offset + door.width;
  const pt = (along: number, n = 0) =>
    host.o === 'h' ? { x: along, y: host.pos + n } : { x: host.pos + n, y: along };
  const hingeAt = door.hinge === 'start' ? lo : hi;
  const jambAt = door.hinge === 'start' ? hi : lo;
  const H = pt(hingeAt);
  const T = pt(hingeAt, door.swing * door.width);
  const J = pt(jambAt);
  const cross = (T.x - H.x) * (J.y - H.y) - (T.y - H.y) * (J.x - H.x);
  const sweep = cross > 0 ? 1 : 0;
  const color = active ? C.accent : C.ink;
  const gap = host.o === 'h'
    ? { x: lo, y: host.pos - WALL_T, width: door.width, height: WALL_T * 2 }
    : { x: host.pos - WALL_T, y: lo, width: WALL_T * 2, height: door.width };
  const mid = pt((lo + hi) / 2, -door.swing * fs * 1.3);
  return (
    <g style={{ pointerEvents: 'none' }}>
      <rect {...gap} style={{ fill: C.paper }} />
      {/* jambs */}
      {[lo, hi].map(a => {
        const p0 = pt(a, -WALL_T / 2 - 1);
        const p1 = pt(a, WALL_T / 2 + 1);
        return <line key={a} x1={p0.x} y1={p0.y} x2={p1.x} y2={p1.y} strokeWidth={1.2} style={{ stroke: color }} />;
      })}
      <path
        d={`M ${T.x} ${T.y} A ${door.width} ${door.width} 0 0 ${sweep} ${J.x} ${J.y}`}
        fill="none"
        strokeWidth={0.8}
        strokeDasharray="3 2.5"
        style={{ stroke: color }}
      />
      <line x1={H.x} y1={H.y} x2={T.x} y2={T.y} strokeWidth={2.4} strokeLinecap="round" style={{ stroke: color }} />
      {active && (
        <text
          x={mid.x}
          y={mid.y}
          fontSize={fs * 0.8}
          textAnchor="middle"
          dominantBaseline="central"
          className="mono ui-only"
          style={{ fill: C.accent }}
        >
          {door.width}"
        </text>
      )}
    </g>
  );
}

function Dim({
  o,
  a,
  b,
  at,
  fs,
  side,
  strong,
}: {
  o: 'h' | 'v';
  a: number;
  b: number;
  at: number;
  fs: number;
  side: -1 | 1;
  strong?: boolean;
}) {
  const len = b - a;
  const label = ftIn(len);
  const fits = len > label.length * fs * 0.62 + fs * 0.4;
  const t = fs * 0.35;
  const P = (along: number, n: number) => (o === 'h' ? [along, n] : [n, along]);
  const [x1, y1] = P(a, at);
  const [x2, y2] = P(b, at);
  const tick = (along: number) => {
    const [cx, cy] = P(along, at);
    return <line key={along} x1={cx - t} y1={cy + t} x2={cx + t} y2={cy - t} strokeWidth={0.9} />;
  };
  const ext = (along: number) => {
    const [ex1, ey1] = P(along, at - side * fs * 0.6);
    const [ex2, ey2] = P(along, at + side * t * 1.5);
    return <line key={`e${along}`} x1={ex1} y1={ey1} x2={ex2} y2={ey2} strokeWidth={0.4} />;
  };
  const [tx, ty] = P((a + b) / 2, at + side * fs * 0.75);
  return (
    <g style={{ stroke: C.dim, pointerEvents: 'none' }}>
      <line x1={x1} y1={y1} x2={x2} y2={y2} strokeWidth={0.5} />
      {ext(a)}
      {ext(b)}
      {tick(a)}
      {tick(b)}
      {fits && (
        <text
          x={tx}
          y={ty}
          fontSize={fs}
          textAnchor="middle"
          dominantBaseline="central"
          fontWeight={strong ? 600 : 400}
          className="mono"
          transform={o === 'v' ? `rotate(-90 ${tx} ${ty})` : undefined}
          style={{ fill: strong ? C.ink : C.dim, stroke: 'none' }}
        >
          {label}
        </text>
      )}
    </g>
  );
}
