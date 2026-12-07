// Dirección: the boss desk, the planner's armchair + side table, guest armchairs, the bookshelf (binders per spec +
// decorative books, setBooks) with the library sign over it, and a trophy.
import * as THREE from 'three';
import type { Ctx, Room } from '../ctx.ts';
import { mergeGeoms } from '../geo.ts';
import { P, PI, Wd } from '../util.ts';

const SHELF_X = 3.2;
// Bookshelf: first one binder per spec (coloured by status), then real books filling every shelf —
// varied spines, heights and widths, an occasional one leaning against the side.
const BOOK_COLORS = [0x8c2f39, 0x2f4858, 0x33658a, 0x6b4226, 0x3e5641, 0xb08d57, 0x55433b, 0x7a3b69, 0x1f3a5f, 0xa44a3f, 0x4f5d2f, 0xd9c5a0, 0x2b2d42];

export function buildDir(ctx: Ctx, _room: Room) {
  const { geo, props, dyn, mats, scene } = ctx; const { box, cyl, place, shadow, dmesh, inGroup } = geo;
  inGroup('mount_N', () => { props.wallArt(6.7, 1.2, -9.95, 1.1, 0.8, 0, 3); props.wallArt(5.2, 1.5, -9.95, 0.6, 0.5, 0, 8); });
  props.rug(5, -5.2, 4.4, 3, '#d1495b', '#f3c677', '#26305a');
  place(5, -7.6, 0, () => {
    shadow(0, 0, 2.4, 1.1);
    box(2.2, 0.08, 1.0, P.woodLo, 0, 0.72, 0); box(2.1, 0.72, 0.08, P.woodLo, 0, 0, 0.45); box(0.08, 0.72, 0.9, P.woodLo, -1.05, 0, 0); box(0.08, 0.72, 0.9, P.woodLo, 1.05, 0, 0);
    box(0.8, 0.5, 0.05, P.ink, 0, 0.9, 0.25); dmesh(new THREE.PlaneGeometry(0.72, 0.42), new THREE.MeshBasicMaterial({ color: 0x3d8bfd }), 0, 1.15, 0.22, PI);
    box(0.08, 0.18, 0.08, P.greyLo, 0, 0.8, 0.25); box(0.5, 0.025, 0.15, P.offwhite, 0, 0.8, -0.15);
    cyl(0.06, 0.06, 0.14, P.gold, 0.8, 0.8, 0, 6); box(0.4, 0.01, 0.3, 0xffffff, -0.65, 0.8, -0.1);
    box(0.7, 0.14, 0.04, P.navy, 0, 0.55, 0.5); // name plate
  });
  props.chair(5, -8.55, 0, 0x5b3a22);
  // The planner's corner: armchair against the east wall and a side table with her laptop.
  props.armchair(7.2, -5.4, Wd, P.orange);
  place(7.25, -6.45, 0, () => { shadow(0, 0, 0.6, 0.6); cyl(0.26, 0.26, 0.04, P.woodLo, 0, 0.5, 0); cyl(0.04, 0.04, 0.5, P.greyLo, 0, 0, 0, 6); box(0.36, 0.02, 0.26, P.greyLo, 0, 0.54, 0); box(0.36, 0.22, 0.02, P.ink, 0.0, 0.56, -0.12); });
  props.armchair(4.3, -5.6, PI, P.teal); props.armchair(5.7, -5.6, PI, P.teal);
  // Binder shelf: one binder per spec, coloured by status (setBooks).
  // Open bookcase (back, sides, top and four shelves) so the books show from the front.
  place(SHELF_X, -9.6, 0, () => {
    shadow(0, 0, 1.9, 0.5);
    box(1.8, 1.8, 0.04, P.woodLo, 0, 0, -0.18);
    box(0.06, 1.8, 0.4, P.wood, -0.87, 0, 0); box(0.06, 1.8, 0.4, P.wood, 0.87, 0, 0);
    box(1.8, 0.06, 0.4, P.wood, 0, 1.74, 0); box(1.8, 0.16, 0.4, P.wood, 0, 0, 0);
    for (let r = 1; r < 4; r++) box(1.7, 0.04, 0.38, P.wood, 0, 0.12 + r * 0.42, 0.01);
  });
  dyn.paintBinders = () => {
    const binders = dyn.binders; if (!binders) return;
    for (const m of [...binders.children] as THREE.Mesh[]) { m.geometry.dispose(); binders.remove(m); }
    const order = ['Approved', 'Draft', 'In review', 'Implemented', 'Obsolete'];
    const col: Record<string, number> = { Approved: 0x6fb3ec, Implemented: 0x58c25a, Draft: 0xffd23f, 'In review': 0xa678f0, Obsolete: 0xa3aaba };
    const list: number[] = [];
    for (const k of order) for (let i = 0; i < (dyn.bookCounts[k] || 0); i++) list.push(col[k]);
    for (const [k, n] of Object.entries(dyn.bookCounts)) if (!order.includes(k)) for (let i = 0; i < n; i++) list.push(0xe07a52);
    const byColor = new Map<number, THREE.BufferGeometry[]>();
    const add = (c: number, g: THREE.BufferGeometry) => { if (!byColor.has(c)) byColor.set(c, []); byColor.get(c)!.push(g); };
    const left = SHELF_X - 0.82, right = SHELF_X + 0.82, z = -9.58;
    let n = 0; // deterministic "random" so the shelf looks the same on every load
    const rnd = () => { n++; const x = Math.sin(n * 12.9898) * 43758.5453; return x - Math.floor(x); };
    let bi = 0;
    for (let row = 0; row < 4; row++) {
      const y0 = 0.16 + row * 0.42;
      let x = left;
      while (x < right - 0.06) {
        if (bi < list.length) {
          const h = 0.32 + ((bi * 7) % 3) * 0.02; const w = 0.075;
          const g = new THREE.BoxGeometry(w, h, 0.3); g.translate(x + w / 2, y0 + h / 2, z); add(list[bi], g);
          x += w + 0.008; bi++; continue;
        }
        if (rnd() < 0.06) { x += 0.08 + rnd() * 0.1; continue; } // a small gap now and then
        const w = 0.045 + rnd() * 0.05; const h = 0.24 + rnd() * 0.12; const d = 0.2 + rnd() * 0.08;
        if (x + w > right) break;
        const c = BOOK_COLORS[Math.floor(rnd() * BOOK_COLORS.length)];
        const g = new THREE.BoxGeometry(w, h, d);
        if (rnd() < 0.05 && x + w + 0.12 < right) { g.translate(0, h / 2, 0); g.rotateZ(-0.35); g.translate(x + 0.06, y0, z); x += 0.16; add(c, g); continue; }
        g.translate(x + w / 2, y0 + h / 2, z); add(c, g);
        // A light band on some spines, like a title label.
        if (rnd() < 0.45) { const lb = new THREE.BoxGeometry(w * 0.7, 0.03, 0.005); lb.translate(x + w / 2, y0 + h * 0.7, z + d / 2 + 0.003); add(0xe9dfc8, lb); }
        x += w + 0.004;
      }
    }
    for (const [c, geoms] of byColor) binders.add(new THREE.Mesh(mergeGeoms(geoms), mats.lam(c)));
  };
  dyn.binders = new THREE.Group(); scene.add(dyn.binders); dyn.paintBinders();
  // The bookshelf opens the reader (OfficeEngine.onLibrary).
  ctx.extraSigns.push({ text: 'Biblioteca · leer', className: 'room-sign library-sign', title: 'Abrir la biblioteca: libros cortos de dominio público', pos: new THREE.Vector3(SHELF_X, 2.2, -9.45), onClick: ctx.openLibrary });
  // Trophy pedestal.
  place(7.5, -9.5, 0, () => { box(0.4, 0.9, 0.4, P.white, 0, 0, 0); cyl(0.08, 0.12, 0.08, P.woodLo, 0, 0.9, 0); cyl(0.14, 0.06, 0.24, P.gold, 0, 0.98, 0); box(0.3, 0.05, 0.05, P.gold, 0, 1.12, 0); });
  props.plant(2.5, -1.6, 1.2); props.plant(7.5, -1.6, 1); props.lamp(2.6, -6.4);
}
