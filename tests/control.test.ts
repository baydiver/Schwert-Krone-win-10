import { setTransportPlan, togglePreferred } from '../src/engine/actions';
import { allocateTransport, emptyReport, rawProduction, runTrade, TRANSPORT_PRIORITY, zeroFlows } from '../src/engine/economy';
import { GOOD_IDS } from '../src/engine/data';
import { newGame } from '../src/engine/game';
import { Rng } from '../src/engine/rng';

describe('Transportplan', () => {
  it('Vorrang-Güter kommen zuerst, Höchstmengen begrenzen', () => {
    const raw = { holz: 10, kohle: 10, erz: 10 };
    const even = allocateTransport(raw, 12);
    expect(even).toEqual({ holz: 4, kohle: 4, erz: 4 });
    const prio = allocateTransport(raw, 12, { erz: TRANSPORT_PRIORITY });
    expect(prio.erz).toBe(10);
    expect((prio.holz ?? 0) + (prio.kohle ?? 0)).toBe(2);
    const capped = allocateTransport(raw, 30, { holz: 2 });
    expect(capped.holz).toBe(2);
    expect(capped.kohle).toBe(10);
    expect(allocateTransport(raw, 30, { holz: 0 }).holz).toBeUndefined();
  });

  it('der Plan einer Nation wirkt auf die Lieferung', () => {
    const s = newGame({ seed: 11, size: 'mittel', nations: 4, playerNation: 0, difficulty: 1, maxTurns: 100 });
    const before = rawProduction(s, 0);
    const g = (Object.keys(before.delivered) as Array<keyof typeof before.delivered>).find((x) => (before.delivered[x] ?? 0) > 0)!;
    setTransportPlan(s, 0, g, 0);
    expect(rawProduction(s, 0).delivered[g] ?? 0).toBe(0);
    setTransportPlan(s, 0, g, undefined);
    expect(rawProduction(s, 0).delivered[g]).toBe(before.delivered[g]);
  });
});

describe('Bevorzugte Handelspartner', () => {
  it('der Käufer kauft zuerst beim bevorzugten Partner', () => {
    const s = newGame({ seed: 11, size: 'mittel', nations: 4, playerNation: 0, difficulty: 1, maxTurns: 100 });
    for (const n of s.nations) {
      n.sell = {};
      n.buy = {};
      n.minorLegations = [];
      for (const g of GOOD_IDS) n.stock[g] = 20;
      n.treasury = 10000;
    }
    s.nations[1].sell = { stahl: 5 };
    s.nations[2].sell = { stahl: 5 };
    s.nations[0].buy = { stahl: 5 };
    expect(togglePreferred(s, 0, 2).ok).toBe(true);
    for (const n of s.nations) n.report = emptyReport();
    runTrade(s, new Rng(7), zeroFlows());
    expect(s.nations[0].report!.partners[2]).toBe(5);
    expect(s.nations[0].report!.partners[1] ?? 0).toBe(0);
  });
});
