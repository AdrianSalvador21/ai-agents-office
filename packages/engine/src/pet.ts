// The office dog: lies in its bed about 65% of the time (45–85 s at a stretch); then walks to 2–3 places of the
// office, sniffing a few seconds at each, and goes back to bed.
import type { Vec2 } from '@office/core';
import type { CityLife } from './cityLife.ts';
import type { Ctx } from './ctx.ts';
import { PI } from './util.ts';

const BED_Y = 0.13;

/** The dog's bed (static geometry: call before the statics are merged). */
export function buildPetBed(ctx: Ctx, bed: Vec2) {
  const { place, shadow, box } = ctx.geo;
  place(bed[0], bed[1], 0, () => {
    shadow(0, 0, 1.0, 0.8);
    box(0.9, 0.08, 0.7, 0x24303f, 0, 0, 0);
    box(0.9, 0.16, 0.1, 0x2f4858, 0, 0.08, -0.3); box(0.9, 0.16, 0.1, 0x2f4858, 0, 0.08, 0.3);
    box(0.1, 0.16, 0.5, 0x2f4858, -0.4, 0.08, 0); box(0.1, 0.16, 0.5, 0x2f4858, 0.4, 0.08, 0);
    box(0.72, 0.06, 0.52, 0xf1e4c8, 0, 0.08, 0);
  });
}

/** Creates the dog in its bed; returns its per-frame update. */
export function createPet(ctx: Ctx, life: CityLife, o: { bed: Vec2; color: number; collar: number; spots?: [string, Vec2][] }): (dt: number, t: number) => void {
  const { roomAt, innerPt, corrPt } = ctx.layout; const reduced = ctx.reduced;
  const bed = o.bed, home = roomAt(bed[0], bed[1]), spots = o.spots || [];
  const dog = life.makeDog({ size: 1.0, color: o.color, collar: o.collar });
  dog.g.position.set(bed[0], 0.05, bed[1]); dog.g.rotation.y = 0.6;
  const pet = { state: 'bed' as 'bed' | 'walk' | 'sniff' | 'home', wait: 20 + Math.random() * 40, path: [] as Vec2[], stops: [] as [string, Vec2][] };
  function petRoute(x: number, z: number, room: string, pos: Vec2) {
    const rf = roomAt(x, z); const pts: Vec2[] = [];
    if (rf === 'corr') pts.push([x, 0.2]);
    else { pts.push(innerPt(rf)); if (rf !== room) pts.push(corrPt(rf)); }
    if (room !== 'corr') { if (rf !== room) pts.push(corrPt(room)); pts.push(innerPt(room)); }
    pts.push(pos);
    return pts;
  }
  return (dt, t) => {
    const dg = dog, p = dg.g.position;
    let moving = false;
    if (pet.path.length) {
      const [tx, tz] = pet.path[0]; const dx = tx - p.x, dz = tz - p.z, d = Math.hypot(dx, dz); const st = (reduced ? 6 : 1.5) * dt;
      if (d <= st) { p.x = tx; p.z = tz; pet.path.shift(); }
      else { p.x += dx / d * st; p.z += dz / d * st; dg.g.rotation.y = Math.atan2(dx, dz); moving = true; }
      if (!pet.path.length) {
        if (pet.state === 'home') { pet.state = 'bed'; pet.wait = 45 + Math.random() * 40; dg.g.rotation.y = Math.random() * PI * 2; }
        else { pet.state = 'sniff'; pet.wait = 2 + Math.random() * 3; }
      }
    } else {
      pet.wait -= dt;
      if (pet.wait <= 0) {
        if (pet.state === 'bed') {
          const pool = [...spots]; pet.stops = [];
          const n = 2 + Math.floor(Math.random() * 2);
          for (let i = 0; i < n && pool.length; i++) pet.stops.push(pool.splice(Math.floor(Math.random() * pool.length), 1)[0]);
        }
        const next = pet.stops.shift();
        if (next) { pet.state = 'walk'; pet.path = petRoute(p.x, p.z, next[0], next[1]); }
        else { pet.state = 'home'; pet.path = petRoute(p.x, p.z, home, bed); }
      }
    }
    // Pose: lying in bed, walking (trot) or standing and sniffing.
    const lying = pet.state === 'bed' && !moving;
    const tr = moving ? Math.sin(t * 16) * 0.6 * (reduced ? 0.4 : 1) : 0;
    if (lying) {
      dg.legs[0].rotation.x = dg.legs[1].rotation.x = -1.45; dg.legs[2].rotation.x = dg.legs[3].rotation.x = 1.45;
      p.y = BED_Y - 0.17; dg.head.rotation.x = 0.35; dg.head.rotation.y = Math.sin(t * 0.3) * 0.15;
      dg.tail.rotation.z = Math.sin(t * 1.2) * 0.2;
    } else {
      dg.legs[0].rotation.x = tr; dg.legs[3].rotation.x = tr; dg.legs[1].rotation.x = -tr; dg.legs[2].rotation.x = -tr;
      p.y = 0.05 + (moving ? Math.abs(Math.sin(t * 16)) * 0.03 : 0);
      dg.head.rotation.x = pet.state === 'sniff' ? 0.45 + Math.sin(t * 6) * 0.1 : 0;
      dg.head.rotation.y = moving ? 0 : Math.sin(t * 1.3) * 0.3;
      dg.tail.rotation.z = Math.sin(t * (reduced ? 4 : 14)) * 0.6;
    }
  };
}
