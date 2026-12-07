// Shared helpers: angles, the palette, a seeded RNG, colour shading, canvas textures and the tiny pixel font.
import * as THREE from 'three';

export const PI = Math.PI, N = PI, S = 0, E = PI / 2, Wd = -PI / 2;

// ------------------------------------------------------------------ palette (bright, warm)
export const P = {
  cream: 0xf6ecd9, creamLo: 0xe6d6bb, white: 0xfafafa, offwhite: 0xeef1f5, oak: 0xdca66c, wood: 0xb97a42, woodLo: 0x8c5a2e,
  slate: 0x4a5268, grey: 0xb5bcc9, greyLo: 0x7d8597, black: 0x33363f, ink: 0x262a36, screen: 0x26324d,
  teal: 0x22b5a5, purple: 0x8a5cd6, yellow: 0xffd23f, orange: 0xff8c42, red: 0xe8505b, blue: 0x3d8bfd, navy: 0x26305a,
  green: 0x58c25a, leaf: 0x46a84a, leafHi: 0x7ed957, leafLo: 0x2f7a37, pot: 0xe07a52, potWhite: 0xf2f2ee, gold: 0xf5c542,
  frame: 0x9fb3c8, glass: 0xbfe6f7, lawn: 0x7cc85a, hedge: 0x3f9a45, sidewalk: 0xd9dce3, asphalt: 0x4b4f5c,
};

export const clamp = (v: number, a: number, b: number): number => Math.max(a, Math.min(b, v));

/** Deterministic PRNG (mulberry32): the same seed draws the same city on every load. */
export function rng(seed: number): () => number {
  return () => { seed |= 0; seed = (seed + 0x6D2B79F5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}
export function hexs(n: number): string { return '#' + n.toString(16).padStart(6, '0'); }
/** Darkens (f < 0) or lightens towards white (f > 0); returns a CSS colour. */
export function shadeHex(hex: number | string, f: number): string { const c = new THREE.Color(hex); if (f < 0) c.multiplyScalar(1 + f); else c.lerp(new THREE.Color(0xffffff), f); return '#' + c.getHexString(); }
/** Same as shadeHex, as a number. */
export function shadeNum(hex: number, f: number): number { const c = new THREE.Color(hex); if (f < 0) c.multiplyScalar(1 + f); else c.lerp(new THREE.Color(0xffffff), f); return c.getHex(); }

export type Draw = (g: CanvasRenderingContext2D, w: number, h: number) => void;
export type CanvasTex = THREE.CanvasTexture & { userData: { canvas: HTMLCanvasElement; draw: Draw } };
/** A nearest-filtered canvas texture; userData keeps the canvas (and the draw function) to repaint it later. */
export function canvasTex(w: number, h: number, draw: Draw): CanvasTex {
  const c = document.createElement('canvas'); c.width = w; c.height = h; const g = c.getContext('2d')!; draw(g, w, h);
  const t = new THREE.CanvasTexture(c) as CanvasTex; t.magFilter = THREE.NearestFilter; t.minFilter = THREE.NearestFilter; t.generateMipmaps = false;
  t.userData = { canvas: c, draw }; return t;
}

// Tiny 3×5 pixel font for neon signs and the board.
const FONT: Record<string, string[]> = {
  A: ['.#.', '#.#', '###', '#.#', '#.#'], C: ['.##', '#..', '#..', '#..', '.##'], D: ['##.', '#.#', '#.#', '#.#', '##.'], E: ['###', '#..', '##.', '#..', '###'],
  F: ['###', '#..', '##.', '#..', '#..'], G: ['.##', '#..', '#.#', '#.#', '.##'], I: ['###', '.#.', '.#.', '.#.', '###'], L: ['#..', '#..', '#..', '#..', '###'],
  M: ['#.#', '###', '###', '#.#', '#.#'], N: ['##.', '#.#', '#.#', '#.#', '#.#'], O: ['.#.', '#.#', '#.#', '#.#', '.#.'], P: ['##.', '#.#', '##.', '#..', '#..'],
  B: ['##.', '#.#', '##.', '#.#', '##.'], W: ['#.#', '#.#', '###', '###', '#.#'], Q: ['.#.', '#.#', '#.#', '##.', '.##'], Z: ['###', '..#', '.#.', '#..', '###'], X: ['#.#', '#.#', '.#.', '#.#', '#.#'], K: ['#.#', '#.#', '##.', '#.#', '#.#'], V: ['#.#', '#.#', '#.#', '#.#', '.#.'], Y: ['#.#', '#.#', '.#.', '.#.', '.#.'], U: ['#.#', '#.#', '#.#', '#.#', '###'], H: ['#.#', '#.#', '###', '#.#', '#.#'],
  R: ['##.', '#.#', '##.', '#.#', '#.#'], S: ['.##', '#..', '.#.', '..#', '##.'], T: ['###', '.#.', '.#.', '.#.', '.#.'], '.': ['...', '...', '...', '...', '.#.'],
};
const ACC: Record<string, string> = { 'Á': 'A', 'É': 'E', 'Í': 'I', 'Ó': 'O', 'Ú': 'U' };
export function pixText(g: CanvasRenderingContext2D, s: string, x: number, y: number, col: string, k = 1): void {
  let cx = x; g.fillStyle = col;
  for (const raw of s) {
    const ch = ACC[raw] || raw; const gl = FONT[ch];
    if (gl) gl.forEach((row, r) => { for (let c = 0; c < 3; c++) if (row[c] === '#') g.fillRect(cx + c * k, y + r * k, k, k); });
    if (ACC[raw]) g.fillRect(cx + k, y - 2 * k, 2 * k, k);
    cx += 4 * k;
  }
}
