// Street life: pedestrians, joggers, dog walkers, cars, buses, bikes and traffic lights, plus what each phase of the
// day adds (morning exercise, terrace customers, night diners and couples, and at madrugada cute zombies, friendly
// ghosts, a caped vigilante on the rooftops and a lone taxi). Actors are shown only in their phases.
import * as THREE from 'three';
import type { Vec2 } from '@office/core';
import { CITY_R, RING, type City, type Roof } from './city.ts';
import type { Materials } from './materials.ts';
import { P, PI, rng, shadeNum } from './util.ts';

export type Phase = 'madrugada' | 'amanecer' | 'manana' | 'tarde' | 'atardecer' | 'noche';
type Signal = 'go' | 'amber' | 'stop';

/** Route point: [x, z], optionally a light stop for vehicles ([x, z, 'A'|'B']) or a crossing for walkers. */
type RoutePt = [number, number, ...(string)[]];

interface Walker { g: THREE.Group; body: THREE.Group; legL: THREE.Group; legR: THREE.Group; armL: THREE.Group; armR: THREE.Group }
interface WalkerLook { skin: number; hair: number; shirt: number; legs: number; bag?: number; longHair?: boolean; phone?: boolean; cap?: number; umbrella?: number }
interface Dog { g: THREE.Group; legs: THREE.Group[]; tail: THREE.Group; head: THREE.Group; s: number }
interface Vehicle { g: THREE.Group; wheels: THREE.Mesh[]; L: number; rider?: Walker }
interface Hero extends Walker { cape: THREE.Group }
interface HeroNode { x: number; z: number; y: number; mode: 'run' | 'jump' }

// Heterogeneous actors share one loose shape (kind + the fields their kind uses), as in the original scene graph.
type Actor = { kind: 'walker' | 'dog' | 'vehicle' | 'pose' | 'follow' | 'ghost' | 'hero'; off?: boolean; phases?: Phase[] | null; [k: string]: any };

export interface CityLife {
  build(): void;
  update(dt: number, t: number): void;
  /** Shows only the actors that live in this phase of the day. */
  setPhase(ph: Phase): void;
  /** Builds a dog (used for the office dog too). */
  makeDog(o: { size: number; color: number; collar?: number }): Dog;
}

export function createCityLife(scene: THREE.Scene, mats: Materials, city: City, reduced: boolean): CityLife {
  const { lam } = mats;
  const actors: Actor[] = [];
  const geoCache: Record<string, THREE.BoxGeometry> = {};
  const gbox = (w: number, h: number, d: number) => { const k = w + '|' + h + '|' + d; return geoCache[k] || (geoCache[k] = new THREE.BoxGeometry(w, h, d)); };
  function part(parent: THREE.Object3D, w: number, h: number, d: number, color: number, x: number, y: number, z: number) { const m = new THREE.Mesh(gbox(w, h, d), lam(color)); m.position.set(x, y, z); parent.add(m); return m; }
  function pivotPart(parent: THREE.Object3D, w: number, h: number, d: number, color: number, x: number, y: number, z: number) { const p = new THREE.Group(); p.position.set(x, y, z); parent.add(p); const m = new THREE.Mesh(gbox(w, h, d), lam(color)); m.position.y = -h / 2; p.add(m); return p; }
  function makeWalker(o: WalkerLook): Walker {
    const g = new THREE.Group(); scene.add(g);
    const body = new THREE.Group(); g.add(body);
    const legL = pivotPart(body, 0.18, 0.62, 0.2, o.legs, -0.11, 0.62, 0), legR = pivotPart(body, 0.18, 0.62, 0.2, o.legs, 0.11, 0.62, 0);
    part(body, 0.48, 0.58, 0.3, o.shirt, 0, 0.9, 0);
    const armL = pivotPart(body, 0.13, 0.52, 0.15, o.shirt, -0.31, 1.17, 0), armR = pivotPart(body, 0.13, 0.52, 0.15, o.shirt, 0.31, 1.17, 0);
    part(body, 0.4, 0.38, 0.38, o.skin, 0, 1.4, 0); part(body, 0.42, 0.12, 0.4, o.hair, 0, 1.6, 0); part(body, 0.42, 0.22, 0.08, o.hair, 0, 1.48, -0.17);
    if (o.longHair) part(body, 0.42, 0.34, 0.1, o.hair, 0, 1.3, -0.2);
    if (o.cap) { part(body, 0.44, 0.1, 0.42, o.cap, 0, 1.66, 0); part(body, 0.3, 0.04, 0.18, o.cap, 0, 1.62, 0.26); }
    if (o.bag) part(armR, 0.24, 0.26, 0.1, o.bag, 0, -0.6, 0.06);
    if (o.phone) part(armL, 0.08, 0.14, 0.03, 0x22252e, 0, -0.5, 0.12);
    if (o.umbrella) { const u = new THREE.Group(); u.position.set(0, -0.48, 0.05); armR.add(u); part(u, 0.03, 0.9, 0.03, 0x33363f, 0, 0.45, 0); const top = new THREE.Mesh(new THREE.ConeGeometry(0.55, 0.28, 8), lam(o.umbrella)); top.position.y = 0.95; u.add(top); }
    g.scale.setScalar(0.85);
    return { g, body, legL, legR, armL, armR };
  }
  function makeDog(o: { size: number; color: number; collar?: number }): Dog {
    const g = new THREE.Group(); scene.add(g); const s = o.size;
    part(g, 0.26 * s, 0.22 * s, 0.55 * s, o.color, 0, 0.34 * s, 0);
    const head = new THREE.Group(); head.position.set(0, 0.48 * s, 0.32 * s); g.add(head);
    part(head, 0.22 * s, 0.2 * s, 0.22 * s, o.color, 0, 0, 0); part(head, 0.12 * s, 0.1 * s, 0.12 * s, shadeNum(o.color, -0.2), 0, -0.04 * s, 0.14 * s);
    part(head, 0.05 * s, 0.1 * s, 0.05 * s, shadeNum(o.color, -0.3), -0.08 * s, 0.12 * s, -0.02); part(head, 0.05 * s, 0.1 * s, 0.05 * s, shadeNum(o.color, -0.3), 0.08 * s, 0.12 * s, -0.02);
    part(head, 0.02, 0.02, 0.02, 0x15161d, 0, -0.03 * s, 0.21 * s);
    const legs = [[-0.09, 0.2], [0.09, 0.2], [-0.09, -0.2], [0.09, -0.2]].map(([x, z]) => pivotPart(g, 0.07 * s, 0.24 * s, 0.07 * s, shadeNum(o.color, -0.1), x * s, 0.24 * s, z * s));
    const tail = pivotPart(g, 0.05 * s, 0.2 * s, 0.05 * s, o.color, 0, 0.46 * s, -0.28 * s); tail.rotation.x = -0.6;
    part(g, 0.27 * s, 0.04, 0.05, o.collar || P.red, 0, 0.44 * s, 0.26 * s);
    return { g, legs, tail, head, s };
  }
  function makeCar(color: number, bus: boolean): Vehicle {
    const g = new THREE.Group(); scene.add(g);
    const L = bus ? 4.6 : 2.0, Wd2 = bus ? 1.3 : 1.05, Hh = bus ? 1.5 : 0.5;
    part(g, Wd2, Hh, L, color, 0, 0.25 + Hh / 2, 0);
    if (bus) { part(g, Wd2 + 0.02, 0.38, L - 0.6, 0xcfe9f7, 0, 1.15, 0.05); part(g, Wd2 + 0.04, 0.12, L, P.yellow, 0, 0.55, 0); }
    else { part(g, Wd2 - 0.12, 0.38, L * 0.52, shadeNum(color, 0.25), 0, 0.94, -0.1); part(g, Wd2 - 0.1, 0.3, L * 0.48, 0xcfe9f7, 0, 0.93, -0.1); }
    const wheels: THREE.Mesh[] = [];
    for (const [x, z] of [[-1, 1], [1, 1], [-1, -1], [1, -1]]) { const w = new THREE.Mesh(new THREE.CylinderGeometry(0.2, 0.2, 0.14, 10), lam(0x22252e)); w.rotation.z = PI / 2; w.position.set(x * (Wd2 / 2), 0.2, z * (L / 2 - 0.4)); g.add(w); wheels.push(w); }
    const hl = new THREE.MeshBasicMaterial({ color: 0xfff6d0 }), tl = new THREE.MeshBasicMaterial({ color: 0xff4b4b });
    for (const x of [-0.32, 0.32]) { const a = new THREE.Mesh(gbox(0.18, 0.1, 0.03), hl); a.position.set(x * (Wd2 / 1.05), 0.5, L / 2 + 0.01); g.add(a); const b = new THREE.Mesh(gbox(0.18, 0.1, 0.03), tl); b.position.set(x * (Wd2 / 1.05), 0.5, -L / 2 - 0.01); g.add(b); }
    return { g, wheels, L };
  }
  function makeBike(o: WalkerLook): Vehicle {
    const w = makeWalker(o); const g = new THREE.Group(); scene.add(g); scene.remove(w.g); g.add(w.g); w.g.position.y = 0.32;
    const wheels: THREE.Mesh[] = [];
    for (const z of [-0.5, 0.5]) { const wh = new THREE.Mesh(new THREE.TorusGeometry(0.3, 0.04, 4, 12), lam(0x22252e)); wh.rotation.y = PI / 2; wh.position.set(0, 0.3, z); g.add(wh); wheels.push(wh); }
    part(g, 0.05, 0.05, 1.0, P.red, 0, 0.55, 0); part(g, 0.05, 0.4, 0.05, P.red, 0, 0.5, -0.15); part(g, 0.4, 0.04, 0.05, P.ink, 0, 0.85, 0.42);
    return { g, wheels, rider: w, L: 1.2 };
  }

  // Vehicle routes (right-hand traffic, lane centrelines). Points may carry a light stop: [x, z, 'A'|'B'].
  const arc = (cx: number, cz: number, r: number, a0: number, a1: number, n: number): RoutePt[] => Array.from({ length: n + 1 }, (_, i) => { const a = a0 + (a1 - a0) * i / n; return [cx + r * Math.cos(a), cz + r * Math.sin(a)]; });
  const R1: RoutePt[] = [[-24.5, -16.5], [36.5, -16.5], [36.5, 15.2, 'B'], [36.5, 18.75], [14.5, 18.75, 'A'], [-5.8, 18.75, 'A'], [-17.6, 18.75], ...arc(RING.x, RING.z, 6.75, -0.55, -1.35, 4), [-24.5, 15.9]];
  const R2: RoutePt[] = [...arc(RING.x, RING.z, 6.75, 0.55, 0.55, 0), [-10.2, 26.25, 'A'], [9.8, 26.25, 'A'], [55.8, 26.25, 'A'], [58.5, 26.25], [58.5, 51, 'B'], [58.5, 53.5], [14.6, 53.5, 'A'], [-54.9, 53.5], [-31.3, 29.9], ...arc(RING.x, RING.z, 6.75, 2.19, 0.55, 6)];
  const R4: RoutePt[] = [[-24.5, -19.5], [-24.5, -41.5], [16, -41.5], ...arc(16, -21, 20.5, -PI / 2, 0, 8), [36.5, -19.5]];
  // Pedestrian routes (sidewalks). Points with 'cross' wait for the walk signal of that group.
  const P1: RoutePt[] = [[-22, -14], [34, -14], [34, 16.5], [-22, 16.5]];
  const P2: RoutePt[] = [[-16, 28.6], [56, 28.6]];
  const P3: RoutePt[] = [[-23, -24.2], [-14, -26.2], [-6, -31], [2, -29], [8, -24.2], [12.5, -22.2], [2, -29], [-6, -31], [-8, -37], [-2, -40.5], [-8, -37], [-6, -31], [-14, -26.2]];
  const P4: RoutePt[] = [[13, 16.5], [13, 17.3, 'cross', 'B'], [13, 27.7], [13, 28.6], [-8, 28.6], [-8, 27.7, 'cross', 'B'], [-8, 17.3], [-8, 16.5]];
  const P5: RoutePt[] = [[-22, -22.2], [12, -22.2]];
  const P6: RoutePt[] = [[42, -16], [42, 16.3]];
  const P7: RoutePt[] = [[-12, 32], [5, 32], [5, 49], [-12, 49]];
  const P8: RoutePt[] = [[-30.2, -14], [-30.2, 12]];
  const P9: RoutePt[] = [[64, -16], [64, 16.3]];
  const LOOKS2: WalkerLook[] = [
    { skin: 0xf2c39a, hair: 0x3b2a1e, shirt: 0xe8505b, legs: 0x2b2f3d }, { skin: 0xc98d62, hair: 0x1f1f27, shirt: 0x3d8bfd, legs: 0x3a3f55, bag: 0xb97a42 },
    { skin: 0xe8b48c, hair: 0xd0892f, shirt: 0xffd23f, legs: 0x26305a, longHair: true, phone: true }, { skin: 0x8d5a3b, hair: 0x15161d, shirt: 0x22b5a5, legs: 0x2b2f3d, cap: 0xff8c42 },
    { skin: 0xf2c39a, hair: 0x7a4520, shirt: 0x8a5cd6, legs: 0x3a3f55, umbrella: 0xff6fa1 }, { skin: 0xc98d62, hair: 0x2a2a33, shirt: 0xf4f4f0, legs: 0x2f4c7a, bag: 0x26305a },
    { skin: 0xe8b48c, hair: 0x5a3a1e, shirt: 0xff8c42, legs: 0x2b2f3d, longHair: true }, { skin: 0xf2c39a, hair: 0xb5651d, shirt: 0x58c25a, legs: 0x3a3f55, phone: true },
    { skin: 0x8d5a3b, hair: 0x15161d, shirt: 0x26305a, legs: 0x26305a, umbrella: 0xffd23f }, { skin: 0xe8b48c, hair: 0x1f1f27, shirt: 0xff6fa1, legs: 0x2b2f3d, longHair: true, bag: 0xffffff },
    { skin: 0xc98d62, hair: 0x3b2a1e, shirt: 0x14a3c7, legs: 0x2b2f3d, cap: 0xe8505b }, { skin: 0xf2c39a, hair: 0x6a2c4a, shirt: 0xd7ff4a, legs: 0x26305a },
  ];
  const signal: Record<'A' | 'B', Signal> = { A: 'go', B: 'stop' };
  interface WalkOpts { start?: number; speed?: number; jog?: boolean; pingpong?: boolean; shops?: boolean }
  function addWalker(look: WalkerLook, route: RoutePt[], o: WalkOpts): Actor {
    const w = makeWalker(look); const i = o.start || 0;
    const a: Actor = { kind: 'walker', w, route, i: (i + 1) % route.length, x: route[i][0], z: route[i][1], speed: (o.speed || 1.25), jog: !!o.jog, pingpong: !!o.pingpong, dir: 1, wait: 0, face: null, shops: !!o.shops, phase: Math.random() * 6 };
    w.g.position.set(a.x, 0, a.z); actors.push(a); return a;
  }
  function addVehicle(route: RoutePt[], start: number, mk: Vehicle, o: { max?: number; bus?: boolean; bike?: boolean }): Actor {
    const v: Actor = { kind: 'vehicle', route, i: (start + 1) % route.length, x: route[start][0], z: route[start][1], speed: 0, max: o.max || 4.6, obj: mk, L: mk.L, bus: !!o.bus, bike: !!o.bike, hold: 0, waited: -1, ry: 0 };
    const nx = route[v.i]; v.ry = Math.atan2(nx[0] - v.x, nx[1] - v.z); actors.push(v); return v;
  }
  function leashFor(): THREE.Line<THREE.BufferGeometry, THREE.LineBasicMaterial> {
    const leash = new THREE.Line(new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(), new THREE.Vector3()]), new THREE.LineBasicMaterial({ color: 0x33363f }));
    scene.add(leash); return leash;
  }
  function build() {
    const few = reduced; const L = LOOKS2;
    const plan: [WalkerLook, RoutePt[], WalkOpts][] = [
      [L[0], P1, { start: 0 }], [L[1], P1, { start: 2, speed: 1.1 }], [L[3], P1, { start: 1, speed: 3.0, jog: true }],
      [L[2], P2, { pingpong: true, shops: true }], [L[4], P2, { pingpong: true, shops: true, start: 1 }],
      [L[5], P3, { start: 3 }], [L[10], P3, { start: 7, speed: 3.1, jog: true }], [L[7], P4, { start: 0 }], [L[9], P4, { start: 4 }],
      [L[6], P6, { pingpong: true }], [L[11], P7, { start: 2, speed: 1.0 }], [L[0], P8, { pingpong: true, start: 1 }], [L[2], P9, { pingpong: true }],
    ];
    (few ? plan.slice(0, 6) : plan).forEach(([look, route, o]) => addWalker(look, route, o));
    const dogs: [WalkerLook, RoutePt[], WalkOpts, { size: number; color: number }][] = [[L[8], P1, { start: 3, speed: 1.0 }, { size: 1.0, color: 0xc98d4a }], [L[11], P3, { start: 9, speed: 1.0 }, { size: 0.7, color: 0xf4f4f0 }], [L[1], P5, { pingpong: true, speed: 1.0 }, { size: 1.3, color: 0x3a2a20 }]];
    (few ? dogs.slice(0, 1) : dogs).forEach(([look, route, o, d]) => {
      const owner = addWalker(look, route, o); const dog = makeDog(d);
      const leash = leashFor(); dog.g.position.set(owner.x - 0.6, 0, owner.z); actors.push({ kind: 'dog', dog, owner, leash });
    });
    const cars: [RoutePt[], number, number][] = [[R1, 0, 0xe8505b], [R1, 4, 0x3d8bfd], [R2, 3, 0xffd23f], [R2, 9, 0xf4f4f0], [R2, 1, 0x58c25a], [R4, 1, 0x8a5cd6], [R4, 6, 0xff8c42]];
    (few ? cars.slice(0, 3) : cars).forEach(([r, s, c]) => addVehicle(r, s, makeCar(c, false), {}));
    if (!few) { addVehicle(R1, 2, makeCar(0x22b5a5, true), { bus: true, max: 3.6 }); addVehicle(R2, 6, makeBike({ skin: 0xf2c39a, hair: 0x22232b, shirt: 0x22b5a5, legs: 0x2b2f3d, cap: 0xffd23f }), { bike: true, max: 3.2 }); }
    buildLifeExtras(); buildCityLife(); assignBasePhases();
  }
  function animWalker(w: Walker, t: number, moving: boolean, jog: boolean, phase: number) {
    const sp = jog ? 13 : 8, amp = (jog ? 0.9 : 0.55) * (reduced ? 0.4 : 1);
    const s = moving ? Math.sin(t * sp + phase) * amp : 0;
    w.legL.rotation.x = s; w.legR.rotation.x = -s; w.armL.rotation.x = -s * (jog ? 1.2 : 0.8); w.armR.rotation.x = s * (jog ? 1.2 : 0.8);
    if (jog && moving) { w.armL.rotation.x -= 0.6; w.armR.rotation.x -= 0.6; }
    w.body.position.y = moving ? Math.abs(Math.sin(t * sp + phase)) * (jog ? 0.09 : 0.04) : 0;
  }
  const SHOP_STOPS = [-8, 2, 20, 30, 46];
  function update(dt: number, t: number) {
    // Signals: A (east-west) 0-9 s green, 9-10 amber; B (north-south) 10.5-19 green, 19-20 amber.
    const cyc = t % 20;
    signal.A = cyc < 9 ? 'go' : cyc < 10 ? 'amber' : 'stop';
    signal.B = cyc >= 10.5 && cyc < 19 ? 'go' : cyc >= 19 ? 'amber' : 'stop';
    for (const l of city.lights) { const s = signal[l.grp]; l.heads.red.material.color.setHex(s === 'stop' ? 0xff4b4b : 0x4a2020); l.heads.amber.material.color.setHex(s === 'amber' ? 0xffc23f : 0x4a3a10); l.heads.green.material.color.setHex(s === 'go' ? 0x58e06a : 0x1d3a22); }
    const fountainSpray = city.fountain();
    if (fountainSpray && !reduced) { fountainSpray.scale.y = 0.85 + Math.sin(t * 6) * 0.15; fountainSpray.rotation.y = t; }
    const slow = reduced ? 0.6 : 1;
    for (const a of actors) {
      if (a.off) continue;
      if (a.kind !== 'walker' && a.kind !== 'dog' && a.kind !== 'vehicle') { updateExtra(a, dt, t); continue; }
      if (a.kind === 'walker') {
        let moving = false;
        if (a.wait > 0) { a.wait -= dt; if (a.face != null) a.w.g.rotation.y = a.face; }
        else {
          const tg: RoutePt = a.route[a.i];
          const waitSignal = tg[2] === 'cross' && signal[tg[3] as 'A' | 'B'] !== 'go';
          const dx = tg[0] - a.x, dz = tg[1] - a.z, d = Math.hypot(dx, dz), st = a.speed * slow * dt;
          if (d <= st) {
            a.x = tg[0]; a.z = tg[1];
            if (!waitSignal) {
              if (a.pingpong) { if (a.i === a.route.length - 1 || a.i === 0) a.dir = a.i === 0 ? 1 : -1; a.i += a.dir; } else a.i = (a.i + 1) % a.route.length;
            }
          } else {
            a.x += dx / d * st; a.z += dz / d * st; moving = true; a.w.g.rotation.y = Math.atan2(dx, dz);
            if (a.shops && !a.jog && Math.random() < dt * 0.1) { if (SHOP_STOPS.some((sx) => Math.abs(sx - a.x) < 0.5)) { a.wait = 2 + Math.random() * 3; a.face = 0; } }
          }
        }
        a.w.g.position.set(a.x, 0.05, a.z); animWalker(a.w, t, moving, a.jog, a.phase); styleWalker(a, t, moving);
      } else if (a.kind === 'dog') {
        const o = a.owner, dg: Dog = a.dog, ry = o.w.g.rotation.y;
        const tx = o.x - Math.sin(ry) * 0.9 + Math.cos(ry) * 0.45, tz = o.z - Math.cos(ry) * 0.9 - Math.sin(ry) * 0.45;
        const p = dg.g.position, dx = tx - p.x, dz = tz - p.z, d = Math.hypot(dx, dz); const moving = d > 0.08;
        if (moving) { const st = Math.min(d, (o.speed * 1.4 + d) * slow * dt); p.x += dx / d * st; p.z += dz / d * st; dg.g.rotation.y = Math.atan2(dx, dz); }
        const tr = moving ? Math.sin(t * 16) * 0.6 * (reduced ? 0.4 : 1) : 0;
        dg.legs[0].rotation.x = tr; dg.legs[3].rotation.x = tr; dg.legs[1].rotation.x = -tr; dg.legs[2].rotation.x = -tr;
        dg.tail.rotation.z = Math.sin(t * (reduced ? 4 : 14)) * 0.6; dg.head.rotation.y = moving ? 0 : Math.sin(t * 1.3) * 0.3;
        p.y = 0.05 + (moving ? Math.abs(Math.sin(t * 16)) * 0.03 : 0);
        const hx = o.x + Math.cos(ry) * 0.27 + Math.sin(ry) * 0.1, hz = o.z - Math.sin(ry) * 0.27 + Math.cos(ry) * 0.1;
        const pos = a.leash.geometry.attributes.position as THREE.BufferAttribute;
        pos.setXYZ(0, hx, 0.55, hz); pos.setXYZ(1, p.x + Math.sin(dg.g.rotation.y) * 0.26 * dg.s, 0.45 * dg.s, p.z + Math.cos(dg.g.rotation.y) * 0.26 * dg.s); pos.needsUpdate = true;
      } else {
        const tg: RoutePt = a.route[a.i]; const dx = tg[0] - a.x, dz = tg[1] - a.z, d = Math.hypot(dx, dz);
        const hx = Math.sin(a.ry), hz = Math.cos(a.ry);
        const stop = tg[2] as 'A' | 'B' | undefined;
        let target = a.max * slow;
        if (stop && signal[stop] !== 'go') target = Math.min(target, Math.max(0, (d - 0.2) * 1.6));
        for (const b of actors) {
          if (b === a || b.kind !== 'vehicle' || b.off) continue;
          const rx = b.x - a.x, rz = b.z - a.z; const ahead = rx * hx + rz * hz, lat = Math.abs(rx * hz - rz * hx);
          if (ahead > 0 && lat < 1.1) { const gap = ahead - (a.L + b.L) / 2; if (gap < 3) target = Math.min(target, Math.max(0, (gap - 0.6) * 1.5)); }
        }
        if (a.bus) { const nearStop = Math.hypot(a.x - 2, a.z - 18.75) < 0.4; if (nearStop && a.waited < t - 20) { a.hold = 4; a.waited = t; } if (a.hold > 0) { a.hold -= dt; target = 0; } }
        a.speed += (target - a.speed) * Math.min(1, dt * (target < a.speed ? 5 : 1.4));
        const st = a.speed * dt;
        if (d <= Math.max(st, 0.05)) { if (!(stop && signal[stop] !== 'go' && d < 0.3)) { a.x = tg[0]; a.z = tg[1]; a.i = (a.i + 1) % a.route.length; } }
        else { a.x += dx / d * st; a.z += dz / d * st; }
        const want = Math.atan2(dx, dz); let diff = want - a.ry; while (diff > PI) diff -= 2 * PI; while (diff < -PI) diff += 2 * PI;
        if (d > 0.05) a.ry += diff * Math.min(1, dt * 7);
        const obj: Vehicle = a.obj;
        obj.g.position.set(a.x, 0.05, a.z); obj.g.rotation.y = a.ry;
        obj.wheels.forEach((w) => { w.rotation.x += a.speed * dt / 0.2; });
        if (a.bike && obj.rider) { const ped = a.speed > 0.2 ? Math.sin(t * 9) * 0.8 : 0; obj.rider.legL.rotation.x = -1.2 + ped; obj.rider.legR.rotation.x = -1.2 - ped; obj.rider.armL.rotation.x = obj.rider.armR.rotation.x = -1.1; }
      }
    }
  }

  // ================================================================== life per phase
  const DAYTIME: Phase[] = ['manana', 'tarde', 'atardecer'];
  function rootsOf(a: Actor): THREE.Object3D[] {
    if (a.kind === 'walker' || a.kind === 'pose' || a.kind === 'follow') return [a.w.g];
    if (a.kind === 'dog') return [a.dog.g, a.leash];
    if (a.kind === 'vehicle') return [a.obj.g];
    return [a.g];
  }
  function setActorActive(a: Actor, on: boolean) { a.off = !on; for (const r of rootsOf(a)) r.visible = on; }
  function setPhase(ph: Phase) { for (const a of actors) setActorActive(a, !a.phases || a.phases.includes(ph)); }
  function seatedPose(w: Walker) { w.body.position.y = -0.36; w.legL.rotation.x = w.legR.rotation.x = -1.45; }
  type Pose = 'sit' | 'eat' | 'drink' | 'phone' | 'yoga' | 'stretch' | 'pushup' | 'jacks' | 'bake';
  function addPose(look: WalkerLook, x: number, z: number, ry: number, pose: Pose, phases: Phase[], extra?: 'cup' | 'fork' | 'cone' | 'apron') {
    const w = makeWalker(look); w.g.position.set(x, 0.05, z); w.g.rotation.y = ry;
    if (extra === 'cup') part(w.armR, 0.1, 0.12, 0.1, 0xffffff, 0, -0.58, 0.1);
    if (extra === 'fork') part(w.armR, 0.03, 0.2, 0.03, 0xcfd4de, 0, -0.62, 0.14);
    if (extra === 'cone') { const c = new THREE.Mesh(new THREE.ConeGeometry(0.08, 0.2, 6), lam(0xe6b47c)); c.rotation.x = PI; c.position.set(0, -0.62, 0.12); w.armR.add(c); }
    if (extra === 'apron') part(w.body, 0.5, 0.5, 0.05, 0xffffff, 0, 0.85, 0.16);
    const a: Actor = { kind: 'pose', w, pose, phases, ph: Math.random() * 6 };
    if (pose === 'sit' || pose === 'eat' || pose === 'drink' || pose === 'phone') seatedPose(w);
    actors.push(a); return a;
  }
  function addFollower(look: WalkerLook, leader: Actor, side: number, phases: Phase[]) {
    const w = makeWalker(look); const a: Actor = { kind: 'follow', w, leader, side, phases }; actors.push(a); return a;
  }
  function makeGhost() {
    const g = new THREE.Group(); scene.add(g);
    const mat = new THREE.MeshBasicMaterial({ color: 0xf4f6ff, transparent: true, opacity: 0.62, depthWrite: false });
    const head = new THREE.Mesh(new THREE.SphereGeometry(0.42, 12, 10), mat); head.position.y = 0.55; g.add(head);
    const tail = new THREE.Mesh(new THREE.ConeGeometry(0.42, 0.7, 12, 1, true), mat); tail.rotation.x = PI; tail.position.y = 0.15; g.add(tail);
    const dark = new THREE.MeshBasicMaterial({ color: 0x2a2d3a });
    for (const sx of [-0.13, 0.13]) { const e = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.11, 0.02), dark); e.position.set(sx, 0.62, 0.4); g.add(e); }
    for (const [mx, my] of [[-0.09, 0.47], [0, 0.44], [0.09, 0.47]]) { const s = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.03, 0.02), dark); s.position.set(mx, my, 0.4); g.add(s); }
    const blush = new THREE.MeshBasicMaterial({ color: 0xffb3c8 }); for (const sx of [-0.22, 0.22]) { const b = new THREE.Mesh(new THREE.BoxGeometry(0.07, 0.04, 0.02), blush); b.position.set(sx, 0.52, 0.36); g.add(b); }
    const glow = new THREE.Sprite(new THREE.SpriteMaterial({ map: mats.glowTex(), color: 0xcfe0ff, transparent: true, opacity: 0.55, blending: THREE.AdditiveBlending, depthWrite: false }));
    glow.scale.set(2.4, 2.4, 1); glow.position.y = 0.45; g.add(glow);
    return g;
  }
  function makeHero(): Hero {
    const g = new THREE.Group(); scene.add(g); const suit = 0x2b2f3d, dark = 0x17181f;
    const body = new THREE.Group(); g.add(body);
    const legL = pivotPart(body, 0.18, 0.62, 0.2, suit, -0.11, 0.62, 0), legR = pivotPart(body, 0.18, 0.62, 0.2, suit, 0.11, 0.62, 0);
    part(body, 0.5, 0.6, 0.32, suit, 0, 0.92, 0); part(body, 0.52, 0.07, 0.34, 0x8a7a3a, 0, 0.66, 0);
    const armL = pivotPart(body, 0.14, 0.54, 0.16, suit, -0.32, 1.2, 0), armR = pivotPart(body, 0.14, 0.54, 0.16, suit, 0.32, 1.2, 0);
    part(body, 0.4, 0.4, 0.4, dark, 0, 1.42, 0); part(body, 0.3, 0.12, 0.04, 0xe8b48c, 0, 1.3, 0.2);
    for (const sx of [-0.13, 0.13]) { const ear = new THREE.Mesh(new THREE.ConeGeometry(0.06, 0.2, 4), lam(dark)); ear.position.set(sx, 1.72, 0); body.add(ear); }
    const eyes = new THREE.Mesh(new THREE.BoxGeometry(0.26, 0.04, 0.02), new THREE.MeshBasicMaterial({ color: 0xffffff })); eyes.position.set(0, 1.45, 0.205); body.add(eyes);
    const capePivot = new THREE.Group(); capePivot.position.set(0, 1.25, -0.18); body.add(capePivot);
    const cg = new THREE.PlaneGeometry(0.85, 1.15, 1, 3); cg.translate(0, -0.575, 0);
    const cape = new THREE.Mesh(cg, new THREE.MeshLambertMaterial({ color: dark, side: THREE.DoubleSide })); capePivot.add(cape);
    g.scale.setScalar(0.9);
    return { g, body, legL, legR, armL, armR, cape: capePivot };
  }
  function heroPath(): HeroNode[] | null {
    const cand = city.roofs.filter((r) => r.h >= 5 && r.x1 - r.x0 > 4);
    if (!cand.length) return null;
    const cen = (r: Roof): Vec2 => [(r.x0 + r.x1) / 2, (r.z0 + r.z1) / 2];
    let cur = cand.reduce((b, r) => (Math.hypot(cen(r)[0] + 40, cen(r)[1] + 40) < Math.hypot(cen(b)[0] + 40, cen(b)[1] + 40) ? r : b));
    const chain = [cur]; const used = new Set([cur]);
    for (let k = 0; k < 8; k++) {
      const [cx, cz] = cen(cur); let best: Roof | null = null, bd = 1e9;
      for (const r of cand) { if (used.has(r)) continue; const [x, z] = cen(r); const d = Math.hypot(x - cx, z - cz); if (d < 14 && d < bd) { bd = d; best = r; } }
      if (!best) break; chain.push(best); used.add(best); cur = best;
    }
    // Nodes: run on each roof to its edge, jump to the next roof's edge.
    const nodes: HeroNode[] = [];
    const clampTo = (r: Roof, x: number, z: number): Vec2 => [Math.max(r.x0 + 0.4, Math.min(r.x1 - 0.4, x)), Math.max(r.z0 + 0.4, Math.min(r.z1 - 0.4, z))];
    for (let i = 0; i < chain.length; i++) {
      const r = chain[i]; const [cx, cz] = cen(r); const y = r.h + 0.2;
      if (i > 0) { const [px, pz] = cen(chain[i - 1]); const [ex, ez] = clampTo(r, px, pz); nodes.push({ x: ex, z: ez, y, mode: 'jump' }); }
      nodes.push({ x: cx, z: cz, y, mode: 'run' });
      if (i < chain.length - 1) { const [nx, nz] = cen(chain[i + 1]); const [ex, ez] = clampTo(r, nx, nz); nodes.push({ x: ex, z: ez, y, mode: 'run' }); }
    }
    return nodes.length > 2 ? nodes : null;
  }

  function buildLifeExtras() {
    const L = LOOKS2; const few = reduced; const SEATS = city.seats;
    const MORNING: Phase[] = ['amanecer', 'manana'], NIGHT: Phase[] = ['atardecer', 'noche'], LATE: Phase[] = ['madrugada'];
    // Morning: joggers, cyclists, park exercise, street sweeper, bakery opening.
    const j1 = addWalker(L[10], P3, { start: 2, speed: 3.0, jog: true }); j1.phases = MORNING;
    const j2 = addWalker(L[7], P5, { pingpong: true, speed: 3.2, jog: true }); j2.phases = MORNING;
    if (!few) {
      const c1 = addVehicle(R1, 6, makeBike({ skin: 0xc98d62, hair: 0x15161d, shirt: 0xff8c42, legs: 0x2b2f3d, cap: 0x3d8bfd }), { bike: true, max: 3.0 }); c1.phases = MORNING;
      const c2 = addVehicle(R4, 3, makeBike({ skin: 0xe8b48c, hair: 0x7a4520, shirt: 0x8a5cd6, legs: 0x26305a, cap: 0xffffff }), { bike: true, max: 3.2 }); c2.phases = MORNING;
    }
    const ex: [WalkerLook, number, number, number, Pose][] = [[L[2], -18, -28, 0.4, 'yoga'], [L[9], -15, -27.4, -0.3, 'stretch'], [L[3], -21, -29.6, 0.8, 'pushup'], [L[11], -9.5, -27.6, 0, 'jacks']];
    (few ? ex.slice(0, 2) : ex).forEach(([lk, x, z, ry, pose]) => addPose(lk, x, z, ry, pose, MORNING));
    const sw = addWalker({ skin: 0xc98d62, hair: 0x2a2a33, shirt: 0x2f9a5a, legs: 0x2b2f3d, cap: 0xff8c42 }, [[-16, 16.4], [33, 16.4]], { pingpong: true, speed: 0.6 });
    sw.style = 'sweep'; sw.phases = ['amanecer']; const broom = new THREE.Group(); broom.position.set(0, -0.5, 0.25); sw.w.armR.add(broom);
    part(broom, 0.04, 1.0, 0.04, 0x8c5a3b, 0, -0.1, 0.15); part(broom, 0.3, 0.12, 0.12, 0xf2c542, 0, -0.62, 0.2);
    addPose({ skin: 0xe8b48c, hair: 0x5a3a1e, shirt: 0xf4f4f0, legs: 0x26305a, cap: 0xffffff }, -12.7, 34.5, 0, 'bake', ['amanecer'], 'apron');
    // Day terraces: coffee drinkers + lunch.
    SEATS.cafe.slice(0, few ? 2 : 4).forEach((s, i) => addPose(L[(i * 3) % 12], s.x, s.z, s.ry, 'drink', ['amanecer', 'manana', 'tarde'], 'cup'));
    SEATS.rest.slice(0, few ? 2 : 4).forEach((s, i) => addPose(L[(i * 5 + 1) % 12], s.x, s.z, s.ry, 'eat', ['tarde'], 'fork'));
    SEATS.ice.forEach((s, i) => addPose(L[(i * 7 + 2) % 12], s.x, s.z, s.ry, 'eat', ['manana', 'tarde'], 'cone'));
    // Night: diners, waiters, couples, bench sitters.
    const NIGHTDIN: Phase[] = ['noche'];
    [...SEATS.rest.slice(0, 4), ...SEATS.pizza.slice(0, 4), ...SEATS.bistro.slice(0, 4), ...SEATS.taco.slice(0, 2)].slice(0, few ? 6 : 14)
      .forEach((s, i) => addPose(L[(i * 5 + 3) % 12], s.x, s.z, s.ry, i % 3 === 1 ? 'drink' : 'eat', i < 4 ? ['tarde', ...NIGHTDIN] : NIGHTDIN, i % 3 === 1 ? 'cup' : 'fork'));
    for (const key of ['rest', 'bistro']) { const wt = addWalker({ skin: 0xf2c39a, hair: 0x1f1f27, shirt: 0xffffff, legs: 0x15161d }, city.waiterRoutes[key], { pingpong: key === 'bistro', speed: 1.0 }); wt.style = 'waiter'; wt.phases = ['tarde', 'noche']; part(wt.w.armR, 0.4, 0.03, 0.3, 0xcfd4de, 0, -0.55, 0.2); }
    const couples: [RoutePt[], WalkOpts][] = [[P2, { pingpong: true, speed: 0.8 }], [P3, { start: 4, speed: 0.75 }], [P7, { start: 1, speed: 0.7 }]];
    (few ? couples.slice(0, 1) : couples).forEach(([route, o], i) => {
      const lead = addWalker(L[(i * 4 + 1) % 12], route, o); lead.phases = NIGHT; lead.style = 'holdR';
      addFollower(L[(i * 4 + 6) % 12], lead, 0.48, NIGHT);
    });
    ([[-20, -24.6, 0], [-10, -27.1, 0], [0, -26.6, PI], [-4, 35.6, 0]] as [number, number, number][]).slice(0, few ? 2 : 4).forEach(([x, z, ry], i) => addPose(L[(i * 3 + 4) % 12], x, z, ry, i % 2 ? 'phone' : 'sit', NIGHT));
    // Madrugada: cute zombies, friendly ghosts, a caped vigilante on the rooftops, a lone taxi.
    const ZL = (shirt: number): WalkerLook => ({ skin: 0x8bd17c, hair: 0x3a4a2a, shirt, legs: 0x4a4458 });
    ([[P1, 0], [P1, 2], [P2, 0], [P6, 0], [P8, 0]] as [RoutePt[], number][]).slice(0, few ? 2 : 5).forEach(([route, s], i) => { const z = addWalker(ZL([0x8a7aa0, 0x7f8a96, 0xa08a6a, 0x6a8aa0, 0x9a6a7a][i]), route, { start: s, pingpong: route.length === 2, speed: 0.42 }); z.style = 'zombie'; z.phases = LATE; });
    const ghostRoutes = [P3, P7, arc(RING.x, RING.z, 12.5, 0, 2 * PI, 16)];
    ghostRoutes.slice(0, few ? 1 : 3).forEach((route, i) => { const g = makeGhost(); actors.push({ kind: 'ghost', g, route, i: 1, x: route[0][0], z: route[0][1], speed: 0.7 + i * 0.15, ph: i * 2, phases: LATE }); });
    const path = heroPath();
    if (path) { const h = makeHero(); h.g.position.set(path[0].x, path[0].y, path[0].z); actors.push({ kind: 'hero', h, g: h.g, path, i: 1, dir: 1, x: path[0].x, y: path[0].y, z: path[0].z, from: path[0], prog: 0, wait: 0, phases: LATE }); }
    const taxi = makeCar(0xffd23f, false); part(taxi.g, 0.5, 0.18, 0.3, 0xffffff, 0, 1.2, -0.1); part(taxi.g, 1.06, 0.06, 2.0, 0x22252e, 0, 0.5, 0);
    const tv = addVehicle(R2, 4, taxi, { max: 4.0 }); tv.phases = ['madrugada', 'noche'];
  }
  // The whole city, not only the blocks around the office: cars (both directions, right-hand lanes) and people on both
  // sidewalks of every long road, and every terrace seat taken. Generated from the roads, with a fixed seed.
  function buildCityLife() {
    const L = LOOKS2; const few = reduced; const r = rng(9090); const SEATS = city.seats;
    const pick = <T>(arr: T[]): T => arr[Math.floor(r() * arr.length)];
    const CAR_COLORS = [0xe8505b, 0x3d8bfd, 0xffd23f, 0xf4f4f0, 0x58c25a, 0x8a5cd6, 0xff8c42, 0x22252e, 0x9aa3b5, 0x14a3c7, 0xc98d4a];
    const ALL: Phase[] = ['amanecer', 'manana', 'tarde', 'atardecer', 'noche'];
    const DAY: Phase[] = ['manana', 'tarde', 'atardecer'];
    // [from, to, lane offset from the centreline]
    const LINES: [Vec2, Vec2, number][] = [
      [[-CITY_R, -18], [CITY_R, -18], 1.5], [[60, -CITY_R], [60, CITY_R], 1.5], [[-60, -CITY_R], [-60, CITY_R], 1.5],
      [[-CITY_R, 55], [CITY_R, 55], 1.5], [[-CITY_R, -70], [CITY_R, -70], 1.5], [[-26, 13.5], [-26, -CITY_R], 1.5],
      [[-26, 31.5], [-26, CITY_R], 1.5], [[12, 27.5], [12, CITY_R], 1.5], [[16, -43], [-CITY_R, -43], 1.5],
      [[-17, 22.5], [CITY_R, 22.5], 1.25], [[-CITY_R, 22.5], [-35, 22.5], 1.25], [[38, 17.5], [38, -21], 1.5],
    ];
    let carN = 0;
    for (const [a, b, off] of LINES) {
      const dx = b[0] - a[0], dz = b[1] - a[1], len = Math.hypot(dx, dz); const rx = -dz / len, rz = dx / len; // right of a→b
      const loop: RoutePt[] = [[a[0] + rx * off, a[1] + rz * off], [b[0] + rx * off, b[1] + rz * off], [b[0] - rx * off, b[1] - rz * off], [a[0] - rx * off, a[1] - rz * off]];
      const nCars = few ? 1 : len > 120 ? 3 : 2;
      for (let i = 0; i < nCars; i++) {
        const bus = !few && carN % 9 === 4; const bike = !few && carN % 7 === 3;
        const v = addVehicle(loop, (i * 2) % 4, bike ? makeBike(pick(L)) : makeCar(pick(CAR_COLORS), bus), bus ? { bus: true, max: 3.4 } : bike ? { bike: true, max: 3.0 } : { max: 4.2 + r() * 1.2 });
        // Spread the cars along the loop instead of starting together.
        const t0 = r(); const p0 = loop[v.i === 0 ? 3 : v.i - 1], p1 = loop[v.i]; v.x = p0[0] + (p1[0] - p0[0]) * t0; v.z = p0[1] + (p1[1] - p0[1]) * t0;
        if (!bus && !bike) v.phases = carN % 3 === 0 ? ALL : DAY;
        carN++;
      }
      // Sidewalks on both sides.
      const sw = (off > 1.4 ? 3 : 5) + 1.2;
      for (const side of [1, -1]) {
        const route: RoutePt[] = [[a[0] + rx * sw * side, a[1] + rz * sw * side], [b[0] + rx * sw * side, b[1] + rz * sw * side]];
        const nPeople = few ? 1 : len > 120 ? 3 : 2;
        for (let i = 0; i < nPeople; i++) {
          const jog = r() < 0.15;
          const w = addWalker(pick(L), route, { pingpong: true, start: r() < 0.5 ? 0 : 1, speed: jog ? 2.8 : 0.9 + r() * 0.5, jog });
          const t0 = r(); w.x = route[0][0] + (route[1][0] - route[0][0]) * t0; w.z = route[0][1] + (route[1][1] - route[0][1]) * t0;
          w.phases = jog ? ['amanecer', 'manana', 'atardecer'] : r() < 0.35 ? ['manana', 'tarde', 'atardecer', 'noche'] : DAY;
        }
        if (!few && r() < 0.3) {
          const owner = addWalker(pick(L), route, { pingpong: true, start: 0, speed: 0.9 }); const dog = makeDog({ size: 0.7 + r() * 0.6, color: pick([0xc98d4a, 0xf4f4f0, 0x3a2a20, 0x8b5a2b, 0xd9c59a]) });
          const t0 = r(); owner.x = route[0][0] + (route[1][0] - route[0][0]) * t0; owner.z = route[0][1] + (route[1][1] - route[0][1]) * t0;
          const leash = leashFor(); dog.g.position.set(owner.x, 0, owner.z); actors.push({ kind: 'dog', dog, owner, leash });
        }
      }
    }
    // Every terrace full: the seats the base scene leaves empty, and the street cafés.
    const used = <T>(arr: T[], n: number) => arr.slice(n);
    const extra = [...used(SEATS.cafe, 4), ...used(SEATS.bistro, 4), ...SEATS.street];
    (few ? extra.filter((_, i) => i % 2 === 0) : extra).forEach((st, i) => {
      if (r() < 0.2) return; // a free chair here and there
      addPose(L[(i * 7 + 5) % 12], st.x, st.z, st.ry, i % 4 === 0 ? 'eat' : 'drink', r() < 0.5 ? ['amanecer', 'manana', 'tarde'] : ['manana', 'tarde', 'atardecer', 'noche'], i % 4 === 0 ? 'fork' : 'cup');
    });
  }
  // Phases for the existing day actors (by creation order in build).
  function assignBasePhases() {
    for (const a of actors) {
      if (a.phases) continue;
      if (a.kind === 'walker') a.phases = a.jog ? ['amanecer', 'manana', 'atardecer'] : a.shops || a.route === P4 ? ['manana', 'tarde', 'atardecer', 'noche'] : DAYTIME;
      else if (a.kind === 'dog') a.phases = ['amanecer', 'manana', 'atardecer', 'noche'];
      else if (a.kind === 'vehicle') a.phases = a.bus ? ['amanecer', 'manana', 'tarde', 'atardecer'] : a.bike ? ['amanecer', 'manana', 'tarde'] : null;
    }
    // Dog owners follow their dog's phases.
    for (const a of actors) if (a.kind === 'dog') a.owner.phases = a.phases;
    // Cars: all of them by day, only a few at night, none at madrugada.
    let n = 0; for (const a of actors) if (a.kind === 'vehicle' && !a.bus && !a.bike && !a.phases) { a.phases = n < 3 ? ['amanecer', 'manana', 'tarde', 'atardecer', 'noche'] : ['manana', 'tarde', 'atardecer']; n++; }
    // Headlight glow under every car.
    for (const a of actors) if (a.kind === 'vehicle' && !a.bike) {
      const gl = new THREE.Mesh(new THREE.PlaneGeometry(1.6, 2.6), mats.glowMat(0)); gl.material.userData.max = 0.6;
      gl.rotation.x = -PI / 2; gl.position.set(0, 0.08, a.L / 2 + 1.3); a.obj.g.add(gl);
    }
  }

  function animPose(a: Actor, t: number) {
    const w: Walker = a.w, s = Math.sin(t * 1.6 + a.ph), amp = reduced ? 0.4 : 1;
    switch (a.pose as Pose) {
      case 'eat': w.armR.rotation.x = -1.1 - Math.max(0, Math.sin(t * 1.4 + a.ph)) * 0.7 * amp; w.armL.rotation.x = -1.0; w.body.rotation.y = 0; break;
      case 'drink': w.armR.rotation.x = -0.9 - Math.pow(Math.max(0, Math.sin(t * 0.8 + a.ph)), 3) * 1.6 * amp; w.armL.rotation.x = -0.9; break;
      case 'phone': w.armL.rotation.x = -2.2; w.armL.rotation.z = 0.35; break;
      case 'sit': w.armL.rotation.z = 0.2; w.armR.rotation.z = -0.2; w.body.rotation.y = Math.sin(t * 0.4 + a.ph) * 0.15 * amp; break;
      case 'yoga': w.armL.rotation.z = 2.7 + s * 0.1 * amp; w.armR.rotation.z = -2.7 - s * 0.1 * amp; w.body.rotation.z = s * 0.12 * amp; w.legR.rotation.z = -0.5; break;
      case 'stretch': w.body.rotation.x = (0.55 + s * 0.35) * amp; w.armL.rotation.x = w.armR.rotation.x = -0.6; break;
      case 'pushup': w.g.rotation.x = 1.38; w.g.position.y = 0.32 + Math.max(0, Math.sin(t * 3 + a.ph)) * 0.12 * amp; w.armL.rotation.x = w.armR.rotation.x = -1.45; break;
      case 'jacks': { const j = Math.abs(Math.sin(t * 5 + a.ph)) * amp; w.g.position.y = 0.05 + j * 0.15; w.armL.rotation.z = 0.3 + j * 2.4; w.armR.rotation.z = -0.3 - j * 2.4; w.legL.rotation.z = j * 0.3; w.legR.rotation.z = -j * 0.3; break; }
      case 'bake': w.armL.rotation.x = -1.2 + s * 0.2 * amp; w.armR.rotation.x = -1.3 - s * 0.2 * amp; w.body.rotation.y = Math.sin(t * 0.7) * 0.5 * amp; break;
      default: break;
    }
  }
  function styleWalker(a: Actor, t: number, moving: boolean) {
    a.moving = moving;
    if (a.style === 'zombie') { const w: Walker = a.w; w.armL.rotation.x = w.armR.rotation.x = -1.5 + Math.sin(t * 2 + a.phase) * 0.08; w.body.rotation.z = Math.sin(t * 1.6 + a.phase) * 0.14; w.body.rotation.x = 0.12; }
    else if (a.style === 'waiter') a.w.armR.rotation.x = -1.5;
    else if (a.style === 'sweep') { a.w.armR.rotation.x = -0.4 + Math.sin(t * 4) * 0.35; a.w.armL.rotation.x = -0.5 + Math.sin(t * 4) * 0.3; }
    else if (a.style === 'holdR') a.w.armR.rotation.z = -0.35;
  }
  function updateExtra(a: Actor, dt: number, t: number) {
    if (a.kind === 'pose') { animPose(a, t); return; }
    if (a.kind === 'follow') {
      const L = a.leader; const ry = L.w.g.rotation.y; const rx = Math.cos(ry), rz = -Math.sin(ry);
      a.w.g.position.set(L.x + rx * a.side, 0.05, L.z + rz * a.side); a.w.g.rotation.y = ry;
      animWalker(a.w, t, !!L.moving, false, L.phase + 0.4); a.w.armL.rotation.z = 0.35; return;
    }
    if (a.kind === 'ghost') {
      const tg: RoutePt = a.route[a.i]; const dx = tg[0] - a.x, dz = tg[1] - a.z, d = Math.hypot(dx, dz), st = a.speed * (reduced ? 0.5 : 1) * dt;
      if (d <= st) { a.x = tg[0]; a.z = tg[1]; a.i = (a.i + 1) % a.route.length; } else { a.x += dx / d * st; a.z += dz / d * st; a.g.rotation.y = Math.atan2(dx, dz); }
      a.g.position.set(a.x, 1.0 + Math.sin(t * 1.8 + a.ph) * 0.22, a.z); a.g.rotation.z = Math.sin(t * 1.3 + a.ph) * 0.1; return;
    }
    if (a.kind === 'hero') {
      const H: Hero = a.h;
      if (a.wait > 0) { a.wait -= dt; H.legL.rotation.x = H.legR.rotation.x = 0; H.armL.rotation.x = H.armR.rotation.x = 0; H.cape.rotation.x = 0.25 + Math.sin(t * 3) * 0.12; H.body.position.y = 0; return; }
      const to: HeroNode = a.path[a.i], from: HeroNode = a.from; const L = Math.hypot(to.x - from.x, to.z - from.z) || 0.01;
      const jumping = a.dir > 0 ? to.mode === 'jump' : from.mode === 'jump';
      const speed = (jumping ? 6.5 : 5.2) * (reduced ? 0.5 : 1);
      a.prog += (speed * dt) / L;
      const p = Math.min(1, a.prog);
      a.x = from.x + (to.x - from.x) * p; a.z = from.z + (to.z - from.z) * p;
      a.y = from.y + (to.y - from.y) * p + (jumping ? Math.sin(p * PI) * (1.6 + L * 0.25) : 0);
      a.g.position.set(a.x, a.y, a.z); if (L > 0.05) a.g.rotation.y = Math.atan2(to.x - from.x, to.z - from.z);
      const run = Math.sin(t * 14) * 0.9 * (reduced ? 0.4 : 1);
      if (jumping) { H.legL.rotation.x = -0.9; H.legR.rotation.x = 0.5; H.armL.rotation.x = H.armR.rotation.x = -2.6; H.cape.rotation.x = 1.1; }
      else { H.legL.rotation.x = run; H.legR.rotation.x = -run; H.armL.rotation.x = -run; H.armR.rotation.x = run; H.cape.rotation.x = 0.9 + Math.sin(t * 10) * 0.15; }
      if (p >= 1) {
        a.from = to; a.prog = 0;
        const next = a.i + a.dir;
        if (next < 0 || next >= a.path.length) { a.dir = -a.dir; a.wait = 3 + Math.random() * 2; }
        else if (Math.random() < 0.12 && !jumping) a.wait = 1.6;
        a.i = Math.max(0, Math.min(a.path.length - 1, a.i + a.dir));
        if (a.path[a.i] === to) a.i = Math.max(0, Math.min(a.path.length - 1, a.i + a.dir));
      }
    }
  }

  return { build, update, setPhase, makeDog };
}
