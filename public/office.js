/* Adrian's Office v4 — bright isometric 3D office (three.js r128, global THREE). Exposes window.Office.
   Floor: x -16..16, z -10..10 (1 unit ≈ 1 m). Corridor along z -1..1, four rooms behind it and four in front.
   Static props are merged per material; walls between the camera and a room are lowered when the view rotates. */
(function () {
  'use strict';
  const PI = Math.PI, N = PI, S = 0, E = PI / 2, Wd = -PI / 2;

  // ------------------------------------------------------------------ palette (bright, warm)
  const P = {
    cream: 0xf6ecd9, creamLo: 0xe6d6bb, white: 0xfafafa, offwhite: 0xeef1f5, oak: 0xdca66c, wood: 0xb97a42, woodLo: 0x8c5a2e,
    slate: 0x4a5268, grey: 0xb5bcc9, greyLo: 0x7d8597, black: 0x33363f, ink: 0x262a36, screen: 0x26324d,
    teal: 0x22b5a5, purple: 0x8a5cd6, yellow: 0xffd23f, orange: 0xff8c42, red: 0xe8505b, blue: 0x3d8bfd, navy: 0x26305a,
    green: 0x58c25a, leaf: 0x46a84a, leafHi: 0x7ed957, leafLo: 0x2f7a37, pot: 0xe07a52, potWhite: 0xf2f2ee, gold: 0xf5c542,
    frame: 0x9fb3c8, glass: 0xbfe6f7, lawn: 0x7cc85a, hedge: 0x3f9a45, sidewalk: 0xd9dce3, asphalt: 0x4b4f5c,
  };
  const ROOMS = {
    games:   { name: 'Sala de juegos', short: 'Juegos',     x0: -16, x1: -8, z0: -10, z1: -1, door: -12 },
    war:     { name: 'War room',       short: 'War room',   x0: -8,  x1: 2,  z0: -10, z1: -1, door: -3 },
    dir:     { name: 'Dirección',      short: 'Dirección',  x0: 2,   x1: 8,  z0: -10, z1: -1, door: 5 },
    kitchen: { name: 'Cocina',         short: 'Cocina',     x0: 8,   x1: 16, z0: -10, z1: -1, door: 12 },
    lab:     { name: 'Laboratorio de QA', short: 'Lab QA',  x0: -16, x1: -9, z0: 1,   z1: 10, door: -12.5 },
    open:    { name: 'Open space',     short: 'Open space', x0: -9,  x1: 4,  z0: 1,   z1: 10, door: -2.5 },
    recep:   { name: 'Recepción',      short: 'Recepción',  x0: 4,   x1: 10, z0: 1,   z1: 10, door: 7 },
    lounge:  { name: 'Zona relax',     short: 'Lounge',     x0: 10,  x1: 16, z0: 1,   z1: 10, door: 13 },
  };
  for (const r of Object.values(ROOMS)) { r.cx = (r.x0 + r.x1) / 2; r.cz = (r.z0 + r.z1) / 2; r.back = r.z0 < 0; }
  const roomAt = (x, z) => {
    if (Math.abs(z) < 1.05) return 'corr';
    for (const [id, r] of Object.entries(ROOMS)) if (x >= r.x0 && x <= r.x1 && z >= r.z0 && z <= r.z1) return id;
    return 'corr';
  };
  const innerPt = (id) => [ROOMS[id].door, ROOMS[id].back ? -2 : 2];
  const corrPt = (id) => [ROOMS[id].door, 0];

  // skill: the stratis-* skill a character runs from the Consola (runnable characters only).
  // does: what the character does, in plain words; ask: what you can ask them for (the panel's Equipo list).
  const ROLES = {
    triage:       { name: 'Nora · Triage', person: 'Nora', title: 'Triage',       role: 'detective',    dot: '#e8505b', skill: 'stratis-triage', does: 'investiga los tickets nuevos', ask: 'Investigar un ticket ahora' },
    autoimpl:     { name: 'Bruno · AutoImpl', person: 'Bruno', title: 'AutoImpl',     role: 'constructor',  dot: '#ff8c42', does: 'programa solo los tickets chicos' },
    investigator: { name: 'Iris · Investigator', person: 'Iris', title: 'Investigator', role: 'investigador', dot: '#22b5a5', does: 'investiga por dentro' },
    reviewer:     { name: 'Rafa · Reviewer', person: 'Rafa', title: 'Reviewer',     role: 'revisor',      dot: '#3d8bfd', does: 'revisa los planes por dentro' },
    specwriter:   { name: 'Sofía · Spec writer', person: 'Sofía', title: 'Spec writer',  role: 'redactor',     dot: '#8a5cd6', skill: 'stratis-spec', does: 'escribe el plan de un ticket', ask: 'Escribir el plan de un ticket' },
    sprint:       { name: 'Paco · Sprint', person: 'Paco', title: 'Sprint',       role: 'planner',      dot: '#14a3c7', skill: 'stratis-sprint', does: 'te ayuda a escoger ticket', ask: 'Escoger mi siguiente ticket' },
    taskwriter:   { name: 'Tere · Task writer', person: 'Tere', title: 'Task writer',  role: 'tickets',      dot: '#ff6fa1', skill: 'stratis-generate-task', does: 'crea tickets en Jira', ask: 'Crear un ticket nuevo en Jira' },
    implementer:  { name: 'Leo · Implementer', person: 'Leo', title: 'Implementer',  role: 'desarrollo',   dot: '#5b6478', skill: 'stratis-spec-impl', does: 'programa un plan aprobado', ask: 'Programar un plan aprobado' },
    ecosystem:    { name: 'Elena · Ecosystem', person: 'Elena', title: 'Ecosystem',    role: 'impacto',      dot: '#2f80ed', skill: 'stratis-ecosystem-impact', does: 've qué sistemas toca un cambio', ask: 'Saber qué sistemas toca un cambio' },
    qamatrix:     { name: 'Quique · QA matrix', person: 'Quique', title: 'QA matrix',    role: 'matrices QA',  dot: '#16a34a', skill: 'stratis-qa-matrix', does: 'diseña las pruebas de QA', ask: 'Diseñar la matriz de pruebas (QA)' },
    qaauto:       { name: 'Ana · QA automator', person: 'Ana', title: 'QA automator', role: 'automatización QA', dot: '#0891b2', skill: 'stratis-qa-automate', does: 'automatiza pruebas de QA', ask: 'Automatizar pruebas de QA' },
    hours:        { name: 'Horacio · Hours', person: 'Horacio', title: 'Hours',        role: 'horas',        dot: '#d97706', skill: 'stratis-log-hours', does: 'registra horas a mano', ask: 'Registrar horas a mano' },
    planner:      { name: 'Karen · Planificadora', person: 'Karen', title: 'Planificadora', role: 'planificación', dot: '#ff9f1c', skill: 'karen', does: 'organiza tu día', ask: 'Preparar una reunión o mi día' },
  };
  const CEO = { name: 'Adrian', dot: '#ffd23f' };

  // Desks in the open space: cluster A (z 3.5) and B (z 7.8) on the left, C/D on the right.
  const DESKS = {
    triage:       { x: -7.75, z: 3.5, via: [[-4.8, 4.6]] },
    autoimpl:     { x: -6.25, z: 3.5, via: [[-4.8, 4.6]] },
    investigator: { x: -7.75, z: 7.8, via: [[-4.8, 4.6], [-4.8, 8.9]] },
    reviewer:     { x: -6.25, z: 7.8, via: [[-4.8, 4.6], [-4.8, 8.9]] },
    specwriter:   { x: 1.25,  z: 3.5, via: [[-0.2, 4.6]] },
    taskwriter:   { x: 2.75,  z: 3.5, via: [[-0.2, 4.6]] },
    implementer:  { x: 1.25,  z: 7.8, via: [[-0.2, 4.6], [-0.2, 8.9]] },
    qamatrix:     { x: 2.75,  z: 7.8, via: [[-0.2, 4.6], [-0.2, 8.9]] },
  };
  const DECO_DESKS = [];
  // Where each skill character sits at its laptop when nothing else is going on (~80% of its idle time).
  const HOME = {
    sprint:   { room: 'war', pos: [-4.5, -6.9], face: S, pose: 'sit', anim: 'type', via: [[0.6, -3.5], [0.6, -7.6], [-4.5, -7.6]] },
    ecosystem: 'station', qaauto: 'station', hours: 'station', planner: 'station',
  };
  const SKILL_CHARS = new Set(['triage', 'specwriter', 'sprint', 'taskwriter', 'implementer', 'ecosystem', 'qamatrix', 'qaauto', 'hours', 'planner']);
  const deskSeat = (d) => [d.x, d.z + 0.9];
  const STATIONS = {
    triage:       { room: 'war', pos: [-3, -4.3], face: N, pose: 'sit', anim: 'type' },
    reviewer:     { room: 'war', pos: [-6.4, -7.5], face: Wd, pose: 'stand', anim: 'board', via: [[-7, -3.5]] },
    autoimpl:     { room: 'lab', pos: [-11.5, 7.6], face: N, pose: 'sit', anim: 'type', via: [[-14.2, 4.5], [-14.2, 7.8]] },
    specwriter:   { room: 'open', pos: deskSeat(DESKS.specwriter), face: N, pose: 'sit', anim: 'write', via: DESKS.specwriter.via },
    investigator: { room: 'open', pos: [-4.5, 8.7], face: S, pose: 'stand', anim: 'browse', via: [[-4.8, 4.6]] },
    sprint:       { room: 'war', pos: [-4.2, -8.6], face: N, pose: 'stand', anim: 'board', via: [[0.6, -3.5], [0.6, -8.6]] },
    ecosystem:    { room: 'war', pos: [-1.5, -6.9], face: S, pose: 'sit', anim: 'type', via: [[0.6, -3.5], [0.6, -7.6], [-1.5, -7.6]] },
    taskwriter:   { room: 'open', pos: deskSeat(DESKS.taskwriter), face: N, pose: 'sit', anim: 'write', via: DESKS.taskwriter.via },
    implementer:  { room: 'open', pos: deskSeat(DESKS.implementer), face: N, pose: 'sit', anim: 'type', via: DESKS.implementer.via },
    qamatrix:     { room: 'lab', pos: [-10.35, 3.5], face: E, pose: 'stand', anim: 'board' },
    qaauto:       { room: 'lab', pos: [-10.4, 7.6], face: N, pose: 'sit', anim: 'type', via: [[-9.8, 4.8], [-9.8, 8.2]] },
    hours:        { room: 'recep', pos: [7.2, 4.8], face: S, pose: 'sit', anim: 'type' },
    // Karen works from an armchair on the east side of Dirección (not at Adrian's desk), facing the room.
    planner:      { room: 'dir', pos: [7.1, -5.4], face: Wd, pose: 'sofa', anim: 'type', via: [[6.6, -3], [6.6, -5.4]] },
  };
  const PET_BED = [3.05, -3.15]; const PET_BED_Y = 0.13; // the dog's bed in Dirección, by the door
  const CEO_DESK = { room: 'dir', pos: [5, -8.55], face: S, pose: 'sit', anim: 'type', via: [[7.3, -5], [7.3, -8.55]] };
  const ACTS = {
    pong1:  { room: 'games', pos: [-13.7, -4.5], face: E, pose: 'stand', anim: 'paddle', pair: 'pong2', via: [[-14, -3.4]] },
    pong2:  { room: 'games', pos: [-10.3, -4.5], face: Wd, pose: 'stand', anim: 'paddle', pair: 'pong1', via: [[-10, -3.4]] },
    arcade: { room: 'games', pos: [-14.5, -6.6], face: Wd, pose: 'stand', anim: 'arcade', via: [[-15.2, -3.6]] },
    tv1:    { room: 'games', pos: [-10.7, -7.7], face: N, pose: 'bean', anim: 'pad', via: [[-10, -3.4], [-9.6, -6.5]] },
    tv2:    { room: 'games', pos: [-9.3, -7.7], face: N, pose: 'bean', anim: 'pad', via: [[-10, -3.4], [-9.6, -6.5]] },
    foos:   { room: 'games', pos: [-14.4, -3.25], face: S, pose: 'stand', anim: 'foos' },
    coffee: { room: 'kitchen', pos: [11.5, -8.7], face: N, pose: 'stand', anim: 'sip', via: [[14.6, -4], [14.6, -8]] },
    water:  { room: 'kitchen', pos: [13.9, -8.7], face: N, pose: 'stand', anim: 'sip', via: [[14.6, -4]] },
    fridge: { room: 'kitchen', pos: [15.2, -8.2], face: N, pose: 'stand', anim: 'look', via: [[14.6, -4]] },
    stool1: { room: 'kitchen', pos: [10, -4.5], face: N, pose: 'stool', anim: 'sip' },
    stool2: { room: 'kitchen', pos: [11.5, -4.5], face: N, pose: 'stool', anim: 'chat' },
    stool3: { room: 'kitchen', pos: [13, -6.6], face: S, pose: 'stool', anim: 'chat', via: [[14.6, -4], [14.6, -6.6]] },
    walk1:  { room: 'open', pos: [-2.5, 6.2], face: S, pose: 'stand', anim: 'look', via: [[-2.5, 4.6]] },
    walk2:  { room: 'lounge', pos: [11.6, 3.2], face: E, pose: 'stand', anim: 'look' },
    walk3:  { room: 'recep', pos: [5.0, 2.6], face: N, pose: 'stand', anim: 'look' },
    sofa1:  { room: 'lounge', pos: [12.5, 8.65], face: N, pose: 'sofa', anim: 'rest', via: [[11.6, 4.5], [11.6, 8.2]] },
    sofa2:  { room: 'lounge', pos: [13.5, 8.65], face: N, pose: 'sofa', anim: 'rest', via: [[14.4, 4.5], [14.4, 8.2]] },
    arm1:   { room: 'lounge', pos: [10.9, 5.5], face: E, pose: 'sofa', anim: 'rest' },
    arm2:   { room: 'lounge', pos: [15.1, 5.5], face: Wd, pose: 'sofa', anim: 'rest' },
    bean1:  { room: 'lounge', pos: [11, 8.8], face: N, pose: 'bean', anim: 'rest', via: [[11.6, 4.5]] },
    bean2:  { room: 'lounge', pos: [15.2, 8.8], face: N, pose: 'bean', anim: 'rest', via: [[14.4, 4.5]] },
  };
  const CEO_ACTS = ['coffee', 'water', 'stool1', 'stool2', 'stool3', 'sofa1', 'sofa2', 'arm1', 'arm2'];

  const reduced = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  // ------------------------------------------------------------------ geometry helpers (transform stack + merge)
  let renderer, scene, camera, container, labelsEl, chipsEl;
  const mats = {};
  const lam = (c) => mats[c] || (mats[c] = new THREE.MeshLambertMaterial({ color: c }));
  const statics = new Map(); // group|color -> geoms
  const groups = {};
  let curGroup = 'main';
  let M = new THREE.Matrix4();
  const stack = [];
  function place(x, z, rot, fn, y) {
    stack.push(M.clone());
    const t = new THREE.Matrix4().makeTranslation(x, y || 0, z).multiply(new THREE.Matrix4().makeRotationY(rot || 0));
    M = M.clone().multiply(t); fn(); M = stack.pop();
  }
  function inGroup(name, fn) { const prev = curGroup; curGroup = name; fn(); curGroup = prev; }
  function addGeo(geo, color) {
    geo.applyMatrix4(M);
    const k = curGroup + '|' + color;
    if (!statics.has(k)) statics.set(k, []);
    statics.get(k).push(geo);
  }
  function box(w, h, d, c, x, y, z) { const g = new THREE.BoxGeometry(w, h, d); g.translate(x, y + h / 2, z); addGeo(g, c); }
  function cyl(rt, rb, h, c, x, y, z, seg) { const g = new THREE.CylinderGeometry(rt, rb, h, seg || 8); g.translate(x, y + h / 2, z); addGeo(g, c); }
  function orb(r, c, x, y, z, det) { const g = new THREE.IcosahedronGeometry(r, det == null ? 0 : det); g.translate(x, y, z); addGeo(g, c); }
  const shadowGeoms = [];
  function shadow(x, z, w, d) { const g = new THREE.PlaneGeometry(w, d); g.rotateX(-PI / 2); g.translate(x, 0.015, z); g.applyMatrix4(M); shadowGeoms.push(g); }
  function mergeGeoms(list) {
    const parts = list.map((g) => (g.index ? g.toNonIndexed() : g));
    let n = 0; parts.forEach((g) => { n += g.attributes.position.count; });
    const pos = new Float32Array(n * 3), nor = new Float32Array(n * 3); let o = 0;
    for (const g of parts) { pos.set(g.attributes.position.array, o); nor.set(g.attributes.normal.array, o); o += g.attributes.position.array.length; }
    const out = new THREE.BufferGeometry();
    out.setAttribute('position', new THREE.BufferAttribute(pos, 3)); out.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
    return out;
  }
  function group(name) { if (!groups[name]) { groups[name] = new THREE.Group(); scene.add(groups[name]); } return groups[name]; }
  function flushStatics() {
    for (const [k, list] of statics) { const [gname, color] = k.split('|'); group(gname).add(new THREE.Mesh(mergeGeoms(list), TOWN_MATS[color] || lam(Number(color)))); }
    statics.clear();
    const sm = new THREE.Mesh(mergeGeoms(shadowGeoms), new THREE.MeshBasicMaterial({ color: 0x3a2850, transparent: true, opacity: 0.14, depthWrite: false }));
    scene.add(sm); shadowGeoms.length = 0;
  }
  // Dynamic mesh placed with the current transform.
  function dmesh(geo, material, x, y, z, rotY, parent) {
    const m = new THREE.Mesh(geo, material); m.position.set(x, y, z); m.rotation.y = rotY || 0; m.updateMatrix(); m.applyMatrix4(M);
    (parent || group(curGroup)).add(m); return m;
  }
  function canvasTex(w, h, draw) {
    const c = document.createElement('canvas'); c.width = w; c.height = h; const g = c.getContext('2d'); draw(g, w, h);
    const t = new THREE.CanvasTexture(c); t.magFilter = THREE.NearestFilter; t.minFilter = THREE.NearestFilter; t.generateMipmaps = false;
    t.userData = { canvas: c, draw }; return t;
  }
  function hexs(n) { return '#' + n.toString(16).padStart(6, '0'); }
  function rng(seed) { return () => { seed |= 0; seed = (seed + 0x6D2B79F5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
  function shadeHex(hex, f) { const c = new THREE.Color(hex); if (f < 0) c.multiplyScalar(1 + f); else c.lerp(new THREE.Color(0xffffff), f); return '#' + c.getHexString(); }

  // Tiny 3×5 pixel font for neon signs and the board.
  const FONT = {
    A: ['.#.', '#.#', '###', '#.#', '#.#'], C: ['.##', '#..', '#..', '#..', '.##'], D: ['##.', '#.#', '#.#', '#.#', '##.'], E: ['###', '#..', '##.', '#..', '###'],
    F: ['###', '#..', '##.', '#..', '#..'], G: ['.##', '#..', '#.#', '#.#', '.##'], I: ['###', '.#.', '.#.', '.#.', '###'], L: ['#..', '#..', '#..', '#..', '###'],
    M: ['#.#', '###', '###', '#.#', '#.#'], N: ['##.', '#.#', '#.#', '#.#', '#.#'], O: ['.#.', '#.#', '#.#', '#.#', '.#.'], P: ['##.', '#.#', '##.', '#..', '#..'],
    B: ['##.', '#.#', '##.', '#.#', '##.'], W: ['#.#', '#.#', '###', '###', '#.#'], Q: ['.#.', '#.#', '#.#', '##.', '.##'], Z: ['###', '..#', '.#.', '#..', '###'], X: ['#.#', '#.#', '.#.', '#.#', '#.#'], K: ['#.#', '#.#', '##.', '#.#', '#.#'], V: ['#.#', '#.#', '#.#', '#.#', '.#.'], Y: ['#.#', '#.#', '.#.', '.#.', '.#.'], U: ['#.#', '#.#', '#.#', '#.#', '###'], H: ['#.#', '#.#', '###', '#.#', '#.#'],
    R: ['##.', '#.#', '##.', '#.#', '#.#'], S: ['.##', '#..', '.#.', '..#', '##.'], T: ['###', '.#.', '.#.', '.#.', '.#.'], '.': ['...', '...', '...', '...', '.#.'],
  };
  function pixText(g, s, x, y, col, k) {
    k = k || 1; let cx = x; g.fillStyle = col;
    for (const raw of s) {
      const ACC = { 'Á': 'A', 'É': 'E', 'Í': 'I', 'Ó': 'O', 'Ú': 'U' };
      const ch = ACC[raw] || raw; const gl = FONT[ch];
      if (gl) gl.forEach((row, r) => { for (let c = 0; c < 3; c++) if (row[c] === '#') g.fillRect(cx + c * k, y + r * k, k, k); });
      if (ACC[raw]) g.fillRect(cx + k, y - 2 * k, 2 * k, k);
      cx += 4 * k;
    }
  }

  // ------------------------------------------------------------------ floors (canvas textures)
  const PX = 8; // texture pixels per world unit
  function floorTex(kind, w, d, seed) {
    return canvasTex(Math.round(w * PX), Math.round(d * PX), (g, W, H) => {
      const rnd = rng(seed || 1); const R = (c, x, y, a, b) => { g.fillStyle = c; g.fillRect(x, y, a, b); };
      if (kind.startsWith('planks')) {
        const base = { planks: '#dca66c', planks2: '#cf9758', planks3: '#e6b47c' }[kind];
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
  function floorPlane(x0, z0, x1, z1, kind, seed) {
    const w = x1 - x0, d = z1 - z0;
    const m = new THREE.Mesh(new THREE.PlaneGeometry(w, d), new THREE.MeshLambertMaterial({ map: floorTex(kind, w, d, seed) }));
    m.rotation.x = -PI / 2; m.position.set((x0 + x1) / 2, 0, (z0 + z1) / 2); scene.add(m);
  }
  function rug(x, z, w, d, a, b, c, rot) {
    const t = canvasTex(Math.round(w * PX), Math.round(d * PX), (g, W, H) => {
      const R = (col, px, py, pw, ph) => { g.fillStyle = col; g.fillRect(px, py, pw, ph); };
      R(shadeHex(a, -0.2), 0, 0, W, H); R(a, 1, 1, W - 2, H - 2); R(b, 3, 3, W - 6, H - 6); R(a, 5, 5, W - 10, H - 10);
      for (let i = 8; i < W - 8; i += 6) { R(c, i, 3, 2, 2); R(c, i, H - 5, 2, 2); }
      for (let i = 9; i < W - 9; i += 8) for (let j = 9; j < H - 9; j += 8) R(b, i, j, 2, 2);
    });
    const m = new THREE.Mesh(new THREE.PlaneGeometry(w, d), new THREE.MeshLambertMaterial({ map: t }));
    m.rotation.x = -PI / 2; m.position.set(0, 0.008, 0); m.rotation.z = rot || 0; m.updateMatrix();
    place(x, z, 0, () => { m.applyMatrix4(M); }); scene.add(m);
  }

  // ------------------------------------------------------------------ props
  function plant(x, z, s, potCol) {
    s = s || 1; place(x, z, 0, () => {
      shadow(0, 0, 0.6 * s, 0.6 * s);
      cyl(0.2 * s, 0.15 * s, 0.32 * s, potCol || P.pot, 0, 0, 0); cyl(0.22 * s, 0.22 * s, 0.05 * s, potCol === P.potWhite ? 0xdcdcd6 : 0xc8643f, 0, 0.32 * s, 0);
      orb(0.28 * s, P.leafLo, 0, 0.55 * s, 0); orb(0.22 * s, P.leaf, -0.12 * s, 0.68 * s, 0.05); orb(0.2 * s, P.leaf, 0.13 * s, 0.72 * s, -0.04); orb(0.14 * s, P.leafHi, 0, 0.86 * s, 0.02);
    });
  }
  function tallPlant(x, z) {
    place(x, z, 0, () => {
      shadow(0, 0, 0.7, 0.7); cyl(0.24, 0.2, 0.5, P.potWhite, 0, 0, 0);
      cyl(0.04, 0.04, 0.9, P.woodLo, 0, 0.5, 0);
      orb(0.3, P.leaf, -0.12, 1.25, 0.05, 0); orb(0.26, P.leafLo, 0.15, 1.45, -0.05, 0); orb(0.22, P.leafHi, 0, 1.68, 0, 0); orb(0.2, P.leaf, 0.2, 1.05, 0.1, 0);
    });
  }
  function chair(x, z, rot, col) { // person sitting faces local +z
    col = col || P.black;
    place(x, z, rot, () => {
      shadow(0, 0, 0.6, 0.6);
      for (let i = 0; i < 5; i++) { const a = i * 2 * PI / 5; box(0.06, 0.04, 0.28, P.greyLo, Math.sin(a) * 0.13, 0.03, Math.cos(a) * 0.13); cyl(0.04, 0.04, 0.05, P.ink, Math.sin(a) * 0.26, 0, Math.cos(a) * 0.26, 6); }
      cyl(0.03, 0.03, 0.34, P.greyLo, 0, 0.06, 0, 6);
      box(0.5, 0.08, 0.48, col, 0, 0.4, 0); box(0.46, 0.5, 0.07, col, 0, 0.5, -0.23); box(0.06, 0.05, 0.3, P.ink, -0.25, 0.6, 0); box(0.06, 0.05, 0.3, P.ink, 0.25, 0.6, 0);
    });
  }
  const dynScreens = {};
  function screenMesh(id, w, h, x, y, z, rot) {
    const m = dmesh(new THREE.PlaneGeometry(w, h), new THREE.MeshBasicMaterial({ color: P.screen }), x, y, z, rot);
    if (id) (dynScreens[id] || (dynScreens[id] = [])).push(m);
    return m;
  }
  function desk(x, z, id, rot) { // sitter at local +z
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
  function sofa(x, z, rot, w, col) { // seated people face local +z
    place(x, z, rot, () => {
      shadow(0, 0, w + 0.2, 1.0);
      box(w, 0.34, 0.8, col, 0, 0.06, 0); box(w, 0.5, 0.2, col, 0, 0.4, -0.32);
      box(0.18, 0.55, 0.8, shadeNum(col, -0.12), -w / 2 + 0.09, 0.06, 0); box(0.18, 0.55, 0.8, shadeNum(col, -0.12), w / 2 - 0.09, 0.06, 0);
      const n = Math.max(1, Math.round((w - 0.4) / 0.7));
      for (let i = 0; i < n; i++) { const cx = -w / 2 + 0.2 + (i + 0.5) * (w - 0.4) / n; box((w - 0.4) / n - 0.04, 0.1, 0.56, shadeNum(col, 0.15), cx, 0.4, 0.06); box((w - 0.4) / n - 0.08, 0.3, 0.1, shadeNum(col, 0.1), cx, 0.5, -0.2); }
      for (const sx of [-w / 2 + 0.1, w / 2 - 0.1]) box(0.06, 0.06, 0.06, P.woodLo, sx, 0, 0.32);
    });
  }
  function armchair(x, z, rot, col) { place(x, z, rot, () => { shadow(0, 0, 0.9, 0.9); box(0.8, 0.34, 0.75, col, 0, 0.06, 0); box(0.8, 0.45, 0.18, shadeNum(col, -0.1), 0, 0.4, -0.3); box(0.14, 0.5, 0.75, shadeNum(col, -0.1), -0.33, 0.06, 0); box(0.14, 0.5, 0.75, shadeNum(col, -0.1), 0.33, 0.06, 0); box(0.52, 0.1, 0.5, shadeNum(col, 0.15), 0, 0.4, 0.05); }); }
  function beanbag(x, z, col) { place(x, z, 0, () => { shadow(0, 0, 0.9, 0.9); orb(0.42, col, 0, 0.3, 0, 1); orb(0.3, shadeNum(col, 0.15), 0, 0.48, -0.08, 1); }); }
  function shadeNum(hex, f) { const c = new THREE.Color(hex); if (f < 0) c.multiplyScalar(1 + f); else c.lerp(new THREE.Color(0xffffff), f); return c.getHex(); }
  function lamp(x, z) { place(x, z, 0, () => { shadow(0, 0, 0.4, 0.4); cyl(0.16, 0.18, 0.04, P.ink, 0, 0, 0); cyl(0.02, 0.02, 1.5, P.greyLo, 0, 0.04, 0, 6); cyl(0.14, 0.24, 0.28, 0xfff1c2, 0, 1.5, 0); }); }
  function wallArt(x, y, z, w, h, rot, seed) {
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
  function neonSign(textStr, color, x, y, z, rot, scale) {
    const k = 2, w = textStr.length * 4 * k + 6, h = 5 * k + 8;
    const tex = canvasTex(w, h, (g) => {
      g.globalAlpha = 0.35; for (const [dx, dy] of [[-1, 0], [1, 0], [0, -1], [0, 1]]) pixText(g, textStr, 3 + dx, 4 + dy, color, k);
      g.globalAlpha = 1; pixText(g, textStr, 3, 4, color, k); pixText(g, textStr, 3, 4, 'rgba(255,255,255,0.45)', k);
    });
    const s = scale || 0.045;
    return dmesh(new THREE.PlaneGeometry(w * s, h * s), new THREE.MeshBasicMaterial({ map: tex, transparent: true }), x, y, z, rot);
  }

  // ================================================================== city (exterior)
  // A complete neighbourhood around the campus. Height rule: no building is taller than CITY_K × its distance to the
  // office footprint, so nothing can hide the office from any rotation; near buildings are low, towers stand far away.
  // Static geometry is merged per material and per 40 m chunk; trees and lamps are instanced.
  const CITY_K = 0.55, FLOOR_H = 2.2, CITY_R = 100;
  const OFFICE_RECT = [-16, -10, 16, 10];
  function distToOffice(x0, z0, x1, z1) {
    const dx = Math.max(OFFICE_RECT[0] - x1, 0, x0 - OFFICE_RECT[2]);
    const dz = Math.max(OFFICE_RECT[1] - z1, 0, z0 - OFFICE_RECT[3]);
    return Math.hypot(dx, dz);
  }
  const maxHeightAt = (x0, z0, x1, z1) => CITY_K * distToOffice(x0, z0, x1, z1);

  function skyMode() { const h = new Date().getHours(); return h >= 7 && h < 17 ? 'day' : (h >= 17 && h < 20) || h === 6 ? 'dusk' : 'night'; }
  const SKY = { day: { bg: 0xcfeaff, fog: 0xd8eefc }, dusk: { bg: 0xffcfa8, fog: 0xf6d2b8 }, night: { bg: 0x232b58, fog: 0x2a3262 } };
  const TOWN_MATS = {
    WL: new THREE.MeshBasicMaterial({ color: 0xcfe9f7 }), WD: new THREE.MeshBasicMaterial({ color: 0x9cc3df }),
    WS: new THREE.MeshBasicMaterial({ color: 0xd6eefb }), LAMP: new THREE.MeshBasicMaterial({ color: 0xf4f1e4 }),
    BULB: new THREE.MeshBasicMaterial({ color: 0x8a8f9a }),
  };

  // ---------------------------------------------------------------- facade styles (canvas textures, day + night)
  const STYLES = [
    { key: 'brick', wall: '#c8694c', win: '#bfe3f5', frame: '#f4efe6', type: 'brick', seed: 1 },
    { key: 'brick2', wall: '#a95a48', win: '#cfe9f7', frame: '#efe6d6', type: 'brick', seed: 2 },
    { key: 'stucco', wall: '#f4e3c4', win: '#bfe3f5', frame: '#ffffff', type: 'plain', seed: 3 },
    { key: 'pastel', wall: '#f3cdd6', win: '#cfe9f7', frame: '#ffffff', type: 'balcony', seed: 4 },
    { key: 'mint', wall: '#cfe8dc', win: '#bfe3f5', frame: '#ffffff', type: 'balcony', seed: 5 },
    { key: 'sand', wall: '#ead9b8', win: '#bfe3f5', frame: '#fffaf0', type: 'plain', seed: 6 },
    { key: 'concrete', wall: '#c9ccd3', win: '#a8cfe6', frame: '#e8eaee', type: 'concrete', seed: 7 },
    { key: 'glass', wall: '#5d8fb8', win: '#9cc9ea', frame: '#3e6a92', type: 'glass', seed: 8 },
    { key: 'glass2', wall: '#4e9e9a', win: '#a6e0dc', frame: '#2f6f6c', type: 'glass', seed: 9 },
  ];
  const LIT_PROB = { day: 0, night: 0.45, late: 0.12 };
  function drawFacade(g, st, variant, mask) {
    const prob = LIT_PROB[variant]; const lrnd = rng(st.seed * 97 + (variant === 'late' ? 13 : 7)); const lit = Array.from({ length: 16 }, () => lrnd() < prob);
    const dark = variant !== 'day';
    if (mask) { g.fillStyle = '#000000'; g.fillRect(0, 0, 64, 64); }
    else {
      g.fillStyle = st.wall; g.fillRect(0, 0, 64, 64);
      if (st.type === 'brick') { g.fillStyle = shadeHex(st.wall, -0.12); for (let y = 0; y < 64; y += 3) { g.fillRect(0, y, 64, 1); for (let x = (y / 3) % 2 ? 0 : 3; x < 64; x += 6) g.fillRect(x, y, 1, 3); } }
      if (st.type === 'concrete') { g.fillStyle = shadeHex(st.wall, -0.08); for (let x = 0; x < 64; x += 16) g.fillRect(x, 0, 1, 64); for (let y = 0; y < 64; y += 16) g.fillRect(0, y, 64, 1); }
    }
    const rnd = rng(st.seed * 31);
    for (let cy = 0; cy < 4; cy++) for (let cx = 0; cx < 4; cx++) {
      const x = cx * 16, y = cy * 16; const on = lit[cy * 4 + cx]; const v = rnd();
      if (mask) { if (on) { g.fillStyle = '#ffd98a'; if (st.type === 'glass') g.fillRect(x, y + 1, 16, 14); else g.fillRect(x + 4, y + 4, 8, 8); } continue; }
      if (st.type === 'glass') {
        g.fillStyle = on ? '#ffd98a' : dark ? '#24305a' : (v < 0.5 ? st.win : shadeHex(st.win, -0.08)); g.fillRect(x, y + 1, 16, 14);
        g.fillStyle = st.frame; g.fillRect(x, y, 16, 1); g.fillRect(x, y, 1, 16);
        if (!dark) { g.fillStyle = 'rgba(255,255,255,0.45)'; g.fillRect(x + 3 + (cy * 3) % 6, y + 3, 2, 8); g.fillRect(x + 6 + (cy * 3) % 6, y + 2, 1, 5); }
      } else {
        g.fillStyle = st.frame; g.fillRect(x + 3, y + 3, 10, 10);
        g.fillStyle = on ? '#ffd98a' : dark ? '#2b3460' : st.win; g.fillRect(x + 4, y + 4, 8, 8);
        if (!dark) { g.fillStyle = '#ffffff'; g.fillRect(x + 5, y + 5, 2, 1); }
        g.fillStyle = shadeHex(st.wall, -0.25); g.fillRect(x + 3, y + 13, 10, 1);
        if (st.type === 'balcony' && cy % 2 === 0) { g.fillStyle = '#3a3f55'; g.fillRect(x + 1, y + 13, 14, 1); for (let k = 1; k < 15; k += 2) g.fillRect(x + k, y + 10, 1, 3); g.fillRect(x + 1, y + 10, 14, 1); }
      }
    }
  }
  const facadeMats = {};
  function facadeMat(st) {
    if (facadeMats[st.key]) return facadeMats[st.key];
    const mk = (variant, mask) => { const t = canvasTex(64, 64, (g) => drawFacade(g, st, variant, mask)); t.wrapS = t.wrapT = THREE.RepeatWrapping; return t; };
    const ud = {}; for (const v of ['day', 'night', 'late']) { ud[v] = mk(v, false); ud[v + 'Mask'] = mk(v, true); }
    const m = new THREE.MeshLambertMaterial({ map: ud.day, emissive: 0xffffff, emissiveMap: ud.dayMask, emissiveIntensity: 0 }); m.userData = ud;
    facadeMats[st.key] = m; return m;
  }

  // ---------------------------------------------------------------- chunked merging
  const chunks = new Map(); // key -> { mat, geos }
  const cityMatByKey = {};
  function cityMat(key) {
    if (cityMatByKey[key]) return cityMatByKey[key];
    if (typeof key === 'number') return (cityMatByKey[key] = lam(key));
    if (TOWN_MATS[key]) return TOWN_MATS[key];
    const st = STYLES.find((s) => s.key === key); return (cityMatByKey[key] = facadeMat(st));
  }
  function cityAdd(key, geo, x, z, owner) {
    const ck = owner || `c${Math.floor((x + 120) / 40)}_${Math.floor((z + 120) / 40)}`;
    const k = ck + '|' + key;
    if (!chunks.has(k)) chunks.set(k, { key, owner: ck, geos: [] });
    chunks.get(k).geos.push(geo);
  }
  function mergeUV(list) {
    const parts = list.map((g) => (g.index ? g.toNonIndexed() : g));
    let n = 0; parts.forEach((g) => { n += g.attributes.position.count; });
    const hasUV = parts.every((g) => g.attributes.uv);
    const pos = new Float32Array(n * 3), nor = new Float32Array(n * 3), uv = hasUV ? new Float32Array(n * 2) : null;
    let o = 0, ou = 0;
    for (const g of parts) { pos.set(g.attributes.position.array, o); nor.set(g.attributes.normal.array, o); o += g.attributes.position.array.length; if (uv) { uv.set(g.attributes.uv.array, ou); ou += g.attributes.uv.array.length; } }
    const out = new THREE.BufferGeometry();
    out.setAttribute('position', new THREE.BufferAttribute(pos, 3)); out.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
    if (uv) out.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
    out.computeBoundingSphere(); return out;
  }
  const ghostables = []; // near buildings with their own group: { g, x0, z0, x1, z1, h, ghost }
  function flushCity() {
    const groupsByOwner = {};
    for (const { key, owner, geos } of chunks.values()) {
      const m = new THREE.Mesh(mergeUV(geos), cityMat(key));
      const parent = owner.startsWith('c') ? scene : (groupsByOwner[owner] = groupsByOwner[owner] || (() => { const gg = new THREE.Group(); scene.add(gg); return gg; })());
      parent.add(m);
    }
    for (const gh of ghostables) gh.g = groupsByOwner[gh.owner] || null;
    chunks.clear();
  }
  // Geometry helpers (world coordinates).
  function gBox(w, h, d, x, y, z, rotY) { const g = new THREE.BoxGeometry(w, h, d); if (rotY) g.rotateY(rotY); g.translate(x, y + h / 2, z); return g; }
  function cbox(w, h, d, color, x, y, z, rotY, owner) { cityAdd(color, gBox(w, h, d, x, y, z, rotY), x, z, owner); }
  function ccyl(r1, r2, h, color, x, y, z, seg, owner) { const g = new THREE.CylinderGeometry(r1, r2, h, seg || 8); g.translate(x, y + h / 2, z); cityAdd(color, g, x, z, owner); }
  function corb(r, color, x, y, z, owner) { const g = new THREE.IcosahedronGeometry(r, 0); g.translate(x, y, z); cityAdd(color, g, x, z, owner); }
  function cquad(x0, z0, x1, z1, y, color, owner) { const g = new THREE.PlaneGeometry(x1 - x0, z1 - z0); g.rotateX(-PI / 2); g.translate((x0 + x1) / 2, y, (z0 + z1) / 2); cityAdd(color, g, (x0 + x1) / 2, (z0 + z1) / 2, owner); }
  // A road-like strip between two points (used for roads, sidewalks, paths, lane marks).
  function strip(ax, az, bx, bz, w, y, h, color) {
    const L = Math.hypot(bx - ax, bz - az); const g = new THREE.BoxGeometry(L, h, w);
    g.rotateY(-Math.atan2(bz - az, bx - ax)); g.translate((ax + bx) / 2, y + h / 2, (az + bz) / 2);
    cityAdd(color, g, (ax + bx) / 2, (az + bz) / 2);
  }
  function facadeGeo(x0, z0, x1, z1, h, st) {
    const cw = 3 * 4, chh = FLOOR_H * 4; const pos = [], nor = [], uv = [];
    const quad = (ax, az, bx, bz, nx, nz) => {
      const L = Math.hypot(bx - ax, bz - az), u1 = L / cw, v1 = h / chh;
      pos.push(ax, 0, az, bx, 0, bz, bx, h, bz, ax, 0, az, bx, h, bz, ax, h, az);
      for (let i = 0; i < 6; i++) nor.push(nx, 0, nz);
      uv.push(0, 0, u1, 0, u1, v1, 0, 0, u1, v1, 0, v1);
    };
    quad(x0, z1, x1, z1, 0, 1); quad(x1, z1, x1, z0, 1, 0); quad(x1, z0, x0, z0, 0, -1); quad(x0, z0, x0, z1, -1, 0);
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    return g;
  }

  // ---------------------------------------------------------------- network
  // Roads: centreline segments with width. Avenue = 4 lanes + median.
  const ROADS = [
    { a: [-CITY_R, 22.5], b: [-35, 22.5], w: 10, kind: 'avenue' }, { a: [-17, 22.5], b: [CITY_R, 22.5], w: 10, kind: 'avenue' },
    { a: [-26, 13.5], b: [-26, -CITY_R], w: 6 }, { a: [-26, 31.5], b: [-26, CITY_R], w: 6 },
    { a: [-32.4, 28.9], b: [-CITY_R, 28.9 + (CITY_R - 32.4)], w: 6, kind: 'diag' },
    { a: [-CITY_R, -18], b: [CITY_R, -18], w: 6 }, { a: [38, 17.5], b: [38, -21], w: 6 },
    { a: [16, -43], b: [-CITY_R, -43], w: 6 }, { a: [12, 27.5], b: [12, CITY_R], w: 6 },
    { a: [60, -CITY_R], b: [60, CITY_R], w: 6 }, { a: [-60, -CITY_R], b: [-60, CITY_R], w: 6 },
    { a: [-CITY_R, 55], b: [CITY_R, 55], w: 6 }, { a: [-CITY_R, -70], b: [CITY_R, -70], w: 6 },
    { a: [78, -18], b: [78, 22.5], w: 3, kind: 'alley' }, { a: [36, 55], b: [36, CITY_R], w: 3, kind: 'alley' }, { a: [-43, -43], b: [-43, -70], w: 3, kind: 'alley' },
    { a: [88, -70], b: [88, -CITY_R], w: 3, kind: 'alley' },
  ];
  const CURVE = []; for (let i = 0; i <= 12; i++) { const a = -PI / 2 + (i / 12) * (PI / 2); CURVE.push([16 + 22 * Math.cos(a), -21 + 22 * Math.sin(a)]); }
  for (let i = 0; i < CURVE.length - 1; i++) ROADS.push({ a: CURVE[i], b: CURVE[i + 1], w: 6, kind: 'curve' });
  const RING = { x: -26, z: 22.5, r0: 4.5, r1: 9 };
  function segDist(px, pz, a, b) {
    const vx = b[0] - a[0], vz = b[1] - a[1]; const t = Math.max(0, Math.min(1, ((px - a[0]) * vx + (pz - a[1]) * vz) / (vx * vx + vz * vz)));
    return Math.hypot(px - (a[0] + vx * t), pz - (a[1] + vz * t));
  }
  // Reserved areas (no generic lots): campus block, park, plaza, gas station + market, parking, roundabout.
  const RESERVED = [
    [-29, -15, 41, 17.5], [41, -15, 57, 17.5], [-24, -41, 13, -21], [-16, 29.5, 9, 52.5], [15, 29.5, 57, 52.5], [63, 29.5, 85, 52.5],
  ];
  function lotFree(x0, z0, x1, z1) {
    for (const r of RESERVED) if (x0 < r[2] && x1 > r[0] && z0 < r[3] && z1 > r[1]) return false;
    const pts = []; for (let i = 0; i <= 2; i++) for (let j = 0; j <= 2; j++) pts.push([x0 + (x1 - x0) * i / 2, z0 + (z1 - z0) * j / 2]);
    for (const [px, pz] of pts) {
      if (Math.hypot(px - RING.x, pz - RING.z) < RING.r1 + 4) return false;
      for (const r of ROADS) if (segDist(px, pz, r.a, r.b) < r.w / 2 + 2.6) return false;
    }
    return true;
  }
  const onRoad = (px, pz, margin) => ROADS.some((r) => segDist(px, pz, r.a, r.b) < r.w / 2 + (margin || 0)) || Math.hypot(px - RING.x, pz - RING.z) < RING.r1 + (margin || 0);

  // ---------------------------------------------------------------- instanced props
  const treeList = [], lampList = [];
  function addTree(x, z, s) {
    const d = distToOffice(x - 1, z - 1, x + 1, z + 1);
    const sMax = (CITY_K * d) / 2.6; s = Math.min(s || 1, sMax); if (s < 0.35) return;
    treeList.push([x, z, s]);
  }
  function addLamp(x, z) { const d = distToOffice(x, z, x, z); if (CITY_K * d < 2.6) return; lampList.push([x, z]); }
  function buildInstanced() {
    const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), sc = new THREE.Vector3(), ps = new THREE.Vector3();
    const inst = (geo, mat, list, fn) => { const im = new THREE.InstancedMesh(geo, mat, list.length); list.forEach((it, i) => { fn(it, ps, sc); m4.compose(ps, q, sc); im.setMatrixAt(i, m4); }); im.frustumCulled = false; scene.add(im); return im; };
    const trunk = new THREE.CylinderGeometry(0.1, 0.14, 1.0, 6); trunk.translate(0, 0.5, 0);
    const crown = new THREE.IcosahedronGeometry(0.85, 1); const crown2 = new THREE.IcosahedronGeometry(0.55, 1);
    inst(trunk, lam(P.woodLo), treeList, ([x, z, s], p, k) => { p.set(x, 0, z); k.set(s, s, s); });
    inst(crown, lam(P.leafLo), treeList, ([x, z, s], p, k) => { p.set(x, 1.55 * s, z); k.set(s, s * 0.95, s); });
    inst(crown2, lam(P.leaf), treeList, ([x, z, s], p, k) => { p.set(x - 0.15 * s, 2.0 * s, z + 0.12 * s); k.set(s, s, s); });
    const pole = new THREE.CylinderGeometry(0.05, 0.07, 2.5, 6); pole.translate(0, 1.25, 0);
    const head = new THREE.BoxGeometry(0.28, 0.14, 0.28);
    inst(pole, lam(P.ink), lampList, ([x, z], p, k) => { p.set(x, 0, z); k.set(1, 1, 1); });
    inst(head, TOWN_MATS.LAMP, lampList, ([x, z], p, k) => { p.set(x, 2.5, z); k.set(1, 1, 1); });
    const glowGeo = new THREE.PlaneGeometry(4.2, 4.2); glowGeo.rotateX(-PI / 2);
    const gm = glowMat(0); gm.userData.max = 0.55; inst(glowGeo, gm, lampList, ([x, z], p, k) => { p.set(x, 0.09, z); k.set(1, 1, 1); });
  }

  // ---------------------------------------------------------------- buildings
  const SIGN_WORDS = ['CAFÉ', 'PANADERÍA', 'LIBRERÍA', 'TIENDA', 'FLORERÍA', 'BAR', 'MODA', 'ÓPTICA', 'ESTUDIO'];
  const signTex = {};
  function signMesh(word, x, y, z, rotY, bg, owner) {
    const t = signTex[word + bg] || (signTex[word + bg] = canvasTex(word.length * 4 + 3, 9, (g) => { g.fillStyle = bg; g.fillRect(0, 0, 200, 9); pixText(g, word, 2, 3, '#ffffff', 1); }));
    const m = new THREE.Mesh(new THREE.PlaneGeometry(word.length * 0.26 + 0.2, 0.32), new THREE.MeshBasicMaterial({ map: t }));
    m.position.set(x, y, z); m.rotation.y = rotY; scene.add(m); if (owner) ownerExtras.push([owner, m]);
  }
  const ownerExtras = [];
  // Facing: which side has the street (for doors, awnings, signs). side: 'N' (z0), 'S' (z1), 'W' (x0), 'E' (x1).
  function frontPoint(x0, z0, x1, z1, side, off) {
    if (side === 'N') return [(x0 + x1) / 2, z0 - off, PI]; if (side === 'S') return [(x0 + x1) / 2, z1 + off, 0];
    if (side === 'W') return [x0 - off, (z0 + z1) / 2, -PI / 2]; return [x1 + off, (z0 + z1) / 2, PI / 2];
  }
  function cityBuilding(x0, z0, x1, z1, floors, st, opts) {
    opts = opts || {};
    const maxH = maxHeightAt(x0, z0, x1, z1);
    floors = Math.min(floors, Math.floor((maxH - 0.3) / FLOOR_H)); if (floors < 1) return false;
    const h = floors * FLOOR_H; const cx = (x0 + x1) / 2, cz = (z0 + z1) / 2;
    const owner = opts.owner || null;
    cityAdd(st.key, facadeGeo(x0, z0, x1, z1, h, st), cx, cz, owner);
    const wall = new THREE.Color(st.wall).getHex();
    cbox(x1 - x0 + 0.16, 0.25, z1 - z0 + 0.16, shadeNum(wall, -0.25), cx, h, cz, 0, owner);
    cquad(x0 + 0.08, z0 + 0.08, x1 - 0.08, z1 - 0.08, h + 0.2, st.type === 'glass' ? 0x9aa6b8 : 0xc2c6cf, owner);
    cbox(x1 - x0 + 0.04, 0.35, z1 - z0 + 0.04, shadeNum(wall, -0.18), cx, 0, cz, 0, owner);
    // Rooftop details where the height rule allows.
    const rnd = opts.rnd || Math.random;
    if (h + 1.3 < maxH && x1 - x0 > 4 && z1 - z0 > 4) {
      const r = rnd();
      if (r < 0.3) { ccyl(0.6, 0.6, 0.9, 0x8c6a4a, cx - 1, h + 0.55, cz - 1, 8, owner); for (const [ax, az] of [[-0.4, -0.4], [0.4, -0.4], [-0.4, 0.4], [0.4, 0.4]]) cbox(0.08, 0.35, 0.08, P.ink, cx - 1 + ax, h + 0.2, cz - 1 + az, 0, owner); }
      else if (r < 0.55) { cbox(Math.min(3, x1 - x0 - 1.5), 0.25, Math.min(3, z1 - z0 - 1.5), 0x5fae4e, cx, h + 0.2, cz, 0, owner); corb(0.4, P.leaf, cx - 0.6, h + 0.6, cz, owner); corb(0.35, P.leafHi, cx + 0.7, h + 0.55, cz + 0.4, owner); }
      if (rnd() < 0.6) { cbox(0.8, 0.5, 0.6, 0xe1e4ea, cx + 1.2, h + 0.2, cz + 1, 0, owner); cbox(0.5, 0.05, 0.5, P.greyLo, cx + 1.2, h + 0.7, cz + 1, 0, owner); }
      if (rnd() < 0.25 && h > 12) cbox(0.06, 1.2, 0.06, P.ink, cx - 1.4, h + 0.2, cz + 1.2, 0, owner);
    }
    // Ground-floor shop: awning + sign + lit glass on the street side.
    if (opts.shop) {
      const side = opts.shop; const along = side === 'N' || side === 'S'; const len = (along ? x1 - x0 : z1 - z0) - 1.2;
      const [fx, fz, ry] = frontPoint(x0, z0, x1, z1, side, 0.03);
      const gl = new THREE.PlaneGeometry(len - 0.6, 1.0); gl.rotateY(ry); gl.translate(fx, 0.85, fz); cityAdd('WS', gl, fx, fz, owner);
      const [ax, az] = frontPoint(x0, z0, x1, z1, side, 0.45);
      const n = Math.max(4, Math.round(len / 0.55));
      for (let k = 0; k < n; k++) {
        const t = -len / 2 + (k + 0.5) * (len / n); const px = along ? ax + t : ax, pz = along ? az : az + t;
        cbox(along ? len / n : 0.85, 0.07, along ? 0.85 : len / n, k % 2 ? opts.awn[0] : opts.awn[1], px, 1.55, pz, 0, owner);
      }
      const [sx, sz] = frontPoint(x0, z0, x1, z1, side, 0.06);
      signMesh(opts.sign, sx, 1.95, sz, ry, '#26305a', owner);
    }
    if (opts.ghost) ghostables.push({ owner, x0, z0, x1, z1, h, ghost: false, g: null });
    if (!owner) roofs.push({ x0, z0, x1, z1, h: h + 0.25 });
    return true;
  }
  function cityHouse(x0, z0, x1, z1, rnd) {
    const maxH = maxHeightAt(x0, z0, x1, z1); if (maxH < 4.2) return;
    const cx = (x0 + x1) / 2, cz = (z0 + z1) / 2; const w = Math.min(6, x1 - x0 - 2), d = Math.min(5, z1 - z0 - 3);
    cquad(x0 + 0.3, z0 + 0.3, x1 - 0.3, z1 - 0.3, 0.02, 0x8fd06a);
    const st = STYLES[[2, 3, 4, 5][Math.floor(rnd() * 4)]];
    const hx0 = cx - w / 2, hz0 = cz - d / 2 - 0.5;
    cityAdd(st.key, facadeGeo(hx0, hz0, hx0 + w, hz0 + d, FLOOR_H, st), cx, cz);
    // Gable roof (prism along x).
    const roof = [0xd1495b, 0x8c5a3b, 0x3d6f9e, 0x5b6478][Math.floor(rnd() * 4)];
    const rh = 1.5, y = FLOOR_H; const ax = hx0 - 0.3, bx = hx0 + w + 0.3, az = hz0 - 0.3, bz = hz0 + d + 0.3, mz = (az + bz) / 2;
    const pos = [ax, y, bz, bx, y, bz, bx, y + rh, mz, ax, y, bz, bx, y + rh, mz, ax, y + rh, mz,
      bx, y, az, ax, y, az, ax, y + rh, mz, bx, y, az, ax, y + rh, mz, bx, y + rh, mz,
      ax, y, az, ax, y, bz, ax, y + rh, mz, bx, y, bz, bx, y, az, bx, y + rh, mz];
    const gg = new THREE.BufferGeometry(); gg.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); gg.computeVertexNormals();
    cityAdd(roof, gg, cx, cz);
    cbox(0.25, 1.0, 0.25, 0x8c5a3b, bx - 1, y + 0.6, mz - 0.6);
    cbox(0.8, 1.4, 0.06, 0x8c5a3b, cx, 0, hz0 + d + 0.02);
    // Fence + yard tree.
    for (const [fx0, fz0, fx1, fz1] of [[x0 + 0.3, z1 - 0.3, x1 - 0.3, z1 - 0.3], [x0 + 0.3, z0 + 0.3, x0 + 0.3, z1 - 0.3], [x1 - 0.3, z0 + 0.3, x1 - 0.3, z1 - 0.3]]) strip(fx0, fz0, fx1, fz1, 0.06, 0, 0.5, 0xffffff);
    addTree(x1 - 1.3, z1 - 1.4, 0.7);
  }

  // ---------------------------------------------------------------- build the city
  const lights = []; // { heads:{red,amber,green}, grp }
  let fountainSpray = null;
  function trafficPole(x, z, rotY, grp) {
    ccyl(0.05, 0.06, 2.4, P.ink, x, 0, z, 6); cbox(0.26, 0.72, 0.2, P.ink, x, 1.95, z, rotY);
    const heads = {};
    [['red', 0xff4b4b, 2.55], ['amber', 0xffc23f, 2.33], ['green', 0x58e06a, 2.11]].forEach(([k, c, y]) => {
      const m = new THREE.Mesh(new THREE.BoxGeometry(0.13, 0.13, 0.04), new THREE.MeshBasicMaterial({ color: c }));
      m.position.set(x + Math.sin(rotY) * 0.11, y, z + Math.cos(rotY) * 0.11); m.rotation.y = rotY; scene.add(m); heads[k] = m;
    });
    lights.push({ heads, grp });
  }
  function crosswalk(x, z, alongX, width) {
    // Bars parallel to the traffic, spread across the road width.
    for (let o = -width / 2 + 0.4; o <= width / 2 - 0.3; o += 0.6) {
      if (alongX) cbox(1.8, 0.02, 0.32, 0xffffff, x, 0.06, z + o); else cbox(0.32, 0.02, 1.8, 0xffffff, x + o, 0.06, z);
    }
  }
  function arrow(x, z, dir) { // dir: +1 east, -1 west
    cbox(0.9, 0.02, 0.14, 0xffffff, x - dir * 0.3, 0.06, z); const g = new THREE.ConeGeometry(0.32, 0.5, 3); g.rotateZ(-dir * PI / 2); g.scale(1, 0.05, 1); g.translate(x + dir * 0.3, 0.07, z); cityAdd(0xffffff, g, x, z);
  }
  function parkedCar(x, z, rotY, color) {
    const s = Math.sin(rotY), c = Math.cos(rotY);
    cbox(1.0, 0.45, 2.0, color, x, 0.18, z, rotY); cbox(0.86, 0.36, 1.0, shadeNum(color, 0.25), x - s * 0.1, 0.63, z - c * 0.1, rotY);
    cbox(0.88, 0.26, 0.9, 0xcfe9f7, x - s * 0.1, 0.66, z - c * 0.1, rotY);
    for (const [a, b] of [[-0.5, 0.65], [0.5, 0.65], [-0.5, -0.65], [0.5, -0.65]]) ccyl(0.18, 0.18, 0.12, 0x22252e, x + a * c + b * s, 0.0, z - a * s + b * c, 8);
  }
  function benchAt(x, z, rotY) { cbox(1.3, 0.06, 0.4, P.wood, x, 0.4, z, rotY); cbox(1.3, 0.3, 0.06, P.wood, x - Math.sin(rotY) * 0.18, 0.5, z - Math.cos(rotY) * 0.18, rotY); cbox(0.08, 0.4, 0.4, P.ink, x, 0, z, rotY); }

  function buildCity() {
    scene.fog = new THREE.Fog(SKY.day.fog, 110, 185);
    // Ground: city paving, campus lawn.
    const base = new THREE.Mesh(new THREE.PlaneGeometry(480, 480), lam(0xd9d4c7)); base.rotation.x = -PI / 2; base.position.y = -0.05; scene.add(base);
    cquad(-21, -13, 17, 15.5, -0.03, 0x8fd06a);
    // Roads: sidewalk strip (wider, lower) + asphalt (higher, wins at intersections).
    for (const r of ROADS) { const sw = r.kind === 'alley' ? 1 : 2; strip(r.a[0], r.a[1], r.b[0], r.b[1], r.w + sw * 2, -0.02, 0.05, P.sidewalk); }
    for (const r of ROADS) strip(r.a[0], r.a[1], r.b[0], r.b[1], r.w, 0.0, 0.05, r.kind === 'alley' ? 0x8b8f9a : P.asphalt);
    // Roundabout: sidewalk ring, asphalt ring, island with fountain.
    const ringG = (r0, r1, y, color) => { const g = new THREE.RingGeometry(r0, r1, 48); g.rotateX(-PI / 2); g.translate(RING.x, y, RING.z); cityAdd(color, g, RING.x, RING.z); };
    ringG(RING.r1, RING.r1 + 2, 0.04, P.sidewalk); ringG(RING.r0, RING.r1, 0.055, P.asphalt); ringG(RING.r0 - 0.3, RING.r0, 0.08, 0xe1e4ea);
    const isl = new THREE.CircleGeometry(RING.r0 - 0.3, 32); isl.rotateX(-PI / 2); isl.translate(RING.x, 0.09, RING.z); cityAdd(0x8fd06a, isl, RING.x, RING.z);
    ccyl(2.2, 2.4, 0.5, 0xd8dbe2, RING.x, 0, RING.z, 24); const wat = new THREE.CircleGeometry(2.0, 24); wat.rotateX(-PI / 2); wat.translate(RING.x, 0.52, RING.z); cityAdd(0x8fd3f0, wat, RING.x, RING.z);
    ccyl(0.3, 0.4, 1.2, 0xd8dbe2, RING.x, 0.5, RING.z, 10); ccyl(0.7, 0.5, 0.2, 0xd8dbe2, RING.x, 1.7, RING.z, 12);
    fountainSpray = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.35, 1.2, 8, 1, true), new THREE.MeshBasicMaterial({ color: 0xd8f3ff, transparent: true, opacity: 0.7 }));
    fountainSpray.position.set(RING.x, 2.4, RING.z); scene.add(fountainSpray);
    for (let i = 0; i < 8; i++) corb(0.3, i % 2 ? 0xff6fa1 : P.yellow, RING.x + Math.cos(i * PI / 4) * 3.5, 0.3, RING.z + Math.sin(i * PI / 4) * 3.5);
    // Avenue median with trees, lane marks and arrows.
    for (const [x0, x1] of [[-CITY_R, -35], [-17, CITY_R]]) {
      cbox(x1 - x0, 0.18, 1.6, 0xe1e4ea, (x0 + x1) / 2, 0.05, 22.5); cbox(x1 - x0, 0.2, 1.3, 0x7cc85a, (x0 + x1) / 2, 0.06, 22.5);
      for (let x = x0 + 3; x < x1 - 2; x += 6) if (![-8, 12, 38, 60].some((c) => Math.abs(x - c) < 4)) addTree(x, 22.5, 0.8);
      for (let x = x0 + 1; x < x1 - 1; x += 3) if (![-8, 12, 38, 60].some((c) => Math.abs(x - c) < 4)) { cbox(1.4, 0.02, 0.12, 0xffffff, x, 0.06, 19.7); cbox(1.4, 0.02, 0.12, 0xffffff, x, 0.06, 25.3); }
    }
    for (const r of ROADS) {
      if (r.kind === 'avenue' || r.kind === 'alley') continue;
      const L = Math.hypot(r.b[0] - r.a[0], r.b[1] - r.a[1]); const ux = (r.b[0] - r.a[0]) / L, uz = (r.b[1] - r.a[1]) / L;
      for (let s = 2; s < L - 2; s += 3) { const px = r.a[0] + ux * s, pz = r.a[1] + uz * s; if (ROADS.some((o) => o !== r && o.kind !== 'curve' && segDist(px, pz, o.a, o.b) < o.w / 2 + 0.5) || Math.hypot(px - RING.x, pz - RING.z) < RING.r1 + 1) continue; strip(px - ux * 0.7, pz - uz * 0.7, px + ux * 0.7, pz + uz * 0.7, 0.12, 0.06, 0.02, 0xf1e7c4); }
    }
    for (const x of [6, 30, 52]) { arrow(x, 26.25, 1); arrow(x, 24.35, 1); }
    for (const x of [18, 44, -14]) { arrow(x, 18.75, -1); arrow(x, 20.65, -1); }
    // Crosswalks and traffic lights (group A: east-west traffic; group B: north-south traffic).
    for (const x of [-8, 12, 60]) { crosswalk(x, 22.5, true, 10); trafficPole(x + 1.4, 16.9, PI / 2, 'A'); trafficPole(x - 1.4, 28.1, -PI / 2, 'A'); }
    crosswalk(38, 15.9, false, 6); trafficPole(36.4, 15.2, PI, 'B');
    crosswalk(60, 51.9, false, 6); trafficPole(58.4, 51.2, PI, 'B'); crosswalk(14.6, 55, true, 6); trafficPole(14.6, 52.4, PI / 2, 'A');
    crosswalk(-26, -12.6, false, 6); crosswalk(38, -14.6, false, 6); crosswalk(-26, 33.4, false, 6);
    // Sidewalk furniture: lamps and street trees along every road (never on a road).
    for (const r of ROADS) {
      if (r.kind === 'alley') continue;
      const L = Math.hypot(r.b[0] - r.a[0], r.b[1] - r.a[1]); const ux = (r.b[0] - r.a[0]) / L, uz = (r.b[1] - r.a[1]) / L; const off = r.w / 2 + 1.3;
      for (let s = 4; s < L; s += 11) for (const side of [-1, 1]) {
        const px = r.a[0] + ux * s - uz * off * side, pz = r.a[1] + uz * s + ux * off * side;
        if (onRoad(px, pz, 0.6)) continue;
        if ((Math.round(s / 11) + (side > 0 ? 1 : 0)) % 2) addLamp(px, pz); else if (r.kind !== 'curve') addTree(px, pz, 0.75);
      }
    }
    buildCampus(); buildPark(); buildPlaza(); buildServices(); buildPlaces();
    // Generic lots across the whole map.
    const rnd = rng(2024); const cafeRnd = rng(4242);
    for (let gx = -CITY_R; gx < CITY_R; gx += 11) for (let gz = -CITY_R; gz < CITY_R; gz += 11) {
      const x0 = gx + 0.8 + rnd() * 0.8, x1 = gx + 10.2 - rnd() * 0.8, z0 = gz + 0.8 + rnd() * 0.8, z1 = gz + 10.2 - rnd() * 0.8;
      if (!lotFree(x0, z0, x1, z1)) { if (lotFree(x0 + 2, z0 + 2, x1 - 2, z1 - 2)) addTree((x0 + x1) / 2, (z0 + z1) / 2, 0.9); continue; }
      const cx = (x0 + x1) / 2, cz = (z0 + z1) / 2; const d = distToOffice(x0, z0, x1, z1);
      if ((cx > 15 && cz > 58) || (cx < -63 && cz > 58) || (cx > 62 && cz < -72)) { cityHouse(x0, z0, x1, z1, rnd); continue; }
      let st, floors;
      if (d > 42 && rnd() < 0.45) { st = STYLES[7 + Math.floor(rnd() * 2)]; floors = 7 + Math.floor(rnd() * 8); }
      else if (d > 24) { st = STYLES[Math.floor(rnd() * 7)]; floors = 3 + Math.floor(rnd() * 4); }
      else { st = STYLES[[2, 3, 4, 5, 0][Math.floor(rnd() * 5)]]; floors = 1 + Math.floor(rnd() * 2); }
      // Shops along the avenue.
      let shop = null;
      if (z0 > 29 && z0 < 33) shop = 'N'; else if (z1 > 12 && z1 < 16 && cx > 42) shop = 'S';
      let sign = SIGN_WORDS[Math.floor(rnd() * SIGN_WORDS.length)];
      if (shop && cafeRnd() < 0.3) sign = 'CAFÉ';
      const ok = cityBuilding(x0, z0, x1, z1, floors, st, { rnd, shop, sign, awn: [[0xe8505b, 0xffffff], [P.yellow, 0xffffff], [P.teal, 0xffffff], [0x2f9a5a, 0xffffff], [0xff6fa1, 0xffffff]][Math.floor(rnd() * 5)] });
      if (!ok) { cquad(x0, z0, x1, z1, 0.01, 0x8fd06a); addTree(cx, cz, 1); }
      // Café, bar or bakery on the avenue: a small terrace on the sidewalk side, with its customers (buildCityLife).
      else if (shop && (sign === 'CAFÉ' || sign === 'BAR' || sign === 'PANADERÍA')) {
        const tz = shop === 'N' ? z0 - 0.8 : z1 + 0.8; const w = x1 - x0;
        const xs = w > 7 ? [x0 + w * 0.3, x0 + w * 0.7] : [(x0 + x1) / 2];
        SEATS.street.push(...terrace(x0, tz - 0.5, x1, tz + 0.5, xs.map((x) => [x, tz]), { noDeck: true, noLights: true, parasol: [0xe8505b, P.yellow, P.teal, 0x8c5a3b][Math.floor(cafeRnd() * 4)] }));
      }
    }
    buildInstanced();
    flushCity();
    for (const [owner, m] of ownerExtras) { const gh = ghostables.find((x) => x.owner === owner); if (gh && gh.g) { scene.remove(m); gh.g.add(m); } }
    buildActors();
  }

  function buildCampus() {
    // Entrance path, hedges and flower beds in front of the office.
    cquad(6.1, 10, 7.9, 15.5, 0.0, 0xe8d7b8); cquad(6.4, 10.1, 7.6, 10.7, 0.01, 0xa5432f);
    for (const [a, b] of [[-16.4, 5.8], [8.2, 16.4]]) { cbox(b - a, 0.5, 0.45, P.hedge, (a + b) / 2, 0, 10.75); for (let x = a + 0.3; x < b; x += 0.7) corb(0.12, [0xff6fa1, P.yellow, 0xffffff, P.orange][Math.floor((x + 20) * 3) % 4], x, 0.55, 10.7); }
    for (let x = -14; x <= 14; x += 4) addTree(x, -12.4, 1);
    for (const z of [-6, 0, 6, 12.5]) { addTree(-18.2, z, 1); addTree(17.8, z, 1); }
    for (const x of [-12, -3, 13]) addTree(x, 13.6, 1);
    // West: open parking lot with parked cars.
    cquad(-21, -12.5, -18.5, 12.5, 0.01, 0x9aa0ad);
    for (let z = -11.5; z <= 11.5; z += 2.6) { cbox(2.4, 0.02, 0.08, 0xffffff, -19.75, 0.02, z - 1.3); if (Math.sin(z * 3.1) > -0.3) parkedCar(-19.75, z, PI / 2, [0xe8505b, 0x3d8bfd, 0xf4f4f0, P.yellow, 0x58c25a, 0x33363f][Math.abs(Math.round(z * 7)) % 6]); }
    // East: pedestrian passage, then the neighbours sharing the block.
    cquad(16.6, -13, 20.4, 15.5, 0.0, 0xe4dccb); for (let z = -12; z < 15; z += 1.2) cbox(3.8, 0.012, 0.06, 0xcfc4ad, 18.5, 0.005, z);
    for (const z of [-8, 2, 10]) { cbox(1.2, 0.4, 0.5, 0xb97a42, 19.6, 0, z); corb(0.3, P.leaf, 19.6, 0.55, z); benchAt(17.4, z + 1.6, PI / 2); }
    const cw = STYLES.find((s) => s.key === 'concrete'), ph = STYLES.find((s) => s.key === 'mint'), ht = STYLES.find((s) => s.key === 'sand');
    cityBuilding(21, -13.5, 32.5, -2, 1, cw, { owner: 'n_cowork', ghost: true, shop: 'W', sign: 'COWORKING', awn: [P.purple, 0xffffff] });
    cbox(9, 0.25, 9, 0x5fae4e, 26.7, 2.4, -7.7, 0, 'n_cowork');
    cityBuilding(21, 0, 26.5, 14, 1, ph, { owner: 'n_pharma', ghost: true, shop: 'W', sign: 'FARMACIA', awn: [0x2f9a5a, 0xffffff] });
    cbox(0.5, 0.15, 0.06, 0x58e06a, 20.9, 2.1, 7, PI / 2, 'n_pharma'); cbox(0.15, 0.5, 0.06, 0x58e06a, 20.9, 1.93, 7, PI / 2, 'n_pharma');
    cityBuilding(27.5, 0, 33, 14, 3, ht, { owner: 'n_hotel', ghost: true, shop: 'S', sign: 'HOTEL', awn: [0x26305a, 0xf2c542] });
    // Bus stop on the avenue in front of the office.
    cbox(2.4, 0.08, 1.0, 0x26305a, 2, 2.2, 16.3); cbox(0.07, 2.2, 0.07, P.slate, 0.9, 0, 15.9); cbox(0.07, 2.2, 0.07, P.slate, 3.1, 0, 15.9); cbox(2.2, 1.4, 0.04, P.glass, 2, 0.5, 15.85);
    benchAt(2, 16.1, 0); cbox(0.5, 0.5, 0.05, P.teal, 3.6, 1.9, 16.7);
  }
  function buildPark() {
    cquad(-24, -41, 13, -21, 0.0, 0x86cc5e);
    const rnd = rng(55);
    for (let i = 0; i < 40; i++) cquad(-23 + rnd() * 34, -40 + rnd() * 17, -23 + rnd() * 34 + 1.5, -40 + rnd() * 17 + 1, 0.005, rnd() < 0.5 ? 0x7cc157 : 0x97d86c);
    const path = [[-24, -24], [-14, -26], [-6, -31], [2, -29], [8, -24], [13, -22]]; const path2 = [[-6, -31], [-8, -37], [-2, -41]];
    for (const p of [path, path2]) for (let i = 0; i < p.length - 1; i++) strip(p[i][0], p[i][1], p[i + 1][0], p[i + 1][1], 1.8, 0, 0.02, 0xe8d7b8);
    // Pond with a rim.
    const rim = new THREE.CircleGeometry(1, 28); rim.scale(6.2, 1, 3.6); rim.rotateX(-PI / 2); rim.translate(-13, 0.025, -34); cityAdd(0xd8dbe2, rim, -13, -34);
    const pond = new THREE.CircleGeometry(1, 28); pond.scale(5.6, 1, 3.1); pond.rotateX(-PI / 2); pond.translate(-13, 0.04, -34); cityAdd(0x7fc8ec, pond, -13, -34);
    cbox(2.6, 0.12, 0.9, P.wood, -8.6, 0.1, -34);
    // Playground.
    cquad(2, -39, 10, -33, 0.02, 0xf1dca4);
    cbox(0.6, 1.6, 0.6, P.red, 4, 0, -36); cbox(0.6, 0.08, 2.4, P.yellow, 4, 1.0, -34.6, 0); cbox(0.6, 0.6, 0.6, P.red, 4, 1.6, -36);
    cbox(3, 0.1, 0.1, P.blue, 7.5, 1.8, -37); for (const sx of [6.1, 8.9]) { cbox(0.08, 1.8, 0.08, P.blue, sx, 0, -37.6); cbox(0.08, 1.8, 0.08, P.blue, sx, 0, -36.4); }
    cbox(0.5, 0.05, 0.3, P.orange, 7, 0.55, -37); cbox(0.5, 0.05, 0.3, P.orange, 8, 0.55, -37); cbox(0.02, 1.2, 0.02, P.ink, 7, 0.6, -37); cbox(0.02, 1.2, 0.02, P.ink, 8, 0.6, -37);
    ccyl(1.0, 1.0, 0.15, P.teal, 3.6, 0, -39 + 1.6, 16);
    for (const [x, z, r] of [[-20, -25, 0], [-10, -27.5, 0], [0, -27, PI], [10, -26, 0], [-4, -38, PI / 2]]) benchAt(x, z, r);
    for (let i = 0; i < 26; i++) { const x = -23 + rnd() * 35, z = -40 + rnd() * 18; if (Math.hypot((x + 13) / 6.5, (z + 34) / 4) > 1.1 && !(x > 1.5 && x < 10.5 && z > -39.5 && z < -32.5)) addTree(x, z, 0.8 + rnd() * 0.5); }
  }
  function buildPlaza() {
    const pav = canvasTex(16, 16, (g) => { g.fillStyle = '#e9dfc9'; g.fillRect(0, 0, 16, 16); g.fillStyle = '#d8c9aa'; for (let i = 0; i < 16; i += 4) { g.fillRect(i, 0, 1, 16); g.fillRect(0, i, 16, 1); } g.fillStyle = '#c97a52'; g.fillRect(6, 6, 4, 4); });
    pav.wrapS = pav.wrapT = THREE.RepeatWrapping; pav.repeat.set(12, 11);
    const pm = new THREE.Mesh(new THREE.PlaneGeometry(25, 23), new THREE.MeshLambertMaterial({ map: pav })); pm.rotation.x = -PI / 2; pm.position.set(-3.5, 0.02, 41); scene.add(pm);
    for (const [x, z] of [[-6, 33], [8, 33], [-13, 50], [8, 51.5]]) { cbox(1.6, 0.5, 1.6, 0xb97a42, x, 0, z); addTree(x, z, 1); }
    // Kiosk + sculpture + benches.
    cbox(2.2, 1.8, 1.6, 0x26305a, -9, 0, 44); cbox(2.6, 0.12, 2.0, P.red, -9, 1.8, 44); cbox(1.6, 0.6, 0.05, 0xd6eefb, -9, 0.8, 44.82);
    ccyl(0.7, 0.9, 0.6, 0xd8dbe2, 0, 0, 41, 10); corb(0.8, P.teal, 0, 1.4, 41); corb(0.4, P.yellow, 0.4, 2.2, 41.2);
    for (const [x, z, r] of [[-4, 36, 0], [4, 36, 0]]) benchAt(x, z, r);
  }
  function buildServices() {
    // Market.
    cityBuilding(16, 31, 34, 48, 2, STYLES.find((s) => s.key === 'stucco'), { shop: 'N', sign: 'MERCADO', awn: [0x2f9a5a, 0xf2c542] });
    // Gas station: canopy, pumps, shop, price sign.
    cquad(38, 31, 56, 50, 0.01, 0xa4a9b4);
    for (const [x, z] of [[41, 35], [53, 35], [41, 43], [53, 43]]) cbox(0.3, 3.0, 0.3, 0xf4f4f0, x, 0, z);
    cbox(14, 0.4, 10, 0xe8505b, 47, 3.0, 39); cbox(14.2, 0.12, 10.2, 0xffffff, 47, 2.9, 39);
    for (const [x, z] of [[44, 37], [50, 37], [44, 41], [50, 41]]) { cbox(0.6, 1.3, 0.5, 0xf4f4f0, x, 0, z); cbox(0.5, 0.3, 0.05, 0x26305a, x, 0.9, z + 0.26); }
    cityBuilding(42, 46, 52, 50, 1, STYLES.find((s) => s.key === 'sand'), { shop: 'N', sign: 'TIENDA', awn: [0xe8505b, 0xffffff] });
    cbox(0.2, 3.5, 0.2, P.ink, 55, 0, 31.8); cbox(1.4, 1.2, 0.2, 0xe8505b, 55, 3.5, 31.8);
    signMesh('GASOLINERA', 47, 3.2, 33.98, 0, '#e8505b');
    // Open parking lot with parked cars.
    cquad(63, 30, 85, 52, 0.01, 0xa4a9b4);
    const rnd = rng(7);
    for (let x = 64.5; x < 84; x += 2.4) for (const z of [33, 39, 44, 50]) { cbox(0.08, 0.02, 2.4, 0xffffff, x - 1.2, 0.02, z); if (rnd() < 0.7) parkedCar(x, z, 0, [0xe8505b, 0x3d8bfd, 0xf4f4f0, P.yellow, 0x58c25a, 0x33363f, 0x8a5cd6][Math.floor(rnd() * 7)]); }
  }

  // ---------------------------------------------------------------- occlusion safety net: ghost near buildings
  const ghostMat = new Map();
  function ghostOf(m) { if (!ghostMat.has(m)) { const g = m.clone(); g.transparent = true; g.opacity = 0.25; g.depthWrite = false; ghostMat.set(m, g); } return ghostMat.get(m); }
  function cityOcclusion(cx, cz, gx, gz) {
    // A raised point hides the ground behind it, away from the camera, by h / tan(elevation) ≈ 1.52·h.
    // Sweep the footprint that way and test it against the office rectangle (with a small margin).
    const covers = (b, ax, az) => {
      const reach = b.h * 1.52; const [ox0, oz0, ox1, oz1] = OFFICE_RECT;
      for (let i = 1; i <= 10; i++) {
        const t = (i / 10) * reach, sx = -ax * t, sz = -az * t;
        if (b.x0 + sx < ox1 + 0.3 && b.x1 + sx > ox0 - 0.3 && b.z0 + sz < oz1 + 0.3 && b.z1 + sz > oz0 - 0.3) return true;
      }
      return false;
    };
    for (const b of ghostables) {
      if (!b.g) continue;
      const ghost = covers(b, cx, cz) || covers(b, gx, gz);
      if (ghost === b.ghost) continue; b.ghost = ghost;
      b.g.traverse((o) => { if (o.isMesh) { if (ghost) { o.userData.solid = o.material; o.material = ghostOf(o.material); } else if (o.userData.solid) o.material = o.userData.solid; } });
    }
  }

  // ---------------------------------------------------------------- street life
  const actors = [];
  const geoCache = {};
  const gbox = (w, h, d) => { const k = w + '|' + h + '|' + d; return geoCache[k] || (geoCache[k] = new THREE.BoxGeometry(w, h, d)); };
  function part(parent, w, h, d, color, x, y, z) { const m = new THREE.Mesh(gbox(w, h, d), lam(color)); m.position.set(x, y, z); parent.add(m); return m; }
  function pivotPart(parent, w, h, d, color, x, y, z) { const p = new THREE.Group(); p.position.set(x, y, z); parent.add(p); const m = new THREE.Mesh(gbox(w, h, d), lam(color)); m.position.y = -h / 2; p.add(m); return p; }
  function makeWalker(o) {
    const g = new THREE.Group(); scene.add(g);
    const body = new THREE.Group(); g.add(body);
    const legL = pivotPart(body, 0.18, 0.62, 0.2, o.legs, -0.11, 0.62, 0), legR = pivotPart(body, 0.18, 0.62, 0.2, o.legs, 0.11, 0.62, 0);
    part(body, 0.48, 0.58, 0.3, o.shirt, 0, 0.9, 0);
    const armL = pivotPart(body, 0.13, 0.52, 0.15, o.shirt, -0.31, 1.17, 0), armR = pivotPart(body, 0.13, 0.52, 0.15, o.shirt, 0.31, 1.17, 0);
    part(body, 0.4, 0.38, 0.38, o.skin, 0, 1.4, 0); part(body, 0.42, 0.12, 0.4, o.hair, 0, 1.6, 0); part(body, 0.42, 0.22, 0.08, o.hair, 0, 1.48, -0.17);
    if (o.longHair) part(body, 0.42, 0.34, 0.1, o.hair, 0, 1.3, -0.2);
    if (o.cap) { part(body, 0.44, 0.1, 0.42, o.cap, 0, 1.66, 0); part(body, 0.3, 0.04, 0.18, o.cap, 0, 1.62, 0.26); }
    if (o.bag) part(armR, 0.24, 0.26, 0.1, o.bag, 0, -0.6, 0.06);
    if (o.phone) part(armL, 0.08, 0.14, 0.03, 0x22252e, 0, -0.5, 0.12);
    if (o.umbrella) { const u = new THREE.Group(); u.position.set(0, -0.48, 0.05); armR.add(u); part(u, 0.03, 0.9, 0.03, 0x33363f, 0, 0.45, 0); const top = new THREE.Mesh(new THREE.ConeGeometry(0.55, 0.28, 8), lam(o.umbrella)); top.position.y = 0.95; u.add(top); }
    g.scale.setScalar(0.85);
    return { g, body, legL, legR, armL, armR };
  }
  function makeDog(o) {
    const g = new THREE.Group(); scene.add(g); const s = o.size;
    part(g, 0.26 * s, 0.22 * s, 0.55 * s, o.color, 0, 0.34 * s, 0);
    const head = new THREE.Group(); head.position.set(0, 0.48 * s, 0.32 * s); g.add(head);
    part(head, 0.22 * s, 0.2 * s, 0.22 * s, o.color, 0, 0, 0); part(head, 0.12 * s, 0.1 * s, 0.12 * s, shadeNum(o.color, -0.2), 0, -0.04 * s, 0.14 * s);
    part(head, 0.05 * s, 0.1 * s, 0.05 * s, shadeNum(o.color, -0.3), -0.08 * s, 0.12 * s, -0.02); part(head, 0.05 * s, 0.1 * s, 0.05 * s, shadeNum(o.color, -0.3), 0.08 * s, 0.12 * s, -0.02);
    part(head, 0.02, 0.02, 0.02, 0x15161d, 0, -0.03 * s, 0.21 * s);
    const legs = [[-0.09, 0.2], [0.09, 0.2], [-0.09, -0.2], [0.09, -0.2]].map(([x, z]) => pivotPart(g, 0.07 * s, 0.24 * s, 0.07 * s, shadeNum(o.color, -0.1), x * s, 0.24 * s, z * s));
    const tail = pivotPart(g, 0.05 * s, 0.2 * s, 0.05 * s, o.color, 0, 0.46 * s, -0.28 * s); tail.rotation.x = -0.6;
    part(g, 0.27 * s, 0.04, 0.05, o.collar || P.red, 0, 0.44 * s, 0.26 * s);
    return { g, legs, tail, head, s };
  }
  function makeCar(color, bus) {
    const g = new THREE.Group(); scene.add(g);
    const L = bus ? 4.6 : 2.0, Wd2 = bus ? 1.3 : 1.05, Hh = bus ? 1.5 : 0.5;
    part(g, Wd2, Hh, L, color, 0, 0.25 + Hh / 2, 0);
    if (bus) { part(g, Wd2 + 0.02, 0.38, L - 0.6, 0xcfe9f7, 0, 1.15, 0.05); part(g, Wd2 + 0.04, 0.12, L, P.yellow, 0, 0.55, 0); }
    else { part(g, Wd2 - 0.12, 0.38, L * 0.52, shadeNum(color, 0.25), 0, 0.94, -0.1); part(g, Wd2 - 0.1, 0.3, L * 0.48, 0xcfe9f7, 0, 0.93, -0.1); }
    const wheels = [];
    for (const [x, z] of [[-1, 1], [1, 1], [-1, -1], [1, -1]]) { const w = new THREE.Mesh(new THREE.CylinderGeometry(0.2, 0.2, 0.14, 10), lam(0x22252e)); w.rotation.z = PI / 2; w.position.set(x * (Wd2 / 2), 0.2, z * (L / 2 - 0.4)); g.add(w); wheels.push(w); }
    const hl = new THREE.MeshBasicMaterial({ color: 0xfff6d0 }), tl = new THREE.MeshBasicMaterial({ color: 0xff4b4b });
    for (const x of [-0.32, 0.32]) { const a = new THREE.Mesh(gbox(0.18, 0.1, 0.03), hl); a.position.set(x * (Wd2 / 1.05), 0.5, L / 2 + 0.01); g.add(a); const b = new THREE.Mesh(gbox(0.18, 0.1, 0.03), tl); b.position.set(x * (Wd2 / 1.05), 0.5, -L / 2 - 0.01); g.add(b); }
    return { g, wheels, L };
  }
  function makeBike(o) {
    const w = makeWalker(o); const g = new THREE.Group(); scene.add(g); scene.remove(w.g); g.add(w.g); w.g.position.y = 0.32;
    const wheels = [];
    for (const z of [-0.5, 0.5]) { const wh = new THREE.Mesh(new THREE.TorusGeometry(0.3, 0.04, 4, 12), lam(0x22252e)); wh.rotation.y = PI / 2; wh.position.set(0, 0.3, z); g.add(wh); wheels.push(wh); }
    part(g, 0.05, 0.05, 1.0, P.red, 0, 0.55, 0); part(g, 0.05, 0.4, 0.05, P.red, 0, 0.5, -0.15); part(g, 0.4, 0.04, 0.05, P.ink, 0, 0.85, 0.42);
    return { g, wheels, rider: w, L: 1.2 };
  }

  // Vehicle routes (right-hand traffic, lane centrelines). Points may carry a light stop: [x, z, 'A'|'B'].
  const arc = (cx, cz, r, a0, a1, n) => Array.from({ length: n + 1 }, (_, i) => { const a = a0 + (a1 - a0) * i / n; return [cx + r * Math.cos(a), cz + r * Math.sin(a)]; });
  const R1 = [[-24.5, -16.5], [36.5, -16.5], [36.5, 15.2, 'B'], [36.5, 18.75], [14.5, 18.75, 'A'], [-5.8, 18.75, 'A'], [-17.6, 18.75], ...arc(RING.x, RING.z, 6.75, -0.55, -1.35, 4), [-24.5, 15.9]];
  const R2 = [...arc(RING.x, RING.z, 6.75, 0.55, 0.55, 0), [-10.2, 26.25, 'A'], [9.8, 26.25, 'A'], [55.8, 26.25, 'A'], [58.5, 26.25], [58.5, 51, 'B'], [58.5, 53.5], [14.6, 53.5, 'A'], [-54.9, 53.5], [-31.3, 29.9], ...arc(RING.x, RING.z, 6.75, 2.19, 0.55, 6)];
  const R4 = [[-24.5, -19.5], [-24.5, -41.5], [16, -41.5], ...arc(16, -21, 20.5, -PI / 2, 0, 8), [36.5, -19.5]];
  // Pedestrian routes (sidewalks). Points with 'cross' wait for the walk signal of that group.
  const P1 = [[-22, -14], [34, -14], [34, 16.5], [-22, 16.5]];
  const P2 = [[-16, 28.6], [56, 28.6]];
  const P3 = [[-23, -24.2], [-14, -26.2], [-6, -31], [2, -29], [8, -24.2], [12.5, -22.2], [2, -29], [-6, -31], [-8, -37], [-2, -40.5], [-8, -37], [-6, -31], [-14, -26.2]];
  const P4 = [[13, 16.5], [13, 17.3, 'cross', 'B'], [13, 27.7], [13, 28.6], [-8, 28.6], [-8, 27.7, 'cross', 'B'], [-8, 17.3], [-8, 16.5]];
  const P5 = [[-22, -22.2], [12, -22.2]];
  const P6 = [[42, -16], [42, 16.3]];
  const P7 = [[-12, 32], [5, 32], [5, 49], [-12, 49]];
  const P8 = [[-30.2, -14], [-30.2, 12]];
  const P9 = [[64, -16], [64, 16.3]];
  const LOOKS2 = [
    { skin: 0xf2c39a, hair: 0x3b2a1e, shirt: 0xe8505b, legs: 0x2b2f3d }, { skin: 0xc98d62, hair: 0x1f1f27, shirt: 0x3d8bfd, legs: 0x3a3f55, bag: 0xb97a42 },
    { skin: 0xe8b48c, hair: 0xd0892f, shirt: 0xffd23f, legs: 0x26305a, longHair: true, phone: true }, { skin: 0x8d5a3b, hair: 0x15161d, shirt: 0x22b5a5, legs: 0x2b2f3d, cap: 0xff8c42 },
    { skin: 0xf2c39a, hair: 0x7a4520, shirt: 0x8a5cd6, legs: 0x3a3f55, umbrella: 0xff6fa1 }, { skin: 0xc98d62, hair: 0x2a2a33, shirt: 0xf4f4f0, legs: 0x2f4c7a, bag: 0x26305a },
    { skin: 0xe8b48c, hair: 0x5a3a1e, shirt: 0xff8c42, legs: 0x2b2f3d, longHair: true }, { skin: 0xf2c39a, hair: 0xb5651d, shirt: 0x58c25a, legs: 0x3a3f55, phone: true },
    { skin: 0x8d5a3b, hair: 0x15161d, shirt: 0x26305a, legs: 0x26305a, umbrella: 0xffd23f }, { skin: 0xe8b48c, hair: 0x1f1f27, shirt: 0xff6fa1, legs: 0x2b2f3d, longHair: true, bag: 0xffffff },
    { skin: 0xc98d62, hair: 0x3b2a1e, shirt: 0x14a3c7, legs: 0x2b2f3d, cap: 0xe8505b }, { skin: 0xf2c39a, hair: 0x6a2c4a, shirt: 0xd7ff4a, legs: 0x26305a },
  ];
  const signal = { A: 'go', B: 'stop' };
  function addWalker(look, route, o) {
    const w = makeWalker(look); const i = o.start || 0;
    const a = { kind: 'walker', w, route, i: (i + 1) % route.length, x: route[i][0], z: route[i][1], speed: (o.speed || 1.25), jog: !!o.jog, pingpong: !!o.pingpong, dir: 1, wait: 0, face: null, shops: !!o.shops, phase: Math.random() * 6 };
    w.g.position.set(a.x, 0, a.z); actors.push(a); return a;
  }
  function addVehicle(route, start, mk, o) {
    const v = { kind: 'vehicle', route, i: (start + 1) % route.length, x: route[start][0], z: route[start][1], speed: 0, max: o.max || 4.6, obj: mk, L: mk.L, bus: !!o.bus, bike: !!o.bike, hold: 0, waited: -1, ry: 0 };
    const nx = route[v.i]; v.ry = Math.atan2(nx[0] - v.x, nx[1] - v.z); actors.push(v); return v;
  }
  function buildActors() {
    const few = reduced; const L = LOOKS2;
    const plan = [
      [L[0], P1, { start: 0 }], [L[1], P1, { start: 2, speed: 1.1 }], [L[3], P1, { start: 1, speed: 3.0, jog: true }],
      [L[2], P2, { pingpong: true, shops: true }], [L[4], P2, { pingpong: true, shops: true, start: 1 }],
      [L[5], P3, { start: 3 }], [L[10], P3, { start: 7, speed: 3.1, jog: true }], [L[7], P4, { start: 0 }], [L[9], P4, { start: 4 }],
      [L[6], P6, { pingpong: true }], [L[11], P7, { start: 2, speed: 1.0 }], [L[0], P8, { pingpong: true, start: 1 }], [L[2], P9, { pingpong: true }],
    ];
    (few ? plan.slice(0, 6) : plan).forEach(([look, route, o]) => addWalker(look, route, o));
    const dogs = [[L[8], P1, { start: 3, speed: 1.0 }, { size: 1.0, color: 0xc98d4a }], [L[11], P3, { start: 9, speed: 1.0 }, { size: 0.7, color: 0xf4f4f0 }], [L[1], P5, { pingpong: true, speed: 1.0 }, { size: 1.3, color: 0x3a2a20 }]];
    (few ? dogs.slice(0, 1) : dogs).forEach(([look, route, o, d]) => {
      const owner = addWalker(look, route, o); const dog = makeDog(d);
      const leash = new THREE.Line(new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(), new THREE.Vector3()]), new THREE.LineBasicMaterial({ color: 0x33363f }));
      scene.add(leash); dog.g.position.set(owner.x - 0.6, 0, owner.z); actors.push({ kind: 'dog', dog, owner, leash });
    });
    const cars = [[R1, 0, 0xe8505b], [R1, 4, 0x3d8bfd], [R2, 3, 0xffd23f], [R2, 9, 0xf4f4f0], [R2, 1, 0x58c25a], [R4, 1, 0x8a5cd6], [R4, 6, 0xff8c42]];
    (few ? cars.slice(0, 3) : cars).forEach(([r, s, c]) => addVehicle(r, s, makeCar(c, false), {}));
    if (!few) { addVehicle(R1, 2, makeCar(0x22b5a5, true), { bus: true, max: 3.6 }); addVehicle(R2, 6, makeBike({ skin: 0xf2c39a, hair: 0x22232b, shirt: 0x22b5a5, legs: 0x2b2f3d, cap: 0xffd23f }), { bike: true, max: 3.2 }); }
    buildLifeExtras(); buildCityLife(); assignBasePhases();
  }
  function animWalker(w, t, moving, jog, phase) {
    const sp = jog ? 13 : 8, amp = (jog ? 0.9 : 0.55) * (reduced ? 0.4 : 1);
    const s = moving ? Math.sin(t * sp + phase) * amp : 0;
    w.legL.rotation.x = s; w.legR.rotation.x = -s; w.armL.rotation.x = -s * (jog ? 1.2 : 0.8); w.armR.rotation.x = s * (jog ? 1.2 : 0.8);
    if (jog && moving) { w.armL.rotation.x -= 0.6; w.armR.rotation.x -= 0.6; }
    w.body.position.y = moving ? Math.abs(Math.sin(t * sp + phase)) * (jog ? 0.09 : 0.04) : 0;
  }
  const SHOP_STOPS = [-8, 2, 20, 30, 46];
  function updateCity(dt, t) {
    applyTime(dt);
    // Signals: A (east-west) 0-9 s green, 9-10 amber; B (north-south) 10.5-19 green, 19-20 amber.
    const cyc = t % 20;
    signal.A = cyc < 9 ? 'go' : cyc < 10 ? 'amber' : 'stop';
    signal.B = cyc >= 10.5 && cyc < 19 ? 'go' : cyc >= 19 ? 'amber' : 'stop';
    for (const l of lights) { const s = signal[l.grp]; l.heads.red.material.color.setHex(s === 'stop' ? 0xff4b4b : 0x4a2020); l.heads.amber.material.color.setHex(s === 'amber' ? 0xffc23f : 0x4a3a10); l.heads.green.material.color.setHex(s === 'go' ? 0x58e06a : 0x1d3a22); }
    if (fountainSpray && !reduced) { fountainSpray.scale.y = 0.85 + Math.sin(t * 6) * 0.15; fountainSpray.rotation.y = t; }
    const slow = reduced ? 0.6 : 1;
    for (const a of actors) {
      if (a.off) continue;
      if (a.kind !== 'walker' && a.kind !== 'dog' && a.kind !== 'vehicle') { updateExtra(a, dt, t); continue; }
      if (a.kind === 'walker') {
        let moving = false;
        if (a.wait > 0) { a.wait -= dt; if (a.face != null) a.w.g.rotation.y = a.face; }
        else {
          const tg = a.route[a.i];
          const waitSignal = tg[2] === 'cross' && signal[tg[3]] !== 'go';
          const dx = tg[0] - a.x, dz = tg[1] - a.z, d = Math.hypot(dx, dz), st = a.speed * slow * dt;
          if (d <= st) {
            a.x = tg[0]; a.z = tg[1];
            if (!waitSignal) {
              if (a.pingpong) { if (a.i === a.route.length - 1 || a.i === 0) a.dir = a.i === 0 ? 1 : -1; a.i += a.dir; } else a.i = (a.i + 1) % a.route.length;
            }
          } else {
            a.x += dx / d * st; a.z += dz / d * st; moving = true; a.w.g.rotation.y = Math.atan2(dx, dz);
            if (a.shops && !a.jog && Math.random() < dt * 0.1) { if (SHOP_STOPS.some((sx) => Math.abs(sx - a.x) < 0.5)) { a.wait = 2 + Math.random() * 3; a.face = 0; } }
          }
        }
        a.w.g.position.set(a.x, 0.05, a.z); animWalker(a.w, t, moving, a.jog, a.phase); styleWalker(a, t, moving);
      } else if (a.kind === 'dog') {
        const o = a.owner, dg = a.dog, ry = o.w.g.rotation.y;
        const tx = o.x - Math.sin(ry) * 0.9 + Math.cos(ry) * 0.45, tz = o.z - Math.cos(ry) * 0.9 - Math.sin(ry) * 0.45;
        const p = dg.g.position, dx = tx - p.x, dz = tz - p.z, d = Math.hypot(dx, dz); const moving = d > 0.08;
        if (moving) { const st = Math.min(d, (o.speed * 1.4 + d) * slow * dt); p.x += dx / d * st; p.z += dz / d * st; dg.g.rotation.y = Math.atan2(dx, dz); }
        const tr = moving ? Math.sin(t * 16) * 0.6 * (reduced ? 0.4 : 1) : 0;
        dg.legs[0].rotation.x = tr; dg.legs[3].rotation.x = tr; dg.legs[1].rotation.x = -tr; dg.legs[2].rotation.x = -tr;
        dg.tail.rotation.z = Math.sin(t * (reduced ? 4 : 14)) * 0.6; dg.head.rotation.y = moving ? 0 : Math.sin(t * 1.3) * 0.3;
        p.y = 0.05 + (moving ? Math.abs(Math.sin(t * 16)) * 0.03 : 0);
        const hx = o.x + Math.cos(ry) * 0.27 + Math.sin(ry) * 0.1, hz = o.z - Math.sin(ry) * 0.27 + Math.cos(ry) * 0.1;
        const pos = a.leash.geometry.attributes.position;
        pos.setXYZ(0, hx, 0.55, hz); pos.setXYZ(1, p.x + Math.sin(dg.g.rotation.y) * 0.26 * dg.s, 0.45 * dg.s, p.z + Math.cos(dg.g.rotation.y) * 0.26 * dg.s); pos.needsUpdate = true;
      } else {
        const tg = a.route[a.i]; const dx = tg[0] - a.x, dz = tg[1] - a.z, d = Math.hypot(dx, dz);
        const hx = Math.sin(a.ry), hz = Math.cos(a.ry);
        let target = a.max * slow;
        if (tg[2] && signal[tg[2]] !== 'go') target = Math.min(target, Math.max(0, (d - 0.2) * 1.6));
        for (const b of actors) {
          if (b === a || b.kind !== 'vehicle' || b.off) continue;
          const rx = b.x - a.x, rz = b.z - a.z; const ahead = rx * hx + rz * hz, lat = Math.abs(rx * hz - rz * hx);
          if (ahead > 0 && lat < 1.1) { const gap = ahead - (a.L + b.L) / 2; if (gap < 3) target = Math.min(target, Math.max(0, (gap - 0.6) * 1.5)); }
        }
        if (a.bus) { const nearStop = Math.hypot(a.x - 2, a.z - 18.75) < 0.4; if (nearStop && a.waited < t - 20) { a.hold = 4; a.waited = t; } if (a.hold > 0) { a.hold -= dt; target = 0; } }
        a.speed += (target - a.speed) * Math.min(1, dt * (target < a.speed ? 5 : 1.4));
        const st = a.speed * dt;
        if (d <= Math.max(st, 0.05)) { if (!(tg[2] && signal[tg[2]] !== 'go' && d < 0.3)) { a.x = tg[0]; a.z = tg[1]; a.i = (a.i + 1) % a.route.length; } }
        else { a.x += dx / d * st; a.z += dz / d * st; }
        const want = Math.atan2(dx, dz); let diff = want - a.ry; while (diff > PI) diff -= 2 * PI; while (diff < -PI) diff += 2 * PI;
        if (d > 0.05) a.ry += diff * Math.min(1, dt * 7);
        a.obj.g.position.set(a.x, 0.05, a.z); a.obj.g.rotation.y = a.ry;
        a.obj.wheels.forEach((w) => { w.rotation.x += a.speed * dt / 0.2; });
        if (a.bike) { const ped = a.speed > 0.2 ? Math.sin(t * 9) * 0.8 : 0; a.obj.rider.legL.rotation.x = -1.2 + ped; a.obj.rider.legR.rotation.x = -1.2 - ped; a.obj.rider.armL.rotation.x = a.obj.rider.armR.rotation.x = -1.1; }
      }
    }
  }

  // ================================================================== time of day
  // Real local clock (or a per-tab override from the time menu) drives sky, fog, sun, windows, lamps and street life.
  const TIME_KEY = 'officeSimTime';
  let timeOverride = null;
  try { const v = sessionStorage.getItem(TIME_KEY); if (v !== null && v !== '' && !isNaN(Number(v))) timeOverride = Number(v); } catch { /* storage blocked */ }
  let simMin = null;              // smoothed minutes since midnight
  let lastPhase = null, nightK = 0;
  const realMinutes = () => { const d = new Date(); return d.getHours() * 60 + d.getMinutes() + d.getSeconds() / 60; };
  const targetMinutes = () => (timeOverride != null ? timeOverride : realMinutes());
  function lifePhase(m) {
    if (m < 330) return 'madrugada'; if (m < 480) return 'amanecer'; if (m < 720) return 'manana';
    if (m < 1050) return 'tarde'; if (m < 1170) return 'atardecer'; return 'noche';
  }
  const PHASE_ES = { madrugada: 'madrugada', amanecer: 'amanecer', manana: 'mañana', tarde: 'tarde', atardecer: 'atardecer', noche: 'noche' };
  // minute, sky, fog, sun colour, sun intensity, hemisphere sky, hemisphere ground, hemisphere intensity, night factor
  const SKY_KEYS = [
    [0, 0x141a3c, 0x1b2248, 0x9fb0ff, 0.22, 0x6f7fb8, 0x3a3550, 0.56, 1],
    [300, 0x18204a, 0x202856, 0x9fb0ff, 0.22, 0x6f7fb8, 0x3a3550, 0.56, 1],
    [350, 0x6a5a9c, 0x7d6aa6, 0xff9a6a, 0.26, 0xb8a6d8, 0x5a4a6a, 0.62, 0.75],
    [400, 0xf3a98a, 0xf3bfa3, 0xffb27a, 0.38, 0xffd9c0, 0xb59a8a, 0.72, 0.35],
    [480, 0xcfeaff, 0xd8eefc, 0xfff1dc, 0.5, 0xfffaf0, 0xd8c6a6, 0.82, 0],
    [1020, 0xcfeaff, 0xd8eefc, 0xfff1dc, 0.5, 0xfffaf0, 0xd8c6a6, 0.82, 0],
    [1080, 0xffcfa8, 0xf6d2b8, 0xffb070, 0.42, 0xffe2c8, 0xc9a890, 0.76, 0.15],
    [1140, 0xb07aa8, 0xc08aa8, 0xff8a6a, 0.3, 0xd8b0d0, 0x6a5070, 0.66, 0.55],
    [1180, 0x2a2f62, 0x323a6c, 0x9fb0ff, 0.24, 0x7f8fc8, 0x40385a, 0.58, 0.95],
    [1440, 0x141a3c, 0x1b2248, 0x9fb0ff, 0.22, 0x6f7fb8, 0x3a3550, 0.56, 1],
  ];
  const _ca = new THREE.Color(), _cb = new THREE.Color();
  function lerpHex(a, b, t) { _ca.setHex(a); _cb.setHex(b); return _ca.lerp(_cb, t).getHex(); }
  function sampleSky(m) {
    let i = 0; while (i < SKY_KEYS.length - 2 && SKY_KEYS[i + 1][0] <= m) i++;
    const A = SKY_KEYS[i], B = SKY_KEYS[i + 1]; const t = Math.max(0, Math.min(1, (m - A[0]) / (B[0] - A[0])));
    const c = (k) => lerpHex(A[k], B[k], t), f = (k) => A[k] + (B[k] - A[k]) * t;
    return { sky: c(1), fog: c(2), sun: c(3), sunI: f(4), hs: c(5), hg: c(6), hI: f(7), night: f(8) };
  }
  let hemiLight = null, sunLight = null; const interiorLights = []; let windowVariant = null; let skyCanvas = null, skyDrawAt = 0;
  const GLOW_MATS = [];
  function glowTexture() {
    const c = document.createElement('canvas'); c.width = c.height = 32; const g = c.getContext('2d');
    const gr = g.createRadialGradient(16, 16, 0, 16, 16, 16); gr.addColorStop(0, 'rgba(255,236,170,1)'); gr.addColorStop(0.5, 'rgba(255,214,140,0.45)'); gr.addColorStop(1, 'rgba(255,200,120,0)');
    g.fillStyle = gr; g.fillRect(0, 0, 32, 32); return new THREE.CanvasTexture(c);
  }
  let _glowTex = null;
  function glowMat(opacity) {
    _glowTex = _glowTex || glowTexture();
    const m = new THREE.MeshBasicMaterial({ map: _glowTex, transparent: true, opacity, blending: THREE.AdditiveBlending, depthWrite: false, fog: false });
    GLOW_MATS.push(m); return m;
  }
  function applyTime(dt) {
    const target = targetMinutes();
    if (simMin == null) simMin = target;
    else { let d = target - simMin; if (d > 720) d -= 1440; if (d < -720) d += 1440; simMin = (simMin + d * Math.min(1, (dt || 0) * 2.5) + 1440) % 1440; if (Math.abs(d) < 0.02) simMin = target; }
    const m = simMin; const s = sampleSky(m); nightK = s.night;
    scene.background = scene.background || new THREE.Color(); scene.background.setHex(s.sky);
    if (scene.fog) scene.fog.color.setHex(s.fog);
    if (hemiLight) { hemiLight.color.setHex(s.hs); hemiLight.groundColor.setHex(s.hg); hemiLight.intensity = s.hI; }
    if (sunLight) {
      const day = m >= 360 && m <= 1080; const a = day ? ((m - 360) / 720) * PI : (((m + 1440 - 1080) % 1440) / 720) * PI;
      sunLight.position.set(Math.cos(a) * 14, Math.max(3, Math.sin(a) * 14), 8); sunLight.color.setHex(s.sun); sunLight.intensity = s.sunI;
    }
    for (const l of interiorLights) l.intensity = 0.9 * s.night;
    // Windows: few lit at dawn/madrugada, many at night; emissive so they glow in the dark.
    const v = s.night < 0.25 ? 'day' : (m >= 1000 || m < 60) ? 'night' : 'late';
    if (v !== windowVariant) { windowVariant = v; for (const mt of Object.values(facadeMats)) { mt.map = mt.userData[v]; mt.emissiveMap = mt.userData[v + 'Mask']; mt.needsUpdate = true; } }
    for (const mt of Object.values(facadeMats)) mt.emissiveIntensity = s.night;
    const lampOn = Math.max(0, Math.min(1, (s.night - 0.1) / 0.4));
    TOWN_MATS.LAMP.color.setHex(lerpHex(0xd9dce3, 0xfff1b0, lampOn)); TOWN_MATS.BULB.color.setHex(lerpHex(0x8a8f9a, 0xffe38a, lampOn));
    TOWN_MATS.WL.color.setHex(lerpHex(0xcfe9f7, 0xffd98a, lampOn)); TOWN_MATS.WD.color.setHex(lerpHex(0x9cc3df, 0x2b3460, lampOn)); TOWN_MATS.WS.color.setHex(lerpHex(0xd6eefb, 0xffe6a8, lampOn));
    for (const gm of GLOW_MATS) gm.opacity = gm.userData.max * lampOn;
    if (_skyWin) _skyWin.color.setHex(s.sky);
    const ph = lifePhase(m);
    if (ph !== lastPhase) { lastPhase = ph; for (const a of actors) setActorActive(a, !a.phases || a.phases.includes(ph)); }
    const now = performance.now();
    if (skyCanvas && now - skyDrawAt > 400) { skyDrawAt = now; drawSky(m, s); }
    updateTimeUI(m);
  }
  function paintSky() { applyTime(0); }
  // Sky band over the top of the view: gradient and stars.
  function drawSky(m, s) {
    const c = skyCanvas, g = c.getContext('2d'), W = c.width, H = c.height;
    g.clearRect(0, 0, W, H);
    const col = '#' + new THREE.Color(s.sky).getHexString();
    const gr = g.createLinearGradient(0, 0, 0, H); gr.addColorStop(0, col); gr.addColorStop(0.55, col + 'cc'); gr.addColorStop(1, col + '00');
    g.fillStyle = gr; g.fillRect(0, 0, W, H);
    if (s.night > 0.45) { const rnd = rng(11); g.fillStyle = '#fff7d6'; for (let i = 0; i < 46; i++) { const x = Math.floor(rnd() * W), y = Math.floor(rnd() * H * 0.6); if ((i + Math.floor(m * 2)) % 9) g.fillRect(x, y, 1, 1); } }
  }

  // ---------------------------------------------------------------- time menu (overrides the clock for this tab only)
  const TIME_PRESETS = [['auto', 'Auto (hora real)'], [390, 'Amanecer'], [570, 'Mañana'], [900, 'Tarde'], [1110, 'Atardecer'], [1290, 'Noche'], [150, 'Madrugada']];
  let timeBtn = null, timePanel = null;
  const hhmm = (m) => { const h = Math.floor(m / 60) % 24, mm = Math.floor(m % 60); return String(h).padStart(2, '0') + ':' + String(mm).padStart(2, '0'); };
  function setOverride(v) {
    timeOverride = v; try { if (v == null) sessionStorage.removeItem(TIME_KEY); else sessionStorage.setItem(TIME_KEY, String(v)); } catch { /* storage blocked */ }
    updateTimeUI(simMin == null ? targetMinutes() : simMin, true);
  }
  function injectOfficeStyle() {
    if (document.getElementById('office-time-style')) return;
    const st = document.createElement('style'); st.id = 'office-time-style';
    st.textContent = `
.office .sky-band { position: absolute; left: 0; right: 0; top: 0; height: 22%; width: 100%; pointer-events: none; z-index: 1; image-rendering: pixelated; image-rendering: crisp-edges; }
.office .labels { z-index: 2; }
.room-chips button.clockbtn { display: inline-flex; align-items: center; gap: 5px; background: #26305a; color: #fff; }
.room-chips button.clockbtn svg { width: 13px; height: 13px; flex: none; }
.room-chips button.clockbtn[aria-expanded="true"] { background: #f2b84b; color: #1b1b22; }
.time-panel { position: absolute; left: 8px; bottom: 50px; z-index: 6; width: min(300px, calc(100% - 16px));
  background: #f7f3e6; color: #1b1b22; border: 2px solid #1b1b22; box-shadow: 3px 3px 0 #0007; padding: 10px 12px; display: flex; flex-direction: column; gap: 8px;
  font: 12px/1.35 "IBM Plex Mono", ui-monospace, monospace; }
.time-panel[hidden] { display: none !important; }
.time-panel .tp-head { display: flex; justify-content: space-between; align-items: baseline; gap: 8px; font-weight: 700; }
.time-panel .tp-now { font-weight: 600; color: #26305a; }
.time-panel .tp-presets { display: flex; flex-wrap: wrap; gap: 4px; }
.time-panel .tp-presets button { font: 600 11px/1 "IBM Plex Mono", ui-monospace, monospace; padding: 6px 7px; border: 2px solid #1b1b22; background: #fff; color: #1b1b22; cursor: pointer; }
.time-panel .tp-presets button[aria-pressed="true"] { background: #f2b84b; }
.time-panel label { display: flex; flex-direction: column; gap: 4px; font-weight: 600; }
.time-panel input[type=range] { width: 100%; accent-color: #26305a; }
.time-panel .tp-note { color: #5a6175; font-size: 11px; margin: 0; }
.time-panel button:focus-visible, .room-chips button:focus-visible { outline: 2px solid #f2b84b; outline-offset: 1px; }`;
    document.head.appendChild(st);
  }
  function buildTimeMenu() {
    injectOfficeStyle();
    skyCanvas = document.createElement('canvas'); skyCanvas.width = 200; skyCanvas.height = 48; skyCanvas.className = 'sky-band'; skyCanvas.setAttribute('aria-hidden', 'true');
    container.appendChild(skyCanvas);
    timeBtn = document.createElement('button'); timeBtn.type = 'button'; timeBtn.className = 'clockbtn';
    timeBtn.setAttribute('aria-expanded', 'false'); timeBtn.setAttribute('aria-controls', 'office-time-panel'); timeBtn.title = 'Hora de la ciudad';
    timeBtn.innerHTML = '<svg viewBox="0 0 16 16" aria-hidden="true"><path fill="currentColor" d="M7 1h2v1h2v1h1v1h1v2h1v4h-1v2h-1v1h-1v1H9v1H7v-1H5v-1H4v-1H3v-2H2V6h1V4h1V3h1V2h2V1zm0 2v1H5v1H4v2H3v2h1v2h1v1h2v1h2v-1h2v-1h1V9h1V7h-1V5h-1V4H9V3H7zm0 1h2v4h3v2H7V4z"/></svg><span class="clock-txt">--:--</span>';
    chipsEl.prepend(timeBtn);
    timePanel = document.createElement('div'); timePanel.className = 'time-panel'; timePanel.id = 'office-time-panel'; timePanel.hidden = true;
    timePanel.setAttribute('role', 'dialog'); timePanel.setAttribute('aria-label', 'Hora de la ciudad');
    timePanel.innerHTML = `<div class="tp-head"><span>Hora de la ciudad</span><span class="tp-now" aria-live="polite"></span></div>
      <div class="tp-presets">${TIME_PRESETS.map(([v, l]) => `<button type="button" data-time="${v}" aria-pressed="false">${l}</button>`).join('')}</div>
      <label for="office-time-slider">Hora simulada <span class="tp-slider-val"></span><input id="office-time-slider" type="range" min="0" max="1439" step="1"></label>
      <p class="tp-note">Solo cambia la vista en esta pestaña. "Auto" vuelve a la hora real.</p>`;
    container.appendChild(timePanel);
    const toggle = (open) => { timePanel.hidden = !open; timeBtn.setAttribute('aria-expanded', String(open)); if (open) { const b = timePanel.querySelector('button'); if (b) b.focus(); } };
    timeBtn.addEventListener('click', (e) => { e.stopPropagation(); toggle(timePanel.hidden); });
    timePanel.addEventListener('click', (e) => { const b = e.target.closest('[data-time]'); if (!b) return; setOverride(b.dataset.time === 'auto' ? null : Number(b.dataset.time)); });
    timePanel.querySelector('#office-time-slider').addEventListener('input', (e) => setOverride(Number(e.target.value)));
    timePanel.addEventListener('keydown', (e) => { if (e.key === 'Escape') { toggle(false); timeBtn.focus(); } });
    document.addEventListener('click', (e) => { if (!timePanel.hidden && !timePanel.contains(e.target) && e.target !== timeBtn) toggle(false); });
  }
  let lastUiMin = -1;
  function updateTimeUI(m, force) {
    if (!timeBtn) return;
    const mi = Math.floor(m); if (!force && mi === lastUiMin) return; lastUiMin = mi;
    const label = hhmm(m) + (timeOverride != null ? '*' : '');
    timeBtn.querySelector('.clock-txt').textContent = label;
    timeBtn.setAttribute('aria-label', `Hora de la ciudad: ${hhmm(m)}, ${PHASE_ES[lifePhase(m)]}${timeOverride != null ? ' (simulada)' : ''}. Abrir el menú de hora`);
    timePanel.querySelector('.tp-now').textContent = `${hhmm(m)} · ${PHASE_ES[lifePhase(m)]}${timeOverride != null ? ' (simulada)' : ' (real)'}`;
    timePanel.querySelector('.tp-slider-val').textContent = hhmm(timeOverride != null ? timeOverride : m);
    const sl = timePanel.querySelector('#office-time-slider'); if (document.activeElement !== sl) sl.value = String(Math.floor(timeOverride != null ? timeOverride : m));
    timePanel.querySelectorAll('[data-time]').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.time === 'auto' ? timeOverride == null : Number(b.dataset.time) === timeOverride)));
  }

  // ================================================================== places: restaurants, café, taquería, pizzería, helados
  const SEATS = { rest: [], pizza: [], bistro: [], cafe: [], taco: [], ice: [], street: [] };
  const WAITER_ROUTES = {};
  function terrace(x0, z0, x1, z1, tables, o) {
    o = o || {}; const seats = [];
    if (!o.noDeck) { cquad(x0, z0, x1, z1, 0.035, 0xd9b88c); for (let x = x0 + 0.5; x < x1; x += 0.6) cbox(0.03, 0.005, z1 - z0, 0xc9a67a, x, 0.04, (z0 + z1) / 2); }
    for (const [tx, tz] of tables) {
      ccyl(0.45, 0.45, 0.05, 0xffffff, tx, 0.72, tz, 12); ccyl(0.05, 0.05, 0.72, P.ink, tx, 0, tz, 6); ccyl(0.25, 0.25, 0.03, P.ink, tx, 0, tz, 8);
      for (const side of [-1, 1]) {
        const cx = tx + side * 0.85; cbox(0.42, 0.06, 0.42, o.chair || 0x8c5a3b, cx, 0.42, tz); cbox(0.06, 0.5, 0.42, o.chair || 0x8c5a3b, cx + side * 0.22, 0.45, tz);
        for (const [lx, lz] of [[-0.17, -0.17], [0.17, -0.17], [-0.17, 0.17], [0.17, 0.17]]) cbox(0.04, 0.42, 0.04, P.ink, cx + lx, 0, tz + lz);
        seats.push({ x: cx, z: tz, ry: side < 0 ? PI / 2 : -PI / 2 });
      }
      ccyl(0.03, 0.03, 0.3, 0xffffff, tx + 0.1, 0.77, tz, 6); cbox(0.18, 0.01, 0.14, 0xffffff, tx - 0.15, 0.77, tz + 0.1);
      if (o.parasol) { ccyl(0.03, 0.03, 2.2, P.ink, tx, 0.77, tz, 6); const cone = new THREE.ConeGeometry(1.15, 0.45, 8); cone.translate(tx, 2.95, tz); cityAdd(o.parasol, cone, tx, tz); }
    }
    if (!o.noLights) {
      const corners = [[x0 + 0.15, z0 + 0.15], [x1 - 0.15, z0 + 0.15], [x1 - 0.15, z1 - 0.15], [x0 + 0.15, z1 - 0.15]];
      for (const [px, pz] of corners) ccyl(0.04, 0.05, 2.4, P.ink, px, 0, pz, 6);
      for (let k = 0; k < 4; k++) {
        const [ax, az] = corners[k], [bx, bz] = corners[(k + 1) % 4]; const L = Math.hypot(bx - ax, bz - az); const n = Math.max(2, Math.round(L / 0.55));
        for (let i = 1; i < n; i++) { const t = i / n; const sag = Math.sin(t * PI) * 0.25; corb(0.06, 'BULB', ax + (bx - ax) * t, 2.3 - sag, az + (bz - az) * t); }
      }
    }
    if (o.menu) { const [mx, mz] = o.menu; cbox(0.6, 0.85, 0.05, 0x3a2a20, mx, 0, mz - 0.12); cbox(0.6, 0.85, 0.05, 0x3a2a20, mx, 0, mz + 0.12); cbox(0.48, 0.55, 0.02, 0x26302a, mx, 0.2, mz + 0.15); signMesh('MENÚ', mx, 0.65, mz + 0.17, 0, '#26302a'); }
    if (o.planters) for (const [px, pz] of o.planters) { cbox(0.9, 0.45, 0.45, 0xb97a42, px, 0, pz); corb(0.22, P.leaf, px - 0.2, 0.6, pz); corb(0.2, 0xff6fa1, px + 0.22, 0.58, pz); }
    return seats;
  }
  function buildPlaces() {
    const st = (k) => STYLES.find((s) => s.key === k);
    cityBuilding(43, 2, 48.8, 9, 1, st('brick'), { shop: 'S', sign: 'RESTAURANTE', awn: [0xe8505b, 0xffffff] });
    SEATS.rest = terrace(43, 9.6, 48.8, 15.1, [[44.6, 11.2], [47.3, 11.2], [45.9, 13.7]], { parasol: 0xe8505b, menu: [48.3, 14.6], planters: [[43.5, 14.8]] });
    WAITER_ROUTES.rest = [[45.9, 9.9], [44.6, 12.4], [47.3, 12.4], [45.9, 14.8], [45.9, 9.9]];
    cityBuilding(49.4, 2, 55, 9, 1, st('stucco'), { shop: 'S', sign: 'PIZZERÍA', awn: [0x2f9a5a, 0xffffff] });
    SEATS.pizza = terrace(49.4, 9.6, 55, 15.1, [[51, 11.2], [53.6, 11.2], [52.3, 13.7]], { parasol: 0x2f9a5a, planters: [[54.5, 14.8]] });
    cityBuilding(43, -9, 55, -2, 2, st('pastel'), { shop: 'N', sign: 'BISTRÓ', awn: [0x26305a, 0xf2c542] });
    SEATS.bistro = terrace(43, -12.8, 55, -9.5, [[45, -11.2], [48.5, -11.2], [52, -11.2]], { parasol: 0x26305a, menu: [54.4, -12.3] });
    WAITER_ROUTES.bistro = [[44, -10.1], [53.5, -10.1]];
    // Café on the plaza with a barista window and terrace.
    cityBuilding(-15.5, 30.5, -10, 34, 1, st('sand'), { shop: 'S', sign: 'CAFÉ', awn: [0x8c5a3b, 0xffffff] });
    SEATS.cafe = terrace(-15.5, 34.6, -9, 38.8, [[-14, 36.7], [-10.6, 36.7]], { parasol: P.yellow, noLights: true, menu: [-9.5, 38.4] });
    // Taquería food truck.
    cbox(4.2, 1.9, 2.0, P.orange, 3, 0.35, 49.5); cbox(4.2, 0.25, 2.0, 0xffffff, 3, 2.25, 49.5); cbox(2.2, 0.8, 0.04, 0x26302a, 3, 1.1, 48.48); cbox(2.4, 0.06, 0.8, P.yellow, 3, 2.0, 48.1);
    for (const [wx, wz] of [[1.6, 48.5], [4.4, 48.5], [1.6, 50.5], [4.4, 50.5]]) ccyl(0.3, 0.3, 0.2, 0x22252e, wx, 0.05, wz, 10);
    signMesh('TAQUERÍA', 3, 2.75, 48.47, PI, '#e8505b');
    SEATS.taco = terrace(-2.5, 44.2, 6.5, 46.6, [[-0.5, 45.4], [3.8, 45.4]], { noDeck: true, noLights: true, chair: 0xe8505b });
    // Ice-cream kiosk in the park.
    cbox(1.8, 1.6, 1.4, 0xfff1f5, -1, 0, -23.6); const roof = new THREE.ConeGeometry(1.4, 0.8, 8); roof.translate(-1, 2.0, -23.6); cityAdd(0xff6fa1, roof, -1, -23.6);
    cbox(1.2, 0.5, 0.04, 0x26302a, -1, 0.8, -22.88); signMesh('HELADOS', -1, 1.75, -22.86, 0, '#ff6fa1');
    const cone = new THREE.ConeGeometry(0.25, 0.7, 8); cone.rotateX(PI); cone.translate(0.4, 1.95, -22.8); cityAdd(0xe6b47c, cone, 0.4, -22.8); corb(0.28, 0xffd6e8, 0.4, 2.4, -22.8);
    SEATS.ice = terrace(-3.5, -22.6, 1.5, -21.6, [[-2.6, -22.1]], { noDeck: true, noLights: true, parasol: 0x22b5a5 }).slice(0, 2);
  }

  // ================================================================== life per phase
  const DAYTIME = ['manana', 'tarde', 'atardecer'];
  function rootsOf(a) {
    if (a.kind === 'walker' || a.kind === 'pose' || a.kind === 'follow') return [a.w.g];
    if (a.kind === 'dog') return [a.dog.g, a.leash];
    if (a.kind === 'vehicle') return [a.obj.g];
    return [a.g];
  }
  function setActorActive(a, on) { a.off = !on; for (const r of rootsOf(a)) r.visible = on; }
  const fewMul = () => (reduced ? 0.5 : 1);
  function seatedPose(w) { w.body.position.y = -0.36; w.legL.rotation.x = w.legR.rotation.x = -1.45; }
  function addPose(look, x, z, ry, pose, phases, extra) {
    const w = makeWalker(look); w.g.position.set(x, 0.05, z); w.g.rotation.y = ry;
    if (extra === 'cup') part(w.armR, 0.1, 0.12, 0.1, 0xffffff, 0, -0.58, 0.1);
    if (extra === 'fork') part(w.armR, 0.03, 0.2, 0.03, 0xcfd4de, 0, -0.62, 0.14);
    if (extra === 'cone') { const c = new THREE.Mesh(new THREE.ConeGeometry(0.08, 0.2, 6), lam(0xe6b47c)); c.rotation.x = PI; c.position.set(0, -0.62, 0.12); w.armR.add(c); }
    if (extra === 'apron') part(w.body, 0.5, 0.5, 0.05, 0xffffff, 0, 0.85, 0.16);
    const a = { kind: 'pose', w, pose, phases, ph: Math.random() * 6 };
    if (pose === 'sit' || pose === 'eat' || pose === 'drink' || pose === 'phone') seatedPose(w);
    actors.push(a); return a;
  }
  function addFollower(look, leader, side, phases) {
    const w = makeWalker(look); const a = { kind: 'follow', w, leader, side, phases }; actors.push(a); return a;
  }
  function makeGhost() {
    const g = new THREE.Group(); scene.add(g);
    const mat = new THREE.MeshBasicMaterial({ color: 0xf4f6ff, transparent: true, opacity: 0.62, depthWrite: false });
    const head = new THREE.Mesh(new THREE.SphereGeometry(0.42, 12, 10), mat); head.position.y = 0.55; g.add(head);
    const tail = new THREE.Mesh(new THREE.ConeGeometry(0.42, 0.7, 12, 1, true), mat); tail.rotation.x = PI; tail.position.y = 0.15; g.add(tail);
    const dark = new THREE.MeshBasicMaterial({ color: 0x2a2d3a });
    for (const sx of [-0.13, 0.13]) { const e = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.11, 0.02), dark); e.position.set(sx, 0.62, 0.4); g.add(e); }
    for (const [mx, my] of [[-0.09, 0.47], [0, 0.44], [0.09, 0.47]]) { const s = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.03, 0.02), dark); s.position.set(mx, my, 0.4); g.add(s); }
    const blush = new THREE.MeshBasicMaterial({ color: 0xffb3c8 }); for (const sx of [-0.22, 0.22]) { const b = new THREE.Mesh(new THREE.BoxGeometry(0.07, 0.04, 0.02), blush); b.position.set(sx, 0.52, 0.36); g.add(b); }
    const glow = new THREE.Sprite(new THREE.SpriteMaterial({ map: (_glowTex = _glowTex || glowTexture()), color: 0xcfe0ff, transparent: true, opacity: 0.55, blending: THREE.AdditiveBlending, depthWrite: false }));
    glow.scale.set(2.4, 2.4, 1); glow.position.y = 0.45; g.add(glow);
    return g;
  }
  function makeHero() {
    const g = new THREE.Group(); scene.add(g); const suit = 0x2b2f3d, dark = 0x17181f;
    const body = new THREE.Group(); g.add(body);
    const legL = pivotPart(body, 0.18, 0.62, 0.2, suit, -0.11, 0.62, 0), legR = pivotPart(body, 0.18, 0.62, 0.2, suit, 0.11, 0.62, 0);
    part(body, 0.5, 0.6, 0.32, suit, 0, 0.92, 0); part(body, 0.52, 0.07, 0.34, 0x8a7a3a, 0, 0.66, 0);
    const armL = pivotPart(body, 0.14, 0.54, 0.16, suit, -0.32, 1.2, 0), armR = pivotPart(body, 0.14, 0.54, 0.16, suit, 0.32, 1.2, 0);
    part(body, 0.4, 0.4, 0.4, dark, 0, 1.42, 0); part(body, 0.3, 0.12, 0.04, 0xe8b48c, 0, 1.3, 0.2);
    for (const sx of [-0.13, 0.13]) { const ear = new THREE.Mesh(new THREE.ConeGeometry(0.06, 0.2, 4), lam(dark)); ear.position.set(sx, 1.72, 0); body.add(ear); }
    const eyes = new THREE.Mesh(new THREE.BoxGeometry(0.26, 0.04, 0.02), new THREE.MeshBasicMaterial({ color: 0xffffff })); eyes.position.set(0, 1.45, 0.205); body.add(eyes);
    const capePivot = new THREE.Group(); capePivot.position.set(0, 1.25, -0.18); body.add(capePivot);
    const cg = new THREE.PlaneGeometry(0.85, 1.15, 1, 3); cg.translate(0, -0.575, 0);
    const cape = new THREE.Mesh(cg, new THREE.MeshLambertMaterial({ color: dark, side: THREE.DoubleSide })); capePivot.add(cape);
    g.scale.setScalar(0.9);
    return { g, body, legL, legR, armL, armR, cape: capePivot };
  }
  const roofs = [];
  function heroPath() {
    const cand = roofs.filter((r) => r.h >= 5 && r.x1 - r.x0 > 4);
    if (!cand.length) return null;
    const cen = (r) => [(r.x0 + r.x1) / 2, (r.z0 + r.z1) / 2];
    let cur = cand.reduce((b, r) => (Math.hypot(cen(r)[0] + 40, cen(r)[1] + 40) < Math.hypot(cen(b)[0] + 40, cen(b)[1] + 40) ? r : b));
    const chain = [cur]; const used = new Set([cur]);
    for (let k = 0; k < 8; k++) {
      const [cx, cz] = cen(cur); let best = null, bd = 1e9;
      for (const r of cand) { if (used.has(r)) continue; const [x, z] = cen(r); const d = Math.hypot(x - cx, z - cz); if (d < 14 && d < bd) { bd = d; best = r; } }
      if (!best) break; chain.push(best); used.add(best); cur = best;
    }
    // Nodes: run on each roof to its edge, jump to the next roof's edge.
    const nodes = [];
    const clampTo = (r, x, z) => [Math.max(r.x0 + 0.4, Math.min(r.x1 - 0.4, x)), Math.max(r.z0 + 0.4, Math.min(r.z1 - 0.4, z))];
    for (let i = 0; i < chain.length; i++) {
      const r = chain[i]; const [cx, cz] = cen(r); const y = r.h + 0.2;
      if (i > 0) { const [px, pz] = cen(chain[i - 1]); const [ex, ez] = clampTo(r, px, pz); nodes.push({ x: ex, z: ez, y, mode: 'jump' }); }
      nodes.push({ x: cx, z: cz, y, mode: 'run' });
      if (i < chain.length - 1) { const [nx, nz] = cen(chain[i + 1]); const [ex, ez] = clampTo(r, nx, nz); nodes.push({ x: ex, z: ez, y, mode: 'run' }); }
    }
    return nodes.length > 2 ? nodes : null;
  }

  function buildLifeExtras() {
    const L = LOOKS2; const few = reduced;
    const MORNING = ['amanecer', 'manana'], NIGHT = ['atardecer', 'noche'], LATE = ['madrugada'];
    // Morning: joggers, cyclists, park exercise, street sweeper, bakery opening.
    const j1 = addWalker(L[10], P3, { start: 2, speed: 3.0, jog: true }); j1.phases = MORNING;
    const j2 = addWalker(L[7], P5, { pingpong: true, speed: 3.2, jog: true }); j2.phases = MORNING;
    if (!few) {
      const c1 = addVehicle(R1, 6, makeBike({ skin: 0xc98d62, hair: 0x15161d, shirt: 0xff8c42, legs: 0x2b2f3d, cap: 0x3d8bfd }), { bike: true, max: 3.0 }); c1.phases = MORNING;
      const c2 = addVehicle(R4, 3, makeBike({ skin: 0xe8b48c, hair: 0x7a4520, shirt: 0x8a5cd6, legs: 0x26305a, cap: 0xffffff }), { bike: true, max: 3.2 }); c2.phases = MORNING;
    }
    const ex = [[L[2], -18, -28, 0.4, 'yoga'], [L[9], -15, -27.4, -0.3, 'stretch'], [L[3], -21, -29.6, 0.8, 'pushup'], [L[11], -9.5, -27.6, 0, 'jacks']];
    (few ? ex.slice(0, 2) : ex).forEach(([lk, x, z, ry, pose]) => addPose(lk, x, z, ry, pose, MORNING));
    const sw = addWalker({ skin: 0xc98d62, hair: 0x2a2a33, shirt: 0x2f9a5a, legs: 0x2b2f3d, cap: 0xff8c42 }, [[-16, 16.4], [33, 16.4]], { pingpong: true, speed: 0.6 });
    sw.style = 'sweep'; sw.phases = ['amanecer']; const broom = new THREE.Group(); broom.position.set(0, -0.5, 0.25); sw.w.armR.add(broom);
    part(broom, 0.04, 1.0, 0.04, 0x8c5a3b, 0, -0.1, 0.15); part(broom, 0.3, 0.12, 0.12, 0xf2c542, 0, -0.62, 0.2);
    addPose({ skin: 0xe8b48c, hair: 0x5a3a1e, shirt: 0xf4f4f0, legs: 0x26305a, cap: 0xffffff }, -12.7, 34.5, 0, 'bake', ['amanecer'], 'apron');
    // Day terraces: coffee drinkers + lunch.
    SEATS.cafe.slice(0, few ? 2 : 4).forEach((s, i) => addPose(L[(i * 3) % 12], s.x, s.z, s.ry, 'drink', ['amanecer', 'manana', 'tarde'], 'cup'));
    SEATS.rest.slice(0, few ? 2 : 4).forEach((s, i) => addPose(L[(i * 5 + 1) % 12], s.x, s.z, s.ry, 'eat', ['tarde'], 'fork'));
    SEATS.ice.forEach((s, i) => addPose(L[(i * 7 + 2) % 12], s.x, s.z, s.ry, 'eat', ['manana', 'tarde'], 'cone'));
    // Night: diners, waiters, couples, bench sitters.
    const NIGHTDIN = ['noche'];
    [...SEATS.rest.slice(0, 4), ...SEATS.pizza.slice(0, 4), ...SEATS.bistro.slice(0, 4), ...SEATS.taco.slice(0, 2)].slice(0, few ? 6 : 14)
      .forEach((s, i) => addPose(L[(i * 5 + 3) % 12], s.x, s.z, s.ry, i % 3 === 1 ? 'drink' : 'eat', i < 4 ? ['tarde', ...NIGHTDIN] : NIGHTDIN, i % 3 === 1 ? 'cup' : 'fork'));
    for (const key of ['rest', 'bistro']) { const wt = addWalker({ skin: 0xf2c39a, hair: 0x1f1f27, shirt: 0xffffff, legs: 0x15161d }, WAITER_ROUTES[key], { pingpong: key === 'bistro', speed: 1.0 }); wt.style = 'waiter'; wt.phases = ['tarde', 'noche']; part(wt.w.armR, 0.4, 0.03, 0.3, 0xcfd4de, 0, -0.55, 0.2); }
    const couples = [[P2, { pingpong: true, speed: 0.8 }], [P3, { start: 4, speed: 0.75 }], [P7, { start: 1, speed: 0.7 }]];
    (few ? couples.slice(0, 1) : couples).forEach(([route, o], i) => {
      const lead = addWalker(L[(i * 4 + 1) % 12], route, o); lead.phases = NIGHT; lead.style = 'holdR';
      addFollower(L[(i * 4 + 6) % 12], lead, 0.48, NIGHT);
    });
    [[-20, -24.6, 0], [-10, -27.1, 0], [0, -26.6, PI], [-4, 35.6, 0]].slice(0, few ? 2 : 4).forEach(([x, z, ry], i) => addPose(L[(i * 3 + 4) % 12], x, z, ry, i % 2 ? 'phone' : 'sit', NIGHT));
    // Madrugada: cute zombies, friendly ghosts, a caped vigilante on the rooftops, a lone taxi.
    const ZL = (shirt) => ({ skin: 0x8bd17c, hair: 0x3a4a2a, shirt, legs: 0x4a4458 });
    [[P1, 0], [P1, 2], [P2, 0], [P6, 0], [P8, 0]].slice(0, few ? 2 : 5).forEach(([route, s], i) => { const z = addWalker(ZL([0x8a7aa0, 0x7f8a96, 0xa08a6a, 0x6a8aa0, 0x9a6a7a][i]), route, { start: s, pingpong: route.length === 2, speed: 0.42 }); z.style = 'zombie'; z.phases = LATE; });
    const ghostRoutes = [P3, P7, arc(RING.x, RING.z, 12.5, 0, 2 * PI, 16)];
    ghostRoutes.slice(0, few ? 1 : 3).forEach((route, i) => { const g = makeGhost(); actors.push({ kind: 'ghost', g, route, i: 1, x: route[0][0], z: route[0][1], speed: 0.7 + i * 0.15, ph: i * 2, phases: LATE }); });
    const path = heroPath();
    if (path) { const h = makeHero(); h.g.position.set(path[0].x, path[0].y, path[0].z); actors.push({ kind: 'hero', h, g: h.g, path, i: 1, dir: 1, x: path[0].x, y: path[0].y, z: path[0].z, from: path[0], prog: 0, wait: 0, phases: LATE }); }
    const taxi = makeCar(0xffd23f, false); part(taxi.g, 0.5, 0.18, 0.3, 0xffffff, 0, 1.2, -0.1); part(taxi.g, 1.06, 0.06, 2.0, 0x22252e, 0, 0.5, 0);
    const tv = addVehicle(R2, 4, taxi, { max: 4.0 }); tv.phases = ['madrugada', 'noche'];
    void fewMul;
  }
  // The whole city, not only the blocks around the office: cars (both directions, right-hand lanes) and people on both
  // sidewalks of every long road, and every terrace seat taken. Generated from ROADS, with a fixed seed.
  function buildCityLife() {
    const L = LOOKS2; const few = reduced; const r = rng(9090);
    const pick = (arr) => arr[Math.floor(r() * arr.length)];
    const CAR_COLORS = [0xe8505b, 0x3d8bfd, 0xffd23f, 0xf4f4f0, 0x58c25a, 0x8a5cd6, 0xff8c42, 0x22252e, 0x9aa3b5, 0x14a3c7, 0xc98d4a];
    const ALL = ['amanecer', 'manana', 'tarde', 'atardecer', 'noche'];
    const DAY = ['manana', 'tarde', 'atardecer'];
    // [from, to, lane offset from the centreline]
    const LINES = [
      [[-CITY_R, -18], [CITY_R, -18], 1.5], [[60, -CITY_R], [60, CITY_R], 1.5], [[-60, -CITY_R], [-60, CITY_R], 1.5],
      [[-CITY_R, 55], [CITY_R, 55], 1.5], [[-CITY_R, -70], [CITY_R, -70], 1.5], [[-26, 13.5], [-26, -CITY_R], 1.5],
      [[-26, 31.5], [-26, CITY_R], 1.5], [[12, 27.5], [12, CITY_R], 1.5], [[16, -43], [-CITY_R, -43], 1.5],
      [[-17, 22.5], [CITY_R, 22.5], 1.25], [[-CITY_R, 22.5], [-35, 22.5], 1.25], [[38, 17.5], [38, -21], 1.5],
    ];
    let carN = 0;
    for (const [a, b, off] of LINES) {
      const dx = b[0] - a[0], dz = b[1] - a[1], len = Math.hypot(dx, dz); const rx = -dz / len, rz = dx / len; // right of a→b
      const loop = [[a[0] + rx * off, a[1] + rz * off], [b[0] + rx * off, b[1] + rz * off], [b[0] - rx * off, b[1] - rz * off], [a[0] - rx * off, a[1] - rz * off]];
      const nCars = few ? 1 : len > 120 ? 3 : 2;
      for (let i = 0; i < nCars; i++) {
        const bus = !few && carN % 9 === 4; const bike = !few && carN % 7 === 3;
        const v = addVehicle(loop, (i * 2) % 4, bike ? makeBike(pick(L)) : makeCar(pick(CAR_COLORS), bus), bus ? { bus: true, max: 3.4 } : bike ? { bike: true, max: 3.0 } : { max: 4.2 + r() * 1.2 });
        // Spread the cars along the loop instead of starting together.
        const t0 = r(); const p0 = loop[v.i === 0 ? 3 : v.i - 1], p1 = loop[v.i]; v.x = p0[0] + (p1[0] - p0[0]) * t0; v.z = p0[1] + (p1[1] - p0[1]) * t0;
        if (!bus && !bike) v.phases = carN % 3 === 0 ? ALL : DAY;
        carN++;
      }
      // Sidewalks on both sides.
      const sw = (off > 1.4 ? 3 : 5) + 1.2;
      for (const side of [1, -1]) {
        const route = [[a[0] + rx * sw * side, a[1] + rz * sw * side], [b[0] + rx * sw * side, b[1] + rz * sw * side]];
        const nPeople = few ? 1 : len > 120 ? 3 : 2;
        for (let i = 0; i < nPeople; i++) {
          const jog = r() < 0.15;
          const w = addWalker(pick(L), route, { pingpong: true, start: r() < 0.5 ? 0 : 1, speed: jog ? 2.8 : 0.9 + r() * 0.5, jog });
          const t0 = r(); w.x = route[0][0] + (route[1][0] - route[0][0]) * t0; w.z = route[0][1] + (route[1][1] - route[0][1]) * t0;
          w.phases = jog ? ['amanecer', 'manana', 'atardecer'] : r() < 0.35 ? ['manana', 'tarde', 'atardecer', 'noche'] : DAY;
        }
        if (!few && r() < 0.3) {
          const owner = addWalker(pick(L), route, { pingpong: true, start: 0, speed: 0.9 }); const dog = makeDog({ size: 0.7 + r() * 0.6, color: pick([0xc98d4a, 0xf4f4f0, 0x3a2a20, 0x8b5a2b, 0xd9c59a]) });
          const t0 = r(); owner.x = route[0][0] + (route[1][0] - route[0][0]) * t0; owner.z = route[0][1] + (route[1][1] - route[0][1]) * t0;
          const leash = new THREE.Line(new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(), new THREE.Vector3()]), new THREE.LineBasicMaterial({ color: 0x33363f }));
          scene.add(leash); dog.g.position.set(owner.x, 0, owner.z); actors.push({ kind: 'dog', dog, owner, leash });
        }
      }
    }
    // Every terrace full: the seats the base scene leaves empty, and the street cafés.
    const used = (arr, n) => arr.slice(n);
    const extra = [...used(SEATS.cafe, 4), ...used(SEATS.bistro, 4), ...SEATS.street];
    (few ? extra.filter((_, i) => i % 2 === 0) : extra).forEach((st, i) => {
      if (r() < 0.2) return; // a free chair here and there
      addPose(L[(i * 7 + 5) % 12], st.x, st.z, st.ry, i % 4 === 0 ? 'eat' : 'drink', r() < 0.5 ? ['amanecer', 'manana', 'tarde'] : ['manana', 'tarde', 'atardecer', 'noche'], i % 4 === 0 ? 'fork' : 'cup');
    });
  }
  // Phases for the existing day actors (by creation order in buildActors).
  function assignBasePhases() {
    for (const a of actors) {
      if (a.phases) continue;
      if (a.kind === 'walker') a.phases = a.jog ? ['amanecer', 'manana', 'atardecer'] : a.shops || a.route === P4 ? ['manana', 'tarde', 'atardecer', 'noche'] : DAYTIME;
      else if (a.kind === 'dog') a.phases = ['amanecer', 'manana', 'atardecer', 'noche'];
      else if (a.kind === 'vehicle') a.phases = a.bus ? ['amanecer', 'manana', 'tarde', 'atardecer'] : a.bike ? ['amanecer', 'manana', 'tarde'] : null;
    }
    // Dog owners follow their dog's phases.
    for (const a of actors) if (a.kind === 'dog') a.owner.phases = a.phases;
    // Cars: all of them by day, only a few at night, none at madrugada.
    let n = 0; for (const a of actors) if (a.kind === 'vehicle' && !a.bus && !a.bike && !a.phases) { a.phases = n < 3 ? ['amanecer', 'manana', 'tarde', 'atardecer', 'noche'] : ['manana', 'tarde', 'atardecer']; n++; }
    // Headlight glow under every car.
    for (const a of actors) if (a.kind === 'vehicle' && !a.bike) {
      const gl = new THREE.Mesh(new THREE.PlaneGeometry(1.6, 2.6), glowMat(0)); gl.material.userData.max = 0.6;
      gl.rotation.x = -PI / 2; gl.position.set(0, 0.08, a.L / 2 + 1.3); a.obj.g.add(gl);
    }
  }

  function animPose(a, t) {
    const w = a.w, s = Math.sin(t * 1.6 + a.ph), amp = reduced ? 0.4 : 1;
    switch (a.pose) {
      case 'eat': w.armR.rotation.x = -1.1 - Math.max(0, Math.sin(t * 1.4 + a.ph)) * 0.7 * amp; w.armL.rotation.x = -1.0; w.body.rotation.y = 0; break;
      case 'drink': w.armR.rotation.x = -0.9 - Math.pow(Math.max(0, Math.sin(t * 0.8 + a.ph)), 3) * 1.6 * amp; w.armL.rotation.x = -0.9; break;
      case 'phone': w.armL.rotation.x = -2.2; w.armL.rotation.z = 0.35; break;
      case 'sit': w.armL.rotation.z = 0.2; w.armR.rotation.z = -0.2; w.body.rotation.y = Math.sin(t * 0.4 + a.ph) * 0.15 * amp; break;
      case 'yoga': w.armL.rotation.z = 2.7 + s * 0.1 * amp; w.armR.rotation.z = -2.7 - s * 0.1 * amp; w.body.rotation.z = s * 0.12 * amp; w.legR.rotation.z = -0.5; break;
      case 'stretch': w.body.rotation.x = (0.55 + s * 0.35) * amp; w.armL.rotation.x = w.armR.rotation.x = -0.6; break;
      case 'pushup': w.g.rotation.x = 1.38; w.g.position.y = 0.32 + Math.max(0, Math.sin(t * 3 + a.ph)) * 0.12 * amp; w.armL.rotation.x = w.armR.rotation.x = -1.45; break;
      case 'jacks': { const j = Math.abs(Math.sin(t * 5 + a.ph)) * amp; w.g.position.y = 0.05 + j * 0.15; w.armL.rotation.z = 0.3 + j * 2.4; w.armR.rotation.z = -0.3 - j * 2.4; w.legL.rotation.z = j * 0.3; w.legR.rotation.z = -j * 0.3; break; }
      case 'bake': w.armL.rotation.x = -1.2 + s * 0.2 * amp; w.armR.rotation.x = -1.3 - s * 0.2 * amp; w.body.rotation.y = Math.sin(t * 0.7) * 0.5 * amp; break;
      default: break;
    }
  }
  function styleWalker(a, t, moving) {
    a.moving = moving;
    if (a.style === 'zombie') { const w = a.w; w.armL.rotation.x = w.armR.rotation.x = -1.5 + Math.sin(t * 2 + a.phase) * 0.08; w.body.rotation.z = Math.sin(t * 1.6 + a.phase) * 0.14; w.body.rotation.x = 0.12; }
    else if (a.style === 'waiter') a.w.armR.rotation.x = -1.5;
    else if (a.style === 'sweep') { a.w.armR.rotation.x = -0.4 + Math.sin(t * 4) * 0.35; a.w.armL.rotation.x = -0.5 + Math.sin(t * 4) * 0.3; }
    else if (a.style === 'holdR') a.w.armR.rotation.z = -0.35;
  }
  function updateExtra(a, dt, t) {
    if (a.kind === 'pose') { animPose(a, t); return; }
    if (a.kind === 'follow') {
      const L = a.leader; const ry = L.w.g.rotation.y; const rx = Math.cos(ry), rz = -Math.sin(ry);
      a.w.g.position.set(L.x + rx * a.side, 0.05, L.z + rz * a.side); a.w.g.rotation.y = ry;
      animWalker(a.w, t, !!L.moving, false, L.phase + 0.4); a.w.armL.rotation.z = 0.35; return;
    }
    if (a.kind === 'ghost') {
      const tg = a.route[a.i]; const dx = tg[0] - a.x, dz = tg[1] - a.z, d = Math.hypot(dx, dz), st = a.speed * (reduced ? 0.5 : 1) * dt;
      if (d <= st) { a.x = tg[0]; a.z = tg[1]; a.i = (a.i + 1) % a.route.length; } else { a.x += dx / d * st; a.z += dz / d * st; a.g.rotation.y = Math.atan2(dx, dz); }
      a.g.position.set(a.x, 1.0 + Math.sin(t * 1.8 + a.ph) * 0.22, a.z); a.g.rotation.z = Math.sin(t * 1.3 + a.ph) * 0.1; return;
    }
    if (a.kind === 'hero') {
      const H = a.h;
      if (a.wait > 0) { a.wait -= dt; H.legL.rotation.x = H.legR.rotation.x = 0; H.armL.rotation.x = H.armR.rotation.x = 0; H.cape.rotation.x = 0.25 + Math.sin(t * 3) * 0.12; H.body.position.y = 0; return; }
      const to = a.path[a.i], from = a.from; const L = Math.hypot(to.x - from.x, to.z - from.z) || 0.01;
      const jumping = a.dir > 0 ? to.mode === 'jump' : from.mode === 'jump';
      const speed = (jumping ? 6.5 : 5.2) * (reduced ? 0.5 : 1);
      a.prog += (speed * dt) / L;
      const p = Math.min(1, a.prog);
      a.x = from.x + (to.x - from.x) * p; a.z = from.z + (to.z - from.z) * p;
      a.y = from.y + (to.y - from.y) * p + (jumping ? Math.sin(p * PI) * (1.6 + L * 0.25) : 0);
      a.g.position.set(a.x, a.y, a.z); if (L > 0.05) a.g.rotation.y = Math.atan2(to.x - from.x, to.z - from.z);
      const run = Math.sin(t * 14) * 0.9 * (reduced ? 0.4 : 1);
      if (jumping) { H.legL.rotation.x = -0.9; H.legR.rotation.x = 0.5; H.armL.rotation.x = H.armR.rotation.x = -2.6; H.cape.rotation.x = 1.1; }
      else { H.legL.rotation.x = run; H.legR.rotation.x = -run; H.armL.rotation.x = -run; H.armR.rotation.x = run; H.cape.rotation.x = 0.9 + Math.sin(t * 10) * 0.15; }
      if (p >= 1) {
        a.from = to; a.prog = 0;
        const next = a.i + a.dir;
        if (next < 0 || next >= a.path.length) { a.dir = -a.dir; a.wait = 3 + Math.random() * 2; }
        else if (Math.random() < 0.12 && !jumping) a.wait = 1.6;
        a.i = Math.max(0, Math.min(a.path.length - 1, a.i + a.dir));
        if (a.path[a.i] === to) a.i = Math.max(0, Math.min(a.path.length - 1, a.i + a.dir));
      }
    }
  }

  // ------------------------------------------------------------------ building shell
  const WALL_H = 2.8;
  const cutaway = []; // tall walls lowered when they sit between the camera and a room: {wall, mount, out:[x,z], k}
  function addCutaway(name, out) {
    const entry = { wall: group('wall_' + name), mount: group('mount_' + name), out, k: 1 };
    cutaway.push(entry); return entry;
  }
  function wallRun(axis, fixed, a, b, h, color, thick, gaps) { // axis 'x': wall along x at z=fixed
    let cur = a;
    for (const [gc, gw] of [...(gaps || [])].sort((p, q) => p[0] - q[0])) {
      if (gc - gw / 2 > cur) seg(cur, gc - gw / 2);
      cur = gc + gw / 2;
    }
    if (b > cur) seg(cur, b);
    function seg(s, e) { if (axis === 'x') box(e - s, h, thick, color, (s + e) / 2, 0, fixed); else box(thick, h, e - s, color, fixed, 0, (s + e) / 2); }
  }
  function buildShell() {
    // Floors.
    floorPlane(-16, -1, 16, 1, 'tile', 2);
    const kinds = { games: 'carpet', war: 'planks', dir: 'planks2', kitchen: 'planks3', lab: 'tileLab', open: 'tile', recep: 'terracotta', lounge: 'planks' };
    let sd = 10; for (const [id, r] of Object.entries(ROOMS)) floorPlane(r.x0, r.z0, r.x1, r.z1, kinds[id], sd++);
    // Outer walls (cutaway groups).
    addCutaway('N', [0, -1]); addCutaway('S', [0, 1]); addCutaway('W', [-1, 0]); addCutaway('E', [1, 0]);
    inGroup('wall_N', () => { wallRun('x', -10.12, -16.25, 16.25, WALL_H, P.cream, 0.25); box(32.5, 0.12, 0.3, P.slate, 0, WALL_H, -10.12); box(32.5, 0.2, 0.06, P.creamLo, 0, 0, -9.97); });
    inGroup('wall_S', () => { wallRun('x', 10.12, -16.25, 16.25, WALL_H, P.cream, 0.25, [[7, 1.8]]); box(32.5, 0.12, 0.3, P.slate, 0, WALL_H, 10.12); box(1.8, 0.4, 0.3, P.slate, 7, 2.4, 10.12); });
    inGroup('wall_W', () => { wallRun('z', -16.12, -10.25, 10.25, WALL_H, 0xefe4cf, 0.25); box(0.3, 0.12, 20.5, P.slate, -16.12, WALL_H, 0); });
    inGroup('wall_E', () => { wallRun('z', 16.12, -10.25, 10.25, WALL_H, 0xefe4cf, 0.25); box(0.3, 0.12, 20.5, P.slate, 16.12, WALL_H, 0); });
    // Entrance glass doors (part of the south wall group).
    inGroup('wall_S', () => { box(0.06, 2.4, 0.12, P.frame, 6.1, 0, 10.12); box(0.06, 2.4, 0.12, P.frame, 7.9, 0, 10.12); box(0.06, 2.4, 0.12, P.frame, 7, 0, 10.12); });
    dmesh(new THREE.PlaneGeometry(1.7, 2.3), glassMat(), 7, 1.15, 10.12, 0, group('wall_S'));
    // Interior dividers (low cream walls with a slate cap).
    for (const x of [-8, 2, 8]) { box(0.14, 1.1, 9, P.cream, x, 0, -5.5); box(0.18, 0.05, 9, P.slate, x, 1.1, -5.5); }
    for (const x of [-9, 4, 10]) { box(0.14, 1.1, 9, P.cream, x, 0, 5.5); box(0.18, 0.05, 9, P.slate, x, 1.1, 5.5); }
    // Corridor glass partitions with frames and door openings.
    for (const [z, back] of [[-1, true], [1, false]]) {
      const gaps = Object.values(ROOMS).filter((r) => r.back === back).map((r) => [r.door, 1.6]);
      wallRun('x', z, -16, 16, 0.12, P.frame, 0.1, gaps);
      box(32, 0.07, 0.1, P.frame, 0, 2.2, z);
      for (let x = -16; x <= 16; x += 2) if (!gaps.some(([gc]) => Math.abs(x - gc) < 0.9)) box(0.07, 2.2, 0.1, P.frame, x, 0, z);
      for (const [gc] of gaps) { box(0.09, 2.2, 0.12, P.slate, gc - 0.8, 0, z); box(0.09, 2.2, 0.12, P.slate, gc + 0.8, 0, z); }
      let cur = -16; const panes = [];
      for (const [gc] of gaps.sort((p, q) => p[0] - q[0])) { panes.push([cur, gc - 0.8]); cur = gc + 0.8; }
      panes.push([cur, 16]);
      for (const [a, b] of panes) dmesh(new THREE.PlaneGeometry(b - a, 2.1), glassMat(), (a + b) / 2, 1.12, z, 0, group('glass'));
    }
  }
  let _glass;
  function glassMat() { return _glass || (_glass = new THREE.MeshBasicMaterial({ color: P.glass, transparent: true, opacity: 0.26, side: THREE.DoubleSide, depthWrite: false })); }

  // ------------------------------------------------------------------ rooms
  const dyn = { leds: [], ledMats: [], lamp: null, ball: null, arcade: null, tv: null, binders: null };
  let boardTex = null, boardCounts = {}, bookCounts = {}, buildStatus = null;
  function paintBoard() {
    if (!boardTex) return;
    const g = boardTex.userData.canvas.getContext('2d'); const W = 96, H = 48;
    g.fillStyle = '#fbf6e8'; g.fillRect(0, 0, W, H);
    [['TRIADO', 'triaged', '#6fb3ec'], ['IMPL.', 'implemented', '#7ed957'], ['FALLÓ', 'failed', '#ff7a7a']].forEach(([label, k, col], i) => {
      const x0 = 2 + i * 31; pixText(g, label, x0 + 1, 4, '#26305a', 1); g.fillStyle = '#d8ccb0'; if (i) g.fillRect(x0 - 2, 2, 1, H - 4);
      const n = Math.min(boardCounts[k] || 0, 15);
      for (let j = 0; j < n; j++) { const sx = x0 + (j % 4) * 7, sy = 12 + Math.floor(j / 4) * 8; g.fillStyle = shadeHex(col, -0.25); g.fillRect(sx, sy + 5, 6, 1); g.fillStyle = col; g.fillRect(sx, sy, 6, 5); }
    });
    boardTex.needsUpdate = true;
  }

  function buildGames() {
    const r = ROOMS.games;
    inGroup('mount_N', () => {
      neonSign('GAME ROOM', '#ff4fd8', -12.6, 2.25, -9.95, 0, 0.04);
      box(1.6, 0.06, 0.3, P.wood, -15, 1.55, -9.85);
      for (const [tx, c] of [[-15.6, P.gold], [-15.2, 0xcfd4de], [-14.8, P.orange], [-14.4, P.gold]]) { cyl(0.05, 0.07, 0.06, P.woodLo, tx, 1.61, -9.85); cyl(0.09, 0.04, 0.16, c, tx, 1.67, -9.85); }
      box(1.7, 0.95, 0.06, P.ink, -10, 1.15, -9.94);
      dyn.tv = dmesh(new THREE.PlaneGeometry(1.56, 0.82), new THREE.MeshBasicMaterial({ color: P.screen }), -10, 1.62, -9.9, 0);
    });
    place(-10, -9.5, 0, () => { shadow(0, 0, 1.6, 0.6); box(1.5, 0.45, 0.45, P.white, 0, 0, 0); box(0.36, 0.06, 0.24, P.ink, -0.3, 0.45, 0); box(0.12, 0.04, 0.08, P.teal, 0.3, 0.45, 0.05); });
    rug(-12, -4.5, 4.4, 3.2, '#6a4ab8', '#7b5ad0', '#ffd23f');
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
      dyn.arcade = dmesh(new THREE.PlaneGeometry(0.6, 0.45), new THREE.MeshBasicMaterial({ color: 0x3ff0ff }), 0, 1.25, 0.385);
    });
    // Foosball.
    place(-14.4, -2.5, 0, () => {
      shadow(0, 0, 1.3, 0.8);
      box(1.2, 0.3, 0.7, 0x1f8a6a, 0, 0.55, 0); box(1.24, 0.06, 0.74, P.woodLo, 0, 0.85, 0);
      for (const [a, b] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) box(0.07, 0.55, 0.07, P.woodLo, a * 0.52, 0, b * 0.28);
      for (let i = 0; i < 4; i++) { box(0.03, 0.03, 1.0, P.grey, -0.42 + i * 0.28, 0.8, 0); box(0.06, 0.12, 0.05, i % 2 ? P.red : P.blue, -0.42 + i * 0.28, 0.68, 0); }
    });
    beanbag(-10.7, -7.9, P.purple); beanbag(-9.3, -7.9, P.yellow); beanbag(-15.2, -9.1, P.orange);
    plant(-15.5, -1.6, 1.1); plant(-8.5, -1.6, 1); tallPlant(-8.5, -9.4); lamp(-15.5, -8);
  }

  function buildWar() {
    inGroup('mount_N', () => {
      box(4.6, 2.1, 0.08, P.ink, -3, 0.55, -9.94);
      boardTex = canvasTex(96, 48, () => {}); paintBoard();
      dmesh(new THREE.PlaneGeometry(4.4, 2.0), new THREE.MeshBasicMaterial({ map: boardTex }), -3, 1.6, -9.89);
      // Windows to the city on both sides of the screen.
      for (const wx of [-6.8, 0.6]) { box(2.2, 1.6, 0.06, P.frame, wx, 0.9, -9.95); dmesh(new THREE.PlaneGeometry(2.0, 1.4), skyWindowMat(), wx, 1.7, -9.91); box(0.05, 1.4, 0.07, P.frame, wx, 1.0, -9.92); }
    });
    rug(-3, -5.6, 7.4, 3.6, '#c9a26b', '#e8cfa0', '#26305a');
    place(-3, -5.6, 0, () => {
      shadow(0, 0, 6.2, 2);
      box(6, 0.08, 1.8, P.wood, 0, 0.72, 0); box(5.4, 0.72, 0.3, P.woodLo, 0, 0, 0);
      for (let i = 0; i < 6; i++) { box(0.3, 0.01, 0.22, 0xffffff, -2.5 + i, 0.8, -0.45); box(0.3, 0.01, 0.22, 0xffffff, -2.5 + i, 0.8, 0.45); }
      box(0.3, 0.05, 0.3, P.greyLo, 0, 0.8, 0); cyl(0.05, 0.05, 0.12, P.teal, 1.2, 0.8, 0.1, 6);
      cyl(0.08, 0.12, 0.06, P.woodLo, 1.5, 0.8, -0.4, 8); cyl(0.015, 0.015, 0.14, P.gold, 1.5, 0.86, -0.4, 4); orb(0.17, 0x3d8bfd, 1.5, 1.12, -0.4, 1); orb(0.08, P.green, 1.57, 1.17, -0.31, 0); orb(0.07, P.green, 1.42, 1.05, -0.28, 0);
    });
    for (let i = 0; i < 6; i++) { chair(-5.5 + i, -6.9, 0); chair(-5.5 + i, -4.3, PI); }
    // Whiteboard / flipchart for the Reviewer.
    place(-7.3, -7.5, E, () => {
      shadow(0, 0, 1.6, 0.5);
      for (const sx of [-0.65, 0.65]) { box(0.05, 1.0, 0.05, P.greyLo, sx, 0, 0); box(0.3, 0.04, 0.4, P.greyLo, sx, 0, 0); }
      box(1.5, 0.95, 0.05, P.grey, 0, 0.95, 0); box(1.42, 0.87, 0.02, 0xffffff, 0, 0.99, 0.03);
      box(0.8, 0.03, 0.01, P.red, -0.2, 1.65, 0.05); box(1.0, 0.03, 0.01, P.blue, -0.1, 1.5, 0.05); box(0.5, 0.03, 0.01, P.ink, -0.35, 1.35, 0.05);
      box(0.22, 0.2, 0.01, P.yellow, 0.4, 1.15, 0.05); box(0.22, 0.2, 0.01, 0xff9fc4, 0.12, 1.15, 0.05); box(0.22, 0.2, 0.01, P.teal, 0.45, 1.45, 0.05);
    });
    plant(-7.4, -1.6, 1); plant(1.4, -1.6, 1); tallPlant(1.4, -9.4); tallPlant(-7.4, -9.4);
    place(1.3, -5.6, 0, () => { box(0.5, 0.9, 1.6, P.white, 0, 0, 0); box(0.3, 0.25, 0.3, P.ink, 0, 0.9, 0.3); });
  }
  let _skyWin;
  function skyWindowMat() { return _skyWin || (_skyWin = new THREE.MeshBasicMaterial({ color: 0xbfe6ff })); }

  function buildDir() {
    inGroup('mount_N', () => { wallArt(6.7, 1.2, -9.95, 1.1, 0.8, 0, 3); wallArt(5.2, 1.5, -9.95, 0.6, 0.5, 0, 8); });
    rug(5, -5.2, 4.4, 3, '#d1495b', '#f3c677', '#26305a');
    place(5, -7.6, 0, () => {
      shadow(0, 0, 2.4, 1.1);
      box(2.2, 0.08, 1.0, P.woodLo, 0, 0.72, 0); box(2.1, 0.72, 0.08, P.woodLo, 0, 0, 0.45); box(0.08, 0.72, 0.9, P.woodLo, -1.05, 0, 0); box(0.08, 0.72, 0.9, P.woodLo, 1.05, 0, 0);
      box(0.8, 0.5, 0.05, P.ink, 0, 0.9, 0.25); dmesh(new THREE.PlaneGeometry(0.72, 0.42), new THREE.MeshBasicMaterial({ color: 0x3d8bfd }), 0, 1.15, 0.22, PI);
      box(0.08, 0.18, 0.08, P.greyLo, 0, 0.8, 0.25); box(0.5, 0.025, 0.15, P.offwhite, 0, 0.8, -0.15);
      cyl(0.06, 0.06, 0.14, P.gold, 0.8, 0.8, 0, 6); box(0.4, 0.01, 0.3, 0xffffff, -0.65, 0.8, -0.1);
      box(0.7, 0.14, 0.04, P.navy, 0, 0.55, 0.5); // name plate
    });
    chair(5, -8.55, 0, 0x5b3a22);
    // Karen's corner: armchair against the east wall and a side table with her laptop.
    armchair(7.2, -5.4, Wd, P.orange);
    place(7.25, -6.45, 0, () => { shadow(0, 0, 0.6, 0.6); cyl(0.26, 0.26, 0.04, P.woodLo, 0, 0.5, 0); cyl(0.04, 0.04, 0.5, P.greyLo, 0, 0, 0, 6); box(0.36, 0.02, 0.26, P.greyLo, 0, 0.54, 0); box(0.36, 0.22, 0.02, P.ink, 0.0, 0.56, -0.12); });
    armchair(4.3, -5.6, PI, P.teal); armchair(5.7, -5.6, PI, P.teal);
    // Binder shelf: one binder per spec, coloured by status (setBooks).
    // Open bookcase (back, sides, top and four shelves) so the books show from the front.
    place(3.2, -9.6, 0, () => {
      shadow(0, 0, 1.9, 0.5);
      box(1.8, 1.8, 0.04, P.woodLo, 0, 0, -0.18);
      box(0.06, 1.8, 0.4, P.wood, -0.87, 0, 0); box(0.06, 1.8, 0.4, P.wood, 0.87, 0, 0);
      box(1.8, 0.06, 0.4, P.wood, 0, 1.74, 0); box(1.8, 0.16, 0.4, P.wood, 0, 0, 0);
      for (let r = 1; r < 4; r++) box(1.7, 0.04, 0.38, P.wood, 0, 0.12 + r * 0.42, 0.01);
    });
    dyn.binders = new THREE.Group(); scene.add(dyn.binders); paintBinders();
    // Trophy pedestal.
    place(7.5, -9.5, 0, () => { box(0.4, 0.9, 0.4, P.white, 0, 0, 0); cyl(0.08, 0.12, 0.08, P.woodLo, 0, 0.9, 0); cyl(0.14, 0.06, 0.24, P.gold, 0, 0.98, 0); box(0.3, 0.05, 0.05, P.gold, 0, 1.12, 0); });
    plant(2.5, -1.6, 1.2); plant(7.5, -1.6, 1); lamp(2.6, -6.4);
    // The office dog's bed.
    place(PET_BED[0], PET_BED[1], 0, () => {
      shadow(0, 0, 1.0, 0.8);
      box(0.9, 0.08, 0.7, 0x24303f, 0, 0, 0);
      box(0.9, 0.16, 0.1, 0x2f4858, 0, 0.08, -0.3); box(0.9, 0.16, 0.1, 0x2f4858, 0, 0.08, 0.3);
      box(0.1, 0.16, 0.5, 0x2f4858, -0.4, 0.08, 0); box(0.1, 0.16, 0.5, 0x2f4858, 0.4, 0.08, 0);
      box(0.72, 0.06, 0.52, 0xf1e4c8, 0, 0.08, 0);
    });
  }
  // Bookshelf: first one binder per spec (coloured by status), then real books filling every shelf —
  // varied spines, heights and widths, an occasional one leaning against the side.
  const BOOK_COLORS = [0x8c2f39, 0x2f4858, 0x33658a, 0x6b4226, 0x3e5641, 0xb08d57, 0x55433b, 0x7a3b69, 0x1f3a5f, 0xa44a3f, 0x4f5d2f, 0xd9c5a0, 0x2b2d42];
  function paintBinders() {
    if (!dyn.binders) return;
    for (const m of [...dyn.binders.children]) { m.geometry.dispose(); dyn.binders.remove(m); }
    const order = ['Approved', 'Draft', 'In review', 'Implemented', 'Obsolete'];
    const col = { Approved: 0x6fb3ec, Implemented: 0x58c25a, Draft: 0xffd23f, 'In review': 0xa678f0, Obsolete: 0xa3aaba };
    const binders = [];
    for (const k of order) for (let i = 0; i < (bookCounts[k] || 0); i++) binders.push(col[k]);
    for (const [k, n] of Object.entries(bookCounts)) if (!order.includes(k)) for (let i = 0; i < n; i++) binders.push(0xe07a52);
    const byColor = new Map();
    const add = (c, g) => { if (!byColor.has(c)) byColor.set(c, []); byColor.get(c).push(g); };
    const left = 3.2 - 0.82, right = 3.2 + 0.82, z = -9.58;
    let n = 0; // deterministic "random" so the shelf looks the same on every load
    const rnd = () => { n++; const x = Math.sin(n * 12.9898) * 43758.5453; return x - Math.floor(x); };
    let bi = 0;
    for (let row = 0; row < 4; row++) {
      const y0 = 0.16 + row * 0.42;
      let x = left;
      while (x < right - 0.06) {
        if (bi < binders.length) {
          const h = 0.32 + ((bi * 7) % 3) * 0.02; const w = 0.075;
          const g = new THREE.BoxGeometry(w, h, 0.3); g.translate(x + w / 2, y0 + h / 2, z); add(binders[bi], g);
          x += w + 0.008; bi++; continue;
        }
        if (rnd() < 0.06) { x += 0.08 + rnd() * 0.1; continue; } // a small gap now and then
        const w = 0.045 + rnd() * 0.05; const h = 0.24 + rnd() * 0.12; const d = 0.2 + rnd() * 0.08;
        if (x + w > right) break;
        const c = BOOK_COLORS[Math.floor(rnd() * BOOK_COLORS.length)];
        const g = new THREE.BoxGeometry(w, h, d);
        if (rnd() < 0.05 && x + w + 0.12 < right) { g.translate(0, h / 2, 0); g.rotateZ(-0.35); g.translate(x + 0.06, y0, z); x += 0.16; add(c, g); continue; }
        g.translate(x + w / 2, y0 + h / 2, z); add(c, g);
        // A light band on some spines, like a title label.
        if (rnd() < 0.45) { const lb = new THREE.BoxGeometry(w * 0.7, 0.03, 0.005); lb.translate(x + w / 2, y0 + h * 0.7, z + d / 2 + 0.003); add(0xe9dfc8, lb); }
        x += w + 0.004;
      }
    }
    for (const [c, geoms] of byColor) dyn.binders.add(new THREE.Mesh(mergeGeoms(geoms), lam(c)));
  }

  function buildKitchen() {
    inGroup('mount_N', () => { for (let i = 0; i < 5; i++) { box(0.95, 0.7, 0.35, P.white, 8.9 + i, 1.75, -9.8); box(0.15, 0.03, 0.02, P.greyLo, 8.9 + i, 2.0, -9.61); } wallArt(14.3, 1.5, -9.95, 0.7, 0.6, 0, 12); });
    place(11, -9.6, 0, () => {
      shadow(0, 0.2, 5.2, 0.8);
      box(5, 0.86, 0.6, P.white, 0, 0, 0); box(5.06, 0.05, 0.64, 0xc9d0da, 0, 0.86, 0);
      for (let i = 0; i < 5; i++) box(0.02, 0.6, 0.01, P.grey, -2 + i, 0.15, 0.3);
      box(0.7, 0.03, 0.4, P.greyLo, -1.5, 0.89, 0); box(0.04, 0.25, 0.04, P.grey, -1.5, 0.91, -0.18); box(0.04, 0.04, 0.18, P.grey, -1.5, 1.14, -0.1);
      box(0.36, 0.5, 0.34, P.black, 0.5, 0.91, -0.05); box(0.1, 0.04, 0.02, P.red, 0.55, 1.3, 0.13); cyl(0.04, 0.04, 0.08, 0xffffff, 0.45, 0.91, 0.15, 6);
      cyl(0.18, 0.1, 0.1, 0xf4f4f0, 1.4, 0.91, 0); orb(0.06, P.red, 1.36, 1.03, 0); orb(0.06, P.yellow, 1.45, 1.04, 0.03); orb(0.05, P.green, 1.4, 1.06, -0.05);
      cyl(0.08, 0.1, 0.22, P.teal, 2.1, 0.91, 0, 8);
    });
    place(13.9, -9.55, 0, () => { shadow(0, 0, 0.5, 0.5); box(0.4, 1.0, 0.4, P.white, 0, 0, 0); cyl(0.17, 0.17, 0.45, 0x6fc3f0, 0, 1.0, 0, 8); box(0.1, 0.06, 0.06, P.blue, 0, 0.7, 0.21); });
    place(15.3, -9.45, 0, () => { shadow(0, 0, 1.0, 0.8); box(0.95, 2.0, 0.75, 0xe9edf3, 0, 0, 0); box(0.93, 0.02, 0.01, P.grey, 0, 1.3, 0.38); box(0.04, 0.5, 0.04, P.greyLo, 0.38, 1.4, 0.4); box(0.04, 0.4, 0.04, P.greyLo, 0.38, 0.6, 0.4); box(0.1, 0.1, 0.01, P.red, -0.2, 1.6, 0.38); box(0.1, 0.1, 0.01, P.yellow, 0, 1.75, 0.38); });
    place(11.5, -5.5, 0, () => {
      shadow(0, 0, 4.6, 1.3);
      box(4.5, 0.08, 1.2, P.wood, 0, 0.74, 0); for (const sx of [-2.1, 2.1]) { box(0.08, 0.74, 1.0, P.woodLo, sx, 0, 0); }
      cyl(0.2, 0.12, 0.1, 0xf4f4f0, 0, 0.82, 0); orb(0.07, P.red, -0.05, 0.95, 0); orb(0.07, P.yellow, 0.07, 0.96, 0.04); orb(0.06, P.green, 0.02, 0.98, -0.07);
      cyl(0.04, 0.04, 0.1, 0xffffff, -1.3, 0.82, 0.3, 6); cyl(0.04, 0.04, 0.1, P.teal, 1.2, 0.82, -0.3, 6);
    });
    for (const sx of [10, 11.5, 13]) for (const sz of [-6.6, -4.5]) place(sx, sz, 0, () => { shadow(0, 0, 0.45, 0.45); cyl(0.2, 0.2, 0.06, P.yellow, 0, 0.66, 0, 10); cyl(0.03, 0.03, 0.66, P.greyLo, 0, 0, 0, 6); cyl(0.16, 0.16, 0.03, P.greyLo, 0, 0.22, 0, 10); });
    plant(8.5, -1.6, 1.1); plant(15.5, -1.6, 1.2); tallPlant(8.6, -7.2);
  }

  function buildLab() {
    const ledOn = [new THREE.MeshBasicMaterial({ color: 0x58e06a }), new THREE.MeshBasicMaterial({ color: 0xffd23f }), new THREE.MeshBasicMaterial({ color: 0x2a3040 })];
    dyn.ledMats = ledOn; const ledGeo = new THREE.BoxGeometry(0.02, 0.05, 0.08);
    for (const z of [3, 4.1, 5.2, 6.3]) {
      place(-15.55, z, 0, () => {
        shadow(0, 0, 0.9, 1.0);
        box(0.85, 2.2, 0.95, 0x2f3547, 0, 0, 0); box(0.02, 2.0, 0.85, 0x1f2433, 0.43, 0.1, 0);
        for (let r = 0; r < 8; r++) for (let c = 0; c < 3; c++) { const m = new THREE.Mesh(ledGeo, ledOn[(r + c) % 3]); m.position.set(0.445, 0.3 + r * 0.23, -0.3 + c * 0.12); m.updateMatrix(); m.applyMatrix4(M); scene.add(m); dyn.leds.push(m); }
      });
    }
    place(-15.4, 8.3, 0, () => { cyl(0.04, 0.05, 1.9, P.greyLo, 0, 0, 0, 6); box(0.4, 0.06, 0.4, P.ink, 0, 0, 0); });
    dyn.lamp = dmesh(new THREE.BoxGeometry(0.34, 0.4, 0.34), new THREE.MeshBasicMaterial({ color: 0x8a90a0 }), -15.4, 2.1, 8.3);
    rug(-11.5, 7.2, 4.2, 2.6, '#2b8f84', '#7fd8cf', '#ffffff');
    place(-11.5, 6.5, 0, () => {
      shadow(0, 0, 3.1, 1.1);
      box(3, 0.08, 1, 0xe9edf3, 0, 0.86, 0); for (const [a, b] of [[-1.4, -0.42], [1.4, -0.42], [-1.4, 0.42], [1.4, 0.42]]) box(0.06, 0.86, 0.06, P.grey, a, 0, b);
      box(2.9, 0.04, 0.9, P.grey, 0, 0.25, 0);
      box(0.7, 0.45, 0.05, P.ink, -0.7, 1.0, -0.3); box(0.5, 0.36, 0.05, P.ink, 0.3, 1.0, -0.3);
      box(0.12, 0.22, 0.02, P.ink, 0.9, 0.94, 0); box(0.12, 0.22, 0.02, P.ink, 1.1, 0.94, 0.05); box(0.3, 0.12, 0.2, P.orange, -1.25, 0.94, 0.1);
      box(0.5, 0.025, 0.15, P.offwhite, -0.5, 0.94, 0.2);
    });
    inGroup('main', () => {
      const s1 = screenMesh('lab', 0.62, 0.38, -12.2, 1.23, 6.23);
      const s2 = screenMesh('labB', 0.42, 0.28, -11.2, 1.2, 6.23); s2.material.color.setHex(0x7ed957);
      void s1;
    });
    chair(-11.5, 7.6, PI); chair(-10.4, 7.6, PI);
    // Device test wall.
    place(-9.5, 3.5, Wd, () => { shadow(0, 0, 1.8, 0.5); box(1.8, 1.4, 0.4, P.offwhite, 0, 0, 0); for (let i = 0; i < 6; i++) box(0.16, 0.3, 0.03, i % 2 ? P.ink : 0x3a3f55, -0.7 + i * 0.28, 1.05, 0.2); for (let i = 0; i < 4; i++) box(0.26, 0.2, 0.03, P.ink, -0.6 + i * 0.4, 0.6, 0.2); });
    box(2.4, 0.01, 0.1, P.yellow, -12.5, 0.005, 4.3);
    plant(-9.5, 9.4, 1.1); plant(-15.5, 1.6, 1); tallPlant(-13.2, 9.4);
  }

  function buildOpen() {
    for (const [id, d] of Object.entries(DESKS)) desk(d.x, d.z, id);
    DECO_DESKS.forEach(([x, z], i) => desk(x, z, 'deco' + i));
    // Central planter with a tree and yellow cushions.
    place(-2.5, 5.5, 0, () => {
      shadow(0, 0, 3.3, 2.5);
      box(3, 0.55, 2.2, P.wood, 0, 0, 0); box(2.8, 0.03, 2.0, 0x6b4a2a, 0, 0.55, 0);
      for (let i = 0; i < 10; i++) orb(0.18, i % 2 ? P.leaf : P.leafHi, -1.1 + (i % 5) * 0.55, 0.65, i < 5 ? -0.6 : 0.6);
      cyl(0.1, 0.14, 1.6, P.woodLo, 0, 0.55, 0, 6);
      orb(1.0, P.leafLo, 0, 2.5, 0, 1); orb(0.8, P.leaf, -0.3, 2.85, 0.2, 1); orb(0.6, P.leaf, 0.4, 2.9, -0.2, 1); orb(0.4, P.leafHi, -0.1, 3.3, 0.1, 1);
      for (const [cx, cz, rot] of [[-1.8, -0.5, 0], [-1.8, 0.5, 0], [1.8, -0.5, 0], [1.8, 0.5, 0], [-0.7, 1.4, 1], [0.7, 1.4, 1]]) box(rot ? 0.7 : 0.5, 0.18, rot ? 0.5 : 0.7, P.yellow, cx, 0, cz);
    });
    // Investigator's reference shelf.
    place(-4.5, 9.55, PI, () => { shadow(0, 0, 1.3, 0.5); box(1.2, 1.5, 0.35, P.wood, 0, 0, 0); for (let r = 0; r < 3; r++) { box(1.1, 0.03, 0.33, P.woodLo, 0, 0.1 + r * 0.45, 0.01); for (let k = 0; k < 9; k++) box(0.08, 0.3, 0.25, [P.red, P.blue, P.yellow, P.teal, P.purple, P.orange][(k + r) % 6], -0.45 + k * 0.11, 0.14 + r * 0.45, 0.02); } });
    // Printer + water cooler + plants.
    place(3.4, 9.4, 0, () => { shadow(0, 0, 0.8, 0.6); box(0.7, 0.8, 0.5, P.offwhite, 0, 0, 0); box(0.6, 0.15, 0.4, P.grey, 0, 0.8, 0); box(0.4, 0.02, 0.3, 0xffffff, 0, 0.95, 0); });
    tallPlant(-8.5, 1.6); tallPlant(3.5, 1.6); plant(-8.5, 9.4, 1.2); plant(0, 9.4, 1); plant(-1, 1.6, 0.9);
    inGroup('mount_S', () => { wallArt(-6.8, 1.2, 9.95, 1.2, 0.8, PI, 21); wallArt(1.5, 1.3, 9.95, 0.9, 0.7, PI, 22); });
  }

  function buildRecep() {
    // Wooden feature wall with the neon sign (lowered when it hides the room).
    addCutaway('F_recep', [0, -1]);
    inGroup('wall_F_recep', () => { box(1.9, 2.4, 0.2, P.wood, 5.15, 0, 1.35); for (let y = 0.3; y < 2.4; y += 0.3) box(1.92, 0.02, 0.21, P.woodLo, 5.15, y, 1.35); });
    inGroup('mount_F_recep', () => { neonSign('STRATIS', '#3ff0ff', 5.15, 1.7, 1.47, 0, 0.027); });
    rug(7, 7.6, 3, 2.4, '#22b5a5', '#7fd8cf', '#ffffff');
    place(7, 5.6, 0, () => {
      shadow(0, 0, 2.8, 1.1);
      box(2.6, 1.0, 0.25, P.wood, 0, 0, 0.35); box(2.7, 0.06, 0.45, 0xf4efe6, 0, 1.0, 0.3); box(0.25, 1.0, 0.9, P.wood, -1.2, 0, 0);
      box(2.4, 0.06, 0.6, P.woodLo, 0, 0.74, -0.1); box(0.6, 0.4, 0.05, P.ink, 0.2, 0.8, -0.1); box(0.3, 0.02, 0.2, 0xffffff, -0.6, 0.8, -0.1);
      for (let y = 0.15; y < 0.95; y += 0.2) box(2.62, 0.02, 0.02, P.woodLo, 0, y, 0.48);
    });
    chair(7.2, 4.8, 0);
    for (const [x, z, rot] of [[4.7, 7.2, E], [4.7, 8.2, E], [9.3, 7.2, Wd], [9.3, 8.2, Wd]]) armchair(x, z, rot, P.blue);
    place(9.3, 9.3, 0, () => { box(0.6, 0.45, 0.6, 0xe6b47c, 0, 0, 0); box(0.3, 0.02, 0.2, 0xffffff, 0, 0.45, 0); });
    tallPlant(4.5, 9.4); tallPlant(9.5, 3.2); plant(4.6, 4.5, 1.1); plant(8.2, 9.5, 0.9);
  }

  function buildLounge() {
    rug(13, 6.6, 4.4, 3.6, '#26305a', '#ffd23f', '#22b5a5');
    place(13, 2.0, 0, () => {
      shadow(0, 0, 2.2, 0.6);
      box(2.1, 0.45, 0.5, P.wood, 0, 0, 0); box(1.8, 0.95, 0.06, P.ink, 0, 0.6, 0); box(0.3, 0.15, 0.25, P.ink, 0, 0.45, 0);
      const t = canvasTex(32, 16, (g) => { g.fillStyle = '#8fd0ff'; g.fillRect(0, 0, 32, 8); g.fillStyle = '#7cc85a'; g.fillRect(0, 8, 32, 8); g.fillStyle = '#4f9a3c'; g.fillRect(4, 6, 10, 4); g.fillRect(18, 5, 8, 5); g.fillStyle = '#fff3a6'; g.fillRect(25, 2, 3, 3); g.fillStyle = '#ffffff'; g.fillRect(6, 2, 5, 1); });
      dmesh(new THREE.PlaneGeometry(1.7, 0.85), new THREE.MeshBasicMaterial({ map: t }), 0, 1.08, 0.035);
    });
    place(13, 6.5, 0, () => { shadow(0, 0, 1.7, 0.9); box(1.6, 0.36, 0.8, 0xe6b47c, 0, 0, 0); box(0.3, 0.02, 0.2, 0xffffff, -0.4, 0.36, 0); cyl(0.06, 0.06, 0.12, P.teal, 0.3, 0.36, 0, 6); });
    sofa(13, 8.85, PI, 2.4, P.navy);
    armchair(10.8, 5.5, E, P.teal); armchair(15.2, 5.5, Wd, P.orange);
    beanbag(11, 9, P.purple); beanbag(15.2, 9, P.yellow);
    place(15.75, 3.0, Wd, () => { shadow(0, 0, 1.4, 0.5); box(1.3, 1.8, 0.35, P.wood, 0, 0, 0); for (let r = 0; r < 4; r++) { box(1.2, 0.03, 0.33, P.woodLo, 0, 0.1 + r * 0.42, 0.01); for (let k = 0; k < 10; k++) box(0.08, 0.28, 0.25, [P.red, P.blue, P.yellow, P.teal, P.purple, 0xf4f4f0][(k * 3 + r) % 6], -0.5 + k * 0.11, 0.14 + r * 0.42, 0.02); } });
    plant(10.5, 1.6, 1.2); plant(15.5, 9.5, 1.3); tallPlant(15.5, 1.6); lamp(10.5, 9.4);
  }

  function buildCorridor() {
    plant(-15.6, 0, 0.9); plant(15.6, 0, 0.9);
  }

  // ------------------------------------------------------------------ people
  function limb(w, h, d, color, x, y, parent) {
    const pivot = new THREE.Group(); pivot.position.set(x, y, 0); parent.add(pivot);
    const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), lam(color)); m.position.y = -h / 2; pivot.add(m); return pivot;
  }
  function cb(w, h, d, color, x, y, z, parent) { const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), lam(color)); m.position.set(x, y + h / 2, z); parent.add(m); return m; }
  const LOOKS = {
    triage:       { skin: 0xf2c39a, hair: 0x4a2f1e, shirt: 0xc9a06a, legs: 0x4b3b2a },
    autoimpl:     { skin: 0xc98d62, hair: 0x2a2a33, shirt: 0xff8c42, legs: 0x33507f },
    investigator: { skin: 0xf2c39a, hair: 0x7a4520, shirt: 0x2fa36b, legs: 0x3a3f55 },
    reviewer:     { skin: 0xc98d62, hair: 0x1f1f27, shirt: 0xf4f4f0, legs: 0x3a3f55 },
    specwriter:   { skin: 0xf2c39a, hair: 0xd0892f, shirt: 0x8a5cd6, legs: 0x3a3f55 },
    ceo:          { skin: 0xe8b48c, hair: 0x2b2220, shirt: 0x17171c, legs: 0x5b6270 }, // black t-shirt, grey shorts
    sprint:       { skin: 0xf2c39a, hair: 0x3b2a1e, shirt: 0x14a3c7, legs: 0x2b2f3d },
    taskwriter:   { skin: 0xc98d62, hair: 0x6a2c4a, shirt: 0xff6fa1, legs: 0x3a3f55 },
    implementer:  { skin: 0xf2c39a, hair: 0x22232b, shirt: 0x5b6478, legs: 0x2b2f3d },
    ecosystem:    { skin: 0xe8b48c, hair: 0x5a3a1e, shirt: 0x2f80ed, legs: 0x3a3f55 },
    qamatrix:     { skin: 0xc98d62, hair: 0x1f1f27, shirt: 0xf4f4f0, legs: 0x2b2f3d },
    qaauto:       { skin: 0xf2c39a, hair: 0xb5651d, shirt: 0xbfe6f7, legs: 0x2b2f3d },
    hours:        { skin: 0xe8b48c, hair: 0x2a2a33, shirt: 0xffd23f, legs: 0x3a3f55 },
    planner:      { skin: 0xf2c39a, hair: 0x4a2a1a, shirt: 0xff9f1c, legs: 0x2b2f3d },
  };
  function buildPerson(id) {
    const L = LOOKS[id];
    const root = new THREE.Group(); scene.add(root);
    const body = new THREE.Group(); root.add(body);
    const legL = limb(0.22, 0.7, 0.24, L.legs, -0.14, 0.7, body), legR = limb(0.22, 0.7, 0.24, L.legs, 0.14, 0.7, body);
    [legL, legR].forEach((l) => cb(0.24, 0.1, 0.3, 0x22252e, 0, -0.72, 0.03, l));
    cb(0.6, 0.7, 0.36, L.shirt, 0, 0.68, 0, body);
    const armL = limb(0.16, 0.6, 0.18, L.shirt, -0.39, 1.35, body), armR = limb(0.16, 0.6, 0.18, L.shirt, 0.39, 1.35, body);
    [armL, armR].forEach((a) => cb(0.16, 0.12, 0.18, L.skin, 0, -0.72, 0, a));
    const head = new THREE.Group(); head.position.y = 1.38; body.add(head);
    cb(0.5, 0.48, 0.48, L.skin, 0, 0, 0, head); cb(0.52, 0.14, 0.5, L.hair, 0, 0.4, 0, head); cb(0.52, 0.3, 0.1, L.hair, 0, 0.18, -0.21, head);
    cb(0.07, 0.07, 0.02, P.ink, -0.11, 0.24, 0.25, head); cb(0.07, 0.07, 0.02, P.ink, 0.11, 0.24, 0.25, head); cb(0.12, 0.03, 0.02, 0xc0705a, 0, 0.1, 0.25, head);
    if (id === 'triage') { cb(0.8, 0.04, 0.8, 0x5a3e27, 0, 0.48, 0, head); cb(0.52, 0.2, 0.52, 0x5a3e27, 0, 0.52, 0, head); cb(0.54, 0.05, 0.54, P.ink, 0, 0.54, 0, head); cb(0.62, 0.3, 0.38, 0xb38a55, 0, 0.6, 0, body); }
    if (id === 'autoimpl') { cb(0.58, 0.2, 0.58, P.yellow, 0, 0.46, 0, head); cb(0.58, 0.04, 0.2, P.yellow, 0, 0.46, 0.34, head); cb(0.62, 0.1, 0.38, 0xd7ff4a, 0, 0.95, 0, body); cb(0.62, 0.05, 0.38, 0xd7ff4a, 0, 0.8, 0, body); }
    if (id === 'investigator') { cb(0.54, 0.05, 0.03, P.ink, 0, 0.25, 0.26, head); cb(0.07, 0.28, 0.07, P.woodLo, 0, -0.92, 0.05, armR); const lens = cb(0.22, 0.22, 0.04, 0xbde8ff, 0, -1.12, 0.05, armR); void lens; }
    if (id === 'reviewer') { cb(0.54, 0.05, 0.03, P.ink, 0, 0.25, 0.26, head); cb(0.09, 0.42, 0.02, P.red, 0, 0.9, 0.19, body); }
    if (id === 'specwriter') { cb(0.58, 0.08, 0.58, 0x5b3a8f, 0.04, 0.48, 0, head); cb(0.2, 0.06, 0.2, 0x5b3a8f, 0.12, 0.56, 0, head); cb(0.04, 0.04, 0.28, P.yellow, 0.27, 0.3, 0, head); }
    if (id === 'sprint') { cb(0.3, 0.4, 0.04, P.woodLo, 0, -0.95, 0.12, armL); cb(0.24, 0.3, 0.01, 0xffffff, 0, -0.9, 0.145, armL); cb(0.1, 0.03, 0.02, P.greyLo, 0, -0.58, 0.15, armL); }
    if (id === 'taskwriter') { cb(0.22, 0.3, 0.06, P.yellow, 0, -0.95, 0.12, armR); cb(0.02, 0.3, 0.07, P.red, -0.1, -0.95, 0.12, armR); }
    if (id === 'implementer') { cb(0.6, 0.05, 0.12, P.ink, 0, 0.5, 0, head); cb(0.06, 0.18, 0.16, P.ink, -0.28, 0.24, 0, head); cb(0.06, 0.18, 0.16, P.ink, 0.28, 0.24, 0, head); cb(0.34, 0.03, 0.24, 0x9aa3b5, 0, -0.9, 0.15, armL); }
    if (id === 'ecosystem') { const gl = new THREE.Mesh(new THREE.IcosahedronGeometry(0.13, 1), lam(0x3d8bfd)); gl.position.set(0, -0.98, 0.14); armR.add(gl); cb(0.16, 0.06, 0.16, P.green, 0, -0.95, 0.14, armR); }
    if (id === 'qamatrix') { cb(0.62, 0.12, 0.38, P.teal, 0, 1.25, 0, body); cb(0.22, 0.3, 0.03, P.white, 0, -0.95, 0.12, armL); cb(0.16, 0.02, 0.01, P.green, 0, -0.85, 0.14, armL); cb(0.16, 0.02, 0.01, P.green, 0, -0.95, 0.14, armL); }
    if (id === 'qaauto') { cb(0.56, 0.08, 0.04, P.yellow, 0, 0.22, 0.26, head); cb(0.62, 0.12, 0.38, 0x0891b2, 0, 1.25, 0, body); }
    if (id === 'hours') { cb(0.2, 0.2, 0.03, 0xffffff, 0, 1.05, 0.19, body); cb(0.02, 0.08, 0.01, P.ink, 0, 1.13, 0.205, body); cb(0.06, 0.02, 0.01, P.ink, 0.03, 1.14, 0.205, body); cb(0.18, 0.05, 0.2, P.ink, 0, -0.78, 0, armL); }
    if (id === 'planner') { cb(0.52, 0.42, 0.14, 0x4a2a1a, 0, 0.0, -0.22, head); cb(0.3, 0.4, 0.04, P.woodLo, 0, -0.95, 0.12, armL); cb(0.24, 0.3, 0.01, 0xffffff, 0, -0.9, 0.145, armL); cb(0.18, 0.03, 0.01, 0xff9f1c, 0, -0.82, 0.15, armL); }
    // Adrian, casual: short sleeves and shorts (skin on forearms and shins).
    if (id === 'ceo') { [armL, armR].forEach((a) => cb(0.17, 0.36, 0.19, L.skin, 0, -0.6, 0, a)); [legL, legR].forEach((l) => cb(0.23, 0.34, 0.25, L.skin, 0, -0.62, 0, l)); }
    const mug = cb(0.12, 0.14, 0.12, 0xffffff, 0, -0.84, 0.1, armR); mug.visible = false;
    const paddle = cb(0.05, 0.26, 0.24, P.red, 0, -0.92, 0.1, armR); paddle.visible = false;
    const pad = cb(0.32, 0.06, 0.14, P.ink, 0.39, -0.8, 0.22, armL); pad.visible = false;
    // Karen's tablet: she takes it out while she works.
    let tablet = null;
    if (id === 'planner') { tablet = new THREE.Group(); tablet.position.set(0.2, -0.84, 0.16); armL.add(tablet); cb(0.36, 0.03, 0.27, P.ink, 0, 0, 0, tablet); cb(0.31, 0.01, 0.22, 0x7fd1ff, 0, 0.03, 0, tablet); tablet.visible = false; }
    root.scale.setScalar(0.82);
    return { root, body, legL, legR, armL, armR, head, mug, paddle, pad, tablet };
  }

  const chars = {};
  const START = { triage: 'coffee', autoimpl: 'pong1', investigator: 'pong2', reviewer: 'sofa1', specwriter: 'arm2', ceo: 'ceoDesk',
    sprint: 'home', taskwriter: 'home', implementer: 'home', ecosystem: 'home', qamatrix: 'home', qaauto: 'home', hours: 'home' };
  for (const id of SKILL_CHARS) START[id] = 'home';
  let selectHandler = null, selected = null;
  function makeChar(id) {
    const info = id === 'ceo' ? CEO : ROLES[id];
    const parts = buildPerson(id);
    const el = document.createElement('div'); el.className = 'who' + (id === 'ceo' ? ' ceo' : ''); el.dataset.char = id;
    el.innerHTML = `<div class="bubble idle"></div><div class="npill"><i class="pdot" style="background:${info.dot}"></i><span class="pname"></span><span class="prole"></span><span class="badge" hidden></span></div>`;
    el.querySelector('.pname').textContent = info.person || info.name;
    el.querySelector('.prole').textContent = info.title || '';
    el.addEventListener('click', (e) => { e.stopPropagation(); emitSelect(id); });
    labelsEl.appendChild(el);
    const s = id === 'ceo' ? CEO_DESK : START[id] === 'home' ? spotFor({ id }, 'home') : START[id] === 'desk' ? { room: 'open', pos: deskSeat(DESKS[id]), face: N, pose: 'sit', anim: 'typeSlow', via: DESKS[id].via } : ACTS[START[id]];
    parts.root.position.set(s.pos[0], 0, s.pos[1]);
    chars[id] = { id, parts, el, bubble: el.querySelector('.bubble'), badge: el.querySelector('.badge'), state: 'idle', text: '', path: [],
      spot: { key: START[id], ...s }, atGoal: true, wait: 3 + Math.random() * 5, stateT: 0, phase: Math.random() * 6, walking: false };
    if (id === 'ceo') chars[id].bubble.textContent = 'en su oficina';
  }
  function spotFor(c, key) {
    if (key === 'station') return { key, ...STATIONS[c.id] };
    if (key === 'ceoDesk') return { key, ...CEO_DESK };
    if (key === 'home') {
      const h = HOME[c.id];
      if (h === 'station') return { ...STATIONS[c.id], key, anim: 'typeSlow' };
      if (h) return { ...h, key, anim: 'typeSlow' };
      return { ...spotFor(c, 'desk'), key };
    }
    if (key === 'desk') { const d = DESKS[c.id]; return { key, room: 'open', pos: deskSeat(d), face: N, pose: 'sit', anim: 'typeSlow', via: d.via }; }
    return { key, ...ACTS[key] };
  }
  function goTo(c, spot) {
    const p = c.parts.root.position; const rf = roomAt(p.x, p.z); const pts = [];
    const back = c.spot && c.spot.via && c.atGoal ? [...c.spot.via].reverse() : [];
    if (rf === 'corr') pts.push([p.x, 0]);
    else { pts.push(...back, innerPt(rf)); if (rf !== spot.room) pts.push(corrPt(rf)); }
    if (rf !== spot.room) pts.push(corrPt(spot.room));
    pts.push(innerPt(spot.room), ...(spot.via || []), spot.pos);
    c.path = pts; c.spot = spot; c.atGoal = false;
  }
  const occupied = (key, except) => Object.values(chars).some((o) => o !== except && o.spot && o.spot.key === key);
  function pickIdle(c) {
    if (c.id === 'ceo') {
      if (!c.spot || c.spot.key !== 'ceoDesk') return 'ceoDesk';
      const free = CEO_ACTS.filter((k) => !occupied(k, c));
      return Math.random() < 0.6 || !free.length ? 'ceoDesk' : free[Math.floor(Math.random() * free.length)];
    }
    // Karen: lunch with Adrian. When she is not working, only ~30% of her time is in her armchair; the rest she plays,
    // gets a coffee, chats in the kitchen, rests in the lounge or strolls around (all stays last about the same).
    if (c.id === 'planner') {
      if (lunchTime()) { c.bubble.textContent = 'comiendo con Adrian'; return LUNCH.planner; }
      c.bubble.textContent = c.text || '…';
      const free = ['arcade', 'tv1', 'tv2', 'pong1', 'pong2', 'foos', 'walk1', 'walk2', 'walk3', 'water', 'coffee', 'fridge', 'stool3', 'sofa2', 'arm2']
        .filter((k) => !occupied(k, c) && k !== (c.spot && c.spot.key));
      return Math.random() < 0.3 || !free.length ? 'home' : free[Math.floor(Math.random() * free.length)];
    }
    // Skill characters live at their laptop: from there, 1 in 5 times they take a short break; after a break they go back.
    if (SKILL_CHARS.has(c.id)) {
      const atHome = c.spot && c.spot.key === 'home';
      if (!atHome || Math.random() < 0.8) return 'home';
    }
    const free = Object.keys(ACTS).filter((k) => !occupied(k, c) && !(lunchTime() && (k === LUNCH.ceo || k === LUNCH.planner)));
    const wts = free.map((k) => (ACTS[k].pair && occupied(ACTS[k].pair, c) ? 6 : k === (c.spot && c.spot.key) ? 0.2 : 1));
    if (DESKS[c.id]) { free.push('desk'); wts.push(1.5); }
    let r = Math.random() * wts.reduce((a, b) => a + b, 0);
    for (let i = 0; i < free.length; i++) { r -= wts[i]; if (r <= 0) return free[i]; }
    return DESKS[c.id] ? 'desk' : free[0];
  }
  // Adrian keeps a pomodoro on the wall clock: 25 min at his desk, then a 5-min active break (:25–:30 and
  // :55–:00) playing on the TV or the arcade machine, or making coffee in the kitchen. Breaks win over sessions.
  const CEO_BREAKS = [['tv1', 'pausa · videojuego'], ['tv2', 'pausa · videojuego'], ['arcade', 'pausa · maquinita'], ['coffee', 'pausa · preparando café']];
  const ceoOnBreak = () => new Date().getMinutes() % 30 >= 25;
  // Adrian and Karen always have lunch together at the kitchen bar.
  const LUNCH = { from: 14 * 60, to: 15 * 60, ceo: 'stool1', planner: 'stool2' };
  const lunchTime = () => { const d = new Date(); const m = d.getHours() * 60 + d.getMinutes(); return m >= LUNCH.from && m < LUNCH.to; };
  function ceoRhythm(c) {
    if (lunchTime()) {
      if (!c.spot || c.spot.key !== LUNCH.ceo) { goTo(c, spotFor(c, LUNCH.ceo)); c.bubble.textContent = 'comiendo con Karen'; }
    } else if (ceoOnBreak()) {
      if (c.spot && CEO_BREAKS.some(([k]) => k === c.spot.key)) return;
      const free = CEO_BREAKS.filter(([k]) => !occupied(k, c));
      const [key, label] = (free.length ? free : CEO_BREAKS)[Math.floor(Math.random() * (free.length || CEO_BREAKS.length))];
      goTo(c, spotFor(c, key)); c.bubble.textContent = label;
    } else if (!c.spot || c.spot.key !== 'ceoDesk') {
      goTo(c, spotFor(c, 'ceoDesk')); c.bubble.textContent = ceoInSession ? 'en sesión' : 'en su oficina';
    }
  }
  // ---------------------------------------------------------------- the office dog
  // Lies in its bed in Dirección about 65% of the time (45–85 s at a stretch); then walks to 2–3 places of the
  // office, sniffing a few seconds at each, and goes back to bed.
  const PET_SPOTS = [['corr', [-10, 0.2]], ['corr', [0, 0.2]], ['corr', [10, 0.2]], ['kitchen', [12, -3.2]], ['lounge', [12.4, 3.6]],
    ['recep', [5.6, 3.2]], ['open', [-2.5, 6.0]], ['war', [-2.2, -3.2]], ['games', [-11.5, -3.4]]];
  let pet = null;
  function makePet() {
    const dog = makeDog({ size: 1.0, color: 0x8b5a2b, collar: 0xff6fa1 }); // brown, pink collar
    dog.g.position.set(PET_BED[0], 0.05, PET_BED[1]); dog.g.rotation.y = 0.6;
    pet = { dog, state: 'bed', wait: 20 + Math.random() * 40, path: [], stops: [] };
  }
  function petRoute(x, z, room, pos) {
    const rf = roomAt(x, z); const pts = [];
    if (rf === 'corr') pts.push([x, 0.2]);
    else { pts.push(innerPt(rf)); if (rf !== room) pts.push(corrPt(rf)); }
    if (room !== 'corr') { if (rf !== room) pts.push(corrPt(room)); pts.push(innerPt(room)); }
    pts.push(pos);
    return pts;
  }
  function updatePet(dt, t) {
    if (!pet) return;
    const dg = pet.dog, p = dg.g.position;
    let moving = false;
    if (pet.path.length) {
      const [tx, tz] = pet.path[0]; const dx = tx - p.x, dz = tz - p.z, d = Math.hypot(dx, dz); const st = (reduced ? 6 : 1.5) * dt;
      if (d <= st) { p.x = tx; p.z = tz; pet.path.shift(); }
      else { p.x += dx / d * st; p.z += dz / d * st; dg.g.rotation.y = Math.atan2(dx, dz); moving = true; }
      if (!pet.path.length) {
        if (pet.state === 'home') { pet.state = 'bed'; pet.wait = 45 + Math.random() * 40; dg.g.rotation.y = Math.random() * PI * 2; }
        else { pet.state = 'sniff'; pet.wait = 2 + Math.random() * 3; }
      }
    } else {
      pet.wait -= dt;
      if (pet.wait <= 0) {
        if (pet.state === 'bed') {
          const pool = [...PET_SPOTS]; pet.stops = [];
          const n = 2 + Math.floor(Math.random() * 2);
          for (let i = 0; i < n && pool.length; i++) pet.stops.push(pool.splice(Math.floor(Math.random() * pool.length), 1)[0]);
        }
        const next = pet.stops.shift();
        if (next) { pet.state = 'walk'; pet.path = petRoute(p.x, p.z, next[0], next[1]); }
        else { pet.state = 'home'; pet.path = petRoute(p.x, p.z, 'dir', PET_BED); }
      }
    }
    // Pose: lying in bed, walking (trot) or standing and sniffing.
    const lying = pet.state === 'bed' && !moving;
    const tr = moving ? Math.sin(t * 16) * 0.6 * (reduced ? 0.4 : 1) : 0;
    if (lying) {
      dg.legs[0].rotation.x = dg.legs[1].rotation.x = -1.45; dg.legs[2].rotation.x = dg.legs[3].rotation.x = 1.45;
      p.y = PET_BED_Y - 0.17; dg.head.rotation.x = 0.35; dg.head.rotation.y = Math.sin(t * 0.3) * 0.15;
      dg.tail.rotation.z = Math.sin(t * 1.2) * 0.2;
    } else {
      dg.legs[0].rotation.x = tr; dg.legs[3].rotation.x = tr; dg.legs[1].rotation.x = -tr; dg.legs[2].rotation.x = -tr;
      p.y = 0.05 + (moving ? Math.abs(Math.sin(t * 16)) * 0.03 : 0);
      dg.head.rotation.x = pet.state === 'sniff' ? 0.45 + Math.sin(t * 6) * 0.1 : 0;
      dg.head.rotation.y = moving ? 0 : Math.sin(t * 1.3) * 0.3;
      dg.tail.rotation.z = Math.sin(t * (reduced ? 4 : 14)) * 0.6;
    }
  }
  const BADGE = { working: 'trabajando', failed: 'falló', success: 'listo', waiting: 'tu turno' };
  // Adrian: stays typing at his desk while an interactive Claude Code session is active.
  let ceoInSession = false;
  function setCeo(s) {
    const c = chars.ceo; if (!c) return;
    const on = !!(s && s.inSession);
    if (on === ceoInSession) return;
    ceoInSession = on;
    c.badge.hidden = !on; c.badge.textContent = on ? 'en sesión' : ''; c.badge.className = 'badge session';
    if (!ceoOnBreak()) c.bubble.textContent = on ? 'en sesión' : 'en su oficina';
  }
  function setState(id, state, text) {
    const c = chars[id]; if (!c) return;
    c.text = text || ''; c.bubble.textContent = c.text || '…'; c.bubble.className = 'bubble ' + state;
    c.badge.hidden = !BADGE[state]; c.badge.textContent = BADGE[state] || ''; c.badge.className = 'badge ' + state;
    c.el.title = (ROLES[id] ? ROLES[id].name : id) + ' — ' + (c.text || state);
    if (c.state === state) return;
    const prev = c.state; c.state = state; c.stateT = 0;
    if (state === 'working' || state === 'waiting') { if (STATIONS[id] && !(c.spot && c.spot.key === 'station')) goTo(c, spotFor(c, 'station')); }
    else if (state === 'success' || state === 'failed') { if (!c.atGoal || (c.spot && c.spot.pose !== 'stand')) { const p = c.parts.root.position; c.path = []; c.atGoal = true; c.spot = { key: 'here', room: roomAt(p.x, p.z), pos: [p.x, p.z], face: c.parts.root.rotation.y, pose: 'stand', anim: 'look' }; } }
    else if (prev !== 'idle') c.wait = 2 + Math.random() * 2;
  }

  function updatePerson(c, dt, t) {
    const p = c.parts, pos = p.root.position;
    c.stateT += dt; c.walking = false;
    if (c.path.length) {
      const [tx, tz] = c.path[0]; const dx = tx - pos.x, dz = tz - pos.z, d = Math.hypot(dx, dz); const step = (reduced ? 8 : 2.4) * dt;
      if (d <= step) { pos.x = tx; pos.z = tz; c.path.shift(); if (!c.path.length) c.atGoal = true; }
      else { pos.x += (dx / d) * step; pos.z += (dz / d) * step; c.walking = true; p.root.rotation.y = Math.atan2(dx, dz); }
    } else if (c.state === 'idle') {
      c.wait -= dt;
      const lonely = c.atGoal && c.spot && c.spot.pair && !occupied(c.spot.pair, c) && c.stateT > 9;
      // Karen leaves for lunch (and comes back) as soon as it starts or ends, not when her current wait runs out.
      const lunchFlip = c.id === 'planner' && lunchTime() !== !!(c.spot && c.spot.key === LUNCH.planner);
      if (c.id === 'ceo') ceoRhythm(c);
      else if (c.wait <= 0 || lonely || lunchFlip) {
        const next = pickIdle(c); goTo(c, spotFor(c, next));
        c.wait = c.id === 'planner' ? 20 + Math.random() * 15 : next === 'ceoDesk' ? 18 + Math.random() * 20 : next === 'home' ? 30 + Math.random() * 30 : 8 + Math.random() * 9; c.stateT = 0;
        if (c.id === 'ceo') c.bubble.textContent = next === 'ceoDesk' ? 'en su oficina' : 'de pausa';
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
    // Karen works on her tablet (whatever spot she is in) while she is working or waiting for you.
    const anim = p.tablet && (c.state === 'working' || c.state === 'waiting') ? 'tablet' : s.anim;
    switch (anim) {
      case 'tablet': p.tablet.visible = true; p.armL.rotation.x = -1.05; p.armR.rotation.x = -1.15 + Math.sin(t * 16) * 0.12 * amp; p.head.rotation.x = 0.3; break;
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

  // Robot mascot in reception.
  let robot = null;
  const ROBOT_SPOTS = [[5.2, 3.6], [8.6, 3.8], [6.2, 8.6], [8.2, 8.8], [5.6, 6.6]];
  function buildRobot() {
    const g = new THREE.Group(); scene.add(g);
    cb(0.44, 0.36, 0.34, 0xe9edf3, 0, 0.12, 0, g); cb(0.3, 0.16, 0.02, P.teal, 0, 0.22, 0.18, g);
    cb(0.34, 0.26, 0.3, 0xe9edf3, 0, 0.5, 0, g); cb(0.26, 0.12, 0.02, P.ink, 0, 0.58, 0.16, g);
    const eyes = new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.04, 0.01), new THREE.MeshBasicMaterial({ color: 0x3ff0ff })); eyes.position.set(0, 0.64, 0.171); g.add(eyes);
    cb(0.02, 0.14, 0.02, P.greyLo, 0, 0.76, 0, g);
    const tip = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.06, 0.06), new THREE.MeshBasicMaterial({ color: 0xff5a5a })); tip.position.set(0, 0.92, 0); g.add(tip);
    for (const sx of [-0.2, 0.2]) cb(0.06, 0.12, 0.12, P.ink, sx, 0.02, 0, g);
    g.position.set(5.6, 0, 6.6);
    robot = { g, tip, eyes, path: [], wait: 2 };
  }
  function updateRobot(dt, t) {
    if (!robot) return; const p = robot.g.position;
    if (robot.path.length) { const [tx, tz] = robot.path[0]; const dx = tx - p.x, dz = tz - p.z, d = Math.hypot(dx, dz), st = 1.2 * dt; if (d <= st) { p.x = tx; p.z = tz; robot.path.shift(); } else { p.x += dx / d * st; p.z += dz / d * st; robot.g.rotation.y = Math.atan2(dx, dz); } }
    else if ((robot.wait -= dt) <= 0) { robot.path = [ROBOT_SPOTS[Math.floor(Math.random() * ROBOT_SPOTS.length)]]; robot.wait = 4 + Math.random() * 6; }
    p.y = reduced ? 0 : Math.abs(Math.sin(t * 5)) * 0.03;
    robot.tip.material.color.setHex(Math.floor(t * 2) % 2 ? 0xff5a5a : 0xffc0c0);
    robot.eyes.visible = Math.floor(t * 1.3) % 6 !== 0;
  }

  // ------------------------------------------------------------------ animated props
  function updateProps(t) {
    for (const c of Object.values(chars)) {
      const list = (dynScreens[c.id] || []).concat(c.id === 'autoimpl' ? dynScreens.lab || [] : []);
      let col = P.screen;
      if (c.state === 'working') col = Math.floor(t * 4 + c.phase) % 2 ? 0x3ff0ff : 0x58e06a;
      else if (c.state === 'success') col = 0x58e06a;
      else if (c.state === 'failed') col = Math.floor(t * 2) % 2 ? 0xff4b4b : 0x5a2a26;
      else if (c.spot && c.spot.key === 'desk' && c.atGoal) col = 0xcfe6ff;
      list.forEach((s) => s.material.color.setHex(col));
    }
    for (const k of ['deco0', 'deco1', 'deco2']) (dynScreens[k] || []).forEach((s, i) => s.material.color.setHex([0x3d4b86, 0x2f5d8a, 0x3a4f7a][Math.floor(t / 3 + i + k.length) % 3]));
    if (!reduced && dyn.leds.length && Math.floor(t * 6) !== dyn.tick) { dyn.tick = Math.floor(t * 6); for (let i = 0; i < 10; i++) dyn.leds[(Math.random() * dyn.leds.length) | 0].material = dyn.ledMats[(Math.random() * 3) | 0]; }
    if (dyn.lamp) dyn.lamp.material.color.setHex(buildStatus === 'ok' ? 0x58e06a : buildStatus === 'fail' ? (Math.floor(t * 2) % 2 || reduced ? 0xff4b4b : 0x7a2a2a) : 0x8a90a0);
    if (dyn.arcade) dyn.arcade.material.color.setHex([0x3ff0ff, 0xff4fd8, 0xffd23f][Math.floor(t * 2) % 3]);
    const playing = Object.values(chars).some((o) => o.spot && (o.spot.key === 'tv1' || o.spot.key === 'tv2') && o.atGoal && !o.walking);
    if (dyn.tv) dyn.tv.material.color.setHex(playing ? [0x3d8bfd, 0x58c25a, 0xffd23f][Math.floor(t * 3) % 3] : P.screen);
    const p1 = Object.values(chars).find((o) => o.spot && o.spot.key === 'pong1' && o.atGoal && !o.walking && o.state === 'idle');
    const p2 = Object.values(chars).find((o) => o.spot && o.spot.key === 'pong2' && o.atGoal && !o.walking && o.state === 'idle');
    dyn.ball.visible = !!(p1 && p2);
    if (dyn.ball.visible) { const k = (t * 0.8) % 2, f = k < 1 ? k : 2 - k; dyn.ball.position.set(-13.1 + f * 2.2, 0.82 + Math.abs(Math.sin(f * PI * 2)) * 0.4, -4.5 + Math.sin(t * 1.7) * 0.35); }
  }

  // ------------------------------------------------------------------ camera
  const view = { tx: 0, tz: 0.5, h: 18, ang: PI / 4 };
  const goal = { tx: 0, tz: 0.5, h: 18, ang: PI / 4 };
  let follow = null, aspect = 1, resized = false, currentChip = 'all';
  const HMIN = 2.4, HMAX = 55, DIST = 60, PAN = 85;
  const vel = { x: 0, z: 0 }; // pan inertia (world units / s)
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  function fitAll() { return { tx: 0, tz: 0.6, h: clamp(Math.max(11, 20 / aspect), HMIN, HMAX) }; }
  function fitRoom(id) { const r = ROOMS[id]; const s = (r.x1 - r.x0 + r.z1 - r.z0) * 0.3536; return { tx: r.cx, tz: r.cz, h: clamp(Math.max(s * 0.62 + 1.2, (s + 0.8) / aspect), HMIN, HMAX) }; }
  function focusRoom(id) { follow = null; currentChip = id; Object.assign(goal, id === 'all' ? fitAll() : fitRoom(id)); markChip(); }
  function rotate(dir) { goal.ang += dir * PI / 2; }
  function applyCamera() {
    camera.position.set(view.tx + Math.sin(view.ang) * DIST, DIST * 0.66, view.tz + Math.cos(view.ang) * DIST);
    camera.lookAt(view.tx, 0.6, view.tz);
    camera.left = -view.h * aspect; camera.right = view.h * aspect; camera.top = view.h; camera.bottom = -view.h;
    camera.updateProjectionMatrix();
  }
  function updateCutaway(dt) {
    const cx = Math.sin(view.ang), cz = Math.cos(view.ang);
    const gx = Math.sin(goal.ang), gz = Math.cos(goal.ang);
    cityOcclusion(cx, cz, gx, gz);
    for (const w of cutaway) {
      const facing = w.out[0] * cx + w.out[1] * cz > 0.2;
      const target = facing ? 0.1 : 1;
      w.k += (target - w.k) * (reduced ? 1 : 1 - Math.exp(-dt * 8));
      w.wall.scale.y = w.k; w.mount.visible = w.k > 0.6;
    }
  }
  let pxScale = 2;
  function resize() {
    const w = container.clientWidth, h = container.clientHeight; if (!w || !h) return;
    pxScale = Math.max(1, Math.floor(h / 380));
    renderer.setSize(Math.max(1, Math.floor(w / pxScale)), Math.max(1, Math.floor(h / pxScale)), false);
    aspect = w / h;
    if (!resized || currentChip === 'all') Object.assign(goal, fitAll()); else if (currentChip) Object.assign(goal, fitRoom(currentChip));
    if (!resized) Object.assign(view, goal);
    resized = true;
  }
  const ground = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
  const ray = new THREE.Raycaster(), ndc = new THREE.Vector2(), hitP = new THREE.Vector3();
  function toNdc(e) { const r = renderer.domElement.getBoundingClientRect(); ndc.set(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1); return ndc; }
  function groundAt(e) { ray.setFromCamera(toNdc(e), camera); return ray.ray.intersectPlane(ground, hitP) ? hitP.clone() : null; }
  // Zoom keeping the ground point under the cursor in place (ortho camera: target moves toward it).
  function zoomAt(e, newH, immediate) {
    follow = null; currentChip = null; markChip();
    const p = e ? groundAt(e) : null; const r = newH / goal.h;
    if (p) { goal.tx = clamp(p.x + (goal.tx - p.x) * r, -PAN, PAN); goal.tz = clamp(p.z + (goal.tz - p.z) * r, -PAN, PAN); }
    goal.h = newH;
    if (immediate) { view.tx = goal.tx; view.tz = goal.tz; view.h = goal.h; }
  }
  function zoomBy(f) { zoomAt(null, clamp(goal.h * f, HMIN, HMAX)); }
  // Pan in screen directions (right/up), whatever the rotation.
  function panScreen(rx, ry, amount) {
    follow = null; currentChip = null; markChip();
    const a = goal.ang; const rightX = Math.cos(a), rightZ = -Math.sin(a), upX = -Math.sin(a), upZ = -Math.cos(a);
    goal.tx = clamp(goal.tx + (rightX * rx + upX * ry) * amount, -PAN, PAN);
    goal.tz = clamp(goal.tz + (rightZ * rx + upZ * ry) * amount, -PAN, PAN);
  }
  function bindControls() {
    const el = renderer.domElement; const pts = new Map(); let drag = null, pinch = null, moved = false;
    el.addEventListener('pointerdown', (e) => {
      el.setPointerCapture(e.pointerId); pts.set(e.pointerId, e); moved = false;
      if (pts.size === 1) { drag = { x: e.clientX, y: e.clientY, g: groundAt(e), lt: performance.now() }; vel.x = vel.z = 0; }
      if (pts.size === 2) { const [a, b] = [...pts.values()]; pinch = { d: Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY), h: goal.h }; drag = null; }
    });
    el.addEventListener('pointermove', (e) => {
      if (!pts.has(e.pointerId)) return; pts.set(e.pointerId, e);
      if (pinch && pts.size === 2) {
        const [a, b] = [...pts.values()]; const d = Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY);
        zoomAt({ clientX: (a.clientX + b.clientX) / 2, clientY: (a.clientY + b.clientY) / 2 }, clamp(pinch.h * pinch.d / Math.max(d, 1), HMIN, HMAX), true);
        moved = true; return;
      }
      if (!drag) return;
      if (!moved && Math.hypot(e.clientX - drag.x, e.clientY - drag.y) < 3) return;
      moved = true; follow = null; currentChip = null; markChip(); el.classList.add('dragging');
      applyCamera(); const g = groundAt(e);
      if (g && drag.g) {
        const nx = clamp(view.tx + drag.g.x - g.x, -PAN, PAN), nz = clamp(view.tz + drag.g.z - g.z, -PAN, PAN);
        const now = performance.now(), dts = Math.max(0.008, (now - drag.lt) / 1000); drag.lt = now;
        vel.x = vel.x * 0.6 + ((nx - view.tx) / dts) * 0.4; vel.z = vel.z * 0.6 + ((nz - view.tz) / dts) * 0.4;
        goal.tx = view.tx = nx; goal.tz = view.tz = nz;
      }
    });
    const end = (e) => {
      pts.delete(e.pointerId); if (pts.size < 2) pinch = null;
      if (!pts.size) { if (!drag || performance.now() - drag.lt > 90) vel.x = vel.z = 0; drag = null; el.classList.remove('dragging'); }
    };
    el.addEventListener('pointerup', end); el.addEventListener('pointercancel', end);
    el.addEventListener('wheel', (e) => {
      e.preventDefault();
      const dy = e.deltaMode === 1 ? e.deltaY * 16 : e.deltaMode === 2 ? e.deltaY * 400 : e.deltaY;
      zoomAt(e, clamp(goal.h * Math.exp(clamp(dy, -240, 240) * 0.0022), HMIN, HMAX));
    }, { passive: false });
    el.addEventListener('click', (e) => {
      if (moved) return; ray.setFromCamera(toNdc(e), camera);
      let hit = null, best = Infinity;
      for (const c of Object.values(chars)) { const i = ray.intersectObject(c.parts.root, true)[0]; if (i && i.distance < best) { best = i.distance; hit = c.id; } }
      if (hit) emitSelect(hit);
    });
    el.addEventListener('dblclick', (e) => { const g = groundAt(e); if (!g) return; const id = roomAt(g.x, g.z); if (ROOMS[id]) focusRoom(id); });
    window.addEventListener('keydown', (e) => {
      if (e.target && /input|textarea|select/i.test(e.target.tagName)) return;
      if (e.altKey || e.ctrlKey || e.metaKey) return;
      if (e.key === 'q' || e.key === 'Q') rotate(-1); if (e.key === 'e' || e.key === 'E') rotate(1);
      const k = e.key.toLowerCase();
      const dir = { arrowup: [0, 1], w: [0, 1], arrowdown: [0, -1], s: [0, -1], arrowleft: [-1, 0], a: [-1, 0], arrowright: [1, 0], d: [1, 0] }[k];
      if (dir && container.matches(':hover')) { e.preventDefault(); panScreen(dir[0], dir[1], goal.h * 0.12); }
      if (k === '+' || k === '=') zoomBy(0.8); if (k === '-' || k === '_') zoomBy(1.25);
    });
  }
  function buildChips() {
    chipsEl = document.createElement('div'); chipsEl.className = 'room-chips'; chipsEl.setAttribute('role', 'toolbar'); chipsEl.setAttribute('aria-label', 'Vista de la oficina');
    chipsEl.innerHTML = '<button type="button" class="rot" data-rot="-1" title="Girar a la izquierda (Q)" aria-label="Girar a la izquierda">⟲</button><button type="button" class="rot" data-rot="1" title="Girar a la derecha (E)" aria-label="Girar a la derecha">⟳</button><button type="button" class="rot" data-zoom="0.7" title="Acercar (+)" aria-label="Acercar">+</button><button type="button" class="rot" data-zoom="1.43" title="Alejar (−)" aria-label="Alejar">−</button>' +
      [['all', 'Todo'], ...Object.entries(ROOMS).map(([id, r]) => [id, r.short])].map(([id, l]) => `<button type="button" data-room="${id}">${l}</button>`).join('');
    chipsEl.addEventListener('click', (e) => { const r = e.target.closest('[data-rot]'); if (r) { rotate(Number(r.dataset.rot)); return; } const z = e.target.closest('[data-zoom]'); if (z) { zoomBy(Number(z.dataset.zoom)); return; } const b = e.target.closest('[data-room]'); if (b) focusRoom(b.dataset.room); });
    container.appendChild(chipsEl); markChip();
    buildTimeMenu();
  }
  function markChip() { if (chipsEl) chipsEl.querySelectorAll('[data-room]').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.room === currentChip))); }

  // ------------------------------------------------------------------ labels
  const signs = [];
  function buildSigns() {
    for (const [id, r] of Object.entries(ROOMS)) {
      const el = document.createElement('button'); el.type = 'button'; el.className = 'room-sign'; el.textContent = r.name;
      el.addEventListener('click', () => focusRoom(id)); labelsEl.appendChild(el);
      signs.push({ el, pos: new THREE.Vector3(r.door + 1.6, 2.45, r.back ? -1 : 1) });
    }
    // The bookshelf in Dirección opens the reader (library.js listens for this event).
    const lib = document.createElement('button'); lib.type = 'button'; lib.className = 'room-sign library-sign'; lib.textContent = 'Biblioteca · leer';
    lib.title = 'Abrir la biblioteca: libros cortos de dominio público';
    lib.addEventListener('click', (e) => { e.stopPropagation(); window.dispatchEvent(new CustomEvent('office:library')); });
    labelsEl.appendChild(lib);
    signs.push({ el: lib, pos: new THREE.Vector3(3.2, 2.2, -9.45) });
  }
  const v = new THREE.Vector3();
  function placeLabels() {
    const w = container.clientWidth, h = container.clientHeight; const compact = view.h > 9;
    const boxes = [];
    for (const c of Object.values(chars)) {
      const pp = c.parts.root.position; v.set(pp.x, 1.95 + c.parts.body.position.y * 0.82, pp.z).project(camera);
      const x = (v.x * 0.5 + 0.5) * w, y = (-v.y * 0.5 + 0.5) * h;
      const off = x < -60 || x > w + 60 || y < -20 || y > h + 80; c.el.hidden = off; if (off) continue;
      c.el.classList.toggle('compact', compact && c.id !== selected && !(c.id === 'ceo' && follow === 'ceo'));
      c.el.classList.remove('mini'); // names are always visible, at any zoom
      boxes.push({ c, x, y, w: c.el.offsetWidth, h: c.el.offsetHeight });
    }
    boxes.sort((a, b) => b.y - a.y);
    for (let i = 0; i < boxes.length; i++) for (let pass = 0; pass < 3; pass++) for (let j = 0; j < i; j++) {
      const a = boxes[i], b = boxes[j];
      if (Math.abs(a.x - b.x) < (a.w + b.w) / 2 + 2 && a.y > b.y - b.h - 2 && a.y - a.h < b.y + 2) a.y = b.y - b.h - 2;
    }
    for (const b of boxes) { b.c.el.style.transform = `translate(${Math.round(b.x)}px, ${Math.round(b.y)}px) translate(-50%, -100%)`; b.c.el.style.zIndex = String(b.c.id === selected ? 999 : 500 + Math.round(b.y)); }
    const showSigns = view.h < (w < 520 ? 8 : 13);
    for (const s of signs) { v.copy(s.pos).project(camera); s.el.hidden = !showSigns; if (showSigns) s.el.style.transform = `translate(${Math.round((v.x * 0.5 + 0.5) * w)}px, ${Math.round((-v.y * 0.5 + 0.5) * h)}px) translate(-50%, -100%)`; }
  }

  // ------------------------------------------------------------------ loop
  let raf = 0, lastT = 0, lastFrame = 0, lastHour = new Date().getHours();
  function frame(ms) {
    raf = requestAnimationFrame(frame);
    if (ms - lastFrame < 15) return; lastFrame = ms;
    const t = ms / 1000, dt = Math.min(0.05, lastT ? t - lastT : 0); lastT = t;
    for (const c of Object.values(chars)) updatePerson(c, dt, t);
    updatePet(dt, t);
    updateRobot(dt, t); updateProps(t); updateCity(dt, t);
    if (follow && chars[follow]) { const p = chars[follow].parts.root.position; goal.tx = p.x; goal.tz = p.z; }
    if (!reduced && (Math.abs(vel.x) + Math.abs(vel.z)) > 0.05) {
      goal.tx = clamp(goal.tx + vel.x * dt, -PAN, PAN); goal.tz = clamp(goal.tz + vel.z * dt, -PAN, PAN);
      const damp = Math.exp(-dt * 4.5); vel.x *= damp; vel.z *= damp;
    } else { vel.x = vel.z = 0; }
    const k = reduced ? 1 : 1 - Math.exp(-dt * 9);
    view.tx += (goal.tx - view.tx) * k; view.tz += (goal.tz - view.tz) * k; view.h += (goal.h - view.h) * k; view.ang += (goal.ang - view.ang) * k;
    updateCutaway(dt); applyCamera();
    renderer.render(scene, camera); placeLabels();
  }
  document.addEventListener('visibilitychange', () => {
    if (!renderer) return;
    if (document.hidden) { cancelAnimationFrame(raf); raf = 0; } else if (!raf) { lastT = 0; raf = requestAnimationFrame(frame); }
  });

  function emitSelect(id) {
    if (id === 'ceo') { follow = follow === 'ceo' ? null : 'ceo'; if (follow) goal.h = Math.min(goal.h, clamp(Math.max(4.5, 6 / aspect), HMIN, HMAX)); currentChip = null; markChip(); return; }
    select(selected === id ? null : id); if (selectHandler) selectHandler(selected);
  }
  function select(id) {
    selected = id || null;
    for (const c of Object.values(chars)) c.el.classList.toggle('selected', c.id === selected);
    if (selected && chars[selected]) { follow = selected; goal.h = Math.min(goal.h, clamp(Math.max(4.5, 6 / aspect), HMIN, HMAX)); currentChip = null; markChip(); }
    else if (follow !== 'ceo') follow = null;
  }

  function init(el) {
    container = el;
    if (!window.THREE) { container.insertAdjacentHTML('beforeend', '<div class="office-fallback">No se pudo cargar three.js (¿sin internet?). El panel de datos sigue funcionando.</div>'); return false; }
    try { renderer = new THREE.WebGLRenderer({ antialias: false, alpha: false, powerPreference: 'low-power' }); }
    catch (e) { container.insertAdjacentHTML('beforeend', '<div class="office-fallback">Este navegador no soporta WebGL. El panel de datos sigue funcionando.</div>'); return false; }
    renderer.setPixelRatio(1); renderer.domElement.className = 'office-canvas';
    container.prepend(renderer.domElement);
    labelsEl = document.createElement('div'); labelsEl.className = 'labels'; container.appendChild(labelsEl);
    scene = new THREE.Scene();
    camera = new THREE.OrthographicCamera(-10, 10, 7, -7, 0.1, 300);
    hemiLight = new THREE.HemisphereLight(0xfffaf0, 0xd8c6a6, 0.82); scene.add(hemiLight);
    sunLight = new THREE.DirectionalLight(0xfff1dc, 0.5); sunLight.position.set(6, 12, 8); scene.add(sunLight);
    for (const [x, z] of [[-12, -5.5], [-3, -5.5], [12, -5.5], [-2.5, 5.5], [7, 5.5], [13, 5.5]]) { const l = new THREE.PointLight(0xffd59a, 0, 13, 1.6); l.position.set(x, 2.5, z); scene.add(l); interiorLights.push(l); }
    buildCity(); buildShell();
    buildGames(); buildWar(); buildDir(); buildKitchen(); buildLab(); buildOpen(); buildRecep(); buildLounge(); buildCorridor();
    flushStatics();
    paintSky();
    buildSigns(); Object.keys(ROLES).forEach(makeChar); makeChar('ceo'); buildRobot(); makePet();
    buildChips(); resize(); new ResizeObserver(resize).observe(container); bindControls();
    setInterval(() => { const hh = new Date().getHours(); if (hh !== lastHour) { lastHour = hh; paintSky(); } }, 60000);
    raf = requestAnimationFrame(frame);
    return true;
  }

  window.Office = {
    ROLES, ROOMS, init, setState, setCeo, select, focusRoom,
    setBoard: (counts) => { const s = JSON.stringify(counts || {}); if (s !== JSON.stringify(boardCounts)) { boardCounts = counts || {}; paintBoard(); } },
    setBooks: (counts) => { const s = JSON.stringify(counts || {}); if (s !== JSON.stringify(bookCounts)) { bookCounts = counts || {}; paintBinders(); } },
    setBuild: (status) => { buildStatus = status || null; },
    rotate,
    lookAt: (x, z, h) => { follow = null; currentChip = null; markChip(); goal.tx = x; goal.tz = z; if (h) goal.h = clamp(h, HMIN, HMAX); },
    onSelect: (fn) => { selectHandler = fn; },
  };
})();
