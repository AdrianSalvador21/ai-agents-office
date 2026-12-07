// Office people built from boxes: legs and arms on pivots (so they can swing), head, face, held props (mug, paddle,
// gamepad) and an accessory by name (see CharacterDef.accessory).
import * as THREE from 'three';
import type { Look } from '@office/core';
import type { Materials } from './materials.ts';
import { P } from './util.ts';

export interface Person {
  root: THREE.Group; body: THREE.Group; head: THREE.Group;
  legL: THREE.Group; legR: THREE.Group; armL: THREE.Group; armR: THREE.Group;
  mug: THREE.Mesh; paddle: THREE.Mesh; pad: THREE.Mesh;
  /** A tablet held in the left hand, shown while the character works (the 'planner' accessory). */
  tablet: THREE.Group | null;
}

type Cb = (w: number, h: number, d: number, color: number, x: number, y: number, z: number, parent: THREE.Object3D) => THREE.Mesh;

export function createBodyParts(mats: Materials) {
  /** A box hanging from a pivot at (x, y): rotate the pivot to swing it. */
  function limb(w: number, h: number, d: number, color: number, x: number, y: number, parent: THREE.Object3D) {
    const pivot = new THREE.Group(); pivot.position.set(x, y, 0); parent.add(pivot);
    const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mats.lam(color)); m.position.y = -h / 2; pivot.add(m); return pivot;
  }
  /** A box standing on y. */
  const cb: Cb = (w, h, d, color, x, y, z, parent) => { const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mats.lam(color)); m.position.set(x, y + h / 2, z); parent.add(m); return m; };
  return { limb, cb };
}

type Accessory = (p: Omit<Person, 'root' | 'mug' | 'paddle' | 'pad'>, L: Look, cb: Cb, lam: Materials['lam']) => void;
/** Accessories by name; each draws on the body, the head or a hand. */
export const ACCESSORIES: Record<string, Accessory> = {
  // Detective: brimmed hat and a trench-coat collar.
  detective: ({ head, body }, _L, cb) => { cb(0.8, 0.04, 0.8, 0x5a3e27, 0, 0.48, 0, head); cb(0.52, 0.2, 0.52, 0x5a3e27, 0, 0.52, 0, head); cb(0.54, 0.05, 0.54, P.ink, 0, 0.54, 0, head); cb(0.62, 0.3, 0.38, 0xb38a55, 0, 0.6, 0, body); },
  // Builder: hard hat and a hi-vis vest.
  hardhat: ({ head, body }, _L, cb) => { cb(0.58, 0.2, 0.58, P.yellow, 0, 0.46, 0, head); cb(0.58, 0.04, 0.2, P.yellow, 0, 0.46, 0.34, head); cb(0.62, 0.1, 0.38, 0xd7ff4a, 0, 0.95, 0, body); cb(0.62, 0.05, 0.38, 0xd7ff4a, 0, 0.8, 0, body); },
  // Glasses and a magnifying glass in the right hand.
  magnifier: ({ head, armR }, _L, cb) => { cb(0.54, 0.05, 0.03, P.ink, 0, 0.25, 0.26, head); cb(0.07, 0.28, 0.07, P.woodLo, 0, -0.92, 0.05, armR); cb(0.22, 0.22, 0.04, 0xbde8ff, 0, -1.12, 0.05, armR); },
  glassesTie: ({ head, body }, _L, cb) => { cb(0.54, 0.05, 0.03, P.ink, 0, 0.25, 0.26, head); cb(0.09, 0.42, 0.02, P.red, 0, 0.9, 0.19, body); },
  // Beret and a pencil behind the ear.
  beret: ({ head }, _L, cb) => { cb(0.58, 0.08, 0.58, 0x5b3a8f, 0.04, 0.48, 0, head); cb(0.2, 0.06, 0.2, 0x5b3a8f, 0.12, 0.56, 0, head); cb(0.04, 0.04, 0.28, P.yellow, 0.27, 0.3, 0, head); },
  clipboard: ({ armL }, _L, cb) => { cb(0.3, 0.4, 0.04, P.woodLo, 0, -0.95, 0.12, armL); cb(0.24, 0.3, 0.01, 0xffffff, 0, -0.9, 0.145, armL); cb(0.1, 0.03, 0.02, P.greyLo, 0, -0.58, 0.15, armL); },
  // Sticky-note pad with a red pen.
  notepad: ({ armR }, _L, cb) => { cb(0.22, 0.3, 0.06, P.yellow, 0, -0.95, 0.12, armR); cb(0.02, 0.3, 0.07, P.red, -0.1, -0.95, 0.12, armR); },
  // Headphones and a keyboard.
  headphones: ({ head, armL }, _L, cb) => { cb(0.6, 0.05, 0.12, P.ink, 0, 0.5, 0, head); cb(0.06, 0.18, 0.16, P.ink, -0.28, 0.24, 0, head); cb(0.06, 0.18, 0.16, P.ink, 0.28, 0.24, 0, head); cb(0.34, 0.03, 0.24, 0x9aa3b5, 0, -0.9, 0.15, armL); },
  // A small globe held in the right hand.
  globe: ({ armR }, _L, cb, lam) => { const gl = new THREE.Mesh(new THREE.IcosahedronGeometry(0.13, 1), lam(0x3d8bfd)); gl.position.set(0, -0.98, 0.14); armR.add(gl); cb(0.16, 0.06, 0.16, P.green, 0, -0.95, 0.14, armR); },
  // Lab collar and a checklist.
  labBand: ({ body, armL }, _L, cb) => { cb(0.62, 0.12, 0.38, P.teal, 0, 1.25, 0, body); cb(0.22, 0.3, 0.03, P.white, 0, -0.95, 0.12, armL); cb(0.16, 0.02, 0.01, P.green, 0, -0.85, 0.14, armL); cb(0.16, 0.02, 0.01, P.green, 0, -0.95, 0.14, armL); },
  visor: ({ head, body }, _L, cb) => { cb(0.56, 0.08, 0.04, P.yellow, 0, 0.22, 0.26, head); cb(0.62, 0.12, 0.38, 0x0891b2, 0, 1.25, 0, body); },
  // Clock badge on the chest and a wristwatch.
  badge: ({ body, armL }, _L, cb) => { cb(0.2, 0.2, 0.03, 0xffffff, 0, 1.05, 0.19, body); cb(0.02, 0.08, 0.01, P.ink, 0, 1.13, 0.205, body); cb(0.06, 0.02, 0.01, P.ink, 0.03, 1.14, 0.205, body); cb(0.18, 0.05, 0.2, P.ink, 0, -0.78, 0, armL); },
  // Planner: hair bun, clipboard, and a tablet she takes out while she works.
  planner: (p, _L, cb) => {
    const { head, armL } = p;
    cb(0.52, 0.42, 0.14, 0x4a2a1a, 0, 0.0, -0.22, head); cb(0.3, 0.4, 0.04, P.woodLo, 0, -0.95, 0.12, armL); cb(0.24, 0.3, 0.01, 0xffffff, 0, -0.9, 0.145, armL); cb(0.18, 0.03, 0.01, 0xff9f1c, 0, -0.82, 0.15, armL);
    const tablet = new THREE.Group(); tablet.position.set(0.2, -0.84, 0.16); armL.add(tablet); cb(0.36, 0.03, 0.27, P.ink, 0, 0, 0, tablet); cb(0.31, 0.01, 0.22, 0x7fd1ff, 0, 0.03, 0, tablet); tablet.visible = false;
    p.tablet = tablet;
  },
  // Casual: short sleeves and shorts (skin on forearms and shins).
  casual: ({ armL, armR, legL, legR }, L, cb) => { [armL, armR].forEach((a) => cb(0.17, 0.36, 0.19, L.skin, 0, -0.6, 0, a)); [legL, legR].forEach((l) => cb(0.23, 0.34, 0.25, L.skin, 0, -0.62, 0, l)); },
};

export function buildPerson(scene: THREE.Scene, mats: Materials, L: Look, accessory?: string): Person {
  const { limb, cb } = createBodyParts(mats);
  const root = new THREE.Group(); scene.add(root);
  const body = new THREE.Group(); root.add(body);
  const legL = limb(0.22, 0.7, 0.24, L.legs, -0.14, 0.7, body), legR = limb(0.22, 0.7, 0.24, L.legs, 0.14, 0.7, body);
  [legL, legR].forEach((l) => cb(0.24, 0.1, 0.3, 0x22252e, 0, -0.72, 0.03, l));
  cb(0.6, 0.7, 0.36, L.shirt, 0, 0.68, 0, body);
  const armL = limb(0.16, 0.6, 0.18, L.shirt, -0.39, 1.35, body), armR = limb(0.16, 0.6, 0.18, L.shirt, 0.39, 1.35, body);
  [armL, armR].forEach((a) => cb(0.16, 0.12, 0.18, L.skin, 0, -0.72, 0, a));
  const head = new THREE.Group(); head.position.y = 1.38; body.add(head);
  cb(0.5, 0.48, 0.48, L.skin, 0, 0, 0, head); cb(0.52, 0.14, 0.5, L.hair, 0, 0.4, 0, head); cb(0.52, 0.3, 0.1, L.hair, 0, 0.18, -0.21, head);
  cb(0.07, 0.07, 0.02, P.ink, -0.11, 0.24, 0.25, head); cb(0.07, 0.07, 0.02, P.ink, 0.11, 0.24, 0.25, head); cb(0.12, 0.03, 0.02, 0xc0705a, 0, 0.1, 0.25, head);
  const parts = { body, head, legL, legR, armL, armR, tablet: null as THREE.Group | null };
  const acc = accessory ? ACCESSORIES[accessory] : undefined;
  if (acc) acc(parts, L, cb, mats.lam);
  const mug = cb(0.12, 0.14, 0.12, 0xffffff, 0, -0.84, 0.1, armR); mug.visible = false;
  const paddle = cb(0.05, 0.26, 0.24, P.red, 0, -0.92, 0.1, armR); paddle.visible = false;
  const pad = cb(0.32, 0.06, 0.14, P.ink, 0.39, -0.8, 0.22, armL); pad.visible = false;
  root.scale.setScalar(0.82);
  return { root, ...parts, mug, paddle, pad };
}
