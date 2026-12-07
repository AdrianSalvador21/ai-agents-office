// Geometry helpers for the office interior: a transform stack (place), static geometry merged per group and colour
// (box/cyl/orb), blob shadows, dynamic meshes placed with the current transform, and named screens.
import * as THREE from 'three';
import type { Materials } from './materials.ts';
import { P, PI } from './util.ts';

export interface Geo {
  place(x: number, z: number, rot: number, fn: () => void, y?: number): void;
  inGroup(name: string, fn: () => void): void;
  box(w: number, h: number, d: number, c: number, x: number, y: number, z: number): void;
  cyl(rt: number, rb: number, h: number, c: number, x: number, y: number, z: number, seg?: number): void;
  orb(r: number, c: number, x: number, y: number, z: number, det?: number): void;
  shadow(x: number, z: number, w: number, d: number): void;
  /** Applies the current transform to an object (for meshes added outside dmesh). */
  applyM(o: THREE.Object3D): void;
  group(name: string): THREE.Group;
  /** Dynamic mesh placed with the current transform, added to the current group (or parent). */
  dmesh(geo: THREE.BufferGeometry, material: THREE.Material, x: number, y: number, z: number, rotY?: number, parent?: THREE.Object3D): THREE.Mesh;
  /** A screen plane; when id is given it is registered in screens[id] so its colour follows a character. */
  screenMesh(id: string | null, w: number, h: number, x: number, y: number, z: number, rot?: number): THREE.Mesh<THREE.PlaneGeometry, THREE.MeshBasicMaterial>;
  screens: Record<string, THREE.Mesh<THREE.PlaneGeometry, THREE.MeshBasicMaterial>[]>;
  /** Merges every static geometry into one mesh per group and colour, plus one shadow mesh. */
  flushStatics(): void;
}

/** Merges geometries (position + normal only) into one non-indexed BufferGeometry. */
export function mergeGeoms(list: THREE.BufferGeometry[]): THREE.BufferGeometry {
  const parts = list.map((g) => (g.index ? g.toNonIndexed() : g));
  let n = 0; parts.forEach((g) => { n += g.attributes.position.count; });
  const pos = new Float32Array(n * 3), nor = new Float32Array(n * 3); let o = 0;
  for (const g of parts) { pos.set(g.attributes.position.array as ArrayLike<number>, o); nor.set(g.attributes.normal.array as ArrayLike<number>, o); o += g.attributes.position.array.length; }
  const out = new THREE.BufferGeometry();
  out.setAttribute('position', new THREE.BufferAttribute(pos, 3)); out.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
  return out;
}

export function createGeo(scene: THREE.Scene, mats: Materials): Geo {
  const statics = new Map<string, THREE.BufferGeometry[]>(); // group|color -> geoms
  const groups: Record<string, THREE.Group> = {};
  let curGroup = 'main';
  let M = new THREE.Matrix4();
  const stack: THREE.Matrix4[] = [];
  const shadowGeoms: THREE.BufferGeometry[] = [];
  const screens: Geo['screens'] = {};

  function place(x: number, z: number, rot: number, fn: () => void, y?: number) {
    stack.push(M.clone());
    const t = new THREE.Matrix4().makeTranslation(x, y || 0, z).multiply(new THREE.Matrix4().makeRotationY(rot || 0));
    M = M.clone().multiply(t); fn(); M = stack.pop()!;
  }
  function inGroup(name: string, fn: () => void) { const prev = curGroup; curGroup = name; fn(); curGroup = prev; }
  function addGeo(geo: THREE.BufferGeometry, color: number) {
    geo.applyMatrix4(M);
    const k = curGroup + '|' + color;
    if (!statics.has(k)) statics.set(k, []);
    statics.get(k)!.push(geo);
  }
  function box(w: number, h: number, d: number, c: number, x: number, y: number, z: number) { const g = new THREE.BoxGeometry(w, h, d); g.translate(x, y + h / 2, z); addGeo(g, c); }
  function cyl(rt: number, rb: number, h: number, c: number, x: number, y: number, z: number, seg?: number) { const g = new THREE.CylinderGeometry(rt, rb, h, seg || 8); g.translate(x, y + h / 2, z); addGeo(g, c); }
  function orb(r: number, c: number, x: number, y: number, z: number, det?: number) { const g = new THREE.IcosahedronGeometry(r, det == null ? 0 : det); g.translate(x, y, z); addGeo(g, c); }
  function shadow(x: number, z: number, w: number, d: number) { const g = new THREE.PlaneGeometry(w, d); g.rotateX(-PI / 2); g.translate(x, 0.015, z); g.applyMatrix4(M); shadowGeoms.push(g); }
  function group(name: string) { if (!groups[name]) { groups[name] = new THREE.Group(); scene.add(groups[name]); } return groups[name]; }
  function flushStatics() {
    for (const [k, list] of statics) { const [gname, color] = k.split('|'); group(gname).add(new THREE.Mesh(mergeGeoms(list), mats.lam(Number(color)))); }
    statics.clear();
    const sm = new THREE.Mesh(mergeGeoms(shadowGeoms), new THREE.MeshBasicMaterial({ color: 0x3a2850, transparent: true, opacity: 0.14, depthWrite: false }));
    scene.add(sm); shadowGeoms.length = 0;
  }
  function dmesh(geo: THREE.BufferGeometry, material: THREE.Material, x: number, y: number, z: number, rotY?: number, parent?: THREE.Object3D) {
    const m = new THREE.Mesh(geo, material); m.position.set(x, y, z); m.rotation.y = rotY || 0; m.updateMatrix(); m.applyMatrix4(M);
    (parent || group(curGroup)).add(m); return m;
  }
  function screenMesh(id: string | null, w: number, h: number, x: number, y: number, z: number, rot?: number) {
    const m = dmesh(new THREE.PlaneGeometry(w, h), new THREE.MeshBasicMaterial({ color: P.screen }), x, y, z, rot) as THREE.Mesh<THREE.PlaneGeometry, THREE.MeshBasicMaterial>;
    if (id) (screens[id] || (screens[id] = [])).push(m);
    return m;
  }
  return { place, inGroup, box, cyl, orb, shadow, applyM: (o) => o.applyMatrix4(M), group, dmesh, screenMesh, screens, flushStatics };
}
