import {
  BUILDINGS,
  BUILDING_IDS,
  START_CIVS,
  GOODS,
  GOOD_IDS,
  MAP_SIZES,
  NATION_TEMPLATES,
  TERRAINS,
  emptyStock,
  emptyUnits,
  makeProvinceName,
} from './data';
import { MinHeap } from './heap';
import { adjacency, hexDistance } from './hex';
import { generateSeaZones } from './naval';
import { Rng } from './rng';
import type { BuildingId, Civilian, GameSettings, GameState, GoodId, Nation, Province, TerrainId, Tile } from './types';
import { homeZones } from './world';

type Noise = (x: number, y: number) => number;

function makeNoise(rng: Rng, w: number, h: number, scale: number): Noise {
  const gw = Math.ceil(w / scale) + 3;
  const gh = Math.ceil(h / scale) + 3;
  const grid = new Float32Array(gw * gh);
  for (let i = 0; i < grid.length; i++) grid[i] = rng.next();
  const smooth = (t: number) => t * t * (3 - 2 * t);
  return (x, y) => {
    const gx = x / scale;
    const gy = y / scale;
    const x0 = Math.floor(gx);
    const y0 = Math.floor(gy);
    const fx = smooth(gx - x0);
    const fy = smooth(gy - y0);
    const v = (cx: number, cy: number) => grid[Math.min(gh - 1, Math.max(0, cy)) * gw + Math.min(gw - 1, Math.max(0, cx))];
    const a = v(x0, y0) * (1 - fx) + v(x0 + 1, y0) * fx;
    const b = v(x0, y0 + 1) * (1 - fx) + v(x0 + 1, y0 + 1) * fx;
    return a * (1 - fy) + b * fy;
  };
}

/** Rang-Normalisierung: liefert für jeden Wert seinen Rang in [0,1]. */
function rankNormalize(values: number[], indices: number[]): Map<number, number> {
  const sorted = [...indices].sort((a, b) => values[a] - values[b]);
  const out = new Map<number, number>();
  sorted.forEach((idx, i) => out.set(idx, sorted.length > 1 ? i / (sorted.length - 1) : 0.5));
  return out;
}

function components(tiles: Tile[], adj: number[][], pred: (i: number) => boolean): number[][] {
  const seen = new Uint8Array(tiles.length);
  const comps: number[][] = [];
  for (let i = 0; i < tiles.length; i++) {
    if (seen[i] || !pred(i)) continue;
    const comp: number[] = [];
    const stack = [i];
    seen[i] = 1;
    while (stack.length) {
      const c = stack.pop()!;
      comp.push(c);
      for (const nb of adj[c]) {
        if (!seen[nb] && pred(nb)) {
          seen[nb] = 1;
          stack.push(nb);
        }
      }
    }
    comps.push(comp);
  }
  return comps;
}

export function generateWorld(settings: GameSettings): GameState {
  const { width, height } = MAP_SIZES[settings.size];
  const rng = new Rng(settings.seed);
  const adj = adjacency(width, height);
  const N = width * height;

  // ---------- Höhe & Landmasse ----------
  const n1 = makeNoise(rng, width, height, 7);
  const n2 = makeNoise(rng, width, height, 3.5);
  const n3 = makeNoise(rng, width, height, 1.7);
  const elevation: number[] = new Array(N);
  for (let i = 0; i < N; i++) {
    const col = i % width;
    const row = Math.floor(i / width);
    const x = col + 0.5 * (row & 1);
    const y = row * 0.866;
    const nx = (col / (width - 1)) * 2 - 1;
    const ny = (row / (height - 1)) * 2 - 1;
    const d = Math.sqrt(nx * nx * 0.85 + ny * ny);
    const noise = 0.55 * n1(x, y) + 0.3 * n2(x, y) + 0.15 * n3(x, y);
    let e = noise * 0.75 + (1 - d) * 0.65;
    if (col === 0 || row === 0 || col === width - 1 || row === height - 1) e -= 10;
    if (col === 1 || row === 1 || col === width - 2 || row === height - 2) e -= 0.25;
    elevation[i] = e;
  }
  const sortedE = [...elevation].sort((a, b) => a - b);
  const seaLevel = sortedE[Math.floor(N * 0.4)];

  const tiles: Tile[] = [];
  for (let i = 0; i < N; i++) {
    tiles.push({ terrain: elevation[i] > seaLevel ? 'acker' : 'wasser', province: -1, level: 0, rail: false, gold: false });
  }

  // Nur die größte zusammenhängende Landmasse behalten
  const landComps = components(tiles, adj, (i) => tiles[i].terrain !== 'wasser');
  landComps.sort((a, b) => b.length - a.length);
  for (let c = 1; c < landComps.length; c++) for (const i of landComps[c]) tiles[i].terrain = 'wasser';
  // Kleine Binnenseen auffüllen
  const waterComps = components(tiles, adj, (i) => tiles[i].terrain === 'wasser');
  for (const comp of waterComps) {
    const touchesEdge = comp.some((i) => {
      const col = i % width;
      const row = Math.floor(i / width);
      return col === 0 || row === 0 || col === width - 1 || row === height - 1;
    });
    if (!touchesEdge && comp.length < 4) for (const i of comp) tiles[i].terrain = 'acker';
  }

  const land: number[] = [];
  for (let i = 0; i < N; i++) if (tiles[i].terrain !== 'wasser') land.push(i);

  // ---------- Gelände ----------
  const m1 = makeNoise(rng, width, height, 4.5);
  const m2 = makeNoise(rng, width, height, 2);
  const f1 = makeNoise(rng, width, height, 3);
  const moisture: number[] = new Array(N).fill(0);
  const fertility: number[] = new Array(N).fill(0);
  for (const i of land) {
    const col = i % width;
    const row = Math.floor(i / width);
    const x = col + 0.5 * (row & 1);
    const y = row * 0.866;
    moisture[i] = 0.7 * m1(x, y) + 0.3 * m2(x, y);
    fertility[i] = f1(x, y);
  }
  const eRank = rankNormalize(elevation, land);
  const mRank = rankNormalize(moisture, land);
  const fRank = rankNormalize(fertility, land);
  for (const i of land) {
    const e = eRank.get(i)!;
    const m = mRank.get(i)!;
    let t: TerrainId;
    if (e > 0.92) t = 'gebirge';
    else if (e > 0.8) t = 'huegel';
    else if (e < 0.3 && m > 0.93) t = 'sumpf';
    else if (m > 0.72) t = 'wald';
    else if (m < 0.14) t = 'steppe';
    else t = fRank.get(i)! > 0.45 ? 'acker' : 'weide';
    tiles[i].terrain = t;
  }
  // Etwas Streuung von Hügeln/Bergen in flachen Regionen, damit überall Bergbau möglich ist
  for (const i of land) {
    if (tiles[i].terrain === 'acker' || tiles[i].terrain === 'weide' || tiles[i].terrain === 'steppe') {
      const r = rng.next();
      if (r < 0.035) tiles[i].terrain = 'huegel';
      else if (r < 0.045) tiles[i].terrain = 'gebirge';
    }
  }

  // ---------- Provinzen ----------
  const targetSize = 14;
  const provinceCount = Math.max(8, Math.round(land.length / targetSize));
  const seeds: number[] = [rng.pick(land)];
  const minDist = new Array(N).fill(Infinity);
  const updateDist = (seed: number) => {
    for (const i of land) {
      const d = hexDistance(width, seed, i);
      if (d < minDist[i]) minDist[i] = d;
    }
  };
  updateDist(seeds[0]);
  while (seeds.length < provinceCount) {
    let best = -1;
    let bestScore = -1;
    for (const i of land) {
      const score = minDist[i] + rng.next() * 1.5;
      if (score > bestScore) {
        bestScore = score;
        best = i;
      }
    }
    seeds.push(best);
    updateDist(best);
  }
  const assign = new Int32Array(N).fill(-1);
  const dist = new Float64Array(N).fill(Infinity);
  const heap = new MinHeap<[number, number]>();
  seeds.forEach((s, idx) => {
    dist[s] = 0;
    heap.push(0, [s, idx]);
  });
  while (heap.size) {
    const [d, [tile, prov]] = heap.pop()!;
    if (assign[tile] !== -1) continue;
    assign[tile] = prov;
    for (const nb of adj[tile]) {
      if (tiles[nb].terrain === 'wasser' || assign[nb] !== -1) continue;
      const step = 1 + rng.next() * 0.8 + (tiles[nb].terrain !== tiles[tile].terrain ? 0.15 : 0);
      const nd = d + step;
      if (nd < dist[nb]) {
        dist[nb] = nd;
        heap.push(nd, [nb, prov]);
      }
    }
  }

  // Kleine Provinzen mit Nachbarn verschmelzen
  const provTiles = (): Map<number, number[]> => {
    const m = new Map<number, number[]>();
    for (const i of land) {
      const p = assign[i];
      if (!m.has(p)) m.set(p, []);
      m.get(p)!.push(i);
    }
    return m;
  };
  for (let pass = 0; pass < 4; pass++) {
    const groups = provTiles();
    let changed = false;
    for (const [p, list] of groups) {
      if (list.length >= 6) continue;
      const counts = new Map<number, number>();
      for (const t of list) for (const nb of adj[t]) {
        const q = assign[nb];
        if (q >= 0 && q !== p) counts.set(q, (counts.get(q) ?? 0) + 1);
      }
      let target = -1;
      let bestSize = Infinity;
      for (const q of counts.keys()) {
        const size = groups.get(q)?.length ?? 0;
        if (size < bestSize) {
          bestSize = size;
          target = q;
        }
      }
      if (target >= 0) {
        for (const t of list) assign[t] = target;
        groups.set(target, [...(groups.get(target) ?? []), ...list]);
        groups.delete(p);
        changed = true;
      }
    }
    if (!changed) break;
  }

  // Neu durchnummerieren
  const groups = [...provTiles().entries()].sort((a, b) => a[1][0] - b[1][0]);
  const usedNames = new Set<string>();
  const provinces: Province[] = groups.map(([, list], id) => {
    for (const t of list) tiles[t].province = id;
    // Medoid als Mittelpunkt
    let center = list[0];
    let bestSum = Infinity;
    for (const a of list) {
      let sum = 0;
      for (const b of list) sum += hexDistance(width, a, b);
      if (sum < bestSum) {
        bestSum = sum;
        center = a;
      }
    }
    return {
      id,
      name: makeProvinceName(() => rng.next(), usedNames),
      owner: -1,
      tiles: list,
      center,
      neighbors: [],
      fort: 0,
      garrison: emptyUnits(),
    };
  });
  for (const p of provinces) {
    const set = new Set<number>();
    for (const t of p.tiles) for (const nb of adj[t]) {
      const q = tiles[nb].province;
      if (q >= 0 && q !== p.id) set.add(q);
    }
    p.neighbors = [...set].sort((a, b) => a - b);
  }

  // ---------- Nationen ----------
  const nationCount = Math.max(2, Math.min(NATION_TEMPLATES.length, settings.nations));
  const templates = NATION_TEMPLATES.slice(0, nationCount);
  const candidates = provinces.filter((p) => p.tiles.length >= 9 && p.neighbors.length >= 3);
  const pool = candidates.length >= nationCount ? candidates : provinces;
  const capitals: Province[] = [rng.pick(pool)];
  while (capitals.length < nationCount) {
    let best: Province | null = null;
    let bestScore = -1;
    for (const p of pool) {
      if (capitals.includes(p)) continue;
      let md = Infinity;
      for (const c of capitals) md = Math.min(md, hexDistance(width, p.center, c.center));
      const score = md + rng.next() * 2;
      if (score > bestScore) {
        bestScore = score;
        best = p;
      }
    }
    capitals.push(best!);
  }
  capitals.forEach((p, idx) => (p.owner = idx));
  const perNation = Math.max(3, Math.min(8, Math.floor((provinces.length * 0.58) / nationCount)));
  const owned = capitals.map(() => 1);
  for (let round = 0; round < perNation; round++) {
    for (let nIdx = 0; nIdx < nationCount; nIdx++) {
      if (owned[nIdx] >= perNation) continue;
      const cap = capitals[nIdx];
      const frontier = new Set<number>();
      for (const p of provinces) {
        if (p.owner !== nIdx) continue;
        for (const q of p.neighbors) if (provinces[q].owner === -1) frontier.add(q);
      }
      if (frontier.size === 0) continue;
      // Bevorzugt nahe an der Hauptstadt
      let best = -1;
      let bestScore = Infinity;
      for (const q of frontier) {
        const score = hexDistance(width, provinces[q].center, cap.center) + rng.next() * 3;
        if (score < bestScore) {
          bestScore = score;
          best = q;
        }
      }
      provinces[best].owner = nIdx;
      owned[nIdx]++;
    }
  }

  // Hauptstädte und Startgebiet ausgleichen
  const nations: Nation[] = templates.map((tpl, idx) => {
    const capProv = capitals[idx];
    const capTile = capProv.center;
    tiles[capTile].terrain = 'acker';
    tiles[capTile].gold = false;
    ensureStartResources(tiles, width, capTile, idx, provinces, rng);
    return createNation(idx, tpl, capProv.id, capTile, idx === settings.playerNation, settings, rng, nationCount);
  });

  // Verborgene Bodenschätze (eigener Zufallsgenerator, damit der Rest der Welt unverändert bleibt)
  const drng = new Rng(settings.seed ^ 0x2545f491);
  for (const i of land) {
    const t = tiles[i];
    if (nations.some((n) => n.capitalTile === i)) continue;
    const mountainous = t.terrain === 'gebirge' || t.terrain === 'huegel';
    const r = drng.next();
    if (mountainous && r < 0.07) t.deposit = 'gold';
    else if (mountainous && r < 0.17) t.deposit = 'reich';
    else if ((t.terrain === 'steppe' || t.terrain === 'sumpf' || t.terrain === 'huegel') && r > 0.93) t.deposit = 'oel';
  }

  // Sonderkulturen, Fischgründe, Edelsteine
  generateSpecials(tiles, width, height, settings.seed, nations.map((n) => n.capitalTile));

  // Höhen und Flüsse (eigener Zufallsgenerator, damit der Rest der Welt unverändert bleibt)
  for (const i of land) tiles[i].height = Math.round(eRank.get(i)! * 100) / 100;
  const rivers = generateRivers(tiles, adj, elevation, land, new Rng(settings.seed ^ 0x5f3759df));

  // Startausbau, Startbahnen mit Depots, bekanntes Umland
  for (const n of nations) {
    for (const nb of adj[n.capitalTile]) {
      if (tiles[nb].province >= 0 && provinces[tiles[nb].province].owner === n.id && TERRAINS[tiles[nb].terrain].resource) {
        tiles[nb].level = 1;
      }
    }
    for (const terr of ['huegel', 'gebirge', 'wald'] as TerrainId[]) {
      layStartRail(tiles, width, adj, provinces, n, terr);
    }
    for (const i of land) {
      if (hexDistance(width, n.capitalTile, i) > 2) continue;
      const t = tiles[i];
      t.surveyed = true;
      if (t.deposit === 'gold') t.gold = true;
      else if (t.deposit === 'oel') t.oil = true;
      else if (t.deposit === 'reich') t.rich = true;
      else if (t.deposit === 'edelstein') t.gems = true;
      t.deposit = undefined;
    }
  }
  const civilians: Civilian[] = [];
  let nextId = 1;
  for (const n of nations) {
    for (const type of START_CIVS) civilians.push({ id: nextId++, owner: n.id, type, tile: n.capitalTile, job: null });
  }

  // Garnisonen
  for (const p of provinces) {
    if (p.owner === -1) {
      p.garrison = { inf: 1 + rng.int(3), kav: rng.chance(0.3) ? 1 : 0, art: 0 };
      p.fort = rng.chance(0.25) ? 1 : 0;
      p.influence = nations.map(() => 0);
    } else if (nations[p.owner].capital === p.id) {
      p.garrison = { inf: 3, kav: 1, art: 1 };
      p.fort = 1;
    } else {
      p.garrison = { inf: 1, kav: 0, art: 0 };
    }
  }

  const relations: number[][] = nations.map(() => nations.map(() => 0));
  const war: boolean[][] = nations.map(() => nations.map(() => false));
  const truce: number[][] = nations.map(() => nations.map(() => 0));
  const warSince: number[][] = nations.map(() => nations.map(() => 0));
  for (let a = 0; a < nationCount; a++) {
    for (let b = a + 1; b < nationCount; b++) {
      const v = Math.round(rng.range(-15, 20));
      relations[a][b] = v;
      relations[b][a] = v;
    }
  }

  const price = {} as Record<GoodId, number>;
  const history = {} as Record<GoodId, number[]>;
  for (const g of GOOD_IDS) {
    price[g] = GOODS[g].basePrice;
    history[g] = [GOODS[g].basePrice];
  }

  const state: GameState = {
    version: 4,
    settings,
    turn: 0,
    width,
    height,
    tiles,
    provinces,
    nations,
    player: settings.playerNation,
    relations,
    war,
    warSince,
    truce,
    treaties: [],
    proposals: [],
    orders: [],
    civilians,
    market: { price, history },
    log: [
      {
        turn: 0,
        kind: 'info',
        text: `Das Zeitalter der Industrie beginnt. ${nations.length} Großmächte ringen um die Vorherrschaft.`,
        nations: [],
      },
    ],
    battles: [],
    rivers,
    seaZones: [],
    fleets: [],
    navalBattles: [],
    rngState: rng.state,
    nextId,
    gameOver: null,
  };
  state.seaZones = generateSeaZones(state);
  // Jede Küstenmacht beginnt mit einer Fregatte im Heimatgewässer
  for (const n of nations) {
    const zones = homeZones(state, n.id);
    if (!zones.length) continue;
    state.fleets.push({
      id: state.nextId++,
      owner: n.id,
      zone: zones[0],
      ships: { kriegsschiff: 1, transporter: 0 },
      cargo: { inf: 0, kav: 0, art: 0 },
      dest: null,
      landing: null,
    });
  }
  return state;
}

/**
 * Sonderkulturen (Obstgärten, Baumwolle), Fischgründe und verborgene Edelsteine.
 * Eigener Zufallsgenerator – auch für ältere Spielstände nachträglich anwendbar.
 */
export function generateSpecials(tiles: Tile[], width: number, height: number, seed: number, capitalTiles: number[]): void {
  const adj = adjacency(width, height);
  const rng = new Rng(seed ^ 0x7a3e11);
  const n1 = makeNoise(rng, width, height, 3.2);
  const n2 = makeNoise(rng, width, height, 2.6);
  const nearCapital = (i: number) => capitalTiles.some((c) => c === i || adj[c].includes(i));
  const pos = (i: number): [number, number] => {
    const col = i % width;
    const row = Math.floor(i / width);
    return [col + 0.5 * (row & 1), row * 0.866];
  };
  const pickTop = (cands: number[], score: (i: number) => number, share: number, crop: 'obst' | 'baumwolle') => {
    const sorted = cands.filter((i) => !nearCapital(i)).sort((a, b) => score(b) - score(a) || a - b);
    for (const i of sorted.slice(0, Math.round(sorted.length * share))) tiles[i].crop = crop;
  };
  const acker: number[] = [];
  const steppe: number[] = [];
  for (let i = 0; i < tiles.length; i++) {
    const t = tiles[i];
    delete t.crop;
    if (t.terrain === 'acker') acker.push(i);
    else if (t.terrain === 'steppe') steppe.push(i);
  }
  pickTop(acker, (i) => n1(...pos(i)), 0.22, 'obst');
  // Baumwolle wächst bevorzugt im Süden
  pickTop(steppe, (i) => n2(...pos(i)) + (Math.floor(i / width) / height) * 0.35, 0.38, 'baumwolle');
  for (let i = 0; i < tiles.length; i++) {
    const t = tiles[i];
    const r = rng.next();
    if (t.terrain === 'wasser') {
      const coastal = adj[i].some((nb) => tiles[nb].terrain !== 'wasser');
      t.fish = coastal && r < 0.3 ? true : undefined;
      if (!t.fish) delete t.fish;
      continue;
    }
    if (t.deposit || t.surveyed || capitalTiles.includes(i)) continue;
    if ((t.terrain === 'gebirge' && r < 0.06) || (t.terrain === 'huegel' && r < 0.025)) t.deposit = 'edelstein';
  }
}

/** Flüsse entspringen im Bergland und folgen dem Gefälle bis zum Meer. */
function generateRivers(tiles: Tile[], adj: number[][], elevation: number[], land: number[], rng: Rng): number[][] {
  const sources = rng.shuffle(
    land.filter((i) => (tiles[i].terrain === 'gebirge' || tiles[i].terrain === 'huegel') && !adj[i].some((nb) => tiles[nb].terrain === 'wasser')),
  );
  const wanted = Math.max(2, Math.round(land.length / 90));
  const rivers: number[][] = [];
  const onRiver = new Uint8Array(tiles.length);
  for (const src of sources) {
    if (rivers.length >= wanted) break;
    if (onRiver[src] || adj[src].some((nb) => onRiver[nb])) continue;
    const path = [src];
    const inPath = new Set(path);
    let cur = src;
    let ok = false;
    for (let step = 0; step < 40; step++) {
      if (adj[cur].some((nb) => tiles[nb].terrain === 'wasser')) {
        ok = true;
        break;
      }
      const joined = adj[cur].find((nb) => onRiver[nb] && !inPath.has(nb));
      if (joined !== undefined && path.length >= 3) {
        path.push(joined);
        ok = true;
        break;
      }
      let next = -1;
      let best = Infinity;
      for (const nb of adj[cur]) {
        if (inPath.has(nb) || tiles[nb].terrain === 'wasser') continue;
        // Steile Hänge meiden, leicht zufällig mäandern
        const e = elevation[nb] + rng.next() * 0.04;
        if (e < best) {
          best = e;
          next = nb;
        }
      }
      if (next < 0 || best > elevation[cur] + 0.06) break;
      path.push(next);
      inPath.add(next);
      cur = next;
    }
    if (!ok || path.length < 4) continue;
    for (const t of path) onRiver[t] = 1;
    rivers.push(path);
  }
  for (let i = 0; i < tiles.length; i++) if (onRiver[i]) tiles[i].river = true;
  return rivers;
}

function createNation(
  id: number,
  tpl: (typeof NATION_TEMPLATES)[number],
  capital: number,
  capitalTile: number,
  isPlayer: boolean,
  settings: GameSettings,
  rng: Rng,
  nationCount: number,
): Nation {
  const aiBonus = isPlayer ? 1 : [0.8, 1, 1.3][settings.difficulty];
  const stock = emptyStock();
  Object.assign(stock, {
    getreide: 10,
    vieh: 6,
    holz: 4,
    kohle: 3,
    erz: 3,
    wolle: 3,
    bauholz: 12,
    stahl: 8,
    tuch: 4,
    maschinen: 3,
    waren: 6,
    konserven: 8,
    ruestung: 4,
    papier: 6,
    kleidung: 6,
    moebel: 6,
  });
  if (!isPlayer) for (const g of GOOD_IDS) stock[g] = Math.round(stock[g] * aiBonus);
  const buildings = {} as Record<BuildingId, number>;
  const production = {} as Record<BuildingId, number>;
  for (const b of BUILDING_IDS) {
    buildings[b] = BUILDINGS[b].startLevel ?? 1;
    production[b] = -1;
  }
  return {
    id,
    name: tpl.name,
    title: tpl.title,
    color: tpl.color,
    capitalName: tpl.capitalName,
    capital,
    capitalTile,
    isPlayer,
    alive: true,
    treasury: Math.round(1200 * aiBonus),
    stock,
    workers: 10,
    skilled: 2,
    experts: 0,
    rural: 40,
    buildings,
    production,
    trains: 3,
    merchantShips: 3,
    techs: [],
    legations: new Array(nationCount).fill(0),
    minorLegations: [],
    embargo: [],
    subsidy: new Array(nationCount).fill(0),
    unsupplied: false,
    buy: {},
    sell: {},
    diploDone: [],
    victories: 0,
    ai: { aggression: rng.range(0.2, 0.9), industry: rng.range(0.3, 1), greed: rng.range(0.2, 1) },
    report: null,
    history: { prestige: [], treasury: [] },
  };
}

/** Sorgt dafür, dass im Umkreis der Hauptstadt alle wichtigen Rohstoffe vorkommen. */
function ensureStartResources(
  tiles: Tile[],
  width: number,
  capTile: number,
  nation: number,
  provinces: Province[],
  rng: Rng,
): void {
  const ownedNear = (maxD: number) => {
    const out: number[] = [];
    for (const p of provinces) {
      if (p.owner !== nation) continue;
      for (const t of p.tiles) {
        const d = hexDistance(width, capTile, t);
        if (t !== capTile && d <= maxD) out.push(t);
      }
    }
    return out;
  };
  const needs: Array<[TerrainId, number, number]> = [
    ['acker', 3, 2],
    ['steppe', 1, 3],
    ['weide', 2, 3],
    ['wald', 2, 3],
    ['huegel', 1, 3],
    ['gebirge', 1, 4],
  ];
  const protectedTiles = new Set<number>();
  for (const [terr, count, radius] of needs) {
    const near = ownedNear(radius);
    const have = near.filter((t) => tiles[t].terrain === terr);
    have.slice(0, count).forEach((t) => protectedTiles.add(t));
    let missing = count - have.length;
    if (missing <= 0) continue;
    const candidates = rng.shuffle(near.filter((t) => !protectedTiles.has(t) && tiles[t].terrain !== terr));
    // Bevorzugt "überzählige" Geländearten umwandeln
    candidates.sort((a, b) => scoreConvert(tiles[a].terrain) - scoreConvert(tiles[b].terrain));
    for (const t of candidates) {
      if (missing <= 0) break;
      tiles[t].terrain = terr;
      protectedTiles.add(t);
      missing--;
    }
  }
}

function scoreConvert(t: TerrainId): number {
  // niedriger = eher umwandeln
  switch (t) {
    case 'sumpf':
      return 0;
    case 'wald':
      return 1;
    case 'weide':
      return 2;
    case 'steppe':
      return 2;
    case 'acker':
      return 3;
    default:
      return 4;
  }
}

/** Legt eine kurze Startbahn von der Hauptstadt zum nächsten Feld des gegebenen Typs. */
function layStartRail(
  tiles: Tile[],
  width: number,
  adj: number[][],
  provinces: Province[],
  n: Nation,
  terrain: TerrainId,
): void {
  const owner = (t: number) => (tiles[t].province >= 0 ? provinces[tiles[t].province].owner : -1);
  const prev = new Map<number, number>();
  const queue = [n.capitalTile];
  prev.set(n.capitalTile, -1);
  let found = -1;
  while (queue.length) {
    const cur = queue.shift()!;
    if (cur !== n.capitalTile && tiles[cur].terrain === terrain && hexDistance(width, cur, n.capitalTile) >= 2) {
      found = cur;
      break;
    }
    for (const nb of adj[cur]) {
      if (prev.has(nb) || owner(nb) !== n.id) continue;
      prev.set(nb, cur);
      queue.push(nb);
    }
  }
  if (found < 0) return;
  const path: number[] = [];
  let cur = prev.get(found)!;
  while (cur !== n.capitalTile && cur !== -1) {
    path.push(cur);
    cur = prev.get(cur)!;
  }
  if (path.length > 4) return;
  for (const t of path) tiles[t].rail = true;
  // Depot am Ende der Strecke sammelt die Rohstoffe des Zielgebiets ein
  tiles[path[0]].structure = 'depot';
}
