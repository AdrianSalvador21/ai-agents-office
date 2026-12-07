// QA lab: server racks with blinking LEDs, the build light (setBuild), the test bench with its screens ('lab', 'labB'),
// and the device test wall.
import * as THREE from 'three';
import type { Ctx, Room } from '../ctx.ts';
import { P, PI, Wd } from '../util.ts';

export function buildLab(ctx: Ctx, _room: Room) {
  const { geo, props, dyn, scene } = ctx; const { box, cyl, place, shadow, dmesh, inGroup } = geo;
  const ledOn = [new THREE.MeshBasicMaterial({ color: 0x58e06a }), new THREE.MeshBasicMaterial({ color: 0xffd23f }), new THREE.MeshBasicMaterial({ color: 0x2a3040 })];
  dyn.ledMats = ledOn; const ledGeo = new THREE.BoxGeometry(0.02, 0.05, 0.08);
  for (const z of [3, 4.1, 5.2, 6.3]) {
    place(-15.55, z, 0, () => {
      shadow(0, 0, 0.9, 1.0);
      box(0.85, 2.2, 0.95, 0x2f3547, 0, 0, 0); box(0.02, 2.0, 0.85, 0x1f2433, 0.43, 0.1, 0);
      for (let r = 0; r < 8; r++) for (let c = 0; c < 3; c++) { const m = new THREE.Mesh(ledGeo, ledOn[(r + c) % 3]); m.position.set(0.445, 0.3 + r * 0.23, -0.3 + c * 0.12); m.updateMatrix(); geo.applyM(m); scene.add(m); dyn.leds.push(m); }
    });
  }
  place(-15.4, 8.3, 0, () => { cyl(0.04, 0.05, 1.9, P.greyLo, 0, 0, 0, 6); box(0.4, 0.06, 0.4, P.ink, 0, 0, 0); });
  dyn.lamp = dmesh(new THREE.BoxGeometry(0.34, 0.4, 0.34), new THREE.MeshBasicMaterial({ color: 0x8a90a0 }), -15.4, 2.1, 8.3) as Ctx['dyn']['lamp'];
  props.rug(-11.5, 7.2, 4.2, 2.6, '#2b8f84', '#7fd8cf', '#ffffff');
  place(-11.5, 6.5, 0, () => {
    shadow(0, 0, 3.1, 1.1);
    box(3, 0.08, 1, 0xe9edf3, 0, 0.86, 0); for (const [a, b] of [[-1.4, -0.42], [1.4, -0.42], [-1.4, 0.42], [1.4, 0.42]]) box(0.06, 0.86, 0.06, P.grey, a, 0, b);
    box(2.9, 0.04, 0.9, P.grey, 0, 0.25, 0);
    box(0.7, 0.45, 0.05, P.ink, -0.7, 1.0, -0.3); box(0.5, 0.36, 0.05, P.ink, 0.3, 1.0, -0.3);
    box(0.12, 0.22, 0.02, P.ink, 0.9, 0.94, 0); box(0.12, 0.22, 0.02, P.ink, 1.1, 0.94, 0.05); box(0.3, 0.12, 0.2, P.orange, -1.25, 0.94, 0.1);
    box(0.5, 0.025, 0.15, P.offwhite, -0.5, 0.94, 0.2);
  });
  inGroup('main', () => {
    geo.screenMesh('lab', 0.62, 0.38, -12.2, 1.23, 6.23);
    const s2 = geo.screenMesh('labB', 0.42, 0.28, -11.2, 1.2, 6.23); s2.material.color.setHex(0x7ed957);
  });
  props.chair(-11.5, 7.6, PI); props.chair(-10.4, 7.6, PI);
  // Device test wall.
  place(-9.5, 3.5, Wd, () => { shadow(0, 0, 1.8, 0.5); box(1.8, 1.4, 0.4, P.offwhite, 0, 0, 0); for (let i = 0; i < 6; i++) box(0.16, 0.3, 0.03, i % 2 ? P.ink : 0x3a3f55, -0.7 + i * 0.28, 1.05, 0.2); for (let i = 0; i < 4; i++) box(0.26, 0.2, 0.03, P.ink, -0.6 + i * 0.4, 0.6, 0.2); });
  box(2.4, 0.01, 0.1, P.yellow, -12.5, 0.005, 4.3);
  props.plant(-9.5, 9.4, 1.1); props.plant(-15.5, 1.6, 1); props.tallPlant(-13.2, 9.4);
}
