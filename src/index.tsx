import React from 'react';
import ReactDOM from 'react-dom/client';
import './index.css';

const container = document.getElementById('root') as HTMLElement;

const showError = (title: string, detail: string) => {
  container.innerHTML = '';
  const box = document.createElement('div');
  box.style.cssText = 'max-width:560px;margin:15vh auto;padding:24px;font-family:system-ui,sans-serif;line-height:1.5';
  const h = document.createElement('h2');
  h.textContent = title;
  const p = document.createElement('p');
  p.textContent = detail;
  box.append(h, p);
  container.append(box);
};

if (import.meta.env.PROD && 'serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    void navigator.serviceWorker.register('/sw.js').catch((error: unknown) => {
      console.error('Service worker registration failed:', error);
    });
  });
}

// App is imported lazily so a startup failure (e.g. missing Supabase config) is shown, not a blank page.
const start = async () => {
  if (!import.meta.env.VITE_SUPABASE_URL || !import.meta.env.VITE_SUPABASE_ANON_KEY) {
    showError(
      'Supabase is not configured',
      'Copy .env.example to .env, set VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY, then restart `npm run dev`.'
    );
    return;
  }
  try {
    const { default: App } = await import('./App');
    ReactDOM.createRoot(container).render(
      <React.StrictMode>
        <App />
      </React.StrictMode>
    );
  } catch (error) {
    console.error(error);
    showError('The app failed to start', error instanceof Error ? error.message : String(error));
  }
};

void start();
