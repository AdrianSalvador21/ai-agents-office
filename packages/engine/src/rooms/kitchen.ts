// Kitchen: wall cabinets, counter with sink and coffee machine, water cooler, fridge, the bar with six stools.
import type { Ctx, Room } from '../ctx.ts';
import { P } from '../util.ts';

export function buildKitchen(ctx: Ctx, _room: Room) {
  const { geo, props } = ctx; const { box, cyl, orb, place, shadow, inGroup } = geo;
  inGroup('mount_N', () => { for (let i = 0; i < 5; i++) { box(0.95, 0.7, 0.35, P.white, 8.9 + i, 1.75, -9.8); box(0.15, 0.03, 0.02, P.greyLo, 8.9 + i, 2.0, -9.61); } props.wallArt(14.3, 1.5, -9.95, 0.7, 0.6, 0, 12); });
  place(11, -9.6, 0, () => {
    shadow(0, 0.2, 5.2, 0.8);
    box(5, 0.86, 0.6, P.white, 0, 0, 0); box(5.06, 0.05, 0.64, 0xc9d0da, 0, 0.86, 0);
    for (let i = 0; i < 5; i++) box(0.02, 0.6, 0.01, P.grey, -2 + i, 0.15, 0.3);
    box(0.7, 0.03, 0.4, P.greyLo, -1.5, 0.89, 0); box(0.04, 0.25, 0.04, P.grey, -1.5, 0.91, -0.18); box(0.04, 0.04, 0.18, P.grey, -1.5, 1.14, -0.1);
    box(0.36, 0.5, 0.34, P.black, 0.5, 0.91, -0.05); box(0.1, 0.04, 0.02, P.red, 0.55, 1.3, 0.13); cyl(0.04, 0.04, 0.08, 0xffffff, 0.45, 0.91, 0.15, 6);
    cyl(0.18, 0.1, 0.1, 0xf4f4f0, 1.4, 0.91, 0); orb(0.06, P.red, 1.36, 1.03, 0); orb(0.06, P.yellow, 1.45, 1.04, 0.03); orb(0.05, P.green, 1.4, 1.06, -0.05);
    cyl(0.08, 0.1, 0.22, P.teal, 2.1, 0.91, 0, 8);
  });
  place(13.9, -9.55, 0, () => { shadow(0, 0, 0.5, 0.5); box(0.4, 1.0, 0.4, P.white, 0, 0, 0); cyl(0.17, 0.17, 0.45, 0x6fc3f0, 0, 1.0, 0, 8); box(0.1, 0.06, 0.06, P.blue, 0, 0.7, 0.21); });
  place(15.3, -9.45, 0, () => { shadow(0, 0, 1.0, 0.8); box(0.95, 2.0, 0.75, 0xe9edf3, 0, 0, 0); box(0.93, 0.02, 0.01, P.grey, 0, 1.3, 0.38); box(0.04, 0.5, 0.04, P.greyLo, 0.38, 1.4, 0.4); box(0.04, 0.4, 0.04, P.greyLo, 0.38, 0.6, 0.4); box(0.1, 0.1, 0.01, P.red, -0.2, 1.6, 0.38); box(0.1, 0.1, 0.01, P.yellow, 0, 1.75, 0.38); });
  place(11.5, -5.5, 0, () => {
    shadow(0, 0, 4.6, 1.3);
    box(4.5, 0.08, 1.2, P.wood, 0, 0.74, 0); for (const sx of [-2.1, 2.1]) { box(0.08, 0.74, 1.0, P.woodLo, sx, 0, 0); }
    cyl(0.2, 0.12, 0.1, 0xf4f4f0, 0, 0.82, 0); orb(0.07, P.red, -0.05, 0.95, 0); orb(0.07, P.yellow, 0.07, 0.96, 0.04); orb(0.06, P.green, 0.02, 0.98, -0.07);
    cyl(0.04, 0.04, 0.1, 0xffffff, -1.3, 0.82, 0.3, 6); cyl(0.04, 0.04, 0.1, P.teal, 1.2, 0.82, -0.3, 6);
  });
  for (const sx of [10, 11.5, 13]) for (const sz of [-6.6, -4.5]) place(sx, sz, 0, () => { shadow(0, 0, 0.45, 0.45); cyl(0.2, 0.2, 0.06, P.yellow, 0, 0.66, 0, 10); cyl(0.03, 0.03, 0.66, P.greyLo, 0, 0, 0, 6); cyl(0.16, 0.16, 0.03, P.greyLo, 0, 0.22, 0, 10); });
  props.plant(8.5, -1.6, 1.1); props.plant(15.5, -1.6, 1.2); props.tallPlant(8.6, -7.2);
}
