import { useEffect, useRef } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { WALL_T, roomAt, rooms as computeRooms, wallById } from '../model/geometry';
import type { Layout, Selection, Wall } from '../model/types';

/** Interior clear height and door height, inches. */
const WALL_H = 90;
const DOOR_H = 80;
const OPEN_ANGLE = (70 * Math.PI) / 180;

interface Props {
  layout: Layout;
  selection: Selection;
  onSelect: (s: Selection) => void;
}

const css = (name: string, fallback: string) =>
  getComputedStyle(document.documentElement).getPropertyValue(name).trim() || fallback;

export function View3D({ layout, selection, onSelect }: Props) {
  const host = useRef<HTMLDivElement>(null);
  const ctx = useRef<{
    renderer: THREE.WebGLRenderer;
    scene: THREE.Scene;
    camera: THREE.PerspectiveCamera;
    controls: OrbitControls;
    model: THREE.Group;
    render: () => void;
    framedFor: string;
  } | null>(null);
  const onSelectRef = useRef(onSelect);
  onSelectRef.current = onSelect;
  const layoutRef = useRef(layout);
  layoutRef.current = layout;

  /* one-time scene setup */
  useEffect(() => {
    const el = host.current!;
    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({ antialias: true });
    } catch {
      el.textContent = 'This browser could not start 3D graphics (WebGL is turned off or unavailable).';
      return;
    }
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    el.appendChild(renderer.domElement);

    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera(40, 1, 10, 20000);
    const controls = new OrbitControls(camera, renderer.domElement);
    controls.maxPolarAngle = Math.PI / 2 - 0.05;
    controls.minDistance = 60;
    controls.maxDistance = 4000;

    scene.add(new THREE.HemisphereLight(0xffffff, 0x8a96a3, 1.6));
    const sun = new THREE.DirectionalLight(0xffffff, 1.6);
    sun.position.set(-300, 600, 400);
    sun.castShadow = true;
    sun.shadow.mapSize.set(2048, 2048);
    Object.assign(sun.shadow.camera, { left: -600, right: 600, top: 600, bottom: -600, near: 10, far: 2000 });
    scene.add(sun);

    const model = new THREE.Group();
    scene.add(model);

    const render = () => {
      scene.background = new THREE.Color(css('--plan-bg', '#fbfcfd'));
      renderer.render(scene, camera);
    };
    controls.addEventListener('change', render);

    const resize = () => {
      const w = el.clientWidth;
      const h = el.clientHeight;
      renderer.setSize(w, h, false);
      camera.aspect = w / Math.max(h, 1);
      camera.updateProjectionMatrix();
      render();
    };
    const ro = new ResizeObserver(resize);
    ro.observe(el);
    const mq = window.matchMedia('(prefers-color-scheme: dark)');
    mq.addEventListener('change', render);

    // click (not drag) to select
    let down: { x: number; y: number } | null = null;
    const onDown = (e: PointerEvent) => (down = { x: e.clientX, y: e.clientY });
    const onUp = (e: PointerEvent) => {
      if (!down || Math.hypot(e.clientX - down.x, e.clientY - down.y) > 4) return;
      const r = renderer.domElement.getBoundingClientRect();
      const ndc = new THREE.Vector2(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1);
      const ray = new THREE.Raycaster();
      ray.setFromCamera(ndc, camera);
      const hit = ray.intersectObjects(model.children, true)[0];
      const data = hit?.object.userData as { kind?: string; id?: string } | undefined;
      if (!hit || !data?.kind) return onSelectRef.current(null);
      if (data.kind === 'floor') {
        const l = layoutRef.current;
        const x = hit.point.x + l.length / 2;
        const y = hit.point.z + l.width / 2;
        return onSelectRef.current(roomAt(computeRooms(l), x, y) ? { kind: 'room', x, y } : null);
      }
      onSelectRef.current({ kind: data.kind as 'wall' | 'door' | 'label', id: data.id! });
    };
    renderer.domElement.addEventListener('pointerdown', onDown);
    renderer.domElement.addEventListener('pointerup', onUp);

    ctx.current = { renderer, scene, camera, controls, model, render, framedFor: '' };
    resize();

    return () => {
      ro.disconnect();
      mq.removeEventListener('change', render);
      controls.dispose();
      disposeGroup(model);
      renderer.dispose();
      renderer.domElement.remove();
      ctx.current = null;
    };
  }, []);

  /* rebuild the model whenever the layout or selection changes */
  useEffect(() => {
    const c = ctx.current;
    if (!c) return;
    disposeGroup(c.model);
    buildModel(c.model, layout, selection);

    // re-frame the camera only when the outside size changes
    const key = `${layout.length}x${layout.width}`;
    if (c.framedFor !== key) {
      const S = Math.max(layout.length, layout.width);
      c.camera.position.set(layout.length * 0.35, S * 0.95, layout.width * 0.5 + S * 0.95);
      c.controls.target.set(0, 0, 0);
      c.controls.update();
      c.framedFor = key;
    }
    c.render();
  }, [layout, selection]);

  return <div ref={host} className="view3d" />;
}

function disposeGroup(g: THREE.Group) {
  g.traverse(o => {
    if (o instanceof THREE.Mesh || o instanceof THREE.Sprite) {
      o.geometry.dispose();
      const mats = Array.isArray(o.material) ? o.material : [o.material];
      mats.forEach(m => {
        (m as THREE.MeshStandardMaterial).map?.dispose();
        m.dispose();
      });
    }
  });
  g.clear();
}

function buildModel(group: THREE.Group, layout: Layout, selection: Selection) {
  const ox = -layout.length / 2;
  const oz = -layout.width / 2;
  const accent = new THREE.Color(css('--accent', '#1f5fd1'));
  const isSel = (kind: string, id: string) => selection != null && 'id' in selection && selection.kind === kind && selection.id === id;

  const exteriorMat = new THREE.MeshStandardMaterial({ color: 0xf3f5f7, roughness: 0.55 });
  const interiorMat = new THREE.MeshStandardMaterial({ color: 0xdfe6ee, roughness: 0.6 });
  const selMat = new THREE.MeshStandardMaterial({ color: accent, roughness: 0.5 });
  const doorMat = new THREE.MeshStandardMaterial({ color: 0xc9d3de, roughness: 0.4, metalness: 0.1 });
  const doorSelMat = new THREE.MeshStandardMaterial({ color: accent, roughness: 0.4 });

  const box = (w: number, h: number, d: number, mat: THREE.Material, x: number, y: number, z: number, data?: object) => {
    const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
    m.position.set(x + ox, y, z + oz);
    m.castShadow = true;
    m.receiveShadow = true;
    if (data) m.userData = data;
    group.add(m);
    return m;
  };

  // floor (and a slab edge so it reads as a raised unit)
  const floor = box(layout.length + WALL_T, 4, layout.width + WALL_T, new THREE.MeshStandardMaterial({ color: 0xb8c2cc, roughness: 0.85 }), layout.length / 2, -2, layout.width / 2, { kind: 'floor' });
  floor.castShadow = false;

  // ground
  const ground = new THREE.Mesh(
    new THREE.CircleGeometry(Math.max(layout.length, layout.width) * 2, 64),
    new THREE.ShadowMaterial({ opacity: 0.18 })
  );
  ground.rotation.x = -Math.PI / 2;
  ground.position.y = -4;
  ground.receiveShadow = true;
  group.add(ground);

  for (const w of layout.walls) {
    const mat = isSel('wall', w.id) ? selMat : w.exterior ? exteriorMat : interiorMat;
    const openings = layout.doors
      .filter(d => d.wallId === w.id)
      .map(d => [d.offset, d.offset + d.width] as const)
      .sort((a, b) => a[0] - b[0]);
    // solid runs between openings; headers above each opening
    let cursor = w.start;
    const runs: Array<[number, number]> = [];
    for (const [lo, hi] of openings) {
      runs.push([cursor, lo]);
      cursor = hi;
    }
    runs.push([cursor, w.end]);
    for (const [a0, b0] of runs) {
      const a = a0 === w.start ? a0 - WALL_T / 2 : a0;
      const b = b0 === w.end ? b0 + WALL_T / 2 : b0;
      if (b - a <= 0) continue;
      wallBox(w, a, b, 0, WALL_H, mat);
    }
    for (const [lo, hi] of openings) wallBox(w, lo, hi, DOOR_H, WALL_H, mat);
  }

  function wallBox(w: Wall, a: number, b: number, y0: number, y1: number, mat: THREE.Material) {
    const len = b - a;
    const mid = (a + b) / 2;
    const h = y1 - y0;
    const data = { kind: 'wall', id: w.id };
    if (w.o === 'h') box(len, h, WALL_T, mat, mid, y0 + h / 2, w.pos, data);
    else box(WALL_T, h, len, mat, w.pos, y0 + h / 2, mid, data);
  }

  // door leaves, shown partly open toward their swing side
  for (const d of layout.doors) {
    const hw = wallById(layout, d.wallId);
    if (!hw) continue;
    const hingeAt = d.hinge === 'start' ? d.offset : d.offset + d.width;
    const dir = d.hinge === 'start' ? 1 : -1; // leaf extends toward the other jamb when closed
    const pivot = new THREE.Group();
    const leaf = new THREE.Mesh(new THREE.BoxGeometry(d.width - 1, DOOR_H - 1, 2.5), isSel('door', d.id) ? doorSelMat : doorMat);
    leaf.castShadow = true;
    leaf.userData = { kind: 'door', id: d.id };
    leaf.position.set((dir * d.width) / 2, DOOR_H / 2, 0);
    pivot.add(leaf);
    // handle
    const handle = new THREE.Mesh(new THREE.BoxGeometry(1.5, 10, 4), new THREE.MeshStandardMaterial({ color: 0x5b6672, metalness: 0.6, roughness: 0.3 }));
    handle.position.set(dir * (d.width - 5), 40, 0);
    handle.userData = { kind: 'door', id: d.id };
    pivot.add(handle);

    // angle that swings the free edge toward the swing side
    const swingSign = d.swing;
    if (hw.o === 'h') {
      pivot.position.set(hingeAt + ox, 0, hw.pos + oz);
      // rotating about +y by θ moves +x toward -z
      pivot.rotation.y = -dir * swingSign * OPEN_ANGLE;
    } else {
      pivot.position.set(hw.pos + ox, 0, hingeAt + oz);
      pivot.rotation.y = -Math.PI / 2; // leaf now runs along +z
      pivot.rotation.y += dir * swingSign * OPEN_ANGLE;
    }
    group.add(pivot);
  }

  // labels as floating signs
  for (const l of layout.labels) {
    const canvas = document.createElement('canvas');
    const ctx2 = canvas.getContext('2d');
    if (!ctx2) continue;
    const fontPx = 64;
    ctx2.font = `600 ${fontPx}px "IBM Plex Sans", Arial, sans-serif`;
    const tw = ctx2.measureText(l.text).width;
    canvas.width = Math.ceil(tw + 64);
    canvas.height = 112;
    ctx2.font = `600 ${fontPx}px "IBM Plex Sans", Arial, sans-serif`;
    ctx2.fillStyle = isSel('label', l.id) ? `#${accent.getHexString()}` : '#18222f';
    ctx2.beginPath();
    ctx2.roundRect(0, 0, canvas.width, canvas.height, 20);
    ctx2.fill();
    ctx2.fillStyle = '#ffffff';
    ctx2.textBaseline = 'middle';
    ctx2.fillText(l.text, 32, canvas.height / 2 + 4);
    const tex = new THREE.CanvasTexture(canvas);
    tex.colorSpace = THREE.SRGBColorSpace;
    const sprite = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, depthTest: false }));
    const scale = 0.13;
    sprite.scale.set(canvas.width * scale, canvas.height * scale, 1);
    sprite.position.set(l.x + ox, WALL_H + 14, l.y + oz);
    sprite.renderOrder = 10;
    sprite.userData = { kind: 'label', id: l.id };
    group.add(sprite);
  }
}
