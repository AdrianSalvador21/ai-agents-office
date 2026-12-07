// War room: the counters board (setBoard), windows to the city, the big table with chairs and the reviewer's flipchart.
import * as THREE from 'three';
import type { Ctx, Room } from '../ctx.ts';
import { E, P, PI, canvasTex, pixText, shadeHex } from '../util.ts';

export function buildWar(ctx: Ctx, _room: Room) {
  const { geo, props, dyn, mats } = ctx; const { box, cyl, orb, place, shadow, dmesh, inGroup } = geo;
  dyn.paintBoard = () => {
    const tex = dyn.boardTex; if (!tex) return;
    const g = tex.userData.canvas.getContext('2d')!; const W = 96, H = 48;
    g.fillStyle = '#fbf6e8'; g.fillRect(0, 0, W, H);
    ([['TRIADO', 'triaged', '#6fb3ec'], ['IMPL.', 'implemented', '#7ed957'], ['FALLÓ', 'failed', '#ff7a7a']] as const).forEach(([label, k, col], i) => {
      const x0 = 2 + i * 31; pixText(g, label, x0 + 1, 4, '#26305a', 1); g.fillStyle = '#d8ccb0'; if (i) g.fillRect(x0 - 2, 2, 1, H - 4);
      const n = Math.min(dyn.boardCounts[k] || 0, 15);
      for (let j = 0; j < n; j++) { const sx = x0 + (j % 4) * 7, sy = 12 + Math.floor(j / 4) * 8; g.fillStyle = shadeHex(col, -0.25); g.fillRect(sx, sy + 5, 6, 1); g.fillStyle = col; g.fillRect(sx, sy, 6, 5); }
    });
    tex.needsUpdate = true;
  };
  inGroup('mount_N', () => {
    box(4.6, 2.1, 0.08, P.ink, -3, 0.55, -9.94);
    dyn.boardTex = canvasTex(96, 48, () => {}); dyn.paintBoard();
    dmesh(new THREE.PlaneGeometry(4.4, 2.0), new THREE.MeshBasicMaterial({ map: dyn.boardTex }), -3, 1.6, -9.89);
    // Windows to the city on both sides of the screen.
    for (const wx of [-6.8, 0.6]) { box(2.2, 1.6, 0.06, P.frame, wx, 0.9, -9.95); dmesh(new THREE.PlaneGeometry(2.0, 1.4), mats.skyWindow(), wx, 1.7, -9.91); box(0.05, 1.4, 0.07, P.frame, wx, 1.0, -9.92); }
  });
  props.rug(-3, -5.6, 7.4, 3.6, '#c9a26b', '#e8cfa0', '#26305a');
  place(-3, -5.6, 0, () => {
    shadow(0, 0, 6.2, 2);
    box(6, 0.08, 1.8, P.wood, 0, 0.72, 0); box(5.4, 0.72, 0.3, P.woodLo, 0, 0, 0);
    for (let i = 0; i < 6; i++) { box(0.3, 0.01, 0.22, 0xffffff, -2.5 + i, 0.8, -0.45); box(0.3, 0.01, 0.22, 0xffffff, -2.5 + i, 0.8, 0.45); }
    box(0.3, 0.05, 0.3, P.greyLo, 0, 0.8, 0); cyl(0.05, 0.05, 0.12, P.teal, 1.2, 0.8, 0.1, 6);
    cyl(0.08, 0.12, 0.06, P.woodLo, 1.5, 0.8, -0.4, 8); cyl(0.015, 0.015, 0.14, P.gold, 1.5, 0.86, -0.4, 4); orb(0.17, 0x3d8bfd, 1.5, 1.12, -0.4, 1); orb(0.08, P.green, 1.57, 1.17, -0.31, 0); orb(0.07, P.green, 1.42, 1.05, -0.28, 0);
  });
  for (let i = 0; i < 6; i++) { props.chair(-5.5 + i, -6.9, 0); props.chair(-5.5 + i, -4.3, PI); }
  // Whiteboard / flipchart for the Reviewer.
  place(-7.3, -7.5, E, () => {
    shadow(0, 0, 1.6, 0.5);
    for (const sx of [-0.65, 0.65]) { box(0.05, 1.0, 0.05, P.greyLo, sx, 0, 0); box(0.3, 0.04, 0.4, P.greyLo, sx, 0, 0); }
    box(1.5, 0.95, 0.05, P.grey, 0, 0.95, 0); box(1.42, 0.87, 0.02, 0xffffff, 0, 0.99, 0.03);
    box(0.8, 0.03, 0.01, P.red, -0.2, 1.65, 0.05); box(1.0, 0.03, 0.01, P.blue, -0.1, 1.5, 0.05); box(0.5, 0.03, 0.01, P.ink, -0.35, 1.35, 0.05);
    box(0.22, 0.2, 0.01, P.yellow, 0.4, 1.15, 0.05); box(0.22, 0.2, 0.01, 0xff9fc4, 0.12, 1.15, 0.05); box(0.22, 0.2, 0.01, P.teal, 0.45, 1.45, 0.05);
  });
  props.plant(-7.4, -1.6, 1); props.plant(1.4, -1.6, 1); props.tallPlant(1.4, -9.4); props.tallPlant(-7.4, -9.4);
  place(1.3, -5.6, 0, () => { box(0.5, 0.9, 1.6, P.white, 0, 0, 0); box(0.3, 0.25, 0.3, P.ink, 0, 0.9, 0.3); });
}
