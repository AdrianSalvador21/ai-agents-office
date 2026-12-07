// Open space: one desk per character that has one (its monitor follows the character), the central planter, the
// investigator's reference shelf, the printer and wall art.
import type { Ctx, Room } from '../ctx.ts';
import { P, PI } from '../util.ts';

/** Extra desks without an owner ([x, z]); their screens cycle colours (deco0, deco1…). */
const DECO_DESKS: [number, number][] = [];

export function buildOpen(ctx: Ctx, _room: Room) {
  const { geo, props, manifest } = ctx; const { box, cyl, orb, place, shadow, inGroup } = geo;
  for (const c of manifest.characters) if (c.desk) props.desk(c.desk.x, c.desk.z, c.id);
  DECO_DESKS.forEach(([x, z], i) => props.desk(x, z, 'deco' + i));
  // Central planter with a tree and yellow cushions.
  place(-2.5, 5.5, 0, () => {
    shadow(0, 0, 3.3, 2.5);
    box(3, 0.55, 2.2, P.wood, 0, 0, 0); box(2.8, 0.03, 2.0, 0x6b4a2a, 0, 0.55, 0);
    for (let i = 0; i < 10; i++) orb(0.18, i % 2 ? P.leaf : P.leafHi, -1.1 + (i % 5) * 0.55, 0.65, i < 5 ? -0.6 : 0.6);
    cyl(0.1, 0.14, 1.6, P.woodLo, 0, 0.55, 0, 6);
    orb(1.0, P.leafLo, 0, 2.5, 0, 1); orb(0.8, P.leaf, -0.3, 2.85, 0.2, 1); orb(0.6, P.leaf, 0.4, 2.9, -0.2, 1); orb(0.4, P.leafHi, -0.1, 3.3, 0.1, 1);
    for (const [cx, cz, rot] of [[-1.8, -0.5, 0], [-1.8, 0.5, 0], [1.8, -0.5, 0], [1.8, 0.5, 0], [-0.7, 1.4, 1], [0.7, 1.4, 1]]) box(rot ? 0.7 : 0.5, 0.18, rot ? 0.5 : 0.7, P.yellow, cx, 0, cz);
  });
  // Investigator's reference shelf.
  place(-4.5, 9.55, PI, () => { shadow(0, 0, 1.3, 0.5); box(1.2, 1.5, 0.35, P.wood, 0, 0, 0); for (let r = 0; r < 3; r++) { box(1.1, 0.03, 0.33, P.woodLo, 0, 0.1 + r * 0.45, 0.01); for (let k = 0; k < 9; k++) box(0.08, 0.3, 0.25, [P.red, P.blue, P.yellow, P.teal, P.purple, P.orange][(k + r) % 6], -0.45 + k * 0.11, 0.14 + r * 0.45, 0.02); } });
  // Printer + water cooler + plants.
  place(3.4, 9.4, 0, () => { shadow(0, 0, 0.8, 0.6); box(0.7, 0.8, 0.5, P.offwhite, 0, 0, 0); box(0.6, 0.15, 0.4, P.grey, 0, 0.8, 0); box(0.4, 0.02, 0.3, 0xffffff, 0, 0.95, 0); });
  props.tallPlant(-8.5, 1.6); props.tallPlant(3.5, 1.6); props.plant(-8.5, 9.4, 1.2); props.plant(0, 9.4, 1); props.plant(-1, 1.6, 0.9);
  inGroup('mount_S', () => { props.wallArt(-6.8, 1.2, 9.95, 1.2, 0.8, PI, 21); props.wallArt(1.5, 1.3, 9.95, 0.9, 0.7, PI, 22); });
}
