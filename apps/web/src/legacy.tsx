import { createRoot } from 'react-dom/client';
import './styles/app.css';
import { UiProvider } from './app/context.tsx';
import { App } from './app/App.tsx';
import { summaryStore } from './state/summary.ts';
import { consoleStore } from './state/console.ts';
import { mydayStore } from './state/myday.ts';

summaryStore.start();
consoleStore.start();
mydayStore.start();

// No StrictMode: the 3D engine owns a WebGL context and is mounted once.
createRoot(document.getElementById('root')!).render(<UiProvider><App /></UiProvider>);
