import { recruitWorker, upgradeBuilding, upgradeCheck } from '../src/engine/actions';
import { revealDeposit } from '../src/engine/civilians';
import { emptyStock, GOOD_IDS } from '../src/engine/data';
import { plannedProduction, rawProduction } from '../src/engine/economy';
import { deserialize, newGame, SAVE_VERSION, serialize } from '../src/engine/game';
import { adjacency } from '../src/engine/hex';
import type { GameState } from '../src/engine/types';
import { tileYield } from '../src/engine/world';

function game(seed = 11): GameState {
  return newGame({ seed, size: 'mittel', nations: 4, playerNation: 0, difficulty: 1, maxTurns: 100 });
}

function richen(s: GameState, n = 0): void {
  const nat = s.nations[n];
  nat.treasury = 100000;
  for (const g of GOOD_IDS) nat.stock[g] = 100;
}

describe('Sonderkulturen, Fischgründe, Edelsteine', () => {
  it('Kulturen liegen nur auf passendem Gelände, Fischgründe nur vor der Küste', () => {
    for (const seed of [11, 4711, 777]) {
      const s = game(seed);
      const adj = adjacency(s.width, s.height);
      let obst = 0;
      let baumwolle = 0;
      let fish = 0;
      s.tiles.forEach((t, i) => {
        if (t.crop === 'obst') {
          obst++;
          expect(t.terrain).toBe('acker');
        }
        if (t.crop === 'baumwolle') {
          baumwolle++;
          expect(t.terrain).toBe('steppe');
        }
        if (t.fish) {
          fish++;
          expect(t.terrain).toBe('wasser');
          expect(adj[i].some((nb) => s.tiles[nb].terrain !== 'wasser')).toBe(true);
        }
        if (t.deposit === 'edelstein') expect(['gebirge', 'huegel']).toContain(t.terrain);
      });
      expect(obst).toBeGreaterThan(0);
      expect(baumwolle).toBeGreaterThan(0);
      expect(fish).toBeGreaterThan(0);
      // Rund um die Hauptstädte bleibt das Grundangebot erhalten
      for (const n of s.nations) for (const nb of [n.capitalTile, ...adj[n.capitalTile]]) expect(s.tiles[nb].crop).toBeUndefined();
    }
  });

  it('Felder liefern ihre Sonderkultur bzw. Edelsteine', () => {
    const s = game(11);
    const orchard = s.tiles.findIndex((t) => t.crop === 'obst' && t.province >= 0);
    expect(tileYield(s, orchard)?.good).toBe('obst');
    const cotton = s.tiles.findIndex((t) => t.crop === 'baumwolle' && t.province >= 0);
    expect(tileYield(s, cotton)?.good).toBe('baumwolle');
    const mountain = s.tiles.findIndex((t) => t.terrain === 'gebirge' && t.province >= 0 && !t.gold && !t.well);
    s.tiles[mountain].deposit = 'edelstein';
    s.tiles[mountain].surveyed = false;
    expect(revealDeposit(s, mountain)).toBe('Edelsteine');
    expect(tileYield(s, mountain)?.good).toBe('edelsteine');
  });

  it('eine Küstenhauptstadt befischt angrenzende Fischgründe', () => {
    let tested = 0;
    for (const seed of [4711, 777, 11, 99]) {
      const s = game(seed);
      const adj = adjacency(s.width, s.height);
      const n = s.nations.find((x) => adj[x.capitalTile].some((nb) => s.tiles[nb].terrain === 'wasser'));
      if (!n) continue;
      for (const t of s.tiles) delete t.fish;
      expect(rawProduction(s, n.id).raw.fisch ?? 0).toBe(0);
      const water = adj[n.capitalTile].find((nb) => s.tiles[nb].terrain === 'wasser')!;
      s.tiles[water].fish = true;
      expect(rawProduction(s, n.id).raw.fisch).toBeGreaterThanOrEqual(2);
      tested++;
    }
    expect(tested).toBeGreaterThan(0);
  });
});

describe('Neue Betriebe', () => {
  it('Raffinerie und Elektrizitätswerk erfordern Erfindungen', () => {
    const s = game();
    richen(s);
    const n = s.nations[0];
    expect(n.buildings.raffinerie).toBe(0);
    expect(upgradeCheck(n, 'raffinerie').ok).toBe(false);
    expect(upgradeCheck(n, 'kraftwerk').ok).toBe(false);
    n.techs.push('oelbohrung', 'elektrizitaet');
    expect(upgradeBuilding(s, 0, 'raffinerie').ok).toBe(true);
    expect(upgradeBuilding(s, 0, 'kraftwerk').ok).toBe(true);
    expect(n.buildings.kraftwerk).toBe(1);
  });

  it('das Elektrizitätswerk erhöht die Arbeitskraft', () => {
    const s = game();
    const n = s.nations[0];
    n.techs.push('elektrizitaet');
    n.buildings.kraftwerk = 1;
    n.workers = 1;
    n.skilled = 0;
    n.experts = 0;
    const st = emptyStock();
    st.holz = 20;
    const without = plannedProduction(n, st);
    st.brennstoff = 5;
    const withPower = plannedProduction(n, st);
    expect(withPower.amounts.kraftwerk).toBeGreaterThan(0);
    expect(withPower.amounts.saegewerk).toBeGreaterThan(without.amounts.saegewerk);
  });

  it('Spinnerei, Papiermühle, Kleider- und Möbelfabrik verarbeiten ihre Rohstoffe', () => {
    const s = game();
    const n = s.nations[0];
    n.buildings.spinnerei = 1;
    n.workers = 40;
    const st = emptyStock();
    st.baumwolle = 5;
    st.holz = 5;
    st.bauholz = 5;
    const plan = plannedProduction(n, st);
    expect(plan.amounts.spinnerei).toBeGreaterThan(0);
    expect(plan.amounts.papiermuehle).toBeGreaterThan(0);
    expect(plan.amounts.kleiderfabrik).toBeGreaterThan(0); // Tuch aus der Spinnerei
    expect(plan.amounts.moebelfabrik).toBeGreaterThan(0);
  });

  it('neue Arbeiter brauchen Kleidung und Möbel; Obst und Fisch zählen als Nahrung', () => {
    const s = game();
    const n = s.nations[0];
    n.treasury = 1000;
    for (const g of GOOD_IDS) n.stock[g] = 0;
    n.stock.obst = 1;
    expect(recruitWorker(s, 0).ok).toBe(false);
    n.stock.kleidung = 1;
    n.stock.moebel = 1;
    const w = n.workers;
    expect(recruitWorker(s, 0).ok).toBe(true);
    expect(n.workers).toBe(w + 1);
    expect(n.stock.obst).toBe(0);
    expect(n.stock.kleidung).toBe(0);
  });
});

describe('Spielstände', () => {
  it('Version 3 wird um die neuen Waren ergänzt', () => {
    const s = game(11);
    const data = JSON.parse(serialize(s));
    data.version = 3;
    for (const n of data.nations) {
      for (const g of ['obst', 'baumwolle', 'fisch', 'edelsteine', 'papier', 'kleidung', 'moebel', 'brennstoff']) delete n.stock[g];
      for (const b of ['kraftwerk', 'spinnerei', 'papiermuehle', 'raffinerie', 'kleiderfabrik', 'moebelfabrik']) {
        delete n.buildings[b];
        delete n.production[b];
      }
    }
    for (const t of data.tiles) {
      delete t.crop;
      delete t.fish;
    }
    const loaded = deserialize(JSON.stringify(data));
    expect(loaded.version).toBe(SAVE_VERSION);
    for (const n of loaded.nations) {
      for (const g of GOOD_IDS) expect(Number.isFinite(n.stock[g])).toBe(true);
      expect(n.stock.kleidung).toBeGreaterThanOrEqual(4);
      expect(n.buildings.papiermuehle).toBe(1);
      expect(n.buildings.raffinerie).toBe(0);
    }
    expect(loaded.tiles.some((t) => t.crop === 'obst')).toBe(true);
    for (const g of GOOD_IDS) expect(loaded.market.price[g]).toBeGreaterThan(0);
  });
});
