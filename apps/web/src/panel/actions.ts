// What a card's button does: open a ticket's journey, talk to someone, copy the PR text, go to a view or a meeting.
import type { WorkAction } from '@office/business-stratis/web';
import { Emitter, MODE } from '../lib/util.ts';
import { summaryStore, mock } from '../state/summary.ts';
import { useUi, type View } from '../app/context.tsx';

/** The PR text dialog (shown when the clipboard is not available). */
class PrDialog extends Emitter {
  pr: { key: string; title: string; description: string } | null = null;
  show(pr: { key: string; title: string; description: string } | null): void { this.pr = pr; this.emit(); }
}
export const prDialog = new PrDialog();

export async function copyPr(key: string, toast: (m: string) => void): Promise<void> {
  let pr: { title: string; description?: string } | null = null;
  try {
    if (MODE === 'mock' || summaryStore.isMock()) pr = mock.prText(key);
    else {
      const r = await fetch('api/pr?key=' + encodeURIComponent(key), { cache: 'no-store' });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(j.error || 'Error ' + r.status);
      pr = j;
    }
  } catch (e) { toast('No hay texto de PR: ' + (e as Error).message); return; }
  const text = `${pr!.title}\n\n${pr!.description || ''}`;
  try {
    if (!navigator.clipboard || !window.isSecureContext) throw new Error('sin portapapeles');
    await navigator.clipboard.writeText(text);
    toast(`Texto del PR de ${key} copiado`);
  } catch {
    prDialog.show({ key, title: pr!.title, description: pr!.description || '' });
  }
}

export function useActions(): (a: WorkAction) => void {
  const ui = useUi();
  return (a: WorkAction) => {
    switch (a.act) {
      case 'view': ui.showView(a.arg as View); break;
      case 'open': ui.setOpenKey(a.arg); ui.showView('trabajo'); break;
      case 'console': { const [char, key] = a.arg.split(':'); ui.openConsole(char, key); break; }
      case 'pr': copyPr(a.arg, ui.toast); break;
      case 'meeting': ui.openMeeting(Number(a.arg)); ui.showView('midia'); break;
      default: break;
    }
  };
}
