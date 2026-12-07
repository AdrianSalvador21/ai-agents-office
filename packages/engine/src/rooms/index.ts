// Furniture builders by room kind. Each one furnishes the slot of the fixed shell its kind was drawn for.
import type { RoomKind } from '@office/core';
import type { Ctx, Room } from '../ctx.ts';
import { buildDir } from './dir.ts';
import { buildGames } from './games.ts';
import { buildKitchen } from './kitchen.ts';
import { buildLab } from './lab.ts';
import { buildLounge } from './lounge.ts';
import { buildOpen } from './open.ts';
import { buildRecep } from './recep.ts';
import { buildWar } from './war.ts';

export { buildRobot } from './recep.ts';

export const ROOM_BUILDERS: Record<RoomKind, (ctx: Ctx, room: Room) => void> = {
  games: buildGames, war: buildWar, dir: buildDir, kitchen: buildKitchen, lab: buildLab, open: buildOpen, recep: buildRecep, lounge: buildLounge,
};

/** Furnishes every room of the manifest, in manifest order. */
export function buildRooms(ctx: Ctx) {
  for (const r of Object.values(ctx.layout.rooms)) ROOM_BUILDERS[r.kind]?.(ctx, r);
}
