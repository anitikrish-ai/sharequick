import {createRoot} from 'react-dom/client';
import App from './App.tsx';
import './index.css';

if (typeof navigator !== 'undefined' && typeof document !== 'undefined') {
  const nav = navigator as Navigator & {
    deviceMemory?: number;
    connection?: { saveData?: boolean };
  };
  const isLowEnd =
    (typeof nav.hardwareConcurrency === 'number' && nav.hardwareConcurrency <= 4) ||
    (typeof nav.deviceMemory === 'number' && nav.deviceMemory <= 4) ||
    Boolean(nav.connection?.saveData);
  if (isLowEnd) {
    document.documentElement.classList.add('qs-low-end');
  }
}

createRoot(document.getElementById('root')!).render(<App />);
