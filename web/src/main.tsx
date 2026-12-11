import '@fontsource-variable/inter';
import '@fontsource-variable/jetbrains-mono';
import './styles.css';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './App.tsx';

// Après une mise à jour, un onglet resté ouvert réclame des fichiers de l'ancienne version :
// on recharge la page (une seule fois par minute, pour ne pas boucler si le serveur est en panne).
window.addEventListener('vite:preloadError', (event) => {
  const key = 'nimbus:reloaded-at';
  if (Date.now() - Number(sessionStorage.getItem(key)) < 60_000) return;
  sessionStorage.setItem(key, String(Date.now()));
  event.preventDefault();
  window.location.reload();
});

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
