// Games room: neon sign, trophies, TV + console, ping-pong (with an animated ball), arcade, foosball, beanbags.
import * as THREE from 'three';
import type { Ctx, Room } from '../ctx.ts';
import { E, P } from '../util.ts';

export function buildGames(ctx: Ctx, room: Room) {
  const { geo, props, dyn } = ctx; const { box, cyl, place, shadow, dmesh, inGroup } = geo;
  inGroup('mount_N', () => {
    props.neonSign(room.neon || 'GAME ROOM', '#ff4fd8', -12.6, 2.25, -9.95, 0, 0.04);
    box(1.6, 0.06, 0.3, P.wood, -15, 1.55, -9.85);
    for (const [tx, c] of [[-15.6, P.gold], [-15.2, 0xcfd4de], [-14.8, P.orange], [-14.4, P.gold]]) { cyl(0.05, 0.07, 0.06, P.woodLo, tx, 1.61, -9.85); cyl(0.09, 0.04, 0.16, c, tx, 1.67, -9.85); }
    box(1.7, 0.95, 0.06, P.ink, -10, 1.15, -9.94);
    dyn.tv = dmesh(new THREE.PlaneGeometry(1.56, 0.82), new THREE.MeshBasicMaterial({ color: P.screen }), -10, 1.62, -9.9, 0) as Dyn['tv'];
  });
  place(-10, -9.5, 0, () => { shadow(0, 0, 1.6, 0.6); box(1.5, 0.45, 0.45, P.white, 0, 0, 0); box(0.36, 0.06, 0.24, P.ink, -0.3, 0.45, 0); box(0.12, 0.04, 0.08, P.teal, 0.3, 0.45, 0.05); });
  props.rug(-12, -4.5, 4.4, 3.2, '#6a4ab8', '#7b5ad0', '#ffd23f');
  // Ping-pong.
  place(-12, -4.5, 0, () => {
    shadow(0, 0, 2.5, 1.5);
    box(2.4, 0.05, 1.36, 0x1f8a6a, 0, 0.72, 0); box(2.4, 0.01, 0.03, 0xffffff, 0, 0.77, 0.66); box(2.4, 0.01, 0.03, 0xffffff, 0, 0.77, -0.66); box(0.02, 0.01, 1.36, 0xffffff, -1.18, 0.77, 0); box(0.02, 0.01, 1.36, 0xffffff, 1.18, 0.77, 0);
    box(0.03, 0.14, 1.46, 0xf4f4f0, 0, 0.77, 0);
    for (const [a, b] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) box(0.05, 0.72, 0.05, P.greyLo, a * 1.05, 0, b * 0.55);
  });
  dyn.ball = dmesh(new THREE.BoxGeometry(0.07, 0.07, 0.07), new THREE.MeshBasicMaterial({ color: 0xffffff }), -12, 0.9, -4.5); dyn.ball.visible = false;
  // Arcade (screen faces +x).
  place(-15.35, -6.6, E, () => {
    shadow(0, 0, 0.9, 0.9);
    box(0.8, 1.75, 0.75, 0x5b3fb0, 0, 0, 0); box(0.82, 0.22, 0.1, 0xff4fd8, 0, 1.55, 0.33);
    box(0.8, 0.12, 0.35, P.ink, 0, 0.92, 0.42); box(0.05, 0.08, 0.05, P.red, -0.2, 1.04, 0.45); box(0.05, 0.05, 0.05, P.yellow, 0.1, 1.04, 0.45); box(0.05, 0.05, 0.05, P.teal, 0.22, 1.04, 0.45);
    dyn.arcade = dmesh(new THREE.PlaneGeometry(0.6, 0.45), new THREE.MeshBasicMaterial({ color: 0x3ff0ff }), 0, 1.25, 0.385) as Dyn['arcade'];
  });
  // Foosball.
  place(-14.4, -2.5, 0, () => {
    shadow(0, 0, 1.3, 0.8);
    box(1.2, 0.3, 0.7, 0x1f8a6a, 0, 0.55, 0); box(1.24, 0.06, 0.74, P.woodLo, 0, 0.85, 0);
    for (const [a, b] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) box(0.07, 0.55, 0.07, P.woodLo, a * 0.52, 0, b * 0.28);
    for (let i = 0; i < 4; i++) { box(0.03, 0.03, 1.0, P.grey, -0.42 + i * 0.28, 0.8, 0); box(0.06, 0.12, 0.05, i % 2 ? P.red : P.blue, -0.42 + i * 0.28, 0.68, 0); }
  });
  props.beanbag(-10.7, -7.9, P.purple); props.beanbag(-9.3, -7.9, P.yellow); props.beanbag(-15.2, -9.1, P.orange);
  props.plant(-15.5, -1.6, 1.1); props.plant(-8.5, -1.6, 1); props.tallPlant(-8.5, -9.4); props.lamp(-15.5, -8);
}

type Dyn = Ctx['dyn'];
