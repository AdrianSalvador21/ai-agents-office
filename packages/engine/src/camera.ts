// Camera and controls: orthographic isometric view that eases towards a goal; zoom to the cursor (wheel, pinch, +/-),
// pan with inertia (drag, WASD/arrows), Q/E rotate, double-click a room, the room chips toolbar, cutaway walls, and
// character selection (the camera follows the selected character; clicking the boss toggles following him).
import * as THREE from 'three';
import type { Characters } from './characters.ts';
import { BOSS_ID } from './characters.ts';
import type { Ctx } from './ctx.ts';
import { PI, clamp } from './util.ts';

const HMIN = 2.4, HMAX = 55, DIST = 60, PAN = 85;

export interface View { tx: number; tz: number; h: number; ang: number }

export interface CameraControls {
  view: View;
  focusRoom(id: string): void;
  rotate(dir: number): void;
  lookAt(x: number, z: number, h?: number): void;
  select(id: string | null): void;
  /** Click on a character (or its name tag): selects it, or follows the boss. */
  emitSelect(id: string): void;
  selected(): string | null;
  following(): string | null;
  onSelect(fn: ((id: string | null) => void) | null): void;
  resize(): void;
  /** Builds the chips toolbar (rotate, zoom, rooms) inside the container. */
  buildChips(): HTMLElement;
  bindControls(): void;
  /** Follow, inertia, easing, cutaway and the camera matrices for this frame. */
  step(dt: number): void;
  dispose(): void;
}

export function createCamera(o: {
  ctx: Ctx; camera: THREE.OrthographicCamera; renderer: THREE.WebGLRenderer; container: HTMLElement; chars: () => Characters['chars'];
  occlusion(cx: number, cz: number, gx: number, gz: number): void;
}): CameraControls {
  const { ctx, camera, renderer, container } = o; const { reduced } = ctx; const { rooms, roomAt } = ctx.layout;
  const view: View = { tx: 0, tz: 0.5, h: 18, ang: PI / 4 };
  const goal: View = { tx: 0, tz: 0.5, h: 18, ang: PI / 4 };
  let follow: string | null = null, aspect = 1, resized = false, currentChip: string | null = 'all';
  let chipsEl: HTMLElement | null = null;
  let selected: string | null = null, selectHandler: ((id: string | null) => void) | null = null;
  const vel = { x: 0, z: 0 }; // pan inertia (world units / s)
  const offs: (() => void)[] = [];

  function fitAll() { return { tx: 0, tz: 0.6, h: clamp(Math.max(11, 20 / aspect), HMIN, HMAX) }; }
  function fitRoom(id: string) { const r = rooms[id]; const s = (r.x1 - r.x0 + r.z1 - r.z0) * 0.3536; return { tx: r.cx, tz: r.cz, h: clamp(Math.max(s * 0.62 + 1.2, (s + 0.8) / aspect), HMIN, HMAX) }; }
  function markChip() { if (chipsEl) chipsEl.querySelectorAll<HTMLElement>('[data-room]').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.room === currentChip))); }
  function focusRoom(id: string) { if (id !== 'all' && !rooms[id]) return; follow = null; currentChip = id; Object.assign(goal, id === 'all' ? fitAll() : fitRoom(id)); markChip(); }
  function rotate(dir: number) { goal.ang += dir * PI / 2; }
  function applyCamera() {
    camera.position.set(view.tx + Math.sin(view.ang) * DIST, DIST * 0.66, view.tz + Math.cos(view.ang) * DIST);
    camera.lookAt(view.tx, 0.6, view.tz);
    camera.left = -view.h * aspect; camera.right = view.h * aspect; camera.top = view.h; camera.bottom = -view.h;
    camera.updateProjectionMatrix();
  }
  function updateCutaway(dt: number) {
    const cx = Math.sin(view.ang), cz = Math.cos(view.ang);
    const gx = Math.sin(goal.ang), gz = Math.cos(goal.ang);
    o.occlusion(cx, cz, gx, gz);
    for (const w of ctx.cutaway) {
      const facing = w.out[0] * cx + w.out[1] * cz > 0.2;
      const target = facing ? 0.1 : 1;
      w.k += (target - w.k) * (reduced ? 1 : 1 - Math.exp(-dt * 8));
      w.wall.scale.y = w.k; w.mount.visible = w.k > 0.6;
    }
  }
  function resize() {
    const w = container.clientWidth, h = container.clientHeight; if (!w || !h) return;
    const pxScale = Math.max(1, Math.floor(h / 380));
    renderer.setSize(Math.max(1, Math.floor(w / pxScale)), Math.max(1, Math.floor(h / pxScale)), false);
    aspect = w / h;
    if (!resized || currentChip === 'all') Object.assign(goal, fitAll()); else if (currentChip) Object.assign(goal, fitRoom(currentChip));
    if (!resized) Object.assign(view, goal);
    resized = true;
  }
  const ground = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
  const ray = new THREE.Raycaster(), ndc = new THREE.Vector2(), hitP = new THREE.Vector3();
  type Pt = { clientX: number; clientY: number };
  function toNdc(e: Pt) { const r = renderer.domElement.getBoundingClientRect(); ndc.set(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1); return ndc; }
  function groundAt(e: Pt) { ray.setFromCamera(toNdc(e), camera); return ray.ray.intersectPlane(ground, hitP) ? hitP.clone() : null; }
  // Zoom keeping the ground point under the cursor in place (ortho camera: target moves toward it).
  function zoomAt(e: Pt | null, newH: number, immediate?: boolean) {
    follow = null; currentChip = null; markChip();
    const p = e ? groundAt(e) : null; const r = newH / goal.h;
    if (p) { goal.tx = clamp(p.x + (goal.tx - p.x) * r, -PAN, PAN); goal.tz = clamp(p.z + (goal.tz - p.z) * r, -PAN, PAN); }
    goal.h = newH;
    if (immediate) { view.tx = goal.tx; view.tz = goal.tz; view.h = goal.h; }
  }
  function zoomBy(f: number) { zoomAt(null, clamp(goal.h * f, HMIN, HMAX)); }
  // Pan in screen directions (right/up), whatever the rotation.
  function panScreen(rx: number, ry: number, amount: number) {
    follow = null; currentChip = null; markChip();
    const a = goal.ang; const rightX = Math.cos(a), rightZ = -Math.sin(a), upX = -Math.sin(a), upZ = -Math.cos(a);
    goal.tx = clamp(goal.tx + (rightX * rx + upX * ry) * amount, -PAN, PAN);
    goal.tz = clamp(goal.tz + (rightZ * rx + upZ * ry) * amount, -PAN, PAN);
  }
  function bindControls() {
    const el = renderer.domElement; const pts = new Map<number, PointerEvent>(); let drag: { x: number; y: number; g: THREE.Vector3 | null; lt: number } | null = null, pinch: { d: number; h: number } | null = null, moved = false;
    el.addEventListener('pointerdown', (e) => {
      el.setPointerCapture(e.pointerId); pts.set(e.pointerId, e); moved = false;
      if (pts.size === 1) { drag = { x: e.clientX, y: e.clientY, g: groundAt(e), lt: performance.now() }; vel.x = vel.z = 0; }
      if (pts.size === 2) { const [a, b] = [...pts.values()]; pinch = { d: Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY), h: goal.h }; drag = null; }
    });
    el.addEventListener('pointermove', (e) => {
      if (!pts.has(e.pointerId)) return; pts.set(e.pointerId, e);
      if (pinch && pts.size === 2) {
        const [a, b] = [...pts.values()]; const d = Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY);
        zoomAt({ clientX: (a.clientX + b.clientX) / 2, clientY: (a.clientY + b.clientY) / 2 }, clamp(pinch.h * pinch.d / Math.max(d, 1), HMIN, HMAX), true);
        moved = true; return;
      }
      if (!drag) return;
      if (!moved && Math.hypot(e.clientX - drag.x, e.clientY - drag.y) < 3) return;
      moved = true; follow = null; currentChip = null; markChip(); el.classList.add('dragging');
      applyCamera(); const g = groundAt(e);
      if (g && drag.g) {
        const nx = clamp(view.tx + drag.g.x - g.x, -PAN, PAN), nz = clamp(view.tz + drag.g.z - g.z, -PAN, PAN);
        const now = performance.now(), dts = Math.max(0.008, (now - drag.lt) / 1000); drag.lt = now;
        vel.x = vel.x * 0.6 + ((nx - view.tx) / dts) * 0.4; vel.z = vel.z * 0.6 + ((nz - view.tz) / dts) * 0.4;
        goal.tx = view.tx = nx; goal.tz = view.tz = nz;
      }
    });
    const end = (e: PointerEvent) => {
      pts.delete(e.pointerId); if (pts.size < 2) pinch = null;
      if (!pts.size) { if (!drag || performance.now() - drag.lt > 90) vel.x = vel.z = 0; drag = null; el.classList.remove('dragging'); }
    };
    el.addEventListener('pointerup', end); el.addEventListener('pointercancel', end);
    el.addEventListener('wheel', (e) => {
      e.preventDefault();
      const dy = e.deltaMode === 1 ? e.deltaY * 16 : e.deltaMode === 2 ? e.deltaY * 400 : e.deltaY;
      zoomAt(e, clamp(goal.h * Math.exp(clamp(dy, -240, 240) * 0.0022), HMIN, HMAX));
    }, { passive: false });
    el.addEventListener('click', (e) => {
      if (moved) return; ray.setFromCamera(toNdc(e), camera);
      let hit: string | null = null, best = Infinity;
      for (const c of Object.values(o.chars())) { const i = ray.intersectObject(c.parts.root, true)[0]; if (i && i.distance < best) { best = i.distance; hit = c.id; } }
      if (hit) emitSelect(hit);
    });
    el.addEventListener('dblclick', (e) => { const g = groundAt(e); if (!g) return; const id = roomAt(g.x, g.z); if (rooms[id]) focusRoom(id); });
    const onKey = (e: KeyboardEvent) => {
      const tgt = e.target as HTMLElement | null;
      if (tgt && tgt.tagName && /input|textarea|select/i.test(tgt.tagName)) return;
      if (e.altKey || e.ctrlKey || e.metaKey) return;
      if (e.key === 'q' || e.key === 'Q') rotate(-1); if (e.key === 'e' || e.key === 'E') rotate(1);
      const k = e.key.toLowerCase();
      const dir = ({ arrowup: [0, 1], w: [0, 1], arrowdown: [0, -1], s: [0, -1], arrowleft: [-1, 0], a: [-1, 0], arrowright: [1, 0], d: [1, 0] } as Record<string, [number, number]>)[k];
      if (dir && container.matches(':hover')) { e.preventDefault(); panScreen(dir[0], dir[1], goal.h * 0.12); }
      if (k === '+' || k === '=') zoomBy(0.8); if (k === '-' || k === '_') zoomBy(1.25);
    };
    window.addEventListener('keydown', onKey); offs.push(() => window.removeEventListener('keydown', onKey));
  }
  function buildChips() {
    const el = chipsEl = document.createElement('div'); el.className = 'room-chips'; el.setAttribute('role', 'toolbar'); el.setAttribute('aria-label', 'Vista de la oficina');
    el.innerHTML = '<button type="button" class="rot" data-rot="-1" title="Girar a la izquierda (Q)" aria-label="Girar a la izquierda">⟲</button><button type="button" class="rot" data-rot="1" title="Girar a la derecha (E)" aria-label="Girar a la derecha">⟳</button><button type="button" class="rot" data-zoom="0.7" title="Acercar (+)" aria-label="Acercar">+</button><button type="button" class="rot" data-zoom="1.43" title="Alejar (−)" aria-label="Alejar">−</button>';
    for (const [id, l] of [['all', 'Todo'], ...Object.entries(rooms).map(([rid, r]) => [rid, r.short])]) {
      const b = document.createElement('button'); b.type = 'button'; b.dataset.room = id; b.textContent = l; el.appendChild(b);
    }
    el.addEventListener('click', (e) => {
      const t = e.target as HTMLElement;
      const r = t.closest<HTMLElement>('[data-rot]'); if (r) { rotate(Number(r.dataset.rot)); return; }
      const z = t.closest<HTMLElement>('[data-zoom]'); if (z) { zoomBy(Number(z.dataset.zoom)); return; }
      const b = t.closest<HTMLElement>('[data-room]'); if (b) focusRoom(b.dataset.room!);
    });
    container.appendChild(el); markChip();
    return el;
  }
  const followH = () => clamp(Math.max(4.5, 6 / aspect), HMIN, HMAX);
  function emitSelect(id: string) {
    if (id === BOSS_ID) { follow = follow === BOSS_ID ? null : BOSS_ID; if (follow) goal.h = Math.min(goal.h, followH()); currentChip = null; markChip(); return; }
    select(selected === id ? null : id); if (selectHandler) selectHandler(selected);
  }
  function select(id: string | null) {
    const chars = o.chars();
    selected = id || null;
    for (const c of Object.values(chars)) c.el.classList.toggle('selected', c.id === selected);
    if (selected && chars[selected]) { follow = selected; goal.h = Math.min(goal.h, followH()); currentChip = null; markChip(); }
    else if (follow !== BOSS_ID) follow = null;
  }
  function step(dt: number) {
    const chars = o.chars();
    if (follow && chars[follow]) { const p = chars[follow].parts.root.position; goal.tx = p.x; goal.tz = p.z; }
    if (!reduced && (Math.abs(vel.x) + Math.abs(vel.z)) > 0.05) {
      goal.tx = clamp(goal.tx + vel.x * dt, -PAN, PAN); goal.tz = clamp(goal.tz + vel.z * dt, -PAN, PAN);
      const damp = Math.exp(-dt * 4.5); vel.x *= damp; vel.z *= damp;
    } else { vel.x = vel.z = 0; }
    const k = reduced ? 1 : 1 - Math.exp(-dt * 9);
    view.tx += (goal.tx - view.tx) * k; view.tz += (goal.tz - view.tz) * k; view.h += (goal.h - view.h) * k; view.ang += (goal.ang - view.ang) * k;
    updateCutaway(dt); applyCamera();
  }
  return {
    view, focusRoom, rotate, select, emitSelect, resize, buildChips, bindControls, step,
    lookAt(x, z, h) { follow = null; currentChip = null; markChip(); goal.tx = x; goal.tz = z; if (h) goal.h = clamp(h, HMIN, HMAX); },
    selected: () => selected, following: () => follow,
    onSelect(fn) { selectHandler = fn; },
    dispose: () => offs.forEach((f) => f()),
  };
}
