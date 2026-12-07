// First-time guide (and the "?" button): how the office works, the 6 steps and a small glossary.
import { useEffect, useRef } from 'react';
import { stratisManifest } from '@office/business-stratis';
import { useUi } from '../app/context.tsx';

export function Welcome() {
  const ui = useUi();
  const box = useRef<HTMLDivElement>(null);
  const btn = useRef<HTMLButtonElement>(null);
  useEffect(() => { if (box.current) box.current.scrollTop = 0; btn.current?.focus({ preventScroll: true }); }, []);
  return (
    <div className="welcome" id="welcome" role="dialog" aria-modal="true" aria-labelledby="welcome-h" ref={box}>
      <div className="welcome-in">
        <span className="p-brand accent">{stratisManifest.name}</span>
        <h1 id="welcome-h">Así funciona tu oficina</h1>
        <p className="lead">Un equipo de asistentes trabaja contigo en los tickets de Jira. Unos trabajan solos; a otros les pides algo.</p>
        <ol className="welcome-steps">
          <li><b>1</b><div><strong>Llega un ticket y se investiga solo</strong><p>Si toca algún frontend, Nora lo lee, busca el código que toca y deja las dudas en Jira para quien lo reportó.</p></div></li>
          <li><b>2</b><div><strong>Tú decides cómo se hace</strong><p>Con Sofía escribes el plan y Leo lo programa. Si es un arreglo chico, Bruno lo hace solo y te deja la rama lista.</p></div></li>
          <li><b>3</b><div><strong>Karen se encarga de tu día</strong><p>Te deja el daily escrito a las 8:00, prepara tus reuniones y registra tus horas a las 17:00.</p></div></li>
        </ol>
        <h2>Los 6 pasos de un ticket</h2>
        <div className="journey" aria-hidden="true"><i className="done" /><i className="done" /><i className="done" /><i className="cur" /><i /><i /></div>
        <p className="lead">Llegó → Investigado → Dudas resueltas → <strong>Plan escrito</strong> → Código → Revisión y pruebas</p>
        <h2>Palabras que vas a ver</h2>
        <dl className="welcome-glos">
          <dt>Plan</dt><dd>El documento que dice qué se va a cambiar y cómo se prueba (en el repo se llama “spec”).</dd>
          <dt>Rama</dt><dd>Una copia del código con los cambios, separada hasta que se aprueba.</dd>
          <dt>PR</dt><dd>La petición para que alguien revise esa rama y la una al proyecto.</dd>
          <dt>SED-1713</dt><dd>El número del ticket en Jira. Siempre va en letra pequeña.</dd>
        </dl>
        <button type="button" className="btn big" id="welcome-close" ref={btn} onClick={() => ui.setWelcome(false)}>Entendido, empezar</button>
        <p className="p-note center">Vuelve a esta guía cuando quieras con el botón ? de arriba.</p>
      </div>
    </div>
  );
}
