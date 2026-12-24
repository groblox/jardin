import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { GardenProvider } from './state/garden.tsx';
import { App } from './App.tsx';
import { ErrorBoundary } from './components/ErrorBoundary.tsx';
import './styles.css';
import './styles/scene.css';
import { applyTheme, loadTheme } from './prefs.ts';

// Before the first paint, so a chosen light or dark theme never flashes the other one.
applyTheme(loadTheme());

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <ErrorBoundary level="app">
      <GardenProvider>
        <App />
      </GardenProvider>
    </ErrorBoundary>
  </StrictMode>,
);
