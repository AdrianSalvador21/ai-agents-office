// Engine playground: mounts the Stratis office full-screen and exposes the engine on window.__office for testing.
import type { OfficeEngine } from '@office/core';
import { stratisManifest } from '../../../businesses/stratis/src/index.ts';
import { createOffice } from '../src/index.ts';

declare global { interface Window { __office?: OfficeEngine | null } }

const office = createOffice(document.getElementById('office')!, stratisManifest);
window.__office = office;
if (office) {
  office.onSelect((id) => console.log('[playground] select', id));
  office.onLibrary(() => console.log('[playground] library'));
  // Idle skill characters show what they do, like the app does on load.
  for (const c of stratisManifest.characters) if (c.skill) office.setState(c.id, 'idle', c.does || '');
}
