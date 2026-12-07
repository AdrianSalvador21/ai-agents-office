// Reusable interior props: floors, rugs, plants, chairs, desks, sofas, armchairs, beanbags, lamps, wall art and neon.
import * as THREE from 'three';
import type { Geo } from './geo.ts';
import { P, PI, canvasTex, pixText, rng, shadeHex, shadeNum } from './util.ts';

export interface Props {
  floorPlane(x0: number, z0: number, x1: number, z1: number, kind: string, seed: number): void;
  rug(x: number, z: number, w: number, d: number, a: string, b: string, c: string, rot?: number): void;
  plant(x: number, z: number, s?: number, potCol?: number): void;
  tallPlant(x: number, z: number): void;
  /** Office chair; a person sitting on it faces local +z. */
  chair(x: number, z: number, rot: number, col?: number): void;
  /** Desk with a monitor registered as screen `id`; the sitter is at local +z. */
  desk(x: number, z: number, id: string | null, rot?: number): void;
  sofa(x: number, z: number, rot: number, w: number, col: number): void;
  armchair(x: number, z: number, rot: number, col: number): void;
  beanbag(x: number, z: number, col: number): void;
  lamp(x: number, z: number): void;
  wallArt(x: number, y: number, z: number, w: number, h: number, rot: number, seed: number): void;
  neonSign(textStr: string, color: string, x: number, y: number, z: number, rot: number, scale?: number): THREE.Mesh;
}

const PX = 8; // texture pixels per world unit
function floorTex(kind: string, w: number, d: number, seed: number) {
  return canvasTex(Math.round(w * PX), Math.round(d * PX), (g, W, H) => {
    const rnd = rng(seed || 1); const R = (c: string, x: number, y: number, a: number, b: number) => { g.fillStyle = c; g.fillRect(x, y, a, b); };
    if (kind.startsWith('planks')) {
      const base = ({ planks: '#dca66c', planks2: '#cf9758', planks3: '#e6b47c' } as Record<string, string>)[kind];
      for (let y = 0; y < H; y += 3) {
        let x = -Math.floor(rnd() * 16);
        while (x < W) { const len = 12 + Math.floor(rnd() * 16); R([base, shadeHex(base, -0.05), shadeHex(base, 0.07)][Math.floor(rnd() * 3)], x, y, len, 3); R(shadeHex(base, -0.15), x + len - 1, y, 1, 3); x += len; }
        R(shadeHex(base, -0.12), 0, y + 2, W, 1);
      }
    } else if (kind === 'tile' || kind === 'tileLab') {
      R(kind === 'tile' ? '#e8ebf0' : '#e6eef0', 0, 0, W, H);
      for (let x = 0; x < W; x += 8) R('#d3d8e0', x, 0, 1, H);
      for (let y = 0; y < H; y += 8) R('#d3d8e0', 0, y, W, 1);
      for (let x = 3; x < W; x += 16) for (let y = 3; y < H; y += 16) R('#f8f9fb', x, y, 2, 1);
    } else if (kind === 'carpet') {
      R('#8f6bd1', 0, 0, W, H); for (let i = 0; i < W * H / 10; i++) R(rnd() < 0.5 ? '#8261c4' : '#9c7ad9', Math.floor(rnd() * W), Math.floor(rnd() * H), 1, 1);
    } else if (kind === 'terracotta') {
      R('#d98b62', 0, 0, W, H);
      for (let y = 0; y < H; y += 6) for (let x = (y / 6) % 2 ? 4 : 0; x < W; x += 8) { R('#c97a52', x, y, 8, 1); R('#c97a52', x, y, 1, 6); R('#e59c74', x + 2, y + 2, 2, 1); }
    }
  });
}

export function createProps(scene: THREE.Scene, geo: Geo): Props {
  const { place, box, cyl, orb, shadow, dmesh, screenMesh } = geo;
  function floorPlane(x0: number, z0: number, x1: number, z1: number, kind: string, seed: number) {
    const w = x1 - x0, d = z1 - z0;
    const m = new THREE.Mesh(new THREE.PlaneGeometry(w, d), new THREE.MeshLambertMaterial({ map: floorTex(kind, w, d, seed) }));
    m.rotation.x = -PI / 2; m.position.set((x0 + x1) / 2, 0, (z0 + z1) / 2); scene.add(m);
  }
  function rug(x: number, z: number, w: number, d: number, a: string, b: string, c: string, rot?: number) {
    const t = canvasTex(Math.round(w * PX), Math.round(d * PX), (g, W, H) => {
      const R = (col: string, px: number, py: number, pw: number, ph: number) => { g.fillStyle = col; g.fillRect(px, py, pw, ph); };
      R(shadeHex(a, -0.2), 0, 0, W, H); R(a, 1, 1, W - 2, H - 2); R(b, 3, 3, W - 6, H - 6); R(a, 5, 5, W - 10, H - 10);
      for (let i = 8; i < W - 8; i += 6) { R(c, i, 3, 2, 2); R(c, i, H - 5, 2, 2); }
      for (let i = 9; i < W - 9; i += 8) for (let j = 9; j < H - 9; j += 8) R(b, i, j, 2, 2);
    });
    const m = new THREE.Mesh(new THREE.PlaneGeometry(w, d), new THREE.MeshLambertMaterial({ map: t }));
    m.rotation.x = -PI / 2; m.position.set(0, 0.008, 0); m.rotation.z = rot || 0; m.updateMatrix();
    place(x, z, 0, () => { geo.applyM(m); }); scene.add(m);
  }
  function plant(x: number, z: number, s?: number, potCol?: number) {
    const k = s || 1; place(x, z, 0, () => {
      shadow(0, 0, 0.6 * k, 0.6 * k);
      cyl(0.2 * k, 0.15 * k, 0.32 * k, potCol || P.pot, 0, 0, 0); cyl(0.22 * k, 0.22 * k, 0.05 * k, potCol === P.potWhite ? 0xdcdcd6 : 0xc8643f, 0, 0.32 * k, 0);
      orb(0.28 * k, P.leafLo, 0, 0.55 * k, 0); orb(0.22 * k, P.leaf, -0.12 * k, 0.68 * k, 0.05); orb(0.2 * k, P.leaf, 0.13 * k, 0.72 * k, -0.04); orb(0.14 * k, P.leafHi, 0, 0.86 * k, 0.02);
    });
  }
  function tallPlant(x: number, z: number) {
    place(x, z, 0, () => {
      shadow(0, 0, 0.7, 0.7); cyl(0.24, 0.2, 0.5, P.potWhite, 0, 0, 0);
      cyl(0.04, 0.04, 0.9, P.woodLo, 0, 0.5, 0);
      orb(0.3, P.leaf, -0.12, 1.25, 0.05, 0); orb(0.26, P.leafLo, 0.15, 1.45, -0.05, 0); orb(0.22, P.leafHi, 0, 1.68, 0, 0); orb(0.2, P.leaf, 0.2, 1.05, 0.1, 0);
    });
  }
  function chair(x: number, z: number, rot: number, col?: number) {
    const c = col || P.black;
    place(x, z, rot, () => {
      shadow(0, 0, 0.6, 0.6);
      for (let i = 0; i < 5; i++) { const a = i * 2 * PI / 5; box(0.06, 0.04, 0.28, P.greyLo, Math.sin(a) * 0.13, 0.03, Math.cos(a) * 0.13); cyl(0.04, 0.04, 0.05, P.ink, Math.sin(a) * 0.26, 0, Math.cos(a) * 0.26, 6); }
      cyl(0.03, 0.03, 0.34, P.greyLo, 0, 0.06, 0, 6);
      box(0.5, 0.08, 0.48, c, 0, 0.4, 0); box(0.46, 0.5, 0.07, c, 0, 0.5, -0.23); box(0.06, 0.05, 0.3, P.ink, -0.25, 0.6, 0); box(0.06, 0.05, 0.3, P.ink, 0.25, 0.6, 0);
    });
  }
  function desk(x: number, z: number, id: string | null, rot?: number) {
    place(x, z, rot || 0, () => {
      shadow(0, 0, 1.5, 0.9);
      box(1.4, 0.06, 0.8, 0xe3b77f, 0, 0.72, 0);
      for (const [a, b] of [[-0.64, -0.34], [0.64, -0.34], [-0.64, 0.34], [0.64, 0.34]]) box(0.05, 0.72, 0.05, P.grey, a, 0, b);
      box(0.08, 0.2, 0.08, P.greyLo, 0, 0.78, -0.25); box(0.22, 0.02, 0.14, P.greyLo, 0, 0.78, -0.25);
      box(0.72, 0.46, 0.05, P.ink, 0, 0.92, -0.28);
      screenMesh(id, 0.64, 0.38, 0, 1.15, -0.25);
      box(0.46, 0.025, 0.14, P.offwhite, 0, 0.78, 0.12); box(0.07, 0.025, 0.1, P.offwhite, 0.34, 0.78, 0.14);
      cyl(0.04, 0.04, 0.09, [P.red, P.teal, P.yellow, P.white][Math.abs(Math.round(x * 3 + z)) % 4], -0.52, 0.78, 0.1, 6);
      box(0.2, 0.01, 0.26, 0xffffff, -0.45, 0.78, -0.1);
    });
    chair(x, z + 0.9, PI);
  }
  function sofa(x: number, z: number, rot: number, w: number, col: number) {
    place(x, z, rot, () => {
      shadow(0, 0, w + 0.2, 1.0);
      box(w, 0.34, 0.8, col, 0, 0.06, 0); box(w, 0.5, 0.2, col, 0, 0.4, -0.32);
      box(0.18, 0.55, 0.8, shadeNum(col, -0.12), -w / 2 + 0.09, 0.06, 0); box(0.18, 0.55, 0.8, shadeNum(col, -0.12), w / 2 - 0.09, 0.06, 0);
      const n = Math.max(1, Math.round((w - 0.4) / 0.7));
      for (let i = 0; i < n; i++) { const cx = -w / 2 + 0.2 + (i + 0.5) * (w - 0.4) / n; box((w - 0.4) / n - 0.04, 0.1, 0.56, shadeNum(col, 0.15), cx, 0.4, 0.06); box((w - 0.4) / n - 0.08, 0.3, 0.1, shadeNum(col, 0.1), cx, 0.5, -0.2); }
      for (const sx of [-w / 2 + 0.1, w / 2 - 0.1]) box(0.06, 0.06, 0.06, P.woodLo, sx, 0, 0.32);
    });
  }
  function armchair(x: number, z: number, rot: number, col: number) { place(x, z, rot, () => { shadow(0, 0, 0.9, 0.9); box(0.8, 0.34, 0.75, col, 0, 0.06, 0); box(0.8, 0.45, 0.18, shadeNum(col, -0.1), 0, 0.4, -0.3); box(0.14, 0.5, 0.75, shadeNum(col, -0.1), -0.33, 0.06, 0); box(0.14, 0.5, 0.75, shadeNum(col, -0.1), 0.33, 0.06, 0); box(0.52, 0.1, 0.5, shadeNum(col, 0.15), 0, 0.4, 0.05); }); }
  function beanbag(x: number, z: number, col: number) { place(x, z, 0, () => { shadow(0, 0, 0.9, 0.9); orb(0.42, col, 0, 0.3, 0, 1); orb(0.3, shadeNum(col, 0.15), 0, 0.48, -0.08, 1); }); }
  function lamp(x: number, z: number) { place(x, z, 0, () => { shadow(0, 0, 0.4, 0.4); cyl(0.16, 0.18, 0.04, P.ink, 0, 0, 0); cyl(0.02, 0.02, 1.5, P.greyLo, 0, 0.04, 0, 6); cyl(0.14, 0.24, 0.28, 0xfff1c2, 0, 1.5, 0); }); }
  function wallArt(x: number, y: number, z: number, w: number, h: number, rot: number, seed: number) {
    place(x, z, rot, () => {
      box(w, h, 0.04, P.woodLo, 0, y, 0);
      const tex = canvasTex(Math.round(w * 16), Math.round(h * 16), (g, W, H) => {
        const rnd = rng(seed); g.fillStyle = '#fffaf0'; g.fillRect(0, 0, W, H);
        const cols = ['#22b5a5', '#ff8c42', '#ffd23f', '#8a5cd6', '#e8505b', '#3d8bfd'];
        for (let i = 0; i < 5; i++) { g.fillStyle = cols[Math.floor(rnd() * 6)]; const r = 2 + Math.floor(rnd() * 5); g.fillRect(Math.floor(rnd() * (W - r)), Math.floor(rnd() * (H - r)), r, r); }
      });
      dmesh(new THREE.PlaneGeometry(w - 0.08, h - 0.08), new THREE.MeshLambertMaterial({ map: tex }), 0, y + h / 2, 0.025);
    });
  }
  function neonSign(textStr: string, color: string, x: number, y: number, z: number, rot: number, scale?: number) {
    const k = 2, w = textStr.length * 4 * k + 6, h = 5 * k + 8;
    const tex = canvasTex(w, h, (g) => {
      g.globalAlpha = 0.35; for (const [dx, dy] of [[-1, 0], [1, 0], [0, -1], [0, 1]]) pixText(g, textStr, 3 + dx, 4 + dy, color, k);
      g.globalAlpha = 1; pixText(g, textStr, 3, 4, color, k); pixText(g, textStr, 3, 4, 'rgba(255,255,255,0.45)', k);
    });
    const s = scale || 0.045;
    return dmesh(new THREE.PlaneGeometry(w * s, h * s), new THREE.MeshBasicMaterial({ map: tex, transparent: true }), x, y, z, rot);
  }
  return { floorPlane, rug, plant, tallPlant, chair, desk, sofa, armchair, beanbag, lamp, wallArt, neonSign };
}
