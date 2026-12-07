// The page: the office on the left, the panel on the right (or the reopen buttons when it is hidden), the library,
// the PR text dialog and the toast.
import { useEffect, useRef } from 'react';
import { OfficeView } from './OfficeView.tsx';
import { useStore, useUi } from './context.tsx';
import { Panel } from '../panel/Panel.tsx';
import { Library } from '../panel/Library.tsx';
import { prDialog } from '../panel/actions.ts';

function PrDialog() {
  const d = useStore(prDialog);
  const ref = useRef<HTMLDialogElement>(null);
  const body = useRef<HTMLTextAreaElement>(null);
  useEffect(() => {
    const dlg = ref.current; if (!dlg || !d.pr) return;
    if (!dlg.open) { if (dlg.showModal) dlg.showModal(); else dlg.setAttribute('open', ''); }
    body.current?.focus(); body.current?.select();
  }, [d.pr]);
  return (
    <dialog className="dialog" id="pr-dialog" aria-labelledby="pr-dialog-h" ref={ref} onClose={() => prDialog.show(null)}>
      <form method="dialog">
        <h2 id="pr-dialog-h">{d.pr ? `Texto del PR · ${d.pr.key}` : 'Texto del PR'}</h2>
        <p className="note" id="pr-dialog-note">No se pudo copiar al portapapeles. Selecciona el texto y cópialo.</p>
        <label htmlFor="pr-title">Título</label>
        <input id="pr-title" readOnly value={d.pr ? d.pr.title : ''} />
        <label htmlFor="pr-body">Descripción</label>
        <textarea id="pr-body" readOnly ref={body} value={d.pr ? d.pr.description : ''} />
        <div className="row"><button type="submit" className="btn ghost">Cerrar</button></div>
      </form>
    </dialog>
  );
}

export function App() {
  const ui = useUi();
  return (
    <>
      <div className={'app' + (ui.collapsed ? ' collapsed' : '')} id="app">
        <div className="panel-reopen" id="panel-reopen" hidden={!ui.collapsed}>
          <button type="button" title="Abrir el panel" onClick={() => { ui.setCollapsed(false); ui.showView(ui.view); }}>Panel</button>
          <button type="button" title="Abrir Trabajo" onClick={() => { ui.setCollapsed(false); ui.showView('trabajo'); }}>Trabajo</button>
        </div>
        <OfficeView />
        <Panel />
      </div>
      <Library />
      <PrDialog />
      <div className="toast" id="toast" role="status" aria-live="polite" hidden={!ui.toastMsg}>{ui.toastMsg}</div>
    </>
  );
}
