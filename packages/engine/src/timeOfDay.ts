// Time of day: the real local clock (or a per-tab override from the time menu) drives sky, fog, sun, interior lights,
// lit windows, street lamps and the city life phase. Also the sky band over the view and the time menu.
import * as THREE from 'three';
import type { Phase } from './cityLife.ts';
import type { Materials } from './materials.ts';
import { PI, rng } from './util.ts';

const TIME_KEY = 'officeSimTime';
export function lifePhase(m: number): Phase {
  if (m < 330) return 'madrugada'; if (m < 480) return 'amanecer'; if (m < 720) return 'manana';
  if (m < 1050) return 'tarde'; if (m < 1170) return 'atardecer'; return 'noche';
}
const PHASE_ES: Record<Phase, string> = { madrugada: 'madrugada', amanecer: 'amanecer', manana: 'mañana', tarde: 'tarde', atardecer: 'atardecer', noche: 'noche' };
// minute, sky, fog, sun colour, sun intensity, hemisphere sky, hemisphere ground, hemisphere intensity, night factor
const SKY_KEYS: number[][] = [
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
function lerpHex(a: number, b: number, t: number) { _ca.setHex(a); _cb.setHex(b); return _ca.lerp(_cb, t).getHex(); }
interface SkySample { sky: number; fog: number; sun: number; sunI: number; hs: number; hg: number; hI: number; night: number }
function sampleSky(m: number): SkySample {
  let i = 0; while (i < SKY_KEYS.length - 2 && SKY_KEYS[i + 1][0] <= m) i++;
  const A = SKY_KEYS[i], B = SKY_KEYS[i + 1]; const t = Math.max(0, Math.min(1, (m - A[0]) / (B[0] - A[0])));
  const c = (k: number) => lerpHex(A[k], B[k], t), f = (k: number) => A[k] + (B[k] - A[k]) * t;
  return { sky: c(1), fog: c(2), sun: c(3), sunI: f(4), hs: c(5), hg: c(6), hI: f(7), night: f(8) };
}
const TIME_PRESETS: [string | number, string][] = [['auto', 'Auto (hora real)'], [390, 'Amanecer'], [570, 'Mañana'], [900, 'Tarde'], [1110, 'Atardecer'], [1290, 'Noche'], [150, 'Madrugada']];
const hhmm = (m: number) => { const h = Math.floor(m / 60) % 24, mm = Math.floor(m % 60); return String(h).padStart(2, '0') + ':' + String(mm).padStart(2, '0'); };
const CLOCK_SVG = '<svg viewBox="0 0 16 16" aria-hidden="true"><path fill="currentColor" d="M7 1h2v1h2v1h1v1h1v2h1v4h-1v2h-1v1h-1v1H9v1H7v-1H5v-1H4v-1H3v-2H2V6h1V4h1V3h1V2h2V1zm0 2v1H5v1H4v2H3v2h1v2h1v1h2v1h2v-1h2v-1h1V9h1V7h-1V5h-1V4H9V3H7zm0 1h2v4h3v2H7V4z"/></svg><span class="clock-txt">--:--</span>';

export interface TimeOfDay {
  /** Moves the simulated clock towards its target and applies it to the scene. */
  apply(dt: number): void;
  /** Builds the sky band and the time menu (its button goes first in the chips toolbar). */
  buildMenu(container: HTMLElement, chipsEl: HTMLElement): void;
  dispose(): void;
}

export function createTimeOfDay(o: {
  scene: THREE.Scene; mats: Materials; hemi: THREE.HemisphereLight; sun: THREE.DirectionalLight; interiorLights: THREE.PointLight[];
  onPhase(ph: Phase): void;
}): TimeOfDay {
  const { scene, mats } = o;
  let timeOverride: number | null = null;
  try { const v = sessionStorage.getItem(TIME_KEY); if (v !== null && v !== '' && !isNaN(Number(v))) timeOverride = Number(v); } catch { /* storage blocked */ }
  let simMin: number | null = null; // smoothed minutes since midnight
  let lastPhase: Phase | null = null;
  let windowVariant: string | null = null;
  let skyCanvas: HTMLCanvasElement | null = null, skyDrawAt = 0;
  let timeBtn: HTMLButtonElement | null = null, timePanel: HTMLDivElement | null = null;
  let lastUiMin = -1;
  const offs: (() => void)[] = [];
  const realMinutes = () => { const d = new Date(); return d.getHours() * 60 + d.getMinutes() + d.getSeconds() / 60; };
  const targetMinutes = () => (timeOverride != null ? timeOverride : realMinutes());

  function apply(dt: number) {
    const target = targetMinutes();
    if (simMin == null) simMin = target;
    else { let d = target - simMin; if (d > 720) d -= 1440; if (d < -720) d += 1440; simMin = (simMin + d * Math.min(1, (dt || 0) * 2.5) + 1440) % 1440; if (Math.abs(d) < 0.02) simMin = target; }
    const m = simMin; const s = sampleSky(m);
    scene.background = scene.background || new THREE.Color(); (scene.background as THREE.Color).setHex(s.sky);
    if (scene.fog) scene.fog.color.setHex(s.fog);
    o.hemi.color.setHex(s.hs); o.hemi.groundColor.setHex(s.hg); o.hemi.intensity = s.hI;
    const day = m >= 360 && m <= 1080; const a = day ? ((m - 360) / 720) * PI : (((m + 1440 - 1080) % 1440) / 720) * PI;
    o.sun.position.set(Math.cos(a) * 14, Math.max(3, Math.sin(a) * 14), 8); o.sun.color.setHex(s.sun); o.sun.intensity = s.sunI;
    for (const l of o.interiorLights) l.intensity = 0.9 * s.night;
    // Windows: few lit at dawn/madrugada, many at night; emissive so they glow in the dark.
    const v = s.night < 0.25 ? 'day' : (m >= 1000 || m < 60) ? 'night' : 'late';
    if (v !== windowVariant) { windowVariant = v; for (const mt of Object.values(mats.facade)) { mt.map = mt.userData[v]; mt.emissiveMap = mt.userData[v + 'Mask']; mt.needsUpdate = true; } }
    for (const mt of Object.values(mats.facade)) mt.emissiveIntensity = s.night;
    const lampOn = Math.max(0, Math.min(1, (s.night - 0.1) / 0.4));
    const T = mats.town;
    T.LAMP.color.setHex(lerpHex(0xd9dce3, 0xfff1b0, lampOn)); T.BULB.color.setHex(lerpHex(0x8a8f9a, 0xffe38a, lampOn));
    T.WL.color.setHex(lerpHex(0xcfe9f7, 0xffd98a, lampOn)); T.WD.color.setHex(lerpHex(0x9cc3df, 0x2b3460, lampOn)); T.WS.color.setHex(lerpHex(0xd6eefb, 0xffe6a8, lampOn));
    for (const gm of mats.glows) gm.opacity = gm.userData.max * lampOn;
    const skyWin = mats.skyWindowIfAny(); if (skyWin) skyWin.color.setHex(s.sky);
    const ph = lifePhase(m);
    if (ph !== lastPhase) { lastPhase = ph; o.onPhase(ph); }
    const now = performance.now();
    if (skyCanvas && now - skyDrawAt > 400) { skyDrawAt = now; drawSky(m, s); }
    updateTimeUI(m);
  }
  // Sky band over the top of the view: gradient and stars.
  function drawSky(m: number, s: SkySample) {
    const c = skyCanvas!, g = c.getContext('2d')!, W = c.width, H = c.height;
    g.clearRect(0, 0, W, H);
    const col = '#' + new THREE.Color(s.sky).getHexString();
    const gr = g.createLinearGradient(0, 0, 0, H); gr.addColorStop(0, col); gr.addColorStop(0.55, col + 'cc'); gr.addColorStop(1, col + '00');
    g.fillStyle = gr; g.fillRect(0, 0, W, H);
    if (s.night > 0.45) { const rnd = rng(11); g.fillStyle = '#fff7d6'; for (let i = 0; i < 46; i++) { const x = Math.floor(rnd() * W), y = Math.floor(rnd() * H * 0.6); if ((i + Math.floor(m * 2)) % 9) g.fillRect(x, y, 1, 1); } }
  }

  // ---------------------------------------------------------------- time menu (overrides the clock for this tab only)
  function setOverride(v: number | null) {
    timeOverride = v; try { if (v == null) sessionStorage.removeItem(TIME_KEY); else sessionStorage.setItem(TIME_KEY, String(v)); } catch { /* storage blocked */ }
    updateTimeUI(simMin == null ? targetMinutes() : simMin, true);
  }
  function buildMenu(container: HTMLElement, chipsEl: HTMLElement) {
    skyCanvas = document.createElement('canvas'); skyCanvas.width = 200; skyCanvas.height = 48; skyCanvas.className = 'sky-band'; skyCanvas.setAttribute('aria-hidden', 'true');
    container.appendChild(skyCanvas);
    const btn = timeBtn = document.createElement('button'); btn.type = 'button'; btn.className = 'clockbtn';
    btn.setAttribute('aria-expanded', 'false'); btn.setAttribute('aria-controls', 'office-time-panel'); btn.title = 'Hora de la ciudad';
    btn.innerHTML = CLOCK_SVG;
    chipsEl.prepend(btn);
    const panel = timePanel = document.createElement('div'); panel.className = 'time-panel'; panel.id = 'office-time-panel'; panel.hidden = true;
    panel.setAttribute('role', 'dialog'); panel.setAttribute('aria-label', 'Hora de la ciudad');
    panel.innerHTML = `<div class="tp-head"><span>Hora de la ciudad</span><span class="tp-now" aria-live="polite"></span></div>
      <div class="tp-presets">${TIME_PRESETS.map(([v, l]) => `<button type="button" data-time="${v}" aria-pressed="false">${l}</button>`).join('')}</div>
      <label for="office-time-slider">Hora simulada <span class="tp-slider-val"></span><input id="office-time-slider" type="range" min="0" max="1439" step="1"></label>
      <p class="tp-note">Solo cambia la vista en esta pestaña. "Auto" vuelve a la hora real.</p>`;
    container.appendChild(panel);
    const toggle = (open: boolean) => { panel.hidden = !open; btn.setAttribute('aria-expanded', String(open)); if (open) { const b = panel.querySelector('button'); if (b) b.focus(); } };
    btn.addEventListener('click', (e) => { e.stopPropagation(); toggle(!!panel.hidden); });
    panel.addEventListener('click', (e) => { const b = (e.target as HTMLElement).closest<HTMLElement>('[data-time]'); if (!b) return; setOverride(b.dataset.time === 'auto' ? null : Number(b.dataset.time)); });
    panel.querySelector<HTMLInputElement>('#office-time-slider')!.addEventListener('input', (e) => setOverride(Number((e.target as HTMLInputElement).value)));
    panel.addEventListener('keydown', (e) => { if (e.key === 'Escape') { toggle(false); btn.focus(); } });
    const outside = (e: MouseEvent) => { if (!panel.hidden && !panel.contains(e.target as Node) && e.target !== btn) toggle(false); };
    document.addEventListener('click', outside); offs.push(() => document.removeEventListener('click', outside));
  }
  function updateTimeUI(m: number, force?: boolean) {
    if (!timeBtn || !timePanel) return;
    const mi = Math.floor(m); if (!force && mi === lastUiMin) return; lastUiMin = mi;
    const label = hhmm(m) + (timeOverride != null ? '*' : '');
    timeBtn.querySelector('.clock-txt')!.textContent = label;
    timeBtn.setAttribute('aria-label', `Hora de la ciudad: ${hhmm(m)}, ${PHASE_ES[lifePhase(m)]}${timeOverride != null ? ' (simulada)' : ''}. Abrir el menú de hora`);
    timePanel.querySelector('.tp-now')!.textContent = `${hhmm(m)} · ${PHASE_ES[lifePhase(m)]}${timeOverride != null ? ' (simulada)' : ' (real)'}`;
    timePanel.querySelector('.tp-slider-val')!.textContent = hhmm(timeOverride != null ? timeOverride : m);
    const sl = timePanel.querySelector<HTMLInputElement>('#office-time-slider')!; if (document.activeElement !== sl) sl.value = String(Math.floor(timeOverride != null ? timeOverride : m));
    timePanel.querySelectorAll<HTMLElement>('[data-time]').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.time === 'auto' ? timeOverride == null : Number(b.dataset.time) === timeOverride)));
  }
  return { apply, buildMenu, dispose: () => offs.forEach((f) => f()) };
}
