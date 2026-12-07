/* Adrian's Office v3 — hand-drawn 2D pixel-art office on <canvas>, no libraries. Exposes window.Office.
   World: 800×560 logical px. Static art is drawn once to an offscreen canvas; each frame blits it and draws the
   animated layer (people, LEDs, screens, ball, build light). */
(function () {
  'use strict';
  const W = 800, H = 560;

  // ------------------------------------------------------------------ palette (bright, warm)
  const C = {
    slate: '#3b4256', slateHi: '#76809c', slateLo: '#2a2f40',
    cream: '#f6ecd9', creamLo: '#e6d6bb', creamHi: '#fffaf0',
    oak: '#dca66c', oak2: '#cf9758', oak3: '#e6b47c', oakLine: '#b07a45',
    tile: '#e6e9ee', tileLine: '#d4d8e0', tileHi: '#f6f8fb',
    glass: '#cdeaf7', glassLo: '#a6d3ea', frame: '#8ea4bd',
    teal: '#22b5a5', purple: '#8a5cd6', yellow: '#ffd23f', orange: '#ff8c42', red: '#e8505b', blue: '#3d8bfd',
    navy: '#26305a', green: '#58c25a', leaf: '#46a84a', leafHi: '#86da5c', leafLo: '#2f7a37',
    pot: '#e07a52', potLo: '#b5573a', white: '#ffffff', ink: '#2a2d3a', grey: '#a3aaba', greyLo: '#7a8194', greyHi: '#cfd4de',
    screen: '#26324d', wood: '#b97a42', woodLo: '#8c5a2e', woodHi: '#d69a5e', black: '#30333f',
    shadow: 'rgba(70,45,90,0.20)',
  };

  // ------------------------------------------------------------------ layout
  // Rooms: rect, floor style, doors (x on a corridor, inner y), name (sign plate).
  const R1 = [96, 206], R2 = [224, 340], R3 = [358, 464];
  const CY = { c1: 216, c2: 349 };
  const ROOMS = {
    games:  { name: 'Sala de juegos',     short: 'Juegos',      x0: 46,  x1: 206, y0: R1[0], y1: R1[1], doors: [{ x: 126, c: 'c1', iy: 196 }] },
    war:    { name: 'War room',           short: 'War room',    x0: 206, x1: 430, y0: R1[0], y1: R1[1], doors: [{ x: 318, c: 'c1', iy: 196 }] },
    dir:    { name: 'Dirección',          short: 'Dirección',   x0: 430, x1: 560, y0: R1[0], y1: R1[1], doors: [{ x: 495, c: 'c1', iy: 196 }] },
    kitchen:{ name: 'Cocina',             short: 'Cocina',      x0: 560, x1: 754, y0: R1[0], y1: R1[1], doors: [{ x: 657, c: 'c1', iy: 196 }] },
    lab:    { name: 'Laboratorio de QA',  short: 'Lab QA',      x0: 46,  x1: 186, y0: R2[0], y1: R2[1], doors: [{ x: 116, c: 'c1', iy: 244 }] },
    open:   { name: 'Open space',         short: 'Open space',  x0: 186, x1: 566, y0: R2[0], y1: R2[1], doors: [{ x: 305, c: 'c1', iy: 244 }, { x: 305, c: 'c2', iy: 330 }] },
    lib:    { name: 'Biblioteca de specs', short: 'Biblioteca', x0: 566, x1: 754, y0: R2[0], y1: R2[1], doors: [{ x: 660, c: 'c1', iy: 244 }] },
    rev:    { name: 'Sala de revisión',   short: 'Revisión',    x0: 46,  x1: 166, y0: R3[0], y1: R3[1], doors: [{ x: 106, c: 'c2', iy: 380 }] },
    focus:  { name: 'Focus',              short: 'Focus',       x0: 166, x1: 246, y0: R3[0], y1: R3[1], doors: [{ x: 206, c: 'c2', iy: 380 }] },
    recep:  { name: 'Recepción',          short: 'Recepción',   x0: 246, x1: 470, y0: R3[0], y1: R3[1], doors: [{ x: 358, c: 'c2', iy: 380 }] },
    vibes:  { name: 'Good vibes',         short: 'Good vibes',  x0: 470, x1: 560, y0: R3[0], y1: R3[1], doors: [{ x: 484, c: 'c2', iy: 380 }] },
    lounge: { name: 'Zona relax',         short: 'Lounge',      x0: 560, x1: 754, y0: R3[0], y1: R3[1], doors: [{ x: 657, c: 'c2', iy: 380 }] },
  };
  const CONNECT_X = 305; // open space aisle that links both corridors
  function roomAt(x, y) {
    if (y >= 204 && y < 226) return 'c1';
    if (y >= 336 && y < 362) return 'c2';
    for (const [id, r] of Object.entries(ROOMS)) if (x >= r.x0 && x < r.x1 && y >= r.y0 && y < r.y1) return id;
    return y < 280 ? 'c1' : 'c2';
  }

  const ROLES = {
    triage:       { name: 'Triage',       role: 'detective',    dot: '#e8505b' },
    autoimpl:     { name: 'AutoImpl',     role: 'constructor',  dot: '#ff8c42' },
    investigator: { name: 'Investigator', role: 'investigador', dot: '#22b5a5' },
    reviewer:     { name: 'Reviewer',     role: 'revisor',      dot: '#3d8bfd' },
    specwriter:   { name: 'Spec writer',  role: 'redactor',     dot: '#8a5cd6' },
  };
  const LOOKS = {
    triage:       { skin: '#f2c39a', hair: '#4a2f1e', shirt: '#c9a06a', pants: '#4b3b2a', shoes: '#2a2018' },
    autoimpl:     { skin: '#c98d62', hair: '#2a2a33', shirt: '#ff8c42', pants: '#33507f', shoes: '#22252e' },
    investigator: { skin: '#f2c39a', hair: '#7a4520', shirt: '#2fa36b', pants: '#3a3f55', shoes: '#22252e' },
    reviewer:     { skin: '#c98d62', hair: '#1f1f27', shirt: '#f4f4f0', pants: '#3a3f55', shoes: '#22252e' },
    specwriter:   { skin: '#f2c39a', hair: '#d0892f', shirt: '#8a5cd6', pants: '#3a3f55', shoes: '#22252e' },
    ceo:          { skin: '#e8b48c', hair: '#2b2220', shirt: '#26305a', pants: '#2a2d3a', shoes: '#1a1a20' },
  };
  // Adrian (CEO): always in the office, not tied to any data.
  const CEO = { id: 'ceo', name: 'Adrian', dot: '#ffd23f' };
  const CEO_DESK = { room: 'dir', pos: [505, 124], face: 'down', pose: 'sit', anim: 'type', via: [[465, 186], [465, 122]] };
  const CEO_ACTS = ['coffee', 'water', 'stool1', 'stool2', 'stool3', 'sofa1', 'sofa2', 'arm1'];

  // Work stations (feet position).
  const STATIONS = {
    triage:       { room: 'war', pos: [318, 183], face: 'up', pose: 'sit', anim: 'type' },
    autoimpl:     { room: 'lab', pos: [148, 313], face: 'up', pose: 'sit', anim: 'type', via: [[106, 306]] },
    specwriter:   { room: 'lib', pos: [640, 326], face: 'up', pose: 'sit', anim: 'write', via: [[718, 310]] },
    investigator: { room: 'lib', pos: [704, 284], face: 'up', pose: 'stand', anim: 'browse' },
    reviewer:     { room: 'rev', pos: [80, 412], face: 'up', pose: 'stand', anim: 'board' },
  };
  // Own desks in the open space.
  const DESKS = {
    triage:       { x: 200, y: 250, via: [[285, 284]] },
    autoimpl:     { x: 226, y: 250, via: [[285, 284]] },
    investigator: { x: 200, y: 298, via: [[285, 284], [285, 330]] },
    reviewer:     { x: 226, y: 298, via: [[285, 284], [285, 330]] },
    specwriter:   { x: 470, y: 250, via: [[305, 258], [446, 258], [446, 284]] },
  };
  const DECO_DESKS = [[496, 250], [470, 298], [496, 298]];
  // Idle activities.
  const ACTS = {
    pong1:  { room: 'games', pos: [80, 157], face: 'right', pose: 'stand', anim: 'paddle', pair: 'pong2' },
    pong2:  { room: 'games', pos: [141, 157], face: 'left', pose: 'stand', anim: 'paddle', pair: 'pong1' },
    arcade: { room: 'games', pos: [189, 150], face: 'up', pose: 'stand', anim: 'arcade', via: [[146, 170]] },
    tv1:    { room: 'games', pos: [150, 134], face: 'up', pose: 'bean', anim: 'pad' },
    tv2:    { room: 'games', pos: [170, 134], face: 'up', pose: 'bean', anim: 'pad', via: [[146, 170]] },
    foos:   { room: 'games', pos: [172, 196], face: 'up', pose: 'stand', anim: 'foos' },
    coffee: { room: 'kitchen', pos: [646, 134], face: 'up', pose: 'stand', anim: 'sip', via: [[726, 184], [726, 144]] },
    water:  { room: 'kitchen', pos: [712, 142], face: 'up', pose: 'stand', anim: 'sip', via: [[726, 184]] },
    fridge: { room: 'kitchen', pos: [738, 146], face: 'up', pose: 'stand', anim: 'look', via: [[726, 184]] },
    stool1: { room: 'kitchen', pos: [620, 184], face: 'up', pose: 'stool', anim: 'sip' },
    stool2: { room: 'kitchen', pos: [664, 184], face: 'up', pose: 'stool', anim: 'chat' },
    stool3: { room: 'kitchen', pos: [690, 150], face: 'down', pose: 'stool', anim: 'chat', via: [[726, 184], [726, 150]] },
    sofa1:  { room: 'lounge', pos: [600, 438], face: 'up', pose: 'sofa', anim: 'rest' },
    sofa2:  { room: 'lounge', pos: [624, 438], face: 'up', pose: 'sofa', anim: 'rest' },
    arm1:   { room: 'lounge', pos: [690, 410], face: 'left', pose: 'sofa', anim: 'rest' },
    bean1:  { room: 'lounge', pos: [724, 392], face: 'left', pose: 'bean', anim: 'rest' },
    bean2:  { room: 'lounge', pos: [728, 436], face: 'left', pose: 'bean', anim: 'rest' },
    booth1: { room: 'focus', pos: [188, 408], face: 'down', pose: 'sit', anim: 'phone' },
    booth2: { room: 'focus', pos: [226, 408], face: 'down', pose: 'sit', anim: 'phone' },
    vibe1:  { room: 'vibes', pos: [512, 396], face: 'down', pose: 'sofa', anim: 'rest' },
    vibe2:  { room: 'vibes', pos: [536, 396], face: 'down', pose: 'sofa', anim: 'guitar' },
  };

  const reduced = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  // ------------------------------------------------------------------ drawing helpers
  let g; // current 2D context
  const R = (c, x, y, w, h) => { g.fillStyle = c; g.fillRect(Math.round(x), Math.round(y), Math.round(w), Math.round(h)); };
  function shade(hex, f) {
    const n = parseInt(hex.slice(1), 16); let r = n >> 16, gg = (n >> 8) & 255, b = n & 255;
    if (f < 0) { r *= 1 + f; gg *= 1 + f; b *= 1 + f; } else { r += (255 - r) * f; gg += (255 - gg) * f; b += (255 - b) * f; }
    return `rgb(${r | 0},${gg | 0},${b | 0})`;
  }
  function rng(seed) { return () => { seed |= 0; seed = (seed + 0x6D2B79F5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
  function disc(cx, cy, r, c) { for (let dy = -r; dy <= r; dy++) { const h = Math.floor(Math.sqrt(r * r - dy * dy) + 0.5); R(c, cx - h, cy + dy, h * 2 + 1, 1); } }
  const sh = (x, y, w, h) => R(C.shadow, x + 1, y + 2, w, h);
  // 3/4 block: outline, front face, lighter top.
  function block(x, y, w, h, col, top) {
    sh(x, y, w, h);
    R(shade(col, -0.38), x, y, w, h);
    R(col, x + 1, y + 1, w - 2, h - 2);
    if (top) { R(shade(col, 0.16), x + 1, y + 1, w - 2, top); R(shade(col, 0.34), x + 1, y + 1, w - 2, 1); }
  }

  // 3×5 pixel font.
  const FONT = {
    A: '.#.#.####.##.#', B: '##.#.###.#.###.', C: '.###..#..#...##', D: '##.#.##.##.###.', E: '####..##.#..###', F: '####..##.#..#..',
    G: '.###..#.##.#.##', H: '#.##.####.##.#', I: '###.#..#..#.###', J: '..#..#..##.#.#.', K: '#.##.###.#.##.#', L: '#..#..#..#..###',
    M: '#.#####.##.#', N: '##.#.##.##.##.#', O: '.#.#.##.##.#.#.', P: '##.#.###.#..#..', Q: '.#.#.##.###..##', R: '##.#.###.#.##.#',
    S: '.###...#...###.', T: '###.#..#..#..#.', U: '#.##.##.##.####', V: '#.##.##.##.#.#.', W: '#.##.#######.#', X: '#.##.#.#.#.##.#',
    Y: '#.##.#.#..#..#.', Z: '###..#.#.#..###', 0: '####.##.##.####', 1: '.#.##..#..#.###', 2: '##...#.#.#..###', 3: '##...#.#...###.',
    4: '#.##.####..#..#', 5: '####..##...###.', 6: '.###..####.####', 7: '###..#.#..#..#.', 8: '####.#####.####', 9: '####.####..###.',
    '-': '......###......', '.': '.............#.', ':': '....#.....#....', '!': '.#..#..#.....#.', '/': '..#..#.#.#..#..', "'": '.#..#..........',
  };
  // Some glyph strings above were written row-wise but may be short; normalise to 15 chars.
  for (const k of Object.keys(FONT)) FONT[k] = (FONT[k] + '...............').slice(0, 15);
  FONT.A = '.#.#.####.##.#'.padEnd(15, '.'); FONT.A = '.#.#.#####.##.#'.slice(0, 15);
  FONT.H = '#.##.#####.##.#'; FONT.M = '#.#####.##.##.#'; FONT.W = '#.##.##.#####.#'; FONT.U = '#.##.##.##.####';
  const ACC = { 'Á': 'A', 'É': 'E', 'Í': 'I', 'Ó': 'O', 'Ú': 'U', 'Ñ': 'N' };
  function textW(s, k) { return s.length * 4 * (k || 1) - (k || 1); }
  function text(s, x, y, col, k) {
    k = k || 1; let cx = x;
    for (const raw of s.toUpperCase()) {
      const base = ACC[raw] || raw; const gl = FONT[base];
      if (gl) for (let i = 0; i < 15; i++) if (gl[i] === '#') R(col, cx + (i % 3) * k, y + Math.floor(i / 3) * k, k, k);
      if (ACC[raw]) { if (raw === 'Ñ') R(col, cx, y - 2 * k, 3 * k, k); else R(col, cx + k, y - 2 * k, 2 * k, k); }
      cx += 4 * k;
    }
    return cx - x;
  }
  function neon(s, x, y, col, k) {
    g.globalAlpha = 0.35; for (const [dx, dy] of [[-1, 0], [1, 0], [0, -1], [0, 1]]) text(s, x + dx, y + dy, col, k);
    g.globalAlpha = 1; text(s, x, y, col, k); text(s, x, y, 'rgba(255,255,255,0.55)', k);
  }
  function plate(s, cx, y) { // dark navy sign plate with white text
    const w = textW(s, 1) + 6; const x = Math.round(cx - w / 2);
    sh(x, y, w, 9); R(C.navy, x, y, w, 9); R(shade(C.navy, 0.25), x, y, w, 1); text(s, x + 3, y + 2, C.white, 1);
  }

  // ------------------------------------------------------------------ props
  function plant(x, y, s, pot) { // x,y = bottom center
    s = s || 1; const pc = pot || C.pot;
    R(C.shadow, x - 4 * s, y - 1, 9 * s, 2);
    R(shade(pc, -0.3), x - 3 * s, y - 5 * s, 7 * s, 5 * s); R(pc, x - 3 * s + 1, y - 5 * s, 7 * s - 2, 5 * s - 1); R(shade(pc, 0.25), x - 4 * s, y - 6 * s, 9 * s, 2);
    disc(x, y - 9 * s, 4 * s, C.leafLo); disc(x - 2 * s, y - 10 * s, 3 * s, C.leaf); disc(x + 2 * s, y - 11 * s, 3 * s, C.leaf); disc(x - 1, y - 12 * s, 2 * s, C.leafHi);
  }
  function tallPlant(x, y) { R(C.shadow, x - 5, y - 1, 11, 2); block(x - 4, y - 7, 9, 7, '#f4f4f0', 2); for (let i = 0; i < 5; i++) R(C.leafLo, x - 1 + (i % 2), y - 22 + i * 3, 2, 3); disc(x - 3, y - 18, 3, C.leaf); disc(x + 3, y - 21, 3, C.leaf); disc(x, y - 25, 3, C.leafHi); disc(x - 4, y - 12, 2, C.leaf); disc(x + 4, y - 13, 2, C.leafHi); }
  function tree(x, y, r) {
    R('rgba(30,60,20,0.25)', x - r, y - 2, r * 2, 3);
    R(C.woodLo, x - 1, y - r, 3, r);
    disc(x, y - r - r + 2, r, C.leafLo); disc(x - 2, y - r - r, r - 2, C.leaf); disc(x - r / 3, y - r - r - 2, Math.max(2, r - 5), C.leafHi);
  }
  function chair(x, y, col, face) { // x,y top-left of an 8×8 office chair
    col = col || C.black;
    sh(x, y, 8, 7);
    if (face === 'down') { R(shade(col, -0.2), x, y, 8, 3); R(col, x, y + 3, 8, 4); R(shade(col, 0.3), x + 1, y + 3, 6, 1); }
    else { R(col, x, y, 8, 4); R(shade(col, 0.3), x + 1, y, 6, 1); R(shade(col, -0.2), x, y + 4, 8, 3); }
    R(C.greyLo, x + 3, y + 7, 2, 1);
  }
  const screens = {}; // id -> [{x,y,w,h}]
  function desk(x, y, id) { // 24×14 desk with monitor (screen recorded for the animated layer)
    block(x, y, 24, 14, C.oak3, 9);
    R(C.ink, x + 6, y - 6, 12, 9); R(C.screen, x + 7, y - 5, 10, 6); R(C.greyLo, x + 11, y + 3, 2, 2);
    R(C.greyHi, x + 7, y + 7, 10, 2); R(C.white, x + 19, y + 5, 2, 2);
    if (id) (screens[id] || (screens[id] = [])).push({ x: x + 7, y: y - 5, w: 10, h: 6 });
    chair(x + 8, y + 16, C.black, 'up');
  }
  function books(x, y, w, rows, colors, seed) {
    const rnd = rng(seed || 7);
    block(x, y, w, rows * 8 + 4, C.wood, 2);
    for (let r = 0; r < rows; r++) {
      const by = y + 3 + r * 8; R(C.woodLo, x + 2, by, w - 4, 6); R(C.woodHi, x + 1, by + 6, w - 2, 1);
      let bx = x + 2;
      while (bx < x + w - 4) {
        const c = colors ? colors(r, bx) : ['#e8505b', '#3d8bfd', '#ffd23f', '#22b5a5', '#8a5cd6', '#ff8c42', '#f4f4f0'][Math.floor(rnd() * 7)];
        if (c === null) break;
        const hgt = 4 + Math.floor(rnd() * 2); R(c, bx, by + 6 - hgt, 2, hgt); R(shade(c, -0.3), bx + 1, by + 6 - hgt, 1, hgt); bx += 2 + (rnd() < 0.15 ? 1 : 0);
      }
    }
  }
  function art(x, y, w, h, seed) {
    const rnd = rng(seed); R(C.woodLo, x, y, w, h); R(C.white, x + 1, y + 1, w - 2, h - 2);
    const cols = [C.teal, C.orange, C.yellow, C.purple, C.red, C.blue];
    for (let i = 0; i < 4; i++) R(cols[Math.floor(rnd() * 6)], x + 2 + Math.floor(rnd() * (w - 6)), y + 2 + Math.floor(rnd() * (h - 5)), 2 + Math.floor(rnd() * 3), 2 + Math.floor(rnd() * 2));
  }
  function lamp(x, y) { R(C.shadow, x - 3, y - 1, 7, 2); R(C.ink, x - 2, y - 2, 5, 2); R(C.greyLo, x, y - 18, 1, 16); R(C.yellow, x - 3, y - 22, 7, 4); R('#fff3b0', x - 2, y - 21, 5, 1); }
  function beanbag(x, y, col) { R(C.shadow, x - 6, y - 1, 13, 3); disc(x, y - 4, 5, shade(col, -0.25)); disc(x, y - 5, 4, col); R(shade(col, 0.35), x - 2, y - 8, 3, 1); }
  function sofa(x, y, w, col, back) { // back: 'top' or 'bottom'
    const by = back === 'bottom' ? y + 10 : y;
    block(x, y, w, 16, col, 0);
    R(shade(col, -0.15), x + 1, by + (back === 'bottom' ? 0 : 1), w - 2, 5);
    R(shade(col, 0.15), x + 3, back === 'bottom' ? y + 3 : y + 7, w / 2 - 4, 5); R(shade(col, 0.15), x + w / 2 + 1, back === 'bottom' ? y + 3 : y + 7, w / 2 - 4, 5);
    R(shade(col, -0.3), x, y, 3, 16); R(shade(col, -0.3), x + w - 3, y, 3, 16);
  }
  function armchair(x, y, col) { block(x, y, 12, 12, col, 0); R(shade(col, -0.2), x + 1, y + 1, 10, 4); R(shade(col, 0.2), x + 3, y + 6, 6, 4); }
  function rug(x, y, w, h, a, b, c) {
    R(shade(a, -0.2), x, y, w, h); R(a, x + 1, y + 1, w - 2, h - 2); R(b, x + 3, y + 3, w - 6, h - 6); R(a, x + 5, y + 5, w - 10, h - 10);
    for (let i = x + 8; i < x + w - 8; i += 6) { R(c, i, y + 3, 2, 2); R(c, i, y + h - 5, 2, 2); }
  }

  // ------------------------------------------------------------------ floors
  function planks(x, y, w, h, base, seed) {
    const rnd = rng(seed || 1); const tones = [base, shade(base, -0.05), shade(base, 0.06)];
    for (let ry = y; ry < y + h; ry += 4) {
      let rx = x - Math.floor(rnd() * 20);
      while (rx < x + w) {
        const len = 18 + Math.floor(rnd() * 22); const a = Math.max(rx, x), b = Math.min(rx + len, x + w);
        R(tones[Math.floor(rnd() * 3)], a, ry, b - a, Math.min(4, y + h - ry)); R(shade(base, -0.14), b - 1, ry, 1, Math.min(4, y + h - ry));
        rx += len;
      }
      R(shade(base, -0.12), x, ry + 3, w, 1);
    }
  }
  function tiles(x, y, w, h, base, line) {
    R(base, x, y, w, h);
    for (let i = x; i < x + w; i += 10) R(line, i, y, 1, h);
    for (let j = y; j < y + h; j += 10) R(line, x, j, w, 1);
    for (let i = x + 3; i < x + w; i += 20) for (let j = y + 3; j < y + h; j += 20) R(C.tileHi, i, j, 2, 1);
  }
  function carpet(x, y, w, h, base, seed) {
    R(base, x, y, w, h); const rnd = rng(seed || 3);
    for (let i = 0; i < w * h / 14; i++) R(rnd() < 0.5 ? shade(base, -0.08) : shade(base, 0.08), x + Math.floor(rnd() * w), y + Math.floor(rnd() * h), 1, 1);
  }
  function terracotta(x, y, w, h) {
    R('#d98b62', x, y, w, h);
    for (let j = y; j < y + h; j += 8) for (let i = x + ((j - y) / 8 % 2 ? 6 : 0); i < x + w; i += 12) { R('#c97a52', i, j, 12, 1); R('#c97a52', i, j, 1, 8); R('#e59c74', i + 2, j + 2, 3, 1); }
  }

  // ------------------------------------------------------------------ walls
  function wallFace(x, y, w, col, h) { h = h || 14; R(col, x, y, w, h); R(shade(col, 0.25), x, y, w, 1); R(shade(col, -0.12), x, y + h - 3, w, 3); R(shade(col, -0.28), x, y + h - 1, w, 1); }
  function glassFace(x, y, w, gaps, h) { // vertical glass partition seen from the front (12 px tall)
    h = h || 12;
    const inGap = (px) => gaps.some((gx) => px >= gx - 10 && px < gx + 10);
    for (let px = x; px < x + w; px++) {
      if (inGap(px)) continue;
      R(C.glass, px, y, 1, h);
      if ((px - x) % 18 === 0) R(C.frame, px, y, 2, h);
      const k = (px - x) % 18; if (k >= 4 && k <= 7) R(C.white, px, y + 2 + (7 - k), 1, 2);
    }
    for (const gx of gaps) { R(C.frame, gx - 11, y, 2, h); R(C.frame, gx + 9, y, 2, h); }
    for (let px = x; px < x + w; px++) if (!inGap(px)) { R(C.frame, px, y, 1, 1); R(C.glassLo, px, y + h - 2, 1, 2); }
  }
  function glassThin(x, y, w, gaps) { // glass partition seen from above (4 px)
    for (let px = x; px < x + w; px++) {
      if (gaps.some((gx) => px >= gx - 10 && px < gx + 10)) continue;
      R(C.glassLo, px, y, 1, 4); R(C.glass, px, y + 1, 1, 2);
      if ((px - x) % 18 === 0) R(C.frame, px, y, 2, 4);
    }
  }
  function vwall(x, y0, y1) { R(C.greyHi, x - 2, y0, 4, y1 - y0); R(C.white, x - 2, y0, 1, y1 - y0); R(C.grey, x + 1, y0, 1, y1 - y0); }

  // ------------------------------------------------------------------ outside
  function skyColors() {
    const h = new Date().getHours();
    if (h >= 7 && h < 17) return { mode: 'day', top: '#8fd0ff', bot: '#d8f1ff', bld: ['#9fb3cc', '#b5c6da', '#8aa0bb'], win: '#e3f4ff' };
    if ((h >= 17 && h < 20) || h === 6) return { mode: 'dusk', top: '#7a6bc9', bot: '#ffc19a', bld: ['#6d6a9a', '#857aa8', '#5d5a88'], win: '#ffd98a' };
    return { mode: 'night', top: '#1b2350', bot: '#3d3f7e', bld: ['#2b3264', '#343c74', '#252b58'], win: '#ffd23f' };
  }
  function drawOutside() {
    const s = skyColors(); const rnd = rng(42);
    for (let y = 0; y < 70; y++) { const t = y / 70; R(t < 0.5 ? s.top : s.bot, 0, y, W, 1); if (y % 3 === 0 && t > 0.35 && t < 0.65) R(s.bot, 0, y, W, 1); }
    if (s.mode === 'night') for (let i = 0; i < 40; i++) R('#fff7d6', Math.floor(rnd() * W), Math.floor(rnd() * 30), 1, 1);
    else if (s.mode === 'day') { disc(700, 18, 7, '#fff3a6'); for (const cx of [120, 330, 560]) { disc(cx, 20, 5, C.white); disc(cx + 7, 18, 6, C.white); disc(cx + 14, 21, 4, C.white); } }
    else disc(690, 52, 9, '#ffb36b');
    let x = 0;
    while (x < W) {
      const bw = 18 + Math.floor(rnd() * 26), bh = 22 + Math.floor(rnd() * 40); const col = s.bld[Math.floor(rnd() * 3)];
      R(col, x, 72 - bh, bw, bh); R(shade(col, 0.15), x, 72 - bh, bw, 1);
      for (let wy = 74 - bh; wy < 68; wy += 5) for (let wx = x + 3; wx < x + bw - 3; wx += 4) {
        const lit = s.mode === 'day' ? rnd() < 0.7 : rnd() < 0.45; if (lit) R(s.mode === 'day' ? s.win : s.win, wx, wy, 2, 2); else R(shade(col, -0.2), wx, wy, 2, 2);
      }
      x += bw + 1;
    }
    // Lawn + tree rows.
    R('#7cc85a', 0, 64, W, 30); for (let i = 0; i < 260; i++) R(rnd() < 0.5 ? '#6db84d' : '#8fd56a', Math.floor(rnd() * W), 64 + Math.floor(rnd() * 28), 2, 1);
    R('#7cc85a', 0, 90, 46, 380); R('#7cc85a', 754, 90, 46, 380);
    for (let i = 0; i < 200; i++) { R(rnd() < 0.5 ? '#6db84d' : '#8fd56a', Math.floor(rnd() * 40), 90 + Math.floor(rnd() * 380), 2, 1); R(rnd() < 0.5 ? '#6db84d' : '#8fd56a', 758 + Math.floor(rnd() * 40), 90 + Math.floor(rnd() * 380), 2, 1); }
    for (let tx = 14; tx < W; tx += 26) tree(tx + Math.floor(rnd() * 6), 92, 9 + Math.floor(rnd() * 3));
    for (let ty = 130; ty < 470; ty += 34) { tree(20, ty, 10); tree(780, ty + 14, 10); }
    // Bottom: lawn, hedges, flowers, sidewalk, street.
    R('#7cc85a', 0, 470, W, 30);
    for (let hx = 6; hx < W; hx += 1) if (hx < 330 || hx > 386) { R(C.leafLo, hx, 474, 1, 8); if ((hx * 7) % 5 === 0) R(C.leaf, hx, 474, 1, 3); }
    for (let i = 0; i < 26; i++) { const fx = 20 + i * 30; if (fx > 320 && fx < 396) continue; R(['#ff6fa1', C.yellow, '#ffffff', C.orange][i % 4], fx + 4, 486, 2, 2); R(['#ff6fa1', C.yellow, '#ffffff', C.orange][(i + 1) % 4], fx + 12, 489, 2, 2); R(C.leaf, fx + 8, 488, 2, 2); }
    R('#d9dce3', 0, 498, W, 22); for (let sx = 0; sx < W; sx += 16) R('#c4c8d1', sx, 498, 1, 22); R('#c4c8d1', 0, 509, W, 1); R(C.greyLo, 0, 519, W, 2);
    R('#4b4f5c', 0, 521, W, 39); for (let sx = 10; sx < W; sx += 40) R('#f1e7c4', sx, 539, 20, 2);
    R('#e8d7b8', 344, 470, 28, 28); for (let py = 472; py < 498; py += 6) R('#d6c39f', 344, py, 28, 1);
    R('#a5432f', 346, 472, 24, 7); R('#c45a42', 348, 474, 20, 3);
    for (const lx of [318, 398]) { R(C.shadow, lx - 3, 497, 8, 2); R(C.ink, lx - 1, 470, 3, 28); R(C.ink, lx - 3, 468, 7, 3); R('#fff3b0', lx - 2, 465, 5, 3); }
    // Bench and bikes on the sidewalk.
    block(220, 500, 28, 7, C.wood, 3); block(480, 500, 28, 7, C.wood, 3);
  }

  // ------------------------------------------------------------------ building + rooms
  const leds = []; let buildLight = null; let arcadeScreen = null; let gameTv = null; let ball = null;
  let boardCounts = {}, bookCounts = {};
  function drawBuilding() {
    // Outer walls.
    const ow = (x, y, w, h) => { R(C.slate, x, y, w, h); R(C.slateHi, x, y, w, 2); R(C.slateLo, x, y + h - 1, w, 1); };
    // Floors first.
    tiles(46, 204, 708, 22, C.tile, C.tileLine); // corridor 1
    tiles(46, 336, 708, 26, C.tile, C.tileLine); // corridor 2
    const fl = {
      games: () => carpet(46, 110, 160, 96, '#8f6bd1', 11),
      war: () => planks(206, 110, 224, 96, C.oak, 12),
      dir: () => planks(430, 110, 130, 96, C.oak2, 13),
      kitchen: () => planks(560, 110, 194, 96, C.oak3, 14),
      lab: () => tiles(46, 236, 140, 100, '#e9eef0', '#d7dfe2'),
      open: () => tiles(186, 236, 380, 100, C.tile, C.tileLine),
      lib: () => planks(566, 236, 188, 100, C.oak2, 15),
      rev: () => carpet(46, 370, 120, 94, '#e7d8bd', 16),
      focus: () => carpet(166, 370, 80, 94, '#ead9b8', 17),
      recep: () => terracotta(246, 370, 224, 94),
      vibes: () => planks(470, 370, 90, 94, C.oak3, 18),
      lounge: () => planks(560, 370, 194, 94, C.oak, 19),
    };
    Object.values(fl).forEach((f) => f());
    // Faces of the top row (outer wall) and of the rooms behind corridor glass.
    wallFace(46, 96, 160, '#efe2f8'); wallFace(430, 96, 130, C.cream); wallFace(560, 96, 194, '#fdf1dc');
    // War room glass back wall to the city.
    const s = skyColors();
    for (let x = 206; x < 430; x++) { R(x % 22 < 2 ? C.frame : (s.mode === 'night' ? '#2b3264' : s.bot), x, 96, 1, 14); }
    for (let x = 208; x < 430; x += 22) { R('rgba(255,255,255,0.6)', x + 5, 99, 1, 3); R('rgba(255,255,255,0.6)', x + 6, 98, 1, 2); R(s.bld[1], x + 2, 104, 8, 6); R(s.bld[0], x + 11, 101, 7, 9); }
    R(C.slateLo, 206, 108, 224, 2);
    glassFace(46, 224, 708, [116, 305, 660]);
    glassFace(46, 358, 708, [106, 206, 358, 484, 657]);
    // Reception wooden feature wall + good vibes cream wall (over the glass).
    planks(268, 358, 180, 12, C.wood, 21); R(C.woodLo, 268, 368, 180, 2);
    wallFace(498, 358, 62, C.cream, 12);
    glassThin(46, 202, 708, [126, 318, 495, 657]);
    glassThin(46, 334, 708, [305]);
    for (const x of [206, 430, 560]) vwall(x, 96, 204);
    for (const x of [186, 566]) vwall(x, 224, 336);
    for (const x of [166, 246, 470, 560]) vwall(x, 358, 464);
    ow(40, 90, 720, 6); ow(40, 90, 6, 380); ow(754, 90, 6, 380);
    ow(40, 464, 304, 6); ow(372, 464, 388, 6);
    // Entrance glass doors.
    R(C.glass, 344, 464, 28, 6); R(C.frame, 344, 464, 28, 1); R(C.frame, 357, 464, 2, 6); R(C.white, 348, 466, 1, 2); R(C.white, 362, 466, 1, 2);
  }

  function drawGames() {
    neon('GAME ROOM', 92, 99, '#ff4fd8', 1); R('#2b1d47', 90, 97, 40, 1);
    block(52, 98, 32, 10, C.wood, 2); // trophy shelf
    for (const [tx, col] of [[56, C.yellow], [64, '#cfd4de'], [72, C.orange], [78, C.yellow]]) { R(col, tx, 100, 4, 3); R(col, tx + 1, 103, 2, 2); R(shade(col, -0.3), tx, 105, 4, 1); }
    // TV on the wall + console.
    R(C.ink, 140, 97, 32, 16); R(C.screen, 142, 99, 28, 11); gameTv = { x: 142, y: 99, w: 28, h: 11 };
    block(146, 113, 20, 5, C.black, 2); R(C.white, 150, 114, 4, 2); R(C.teal, 158, 114, 3, 2);
    // Arcade.
    block(180, 104, 18, 32, '#5b3fb0', 3); R('#ff4fd8', 182, 106, 14, 4); R(C.ink, 182, 112, 14, 11);
    arcadeScreen = { x: 183, y: 113, w: 12, h: 9 }; R(C.black, 181, 126, 16, 4); R(C.red, 184, 127, 2, 2); R(C.yellow, 189, 127, 2, 2); R(C.teal, 192, 127, 2, 2);
    // Ping-pong.
    rug(76, 132, 76, 38, '#6a4ab8', '#7b5ad0', '#ffd23f');
    block(88, 140, 44, 24, '#1f8a6a', 0); R(C.white, 89, 141, 42, 1); R(C.white, 89, 162, 42, 1); R(C.white, 89, 151, 42, 1); R(C.white, 109, 138, 2, 27);
    R(C.greyLo, 90, 164, 2, 4); R(C.greyLo, 128, 164, 2, 4);
    ball = { x0: 92, x1: 128, y: 150 };
    // Bean bags + foosball.
    beanbag(150, 136, C.purple); beanbag(170, 136, C.yellow); beanbag(60, 192, C.orange); beanbag(74, 196, C.teal);
    block(158, 172, 28, 14, '#1f8a6a', 2); R(C.woodLo, 158, 172, 28, 2); for (let i = 0; i < 4; i++) R(C.greyHi, 162 + i * 6, 170, 1, 18);
    plant(54, 202, 1); plant(198, 202, 1); tallPlant(200, 168);
    lamp(54, 150);
  }

  function drawWar() {
    // Jira wall screen with real sticky notes.
    R(C.ink, 262, 97, 112, 30); R('#fbf6e8', 264, 99, 108, 26);
    const cols = [['TRIADO', 'triaged', '#6fb3ec'], ['IMPLEM.', 'implemented', '#7ed957'], ['FALLÓ', 'failed', '#ff7a7a']];
    cols.forEach(([label, k, col], i) => {
      const x0 = 266 + i * 36; text(label, x0, 101, C.navy, 1); R('#d8ccb0', x0 + 33, 100, 1, 24);
      const n = Math.min(boardCounts[k] || 0, 12);
      for (let j = 0; j < n; j++) { const sx = x0 + (j % 4) * 8, sy = 108 + Math.floor(j / 4) * 6; R(shade(col, -0.25), sx, sy + 4, 6, 1); R(col, sx, sy, 6, 4); }
    });
    // Little chart on the side.
    R(C.ink, 380, 100, 26, 18); R('#203048', 381, 101, 24, 16); [5, 9, 7, 12, 10].forEach((h, i) => R([C.teal, C.yellow, C.orange, C.teal, C.purple][i], 383 + i * 4, 116 - h, 3, h));
    // Long table with 12 chairs.
    for (let i = 0; i < 6; i++) { chair(256 + i * 22, 128, C.black, 'down'); }
    block(250, 140, 136, 28, C.wood, 22); R(C.woodHi, 252, 142, 132, 1);
    for (let i = 0; i < 6; i++) { R(C.white, 262 + i * 22, 146, 6, 4); R(C.ink, 264 + i * 22, 152, 3, 1); }
    R(C.greyHi, 314, 154, 8, 3); // phone
    for (let i = 0; i < 6; i++) chair(256 + i * 22, 172, C.black, 'up');
    // Flipchart.
    R(C.greyLo, 222, 120, 1, 24); R(C.greyLo, 236, 120, 1, 24); block(218, 112, 22, 22, '#ffffff', 0);
    R(C.red, 221, 116, 14, 1); R(C.blue, 221, 119, 10, 1); R(C.yellow, 222, 124, 5, 4); R(C.teal, 229, 124, 5, 4); R('#ff9fc4', 222, 129, 5, 3);
    plant(214, 202, 1); plant(424, 202, 1); tallPlant(420, 132);
  }

  function drawDir() {
    books(434, 98, 30, 3, null, 31);
    art(470, 98, 18, 11, 5); art(492, 99, 12, 9, 9);
    R(C.yellow, 520, 100, 6, 4); R(C.yellow, 522, 104, 2, 3); R(C.woodLo, 519, 107, 8, 2); // trophy on shelf
    block(514, 107, 18, 3, C.wood, 1);
    rug(446, 146, 100, 44, '#d1495b', '#f3c677', '#26305a');
    chair(500, 116, '#7a4b2a', 'down');
    block(478, 126, 54, 16, '#8c5a2e', 10); R(C.ink, 494, 120, 16, 9); R('#3d8bfd', 495, 121, 14, 6); R(C.greyLo, 501, 129, 2, 2);
    R(C.greyHi, 496, 133, 12, 2); R(C.white, 484, 131, 6, 4); R(C.ink, 485, 132, 4, 1); R(C.yellow, 522, 130, 3, 4); // papers, pencil cup
    plate('ADRIAN', 505, 143);
    armchair(476, 162, C.teal); armchair(516, 162, C.teal);
    plant(438, 202, 1.3); plant(552, 202, 1); lamp(548, 140);
  }

  function drawKitchen() {
    // Upper cabinets, counter, sink, coffee machine.
    for (let i = 0; i < 5; i++) { block(566 + i * 18, 97, 17, 9, '#f4f4f0', 0); R(C.greyLo, 573 + i * 18, 102, 3, 1); }
    block(566, 110, 136, 12, '#f4f4f0', 4); R('#b9c1cc', 566, 110, 136, 2);
    R(C.greyLo, 598, 112, 18, 3); R('#cfe6f5', 600, 113, 14, 1); R(C.greyLo, 606, 108, 2, 4);
    block(640, 103, 12, 11, C.black, 2); R(C.red, 648, 105, 2, 1); R(C.white, 644, 109, 3, 3);
    R(C.white, 656, 108, 3, 3); R(C.white, 661, 108, 3, 3); R(C.yellow, 672, 106, 10, 5); disc(677, 106, 2, C.red); disc(674, 105, 1, C.green); // fruit
    R(C.teal, 688, 104, 8, 6); // kettle-ish
    // Water dispenser + fridge.
    block(706, 112, 12, 22, '#f4f4f0', 3); R('#6fc3f0', 707, 104, 10, 9); R('#a8dcf6', 708, 105, 3, 6); R(C.blue, 710, 120, 4, 2);
    block(724, 98, 24, 42, '#e9edf3', 4); R(C.greyLo, 744, 108, 1, 10); R(C.greyLo, 744, 122, 1, 10); R(C.greyHi, 725, 118, 22, 1);
    R(C.red, 728, 104, 3, 3); R(C.yellow, 734, 106, 3, 3); // magnets
    // Long table with yellow stools.
    for (const sx of [604, 628, 676]) { R(C.shadow, sx - 3, 150, 9, 2); R(C.greyLo, sx, 148, 2, 4); R(C.yellow, sx - 3, 144, 8, 4); R(shade(C.yellow, 0.4), sx - 3, 144, 8, 1); }
    block(598, 154, 112, 18, C.wood, 13); R(C.woodHi, 600, 156, 108, 1);
    disc(640, 160, 4, '#f4f4f0'); disc(639, 159, 1, C.red); disc(642, 160, 1, C.yellow); disc(640, 158, 1, C.green); // fruit bowl
    R(C.white, 614, 160, 3, 3); R(C.white, 690, 159, 3, 3); R(C.teal, 666, 158, 4, 3);
    for (const sx of [618, 662, 698]) { R(C.shadow, sx - 3, 186, 9, 2); R(C.greyLo, sx, 182, 2, 4); R(C.yellow, sx - 3, 177, 8, 5); R(shade(C.yellow, 0.4), sx - 3, 177, 8, 1); }
    plant(570, 202, 1); plant(748, 202, 1.1); tallPlant(574, 146);
    art(612, 98, 0, 0, 1);
  }

  function drawLab() {
    for (let i = 0; i < 3; i++) {
      const x = 52 + i * 18; block(x, 236, 16, 36, '#2f3547', 3);
      for (let r = 0; r < 6; r++) { R('#1f2433', x + 2, 241 + r * 5, 12, 3); leds.push({ x: x + 3, y: 242 + r * 5 }, { x: x + 6, y: 242 + r * 5 }); }
    }
    R(C.greyLo, 110, 238, 1, 18); block(106, 256, 10, 3, C.ink, 1); buildLight = { x: 107, y: 234, w: 7, h: 6 };
    R(C.ink, 106, 233, 9, 1);
    // Test bench.
    block(120, 284, 58, 16, '#e9edf3', 6);
    R(C.ink, 128, 278, 14, 9); R(C.screen, 129, 279, 12, 6); (screens.lab || (screens.lab = [])).push({ x: 129, y: 279, w: 12, h: 6 });
    R(C.ink, 150, 280, 6, 10); R('#6fc3f0', 151, 281, 4, 7); R(C.ink, 160, 281, 6, 9); R('#7ed957', 161, 282, 4, 6); R(C.orange, 168, 286, 6, 4);
    R(C.greyHi, 130, 293, 10, 2);
    chair(144, 302, C.black, 'up');
    // Rig rack on the right wall.
    block(164, 240, 18, 30, C.greyHi, 3); for (let r = 0; r < 4; r++) { R(C.ink, 167, 244 + r * 6, 12, 4); R(r % 2 ? C.teal : C.yellow, 168, 245 + r * 6, 2, 1); }
    plant(56, 332, 1); plant(180, 332, 1); R(C.yellow, 60, 290, 30, 2); R(C.ink, 62, 290, 4, 2); R(C.ink, 74, 290, 4, 2); // floor tape
  }

  function drawOpen() {
    for (const [id, d] of Object.entries(DESKS)) desk(d.x, d.y, id);
    DECO_DESKS.forEach(([x, y], i) => desk(x, y, 'deco' + i));
    // Central planter with tree and yellow cushions.
    block(340, 266, 70, 40, C.wood, 6); R('#6b4a2a', 343, 272, 64, 31);
    for (let i = 0; i < 14; i++) R(i % 2 ? C.leaf : C.leafHi, 346 + i * 4, 274 + (i % 3) * 2, 3, 2);
    R(C.woodLo, 373, 262, 4, 26); disc(375, 254, 14, C.leafLo); disc(370, 250, 11, C.leaf); disc(380, 246, 9, C.leaf); disc(372, 243, 6, C.leafHi);
    for (const [cx, cy] of [[334, 272], [334, 290], [416, 272], [416, 290], [356, 310], [376, 310], [396, 310]]) { R(C.shadow, cx - 4, cy + 3, 9, 2); R(shade(C.yellow, -0.2), cx - 4, cy - 2, 9, 6); R(C.yellow, cx - 3, cy - 2, 7, 4); }
    art(196, 226, 0, 0, 1);
    tallPlant(554, 270); tallPlant(554, 330); tallPlant(194, 284); plant(450, 332, 1); plant(276, 332, 1);
    R(C.greyHi, 520, 316, 30, 14); R(C.white, 521, 317, 28, 6); R(C.teal, 523, 319, 6, 1); R(C.orange, 531, 319, 8, 1); // printer/table
  }

  function drawLib() {
    const spineFor = buildSpines();
    let idx = 0;
    const pick = () => (idx < spineFor.length ? spineFor[idx++] : null);
    books(572, 236, 70, 4, () => pick(), 51);
    books(680, 236, 70, 4, () => pick(), 52);
    // Legend under shelves.
    // Reading table.
    rug(600, 288, 116, 40, '#26305a', '#3d4b86', '#ffd23f');
    block(610, 296, 92, 18, C.wood, 12); R(C.white, 624, 300, 10, 6); R(C.ink, 626, 302, 6, 1); R(C.white, 660, 301, 8, 5); R(C.teal, 680, 300, 6, 7);
    R(C.greyLo, 696, 290, 1, 8); R(C.yellow, 693, 288, 7, 3); // lamp
    chair(636, 316, C.navy, 'up'); chair(668, 316, C.navy, 'up');
    armchair(732, 300, C.orange); plant(574, 332, 1); plant(748, 290, 1); tallPlant(748, 334);
  }
  function buildSpines() {
    const order = ['Approved', 'Draft', 'In review', 'Implemented', 'Obsolete'];
    const col = { Approved: '#6fb3ec', Implemented: '#58c25a', Draft: '#ffd23f', 'In review': '#a678f0', Obsolete: '#a3aaba' };
    const out = [];
    for (const k of order) for (let i = 0; i < (bookCounts[k] || 0); i++) out.push(col[k]);
    for (const [k, n] of Object.entries(bookCounts)) if (!order.includes(k)) for (let i = 0; i < n; i++) out.push('#e07a52');
    return out;
  }

  function drawRev() {
    // Whiteboard on wheels.
    R(C.greyLo, 60, 398, 1, 10); R(C.greyLo, 98, 398, 1, 10); block(54, 374, 52, 26, '#ffffff', 0);
    R(C.red, 58, 378, 18, 1); R(C.blue, 58, 382, 26, 1); R(C.ink, 58, 386, 14, 1); R(C.green, 80, 386, 2, 2); R(C.ink, 86, 378, 14, 10); R('#ffffff', 87, 379, 12, 8); R(C.red, 89, 381, 8, 1);
    R(C.yellow, 92, 390, 6, 5); R('#ff9fc4', 84, 391, 6, 4);
    // Quiet desk with magnifier.
    rug(64, 420, 70, 30, '#cbb48f', '#e7d8bd', '#8a5cd6');
    block(110, 410, 48, 14, C.oak3, 9); disc(122, 414, 3, C.greyLo); disc(122, 414, 2, '#bde8ff'); R(C.woodLo, 125, 417, 4, 2); R(C.white, 134, 412, 10, 6); R(C.ink, 136, 414, 6, 1);
    chair(130, 428, C.navy, 'up');
    plant(52, 462, 1); plant(160, 462, 1); lamp(152, 404);
  }

  function drawFocus() {
    const booth = (x, col) => {
      block(x, 372, 32, 40, col, 4); R(C.glass, x + 3, 378, 26, 30); R(C.white, x + 5, 380, 1, 6); R(C.white, x + 6, 379, 1, 3);
      R(shade(col, 0.3), x + 2, 373, 28, 1); R('#fff3b0', x + 13, 375, 6, 2); R(shade(col, -0.2), x + 8, 398, 16, 6);
    };
    booth(172, C.teal); booth(210, C.orange);
    plant(170, 462, 1); plant(242, 462, 1); rug(178, 430, 60, 24, '#e07a52', '#f2b48c', '#ffffff');
  }

  function drawRecep() {
    neon('STRATIS', 330, 359, '#3ff0ff', 2);
    block(318, 392, 80, 16, C.wood, 6); R(C.woodHi, 320, 394, 76, 1); R(C.ink, 350, 386, 14, 8); R(C.screen, 351, 387, 12, 5); R(C.white, 330, 395, 6, 3); R(C.teal, 384, 394, 4, 4);
    chair(354, 380, C.black, 'down');
    for (const x of [258, 274, 428, 444]) armchair(x, 412, C.blue);
    block(266, 430, 18, 10, C.oak3, 4); R(C.white, 270, 432, 6, 3);
    tallPlant(252, 400); tallPlant(462, 400); plant(300, 460, 1.2); plant(416, 460, 1.2);
    rug(330, 420, 56, 30, '#22b5a5', '#7fd8cf', '#ffffff');
  }

  function drawVibes() {
    text('GOOD', 506, 360, C.orange, 1); text('VIBES', 525, 360, C.purple, 1); R(C.yellow, 506, 366, 38, 1);
    sofa(500, 374, 52, C.purple, 'top');
    // Guitar on a stand.
    R(C.woodLo, 549, 396, 1, 16); disc(549, 418, 4, C.orange); disc(549, 412, 3, C.orange); R(C.ink, 548, 416, 2, 2); R(C.woodLo, 548, 398, 2, 12);
    rug(486, 414, 60, 30, '#ffd23f', '#ffe68a', '#8a5cd6');
    plant(476, 462, 1); lamp(478, 410); tallPlant(554, 460);
  }

  function drawLounge() {
    // TV with a landscape on a low cabinet.
    block(584, 380, 44, 8, C.wood, 3);
    R(C.ink, 586, 366, 40, 16); R('#8fd0ff', 588, 368, 36, 6); R('#7cc85a', 588, 374, 36, 6); R('#fff3a6', 616, 369, 3, 3); R('#4f9a3c', 594, 372, 8, 3);
    rug(590, 398, 100, 50, '#26305a', '#ffd23f', '#22b5a5');
    block(600, 404, 32, 10, C.oak3, 4); R(C.white, 606, 406, 4, 3); R(C.teal, 620, 406, 4, 3);
    sofa(588, 428, 56, C.navy, 'bottom');
    armchair(684, 398, C.teal); armchair(684, 420, C.orange);
    beanbag(724, 396, C.purple); beanbag(728, 440, C.yellow);
    books(738, 366, 14, 3, null, 61);
    plant(566, 462, 1.2); plant(748, 462, 1.2); tallPlant(668, 386); lamp(570, 420);
  }

  function drawSigns() {
    for (const [id, r] of Object.entries(ROOMS)) {
      const d = r.doors[0]; const label = r.name.toUpperCase();
      if (r.y0 === R1[0]) plate(label, Math.min(Math.max(d.x + 12 + textW(label, 1) / 2, r.x0 + textW(label, 1) / 2 + 6), r.x1 - textW(label, 1) / 2 - 6), 192);
      else plate(label, Math.min(Math.max(d.x + 16 + textW(label, 1) / 2, r.x0 + textW(label, 1) / 2 + 5), r.x1 - textW(label, 1) / 2 - 5), r.y0 + 1);
    }
  }

  let bg = null;
  function buildBackground() {
    for (const k of Object.keys(screens)) delete screens[k];
    leds.length = 0;
    bg = document.createElement('canvas'); bg.width = W; bg.height = H;
    g = bg.getContext('2d'); g.imageSmoothingEnabled = false;
    drawOutside(); drawBuilding();
    drawGames(); drawWar(); drawDir(); drawKitchen(); drawLab(); drawOpen(); drawLib(); drawRev(); drawFocus(); drawRecep(); drawVibes(); drawLounge();
    drawSigns();
  }

  // ------------------------------------------------------------------ people
  const chars = {};
  const START = { triage: 'coffee', autoimpl: 'pong1', investigator: 'pong2', reviewer: 'sofa1', specwriter: 'vibe2', ceo: 'ceoDesk' };
  let labelsEl, chipsEl, container, canvas, ctx;
  let selectHandler = null, selected = null, buildStatus = null;

  function makeChar(id) {
    const el = document.createElement('div'); el.className = 'who'; el.dataset.char = id;
    const info = id === 'ceo' ? CEO : ROLES[id];
    el.innerHTML = `<div class="bubble idle"></div><div class="npill"><i class="pdot" style="background:${info.dot}"></i><span class="pname"></span><span class="badge" hidden></span></div>`;
    el.querySelector('.pname').textContent = info.name;
    if (id === 'ceo') { el.classList.add('ceo'); el.querySelector('.bubble').textContent = 'en su oficina'; }
    el.addEventListener('click', (e) => { e.stopPropagation(); emitSelect(id); });
    labelsEl.appendChild(el);
    const s = id === 'ceo' ? CEO_DESK : ACTS[START[id]];
    chars[id] = { id, el, bubble: el.querySelector('.bubble'), badge: el.querySelector('.badge'), x: s.pos[0], y: s.pos[1], dir: s.face, state: 'idle', text: '',
      path: [], spot: { key: START[id], ...s }, atGoal: true, wait: 2 + Math.random() * 5, stateT: 0, phase: Math.random() * 6, walking: false };
  }
  function spotFor(c, key) {
    if (key === 'station') return { key, ...STATIONS[c.id] };
    if (key === 'ceoDesk') return { key, ...CEO_DESK };
    if (key === 'desk') { const d = DESKS[c.id]; return { key, room: 'open', pos: [d.x + 12, d.y + 26], face: 'up', pose: 'sit', anim: 'typeSlow', via: d.via }; }
    return { key, ...ACTS[key] };
  }
  function pickDoor(room, corr) { const ds = ROOMS[room].doors; return ds.find((d) => d.c === corr) || ds[0]; }
  function goTo(c, spot) {
    const pts = []; const rf = roomAt(c.x, c.y); const rt = spot.room;
    const back = c.spot && c.spot.via && c.atGoal ? [...c.spot.via].reverse() : [];
    let cur;
    if (rf === 'c1' || rf === 'c2') { cur = rf; pts.push([c.x, CY[cur]]); }
    else {
      const want = pickDoor(rt, null).c;
      const d = pickDoor(rf, rf === rt ? null : want);
      pts.push(...back, [d.x, d.iy]);
      if (rf === rt) { pts.push(...(spot.via || []), spot.pos); c.path = pts; c.spot = spot; c.atGoal = false; return; }
      pts.push([d.x, CY[d.c]]); cur = d.c;
    }
    const td = pickDoor(rt, cur);
    if (td.c !== cur) { pts.push([CONNECT_X, CY[cur]], [CONNECT_X, CY[td.c]]); cur = td.c; }
    pts.push([td.x, CY[cur]], [td.x, td.iy], ...(spot.via || []), spot.pos);
    c.path = pts; c.spot = spot; c.atGoal = false;
  }
  const occupied = (key, except) => Object.values(chars).some((o) => o !== except && o.spot && o.spot.key === key);
  function pickIdle(c) {
    if (c.id === 'ceo') {
      if (!c.spot || c.spot.key !== 'ceoDesk') return 'ceoDesk';
      const free = CEO_ACTS.filter((k) => !occupied(k, c));
      return Math.random() < 0.6 || !free.length ? 'ceoDesk' : free[Math.floor(Math.random() * free.length)];
    }
    const free = Object.keys(ACTS).filter((k) => !occupied(k, c));
    const wts = free.map((k) => (ACTS[k].pair && occupied(ACTS[k].pair, c) ? 6 : k === (c.spot && c.spot.key) ? 0.2 : 1));
    free.push('desk'); wts.push(1.5);
    let r = Math.random() * wts.reduce((a, b) => a + b, 0);
    for (let i = 0; i < free.length; i++) { r -= wts[i]; if (r <= 0) return free[i]; }
    return 'desk';
  }

  const BADGE = { working: 'trabajando', failed: 'falló', success: 'listo' };
  function setState(id, state, text) {
    const c = chars[id]; if (!c) return;
    c.text = text || ''; c.bubble.textContent = c.text || '…'; c.bubble.className = 'bubble ' + state;
    c.badge.hidden = !BADGE[state]; c.badge.textContent = BADGE[state] || ''; c.badge.className = 'badge ' + state;
    c.el.title = ROLES[id].name + ' — ' + (c.text || state);
    if (c.state === state) return;
    const prev = c.state; c.state = state; c.stateT = 0;
    if (state === 'working') goTo(c, spotFor(c, 'station'));
    else if (state === 'success' || state === 'failed') { if (!c.atGoal) { c.path = []; c.atGoal = true; c.spot = { key: 'here', room: roomAt(c.x, c.y), pos: [c.x, c.y], face: c.dir, pose: 'stand', anim: 'look' }; } }
    else if (prev !== 'idle') c.wait = 2 + Math.random() * 2;
  }

  function update(c, dt) {
    c.stateT += dt; c.walking = false;
    if (c.path.length) {
      const [tx, ty] = c.path[0]; const dx = tx - c.x, dy = ty - c.y, d = Math.hypot(dx, dy);
      const step = (reduced ? 120 : 34) * dt;
      if (d <= step) { c.x = tx; c.y = ty; c.path.shift(); if (!c.path.length) { c.atGoal = true; c.dir = c.spot.face; } }
      else { c.x += (dx / d) * step; c.y += (dy / d) * step; c.walking = true; c.dir = Math.abs(dx) > Math.abs(dy) ? (dx > 0 ? 'right' : 'left') : (dy > 0 ? 'down' : 'up'); }
    } else if (c.state === 'idle') {
      c.wait -= dt;
      const lonely = c.atGoal && c.spot && c.spot.pair && !occupied(c.spot.pair, c) && c.stateT > 9;
      if (c.wait <= 0 || lonely) {
        const next = pickIdle(c); goTo(c, spotFor(c, next));
        c.wait = next === 'ceoDesk' ? 18 + Math.random() * 20 : 8 + Math.random() * 9; c.stateT = 0;
        if (c.id === 'ceo') c.bubble.textContent = next === 'ceoDesk' ? 'en su oficina' : 'de pausa';
      }
    }
  }

  // Person sprite: ~10×16, feet at (x, y).
  function drawPerson(c, t) {
    const L = LOOKS[c.id]; let x = Math.round(c.x), y = Math.round(c.y);
    const s = c.atGoal && c.spot ? c.spot : null;
    const sit = !c.walking && s && ['sit', 'stool', 'sofa', 'bean'].includes(s.pose) && c.state !== 'success' && c.state !== 'failed';
    const dir = c.dir;
    if (c.state === 'success' && !reduced) y -= Math.round(Math.max(0, Math.sin(t * 8)) * (c.stateT < 6 ? 4 : 1));
    if (c.state === 'failed' && !reduced && c.stateT < 4) x += Math.round(Math.sin(t * 30));
    if (sit) y += s.pose === 'bean' ? 3 : 2;
    R('rgba(40,30,60,0.25)', x - 4, Math.round(c.y) - 1, 9, 2);
    const fr = c.walking ? Math.floor(t * 8) % 4 : 0; const lo = [0, 1, 0, -1][fr];
    // Legs.
    if (!sit) {
      R(L.pants, x - 3, y - 5 - (lo > 0 ? 1 : 0), 3, 4); R(L.pants, x + 1, y - 5 - (lo < 0 ? 1 : 0), 3, 4);
      R(L.shoes, x - 3, y - 1 - (lo > 0 ? 1 : 0), 3, 1); R(L.shoes, x + 1, y - 1 - (lo < 0 ? 1 : 0), 3, 1);
    } else if (dir !== 'up') { R(L.pants, x - 3, y - 4, 7, 2); R(L.shoes, x - 3, y - 2, 2, 1); R(L.shoes, x + 2, y - 2, 2, 1); }
    // Torso.
    const ty = y - 10;
    R(L.shirt, x - 4, ty, 8, 6); R(shade(L.shirt, -0.18), x + 3, ty, 1, 6); R(shade(L.shirt, 0.2), x - 4, ty, 8, 1);
    if (c.id === 'reviewer' && dir === 'down') { R(C.red, x - 1, ty + 1, 2, 4); }
    if (c.id === 'autoimpl') { R('#d7ff4a', x - 4, ty + 3, 8, 1); }
    // Arms.
    const anim = s ? s.anim : null; let la = 0, ra = 0, raise = false, armsUp = false;
    if (c.walking) { la = lo; ra = -lo; }
    if (c.state === 'success' || c.state === 'failed') armsUp = true;
    else if (s && !c.walking) {
      if (anim === 'type' || anim === 'arcade' || anim === 'foos' || anim === 'pad') { la = Math.floor(t * 12) % 2; ra = Math.floor(t * 12 + 1) % 2; }
      if (anim === 'board' || anim === 'browse') raise = true;
      if (anim === 'sip') ra = Math.sin(t * 1.5 + c.phase) > 0.3 ? -3 : 0;
    }
    if (armsUp) { R(L.shirt, x - 6, ty - 4, 2, 5); R(L.shirt, x + 4, ty - 4, 2, 5); R(L.skin, x - 6, ty - 5, 2, 1); R(L.skin, x + 4, ty - 5, 2, 1); }
    else {
      R(L.shirt, x - 6, ty + 1 + la, 2, 4); R(L.skin, x - 6, ty + 5 + la, 2, 1);
      if (raise) { R(L.shirt, x + 4, ty - 4 + (Math.floor(t * 3) % 2), 2, 5); R(L.skin, x + 4, ty - 5 + (Math.floor(t * 3) % 2), 2, 1); }
      else { R(L.shirt, x + 4, ty + 1 + ra, 2, 4); R(L.skin, x + 4, ty + 5 + ra, 2, 1); }
    }
    // Hand props.
    if (s && !c.walking && !armsUp) {
      if (anim === 'sip') R(C.white, x + 5, ty + 3 + ra, 2, 2);
      if (anim === 'paddle') { R(C.red, x + (dir === 'left' ? -7 : 5), ty + 2 + Math.floor(t * 6) % 2, 2, 3); }
      if (anim === 'pad') R(C.ink, x - 3, ty + 4, 6, 2);
      if (anim === 'phone') R(C.ink, x + 3, y - 15, 2, 3);
      if (anim === 'board') R(C.blue, x + 4, ty - 6, 1, 2);
      if (anim === 'guitar') { disc(x + 2, ty + 4, 2, C.orange); R(C.woodLo, x - 5, ty + 2, 6, 1); }
      if (anim === 'write') R(C.yellow, x + 5, ty + 3, 1, 2);
    }
    if (c.id === 'investigator' && !armsUp) { disc(x + 6, ty + 4, 1, '#bde8ff'); R(C.woodLo, x + 5, ty + 6, 1, 2); }
    // Head.
    const hy = y - 16;
    R(L.skin, x - 3, hy + 1, 7, 6);
    if (dir === 'up') R(L.hair, x - 3, hy, 7, 6);
    else {
      R(L.hair, x - 3, hy, 7, 2);
      if (dir === 'down') { R(L.hair, x - 3, hy + 2, 1, 2); R(L.hair, x + 3, hy + 2, 1, 2); R(C.ink, x - 2, hy + 3, 1, 1); R(C.ink, x + 1, hy + 3, 1, 1); R(shade(L.skin, -0.15), x - 1, hy + 5, 2, 1); }
      if (dir === 'left') { R(L.hair, x + 1, hy + 2, 3, 3); R(C.ink, x - 2, hy + 3, 1, 1); }
      if (dir === 'right') { R(L.hair, x - 3, hy + 2, 3, 3); R(C.ink, x + 2, hy + 3, 1, 1); }
    }
    // Accessories.
    if (c.id === 'triage') { R('#5a3e27', x - 5, hy, 11, 1); R('#5a3e27', x - 3, hy - 3, 7, 3); R(C.ink, x - 3, hy - 1, 7, 1); }
    if (c.id === 'autoimpl') { R(C.yellow, x - 4, hy - 2, 9, 3); R(shade(C.yellow, 0.4), x - 3, hy - 2, 4, 1); R(shade(C.yellow, -0.2), x - 5, hy, 11, 1); }
    if ((c.id === 'investigator' || c.id === 'reviewer') && dir !== 'up') { R(C.ink, x - 3, hy + 3, 7, 1); }
    if (c.id === 'specwriter') { R('#5b3a8f', x - 4, hy - 1, 8, 2); R('#5b3a8f', x + 1, hy - 2, 2, 1); }
    if (c.id === 'ceo') { R(C.white, x - 1, ty, 2, 2); if (dir === 'down') R(C.yellow, x - 1, ty + 2, 2, 3); R('#9aa1b1', x - 3, hy, 1, 1); R('#9aa1b1', x + 3, hy, 1, 1); }
    if (c.state === 'failed') { R(C.red, x - 1, hy - 8, 2, 4); R(C.red, x - 1, hy - 3, 2, 1); }
  }

  // Mascot robot wandering around reception.
  const robot = { x: 300, y: 446, path: [], wait: 3 };
  const ROBOT_SPOTS = [[290, 446], [420, 446], [358, 418], [300, 430], [440, 432]];
  function updateRobot(dt) {
    if (robot.path.length) { const [tx, ty] = robot.path[0]; const dx = tx - robot.x, dy = ty - robot.y, d = Math.hypot(dx, dy), st = 18 * dt; if (d <= st) { robot.x = tx; robot.y = ty; robot.path.shift(); } else { robot.x += dx / d * st; robot.y += dy / d * st; } }
    else if ((robot.wait -= dt) <= 0) { robot.path = [ROBOT_SPOTS[Math.floor(Math.random() * ROBOT_SPOTS.length)]]; robot.wait = 4 + Math.random() * 6; }
  }
  function drawRobot(t) {
    const x = Math.round(robot.x), y = Math.round(robot.y) - (reduced ? 0 : Math.round(Math.abs(Math.sin(t * 4))));
    R('rgba(40,30,60,0.25)', x - 4, Math.round(robot.y) - 1, 9, 2);
    R(C.greyLo, x - 4, y - 2, 3, 2); R(C.greyLo, x + 2, y - 2, 3, 2);
    R('#e9edf3', x - 4, y - 9, 9, 7); R(C.teal, x - 2, y - 7, 5, 3);
    R('#e9edf3', x - 3, y - 14, 7, 5); R(C.ink, x - 2, y - 13, 5, 3); R(Math.floor(t * 2) % 5 ? '#3ff0ff' : C.ink, x - 1, y - 12, 1, 1); R(Math.floor(t * 2) % 5 ? '#3ff0ff' : C.ink, x + 1, y - 12, 1, 1);
    R(C.greyLo, x, y - 16, 1, 2); R(Math.floor(t * 3) % 2 ? C.red : '#ffb3b3', x, y - 17, 1, 1);
  }

  // ------------------------------------------------------------------ animated layer
  function drawDynamic(t) {
    // LEDs.
    for (let i = 0; i < leds.length; i++) { const v = Math.sin(i * 12.9898 + Math.floor(t * (reduced ? 1 : 5)) * 78.233) * 43758.5453; const f = v - Math.floor(v); R(f < 0.55 ? '#58e06a' : f < 0.8 ? '#ffd23f' : '#2a2f40', leds[i].x, leds[i].y, 2, 1); }
    // Build light.
    if (buildLight) { const b = buildLight; const col = buildStatus === 'ok' ? '#58e06a' : buildStatus === 'fail' ? (Math.floor(t * 2) % 2 || reduced ? '#ff4b4b' : '#7a2a2a') : '#8a90a0'; R(C.ink, b.x - 1, b.y - 1, b.w + 2, b.h + 2); R(col, b.x, b.y, b.w, b.h); R('rgba(255,255,255,0.6)', b.x + 1, b.y + 1, 2, 1); if (buildStatus) { g.globalAlpha = 0.25; R(col, b.x - 3, b.y - 3, b.w + 6, b.h + 6); g.globalAlpha = 1; } }
    // Arcade screen.
    if (arcadeScreen) { const a = arcadeScreen; R('#120b2a', a.x, a.y, a.w, a.h); const k = Math.floor(t * 4); R(['#3ff0ff', '#ff4fd8', '#ffd23f'][k % 3], a.x + (k * 3) % (a.w - 2), a.y + 2 + (k % 4), 2, 2); R('#58e06a', a.x + 1, a.y + a.h - 2, a.w - 2, 1); }
    // Game room TV.
    if (gameTv) { const on = Object.values(chars).some((o) => o.spot && (o.spot.key === 'tv1' || o.spot.key === 'tv2') && o.atGoal && !o.walking); const v = gameTv; if (on) { R('#3d8bfd', v.x, v.y, v.w, v.h); R('#58c25a', v.x, v.y + 7, v.w, 4); R(C.red, v.x + 4 + Math.floor(t * 6) % 18, v.y + 5, 3, 2); R(C.yellow, v.x + 20 - Math.floor(t * 4) % 14, v.y + 4, 2, 3); } }
    // Ping-pong ball.
    const p1 = Object.values(chars).find((o) => o.spot && o.spot.key === 'pong1' && o.atGoal && !o.walking && o.state === 'idle');
    const p2 = Object.values(chars).find((o) => o.spot && o.spot.key === 'pong2' && o.atGoal && !o.walking && o.state === 'idle');
    if (p1 && p2 && ball) { const k = (t * 0.9) % 2, f = k < 1 ? k : 2 - k; const bx = ball.x0 + f * (ball.x1 - ball.x0); R('rgba(0,0,0,0.25)', bx, ball.y + 2, 2, 1); R(C.white, bx, ball.y - Math.round(Math.abs(Math.sin(f * Math.PI * 2)) * 5), 2, 2); }
    // Monitors.
    for (const c of Object.values(chars)) {
      const list = (screens[c.id] || []).concat(c.id === 'autoimpl' ? screens.lab || [] : []);
      let mode = null;
      if (c.state === 'working') mode = 'code'; else if (c.state === 'success') mode = 'ok'; else if (c.state === 'failed') mode = 'fail';
      else if (c.spot && c.spot.key === 'desk' && c.atGoal) mode = 'mail';
      for (const s of list) {
        if (mode === 'code') { R('#0f2a3a', s.x, s.y, s.w, s.h); for (let r = 0; r < s.h; r += 2) R(r / 2 % 2 ? '#3ff0ff' : '#58e06a', s.x + 1, s.y + r + 1, 2 + ((Math.floor(t * 6) + r * 3) % (s.w - 3)), 1); }
        else if (mode === 'ok') R('#58e06a', s.x, s.y, s.w, s.h);
        else if (mode === 'fail') R(Math.floor(t * 2) % 2 ? '#ff4b4b' : '#7a2a2a', s.x, s.y, s.w, s.h);
        else if (mode === 'mail') { R('#cfe6ff', s.x, s.y, s.w, s.h); R(C.blue, s.x + 1, s.y + 1, s.w - 2, 1); }
      }
    }
    // Deco desks: gentle screensaver.
    for (const k of ['deco0', 'deco1', 'deco2']) for (const s of screens[k] || []) R(['#3d4b86', '#2f5d8a', '#3a4f7a'][Math.floor(t / 3 + s.x) % 3], s.x, s.y, s.w, s.h);
    // People sorted by depth.
    const list = Object.values(chars).sort((a, b) => a.y - b.y);
    let robotDrawn = false;
    for (const c of list) { if (!robotDrawn && robot.y < c.y) { drawRobot(t); robotDrawn = true; } drawPerson(c, t); }
    if (!robotDrawn) drawRobot(t);
  }

  // ------------------------------------------------------------------ camera
  const cam = { x: W / 2, y: H / 2, z: 1, gx: W / 2, gy: H / 2 };
  let follow = null, currentChip = 'all', cw = 1, ch = 1;
  function zoomLevels() { const fit = Math.min(cw / W, ch / H); const lv = [1, 2, 3, 4, 5, 6].filter((z) => z > fit + 0.01); return [Math.min(fit, 1), ...lv.filter((z) => z <= 6)]; }
  function fitAll() { cam.z = zoomLevels()[0]; cam.gx = W / 2; cam.gy = H / 2; }
  function fitRoom(id) {
    const r = ROOMS[id]; const need = Math.min(cw / (r.x1 - r.x0 + 30), ch / (r.y1 - r.y0 + 40));
    const lv = zoomLevels(); let z = lv[0]; for (const l of lv) if (l <= need) z = l;
    cam.z = Math.max(z, Math.min(2, lv[lv.length - 1])); cam.gx = (r.x0 + r.x1) / 2; cam.gy = (r.y0 + r.y1) / 2;
  }
  function focusRoom(id) { follow = null; currentChip = id; if (id === 'all') fitAll(); else fitRoom(id); markChip(); }
  function stepZoom(dir) {
    const lv = zoomLevels(); let i = lv.findIndex((z) => Math.abs(z - cam.z) < 0.01); if (i < 0) i = 0;
    cam.z = lv[Math.max(0, Math.min(lv.length - 1, i + dir))]; currentChip = null; markChip();
  }
  function clampCam() {
    const hw = cw / cam.z / 2, hh = ch / cam.z / 2;
    cam.gx = hw * 2 >= W ? W / 2 : Math.max(hw, Math.min(W - hw, cam.gx));
    cam.gy = hh * 2 >= H ? H / 2 : Math.max(hh, Math.min(H - hh, cam.gy));
  }
  const origin = () => [Math.round(cw / 2 - cam.x * cam.z), Math.round(ch / 2 - cam.y * cam.z)];
  function toWorld(e) { const r = canvas.getBoundingClientRect(); const [ox, oy] = origin(); return [(e.clientX - r.left - ox) / cam.z, (e.clientY - r.top - oy) / cam.z]; }

  function resize() {
    cw = Math.max(1, container.clientWidth); ch = Math.max(1, container.clientHeight);
    canvas.width = cw; canvas.height = ch;
    ctx.imageSmoothingEnabled = false;
    if (currentChip === 'all') fitAll(); else if (currentChip) fitRoom(currentChip);
    const lv = zoomLevels(); if (!lv.some((z) => Math.abs(z - cam.z) < 0.01)) cam.z = lv[0];
    clampCam(); if (!resize.done) { cam.x = cam.gx; cam.y = cam.gy; resize.done = true; }
  }

  function bindControls() {
    const pts = new Map(); let drag = null, pinch = null, moved = false;
    canvas.addEventListener('pointerdown', (e) => {
      canvas.setPointerCapture(e.pointerId); pts.set(e.pointerId, e); moved = false;
      if (pts.size === 1) drag = { x: e.clientX, y: e.clientY, cx: cam.gx, cy: cam.gy };
      if (pts.size === 2) { const [a, b] = [...pts.values()]; pinch = { d: Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY) }; drag = null; }
    });
    canvas.addEventListener('pointermove', (e) => {
      if (!pts.has(e.pointerId)) return; pts.set(e.pointerId, e);
      if (pinch && pts.size === 2) {
        const [a, b] = [...pts.values()]; const d = Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY);
        if (d / pinch.d > 1.35) { stepZoom(1); pinch.d = d; moved = true; } else if (d / pinch.d < 0.74) { stepZoom(-1); pinch.d = d; moved = true; }
        return;
      }
      if (!drag) return;
      if (!moved && Math.hypot(e.clientX - drag.x, e.clientY - drag.y) < 5) return;
      moved = true; follow = null; currentChip = null; markChip();
      cam.gx = drag.cx - (e.clientX - drag.x) / cam.z; cam.gy = drag.cy - (e.clientY - drag.y) / cam.z; clampCam(); cam.x = cam.gx; cam.y = cam.gy;
      canvas.classList.add('dragging');
    });
    const end = (e) => { pts.delete(e.pointerId); if (pts.size < 2) pinch = null; if (!pts.size) { drag = null; canvas.classList.remove('dragging'); } };
    canvas.addEventListener('pointerup', end); canvas.addEventListener('pointercancel', end);
    let wheelAcc = 0;
    canvas.addEventListener('wheel', (e) => { e.preventDefault(); wheelAcc += e.deltaY; if (Math.abs(wheelAcc) > 60) { stepZoom(wheelAcc < 0 ? 1 : -1); wheelAcc = 0; } }, { passive: false });
    canvas.addEventListener('click', (e) => {
      if (moved) return;
      const [wx, wy] = toWorld(e);
      let hit = null, best = 1e9;
      for (const c of Object.values(chars)) { if (wx >= c.x - 6 && wx <= c.x + 6 && wy >= c.y - 19 && wy <= c.y + 1) { const d = Math.abs(wy - c.y); if (d < best) { best = d; hit = c.id; } } }
      if (hit) emitSelect(hit);
    });
    canvas.addEventListener('dblclick', (e) => { const [wx, wy] = toWorld(e); const id = roomAt(wx, wy); if (ROOMS[id]) focusRoom(id); });
  }

  function buildChips() {
    chipsEl = document.createElement('div'); chipsEl.className = 'room-chips'; chipsEl.setAttribute('role', 'toolbar'); chipsEl.setAttribute('aria-label', 'Ir a una sala');
    chipsEl.innerHTML = [['all', 'Todo'], ...Object.entries(ROOMS).map(([id, r]) => [id, r.short])].map(([id, l]) => `<button type="button" data-room="${id}">${l}</button>`).join('');
    chipsEl.addEventListener('click', (e) => { const b = e.target.closest('[data-room]'); if (b) focusRoom(b.dataset.room); });
    container.appendChild(chipsEl); markChip();
  }
  function markChip() { if (chipsEl) chipsEl.querySelectorAll('[data-room]').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.room === currentChip))); }

  function placeLabels() {
    const [ox, oy] = origin(); const compact = cam.z < 2;
    const boxes = [];
    for (const c of Object.values(chars)) {
      const sx = ox + c.x * cam.z, sy = oy + (c.y - 18) * cam.z;
      const off = sx < -40 || sx > cw + 40 || sy < -10 || sy > ch + 60; c.el.hidden = off; if (off) continue;
      c.el.classList.toggle('compact', compact && c.id !== selected);
      boxes.push({ c, x: sx, y: sy, w: c.el.offsetWidth, h: c.el.offsetHeight });
    }
    boxes.sort((a, b) => b.y - a.y);
    for (let i = 0; i < boxes.length; i++) for (let pass = 0; pass < 3; pass++) for (let j = 0; j < i; j++) {
      const a = boxes[i], b = boxes[j];
      if (Math.abs(a.x - b.x) < (a.w + b.w) / 2 + 2 && a.y > b.y - b.h - 2 && a.y - a.h < b.y + 2) a.y = b.y - b.h - 2;
    }
    for (const b of boxes) { b.c.el.style.transform = `translate(${Math.round(b.x)}px, ${Math.round(b.y)}px) translate(-50%, -100%)`; b.c.el.style.zIndex = String(b.c.id === selected ? 999 : 500 + Math.round(b.y)); }
  }

  // ------------------------------------------------------------------ loop
  let raf = 0, lastT = 0, lastFrame = 0, dirty = false, lastHour = new Date().getHours();
  function frame(ms) {
    raf = requestAnimationFrame(frame);
    if (ms - lastFrame < 15) return; lastFrame = ms;
    const t = ms / 1000, dt = Math.min(0.05, lastT ? t - lastT : 0); lastT = t;
    if (dirty) { buildBackground(); dirty = false; }
    for (const c of Object.values(chars)) update(c, dt);
    updateRobot(dt);
    if (follow && chars[follow]) { cam.gx = chars[follow].x; cam.gy = chars[follow].y - 8; clampCam(); }
    const k = reduced ? 1 : 1 - Math.exp(-dt * 7);
    cam.x += (cam.gx - cam.x) * k; cam.y += (cam.gy - cam.y) * k;
    const [ox, oy] = origin();
    ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.fillStyle = '#7cc85a'; ctx.fillRect(0, 0, cw, ch);
    ctx.imageSmoothingEnabled = false;
    ctx.setTransform(cam.z, 0, 0, cam.z, ox, oy);
    ctx.drawImage(bg, 0, 0);
    g = ctx; drawDynamic(t);
    placeLabels();
  }
  document.addEventListener('visibilitychange', () => {
    if (!canvas) return;
    if (document.hidden) { cancelAnimationFrame(raf); raf = 0; } else if (!raf) { lastT = 0; raf = requestAnimationFrame(frame); }
  });

  function emitSelect(id) {
    if (id === 'ceo') { follow = follow === 'ceo' ? null : 'ceo'; if (follow && cam.z < 2) { const lv = zoomLevels(); cam.z = lv.find((z) => z >= 2) || lv[lv.length - 1]; } currentChip = null; markChip(); return; }
    select(selected === id ? null : id); if (selectHandler) selectHandler(selected);
  }
  function select(id) {
    selected = id || null;
    for (const c of Object.values(chars)) c.el.classList.toggle('selected', c.id === selected);
    if (selected && chars[selected]) { follow = selected; const lv = zoomLevels(); if (cam.z < 2) cam.z = lv.find((z) => z >= 2) || lv[lv.length - 1]; currentChip = null; markChip(); }
    else follow = null;
  }

  function init(el) {
    container = el;
    canvas = document.createElement('canvas'); canvas.className = 'office-canvas';
    ctx = canvas.getContext('2d');
    if (!ctx) { container.insertAdjacentHTML('beforeend', '<div class="office-fallback">Este navegador no puede dibujar la oficina. El panel de datos sigue funcionando.</div>'); return false; }
    container.prepend(canvas);
    labelsEl = document.createElement('div'); labelsEl.className = 'labels'; container.appendChild(labelsEl);
    buildBackground();
    Object.keys(ROLES).forEach(makeChar);
    makeChar('ceo');
    buildChips();
    resize(); new ResizeObserver(resize).observe(container);
    bindControls();
    setInterval(() => { const h = new Date().getHours(); if (h !== lastHour) { lastHour = h; dirty = true; } }, 60000);
    raf = requestAnimationFrame(frame);
    return true;
  }

  window.Office = {
    ROLES, ROOMS, init, setState, select, focusRoom,
    setBoard: (counts) => { const s = JSON.stringify(counts || {}); if (s !== JSON.stringify(boardCounts)) { boardCounts = counts || {}; dirty = true; } },
    setBooks: (counts) => { const s = JSON.stringify(counts || {}); if (s !== JSON.stringify(bookCounts)) { bookCounts = counts || {}; dirty = true; } },
    setBuild: (status) => { buildStatus = status || null; },
    onSelect: (fn) => { selectHandler = fn; },
  };
})();
