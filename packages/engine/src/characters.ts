// Characters: their name tags, where they go (stations, desks, homes, activity spots), the idle behaviours (skill
// characters stay home ~80%, the planner wanders, the boss keeps a pomodoro and has lunch), the state machine driven by
// setState, the per-frame body animation, and the office props that follow them (monitors, TV, ping-pong ball…).
import type { CharacterDef, CharState, Spot, Vec2 } from '@office/core';
import type { Ctx } from './ctx.ts';
import { buildPerson, type Person } from './people.ts';
import { N, P, PI } from './util.ts';

/** The boss's character id inside the engine (the manifest's boss is not one of its characters). */
export const BOSS_ID = 'boss';
const BOSS_DESK = 'bossDesk';

type KSpot = Spot & { key: string };
export interface Char {
  id: string;
  parts: Person;
  el: HTMLDivElement; bubble: HTMLDivElement; badge: HTMLSpanElement;
  state: CharState; text: string;
  path: Vec2[]; spot: KSpot | null; atGoal: boolean;
  wait: number; stateT: number; phase: number; walking: boolean;
}

const BADGE: Partial<Record<CharState, string>> = { working: 'trabajando', failed: 'falló', success: 'listo', waiting: 'tu turno' };

export interface Characters {
  chars: Record<string, Char>;
  setState(id: string, state: CharState, text: string): void;
  setBoss(s: { inSession: boolean; text?: string }): void;
  update(dt: number, t: number): void;
  /** Office props that follow the characters (monitors, lab light, arcade, TV, ping-pong ball, LEDs). */
  updateProps(t: number): void;
}

export function createCharacters(ctx: Ctx, labelsEl: HTMLElement, onClick: (id: string) => void): Characters {
  const { manifest, layout, reduced, dyn } = ctx; const { roomAt, innerPt, corrPt } = layout;
  const defs: Record<string, CharacterDef> = {}; for (const c of manifest.characters) defs[c.id] = c;
  const ACTS = manifest.spots;
  const SKILL_CHARS = new Set(manifest.skillCharacters);
  const { pomodoro, lunch, planner } = manifest.routines;
  const boss = manifest.boss;
  const chars: Record<string, Char> = {};
  const deskSeat = (d: { x: number; z: number }): Vec2 => [d.x, d.z + 0.9];

  function spotFor(c: { id: string }, key: string): KSpot {
    const def = defs[c.id];
    if (key === 'station' && def?.station) return { key, ...def.station };
    if (key === BOSS_DESK) return { key, ...boss.desk };
    if (key === 'home') {
      const h = def?.home;
      if (h === 'station' && def.station) return { ...def.station, key, anim: 'typeSlow' };
      if (h && h !== 'station') return { ...h, key, anim: 'typeSlow' };
      return { ...spotFor(c, 'desk'), key };
    }
    if (key === 'desk' && def?.desk) { const d = def.desk; return { key, room: 'open', pos: deskSeat(d), face: N, pose: 'sit', anim: 'typeSlow', via: d.via }; }
    return { key, ...ACTS[key] };
  }
  function makeChar(id: string) {
    const isBoss = id === BOSS_ID;
    const def = defs[id];
    const info = isBoss ? { name: boss.name, person: boss.name, title: '', dot: boss.dot } : def;
    const parts = buildPerson(ctx.scene, ctx.mats, isBoss ? boss.look : def.look, isBoss ? boss.accessory : def.accessory);
    const el = document.createElement('div'); el.className = 'who' + (isBoss ? ' boss' : ''); el.dataset.char = id;
    el.innerHTML = `<div class="bubble idle"></div><div class="npill"><i class="pdot"></i><span class="pname"></span><span class="prole"></span><span class="badge" hidden></span></div>`;
    el.querySelector<HTMLElement>('.pdot')!.style.background = info.dot;
    el.querySelector('.pname')!.textContent = info.person || info.name;
    el.querySelector('.prole')!.textContent = info.title || '';
    el.addEventListener('click', (e) => { e.stopPropagation(); onClick(id); });
    labelsEl.appendChild(el);
    const start = isBoss ? BOSS_DESK : def.start || 'home';
    let s = spotFor({ id }, start);
    if (!s.pos) s = spotFor({ id }, 'home');
    parts.root.position.set(s.pos[0], 0, s.pos[1]);
    chars[id] = {
      id, parts, el, bubble: el.querySelector<HTMLDivElement>('.bubble')!, badge: el.querySelector<HTMLSpanElement>('.badge')!, state: 'idle', text: '', path: [],
      spot: { ...s, key: start }, atGoal: true, wait: 3 + Math.random() * 5, stateT: 0, phase: Math.random() * 6, walking: false,
    };
    if (isBoss) chars[id].bubble.textContent = 'en su oficina';
  }
  function goTo(c: Char, spot: KSpot) {
    const p = c.parts.root.position; const rf = roomAt(p.x, p.z); const pts: Vec2[] = [];
    const back = c.spot && c.spot.via && c.atGoal ? [...c.spot.via].reverse() : [];
    if (rf === 'corr') pts.push([p.x, 0]);
    else { pts.push(...back, innerPt(rf)); if (rf !== spot.room) pts.push(corrPt(rf)); }
    if (rf !== spot.room) pts.push(corrPt(spot.room));
    pts.push(innerPt(spot.room), ...(spot.via || []), spot.pos);
    c.path = pts; c.spot = spot; c.atGoal = false;
  }
  const occupied = (key: string, except?: Char) => Object.values(chars).some((o) => o !== except && o.spot && o.spot.key === key);
  const partnerName = () => (lunch && defs[lunch.partner] ? defs[lunch.partner].person : '');
  // The boss's lunch partner leaves for lunch (and comes back) as soon as it starts or ends.
  const lunchTime = () => { if (!lunch) return false; const d = new Date(); const m = d.getHours() * 60 + d.getMinutes(); return m >= lunch.from && m < lunch.to; };
  // Pomodoro on the wall clock: a break during the last breakMinutes of every `every` minutes.
  const bossOnBreak = () => !!pomodoro && new Date().getMinutes() % pomodoro.every >= pomodoro.every - pomodoro.breakMinutes;

  function pickIdle(c: Char): string {
    const isPartner = !!lunch && c.id === lunch.partner, isPlanner = !!planner && c.id === planner.id;
    if (isPartner && lunchTime()) { c.bubble.textContent = 'comiendo con ' + boss.name; return lunch!.partnerSpot; }
    if (isPartner || isPlanner) c.bubble.textContent = c.text || '…';
    // The planner: only homeShare of its free time at home; the rest it plays, gets a coffee, chats or strolls around.
    if (isPlanner) {
      const free = planner!.spots.filter((k) => !occupied(k, c) && k !== (c.spot && c.spot.key));
      return Math.random() < planner!.homeShare || !free.length ? 'home' : free[Math.floor(Math.random() * free.length)];
    }
    // Skill characters live at their laptop: from there, 1 in 5 times they take a short break; after a break they go back.
    if (SKILL_CHARS.has(c.id)) {
      const atHome = c.spot && c.spot.key === 'home';
      if (!atHome || Math.random() < 0.8) return 'home';
    }
    const hasDesk = !!defs[c.id]?.desk;
    const free = Object.keys(ACTS).filter((k) => !occupied(k, c) && !(lunchTime() && (k === lunch!.bossSpot || k === lunch!.partnerSpot)));
    const wts: number[] = free.map((k) => (ACTS[k].pair && occupied(ACTS[k].pair!, c) ? 6 : k === (c.spot && c.spot.key) ? 0.2 : 1));
    if (hasDesk) { free.push('desk'); wts.push(1.5); }
    let r = Math.random() * wts.reduce((a, b) => a + b, 0);
    for (let i = 0; i < free.length; i++) { r -= wts[i]; if (r <= 0) return free[i]; }
    return hasDesk ? 'desk' : free[0];
  }
  function bossRhythm(c: Char) {
    if (lunchTime()) {
      if (!c.spot || c.spot.key !== lunch!.bossSpot) { goTo(c, spotFor(c, lunch!.bossSpot)); c.bubble.textContent = 'comiendo con ' + partnerName(); }
    } else if (bossOnBreak()) {
      const spots = pomodoro!.spots;
      if (c.spot && spots.some(([k]) => k === c.spot!.key)) return;
      const free = spots.filter(([k]) => !occupied(k, c));
      const [key, label] = (free.length ? free : spots)[Math.floor(Math.random() * (free.length || spots.length))];
      goTo(c, spotFor(c, key)); c.bubble.textContent = label;
    } else if (!c.spot || c.spot.key !== BOSS_DESK) {
      goTo(c, spotFor(c, BOSS_DESK)); c.bubble.textContent = bossInSession ? 'en sesión' : 'en su oficina';
    }
  }

  // The boss stays typing at the desk while an interactive session is active.
  let bossInSession = false;
  function setBoss(s: { inSession: boolean; text?: string }) {
    const c = chars[BOSS_ID]; if (!c) return;
    const on = !!(s && s.inSession);
    if (on === bossInSession) return;
    bossInSession = on;
    c.badge.hidden = !on; c.badge.textContent = on ? 'en sesión' : ''; c.badge.className = 'badge session';
    if (!bossOnBreak()) c.bubble.textContent = on ? 'en sesión' : 'en su oficina';
  }
  function setState(id: string, state: CharState, text: string) {
    const c = chars[id]; if (!c || id === BOSS_ID) return;
    c.text = text || ''; c.bubble.textContent = c.text || '…'; c.bubble.className = 'bubble ' + state;
    c.badge.hidden = !BADGE[state]; c.badge.textContent = BADGE[state] || ''; c.badge.className = 'badge ' + state;
    c.el.title = (defs[id] ? defs[id].name : id) + ' — ' + (c.text || state);
    if (c.state === state) return;
    const prev = c.state; c.state = state; c.stateT = 0;
    if (state === 'working' || state === 'waiting') { if (defs[id]?.station && !(c.spot && c.spot.key === 'station')) goTo(c, spotFor(c, 'station')); }
    else if (state === 'success' || state === 'failed') { if (!c.atGoal || (c.spot && c.spot.pose !== 'stand')) { const p = c.parts.root.position; c.path = []; c.atGoal = true; c.spot = { key: 'here', room: roomAt(p.x, p.z), pos: [p.x, p.z], face: c.parts.root.rotation.y, pose: 'stand', anim: 'look' }; } }
    else if (prev !== 'idle') c.wait = 2 + Math.random() * 2;
  }

  function updatePerson(c: Char, dt: number, t: number) {
    const p = c.parts, pos = p.root.position;
    c.stateT += dt; c.walking = false;
    if (c.path.length) {
      const [tx, tz] = c.path[0]; const dx = tx - pos.x, dz = tz - pos.z, d = Math.hypot(dx, dz); const step = (reduced ? 8 : 2.4) * dt;
      if (d <= step) { pos.x = tx; pos.z = tz; c.path.shift(); if (!c.path.length) c.atGoal = true; }
      else { pos.x += (dx / d) * step; pos.z += (dz / d) * step; c.walking = true; p.root.rotation.y = Math.atan2(dx, dz); }
    } else if (c.state === 'idle') {
      c.wait -= dt;
      const lonely = c.atGoal && c.spot && c.spot.pair && !occupied(c.spot.pair, c) && c.stateT > 9;
      const lunchFlip = !!lunch && c.id === lunch.partner && lunchTime() !== !!(c.spot && c.spot.key === lunch.partnerSpot);
      if (c.id === BOSS_ID) bossRhythm(c);
      else if (c.wait <= 0 || lonely || lunchFlip) {
        const next = pickIdle(c); goTo(c, spotFor(c, next));
        c.wait = planner && c.id === planner.id ? 20 + Math.random() * 15 : next === 'home' ? 30 + Math.random() * 30 : 8 + Math.random() * 9; c.stateT = 0;
      }
    }
    const amp = reduced ? 0.25 : 1, ph = t * 9 + c.phase;
    p.body.position.y = 0; p.legL.rotation.x = p.legR.rotation.x = 0; p.armL.rotation.set(0, 0, 0); p.armR.rotation.set(0, 0, 0); p.head.rotation.set(0, 0, 0);
    p.mug.visible = p.paddle.visible = p.pad.visible = false;
    if (p.tablet) p.tablet.visible = false;
    if (c.walking) {
      const s = Math.sin(ph) * 0.6 * amp; p.legL.rotation.x = s; p.legR.rotation.x = -s; p.armL.rotation.x = -s * 0.8; p.armR.rotation.x = s * 0.8; p.body.position.y = Math.abs(Math.sin(ph)) * 0.05 * amp; return;
    }
    if (c.state === 'success') { p.body.position.y = Math.max(0, Math.sin(t * 7)) * 0.35 * (c.stateT < 6 ? 1 : 0.25) * amp; p.armL.rotation.z = 2.6; p.armR.rotation.z = -2.6; return; }
    if (c.state === 'failed') { p.head.rotation.y = Math.sin(t * 10) * 0.35 * (c.stateT < 4 ? 1 : 0.2) * amp; p.armL.rotation.z = 2.4; p.armR.rotation.z = -2.4; p.armL.rotation.x = p.armR.rotation.x = -0.6; return; }
    if (!c.atGoal || !c.spot) return;
    const s = c.spot; p.root.rotation.y = s.face;
    if (s.pose === 'sit') { p.body.position.y = -0.2; p.legL.rotation.x = p.legR.rotation.x = -PI / 2; }
    else if (s.pose === 'stool') { p.body.position.y = 0.06; p.legL.rotation.x = p.legR.rotation.x = -1.25; }
    else if (s.pose === 'sofa') { p.body.position.y = -0.26; p.legL.rotation.x = p.legR.rotation.x = -PI / 2; }
    else if (s.pose === 'bean') { p.body.position.y = -0.4; p.legL.rotation.x = p.legR.rotation.x = -1.35; }
    // A character with a tablet works on it (whatever spot it is in) while it is working or waiting for you.
    const anim = p.tablet && (c.state === 'working' || c.state === 'waiting') ? 'tablet' : s.anim;
    switch (anim) {
      case 'tablet': p.tablet!.visible = true; p.armL.rotation.x = -1.05; p.armR.rotation.x = -1.15 + Math.sin(t * 16) * 0.12 * amp; p.head.rotation.x = 0.3; break;
      case 'type': p.armL.rotation.x = -1.1 + Math.sin(t * 22) * 0.12 * amp; p.armR.rotation.x = -1.1 + Math.sin(t * 22 + 1.7) * 0.12 * amp; p.head.rotation.y = Math.sin(t * 0.8 + c.phase) * 0.15 * amp; break;
      case 'typeSlow': p.armL.rotation.x = p.armR.rotation.x = -1.1 + Math.sin(t * 6) * 0.05 * amp; break;
      case 'write': p.armR.rotation.x = -1.0 + Math.sin(t * 12) * 0.1 * amp; p.armR.rotation.z = Math.sin(t * 3) * 0.15 * amp; p.armL.rotation.x = -1.0; p.head.rotation.x = 0.25; break;
      case 'browse': p.armR.rotation.x = -2.0 + Math.sin(t * 1.5) * 0.3 * amp; p.head.rotation.x = -0.15; p.head.rotation.y = Math.sin(t * 0.9) * 0.3 * amp; break;
      case 'board': p.armR.rotation.x = -2.4; p.armR.rotation.z = Math.sin(t * 4) * 0.35 * amp; break;
      case 'sip': p.mug.visible = true; p.armR.rotation.x = -1.3 - Math.max(0, Math.sin(t * 1.3 + c.phase)) * 0.6 * amp; break;
      case 'chat': p.armL.rotation.x = -0.6 + Math.sin(t * 3) * 0.3 * amp; p.head.rotation.y = Math.sin(t * 1.1) * 0.2 * amp; break;
      case 'paddle': p.paddle.visible = true; p.armR.rotation.x = -0.9 + Math.sin(t * 5 + (s.key === 'pong2' ? PI : 0)) * 0.6 * amp; p.armR.rotation.z = -0.3; break;
      case 'arcade': p.armL.rotation.x = -1.2 + Math.sin(t * 18) * 0.1 * amp; p.armR.rotation.x = -1.2 + Math.sin(t * 13) * 0.15 * amp; break;
      case 'foos': p.armL.rotation.x = p.armR.rotation.x = -1.3; p.armL.rotation.y = Math.sin(t * 9) * 0.5 * amp; p.armR.rotation.y = Math.sin(t * 9 + 1) * 0.5 * amp; break;
      case 'pad': p.pad.visible = true; p.armL.rotation.x = p.armR.rotation.x = -1.0 + Math.sin(t * 14) * 0.06 * amp; break;
      case 'rest': p.head.rotation.x = Math.sin(t * 0.5 + c.phase) * 0.08 * amp; p.armL.rotation.z = 0.3; p.armR.rotation.z = -0.3; break;
      default: p.body.position.y += Math.sin(t * 2 + c.phase) * 0.02 * amp;
    }
  }

  function updateProps(t: number) {
    const screens = ctx.geo.screens;
    for (const c of Object.values(chars)) {
      const extra = defs[c.id]?.screens || [];
      const list = (screens[c.id] || []).concat(...extra.map((k) => screens[k] || []));
      let col = P.screen;
      if (c.state === 'working') col = Math.floor(t * 4 + c.phase) % 2 ? 0x3ff0ff : 0x58e06a;
      else if (c.state === 'success') col = 0x58e06a;
      else if (c.state === 'failed') col = Math.floor(t * 2) % 2 ? 0xff4b4b : 0x5a2a26;
      else if (c.spot && c.spot.key === 'desk' && c.atGoal) col = 0xcfe6ff;
      list.forEach((s) => s.material.color.setHex(col));
    }
    for (const k of ['deco0', 'deco1', 'deco2']) (screens[k] || []).forEach((s, i) => s.material.color.setHex([0x3d4b86, 0x2f5d8a, 0x3a4f7a][Math.floor(t / 3 + i + k.length) % 3]));
    if (!reduced && dyn.leds.length && Math.floor(t * 6) !== dyn.tick) { dyn.tick = Math.floor(t * 6); for (let i = 0; i < 10; i++) dyn.leds[(Math.random() * dyn.leds.length) | 0].material = dyn.ledMats[(Math.random() * 3) | 0]; }
    if (dyn.lamp) dyn.lamp.material.color.setHex(dyn.buildStatus === 'ok' ? 0x58e06a : dyn.buildStatus === 'fail' ? (Math.floor(t * 2) % 2 || reduced ? 0xff4b4b : 0x7a2a2a) : 0x8a90a0);
    if (dyn.arcade) dyn.arcade.material.color.setHex([0x3ff0ff, 0xff4fd8, 0xffd23f][Math.floor(t * 2) % 3]);
    const playing = Object.values(chars).some((o) => o.spot && (o.spot.key === 'tv1' || o.spot.key === 'tv2') && o.atGoal && !o.walking);
    if (dyn.tv) dyn.tv.material.color.setHex(playing ? [0x3d8bfd, 0x58c25a, 0xffd23f][Math.floor(t * 3) % 3] : P.screen);
    const p1 = Object.values(chars).find((o) => o.spot && o.spot.key === 'pong1' && o.atGoal && !o.walking && o.state === 'idle');
    const p2 = Object.values(chars).find((o) => o.spot && o.spot.key === 'pong2' && o.atGoal && !o.walking && o.state === 'idle');
    if (dyn.ball) {
      dyn.ball.visible = !!(p1 && p2);
      if (dyn.ball.visible) { const k = (t * 0.8) % 2, f = k < 1 ? k : 2 - k; dyn.ball.position.set(-13.1 + f * 2.2, 0.82 + Math.abs(Math.sin(f * PI * 2)) * 0.4, -4.5 + Math.sin(t * 1.7) * 0.35); }
    }
  }

  for (const c of manifest.characters) makeChar(c.id);
  makeChar(BOSS_ID);
  return {
    chars, setState, setBoss, updateProps,
    update(dt, t) { for (const c of Object.values(chars)) updatePerson(c, dt, t); },
  };
}
