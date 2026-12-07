// Lounge: TV with a landscape, coffee table, sofa, armchairs, beanbags and a bookcase.
import * as THREE from 'three';
import type { Ctx, Room } from '../ctx.ts';
import { E, P, PI, Wd, canvasTex } from '../util.ts';

export function buildLounge(ctx: Ctx, _room: Room) {
  const { geo, props } = ctx; const { box, cyl, place, shadow, dmesh } = geo;
  props.rug(13, 6.6, 4.4, 3.6, '#26305a', '#ffd23f', '#22b5a5');
  place(13, 2.0, 0, () => {
    shadow(0, 0, 2.2, 0.6);
    box(2.1, 0.45, 0.5, P.wood, 0, 0, 0); box(1.8, 0.95, 0.06, P.ink, 0, 0.6, 0); box(0.3, 0.15, 0.25, P.ink, 0, 0.45, 0);
    const t = canvasTex(32, 16, (g) => { g.fillStyle = '#8fd0ff'; g.fillRect(0, 0, 32, 8); g.fillStyle = '#7cc85a'; g.fillRect(0, 8, 32, 8); g.fillStyle = '#4f9a3c'; g.fillRect(4, 6, 10, 4); g.fillRect(18, 5, 8, 5); g.fillStyle = '#fff3a6'; g.fillRect(25, 2, 3, 3); g.fillStyle = '#ffffff'; g.fillRect(6, 2, 5, 1); });
    dmesh(new THREE.PlaneGeometry(1.7, 0.85), new THREE.MeshBasicMaterial({ map: t }), 0, 1.08, 0.035);
  });
  place(13, 6.5, 0, () => { shadow(0, 0, 1.7, 0.9); box(1.6, 0.36, 0.8, 0xe6b47c, 0, 0, 0); box(0.3, 0.02, 0.2, 0xffffff, -0.4, 0.36, 0); cyl(0.06, 0.06, 0.12, P.teal, 0.3, 0.36, 0, 6); });
  props.sofa(13, 8.85, PI, 2.4, P.navy);
  props.armchair(10.8, 5.5, E, P.teal); props.armchair(15.2, 5.5, Wd, P.orange);
  props.beanbag(11, 9, P.purple); props.beanbag(15.2, 9, P.yellow);
  place(15.75, 3.0, Wd, () => { shadow(0, 0, 1.4, 0.5); box(1.3, 1.8, 0.35, P.wood, 0, 0, 0); for (let r = 0; r < 4; r++) { box(1.2, 0.03, 0.33, P.woodLo, 0, 0.1 + r * 0.42, 0.01); for (let k = 0; k < 10; k++) box(0.08, 0.28, 0.25, [P.red, P.blue, P.yellow, P.teal, P.purple, 0xf4f4f0][(k * 3 + r) % 6], -0.5 + k * 0.11, 0.14 + r * 0.42, 0.02); } });
  props.plant(10.5, 1.6, 1.2); props.plant(15.5, 9.5, 1.3); props.tallPlant(15.5, 1.6); props.lamp(10.5, 9.4);
}
