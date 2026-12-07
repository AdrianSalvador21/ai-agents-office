// HTML labels over the 3D view: room signs (and extra signs such as the library) when zoomed in, and the characters'
// name tags (name + role always visible; the bubble hides when zoomed out unless selected), de-overlapped per frame.
import * as THREE from 'three';
import type { Char } from './characters.ts';
import { BOSS_ID } from './characters.ts';
import type { Ctx } from './ctx.ts';

export interface Labels {
  place(chars: Record<string, Char>, viewH: number, selected: string | null, follow: string | null): void;
}

export function createLabels(ctx: Ctx, o: { container: HTMLElement; labelsEl: HTMLElement; camera: THREE.Camera; focusRoom(id: string): void }): Labels {
  const { container, labelsEl, camera } = o;
  const signs: { el: HTMLElement; pos: THREE.Vector3 }[] = [];
  for (const [id, r] of Object.entries(ctx.layout.rooms)) {
    const el = document.createElement('button'); el.type = 'button'; el.className = 'room-sign'; el.textContent = r.name;
    el.addEventListener('click', () => o.focusRoom(id)); labelsEl.appendChild(el);
    signs.push({ el, pos: new THREE.Vector3(r.door + 1.6, 2.45, r.back ? -1 : 1) });
  }
  for (const s of ctx.extraSigns) {
    const el = document.createElement('button'); el.type = 'button'; el.className = s.className; el.textContent = s.text;
    if (s.title) el.title = s.title;
    el.addEventListener('click', (e) => { e.stopPropagation(); s.onClick(); });
    labelsEl.appendChild(el);
    signs.push({ el, pos: s.pos });
  }
  const v = new THREE.Vector3();
  function place(chars: Record<string, Char>, viewH: number, selected: string | null, follow: string | null) {
    const w = container.clientWidth, h = container.clientHeight; const compact = viewH > 9;
    const boxes: { c: Char; x: number; y: number; w: number; h: number }[] = [];
    for (const c of Object.values(chars)) {
      const pp = c.parts.root.position; v.set(pp.x, 1.95 + c.parts.body.position.y * 0.82, pp.z).project(camera);
      const x = (v.x * 0.5 + 0.5) * w, y = (-v.y * 0.5 + 0.5) * h;
      const off = x < -60 || x > w + 60 || y < -20 || y > h + 80; c.el.hidden = off; if (off) continue;
      c.el.classList.toggle('compact', compact && c.id !== selected && !(c.id === BOSS_ID && follow === BOSS_ID));
      c.el.classList.remove('mini'); // names are always visible, at any zoom
      boxes.push({ c, x, y, w: c.el.offsetWidth, h: c.el.offsetHeight });
    }
    boxes.sort((a, b) => b.y - a.y);
    for (let i = 0; i < boxes.length; i++) for (let pass = 0; pass < 3; pass++) for (let j = 0; j < i; j++) {
      const a = boxes[i], b = boxes[j];
      if (Math.abs(a.x - b.x) < (a.w + b.w) / 2 + 2 && a.y > b.y - b.h - 2 && a.y - a.h < b.y + 2) a.y = b.y - b.h - 2;
    }
    for (const b of boxes) { b.c.el.style.transform = `translate(${Math.round(b.x)}px, ${Math.round(b.y)}px) translate(-50%, -100%)`; b.c.el.style.zIndex = String(b.c.id === selected ? 999 : 500 + Math.round(b.y)); }
    const showSigns = viewH < (w < 520 ? 8 : 13);
    for (const s of signs) { v.copy(s.pos).project(camera); s.el.hidden = !showSigns; if (showSigns) s.el.style.transform = `translate(${Math.round((v.x * 0.5 + 0.5) * w)}px, ${Math.round((-v.y * 0.5 + 0.5) * h)}px) translate(-50%, -100%)`; }
  }
  return { place };
}
