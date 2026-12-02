import { useCallback, useEffect, useMemo, useReducer, useRef, useState, type FormEvent } from 'react';
import { Plan, type PlanHandle } from './components/Plan';
import { View3D } from './components/View3D';
import { exportPng, exportSvg } from './export';
import {
  DOOR_SIZES,
  MAX_SIZE,
  MIN_SIZE,
  addDoor,
  ftIn,
  inwardSwing,
  largestRoom,
  newId,
  removeWall,
  resize,
  roomAt,
  rooms as computeRooms,
  seek,
  splitRoom,
  updateDoor,
  validate,
  wallById,
  withDoorAt,
  withWallAt,
  WALL_T,
} from './model/geometry';
import { LABEL_PRESETS, OPTIONS, PRESETS, presetFromUrl } from './model/presets';
import { describeDoor, roomName, summarize, wallName } from './model/summary';
import type { Layout, Room, Selection } from './model/types';

const STORAGE_KEY = 'walkin-designer-layout-v1';
const CAN_DOWNLOAD = !import.meta.env.VITE_ARTIFACT;

/* ---------- undo history ---------- */

interface History {
  past: Layout[];
  present: Layout;
  future: Layout[];
}
type HAction =
  | { type: 'set'; layout: Layout }
  | { type: 'preview'; layout: Layout }
  | { type: 'commit'; base: Layout }
  | { type: 'undo' }
  | { type: 'redo' };

function historyReducer(h: History, a: HAction): History {
  switch (a.type) {
    case 'set':
      return { past: [...h.past.slice(-99), h.present], present: a.layout, future: [] };
    case 'preview':
      return { ...h, present: a.layout };
    case 'commit':
      return { past: [...h.past.slice(-99), a.base], present: h.present, future: [] };
    case 'undo':
      if (!h.past.length) return h;
      return { past: h.past.slice(0, -1), present: h.past[h.past.length - 1], future: [h.present, ...h.future] };
    case 'redo':
      if (!h.future.length) return h;
      return { past: [...h.past, h.present], present: h.future[0], future: h.future.slice(1) };
  }
}

function initialLayout(): Layout {
  const fromUrl = presetFromUrl();
  if (fromUrl) return fromUrl;
  try {
    const saved = localStorage.getItem(STORAGE_KEY);
    if (saved) {
      const l = JSON.parse(saved) as Layout;
      if (l && Array.isArray(l.walls) && validate(l) === null) return l;
    }
  } catch {
    /* storage unavailable: fall through */
  }
  return PRESETS[1].build();
}

/* ---------- app ---------- */

export default function App() {
  const [hist, dispatch] = useReducer(historyReducer, undefined, () => ({
    past: [],
    present: initialLayout(),
    future: [],
  }));
  const layout = hist.present;
  const [selection, setSelection] = useState<Selection>(null);
  const [notice, setNotice] = useState<{ text: string; tone: 'error' | 'ok' } | null>(null);
  const [confirmReset, setConfirmReset] = useState<string | null>(null);
  const [view, setView] = useState<'plan' | '3d'>('plan');
  const planRef = useRef<PlanHandle>(null);
  const allRooms = useMemo(() => computeRooms(layout), [layout]);

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(layout));
    } catch {
      /* ignore */
    }
  }, [layout]);

  useEffect(() => {
    if (!notice) return;
    const t = setTimeout(() => setNotice(null), 4000);
    return () => clearTimeout(t);
  }, [notice]);

  const fail = (text: string) => setNotice({ text, tone: 'error' });
  const apply = (l: Layout | null | string, err = 'There is no room for that.') => {
    if (l === null) return fail(err), false;
    if (typeof l === 'string') return fail(l), false;
    dispatch({ type: 'set', layout: l });
    return true;
  };

  // Drop a selection that no longer exists (after undo, delete...)
  useEffect(() => {
    if (!selection || selection.kind === 'room') return;
    const exists =
      selection.kind === 'wall'
        ? layout.walls.some(w => w.id === selection.id)
        : selection.kind === 'door'
          ? layout.doors.some(d => d.id === selection.id)
          : layout.labels.some(l => l.id === selection.id);
    if (!exists) setSelection(null);
  }, [layout, selection]);

  const selWall = selection?.kind === 'wall' ? wallById(layout, selection.id) : undefined;
  const selDoor = selection?.kind === 'door' ? layout.doors.find(d => d.id === selection.id) : undefined;
  const selLabel = selection?.kind === 'label' ? layout.labels.find(l => l.id === selection.id) : undefined;
  const selRoom = selection?.kind === 'room' ? roomAt(allRooms, selection.x, selection.y) : undefined;

  /** The room tools act on: the selected room, the room around the selection, or the biggest. */
  const targetRoom = (): Room | undefined => {
    if (selRoom) return selRoom;
    if (selLabel) return roomAt(allRooms, selLabel.x, selLabel.y) ?? largestRoom(allRooms);
    return largestRoom(allRooms);
  };

  /* ---------- commands ---------- */

  const doAddDoor = (width: number) => {
    const wallId = selWall?.id ?? (selDoor ? selDoor.wallId : 'bottom');
    const next = addDoor(layout, wallId, width);
    if (apply(next, `A ${width}" door doesn't fit on the ${wallName(layout, wallId)}. Try a smaller door or another wall.`)) {
      const added = next!.doors[next!.doors.length - 1];
      setSelection({ kind: 'door', id: added.id });
    }
  };

  const doAddWall = (o: 'h' | 'v') => {
    const room = targetRoom();
    if (!room) return;
    const next = splitRoom(layout, room, o);
    const span = o === 'v' ? room.x1 - room.x0 : room.y1 - room.y0;
    if (apply(next, `That compartment is ${ftIn(span)} ${o === 'v' ? 'long' : 'wide'}; it needs at least 6' to split.`)) {
      const added = next!.walls[next!.walls.length - 1];
      setSelection({ kind: 'wall', id: added.id });
    }
  };

  const doAddLabel = (text: string) => {
    const room = targetRoom();
    if (!room) return;
    const id = newId('l');
    dispatch({
      type: 'set',
      layout: {
        ...layout,
        labels: [...layout.labels, { id, text, x: Math.round((room.x0 + room.x1) / 2), y: Math.round((room.y0 + room.y1) / 2) }],
      },
    });
    setSelection({ kind: 'label', id });
  };

  const doDelete = useCallback(() => {
    if (selection?.kind === 'door') {
      dispatch({ type: 'set', layout: { ...layout, doors: layout.doors.filter(d => d.id !== selection.id) } });
    } else if (selection?.kind === 'label') {
      dispatch({ type: 'set', layout: { ...layout, labels: layout.labels.filter(l => l.id !== selection.id) } });
    } else if (selection?.kind === 'wall') {
      if (apply(removeWall(layout, selection.id))) setSelection(null);
      return;
    } else return;
    setSelection(null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [layout, selection]);

  const nudge = useCallback(
    (dx: number, dy: number) => {
      if (selection?.kind === 'wall') {
        const w = wallById(layout, selection.id);
        if (!w || w.exterior) return;
        const delta = w.o === 'h' ? dy : dx;
        if (!delta) return;
        const next = seek(w.pos, w.pos + delta, v => withWallAt(layout, w.id, v));
        if (next && next !== layout) dispatch({ type: 'set', layout: next });
      } else if (selection?.kind === 'door') {
        const d = layout.doors.find(x => x.id === selection.id);
        const host = d && wallById(layout, d.wallId);
        if (!d || !host) return;
        const delta = host.o === 'h' ? dx : dy;
        if (!delta) return;
        const next = seek(d.offset, d.offset + delta, v => withDoorAt(layout, d.id, v));
        if (next && next.doors.find(x => x.id === d.id)!.offset !== d.offset) dispatch({ type: 'set', layout: next });
      } else if (selection?.kind === 'label') {
        dispatch({
          type: 'set',
          layout: {
            ...layout,
            labels: layout.labels.map(l => (l.id === selection.id ? { ...l, x: l.x + dx, y: l.y + dy } : l)),
          },
        });
      }
    },
    [layout, selection]
  );

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement;
      if (t.closest('input, textarea, select')) return;
      const mod = e.metaKey || e.ctrlKey;
      if (mod && e.key.toLowerCase() === 'z') {
        e.preventDefault();
        dispatch({ type: e.shiftKey ? 'redo' : 'undo' });
      } else if (mod && e.key.toLowerCase() === 'y') {
        e.preventDefault();
        dispatch({ type: 'redo' });
      } else if (e.key === 'Delete' || e.key === 'Backspace') {
        e.preventDefault();
        doDelete();
      } else if (e.key === 'Escape') {
        setSelection(null);
      } else if (e.key.startsWith('Arrow') && selection && selection.kind !== 'room') {
        e.preventDefault();
        const step = e.shiftKey ? 6 : 1;
        const dx = e.key === 'ArrowLeft' ? -step : e.key === 'ArrowRight' ? step : 0;
        const dy = e.key === 'ArrowUp' ? -step : e.key === 'ArrowDown' ? step : 0;
        nudge(dx, dy);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [doDelete, nudge, selection]);

  const loadPreset = (id: string) => {
    const p = PRESETS.find(x => x.id === id);
    if (!p) return;
    dispatch({ type: 'set', layout: p.build() });
    setSelection(null);
    setConfirmReset(null);
  };

  const copySummary = async () => {
    const text = summarize(layout);
    try {
      await navigator.clipboard.writeText(text);
      setNotice({ text: 'Spec copied to the clipboard.', tone: 'ok' });
    } catch {
      const el = document.getElementById('summary-text') as HTMLTextAreaElement | null;
      el?.select();
      setNotice({ text: 'Copy was blocked here. The spec is selected; press Ctrl+C to copy it.', tone: 'error' });
    }
  };

  /* ---------- render ---------- */

  return (
    <div className="app">
      <header className="topbar">
        <div className="brand">
          <svg viewBox="0 0 24 24" aria-hidden="true">
            <rect x="2.5" y="4.5" width="19" height="15" />
            <line x1="12" y1="4.5" x2="12" y2="19.5" />
          </svg>
          <div>
            <h1>Walk-In Designer</h1>
            <p>Lay out a walk-in cooler or freezer, then copy the spec for a quote.</p>
          </div>
        </div>
        <div className="actions">
          <button type="button" onClick={() => dispatch({ type: 'undo' })} disabled={!hist.past.length} title="Undo (Ctrl+Z)">
            Undo
          </button>
          <button type="button" onClick={() => dispatch({ type: 'redo' })} disabled={!hist.future.length} title="Redo (Ctrl+Shift+Z)">
            Redo
          </button>
          <label className="select">
            <span className="sr">Start from a template</span>
            <select
              id="preset"
              value=""
              onChange={e => {
                if (e.target.value) setConfirmReset(e.target.value);
              }}
            >
              <option value="">Start over…</option>
              {PRESETS.map(p => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </select>
          </label>
          {CAN_DOWNLOAD && (
            <>
              <button type="button" onClick={() => planRef.current?.svg && exportPng(planRef.current.svg, summarize(layout))}>
                Plan PNG
              </button>
              <button type="button" onClick={() => planRef.current?.svg && exportSvg(planRef.current.svg)}>
                Plan SVG
              </button>
            </>
          )}
        </div>
      </header>

      {confirmReset && (
        <div className="confirm" role="alertdialog" aria-label="Replace layout">
          <span>
            Replace your current layout with <b>{PRESETS.find(p => p.id === confirmReset)?.name}</b>? You can undo this.
          </span>
          <button type="button" className="primary" onClick={() => loadPreset(confirmReset)}>
            Replace
          </button>
          <button type="button" onClick={() => setConfirmReset(null)}>
            Cancel
          </button>
        </div>
      )}

      <main className="workspace">
        <section className="canvas">
          <div className="seg view-toggle" role="group" aria-label="View">
            <button type="button" aria-pressed={view === 'plan'} onClick={() => setView('plan')}>
              Plan
            </button>
            <button type="button" aria-pressed={view === '3d'} onClick={() => setView('3d')}>
              3D
            </button>
          </div>
          <div hidden={view !== 'plan'}>
            <Plan
              ref={planRef}
              layout={layout}
              selection={selection}
              onSelect={setSelection}
              onPreview={l => dispatch({ type: 'preview', layout: l })}
              onCommit={base => dispatch({ type: 'commit', base })}
            />
          </div>
          {view === '3d' && <View3D layout={layout} selection={selection} onSelect={setSelection} />}
          <p className="hint">
            {view === 'plan'
              ? 'Click a compartment, wall, door or label to select it. Drag partitions, doors and labels to move them. Arrow keys nudge by 1" (Shift for 6"). Delete removes the selection.'
              : 'Drag to orbit, scroll or pinch to zoom, right-drag to pan. Click a wall, door or compartment to select it; edits in the panel update the model.'}
          </p>
          {notice && (
            <div className={`toast ${notice.tone}`} role="status">
              {notice.text}
            </div>
          )}
        </section>

        <aside className="panel">
          <SizeForm layout={layout} onApply={(l, w) => apply(resize(layout, l, w))} />

          <section className="card selected">
            <h2>Selected</h2>
            {!selection && <p className="muted">Nothing selected. Click something on the plan to edit it.</p>}

            {selWall && (
              <>
                <p className="what">
                  {wallName(layout, selWall.id)[0].toUpperCase() + wallName(layout, selWall.id).slice(1)}
                  <span>{ftIn(selWall.end - selWall.start)}</span>
                </p>
                <div className="row">
                  {DOOR_SIZES.map(s => (
                    <button key={s} type="button" onClick={() => doAddDoor(s)}>
                      + {s}" door
                    </button>
                  ))}
                </div>
                {!selWall.exterior && (
                  <button type="button" className="danger" onClick={doDelete}>
                    Remove wall
                  </button>
                )}
              </>
            )}

            {selDoor && (
              <>
                <p className="what">{describeDoor(layout, selDoor)}</p>
                <div className="seg" role="group" aria-label="Door width">
                  {DOOR_SIZES.map(s => (
                    <button
                      key={s}
                      type="button"
                      aria-pressed={selDoor.width === s}
                      onClick={() => {
                        const n = updateDoor(layout, selDoor.id, { width: s });
                        apply(validate(n) ?? n, '');
                      }}
                    >
                      {s}"
                    </button>
                  ))}
                </div>
                <div className="row">
                  <button
                    type="button"
                    onClick={() => {
                      const n = updateDoor(layout, selDoor.id, { hinge: selDoor.hinge === 'start' ? 'end' : 'start' });
                      apply(validate(n) ?? n);
                    }}
                  >
                    Flip hinge
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      const n = updateDoor(layout, selDoor.id, { swing: selDoor.swing === 1 ? -1 : 1 });
                      apply(validate(n) ?? n);
                    }}
                  >
                    {(() => {
                      const host = wallById(layout, selDoor.wallId)!;
                      if (!host.exterior) return 'Swing other way';
                      return selDoor.swing === inwardSwing(host, layout) ? 'Swing out' : 'Swing in';
                    })()}
                  </button>
                </div>
                <button type="button" className="danger" onClick={doDelete}>
                  Remove door
                </button>
              </>
            )}

            {selLabel && (
              <>
                <label className="field">
                  <span>Label text</span>
                  <input
                    id="label-text"
                    value={selLabel.text}
                    maxLength={32}
                    onChange={e =>
                      dispatch({
                        type: 'set',
                        layout: {
                          ...layout,
                          labels: layout.labels.map(l => (l.id === selLabel.id ? { ...l, text: e.target.value } : l)),
                        },
                      })
                    }
                  />
                </label>
                <button type="button" className="danger" onClick={doDelete}>
                  Remove label
                </button>
              </>
            )}

            {selRoom && (
              <p className="what">
                {roomName(layout, selRoom, allRooms.indexOf(selRoom))}
                <span>
                  {ftIn(selRoom.x1 - selRoom.x0 - WALL_T)} × {ftIn(selRoom.y1 - selRoom.y0 - WALL_T)} inside
                </span>
              </p>
            )}
          </section>

          <section className="card">
            <h2>Add</h2>
            <h3>Door <small>on {selWall ? `the ${wallName(layout, selWall.id)}` : selDoor ? `the ${wallName(layout, selDoor.wallId)}` : 'the front wall'}</small></h3>
            <div className="row">
              {DOOR_SIZES.map(s => (
                <button key={s} type="button" onClick={() => doAddDoor(s)}>
                  {s}"
                </button>
              ))}
            </div>
            <h3>Partition wall <small>splits {selRoom || selLabel ? 'the selected compartment' : 'the largest compartment'}</small></h3>
            <div className="row">
              <button type="button" onClick={() => doAddWall('v')}>
                Cross wall
              </button>
              <button type="button" onClick={() => doAddWall('h')}>
                Lengthwise wall
              </button>
            </div>
            <h3>Label</h3>
            <div className="row wrap">
              {LABEL_PRESETS.map(t => (
                <button key={t} type="button" className="chip" onClick={() => doAddLabel(t)}>
                  {t}
                </button>
              ))}
            </div>
          </section>

          <section className="card">
            <h2>Options</h2>
            <div className="options">
              {OPTIONS.map((o, i) => (
                <label key={o} className="check">
                  <input
                    id={`opt-${i}`}
                    type="checkbox"
                    checked={layout.options.includes(o)}
                    onChange={e =>
                      dispatch({
                        type: 'set',
                        layout: {
                          ...layout,
                          options: e.target.checked ? [...layout.options, o] : layout.options.filter(x => x !== o),
                        },
                      })
                    }
                  />
                  <span>{o}</span>
                </label>
              ))}
            </div>
          </section>

          <section className="card">
            <div className="card-head">
              <h2>Spec</h2>
              <button type="button" className="primary" onClick={copySummary}>
                Copy spec
              </button>
            </div>
            <textarea id="summary-text" readOnly value={summarize(layout)} rows={10} />
          </section>
        </aside>
      </main>
    </div>
  );
}

function SizeForm({ layout, onApply }: { layout: Layout; onApply: (l: number, w: number) => boolean }) {
  const split = (v: number) => ({ ft: String(Math.floor(v / 12)), in: String(v % 12) });
  const [len, setLen] = useState(split(layout.length));
  const [wid, setWid] = useState(split(layout.width));
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    setLen(split(layout.length));
    setWid(split(layout.width));
  }, [layout.length, layout.width]);

  const toIn = (v: { ft: string; in: string }) => Math.round((Number(v.ft) || 0) * 12 + (Number(v.in) || 0));
  const submit = (e?: FormEvent) => {
    e?.preventDefault();
    const l = toIn(len);
    const w = toIn(wid);
    if (l === layout.length && w === layout.width) return setError(null);
    if (l < MIN_SIZE || w < MIN_SIZE || l > MAX_SIZE || w > MAX_SIZE) {
      return setError(`Each side must be between ${MIN_SIZE / 12}' and ${MAX_SIZE / 12}'.`);
    }
    setError(null);
    if (!onApply(l, w)) {
      setLen(split(layout.length));
      setWid(split(layout.width));
    }
  };

  const pair = (id: string, label: string, v: { ft: string; in: string }, set: (v: { ft: string; in: string }) => void) => (
    <div className="dim-field">
      <span>{label}</span>
      <label>
        <input id={`${id}-ft`} inputMode="numeric" value={v.ft} onChange={e => set({ ...v, ft: e.target.value })} onBlur={() => submit()} />
        <em>ft</em>
      </label>
      <label>
        <input id={`${id}-in`} inputMode="numeric" value={v.in} onChange={e => set({ ...v, in: e.target.value })} onBlur={() => submit()} />
        <em>in</em>
      </label>
    </div>
  );

  return (
    <form className="card size" onSubmit={submit}>
      <h2>Outside size</h2>
      {pair('len', 'Length', len, setLen)}
      {pair('wid', 'Width', wid, setWid)}
      <button type="submit" className="sr">Apply size</button>
      <p className="muted small">
        {Math.round((layout.length * layout.width) / 144)} sq ft footprint · 4" insulated panels
      </p>
      {error && <p className="error small">{error}</p>}
    </form>
  );
}
