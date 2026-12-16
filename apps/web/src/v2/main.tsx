// v2 app: Te necesita, Sesiones, Tablero and Uso are live; the other pages say which phase brings them.
import { createRoot } from 'react-dom/client';
import { StrictMode } from 'react';
import './v2.css';
import { summaryStore } from '../state/summary.ts';
import { consoleStore } from '../state/console.ts';
import { Shell } from './Shell.tsx';
import { TeNecesita } from './TeNecesita.tsx';
import { Tablero } from './Tablero.tsx';
import { Uso } from './Uso.tsx';
import { Sesiones } from './Sesiones.tsx';
import { Corridas } from './Corridas.tsx';
import { Flujos } from './Flujos.tsx';
import { MiDia } from './MiDia.tsx';
import { useRoute, type Page } from './router.ts';
import { v2Store } from './state.ts';
import { mydayStore } from '../state/myday.ts';

summaryStore.start();
consoleStore.start();
v2Store.start();
mydayStore.start();
document.title = 'Agent Office';

const SOON: Partial<Record<Page, { title: string; text: string; phase: string }>> = {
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
      {page === 'inicio' ? <TeNecesita /> : page === 'tablero' ? <Tablero /> : page === 'uso' ? <Uso /> : page === 'sesiones' ? <Sesiones /> : page === 'corridas' ? <Corridas /> : page === 'flujos' ? <Flujos /> : page === 'midia' ? <MiDia /> : <Pronto page={page} />}
    </Shell>
  );
}

createRoot(document.getElementById('root')!).render(<StrictMode><App /></StrictMode>);
