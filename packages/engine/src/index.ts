// @office/engine — a bright isometric 3D office (three.js r128) drawn from an OfficeManifest: the city around it,
// the rooms and their furniture, the characters and their behaviours, the time of day and the camera controls.
// Floor: x -16..16, z -10..10 (1 unit ≈ 1 m). Corridor along z -1..1, four rooms behind it and four in front.
// Static props are merged per material; walls between the camera and a room are lowered when the view rotates.
import * as THREE from 'three';
import type { CharacterDef, OfficeEngine, OfficeManifest } from '@office/core';
import './office.css';
import { createCamera } from './camera.ts';
import { createCharacters, type Characters } from './characters.ts';
import { createCity } from './city.ts';
import { createCityLife } from './cityLife.ts';
import { createLayout, type Ctx, type Dyn } from './ctx.ts';
import { createGeo } from './geo.ts';
import { createLabels } from './labels.ts';
import { createMaterials } from './materials.ts';
import { buildPetBed, createPet } from './pet.ts';
import { createProps } from './props.ts';
import { buildRobot, buildRooms } from './rooms/index.ts';
import { buildCorridor, buildShell, createCutaways } from './shell.ts';
import { createTimeOfDay } from './timeOfDay.ts';

export { BOSS_ID } from './characters.ts';
export { ACCESSORIES } from './people.ts';

const FALLBACK_WEBGL = 'Este navegador no soporta WebGL. El panel de datos sigue funcionando.';

/** Mounts the office in `container` (which gets the `office` class). Returns null when WebGL is not available. */
export function createOffice(container: HTMLElement, manifest: OfficeManifest): OfficeEngine | null {
  let renderer: THREE.WebGLRenderer;
  try { renderer = new THREE.WebGLRenderer({ antialias: false, alpha: false, powerPreference: 'low-power' }); }
  catch { container.insertAdjacentHTML('beforeend', `<div class="office-fallback">${FALLBACK_WEBGL}</div>`); return null; }
  container.classList.add('office');
  renderer.setPixelRatio(1); renderer.domElement.className = 'office-canvas';
  container.prepend(renderer.domElement);
  const labelsEl = document.createElement('div'); labelsEl.className = 'labels'; container.appendChild(labelsEl);
  const reduced = !!(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches);

  const scene = new THREE.Scene();
  const camera = new THREE.OrthographicCamera(-10, 10, 7, -7, 0.1, 300);
  const hemi = new THREE.HemisphereLight(0xfffaf0, 0xd8c6a6, 0.82); scene.add(hemi);
  const sun = new THREE.DirectionalLight(0xfff1dc, 0.5); sun.position.set(6, 12, 8); scene.add(sun);
  const interiorLights: THREE.PointLight[] = [];
  for (const [x, z] of [[-12, -5.5], [-3, -5.5], [12, -5.5], [-2.5, 5.5], [7, 5.5], [13, 5.5]]) { const l = new THREE.PointLight(0xffd59a, 0, 13, 1.6); l.position.set(x, 2.5, z); scene.add(l); interiorLights.push(l); }

  const mats = createMaterials();
  const geo = createGeo(scene, mats);
  const cutaways = createCutaways(geo);
  let libraryHandler: (() => void) | null = null;
  const dyn: Dyn = {
    leds: [], ledMats: [], tick: -1, lamp: null, ball: null, arcade: null, tv: null, binders: null,
    boardTex: null, boardCounts: {}, bookCounts: {}, buildStatus: null, paintBoard: () => {}, paintBinders: () => {},
  };
  const ctx: Ctx = {
    scene, mats, geo, props: createProps(scene, geo), reduced, manifest, layout: createLayout(manifest.rooms), dyn,
    cutaway: cutaways.list, addCutaway: cutaways.add, extraSigns: [], openLibrary: () => { if (libraryHandler) libraryHandler(); },
  };

  // The city and its street life, then the office shell, the rooms and the dog's bed (merged statics).
  const city = createCity(scene, mats);
  city.build();
  const life = createCityLife(scene, mats, city, reduced);
  life.build();
  buildShell(ctx);
  buildRooms(ctx);
  buildCorridor(ctx);
  const pet = manifest.routines.pet;
  if (pet) buildPetBed(ctx, pet.bed);
  geo.flushStatics();
  const time = createTimeOfDay({ scene, mats, hemi, sun, interiorLights, onPhase: (ph) => life.setPhase(ph) });
  time.apply(0);

  // Labels, characters, the robot and the dog; then the camera, its toolbar and the time menu.
  let chars: Characters | null = null;
  // Forward reference: the camera needs the characters; the characters' tags need the camera's selection.
  const cam = createCamera({ ctx, camera, renderer, container, chars: () => (chars ? chars.chars : {}), occlusion: city.occlusion });
  const labels = createLabels(ctx, { container, labelsEl, camera, focusRoom: cam.focusRoom });
  chars = createCharacters(ctx, labelsEl, (id) => cam.emitSelect(id));
  const updateRobot = buildRobot(ctx);
  const updatePet = pet ? createPet(ctx, life, pet) : null;
  const chipsEl = cam.buildChips();
  time.buildMenu(container, chipsEl);
  cam.resize();
  const ro = new ResizeObserver(() => cam.resize()); ro.observe(container);
  cam.bindControls();
  let lastHour = new Date().getHours();
  const hourly = setInterval(() => { const hh = new Date().getHours(); if (hh !== lastHour) { lastHour = hh; time.apply(0); } }, 60000);

  // ------------------------------------------------------------------ loop
  let raf = 0, lastT = 0, lastFrame = 0;
  const C = chars;
  function frame(ms: number) {
    raf = requestAnimationFrame(frame);
    if (ms - lastFrame < 15) return; lastFrame = ms;
    const t = ms / 1000, dt = Math.min(0.05, lastT ? t - lastT : 0); lastT = t;
    C.update(dt, t);
    if (updatePet) updatePet(dt, t);
    updateRobot(dt, t); C.updateProps(t);
    time.apply(dt); life.update(dt, t);
    cam.step(dt);
    renderer.render(scene, camera); labels.place(C.chars, cam.view.h, cam.selected(), cam.following());
  }
  const onVisibility = () => {
    if (document.hidden) { cancelAnimationFrame(raf); raf = 0; } else if (!raf) { lastT = 0; raf = requestAnimationFrame(frame); }
  };
  document.addEventListener('visibilitychange', onVisibility);
  raf = requestAnimationFrame(frame);

  const characters: Record<string, CharacterDef> = {};
  for (const c of manifest.characters) characters[c.id] = c;
  let disposed = false;
  return {
    characters,
    setState: (id, state, text) => C.setState(id, state, text),
    setBoss: (s) => C.setBoss(s),
    select: (id) => cam.select(id),
    onSelect: (fn) => cam.onSelect(fn),
    onLibrary: (fn) => { libraryHandler = fn; },
    focusRoom: (id) => cam.focusRoom(id),
    rotate: (dir) => cam.rotate(dir),
    lookAt: (x, z, h) => cam.lookAt(x, z, h),
    setBoard: (counts) => { const s = JSON.stringify(counts || {}); if (s !== JSON.stringify(dyn.boardCounts)) { dyn.boardCounts = { ...(counts || {}) }; dyn.paintBoard(); } },
    setBooks: (counts) => { const s = JSON.stringify(counts || {}); if (s !== JSON.stringify(dyn.bookCounts)) { dyn.bookCounts = counts || {}; dyn.paintBinders(); } },
    setBuild: (status) => { dyn.buildStatus = status || null; },
    dispose() {
      if (disposed) return; disposed = true;
      cancelAnimationFrame(raf); raf = 0; clearInterval(hourly); ro.disconnect();
      document.removeEventListener('visibilitychange', onVisibility);
      cam.dispose(); time.dispose();
      scene.traverse((obj) => {
        const m = obj as THREE.Mesh;
        if (m.geometry) m.geometry.dispose();
        const mm = m.material as THREE.Material | THREE.Material[] | undefined;
        for (const mt of Array.isArray(mm) ? mm : mm ? [mm] : []) { const map = (mt as THREE.MeshBasicMaterial).map; if (map) map.dispose(); mt.dispose(); }
      });
      renderer.dispose();
      for (const el of [renderer.domElement, labelsEl, chipsEl, container.querySelector('.sky-band'), container.querySelector('.time-panel')]) el?.remove();
    },
  };
}
