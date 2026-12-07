// The Stratis office: rooms, the AI agents that work in it (one per stratis-* skill or pipeline), where they sit and
// what they do, Adrian (the boss) and the routines the engine runs (pomodoro, lunch with Karen, the office dog).
import type { CharacterDef, OfficeManifest, RoomDef, Spot, Vec2 } from '@office/core';

const PI = Math.PI, N = PI, S = 0, E = PI / 2, W = -PI / 2;

// Floor: x -16..16, z -10..10 (1 unit ≈ 1 m). Corridor along z -1..1, four rooms behind it and four in front.
const rooms: RoomDef[] = [
  { id: 'games', kind: 'games', name: 'Sala de juegos', short: 'Juegos', x0: -16, x1: -8, z0: -10, z1: -1, door: -12 },
  { id: 'war', kind: 'war', name: 'War room', short: 'War room', x0: -8, x1: 2, z0: -10, z1: -1, door: -3 },
  { id: 'dir', kind: 'dir', name: 'Dirección', short: 'Dirección', x0: 2, x1: 8, z0: -10, z1: -1, door: 5 },
  { id: 'kitchen', kind: 'kitchen', name: 'Cocina', short: 'Cocina', x0: 8, x1: 16, z0: -10, z1: -1, door: 12 },
  { id: 'lab', kind: 'lab', name: 'Laboratorio de QA', short: 'Lab QA', x0: -16, x1: -9, z0: 1, z1: 10, door: -12.5 },
  { id: 'open', kind: 'open', name: 'Open space', short: 'Open space', x0: -9, x1: 4, z0: 1, z1: 10, door: -2.5 },
  { id: 'recep', kind: 'recep', name: 'Recepción', short: 'Recepción', x0: 4, x1: 10, z0: 1, z1: 10, door: 7, neon: 'STRATIS' },
  { id: 'lounge', kind: 'lounge', name: 'Zona relax', short: 'Lounge', x0: 10, x1: 16, z0: 1, z1: 10, door: 13 },
];

// Desks in the open space: cluster A (z 3.5) and B (z 7.8) on the left, C/D on the right.
const DESKS: Record<string, { x: number; z: number; via: Vec2[] }> = {
  triage: { x: -7.75, z: 3.5, via: [[-4.8, 4.6]] },
  autoimpl: { x: -6.25, z: 3.5, via: [[-4.8, 4.6]] },
  investigator: { x: -7.75, z: 7.8, via: [[-4.8, 4.6], [-4.8, 8.9]] },
  reviewer: { x: -6.25, z: 7.8, via: [[-4.8, 4.6], [-4.8, 8.9]] },
  specwriter: { x: 1.25, z: 3.5, via: [[-0.2, 4.6]] },
  taskwriter: { x: 2.75, z: 3.5, via: [[-0.2, 4.6]] },
  implementer: { x: 1.25, z: 7.8, via: [[-0.2, 4.6], [-0.2, 8.9]] },
  qamatrix: { x: 2.75, z: 7.8, via: [[-0.2, 4.6], [-0.2, 8.9]] },
};
const deskSeat = (id: string): Vec2 => [DESKS[id].x, DESKS[id].z + 0.9];

// Where each character works when it is busy.
const STATIONS: Record<string, Spot> = {
  triage: { room: 'war', pos: [-3, -4.3], face: N, pose: 'sit', anim: 'type' },
  reviewer: { room: 'war', pos: [-6.4, -7.5], face: W, pose: 'stand', anim: 'board', via: [[-7, -3.5]] },
  autoimpl: { room: 'lab', pos: [-11.5, 7.6], face: N, pose: 'sit', anim: 'type', via: [[-14.2, 4.5], [-14.2, 7.8]] },
  specwriter: { room: 'open', pos: deskSeat('specwriter'), face: N, pose: 'sit', anim: 'write', via: DESKS.specwriter.via },
  investigator: { room: 'open', pos: [-4.5, 8.7], face: S, pose: 'stand', anim: 'browse', via: [[-4.8, 4.6]] },
  sprint: { room: 'war', pos: [-4.2, -8.6], face: N, pose: 'stand', anim: 'board', via: [[0.6, -3.5], [0.6, -8.6]] },
  ecosystem: { room: 'war', pos: [-1.5, -6.9], face: S, pose: 'sit', anim: 'type', via: [[0.6, -3.5], [0.6, -7.6], [-1.5, -7.6]] },
  taskwriter: { room: 'open', pos: deskSeat('taskwriter'), face: N, pose: 'sit', anim: 'write', via: DESKS.taskwriter.via },
  implementer: { room: 'open', pos: deskSeat('implementer'), face: N, pose: 'sit', anim: 'type', via: DESKS.implementer.via },
  qamatrix: { room: 'lab', pos: [-10.35, 3.5], face: E, pose: 'stand', anim: 'board' },
  qaauto: { room: 'lab', pos: [-10.4, 7.6], face: N, pose: 'sit', anim: 'type', via: [[-9.8, 4.8], [-9.8, 8.2]] },
  hours: { room: 'recep', pos: [7.2, 4.8], face: S, pose: 'sit', anim: 'type' },
  // Karen works from an armchair on the east side of Dirección (not at Adrian's desk), facing the room.
  planner: { room: 'dir', pos: [7.1, -5.4], face: W, pose: 'sofa', anim: 'type', via: [[6.6, -3], [6.6, -5.4]] },
};

// Where each skill character sits at its laptop when nothing else is going on (~80% of its idle time);
// skill characters without an entry use their desk.
const HOME: Record<string, 'station' | Spot> = {
  sprint: { room: 'war', pos: [-4.5, -6.9], face: S, pose: 'sit', anim: 'type', via: [[0.6, -3.5], [0.6, -7.6], [-4.5, -7.6]] },
  ecosystem: 'station', qaauto: 'station', hours: 'station', planner: 'station',
};
const SKILL_CHARS = ['triage', 'specwriter', 'sprint', 'taskwriter', 'implementer', 'ecosystem', 'qamatrix', 'qaauto', 'hours', 'planner'];
// First activity when the office loads (skill characters start at home).
const START: Record<string, string> = { autoimpl: 'pong1', investigator: 'pong2', reviewer: 'sofa1' };

// Shared activity spots.
const spots: Record<string, Spot> = {
  pong1: { room: 'games', pos: [-13.7, -4.5], face: E, pose: 'stand', anim: 'paddle', pair: 'pong2', via: [[-14, -3.4]] },
  pong2: { room: 'games', pos: [-10.3, -4.5], face: W, pose: 'stand', anim: 'paddle', pair: 'pong1', via: [[-10, -3.4]] },
  arcade: { room: 'games', pos: [-14.5, -6.6], face: W, pose: 'stand', anim: 'arcade', via: [[-15.2, -3.6]] },
  tv1: { room: 'games', pos: [-10.7, -7.7], face: N, pose: 'bean', anim: 'pad', via: [[-10, -3.4], [-9.6, -6.5]] },
  tv2: { room: 'games', pos: [-9.3, -7.7], face: N, pose: 'bean', anim: 'pad', via: [[-10, -3.4], [-9.6, -6.5]] },
  foos: { room: 'games', pos: [-14.4, -3.25], face: S, pose: 'stand', anim: 'foos' },
  coffee: { room: 'kitchen', pos: [11.5, -8.7], face: N, pose: 'stand', anim: 'sip', via: [[14.6, -4], [14.6, -8]] },
  water: { room: 'kitchen', pos: [13.9, -8.7], face: N, pose: 'stand', anim: 'sip', via: [[14.6, -4]] },
  fridge: { room: 'kitchen', pos: [15.2, -8.2], face: N, pose: 'stand', anim: 'look', via: [[14.6, -4]] },
  stool1: { room: 'kitchen', pos: [10, -4.5], face: N, pose: 'stool', anim: 'sip' },
  stool2: { room: 'kitchen', pos: [11.5, -4.5], face: N, pose: 'stool', anim: 'chat' },
  stool3: { room: 'kitchen', pos: [13, -6.6], face: S, pose: 'stool', anim: 'chat', via: [[14.6, -4], [14.6, -6.6]] },
  walk1: { room: 'open', pos: [-2.5, 6.2], face: S, pose: 'stand', anim: 'look', via: [[-2.5, 4.6]] },
  walk2: { room: 'lounge', pos: [11.6, 3.2], face: E, pose: 'stand', anim: 'look' },
  walk3: { room: 'recep', pos: [5.0, 2.6], face: N, pose: 'stand', anim: 'look' },
  sofa1: { room: 'lounge', pos: [12.5, 8.65], face: N, pose: 'sofa', anim: 'rest', via: [[11.6, 4.5], [11.6, 8.2]] },
  sofa2: { room: 'lounge', pos: [13.5, 8.65], face: N, pose: 'sofa', anim: 'rest', via: [[14.4, 4.5], [14.4, 8.2]] },
  arm1: { room: 'lounge', pos: [10.9, 5.5], face: E, pose: 'sofa', anim: 'rest' },
  arm2: { room: 'lounge', pos: [15.1, 5.5], face: W, pose: 'sofa', anim: 'rest' },
  bean1: { room: 'lounge', pos: [11, 8.8], face: N, pose: 'bean', anim: 'rest', via: [[11.6, 4.5]] },
  bean2: { room: 'lounge', pos: [15.2, 8.8], face: N, pose: 'bean', anim: 'rest', via: [[14.4, 4.5]] },
};

type Base = Omit<CharacterDef, 'id' | 'station' | 'desk' | 'home' | 'start'>;
// skill: the stratis-* skill a character runs from the Consola (runnable characters only).
// does: what the character does, in plain words; ask: what you can ask them for (the panel's Equipo list).
const ROLES: Record<string, Base> = {
  triage: { name: 'Nora · Triage', person: 'Nora', title: 'Triage', role: 'detective', dot: '#e8505b', skill: 'stratis-triage', does: 'investiga los tickets nuevos', ask: 'Investigar un ticket ahora',
    look: { skin: 0xf2c39a, hair: 0x4a2f1e, shirt: 0xc9a06a, legs: 0x4b3b2a }, accessory: 'detective' },
  autoimpl: { name: 'Bruno · AutoImpl', person: 'Bruno', title: 'AutoImpl', role: 'constructor', dot: '#ff8c42', does: 'programa solo los tickets chicos',
    look: { skin: 0xc98d62, hair: 0x2a2a33, shirt: 0xff8c42, legs: 0x33507f }, accessory: 'hardhat', screens: ['lab'] },
  investigator: { name: 'Iris · Investigator', person: 'Iris', title: 'Investigator', role: 'investigador', dot: '#22b5a5', does: 'investiga por dentro',
    look: { skin: 0xf2c39a, hair: 0x7a4520, shirt: 0x2fa36b, legs: 0x3a3f55 }, accessory: 'magnifier' },
  reviewer: { name: 'Rafa · Reviewer', person: 'Rafa', title: 'Reviewer', role: 'revisor', dot: '#3d8bfd', does: 'revisa los planes por dentro',
    look: { skin: 0xc98d62, hair: 0x1f1f27, shirt: 0xf4f4f0, legs: 0x3a3f55 }, accessory: 'glassesTie' },
  specwriter: { name: 'Sofía · Spec writer', person: 'Sofía', title: 'Spec writer', role: 'redactor', dot: '#8a5cd6', skill: 'stratis-spec', does: 'escribe el plan de un ticket', ask: 'Escribir el plan de un ticket',
    look: { skin: 0xf2c39a, hair: 0xd0892f, shirt: 0x8a5cd6, legs: 0x3a3f55 }, accessory: 'beret' },
  sprint: { name: 'Paco · Sprint', person: 'Paco', title: 'Sprint', role: 'planner', dot: '#14a3c7', skill: 'stratis-sprint', does: 'te ayuda a escoger ticket', ask: 'Escoger mi siguiente ticket',
    look: { skin: 0xf2c39a, hair: 0x3b2a1e, shirt: 0x14a3c7, legs: 0x2b2f3d }, accessory: 'clipboard' },
  taskwriter: { name: 'Tere · Task writer', person: 'Tere', title: 'Task writer', role: 'tickets', dot: '#ff6fa1', skill: 'stratis-generate-task', does: 'crea tickets en Jira', ask: 'Crear un ticket nuevo en Jira',
    look: { skin: 0xc98d62, hair: 0x6a2c4a, shirt: 0xff6fa1, legs: 0x3a3f55 }, accessory: 'notepad' },
  implementer: { name: 'Leo · Implementer', person: 'Leo', title: 'Implementer', role: 'desarrollo', dot: '#5b6478', skill: 'stratis-spec-impl', does: 'programa un plan aprobado', ask: 'Programar un plan aprobado',
    look: { skin: 0xf2c39a, hair: 0x22232b, shirt: 0x5b6478, legs: 0x2b2f3d }, accessory: 'headphones' },
  ecosystem: { name: 'Elena · Ecosystem', person: 'Elena', title: 'Ecosystem', role: 'impacto', dot: '#2f80ed', skill: 'stratis-ecosystem-impact', does: 've qué sistemas toca un cambio', ask: 'Saber qué sistemas toca un cambio',
    look: { skin: 0xe8b48c, hair: 0x5a3a1e, shirt: 0x2f80ed, legs: 0x3a3f55 }, accessory: 'globe' },
  qamatrix: { name: 'Quique · QA matrix', person: 'Quique', title: 'QA matrix', role: 'matrices QA', dot: '#16a34a', skill: 'stratis-qa-matrix', does: 'diseña las pruebas de QA', ask: 'Diseñar la matriz de pruebas (QA)',
    look: { skin: 0xc98d62, hair: 0x1f1f27, shirt: 0xf4f4f0, legs: 0x2b2f3d }, accessory: 'labBand' },
  qaauto: { name: 'Ana · QA automator', person: 'Ana', title: 'QA automator', role: 'automatización QA', dot: '#0891b2', skill: 'stratis-qa-automate', does: 'automatiza pruebas de QA', ask: 'Automatizar pruebas de QA',
    look: { skin: 0xf2c39a, hair: 0xb5651d, shirt: 0xbfe6f7, legs: 0x2b2f3d }, accessory: 'visor' },
  hours: { name: 'Horacio · Hours', person: 'Horacio', title: 'Hours', role: 'horas', dot: '#d97706', skill: 'stratis-log-hours', does: 'registra horas a mano', ask: 'Registrar horas a mano',
    look: { skin: 0xe8b48c, hair: 0x2a2a33, shirt: 0xffd23f, legs: 0x3a3f55 }, accessory: 'badge' },
  planner: { name: 'Karen · Planificadora', person: 'Karen', title: 'Planificadora', role: 'planificación', dot: '#ff9f1c', skill: 'karen', does: 'organiza tu día', ask: 'Preparar una reunión o mi día',
    look: { skin: 0xf2c39a, hair: 0x4a2a1a, shirt: 0xff9f1c, legs: 0x2b2f3d }, accessory: 'planner' },
};

const characters: CharacterDef[] = Object.entries(ROLES).map(([id, r]) => ({
  id, ...r,
  station: STATIONS[id],
  desk: DESKS[id],
  home: HOME[id],
  start: SKILL_CHARS.includes(id) ? 'home' : START[id] || 'home',
}));

export const stratisManifest: OfficeManifest = {
  id: 'stratis',
  name: "Adrian's Office",
  tagline: 'stratis · automatización IA',
  rooms,
  characters,
  // Adrian, casual: black t-shirt and grey shorts.
  boss: {
    name: 'Adrian', dot: '#ffd23f',
    look: { skin: 0xe8b48c, hair: 0x2b2220, shirt: 0x17171c, legs: 0x5b6270 },
    accessory: 'casual',
    desk: { room: 'dir', pos: [5, -8.55], face: S, pose: 'sit', anim: 'type', via: [[7.3, -5], [7.3, -8.55]] },
  },
  spots,
  skillCharacters: SKILL_CHARS,
  routines: {
    // Pomodoro on the wall clock: 25 min at the desk, then a 5-min active break (:25–:30 and :55–:00).
    pomodoro: {
      every: 30, breakMinutes: 5,
      spots: [['tv1', 'pausa · videojuego'], ['tv2', 'pausa · videojuego'], ['arcade', 'pausa · maquinita'], ['coffee', 'pausa · preparando café']],
    },
    // Adrian and Karen always have lunch together at the kitchen bar.
    lunch: { from: 14 * 60, to: 15 * 60, bossSpot: 'stool1', partner: 'planner', partnerSpot: 'stool2' },
    // Karen: only ~30% of her free time in her armchair; the rest she plays, gets a coffee, chats or strolls around.
    planner: {
      id: 'planner', homeShare: 0.3,
      spots: ['arcade', 'tv1', 'tv2', 'pong1', 'pong2', 'foos', 'walk1', 'walk2', 'walk3', 'water', 'coffee', 'fridge', 'stool3', 'sofa2', 'arm2'],
    },
    // The office dog: brown, pink collar; its bed is in Dirección, by the door.
    pet: {
      bed: [3.05, -3.15], color: 0x8b5a2b, collar: 0xff6fa1,
      spots: [['corr', [-10, 0.2]], ['corr', [0, 0.2]], ['corr', [10, 0.2]], ['kitchen', [12, -3.2]], ['lounge', [12.4, 3.6]],
        ['recep', [5.6, 3.2]], ['open', [-2.5, 6.0]], ['war', [-2.2, -3.2]], ['games', [-11.5, -3.4]]],
    },
  },
};
