import './styles.css';
import { App } from './ui/app';
import { renderStartScreen } from './ui/startscreen';
import { closeAllModals } from './ui/modal';

const startRoot = document.getElementById('start')!;
const gameRoot = document.getElementById('game')!;

const app = new App(gameRoot);

function showStart(): void {
  closeAllModals();
  gameRoot.classList.add('hidden');
  startRoot.classList.remove('hidden');
  renderStartScreen(startRoot, {
    onStart: (s) => {
      startRoot.classList.add('hidden');
      app.start(s);
    },
  });
}

app.onQuitToMenu = showStart;
showStart();

// Für automatisierte Tests und Fehlersuche
(window as unknown as { __game: App }).__game = app;
