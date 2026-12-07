// Reception: wooden feature wall with the business neon (a cutaway wall), the front desk, waiting armchairs and the
// robot mascot that wanders around the room.
import * as THREE from 'three';
import type { Vec2 } from '@office/core';
import type { Ctx, Room } from '../ctx.ts';
import { createBodyParts } from '../people.ts';
import { E, P, Wd } from '../util.ts';

const ROBOT_SPOTS: Vec2[] = [[5.2, 3.6], [8.6, 3.8], [6.2, 8.6], [8.2, 8.8], [5.6, 6.6]];

export function buildRecep(ctx: Ctx, room: Room) {
  const { geo, props } = ctx; const { box, place, shadow, inGroup } = geo;
  // Wooden feature wall with the neon sign (lowered when it hides the room).
  ctx.addCutaway('F_recep', [0, -1]);
  inGroup('wall_F_recep', () => { box(1.9, 2.4, 0.2, P.wood, 5.15, 0, 1.35); for (let y = 0.3; y < 2.4; y += 0.3) box(1.92, 0.02, 0.21, P.woodLo, 5.15, y, 1.35); });
  inGroup('mount_F_recep', () => { props.neonSign(room.neon || ctx.manifest.name.toUpperCase(), '#3ff0ff', 5.15, 1.7, 1.47, 0, 0.027); });
  props.rug(7, 7.6, 3, 2.4, '#22b5a5', '#7fd8cf', '#ffffff');
  place(7, 5.6, 0, () => {
    shadow(0, 0, 2.8, 1.1);
    box(2.6, 1.0, 0.25, P.wood, 0, 0, 0.35); box(2.7, 0.06, 0.45, 0xf4efe6, 0, 1.0, 0.3); box(0.25, 1.0, 0.9, P.wood, -1.2, 0, 0);
    box(2.4, 0.06, 0.6, P.woodLo, 0, 0.74, -0.1); box(0.6, 0.4, 0.05, P.ink, 0.2, 0.8, -0.1); box(0.3, 0.02, 0.2, 0xffffff, -0.6, 0.8, -0.1);
    for (let y = 0.15; y < 0.95; y += 0.2) box(2.62, 0.02, 0.02, P.woodLo, 0, y, 0.48);
  });
  props.chair(7.2, 4.8, 0);
  for (const [x, z, rot] of [[4.7, 7.2, E], [4.7, 8.2, E], [9.3, 7.2, Wd], [9.3, 8.2, Wd]]) props.armchair(x, z, rot, P.blue);
  place(9.3, 9.3, 0, () => { box(0.6, 0.45, 0.6, 0xe6b47c, 0, 0, 0); box(0.3, 0.02, 0.2, 0xffffff, 0, 0.45, 0); });
  props.tallPlant(4.5, 9.4); props.tallPlant(9.5, 3.2); props.plant(4.6, 4.5, 1.1); props.plant(8.2, 9.5, 0.9);
}

/** Robot mascot in reception: built after the characters; returns its per-frame update. */
export function buildRobot(ctx: Ctx): (dt: number, t: number) => void {
  const { cb } = createBodyParts(ctx.mats); const reduced = ctx.reduced;
  const g = new THREE.Group(); ctx.scene.add(g);
  cb(0.44, 0.36, 0.34, 0xe9edf3, 0, 0.12, 0, g); cb(0.3, 0.16, 0.02, P.teal, 0, 0.22, 0.18, g);
  cb(0.34, 0.26, 0.3, 0xe9edf3, 0, 0.5, 0, g); cb(0.26, 0.12, 0.02, P.ink, 0, 0.58, 0.16, g);
  const eyes = new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.04, 0.01), new THREE.MeshBasicMaterial({ color: 0x3ff0ff })); eyes.position.set(0, 0.64, 0.171); g.add(eyes);
  cb(0.02, 0.14, 0.02, P.greyLo, 0, 0.76, 0, g);
  const tipMat = new THREE.MeshBasicMaterial({ color: 0xff5a5a });
  const tip = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.06, 0.06), tipMat); tip.position.set(0, 0.92, 0); g.add(tip);
  for (const sx of [-0.2, 0.2]) cb(0.06, 0.12, 0.12, P.ink, sx, 0.02, 0, g);
  g.position.set(5.6, 0, 6.6);
  const robot = { g, path: [] as Vec2[], wait: 2 };
  return (dt, t) => {
    const p = robot.g.position;
    if (robot.path.length) { const [tx, tz] = robot.path[0]; const dx = tx - p.x, dz = tz - p.z, d = Math.hypot(dx, dz), st = 1.2 * dt; if (d <= st) { p.x = tx; p.z = tz; robot.path.shift(); } else { p.x += dx / d * st; p.z += dz / d * st; robot.g.rotation.y = Math.atan2(dx, dz); } }
    else if ((robot.wait -= dt) <= 0) { robot.path = [ROBOT_SPOTS[Math.floor(Math.random() * ROBOT_SPOTS.length)]]; robot.wait = 4 + Math.random() * 6; }
    p.y = reduced ? 0 : Math.abs(Math.sin(t * 5)) * 0.03;
    tipMat.color.setHex(Math.floor(t * 2) % 2 ? 0xff5a5a : 0xffc0c0);
    eyes.visible = Math.floor(t * 1.3) % 6 !== 0;
  };
}
