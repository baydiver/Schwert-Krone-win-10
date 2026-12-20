import { newGame } from '../src/engine/game';
import { endTurn } from '../src/engine/turn';
it('Rundenende ist schnell genug (große Karte, 6 Nationen)', () => {
  const s = newGame({ seed: 123, size: 'gross', nations: 6, playerNation: 0, difficulty: 2, maxTurns: 140 });
  for (const n of s.nations) n.isPlayer = false;
  const t0 = performance.now();
  for (let i = 0; i < 60 && !s.gameOver; i++) endTurn(s);
  const per = (performance.now() - t0) / 60;
  console.log(`ms je Runde: ${per.toFixed(1)}`);
  expect(per).toBeLessThan(300);
});
