// Materials shared across modules, one set per office instance: the Lambert cache by colour, the town materials the
// time of day recolours (window glass, lamps, bulbs), facade materials (day/night textures), additive glow sprites,
// the war-room sky windows and the interior glass.
import * as THREE from 'three';
import { P } from './util.ts';

export type TownKey = 'WL' | 'WD' | 'WS' | 'LAMP' | 'BULB';

export interface Materials {
  lam(c: number): THREE.MeshLambertMaterial;
  town: Record<TownKey, THREE.MeshBasicMaterial>;
  /** Facade materials by style key; userData holds the day/night/late textures and their emissive masks. */
  facade: Record<string, THREE.MeshLambertMaterial>;
  /** Glow materials; userData.max is the opacity at full night. */
  glows: THREE.MeshBasicMaterial[];
  glowTex(): THREE.Texture;
  glowMat(opacity: number): THREE.MeshBasicMaterial;
  /** Windows to the city in the war room: coloured like the sky. */
  skyWindow(): THREE.MeshBasicMaterial;
  skyWindowIfAny(): THREE.MeshBasicMaterial | null;
  glass(): THREE.MeshBasicMaterial;
}

export function createMaterials(): Materials {
  const mats: Record<number, THREE.MeshLambertMaterial> = {};
  const lam = (c: number) => mats[c] || (mats[c] = new THREE.MeshLambertMaterial({ color: c }));
  const town: Record<TownKey, THREE.MeshBasicMaterial> = {
    WL: new THREE.MeshBasicMaterial({ color: 0xcfe9f7 }), WD: new THREE.MeshBasicMaterial({ color: 0x9cc3df }),
    WS: new THREE.MeshBasicMaterial({ color: 0xd6eefb }), LAMP: new THREE.MeshBasicMaterial({ color: 0xf4f1e4 }),
    BULB: new THREE.MeshBasicMaterial({ color: 0x8a8f9a }),
  };
  const glows: THREE.MeshBasicMaterial[] = [];
  let tex: THREE.Texture | null = null;
  function glowTexture(): THREE.Texture {
    const c = document.createElement('canvas'); c.width = c.height = 32; const g = c.getContext('2d')!;
    const gr = g.createRadialGradient(16, 16, 0, 16, 16, 16); gr.addColorStop(0, 'rgba(255,236,170,1)'); gr.addColorStop(0.5, 'rgba(255,214,140,0.45)'); gr.addColorStop(1, 'rgba(255,200,120,0)');
    g.fillStyle = gr; g.fillRect(0, 0, 32, 32); return new THREE.CanvasTexture(c);
  }
  const glowTex = () => (tex = tex || glowTexture());
  function glowMat(opacity: number) {
    const m = new THREE.MeshBasicMaterial({ map: glowTex(), transparent: true, opacity, blending: THREE.AdditiveBlending, depthWrite: false, fog: false });
    glows.push(m); return m;
  }
  let skyWin: THREE.MeshBasicMaterial | null = null, glass: THREE.MeshBasicMaterial | null = null;
  return {
    lam, town, facade: {}, glows, glowTex, glowMat,
    skyWindow: () => skyWin || (skyWin = new THREE.MeshBasicMaterial({ color: 0xbfe6ff })),
    skyWindowIfAny: () => skyWin,
    glass: () => glass || (glass = new THREE.MeshBasicMaterial({ color: P.glass, transparent: true, opacity: 0.26, side: THREE.DoubleSide, depthWrite: false })),
  };
}
