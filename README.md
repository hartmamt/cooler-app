# Walk-In Designer

A browser tool for laying out a walk-in cooler or freezer: set the outside size, split it into
compartments with partition walls, place 36", 48" or 54" doors, label each compartment, and copy a
plain-text spec for a quote request. It has a 2D plan with architectural dimensions and a 3D view
you can orbit.

Originally started in 2017 as a design tool for Polar King walk-ins. This is a ground-up rewrite.

## Run it

```bash
npm install
npm run dev
```

Other scripts: `npm test` (geometry tests), `npm run build` (type-check and production build to `dist/`).

## Using it

- **Select** a compartment, wall, door or label by clicking it (in either view).
- **Drag** partition walls, doors and labels in the plan. Arrow keys nudge 1" (Shift: 6").
- **Delete / Backspace** removes the selection; **Ctrl+Z / Ctrl+Shift+Z** undo and redo.
- The layout is saved in the browser automatically. Old `?Config=4` / `?Config=5` links still load
  the matching starting layouts.

## How it works

Everything is stored in whole inches (`src/model/types.ts`). A single function, `validate()` in
`src/model/geometry.ts`, defines what a buildable layout is:

- parallel walls stay at least 3' apart and interior walls always end on another wall;
- doors stay on their wall, clear of corners, junctions and each other;
- a door's swing can't hit a wall or another door's swing.

Every edit, including each step of a drag, is checked against it, so a dragged wall or door stops
at the obstacle instead of passing through it. Compartments are found by flood-filling the grid
that the wall lines form. The plan (`Plan.tsx`) is SVG with inches as the coordinate system, and
the 3D view (`View3D.tsx`) is three.js built from the same layout.

Building with `VITE_ARTIFACT=1` hides the PNG/SVG download buttons for hosts that block downloads.
