// The per-instance context the builders and behaviours share: scene, materials, geometry helpers, the room layout
// derived from the manifest, animated room props and the hooks rooms register (cutaway walls, extra signs).
import * as THREE from 'three';
import type { OfficeManifest, RoomDef, Vec2 } from '@office/core';
import type { Geo } from './geo.ts';
import type { Materials } from './materials.ts';
import type { Props } from './props.ts';
import type { CanvasTex } from './util.ts';

export interface Room extends RoomDef { cx: number; cz: number; back: boolean }

export interface Layout {
  rooms: Record<string, Room>;
  /** Room id at a floor point, or 'corr' for the corridor (and anything outside the rooms). */
  roomAt(x: number, z: number): string;
  /** Just inside the room's door. */
  innerPt(id: string): Vec2;
  /** On the corridor, in front of the room's door. */
  corrPt(id: string): Vec2;
}

export function createLayout(defs: RoomDef[]): Layout {
  const rooms: Record<string, Room> = {};
  for (const r of defs) rooms[r.id] = { ...r, cx: (r.x0 + r.x1) / 2, cz: (r.z0 + r.z1) / 2, back: r.z0 < 0 };
  const roomAt = (x: number, z: number) => {
    if (Math.abs(z) < 1.05) return 'corr';
    for (const [id, r] of Object.entries(rooms)) if (x >= r.x0 && x <= r.x1 && z >= r.z0 && z <= r.z1) return id;
    return 'corr';
  };
  const innerPt = (id: string): Vec2 => [rooms[id].door, rooms[id].back ? -2 : 2];
  const corrPt = (id: string): Vec2 => [rooms[id].door, 0];
  return { rooms, roomAt, innerPt, corrPt };
}

/** Animated props the rooms create and the frame loop updates. */
export interface Dyn {
  leds: THREE.Mesh[];
  ledMats: THREE.Material[];
  tick: number;
  lamp: THREE.Mesh<THREE.BufferGeometry, THREE.MeshBasicMaterial> | null;
  ball: THREE.Mesh | null;
  arcade: THREE.Mesh<THREE.BufferGeometry, THREE.MeshBasicMaterial> | null;
  tv: THREE.Mesh<THREE.BufferGeometry, THREE.MeshBasicMaterial> | null;
  binders: THREE.Group | null;
  boardTex: CanvasTex | null;
  boardCounts: Record<string, number>;
  bookCounts: Record<string, number>;
  buildStatus: 'ok' | 'fail' | null;
  /** Repaints the war-room board / the bookshelf (set by the room that has them). */
  paintBoard(): void;
  paintBinders(): void;
}

/** A walls group lowered when it sits between the camera and a room. */
export interface Cutaway { wall: THREE.Group; mount: THREE.Group; out: Vec2; k: number }

/** A clickable HTML sign anchored to a point of the office (room names, the library). */
export interface SignDef { text: string; className: string; title?: string; pos: THREE.Vector3; onClick: () => void }

export interface Ctx {
  scene: THREE.Scene;
  mats: Materials;
  geo: Geo;
  props: Props;
  reduced: boolean;
  manifest: OfficeManifest;
  layout: Layout;
  dyn: Dyn;
  cutaway: Cutaway[];
  addCutaway(name: string, out: Vec2): Cutaway;
  /** Signs rooms add besides their name (e.g. the library over the bookshelf). */
  extraSigns: SignDef[];
  /** Calls the handler registered with OfficeEngine.onLibrary. */
  openLibrary(): void;
}
