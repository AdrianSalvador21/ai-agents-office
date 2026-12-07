// The city around the office: a complete neighbourhood (roads, roundabout, campus, park, plaza, market, gas station,
// restaurants, café terraces, generic lots). Height rule: no building is taller than CITY_K × its distance to the
// office footprint, so nothing can hide the office from any rotation; near buildings are low, towers stand far away.
// Static geometry is merged per material and per 40 m chunk; trees and lamps are instanced. Fixed seeds (2024, 4242…)
// so the city looks the same on every load.
import * as THREE from 'three';
import type { Vec2 } from '@office/core';
import type { Materials, TownKey } from './materials.ts';
import { P, PI, canvasTex, pixText, rng, shadeHex, shadeNum } from './util.ts';

export const CITY_K = 0.55, FLOOR_H = 2.2, CITY_R = 100;
export const OFFICE_RECT = [-16, -10, 16, 10] as const;
export function distToOffice(x0: number, z0: number, x1: number, z1: number) {
  const dx = Math.max(OFFICE_RECT[0] - x1, 0, x0 - OFFICE_RECT[2]);
  const dz = Math.max(OFFICE_RECT[1] - z1, 0, z0 - OFFICE_RECT[3]);
  return Math.hypot(dx, dz);
}
const maxHeightAt = (x0: number, z0: number, x1: number, z1: number) => CITY_K * distToOffice(x0, z0, x1, z1);

// ---------------------------------------------------------------- facade styles (canvas textures, day + night)
interface Style { key: string; wall: string; win: string; frame: string; type: 'brick' | 'plain' | 'balcony' | 'concrete' | 'glass'; seed: number }
const STYLES: Style[] = [
  { key: 'brick', wall: '#c8694c', win: '#bfe3f5', frame: '#f4efe6', type: 'brick', seed: 1 },
  { key: 'brick2', wall: '#a95a48', win: '#cfe9f7', frame: '#efe6d6', type: 'brick', seed: 2 },
  { key: 'stucco', wall: '#f4e3c4', win: '#bfe3f5', frame: '#ffffff', type: 'plain', seed: 3 },
  { key: 'pastel', wall: '#f3cdd6', win: '#cfe9f7', frame: '#ffffff', type: 'balcony', seed: 4 },
  { key: 'mint', wall: '#cfe8dc', win: '#bfe3f5', frame: '#ffffff', type: 'balcony', seed: 5 },
  { key: 'sand', wall: '#ead9b8', win: '#bfe3f5', frame: '#fffaf0', type: 'plain', seed: 6 },
  { key: 'concrete', wall: '#c9ccd3', win: '#a8cfe6', frame: '#e8eaee', type: 'concrete', seed: 7 },
  { key: 'glass', wall: '#5d8fb8', win: '#9cc9ea', frame: '#3e6a92', type: 'glass', seed: 8 },
  { key: 'glass2', wall: '#4e9e9a', win: '#a6e0dc', frame: '#2f6f6c', type: 'glass', seed: 9 },
];
const styleOf = (k: string) => STYLES.find((s) => s.key === k)!;
type Variant = 'day' | 'night' | 'late';
const LIT_PROB: Record<Variant, number> = { day: 0, night: 0.45, late: 0.12 };
function drawFacade(g: CanvasRenderingContext2D, st: Style, variant: Variant, mask: boolean) {
  const prob = LIT_PROB[variant]; const lrnd = rng(st.seed * 97 + (variant === 'late' ? 13 : 7)); const lit = Array.from({ length: 16 }, () => lrnd() < prob);
  const dark = variant !== 'day';
  if (mask) { g.fillStyle = '#000000'; g.fillRect(0, 0, 64, 64); }
  else {
    g.fillStyle = st.wall; g.fillRect(0, 0, 64, 64);
    if (st.type === 'brick') { g.fillStyle = shadeHex(st.wall, -0.12); for (let y = 0; y < 64; y += 3) { g.fillRect(0, y, 64, 1); for (let x = (y / 3) % 2 ? 0 : 3; x < 64; x += 6) g.fillRect(x, y, 1, 3); } }
    if (st.type === 'concrete') { g.fillStyle = shadeHex(st.wall, -0.08); for (let x = 0; x < 64; x += 16) g.fillRect(x, 0, 1, 64); for (let y = 0; y < 64; y += 16) g.fillRect(0, y, 64, 1); }
  }
  const rnd = rng(st.seed * 31);
  for (let cy = 0; cy < 4; cy++) for (let cx = 0; cx < 4; cx++) {
    const x = cx * 16, y = cy * 16; const on = lit[cy * 4 + cx]; const v = rnd();
    if (mask) { if (on) { g.fillStyle = '#ffd98a'; if (st.type === 'glass') g.fillRect(x, y + 1, 16, 14); else g.fillRect(x + 4, y + 4, 8, 8); } continue; }
    if (st.type === 'glass') {
      g.fillStyle = on ? '#ffd98a' : dark ? '#24305a' : (v < 0.5 ? st.win : shadeHex(st.win, -0.08)); g.fillRect(x, y + 1, 16, 14);
      g.fillStyle = st.frame; g.fillRect(x, y, 16, 1); g.fillRect(x, y, 1, 16);
      if (!dark) { g.fillStyle = 'rgba(255,255,255,0.45)'; g.fillRect(x + 3 + (cy * 3) % 6, y + 3, 2, 8); g.fillRect(x + 6 + (cy * 3) % 6, y + 2, 1, 5); }
    } else {
      g.fillStyle = st.frame; g.fillRect(x + 3, y + 3, 10, 10);
      g.fillStyle = on ? '#ffd98a' : dark ? '#2b3460' : st.win; g.fillRect(x + 4, y + 4, 8, 8);
      if (!dark) { g.fillStyle = '#ffffff'; g.fillRect(x + 5, y + 5, 2, 1); }
      g.fillStyle = shadeHex(st.wall, -0.25); g.fillRect(x + 3, y + 13, 10, 1);
      if (st.type === 'balcony' && cy % 2 === 0) { g.fillStyle = '#3a3f55'; g.fillRect(x + 1, y + 13, 14, 1); for (let k = 1; k < 15; k += 2) g.fillRect(x + k, y + 10, 1, 3); g.fillRect(x + 1, y + 10, 14, 1); }
    }
  }
}

// ---------------------------------------------------------------- network
// Roads: centreline segments with width. Avenue = 4 lanes + median.
export interface Road { a: Vec2; b: Vec2; w: number; kind?: 'avenue' | 'diag' | 'alley' | 'curve' }
export const ROADS: Road[] = [
  { a: [-CITY_R, 22.5], b: [-35, 22.5], w: 10, kind: 'avenue' }, { a: [-17, 22.5], b: [CITY_R, 22.5], w: 10, kind: 'avenue' },
  { a: [-26, 13.5], b: [-26, -CITY_R], w: 6 }, { a: [-26, 31.5], b: [-26, CITY_R], w: 6 },
  { a: [-32.4, 28.9], b: [-CITY_R, 28.9 + (CITY_R - 32.4)], w: 6, kind: 'diag' },
  { a: [-CITY_R, -18], b: [CITY_R, -18], w: 6 }, { a: [38, 17.5], b: [38, -21], w: 6 },
  { a: [16, -43], b: [-CITY_R, -43], w: 6 }, { a: [12, 27.5], b: [12, CITY_R], w: 6 },
  { a: [60, -CITY_R], b: [60, CITY_R], w: 6 }, { a: [-60, -CITY_R], b: [-60, CITY_R], w: 6 },
  { a: [-CITY_R, 55], b: [CITY_R, 55], w: 6 }, { a: [-CITY_R, -70], b: [CITY_R, -70], w: 6 },
  { a: [78, -18], b: [78, 22.5], w: 3, kind: 'alley' }, { a: [36, 55], b: [36, CITY_R], w: 3, kind: 'alley' }, { a: [-43, -43], b: [-43, -70], w: 3, kind: 'alley' },
  { a: [88, -70], b: [88, -CITY_R], w: 3, kind: 'alley' },
];
const CURVE: Vec2[] = []; for (let i = 0; i <= 12; i++) { const a = -PI / 2 + (i / 12) * (PI / 2); CURVE.push([16 + 22 * Math.cos(a), -21 + 22 * Math.sin(a)]); }
for (let i = 0; i < CURVE.length - 1; i++) ROADS.push({ a: CURVE[i], b: CURVE[i + 1], w: 6, kind: 'curve' });
export const RING = { x: -26, z: 22.5, r0: 4.5, r1: 9 };
function segDist(px: number, pz: number, a: Vec2, b: Vec2) {
  const vx = b[0] - a[0], vz = b[1] - a[1]; const t = Math.max(0, Math.min(1, ((px - a[0]) * vx + (pz - a[1]) * vz) / (vx * vx + vz * vz)));
  return Math.hypot(px - (a[0] + vx * t), pz - (a[1] + vz * t));
}
// Reserved areas (no generic lots): campus block, park, plaza, gas station + market, parking, roundabout.
const RESERVED = [
  [-29, -15, 41, 17.5], [41, -15, 57, 17.5], [-24, -41, 13, -21], [-16, 29.5, 9, 52.5], [15, 29.5, 57, 52.5], [63, 29.5, 85, 52.5],
];
function lotFree(x0: number, z0: number, x1: number, z1: number) {
  for (const r of RESERVED) if (x0 < r[2] && x1 > r[0] && z0 < r[3] && z1 > r[1]) return false;
  const pts: Vec2[] = []; for (let i = 0; i <= 2; i++) for (let j = 0; j <= 2; j++) pts.push([x0 + (x1 - x0) * i / 2, z0 + (z1 - z0) * j / 2]);
  for (const [px, pz] of pts) {
    if (Math.hypot(px - RING.x, pz - RING.z) < RING.r1 + 4) return false;
    for (const r of ROADS) if (segDist(px, pz, r.a, r.b) < r.w / 2 + 2.6) return false;
  }
  return true;
}
const onRoad = (px: number, pz: number, margin?: number) => ROADS.some((r) => segDist(px, pz, r.a, r.b) < r.w / 2 + (margin || 0)) || Math.hypot(px - RING.x, pz - RING.z) < RING.r1 + (margin || 0);

/** A chair on a terrace: where a seated customer goes and which way they face. */
export interface Seat { x: number; z: number; ry: number }
export interface Roof { x0: number; z0: number; x1: number; z1: number; h: number }
interface Ghostable { owner: string; x0: number; z0: number; x1: number; z1: number; h: number; ghost: boolean; g: THREE.Group | null }
export interface TrafficLight { heads: Record<'red' | 'amber' | 'green', THREE.Mesh<THREE.BufferGeometry, THREE.MeshBasicMaterial>>; grp: 'A' | 'B' }

export interface City {
  build(): void;
  /** Ghosts near buildings that would cover the office from the current or target camera direction. */
  occlusion(cx: number, cz: number, gx: number, gz: number): void;
  seats: Record<'rest' | 'pizza' | 'bistro' | 'cafe' | 'taco' | 'ice' | 'street', Seat[]>;
  waiterRoutes: Record<string, Vec2[]>;
  roofs: Roof[];
  lights: TrafficLight[];
  fountain(): THREE.Mesh | null;
}

type Key = number | string;

export function createCity(scene: THREE.Scene, mats: Materials): City {
  const { lam } = mats;
  // ---------------------------------------------------------------- facade materials
  function facadeMat(st: Style) {
    if (mats.facade[st.key]) return mats.facade[st.key];
    const mk = (variant: Variant, mask: boolean) => { const t = canvasTex(64, 64, (g) => drawFacade(g, st, variant, mask)); t.wrapS = t.wrapT = THREE.RepeatWrapping; return t; };
    const ud: Record<string, THREE.Texture> = {}; for (const v of ['day', 'night', 'late'] as Variant[]) { ud[v] = mk(v, false); ud[v + 'Mask'] = mk(v, true); }
    const m = new THREE.MeshLambertMaterial({ map: ud.day, emissive: 0xffffff, emissiveMap: ud.dayMask, emissiveIntensity: 0 }); m.userData = ud;
    mats.facade[st.key] = m; return m;
  }

  // ---------------------------------------------------------------- chunked merging
  const chunks = new Map<string, { key: Key; owner: string; geos: THREE.BufferGeometry[] }>();
  const cityMatByKey: Record<string, THREE.Material> = {};
  function cityMat(key: Key): THREE.Material {
    if (cityMatByKey[key]) return cityMatByKey[key];
    if (typeof key === 'number') return (cityMatByKey[key] = lam(key));
    if (key in mats.town) return mats.town[key as TownKey];
    return (cityMatByKey[key] = facadeMat(styleOf(key)));
  }
  function cityAdd(key: Key, geo: THREE.BufferGeometry, x: number, z: number, owner?: string | null) {
    const ck = owner || `c${Math.floor((x + 120) / 40)}_${Math.floor((z + 120) / 40)}`;
    const k = ck + '|' + key;
    if (!chunks.has(k)) chunks.set(k, { key, owner: ck, geos: [] });
    chunks.get(k)!.geos.push(geo);
  }
  function mergeUV(list: THREE.BufferGeometry[]) {
    const parts = list.map((g) => (g.index ? g.toNonIndexed() : g));
    let n = 0; parts.forEach((g) => { n += g.attributes.position.count; });
    const hasUV = parts.every((g) => g.attributes.uv);
    const pos = new Float32Array(n * 3), nor = new Float32Array(n * 3), uv = hasUV ? new Float32Array(n * 2) : null;
    let o = 0, ou = 0;
    for (const g of parts) { pos.set(g.attributes.position.array as ArrayLike<number>, o); nor.set(g.attributes.normal.array as ArrayLike<number>, o); o += g.attributes.position.array.length; if (uv) { uv.set(g.attributes.uv.array as ArrayLike<number>, ou); ou += g.attributes.uv.array.length; } }
    const out = new THREE.BufferGeometry();
    out.setAttribute('position', new THREE.BufferAttribute(pos, 3)); out.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
    if (uv) out.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
    out.computeBoundingSphere(); return out;
  }
  const ghostables: Ghostable[] = []; // near buildings with their own group
  function flushCity() {
    const groupsByOwner: Record<string, THREE.Group> = {};
    for (const { key, owner, geos } of chunks.values()) {
      const m = new THREE.Mesh(mergeUV(geos), cityMat(key));
      const parent = owner.startsWith('c') ? scene : (groupsByOwner[owner] = groupsByOwner[owner] || (() => { const gg = new THREE.Group(); scene.add(gg); return gg; })());
      parent.add(m);
    }
    for (const gh of ghostables) gh.g = groupsByOwner[gh.owner] || null;
    chunks.clear();
  }
  // Geometry helpers (world coordinates).
  function gBox(w: number, h: number, d: number, x: number, y: number, z: number, rotY?: number) { const g = new THREE.BoxGeometry(w, h, d); if (rotY) g.rotateY(rotY); g.translate(x, y + h / 2, z); return g; }
  function cbox(w: number, h: number, d: number, color: Key, x: number, y: number, z: number, rotY?: number, owner?: string | null) { cityAdd(color, gBox(w, h, d, x, y, z, rotY), x, z, owner); }
  function ccyl(r1: number, r2: number, h: number, color: Key, x: number, y: number, z: number, seg?: number, owner?: string | null) { const g = new THREE.CylinderGeometry(r1, r2, h, seg || 8); g.translate(x, y + h / 2, z); cityAdd(color, g, x, z, owner); }
  function corb(r: number, color: Key, x: number, y: number, z: number, owner?: string | null) { const g = new THREE.IcosahedronGeometry(r, 0); g.translate(x, y, z); cityAdd(color, g, x, z, owner); }
  function cquad(x0: number, z0: number, x1: number, z1: number, y: number, color: Key, owner?: string | null) { const g = new THREE.PlaneGeometry(x1 - x0, z1 - z0); g.rotateX(-PI / 2); g.translate((x0 + x1) / 2, y, (z0 + z1) / 2); cityAdd(color, g, (x0 + x1) / 2, (z0 + z1) / 2, owner); }
  // A road-like strip between two points (used for roads, sidewalks, paths, lane marks).
  function strip(ax: number, az: number, bx: number, bz: number, w: number, y: number, h: number, color: Key) {
    const L = Math.hypot(bx - ax, bz - az); const g = new THREE.BoxGeometry(L, h, w);
    g.rotateY(-Math.atan2(bz - az, bx - ax)); g.translate((ax + bx) / 2, y + h / 2, (az + bz) / 2);
    cityAdd(color, g, (ax + bx) / 2, (az + bz) / 2);
  }
  function facadeGeo(x0: number, z0: number, x1: number, z1: number, h: number) {
    const cw = 3 * 4, chh = FLOOR_H * 4; const pos: number[] = [], nor: number[] = [], uv: number[] = [];
    const quad = (ax: number, az: number, bx: number, bz: number, nx: number, nz: number) => {
      const L = Math.hypot(bx - ax, bz - az), u1 = L / cw, v1 = h / chh;
      pos.push(ax, 0, az, bx, 0, bz, bx, h, bz, ax, 0, az, bx, h, bz, ax, h, az);
      for (let i = 0; i < 6; i++) nor.push(nx, 0, nz);
      uv.push(0, 0, u1, 0, u1, v1, 0, 0, u1, v1, 0, v1);
    };
    quad(x0, z1, x1, z1, 0, 1); quad(x1, z1, x1, z0, 1, 0); quad(x1, z0, x0, z0, 0, -1); quad(x0, z0, x0, z1, -1, 0);
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    return g;
  }

  // ---------------------------------------------------------------- instanced props
  const treeList: [number, number, number][] = [], lampList: Vec2[] = [];
  function addTree(x: number, z: number, s?: number) {
    const d = distToOffice(x - 1, z - 1, x + 1, z + 1);
    const sMax = (CITY_K * d) / 2.6; const k = Math.min(s || 1, sMax); if (k < 0.35) return;
    treeList.push([x, z, k]);
  }
  function addLamp(x: number, z: number) { const d = distToOffice(x, z, x, z); if (CITY_K * d < 2.6) return; lampList.push([x, z]); }
  function buildInstanced() {
    const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), sc = new THREE.Vector3(), ps = new THREE.Vector3();
    const inst = <T>(geo: THREE.BufferGeometry, mat: THREE.Material, list: T[], fn: (it: T, p: THREE.Vector3, k: THREE.Vector3) => void) => { const im = new THREE.InstancedMesh(geo, mat, list.length); list.forEach((it, i) => { fn(it, ps, sc); m4.compose(ps, q, sc); im.setMatrixAt(i, m4); }); im.frustumCulled = false; scene.add(im); return im; };
    const trunk = new THREE.CylinderGeometry(0.1, 0.14, 1.0, 6); trunk.translate(0, 0.5, 0);
    const crown = new THREE.IcosahedronGeometry(0.85, 1); const crown2 = new THREE.IcosahedronGeometry(0.55, 1);
    inst(trunk, lam(P.woodLo), treeList, ([x, z, s], p, k) => { p.set(x, 0, z); k.set(s, s, s); });
    inst(crown, lam(P.leafLo), treeList, ([x, z, s], p, k) => { p.set(x, 1.55 * s, z); k.set(s, s * 0.95, s); });
    inst(crown2, lam(P.leaf), treeList, ([x, z, s], p, k) => { p.set(x - 0.15 * s, 2.0 * s, z + 0.12 * s); k.set(s, s, s); });
    const pole = new THREE.CylinderGeometry(0.05, 0.07, 2.5, 6); pole.translate(0, 1.25, 0);
    const head = new THREE.BoxGeometry(0.28, 0.14, 0.28);
    inst(pole, lam(P.ink), lampList, ([x, z], p, k) => { p.set(x, 0, z); k.set(1, 1, 1); });
    inst(head, mats.town.LAMP, lampList, ([x, z], p, k) => { p.set(x, 2.5, z); k.set(1, 1, 1); });
    const glowGeo = new THREE.PlaneGeometry(4.2, 4.2); glowGeo.rotateX(-PI / 2);
    const gm = mats.glowMat(0); gm.userData.max = 0.55; inst(glowGeo, gm, lampList, ([x, z], p, k) => { p.set(x, 0.09, z); k.set(1, 1, 1); });
  }

  // ---------------------------------------------------------------- buildings
  const SIGN_WORDS = ['CAFÉ', 'PANADERÍA', 'LIBRERÍA', 'TIENDA', 'FLORERÍA', 'BAR', 'MODA', 'ÓPTICA', 'ESTUDIO'];
  const signTex: Record<string, THREE.Texture> = {};
  const ownerExtras: [string, THREE.Mesh][] = [];
  function signMesh(word: string, x: number, y: number, z: number, rotY: number, bg: string, owner?: string | null) {
    const t = signTex[word + bg] || (signTex[word + bg] = canvasTex(word.length * 4 + 3, 9, (g) => { g.fillStyle = bg; g.fillRect(0, 0, 200, 9); pixText(g, word, 2, 3, '#ffffff', 1); }));
    const m = new THREE.Mesh(new THREE.PlaneGeometry(word.length * 0.26 + 0.2, 0.32), new THREE.MeshBasicMaterial({ map: t }));
    m.position.set(x, y, z); m.rotation.y = rotY; scene.add(m); if (owner) ownerExtras.push([owner, m]);
  }
  // Facing: which side has the street (for doors, awnings, signs). side: 'N' (z0), 'S' (z1), 'W' (x0), 'E' (x1).
  type Side = 'N' | 'S' | 'W' | 'E';
  function frontPoint(x0: number, z0: number, x1: number, z1: number, side: Side, off: number): [number, number, number] {
    if (side === 'N') return [(x0 + x1) / 2, z0 - off, PI]; if (side === 'S') return [(x0 + x1) / 2, z1 + off, 0];
    if (side === 'W') return [x0 - off, (z0 + z1) / 2, -PI / 2]; return [x1 + off, (z0 + z1) / 2, PI / 2];
  }
  const roofs: Roof[] = [];
  interface BuildingOpts { owner?: string; ghost?: boolean; shop?: Side | null; sign?: string; awn?: number[]; rnd?: () => number }
  function cityBuilding(x0: number, z0: number, x1: number, z1: number, floorsWanted: number, st: Style, opts: BuildingOpts = {}) {
    const maxH = maxHeightAt(x0, z0, x1, z1);
    const floors = Math.min(floorsWanted, Math.floor((maxH - 0.3) / FLOOR_H)); if (floors < 1) return false;
    const h = floors * FLOOR_H; const cx = (x0 + x1) / 2, cz = (z0 + z1) / 2;
    const owner = opts.owner || null;
    cityAdd(st.key, facadeGeo(x0, z0, x1, z1, h), cx, cz, owner);
    const wall = new THREE.Color(st.wall).getHex();
    cbox(x1 - x0 + 0.16, 0.25, z1 - z0 + 0.16, shadeNum(wall, -0.25), cx, h, cz, 0, owner);
    cquad(x0 + 0.08, z0 + 0.08, x1 - 0.08, z1 - 0.08, h + 0.2, st.type === 'glass' ? 0x9aa6b8 : 0xc2c6cf, owner);
    cbox(x1 - x0 + 0.04, 0.35, z1 - z0 + 0.04, shadeNum(wall, -0.18), cx, 0, cz, 0, owner);
    // Rooftop details where the height rule allows.
    const rnd = opts.rnd || Math.random;
    if (h + 1.3 < maxH && x1 - x0 > 4 && z1 - z0 > 4) {
      const r = rnd();
      if (r < 0.3) { ccyl(0.6, 0.6, 0.9, 0x8c6a4a, cx - 1, h + 0.55, cz - 1, 8, owner); for (const [ax, az] of [[-0.4, -0.4], [0.4, -0.4], [-0.4, 0.4], [0.4, 0.4]]) cbox(0.08, 0.35, 0.08, P.ink, cx - 1 + ax, h + 0.2, cz - 1 + az, 0, owner); }
      else if (r < 0.55) { cbox(Math.min(3, x1 - x0 - 1.5), 0.25, Math.min(3, z1 - z0 - 1.5), 0x5fae4e, cx, h + 0.2, cz, 0, owner); corb(0.4, P.leaf, cx - 0.6, h + 0.6, cz, owner); corb(0.35, P.leafHi, cx + 0.7, h + 0.55, cz + 0.4, owner); }
      if (rnd() < 0.6) { cbox(0.8, 0.5, 0.6, 0xe1e4ea, cx + 1.2, h + 0.2, cz + 1, 0, owner); cbox(0.5, 0.05, 0.5, P.greyLo, cx + 1.2, h + 0.7, cz + 1, 0, owner); }
      if (rnd() < 0.25 && h > 12) cbox(0.06, 1.2, 0.06, P.ink, cx - 1.4, h + 0.2, cz + 1.2, 0, owner);
    }
    // Ground-floor shop: awning + sign + lit glass on the street side.
    if (opts.shop) {
      const side = opts.shop; const along = side === 'N' || side === 'S'; const len = (along ? x1 - x0 : z1 - z0) - 1.2;
      const [fx, fz, ry] = frontPoint(x0, z0, x1, z1, side, 0.03);
      const gl = new THREE.PlaneGeometry(len - 0.6, 1.0); gl.rotateY(ry); gl.translate(fx, 0.85, fz); cityAdd('WS', gl, fx, fz, owner);
      const [ax, az] = frontPoint(x0, z0, x1, z1, side, 0.45);
      const n = Math.max(4, Math.round(len / 0.55));
      for (let k = 0; k < n; k++) {
        const t = -len / 2 + (k + 0.5) * (len / n); const px = along ? ax + t : ax, pz = along ? az : az + t;
        cbox(along ? len / n : 0.85, 0.07, along ? 0.85 : len / n, k % 2 ? opts.awn![0] : opts.awn![1], px, 1.55, pz, 0, owner);
      }
      const [sx, sz] = frontPoint(x0, z0, x1, z1, side, 0.06);
      signMesh(opts.sign!, sx, 1.95, sz, ry, '#26305a', owner);
    }
    if (opts.ghost) ghostables.push({ owner: owner!, x0, z0, x1, z1, h, ghost: false, g: null });
    if (!owner) roofs.push({ x0, z0, x1, z1, h: h + 0.25 });
    return true;
  }
  function cityHouse(x0: number, z0: number, x1: number, z1: number, rnd: () => number) {
    const maxH = maxHeightAt(x0, z0, x1, z1); if (maxH < 4.2) return;
    const cx = (x0 + x1) / 2, cz = (z0 + z1) / 2; const w = Math.min(6, x1 - x0 - 2), d = Math.min(5, z1 - z0 - 3);
    cquad(x0 + 0.3, z0 + 0.3, x1 - 0.3, z1 - 0.3, 0.02, 0x8fd06a);
    const st = STYLES[[2, 3, 4, 5][Math.floor(rnd() * 4)]];
    const hx0 = cx - w / 2, hz0 = cz - d / 2 - 0.5;
    cityAdd(st.key, facadeGeo(hx0, hz0, hx0 + w, hz0 + d, FLOOR_H), cx, cz);
    // Gable roof (prism along x).
    const roof = [0xd1495b, 0x8c5a3b, 0x3d6f9e, 0x5b6478][Math.floor(rnd() * 4)];
    const rh = 1.5, y = FLOOR_H; const ax = hx0 - 0.3, bx = hx0 + w + 0.3, az = hz0 - 0.3, bz = hz0 + d + 0.3, mz = (az + bz) / 2;
    const pos = [ax, y, bz, bx, y, bz, bx, y + rh, mz, ax, y, bz, bx, y + rh, mz, ax, y + rh, mz,
      bx, y, az, ax, y, az, ax, y + rh, mz, bx, y, az, ax, y + rh, mz, bx, y + rh, mz,
      ax, y, az, ax, y, bz, ax, y + rh, mz, bx, y, bz, bx, y, az, bx, y + rh, mz];
    const gg = new THREE.BufferGeometry(); gg.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); gg.computeVertexNormals();
    cityAdd(roof, gg, cx, cz);
    cbox(0.25, 1.0, 0.25, 0x8c5a3b, bx - 1, y + 0.6, mz - 0.6);
    cbox(0.8, 1.4, 0.06, 0x8c5a3b, cx, 0, hz0 + d + 0.02);
    // Fence + yard tree.
    for (const [fx0, fz0, fx1, fz1] of [[x0 + 0.3, z1 - 0.3, x1 - 0.3, z1 - 0.3], [x0 + 0.3, z0 + 0.3, x0 + 0.3, z1 - 0.3], [x1 - 0.3, z0 + 0.3, x1 - 0.3, z1 - 0.3]]) strip(fx0, fz0, fx1, fz1, 0.06, 0, 0.5, 0xffffff);
    addTree(x1 - 1.3, z1 - 1.4, 0.7);
  }

  // ---------------------------------------------------------------- street furniture
  const lights: TrafficLight[] = [];
  let fountainSpray: THREE.Mesh | null = null;
  function trafficPole(x: number, z: number, rotY: number, grp: 'A' | 'B') {
    ccyl(0.05, 0.06, 2.4, P.ink, x, 0, z, 6); cbox(0.26, 0.72, 0.2, P.ink, x, 1.95, z, rotY);
    const heads = {} as TrafficLight['heads'];
    ([['red', 0xff4b4b, 2.55], ['amber', 0xffc23f, 2.33], ['green', 0x58e06a, 2.11]] as const).forEach(([k, c, y]) => {
      const m = new THREE.Mesh(new THREE.BoxGeometry(0.13, 0.13, 0.04), new THREE.MeshBasicMaterial({ color: c }));
      m.position.set(x + Math.sin(rotY) * 0.11, y, z + Math.cos(rotY) * 0.11); m.rotation.y = rotY; scene.add(m); heads[k] = m;
    });
    lights.push({ heads, grp });
  }
  function crosswalk(x: number, z: number, alongX: boolean, width: number) {
    // Bars parallel to the traffic, spread across the road width.
    for (let o = -width / 2 + 0.4; o <= width / 2 - 0.3; o += 0.6) {
      if (alongX) cbox(1.8, 0.02, 0.32, 0xffffff, x, 0.06, z + o); else cbox(0.32, 0.02, 1.8, 0xffffff, x + o, 0.06, z);
    }
  }
  function arrow(x: number, z: number, dir: number) { // dir: +1 east, -1 west
    cbox(0.9, 0.02, 0.14, 0xffffff, x - dir * 0.3, 0.06, z); const g = new THREE.ConeGeometry(0.32, 0.5, 3); g.rotateZ(-dir * PI / 2); g.scale(1, 0.05, 1); g.translate(x + dir * 0.3, 0.07, z); cityAdd(0xffffff, g, x, z);
  }
  function parkedCar(x: number, z: number, rotY: number, color: number) {
    const s = Math.sin(rotY), c = Math.cos(rotY);
    cbox(1.0, 0.45, 2.0, color, x, 0.18, z, rotY); cbox(0.86, 0.36, 1.0, shadeNum(color, 0.25), x - s * 0.1, 0.63, z - c * 0.1, rotY);
    cbox(0.88, 0.26, 0.9, 0xcfe9f7, x - s * 0.1, 0.66, z - c * 0.1, rotY);
    for (const [a, b] of [[-0.5, 0.65], [0.5, 0.65], [-0.5, -0.65], [0.5, -0.65]]) ccyl(0.18, 0.18, 0.12, 0x22252e, x + a * c + b * s, 0.0, z - a * s + b * c, 8);
  }
  function benchAt(x: number, z: number, rotY: number) { cbox(1.3, 0.06, 0.4, P.wood, x, 0.4, z, rotY); cbox(1.3, 0.3, 0.06, P.wood, x - Math.sin(rotY) * 0.18, 0.5, z - Math.cos(rotY) * 0.18, rotY); cbox(0.08, 0.4, 0.4, P.ink, x, 0, z, rotY); }

  const seats: City['seats'] = { rest: [], pizza: [], bistro: [], cafe: [], taco: [], ice: [], street: [] };
  const waiterRoutes: Record<string, Vec2[]> = {};

  // ---------------------------------------------------------------- build the city
  function build() {
    scene.fog = new THREE.Fog(0xd8eefc, 110, 185);
    // Ground: city paving, campus lawn.
    const base = new THREE.Mesh(new THREE.PlaneGeometry(480, 480), lam(0xd9d4c7)); base.rotation.x = -PI / 2; base.position.y = -0.05; scene.add(base);
    cquad(-21, -13, 17, 15.5, -0.03, 0x8fd06a);
    // Roads: sidewalk strip (wider, lower) + asphalt (higher, wins at intersections).
    for (const r of ROADS) { const sw = r.kind === 'alley' ? 1 : 2; strip(r.a[0], r.a[1], r.b[0], r.b[1], r.w + sw * 2, -0.02, 0.05, P.sidewalk); }
    for (const r of ROADS) strip(r.a[0], r.a[1], r.b[0], r.b[1], r.w, 0.0, 0.05, r.kind === 'alley' ? 0x8b8f9a : P.asphalt);
    // Roundabout: sidewalk ring, asphalt ring, island with fountain.
    const ringG = (r0: number, r1: number, y: number, color: number) => { const g = new THREE.RingGeometry(r0, r1, 48); g.rotateX(-PI / 2); g.translate(RING.x, y, RING.z); cityAdd(color, g, RING.x, RING.z); };
    ringG(RING.r1, RING.r1 + 2, 0.04, P.sidewalk); ringG(RING.r0, RING.r1, 0.055, P.asphalt); ringG(RING.r0 - 0.3, RING.r0, 0.08, 0xe1e4ea);
    const isl = new THREE.CircleGeometry(RING.r0 - 0.3, 32); isl.rotateX(-PI / 2); isl.translate(RING.x, 0.09, RING.z); cityAdd(0x8fd06a, isl, RING.x, RING.z);
    ccyl(2.2, 2.4, 0.5, 0xd8dbe2, RING.x, 0, RING.z, 24); const wat = new THREE.CircleGeometry(2.0, 24); wat.rotateX(-PI / 2); wat.translate(RING.x, 0.52, RING.z); cityAdd(0x8fd3f0, wat, RING.x, RING.z);
    ccyl(0.3, 0.4, 1.2, 0xd8dbe2, RING.x, 0.5, RING.z, 10); ccyl(0.7, 0.5, 0.2, 0xd8dbe2, RING.x, 1.7, RING.z, 12);
    fountainSpray = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.35, 1.2, 8, 1, true), new THREE.MeshBasicMaterial({ color: 0xd8f3ff, transparent: true, opacity: 0.7 }));
    fountainSpray.position.set(RING.x, 2.4, RING.z); scene.add(fountainSpray);
    for (let i = 0; i < 8; i++) corb(0.3, i % 2 ? 0xff6fa1 : P.yellow, RING.x + Math.cos(i * PI / 4) * 3.5, 0.3, RING.z + Math.sin(i * PI / 4) * 3.5);
    // Avenue median with trees, lane marks and arrows.
    for (const [x0, x1] of [[-CITY_R, -35], [-17, CITY_R]]) {
      cbox(x1 - x0, 0.18, 1.6, 0xe1e4ea, (x0 + x1) / 2, 0.05, 22.5); cbox(x1 - x0, 0.2, 1.3, 0x7cc85a, (x0 + x1) / 2, 0.06, 22.5);
      for (let x = x0 + 3; x < x1 - 2; x += 6) if (![-8, 12, 38, 60].some((c) => Math.abs(x - c) < 4)) addTree(x, 22.5, 0.8);
      for (let x = x0 + 1; x < x1 - 1; x += 3) if (![-8, 12, 38, 60].some((c) => Math.abs(x - c) < 4)) { cbox(1.4, 0.02, 0.12, 0xffffff, x, 0.06, 19.7); cbox(1.4, 0.02, 0.12, 0xffffff, x, 0.06, 25.3); }
    }
    for (const r of ROADS) {
      if (r.kind === 'avenue' || r.kind === 'alley') continue;
      const L = Math.hypot(r.b[0] - r.a[0], r.b[1] - r.a[1]); const ux = (r.b[0] - r.a[0]) / L, uz = (r.b[1] - r.a[1]) / L;
      for (let s = 2; s < L - 2; s += 3) { const px = r.a[0] + ux * s, pz = r.a[1] + uz * s; if (ROADS.some((o) => o !== r && o.kind !== 'curve' && segDist(px, pz, o.a, o.b) < o.w / 2 + 0.5) || Math.hypot(px - RING.x, pz - RING.z) < RING.r1 + 1) continue; strip(px - ux * 0.7, pz - uz * 0.7, px + ux * 0.7, pz + uz * 0.7, 0.12, 0.06, 0.02, 0xf1e7c4); }
    }
    for (const x of [6, 30, 52]) { arrow(x, 26.25, 1); arrow(x, 24.35, 1); }
    for (const x of [18, 44, -14]) { arrow(x, 18.75, -1); arrow(x, 20.65, -1); }
    // Crosswalks and traffic lights (group A: east-west traffic; group B: north-south traffic).
    for (const x of [-8, 12, 60]) { crosswalk(x, 22.5, true, 10); trafficPole(x + 1.4, 16.9, PI / 2, 'A'); trafficPole(x - 1.4, 28.1, -PI / 2, 'A'); }
    crosswalk(38, 15.9, false, 6); trafficPole(36.4, 15.2, PI, 'B');
    crosswalk(60, 51.9, false, 6); trafficPole(58.4, 51.2, PI, 'B'); crosswalk(14.6, 55, true, 6); trafficPole(14.6, 52.4, PI / 2, 'A');
    crosswalk(-26, -12.6, false, 6); crosswalk(38, -14.6, false, 6); crosswalk(-26, 33.4, false, 6);
    // Sidewalk furniture: lamps and street trees along every road (never on a road).
    for (const r of ROADS) {
      if (r.kind === 'alley') continue;
      const L = Math.hypot(r.b[0] - r.a[0], r.b[1] - r.a[1]); const ux = (r.b[0] - r.a[0]) / L, uz = (r.b[1] - r.a[1]) / L; const off = r.w / 2 + 1.3;
      for (let s = 4; s < L; s += 11) for (const side of [-1, 1]) {
        const px = r.a[0] + ux * s - uz * off * side, pz = r.a[1] + uz * s + ux * off * side;
        if (onRoad(px, pz, 0.6)) continue;
        if ((Math.round(s / 11) + (side > 0 ? 1 : 0)) % 2) addLamp(px, pz); else if (r.kind !== 'curve') addTree(px, pz, 0.75);
      }
    }
    buildCampus(); buildPark(); buildPlaza(); buildServices(); buildPlaces();
    // Generic lots across the whole map.
    const rnd = rng(2024); const cafeRnd = rng(4242);
    for (let gx = -CITY_R; gx < CITY_R; gx += 11) for (let gz = -CITY_R; gz < CITY_R; gz += 11) {
      const x0 = gx + 0.8 + rnd() * 0.8, x1 = gx + 10.2 - rnd() * 0.8, z0 = gz + 0.8 + rnd() * 0.8, z1 = gz + 10.2 - rnd() * 0.8;
      if (!lotFree(x0, z0, x1, z1)) { if (lotFree(x0 + 2, z0 + 2, x1 - 2, z1 - 2)) addTree((x0 + x1) / 2, (z0 + z1) / 2, 0.9); continue; }
      const cx = (x0 + x1) / 2, cz = (z0 + z1) / 2; const d = distToOffice(x0, z0, x1, z1);
      if ((cx > 15 && cz > 58) || (cx < -63 && cz > 58) || (cx > 62 && cz < -72)) { cityHouse(x0, z0, x1, z1, rnd); continue; }
      let st: Style, floors: number;
      if (d > 42 && rnd() < 0.45) { st = STYLES[7 + Math.floor(rnd() * 2)]; floors = 7 + Math.floor(rnd() * 8); }
      else if (d > 24) { st = STYLES[Math.floor(rnd() * 7)]; floors = 3 + Math.floor(rnd() * 4); }
      else { st = STYLES[[2, 3, 4, 5, 0][Math.floor(rnd() * 5)]]; floors = 1 + Math.floor(rnd() * 2); }
      // Shops along the avenue.
      let shop: Side | null = null;
      if (z0 > 29 && z0 < 33) shop = 'N'; else if (z1 > 12 && z1 < 16 && cx > 42) shop = 'S';
      let sign = SIGN_WORDS[Math.floor(rnd() * SIGN_WORDS.length)];
      if (shop && cafeRnd() < 0.3) sign = 'CAFÉ';
      const ok = cityBuilding(x0, z0, x1, z1, floors, st, { rnd, shop, sign, awn: [[0xe8505b, 0xffffff], [P.yellow, 0xffffff], [P.teal, 0xffffff], [0x2f9a5a, 0xffffff], [0xff6fa1, 0xffffff]][Math.floor(rnd() * 5)] });
      if (!ok) { cquad(x0, z0, x1, z1, 0.01, 0x8fd06a); addTree(cx, cz, 1); }
      // Café, bar or bakery on the avenue: a small terrace on the sidewalk side, with its customers (city life).
      else if (shop && (sign === 'CAFÉ' || sign === 'BAR' || sign === 'PANADERÍA')) {
        const tz = shop === 'N' ? z0 - 0.8 : z1 + 0.8; const w = x1 - x0;
        const xs = w > 7 ? [x0 + w * 0.3, x0 + w * 0.7] : [(x0 + x1) / 2];
        seats.street.push(...terrace(x0, tz - 0.5, x1, tz + 0.5, xs.map((x): Vec2 => [x, tz]), { noDeck: true, noLights: true, parasol: [0xe8505b, P.yellow, P.teal, 0x8c5a3b][Math.floor(cafeRnd() * 4)] }));
      }
    }
    buildInstanced();
    flushCity();
    for (const [owner, m] of ownerExtras) { const gh = ghostables.find((x) => x.owner === owner); if (gh && gh.g) { scene.remove(m); gh.g.add(m); } }
  }

  function buildCampus() {
    // Entrance path, hedges and flower beds in front of the office.
    cquad(6.1, 10, 7.9, 15.5, 0.0, 0xe8d7b8); cquad(6.4, 10.1, 7.6, 10.7, 0.01, 0xa5432f);
    for (const [a, b] of [[-16.4, 5.8], [8.2, 16.4]]) { cbox(b - a, 0.5, 0.45, P.hedge, (a + b) / 2, 0, 10.75); for (let x = a + 0.3; x < b; x += 0.7) corb(0.12, [0xff6fa1, P.yellow, 0xffffff, P.orange][Math.floor((x + 20) * 3) % 4], x, 0.55, 10.7); }
    for (let x = -14; x <= 14; x += 4) addTree(x, -12.4, 1);
    for (const z of [-6, 0, 6, 12.5]) { addTree(-18.2, z, 1); addTree(17.8, z, 1); }
    for (const x of [-12, -3, 13]) addTree(x, 13.6, 1);
    // West: open parking lot with parked cars.
    cquad(-21, -12.5, -18.5, 12.5, 0.01, 0x9aa0ad);
    for (let z = -11.5; z <= 11.5; z += 2.6) { cbox(2.4, 0.02, 0.08, 0xffffff, -19.75, 0.02, z - 1.3); if (Math.sin(z * 3.1) > -0.3) parkedCar(-19.75, z, PI / 2, [0xe8505b, 0x3d8bfd, 0xf4f4f0, P.yellow, 0x58c25a, 0x33363f][Math.abs(Math.round(z * 7)) % 6]); }
    // East: pedestrian passage, then the neighbours sharing the block.
    cquad(16.6, -13, 20.4, 15.5, 0.0, 0xe4dccb); for (let z = -12; z < 15; z += 1.2) cbox(3.8, 0.012, 0.06, 0xcfc4ad, 18.5, 0.005, z);
    for (const z of [-8, 2, 10]) { cbox(1.2, 0.4, 0.5, 0xb97a42, 19.6, 0, z); corb(0.3, P.leaf, 19.6, 0.55, z); benchAt(17.4, z + 1.6, PI / 2); }
    const cw = styleOf('concrete'), ph = styleOf('mint'), ht = styleOf('sand');
    cityBuilding(21, -13.5, 32.5, -2, 1, cw, { owner: 'n_cowork', ghost: true, shop: 'W', sign: 'COWORKING', awn: [P.purple, 0xffffff] });
    cbox(9, 0.25, 9, 0x5fae4e, 26.7, 2.4, -7.7, 0, 'n_cowork');
    cityBuilding(21, 0, 26.5, 14, 1, ph, { owner: 'n_pharma', ghost: true, shop: 'W', sign: 'FARMACIA', awn: [0x2f9a5a, 0xffffff] });
    cbox(0.5, 0.15, 0.06, 0x58e06a, 20.9, 2.1, 7, PI / 2, 'n_pharma'); cbox(0.15, 0.5, 0.06, 0x58e06a, 20.9, 1.93, 7, PI / 2, 'n_pharma');
    cityBuilding(27.5, 0, 33, 14, 3, ht, { owner: 'n_hotel', ghost: true, shop: 'S', sign: 'HOTEL', awn: [0x26305a, 0xf2c542] });
    // Bus stop on the avenue in front of the office.
    cbox(2.4, 0.08, 1.0, 0x26305a, 2, 2.2, 16.3); cbox(0.07, 2.2, 0.07, P.slate, 0.9, 0, 15.9); cbox(0.07, 2.2, 0.07, P.slate, 3.1, 0, 15.9); cbox(2.2, 1.4, 0.04, P.glass, 2, 0.5, 15.85);
    benchAt(2, 16.1, 0); cbox(0.5, 0.5, 0.05, P.teal, 3.6, 1.9, 16.7);
  }
  function buildPark() {
    cquad(-24, -41, 13, -21, 0.0, 0x86cc5e);
    const rnd = rng(55);
    for (let i = 0; i < 40; i++) cquad(-23 + rnd() * 34, -40 + rnd() * 17, -23 + rnd() * 34 + 1.5, -40 + rnd() * 17 + 1, 0.005, rnd() < 0.5 ? 0x7cc157 : 0x97d86c);
    const path: Vec2[] = [[-24, -24], [-14, -26], [-6, -31], [2, -29], [8, -24], [13, -22]]; const path2: Vec2[] = [[-6, -31], [-8, -37], [-2, -41]];
    for (const p of [path, path2]) for (let i = 0; i < p.length - 1; i++) strip(p[i][0], p[i][1], p[i + 1][0], p[i + 1][1], 1.8, 0, 0.02, 0xe8d7b8);
    // Pond with a rim.
    const rim = new THREE.CircleGeometry(1, 28); rim.scale(6.2, 1, 3.6); rim.rotateX(-PI / 2); rim.translate(-13, 0.025, -34); cityAdd(0xd8dbe2, rim, -13, -34);
    const pond = new THREE.CircleGeometry(1, 28); pond.scale(5.6, 1, 3.1); pond.rotateX(-PI / 2); pond.translate(-13, 0.04, -34); cityAdd(0x7fc8ec, pond, -13, -34);
    cbox(2.6, 0.12, 0.9, P.wood, -8.6, 0.1, -34);
    // Playground.
    cquad(2, -39, 10, -33, 0.02, 0xf1dca4);
    cbox(0.6, 1.6, 0.6, P.red, 4, 0, -36); cbox(0.6, 0.08, 2.4, P.yellow, 4, 1.0, -34.6, 0); cbox(0.6, 0.6, 0.6, P.red, 4, 1.6, -36);
    cbox(3, 0.1, 0.1, P.blue, 7.5, 1.8, -37); for (const sx of [6.1, 8.9]) { cbox(0.08, 1.8, 0.08, P.blue, sx, 0, -37.6); cbox(0.08, 1.8, 0.08, P.blue, sx, 0, -36.4); }
    cbox(0.5, 0.05, 0.3, P.orange, 7, 0.55, -37); cbox(0.5, 0.05, 0.3, P.orange, 8, 0.55, -37); cbox(0.02, 1.2, 0.02, P.ink, 7, 0.6, -37); cbox(0.02, 1.2, 0.02, P.ink, 8, 0.6, -37);
    ccyl(1.0, 1.0, 0.15, P.teal, 3.6, 0, -39 + 1.6, 16);
    for (const [x, z, r] of [[-20, -25, 0], [-10, -27.5, 0], [0, -27, PI], [10, -26, 0], [-4, -38, PI / 2]]) benchAt(x, z, r);
    for (let i = 0; i < 26; i++) { const x = -23 + rnd() * 35, z = -40 + rnd() * 18; if (Math.hypot((x + 13) / 6.5, (z + 34) / 4) > 1.1 && !(x > 1.5 && x < 10.5 && z > -39.5 && z < -32.5)) addTree(x, z, 0.8 + rnd() * 0.5); }
  }
  function buildPlaza() {
    const pav = canvasTex(16, 16, (g) => { g.fillStyle = '#e9dfc9'; g.fillRect(0, 0, 16, 16); g.fillStyle = '#d8c9aa'; for (let i = 0; i < 16; i += 4) { g.fillRect(i, 0, 1, 16); g.fillRect(0, i, 16, 1); } g.fillStyle = '#c97a52'; g.fillRect(6, 6, 4, 4); });
    pav.wrapS = pav.wrapT = THREE.RepeatWrapping; pav.repeat.set(12, 11);
    const pm = new THREE.Mesh(new THREE.PlaneGeometry(25, 23), new THREE.MeshLambertMaterial({ map: pav })); pm.rotation.x = -PI / 2; pm.position.set(-3.5, 0.02, 41); scene.add(pm);
    for (const [x, z] of [[-6, 33], [8, 33], [-13, 50], [8, 51.5]]) { cbox(1.6, 0.5, 1.6, 0xb97a42, x, 0, z); addTree(x, z, 1); }
    // Kiosk + sculpture + benches.
    cbox(2.2, 1.8, 1.6, 0x26305a, -9, 0, 44); cbox(2.6, 0.12, 2.0, P.red, -9, 1.8, 44); cbox(1.6, 0.6, 0.05, 0xd6eefb, -9, 0.8, 44.82);
    ccyl(0.7, 0.9, 0.6, 0xd8dbe2, 0, 0, 41, 10); corb(0.8, P.teal, 0, 1.4, 41); corb(0.4, P.yellow, 0.4, 2.2, 41.2);
    for (const [x, z, r] of [[-4, 36, 0], [4, 36, 0]]) benchAt(x, z, r);
  }
  function buildServices() {
    // Market.
    cityBuilding(16, 31, 34, 48, 2, styleOf('stucco'), { shop: 'N', sign: 'MERCADO', awn: [0x2f9a5a, 0xf2c542] });
    // Gas station: canopy, pumps, shop, price sign.
    cquad(38, 31, 56, 50, 0.01, 0xa4a9b4);
    for (const [x, z] of [[41, 35], [53, 35], [41, 43], [53, 43]]) cbox(0.3, 3.0, 0.3, 0xf4f4f0, x, 0, z);
    cbox(14, 0.4, 10, 0xe8505b, 47, 3.0, 39); cbox(14.2, 0.12, 10.2, 0xffffff, 47, 2.9, 39);
    for (const [x, z] of [[44, 37], [50, 37], [44, 41], [50, 41]]) { cbox(0.6, 1.3, 0.5, 0xf4f4f0, x, 0, z); cbox(0.5, 0.3, 0.05, 0x26305a, x, 0.9, z + 0.26); }
    cityBuilding(42, 46, 52, 50, 1, styleOf('sand'), { shop: 'N', sign: 'TIENDA', awn: [0xe8505b, 0xffffff] });
    cbox(0.2, 3.5, 0.2, P.ink, 55, 0, 31.8); cbox(1.4, 1.2, 0.2, 0xe8505b, 55, 3.5, 31.8);
    signMesh('GASOLINERA', 47, 3.2, 33.98, 0, '#e8505b');
    // Open parking lot with parked cars.
    cquad(63, 30, 85, 52, 0.01, 0xa4a9b4);
    const rnd = rng(7);
    for (let x = 64.5; x < 84; x += 2.4) for (const z of [33, 39, 44, 50]) { cbox(0.08, 0.02, 2.4, 0xffffff, x - 1.2, 0.02, z); if (rnd() < 0.7) parkedCar(x, z, 0, [0xe8505b, 0x3d8bfd, 0xf4f4f0, P.yellow, 0x58c25a, 0x33363f, 0x8a5cd6][Math.floor(rnd() * 7)]); }
  }

  // ---------------------------------------------------------------- places: restaurants, café, taquería, pizzería, helados
  interface TerraceOpts { noDeck?: boolean; noLights?: boolean; parasol?: number; chair?: number; menu?: Vec2; planters?: Vec2[] }
  function terrace(x0: number, z0: number, x1: number, z1: number, tables: Vec2[], o: TerraceOpts = {}): Seat[] {
    const out: Seat[] = [];
    if (!o.noDeck) { cquad(x0, z0, x1, z1, 0.035, 0xd9b88c); for (let x = x0 + 0.5; x < x1; x += 0.6) cbox(0.03, 0.005, z1 - z0, 0xc9a67a, x, 0.04, (z0 + z1) / 2); }
    for (const [tx, tz] of tables) {
      ccyl(0.45, 0.45, 0.05, 0xffffff, tx, 0.72, tz, 12); ccyl(0.05, 0.05, 0.72, P.ink, tx, 0, tz, 6); ccyl(0.25, 0.25, 0.03, P.ink, tx, 0, tz, 8);
      for (const side of [-1, 1]) {
        const cx = tx + side * 0.85; cbox(0.42, 0.06, 0.42, o.chair || 0x8c5a3b, cx, 0.42, tz); cbox(0.06, 0.5, 0.42, o.chair || 0x8c5a3b, cx + side * 0.22, 0.45, tz);
        for (const [lx, lz] of [[-0.17, -0.17], [0.17, -0.17], [-0.17, 0.17], [0.17, 0.17]]) cbox(0.04, 0.42, 0.04, P.ink, cx + lx, 0, tz + lz);
        out.push({ x: cx, z: tz, ry: side < 0 ? PI / 2 : -PI / 2 });
      }
      ccyl(0.03, 0.03, 0.3, 0xffffff, tx + 0.1, 0.77, tz, 6); cbox(0.18, 0.01, 0.14, 0xffffff, tx - 0.15, 0.77, tz + 0.1);
      if (o.parasol) { ccyl(0.03, 0.03, 2.2, P.ink, tx, 0.77, tz, 6); const cone = new THREE.ConeGeometry(1.15, 0.45, 8); cone.translate(tx, 2.95, tz); cityAdd(o.parasol, cone, tx, tz); }
    }
    if (!o.noLights) {
      const corners: Vec2[] = [[x0 + 0.15, z0 + 0.15], [x1 - 0.15, z0 + 0.15], [x1 - 0.15, z1 - 0.15], [x0 + 0.15, z1 - 0.15]];
      for (const [px, pz] of corners) ccyl(0.04, 0.05, 2.4, P.ink, px, 0, pz, 6);
      for (let k = 0; k < 4; k++) {
        const [ax, az] = corners[k], [bx, bz] = corners[(k + 1) % 4]; const L = Math.hypot(bx - ax, bz - az); const n = Math.max(2, Math.round(L / 0.55));
        for (let i = 1; i < n; i++) { const t = i / n; const sag = Math.sin(t * PI) * 0.25; corb(0.06, 'BULB', ax + (bx - ax) * t, 2.3 - sag, az + (bz - az) * t); }
      }
    }
    if (o.menu) { const [mx, mz] = o.menu; cbox(0.6, 0.85, 0.05, 0x3a2a20, mx, 0, mz - 0.12); cbox(0.6, 0.85, 0.05, 0x3a2a20, mx, 0, mz + 0.12); cbox(0.48, 0.55, 0.02, 0x26302a, mx, 0.2, mz + 0.15); signMesh('MENÚ', mx, 0.65, mz + 0.17, 0, '#26302a'); }
    if (o.planters) for (const [px, pz] of o.planters) { cbox(0.9, 0.45, 0.45, 0xb97a42, px, 0, pz); corb(0.22, P.leaf, px - 0.2, 0.6, pz); corb(0.2, 0xff6fa1, px + 0.22, 0.58, pz); }
    return out;
  }
  function buildPlaces() {
    cityBuilding(43, 2, 48.8, 9, 1, styleOf('brick'), { shop: 'S', sign: 'RESTAURANTE', awn: [0xe8505b, 0xffffff] });
    seats.rest = terrace(43, 9.6, 48.8, 15.1, [[44.6, 11.2], [47.3, 11.2], [45.9, 13.7]], { parasol: 0xe8505b, menu: [48.3, 14.6], planters: [[43.5, 14.8]] });
    waiterRoutes.rest = [[45.9, 9.9], [44.6, 12.4], [47.3, 12.4], [45.9, 14.8], [45.9, 9.9]];
    cityBuilding(49.4, 2, 55, 9, 1, styleOf('stucco'), { shop: 'S', sign: 'PIZZERÍA', awn: [0x2f9a5a, 0xffffff] });
    seats.pizza = terrace(49.4, 9.6, 55, 15.1, [[51, 11.2], [53.6, 11.2], [52.3, 13.7]], { parasol: 0x2f9a5a, planters: [[54.5, 14.8]] });
    cityBuilding(43, -9, 55, -2, 2, styleOf('pastel'), { shop: 'N', sign: 'BISTRÓ', awn: [0x26305a, 0xf2c542] });
    seats.bistro = terrace(43, -12.8, 55, -9.5, [[45, -11.2], [48.5, -11.2], [52, -11.2]], { parasol: 0x26305a, menu: [54.4, -12.3] });
    waiterRoutes.bistro = [[44, -10.1], [53.5, -10.1]];
    // Café on the plaza with a barista window and terrace.
    cityBuilding(-15.5, 30.5, -10, 34, 1, styleOf('sand'), { shop: 'S', sign: 'CAFÉ', awn: [0x8c5a3b, 0xffffff] });
    seats.cafe = terrace(-15.5, 34.6, -9, 38.8, [[-14, 36.7], [-10.6, 36.7]], { parasol: P.yellow, noLights: true, menu: [-9.5, 38.4] });
    // Taquería food truck.
    cbox(4.2, 1.9, 2.0, P.orange, 3, 0.35, 49.5); cbox(4.2, 0.25, 2.0, 0xffffff, 3, 2.25, 49.5); cbox(2.2, 0.8, 0.04, 0x26302a, 3, 1.1, 48.48); cbox(2.4, 0.06, 0.8, P.yellow, 3, 2.0, 48.1);
    for (const [wx, wz] of [[1.6, 48.5], [4.4, 48.5], [1.6, 50.5], [4.4, 50.5]]) ccyl(0.3, 0.3, 0.2, 0x22252e, wx, 0.05, wz, 10);
    signMesh('TAQUERÍA', 3, 2.75, 48.47, PI, '#e8505b');
    seats.taco = terrace(-2.5, 44.2, 6.5, 46.6, [[-0.5, 45.4], [3.8, 45.4]], { noDeck: true, noLights: true, chair: 0xe8505b });
    // Ice-cream kiosk in the park.
    cbox(1.8, 1.6, 1.4, 0xfff1f5, -1, 0, -23.6); const roof = new THREE.ConeGeometry(1.4, 0.8, 8); roof.translate(-1, 2.0, -23.6); cityAdd(0xff6fa1, roof, -1, -23.6);
    cbox(1.2, 0.5, 0.04, 0x26302a, -1, 0.8, -22.88); signMesh('HELADOS', -1, 1.75, -22.86, 0, '#ff6fa1');
    const cone = new THREE.ConeGeometry(0.25, 0.7, 8); cone.rotateX(PI); cone.translate(0.4, 1.95, -22.8); cityAdd(0xe6b47c, cone, 0.4, -22.8); corb(0.28, 0xffd6e8, 0.4, 2.4, -22.8);
    seats.ice = terrace(-3.5, -22.6, 1.5, -21.6, [[-2.6, -22.1]], { noDeck: true, noLights: true, parasol: 0x22b5a5 }).slice(0, 2);
  }

  // ---------------------------------------------------------------- occlusion safety net: ghost near buildings
  const ghostMat = new Map<THREE.Material, THREE.Material>();
  function ghostOf(m: THREE.Material) { if (!ghostMat.has(m)) { const g = m.clone(); g.transparent = true; g.opacity = 0.25; g.depthWrite = false; ghostMat.set(m, g); } return ghostMat.get(m)!; }
  function occlusion(cx: number, cz: number, gx: number, gz: number) {
    // A raised point hides the ground behind it, away from the camera, by h / tan(elevation) ≈ 1.52·h.
    // Sweep the footprint that way and test it against the office rectangle (with a small margin).
    const covers = (b: Ghostable, ax: number, az: number) => {
      const reach = b.h * 1.52; const [ox0, oz0, ox1, oz1] = OFFICE_RECT;
      for (let i = 1; i <= 10; i++) {
        const t = (i / 10) * reach, sx = -ax * t, sz = -az * t;
        if (b.x0 + sx < ox1 + 0.3 && b.x1 + sx > ox0 - 0.3 && b.z0 + sz < oz1 + 0.3 && b.z1 + sz > oz0 - 0.3) return true;
      }
      return false;
    };
    for (const b of ghostables) {
      if (!b.g) continue;
      const ghost = covers(b, cx, cz) || covers(b, gx, gz);
      if (ghost === b.ghost) continue; b.ghost = ghost;
      b.g.traverse((o) => {
        const m = o as THREE.Mesh; if (!m.isMesh) return;
        if (ghost) { m.userData.solid = m.material; m.material = ghostOf(m.material as THREE.Material); } else if (m.userData.solid) m.material = m.userData.solid;
      });
    }
  }

  return { build, occlusion, seats, waiterRoutes, roofs, lights, fountain: () => fountainSpray };
}
