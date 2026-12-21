import { CIVILIANS, CIV_MOVE, DEPOT_COST, DEPOT_MONEY, HAFEN_COST, HAFEN_MONEY, TERRAINS } from './data';
import type { Result } from './diplomacy';
import { canAfford, costText, developCheck, developCost, DRAIN_COST, drainCheck, missingText, pay, railCost, type Cost } from './actions';
import { adjacency } from './hex';
import { concessionAllowed, concessionCost } from './minors';
import { addLog } from './log';
import type { Civilian, CivType, GameState, JobKind } from './types';
import { hasTech, isCoastal, railNetwork, tileCategory, tileOwner } from './world';

export interface JobOption {
  kind: JobKind;
  label: string;
  cost: Cost;
  turns: number;
  check: Result;
  /** Bahnbau: Felder der geplanten Strecke */
  path?: number[];
}

const ok = (msg = ''): Result => ({ ok: true, msg });
const fail = (msg: string): Result => ({ ok: false, msg });

export const WELL_COST: Cost = { goods: { stahl: 2, maschinen: 1 }, money: 150 };
export const SURVEY_COST: Cost = { goods: {}, money: 20 };
export const DEPOT: Cost = { goods: DEPOT_COST, money: DEPOT_MONEY };
export const HAFEN: Cost = { goods: HAFEN_COST, money: HAFEN_MONEY };

const SURVEY_TERRAIN = new Set(['huegel', 'gebirge', 'steppe', 'sumpf']);

export function civiliansOf(s: GameState, nation: number): Civilian[] {
  return s.civilians.filter((c) => c.owner === nation);
}

export function civiliansAt(s: GameState, tile: number): Civilian[] {
  return s.civilians.filter((c) => c.tile === tile);
}

export function findCivilian(s: GameState, id: number): Civilian | undefined {
  return s.civilians.find((c) => c.id === id);
}

/** Kolonnen bewegen sich durch eigenes Land und unabhängige Kleinstaaten. */
export function canEnter(s: GameState, owner: number, tile: number): boolean {
  if (s.tiles[tile].terrain === 'wasser') return false;
  const o = tileOwner(s, tile);
  return o === owner || o === -1;
}

/** Weg einer Kolonne (ohne Startfeld, mit Zielfeld) oder null, wenn unerreichbar. */
export function civPath(s: GameState, owner: number, from: number, to: number): number[] | null {
  if (from === to) return [];
  if (!canEnter(s, owner, to)) return null;
  const adj = adjacency(s.width, s.height);
  const prev = new Int32Array(s.tiles.length).fill(-2);
  prev[from] = -1;
  const queue = [from];
  for (let head = 0; head < queue.length; head++) {
    const cur = queue[head];
    if (cur === to) break;
    for (const nb of adj[cur]) {
      if (prev[nb] !== -2 || !canEnter(s, owner, nb)) continue;
      prev[nb] = cur;
      queue.push(nb);
    }
  }
  if (prev[to] === -2) return null;
  const path: number[] = [];
  for (let cur = to; cur !== from; cur = prev[cur]) path.push(cur);
  return path.reverse();
}

/** Felder, die für eine Bahnstrecke vom bestehenden Netz bis zum Ziel gebaut werden müssen. */
export function railPlan(s: GameState, nation: number, target: number): number[] | null {
  const net = railNetwork(s, nation);
  if (net[target]) return [];
  if (tileOwner(s, target) !== nation || s.tiles[target].terrain === 'wasser') return null;
  const adj = adjacency(s.width, s.height);
  const prev = new Int32Array(s.tiles.length).fill(-2);
  const queue: number[] = [];
  for (let i = 0; i < s.tiles.length; i++) {
    if (net[i]) {
      prev[i] = -1;
      queue.push(i);
    }
  }
  for (let head = 0; head < queue.length; head++) {
    const cur = queue[head];
    if (cur === target) break;
    for (const nb of adj[cur]) {
      if (prev[nb] !== -2 || tileOwner(s, nb) !== nation || s.tiles[nb].terrain === 'wasser') continue;
      prev[nb] = cur;
      queue.push(nb);
    }
  }
  if (prev[target] === -2) return null;
  const path: number[] = [];
  for (let cur = target; cur >= 0 && !net[cur]; cur = prev[cur]) {
    if (!s.tiles[cur].rail) path.push(cur);
  }
  return path.reverse();
}

function railTurns(s: GameState, tile: number): number {
  return TERRAINS[s.tiles[tile].terrain].railFactor >= 2 ? 2 : 1;
}

function sumCosts(costs: Cost[]): Cost {
  const out: Cost = { goods: {}, money: 0 };
  for (const c of costs) {
    out.money += c.money;
    for (const [g, q] of Object.entries(c.goods)) out.goods[g as keyof typeof out.goods] = (out.goods[g as keyof typeof out.goods] ?? 0) + (q ?? 0);
  }
  return out;
}

/** Welche Arbeiten diese Kolonne auf dem Feld ausführen kann. */
export function jobOptions(s: GameState, civ: Civilian, tile: number): JobOption[] {
  const nation = civ.owner;
  const n = s.nations[nation];
  const t = s.tiles[tile];
  const out: JobOption[] = [];
  if (t.terrain === 'wasser') return out;
  const own = tileOwner(s, tile) === nation;
  // Konzessionsfelder in Kleinstaaten dürfen wie eigenes Land erkundet und ausgebaut werden
  const workable = own || t.concession === nation;
  const isCapital = tile === n.capitalTile;
  const reach = civPath(s, nation, civ.tile, tile);
  const unreachable = reach === null ? fail('Das Feld ist für die Kolonne nicht erreichbar.') : null;
  const withReach = (r: Result) => unreachable ?? r;
  switch (civ.type) {
    case 'vermesser': {
      if (!SURVEY_TERRAIN.has(t.terrain) || isCapital) break;
      const r = !workable ? fail('Nur eigenes Land und eigene Konzessionen können erkundet werden.') : t.surveyed ? fail('Dieses Feld ist bereits erkundet.') : canAfford(n, SURVEY_COST) ? ok() : fail(missingText(n, SURVEY_COST));
      out.push({ kind: 'erkunden', label: 'Nach Bodenschätzen suchen', cost: SURVEY_COST, turns: 1, check: withReach(r) });
      break;
    }
    case 'pioniere': {
      if (!own) break;
      if (!t.rail && !isCapital) {
        const plan = railPlan(s, nation, tile);
        if (plan && plan.length > 0) {
          const first = railCost(s, plan[0]);
          const total = sumCosts(plan.map((x) => railCost(s, x)));
          const turns = plan.reduce((a, x) => a + railTurns(s, x), 0);
          out.push({
            kind: 'bahn',
            label: plan.length === 1 ? 'Bahnstrecke bauen' : `Bahnstrecke bis hierher (${plan.length} Felder)`,
            cost: total,
            turns,
            check: withReach(canAfford(n, first) ? ok() : fail(missingText(n, first))),
            path: plan,
          });
        } else if (!plan) {
          out.push({ kind: 'bahn', label: 'Bahnstrecke bauen', cost: railCost(s, tile), turns: 1, check: fail('Keine Verbindung zum Schienennetz durch eigenes Land.') });
        }
      }
      if (!t.structure && !isCapital) {
        const net = railNetwork(s, nation);
        const depotCheck = !t.rail || !net[tile] ? fail('Ein Depot muss an einer angebundenen Bahnstrecke liegen.') : canAfford(n, DEPOT) ? ok() : fail(missingText(n, DEPOT));
        out.push({ kind: 'depot', label: 'Depot errichten', cost: DEPOT, turns: 1, check: withReach(depotCheck) });
        if (isCoastal(s, tile)) {
          out.push({ kind: 'hafen', label: 'Hafen anlegen', cost: HAFEN, turns: 2, check: withReach(canAfford(n, HAFEN) ? ok() : fail(missingText(n, HAFEN))) });
        }
      }
      break;
    }
    case 'erschliesser': {
      if (t.province < 0 || s.provinces[t.province].owner !== -1) break;
      const allowed = concessionAllowed(s, nation, tile);
      const cost = concessionCost(s, tile);
      const r = !allowed.ok ? fail(allowed.msg) : canAfford(n, cost) ? ok() : fail(missingText(n, cost));
      out.push({ kind: 'konzession', label: 'Konzession erwerben', cost, turns: 2, check: withReach(r) });
      break;
    }
    case 'agrar':
    case 'forst':
    case 'bergbau': {
      if (!workable || isCapital) break;
      if (civ.type === 'agrar' && t.terrain === 'sumpf') {
        out.push({ kind: 'trockenlegen', label: 'Sumpf trockenlegen', cost: DRAIN_COST, turns: 2, check: withReach(drainCheck(s, nation, tile)) });
        break;
      }
      if (civ.type === 'bergbau' && t.oil && !t.well) {
        const r = !hasTech(n, 'oelbohrung') ? fail('Erfordert die Erfindung „Ölbohrung“.') : canAfford(n, WELL_COST) ? ok() : fail(missingText(n, WELL_COST));
        out.push({ kind: 'ausbau', label: 'Bohrturm errichten', cost: WELL_COST, turns: 2, check: withReach(r) });
        break;
      }
      const cat = tileCategory(s, tile);
      const wanted = civ.type === 'agrar' ? 'agrar' : civ.type === 'forst' ? 'forst' : 'bergbau';
      if (cat !== wanted) break;
      const check = developCheck(s, nation, tile);
      out.push({
        kind: 'ausbau',
        label: `Ausbauen auf Stufe ${t.level + 1}`,
        cost: t.level < 3 ? developCost(s, tile) : { goods: {}, money: 0 },
        turns: t.level === 0 ? 1 : 2,
        check: withReach(check),
      });
      break;
    }
    default:
      break;
  }
  return out;
}

export function jobLabel(kind: JobKind): string {
  return {
    erkunden: 'erkundet',
    ausbau: 'baut aus',
    trockenlegen: 'legt trocken',
    bahn: 'baut Bahn',
    depot: 'baut Depot',
    hafen: 'baut Hafen',
    konzession: 'verhandelt Konzession',
  }[kind];
}

function stepCost(s: GameState, civ: Civilian): Cost | null {
  const job = civ.job;
  if (!job) return null;
  const tile = job.kind === 'bahn' ? job.path![0] : job.target;
  switch (job.kind) {
    case 'erkunden':
      return SURVEY_COST;
    case 'bahn':
      return railCost(s, tile);
    case 'depot':
      return DEPOT;
    case 'hafen':
      return HAFEN;
    case 'trockenlegen':
      return DRAIN_COST;
    case 'konzession':
      return concessionCost(s, tile);
    case 'ausbau': {
      const t = s.tiles[tile];
      if (t.oil && !t.well) return WELL_COST;
      return developCost(s, tile);
    }
    default:
      return null;
  }
}

/** Erteilt einer Kolonne einen Auftrag. Kosten werden zu Arbeitsbeginn bezahlt. */
export function orderJob(s: GameState, nation: number, civId: number, tile: number, kind: JobKind): Result {
  const civ = findCivilian(s, civId);
  if (!civ || civ.owner !== nation) return fail('Diese Kolonne gehört nicht dir.');
  const option = jobOptions(s, civ, tile).find((o) => o.kind === kind);
  if (!option) return fail('Diese Arbeit ist hier nicht möglich.');
  if (!option.check.ok) return option.check;
  civ.job = {
    kind,
    target: tile,
    left: kind === 'bahn' ? railTurns(s, option.path![0]) : option.turns,
    path: option.path ? [...option.path] : undefined,
    paid: false,
  };
  civ.status = undefined;
  // Steht die Kolonne schon am Arbeitsort, wird gleich bezahlt
  tryStart(s, civ);
  const where = s.provinces[s.tiles[tile].province]?.name ?? '';
  return ok(`${CIVILIANS[civ.type].name}: ${option.label}${where ? ` in ${where}` : ''}.`);
}

export function cancelJob(s: GameState, nation: number, civId: number): void {
  const civ = findCivilian(s, civId);
  if (!civ || civ.owner !== nation) return;
  civ.job = null;
  civ.status = undefined;
}

function workTile(civ: Civilian): number {
  const job = civ.job!;
  return job.kind === 'bahn' ? job.path![0] : job.target;
}

function tryStart(s: GameState, civ: Civilian): void {
  const job = civ.job;
  if (!job || job.paid || civ.tile !== workTile(civ)) return;
  const n = s.nations[civ.owner];
  const cost = stepCost(s, civ);
  if (!cost) return;
  if (!canAfford(n, cost)) {
    civ.status = `wartet auf Material (${costText(cost)})`;
    return;
  }
  pay(n, cost);
  job.paid = true;
  civ.status = undefined;
}

function finishStep(s: GameState, civ: Civilian): void {
  const job = civ.job!;
  const tileIdx = workTile(civ);
  const t = s.tiles[tileIdx];
  const n = s.nations[civ.owner];
  const prov = s.provinces[t.province];
  switch (job.kind) {
    case 'erkunden': {
      t.surveyed = true;
      const found = revealDeposit(s, tileIdx);
      if (civ.owner >= 0) {
        addLog(
          s,
          'econ',
          found ? `${n.name}: Landvermesser finden ${found} in ${prov.name}!` : `${n.name}: In ${prov.name} wurden keine Bodenschätze gefunden.`,
          found ? [civ.owner] : [],
        );
      }
      civ.job = null;
      break;
    }
    case 'ausbau':
      if (t.oil && !t.well) t.well = true;
      else t.level = Math.min(3, t.level + 1);
      civ.job = null;
      break;
    case 'trockenlegen':
      t.terrain = 'acker';
      t.level = 0;
      civ.job = null;
      break;
    case 'depot':
      t.structure = 'depot';
      civ.job = null;
      break;
    case 'konzession': {
      if (prov.owner === -1 && t.concession === undefined) {
        t.concession = civ.owner;
        if (!prov.influence || prov.influence.length !== s.nations.length) prov.influence = s.nations.map((_, i) => prov.influence?.[i] ?? 0);
        prov.influence[civ.owner] = Math.min(100, prov.influence[civ.owner] + 3);
        addLog(s, 'econ', `${n.name} erwirbt eine Konzession in ${prov.name}.`, [civ.owner]);
      }
      civ.job = null;
      break;
    }
    case 'hafen':
      t.structure = 'hafen';
      addLog(s, 'econ', `${n.name} eröffnet einen Hafen in ${prov.name}.`, [civ.owner]);
      civ.job = null;
      break;
    case 'bahn': {
      t.rail = true;
      job.path!.shift();
      if (job.path!.length === 0) {
        civ.job = null;
      } else {
        job.left = railTurns(s, job.path![0]);
        job.paid = false;
      }
      break;
    }
  }
}

/** Deckt den Bodenschatz eines Feldes auf. Liefert eine Beschreibung oder null. */
export function revealDeposit(s: GameState, tile: number): string | null {
  const t = s.tiles[tile];
  t.surveyed = true;
  const d = t.deposit;
  if (!d) return null;
  t.deposit = undefined;
  if (d === 'gold') {
    t.gold = true;
    return 'Gold';
  }
  if (d === 'oel') {
    t.oil = true;
    return 'Erdöl';
  }
  if (d === 'edelstein') {
    t.gems = true;
    return 'Edelsteine';
  }
  t.rich = true;
  return 'eine reiche Ader';
}

/** Rundenende: Kolonnen bewegen sich und arbeiten. */
export function processCivilians(s: GameState): void {
  s.civilians = s.civilians.filter((c) => s.nations[c.owner]?.alive);
  for (const civ of s.civilians) {
    const n = s.nations[civ.owner];
    // In fremdes Gebiet geraten (z. B. nach einer Eroberung): zurück in die Hauptstadt
    if (!canEnter(s, civ.owner, civ.tile)) {
      civ.tile = n.capitalTile;
      civ.job = null;
      civ.status = 'nach Gebietsverlust heimgekehrt';
      continue;
    }
    const job = civ.job;
    if (!job) continue;
    const target = workTile(civ);
    // Ziel noch gültig? (Konzessionen liegen in Kleinstaaten)
    const tt = s.tiles[target];
    const minorTarget = s.provinces[tt.province]?.owner === -1;
    const valid =
      job.kind === 'konzession'
        ? minorTarget && tt.concession === undefined && s.nations[civ.owner].minorLegations.includes(tt.province)
        : tileOwner(s, target) === civ.owner || (minorTarget && tt.concession === civ.owner);
    if (!valid) {
      civ.job = null;
      civ.status = job.kind === 'konzession' ? 'Auftrag abgebrochen: Konzession nicht mehr möglich' : 'Auftrag abgebrochen: Feld gehört nicht mehr zum Reich';
      continue;
    }
    if (civ.tile !== target) {
      const path = civPath(s, civ.owner, civ.tile, target);
      if (!path) {
        civ.job = null;
        civ.status = 'Auftrag abgebrochen: Ziel unerreichbar';
        continue;
      }
      const steps = Math.min(CIV_MOVE, path.length);
      civ.tile = path[steps - 1];
      if (civ.tile !== target) {
        civ.status = 'unterwegs';
        continue;
      }
    }
    tryStart(s, civ);
    if (!job.paid) continue;
    job.left--;
    if (job.left <= 0) {
      finishStep(s, civ);
      civ.status = civ.job ? undefined : 'bereit';
    } else {
      civ.status = undefined;
    }
  }
}

export function newCivilian(s: GameState, owner: number, type: CivType, tile: number): Civilian {
  const civ: Civilian = { id: s.nextId++, owner, type, tile, job: null };
  s.civilians.push(civ);
  return civ;
}

export function civilianCost(type: CivType): Cost {
  return { goods: CIVILIANS[type].cost, money: CIVILIANS[type].money };
}

export function recruitCivilianCheck(s: GameState, nation: number, type: CivType): Result {
  const n = s.nations[nation];
  if (tileOwner(s, n.capitalTile) !== nation) return fail('Die Hauptstadt ist verloren.');
  if (n.workers < 1) return fail('Es wird ein ungelernter Arbeiter benötigt.');
  const c = civilianCost(type);
  if (!canAfford(n, c)) return fail(missingText(n, c));
  return ok();
}

export function recruitCivilian(s: GameState, nation: number, type: CivType): Result {
  const check = recruitCivilianCheck(s, nation, type);
  if (!check.ok) return check;
  const n = s.nations[nation];
  pay(n, civilianCost(type));
  n.workers--;
  newCivilian(s, nation, type, n.capitalTile);
  return ok(`${CIVILIANS[type].name} in ${n.capitalName} aufgestellt.`);
}
