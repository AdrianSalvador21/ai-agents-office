// Building shell: floors, outer walls (cutaway groups lowered when they hide a room), the entrance, interior
// dividers and the corridor glass partitions with their door openings.
import * as THREE from 'three';
import type { Vec2 } from '@office/core';
import type { Ctx, Cutaway } from './ctx.ts';
import type { Geo } from './geo.ts';
import { P } from './util.ts';

export const WALL_H = 2.8;
/** Floor texture per room kind. */
const FLOOR_KIND: Record<string, string> = { games: 'carpet', war: 'planks', dir: 'planks2', kitchen: 'planks3', lab: 'tileLab', open: 'tile', recep: 'terracotta', lounge: 'planks' };

export function createCutaways(geo: Geo): { list: Cutaway[]; add(name: string, out: Vec2): Cutaway } {
  const list: Cutaway[] = [];
  return { list, add(name, out) { const entry = { wall: geo.group('wall_' + name), mount: geo.group('mount_' + name), out, k: 1 }; list.push(entry); return entry; } };
}

/** Wall along an axis ('x': along x at z = fixed) from a to b, leaving [centre, width] gaps. */
export function wallRun(geo: Geo, axis: 'x' | 'z', fixed: number, a: number, b: number, h: number, color: number, thick: number, gaps?: [number, number][]) {
  let cur = a;
  const seg = (s: number, e: number) => { if (axis === 'x') geo.box(e - s, h, thick, color, (s + e) / 2, 0, fixed); else geo.box(thick, h, e - s, color, fixed, 0, (s + e) / 2); };
  for (const [gc, gw] of [...(gaps || [])].sort((p, q) => p[0] - q[0])) {
    if (gc - gw / 2 > cur) seg(cur, gc - gw / 2);
    cur = gc + gw / 2;
  }
  if (b > cur) seg(cur, b);
}

export function buildShell(ctx: Ctx) {
  const { geo, props, layout } = ctx; const { box, inGroup, dmesh, group } = geo;
  // Floors.
  props.floorPlane(-16, -1, 16, 1, 'tile', 2);
  let sd = 10; for (const r of Object.values(layout.rooms)) props.floorPlane(r.x0, r.z0, r.x1, r.z1, FLOOR_KIND[r.kind] || 'tile', sd++);
  // Outer walls (cutaway groups).
  ctx.addCutaway('N', [0, -1]); ctx.addCutaway('S', [0, 1]); ctx.addCutaway('W', [-1, 0]); ctx.addCutaway('E', [1, 0]);
  inGroup('wall_N', () => { wallRun(geo, 'x', -10.12, -16.25, 16.25, WALL_H, P.cream, 0.25); box(32.5, 0.12, 0.3, P.slate, 0, WALL_H, -10.12); box(32.5, 0.2, 0.06, P.creamLo, 0, 0, -9.97); });
  inGroup('wall_S', () => { wallRun(geo, 'x', 10.12, -16.25, 16.25, WALL_H, P.cream, 0.25, [[7, 1.8]]); box(32.5, 0.12, 0.3, P.slate, 0, WALL_H, 10.12); box(1.8, 0.4, 0.3, P.slate, 7, 2.4, 10.12); });
  inGroup('wall_W', () => { wallRun(geo, 'z', -16.12, -10.25, 10.25, WALL_H, 0xefe4cf, 0.25); box(0.3, 0.12, 20.5, P.slate, -16.12, WALL_H, 0); });
  inGroup('wall_E', () => { wallRun(geo, 'z', 16.12, -10.25, 10.25, WALL_H, 0xefe4cf, 0.25); box(0.3, 0.12, 20.5, P.slate, 16.12, WALL_H, 0); });
  // Entrance glass doors (part of the south wall group).
  inGroup('wall_S', () => { box(0.06, 2.4, 0.12, P.frame, 6.1, 0, 10.12); box(0.06, 2.4, 0.12, P.frame, 7.9, 0, 10.12); box(0.06, 2.4, 0.12, P.frame, 7, 0, 10.12); });
  dmesh(new THREE.PlaneGeometry(1.7, 2.3), ctx.mats.glass(), 7, 1.15, 10.12, 0, group('wall_S'));
  // Interior dividers (low cream walls with a slate cap).
  for (const x of [-8, 2, 8]) { box(0.14, 1.1, 9, P.cream, x, 0, -5.5); box(0.18, 0.05, 9, P.slate, x, 1.1, -5.5); }
  for (const x of [-9, 4, 10]) { box(0.14, 1.1, 9, P.cream, x, 0, 5.5); box(0.18, 0.05, 9, P.slate, x, 1.1, 5.5); }
  // Corridor glass partitions with frames and door openings.
  for (const [z, back] of [[-1, true], [1, false]] as [number, boolean][]) {
    const gaps = Object.values(layout.rooms).filter((r) => r.back === back).map((r): [number, number] => [r.door, 1.6]);
    wallRun(geo, 'x', z, -16, 16, 0.12, P.frame, 0.1, gaps);
    box(32, 0.07, 0.1, P.frame, 0, 2.2, z);
    for (let x = -16; x <= 16; x += 2) if (!gaps.some(([gc]) => Math.abs(x - gc) < 0.9)) box(0.07, 2.2, 0.1, P.frame, x, 0, z);
    for (const [gc] of gaps) { box(0.09, 2.2, 0.12, P.slate, gc - 0.8, 0, z); box(0.09, 2.2, 0.12, P.slate, gc + 0.8, 0, z); }
    let cur = -16; const panes: [number, number][] = [];
    for (const [gc] of gaps.sort((p, q) => p[0] - q[0])) { panes.push([cur, gc - 0.8]); cur = gc + 0.8; }
    panes.push([cur, 16]);
    for (const [a, b] of panes) dmesh(new THREE.PlaneGeometry(b - a, 2.1), ctx.mats.glass(), (a + b) / 2, 1.12, z, 0, group('glass'));
  }
}

/** Corridor decoration. */
export function buildCorridor(ctx: Ctx) { ctx.props.plant(-15.6, 0, 0.9); ctx.props.plant(15.6, 0, 0.9); }
