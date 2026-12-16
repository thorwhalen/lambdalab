/** Entry point. Mounts the router under whatever base path enlace gave us. */
import { StrictMode, useSyncExternalStore } from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter } from 'react-router-dom';
import App from './App';
import { keeper } from './core/progress';
import './styles.css';
import 'undo-toast/styles.css';
import { UndoToast } from 'undo-toast/react';

// enlace serves the SPA at /lambdalab/ in production and Vite serves it at / in
// dev; import.meta.env.BASE_URL is the single source of truth for both.
const basename = import.meta.env.BASE_URL.replace(/\/$/, '');

/** A platform slower than this does not hold the page up: progress then appears when it comes. */
const OPEN_WITHIN_MS = 1500;
/** Coming back to the page sooner than this does not ask the platform again. */
const REFRESH_AFTER_MS = 30_000;

/** A new person starts from a new page: what the last one typed or had open goes with them. */
function Visit() {
  return <App key={useSyncExternalStore(keeper.subscribe, () => keeper.get().visit)} />;
}

const app = (
  <StrictMode>
    <BrowserRouter basename={basename}>
      <Visit />
      <UndoToast />
    </BrowserRouter>
  </StrictMode>
);

// Progress first, then the page, so that no lesson opens as if nothing had been solved.
void Promise.race([keeper.open(), new Promise((done) => setTimeout(done, OPEN_WITHIN_MS))]).finally(() =>
  createRoot(document.getElementById('root')!).render(app),
);

// The person may have signed in, signed out or gone on elsewhere while this page was out of view.
let askedAt = performance.now();
const askAgain = () => {
  askedAt = performance.now();
  void keeper.refresh();
};
window.addEventListener('online', askAgain);
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible' && performance.now() - askedAt > REFRESH_AFTER_MS) askAgain();
});
