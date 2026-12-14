import { createRoot } from 'react-dom/client';
import App from './App';
import { useStore } from './state/store';
import { getEngine } from './engine/engine';
import { evalTrack } from './engine/evaluate';
import './styles.css';

// Gancho de inspección para pruebas automatizadas y depuración desde la consola.
(window as unknown as Record<string, unknown>).__audioverse = { useStore, getEngine, evalTrack };

createRoot(document.getElementById('root')!).render(<App />);
