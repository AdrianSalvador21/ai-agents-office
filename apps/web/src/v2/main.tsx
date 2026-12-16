// v2 app: Te necesita, Tablero and Uso are live in F1; the other pages say which phase brings them.
import { createRoot } from 'react-dom/client';
import { StrictMode } from 'react';
import './v2.css';
import { summaryStore } from '../state/summary.ts';
import { consoleStore } from '../state/console.ts';
import { Shell } from './Shell.tsx';
import { TeNecesita } from './TeNecesita.tsx';
import { Tablero } from './Tablero.tsx';
import { Uso } from './Uso.tsx';
import { useRoute, type Page } from './router.ts';
import { v2Store } from './state.ts';

summaryStore.start();
consoleStore.start();
v2Store.start();
document.title = 'Agent Office';

const SOON: Partial<Record<Page, { title: string; text: string; phase: string }>> = {
  sesiones: { title: 'Sesiones', phase: 'F2', text: 'La conversación y la corrida en un solo hilo, con el diff y los criterios al lado. Mientras, las conversaciones viven en la Consola de la oficina.' },
  flujos: { title: 'Flujos', phase: 'F3', text: 'Rutas rápida y completa, modelo y esfuerzo por paso, autonomía y límites.' },
  midia: { title: 'Mi día', phase: 'F6', text: 'El daily con lo de ayer, la agenda y las horas. Mientras, sigue en la oficina.' },
};

function Pronto({ page }: { page: Page }) {
  const s = SOON[page]!;
  return (
    <div className="page">
      <header className="page-head"><h1>{s.title}</h1><span className="tag">{s.phase}</span></header>
      <div className="box" style={{ padding: 20, display: 'flex', flexDirection: 'column', gap: 12, alignItems: 'flex-start' }}>
        <p style={{ margin: 0 }} className="muted">{s.text}</p>
        <a className="btn" href="?oficina">Abrir la oficina</a>
      </div>
    </div>
  );
}

function App() {
  const { page } = useRoute();
  return (
    <Shell>
      {page === 'inicio' ? <TeNecesita /> : page === 'tablero' ? <Tablero /> : page === 'uso' ? <Uso /> : <Pronto page={page} />}
    </Shell>
  );
}

createRoot(document.getElementById('root')!).render(<StrictMode><App /></StrictMode>);
