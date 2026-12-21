import { DIFFICULTY_NAMES, MAP_SIZES, NATION_TEMPLATES, TERRAINS } from '../engine/data';
import { newGame } from '../engine/game';
import { SCENARIO_IDS, SCENARIOS } from '../engine/scenario';
import { generateWorld } from '../engine/mapgen';
import { hashSeed } from '../engine/rng';
import type { GameSettings, GameState, ScenarioId } from '../engine/types';
import { h, clear } from './dom';
import { showHelp } from './menu';
import { toast } from './modal';
import { getSetting, importFromFile, loadSlot, setSetting, slotLabel, slotMeta, SLOTS, storageAvailable } from './storage';

export interface StartCallbacks {
  onStart(s: GameState): void;
}

function randomSeed(): number {
  return Math.floor(Math.random() * 1_000_000);
}

export function renderStartScreen(root: HTMLElement, cb: StartCallbacks): void {
  clear(root);
  const saved = getSetting<Partial<GameSettings>>('lastSettings', {});
  const settings: GameSettings = {
    seed: randomSeed(),
    size: saved.size ?? 'mittel',
    nations: saved.nations ?? 5,
    playerNation: saved.playerNation ?? 0,
    difficulty: saved.difficulty ?? 1,
    maxTurns: saved.maxTurns ?? 100,
    congress: saved.congress ?? true,
    market: saved.market ?? 'begrenzt',
    scenario: saved.scenario ?? 'aufbruch',
  };

  const preview = h('canvas', { class: 'preview', width: 460, height: 320 }) as HTMLCanvasElement;
  const scenarioNote = h('p', { class: 'muted small scenario-note' }, SCENARIOS[settings.scenario ?? 'aufbruch'].description);
  const form = h('div', { class: 'start-form' });
  const nationGrid = h('div', { class: 'nation-grid' });
  const seedInput = h('input', { type: 'text', class: 'input', value: String(settings.seed), 'aria-label': 'Startwert' }) as HTMLInputElement;

  const drawPreview = () => {
    let world: GameState;
    try {
      world = generateWorld(settings);
    } catch {
      return;
    }
    const ctx = preview.getContext('2d')!;
    const cw = preview.width;
    const ch = preview.height;
    ctx.fillStyle = '#4b7c9f';
    ctx.fillRect(0, 0, cw, ch);
    const cellW = cw / (world.width + 0.5);
    const cellH = ch / world.height;
    for (let i = 0; i < world.tiles.length; i++) {
      const t = world.tiles[i];
      const col = i % world.width;
      const row = Math.floor(i / world.width);
      const x = (col + (row & 1 ? 0.5 : 0)) * cellW;
      const y = row * cellH;
      if (t.terrain === 'wasser') continue;
      ctx.fillStyle = TERRAINS[t.terrain].color;
      ctx.fillRect(x, y, cellW + 0.6, cellH + 0.6);
      const owner = world.provinces[t.province].owner;
      if (owner >= 0) {
        ctx.fillStyle = world.nations[owner].color + (owner === settings.playerNation ? 'b0' : '70');
        ctx.fillRect(x, y, cellW + 0.6, cellH + 0.6);
      }
    }
    for (const n of world.nations) {
      const col = n.capitalTile % world.width;
      const row = Math.floor(n.capitalTile / world.width);
      const x = (col + (row & 1 ? 0.5 : 0) + 0.5) * cellW;
      const y = (row + 0.5) * cellH;
      ctx.beginPath();
      ctx.arc(x, y, n.id === settings.playerNation ? 6 : 4, 0, Math.PI * 2);
      ctx.fillStyle = '#f6eed8';
      ctx.fill();
      ctx.lineWidth = 2;
      ctx.strokeStyle = n.color;
      ctx.stroke();
      if (n.id === settings.playerNation) {
        ctx.font = 'bold 13px Georgia, serif';
        ctx.fillStyle = '#1e160e';
        ctx.strokeStyle = 'rgba(246,238,216,0.9)';
        ctx.lineWidth = 3;
        ctx.textAlign = 'center';
        ctx.strokeText(n.capitalName, x, y - 10);
        ctx.fillText(n.capitalName, x, y - 10);
      }
    }
  };

  const renderNations = () => {
    clear(nationGrid);
    if (settings.playerNation >= settings.nations) settings.playerNation = 0;
    NATION_TEMPLATES.slice(0, settings.nations).forEach((tpl, idx) => {
      nationGrid.append(
        h(
          'button',
          {
            class: `nation-pick ${settings.playerNation === idx ? 'active' : ''}`,
            onclick: () => {
              settings.playerNation = idx;
              renderNations();
              drawPreview();
            },
          },
          h('span', { class: 'flag big', style: `background:${tpl.color}` }),
          h('span', null, h('b', null, tpl.name), h('small', null, tpl.title)),
        ),
      );
    });
  };

  const choice = <T extends string | number>(label: string, options: Array<[T, string]>, get: () => T, set: (v: T) => void) => {
    const wrap = h('div', { class: 'choice' }, h('label', null, label));
    const seg = h('div', { class: 'seg' });
    const draw = () => {
      clear(seg);
      for (const [v, text] of options) {
        seg.append(
          h(
            'button',
            {
              class: `btn small ${get() === v ? 'active' : ''}`,
              onclick: () => {
                set(v);
                draw();
              },
            },
            text,
          ),
        );
      }
    };
    draw();
    wrap.append(seg);
    return wrap;
  };

  form.append(
    h('h3', null, 'Wähle dein Reich'),
    nationGrid,
    choice(
      'Großmächte',
      [3, 4, 5, 6, 7].map((v) => [v, String(v)] as [number, string]),
      () => settings.nations,
      (v) => {
        settings.nations = v;
        renderNations();
        drawPreview();
      },
    ),
    choice(
      'Karte',
      (Object.keys(MAP_SIZES) as Array<keyof typeof MAP_SIZES>).map((k) => [k, k === 'klein' ? 'Klein' : k === 'mittel' ? 'Mittel' : 'Groß'] as [GameSettings['size'], string]),
      () => settings.size,
      (v) => {
        settings.size = v;
        drawPreview();
      },
    ),
    choice(
      'Schwierigkeit',
      DIFFICULTY_NAMES.map((d, i) => [i, d] as [number, string]),
      () => settings.difficulty,
      (v) => (settings.difficulty = v as 0 | 1 | 2),
    ),
    choice(
      'Spieldauer',
      [
        [60, 'Kurz (bis 1880)'],
        [100, 'Normal (bis 1900)'],
        [140, 'Lang (bis 1920)'],
      ] as Array<[number, string]>,
      () => settings.maxTurns,
      (v) => (settings.maxTurns = v),
    ),
    choice(
      'Szenario',
      SCENARIO_IDS.map((id) => [id, SCENARIOS[id].name] as [ScenarioId, string]),
      () => settings.scenario ?? 'aufbruch',
      (v) => {
        settings.scenario = v;
        scenarioNote.textContent = SCENARIOS[v].description + (SCENARIOS[v].startTurn ? ' Die Welt wird beim Start einige Sekunden lang vorentwickelt.' : '');
      },
    ),
    scenarioNote,
    choice(
      'Kongress der Nationen',
      [
        [1, 'Mit Abstimmungssieg'],
        [0, 'Ohne'],
      ] as Array<[number, string]>,
      () => (settings.congress === false ? 0 : 1),
      (v) => (settings.congress = v === 1),
    ),
    choice(
      'Weltmarkt',
      [
        ['begrenzt', 'Begrenzt (Partner sind wichtig)'],
        ['frei', 'Frei'],
      ] as Array<['begrenzt' | 'frei', string]>,
      () => settings.market ?? 'begrenzt',
      (v) => (settings.market = v),
    ),
    h(
      'div',
      { class: 'choice' },
      h('label', null, 'Startwert der Karte'),
      h(
        'div',
        { class: 'seed-row' },
        seedInput,
        h(
          'button',
          {
            class: 'btn small',
            title: 'Neue Zufallskarte',
            onclick: () => {
              settings.seed = randomSeed();
              seedInput.value = String(settings.seed);
              drawPreview();
            },
          },
          'Neue Karte',
        ),
      ),
    ),
  );
  seedInput.addEventListener('change', () => {
    const v = seedInput.value.trim();
    settings.seed = /^-?\d+$/.test(v) ? Number(v) : hashSeed(v);
    drawPreview();
  });

  const start = () => {
    setSetting('lastSettings', { ...settings, seed: undefined });
    document.body.classList.add('busy');
    // Kurz warten, damit die Ladeanzeige erscheint (spätere Szenarien entwickeln die Welt vor)
    setTimeout(() => {
      try {
        const s = newGame({ ...settings });
        cb.onStart(s);
      } finally {
        document.body.classList.remove('busy');
      }
    }, 30);
  };

  const continueBtn = (() => {
    const meta = slotMeta('auto');
    if (!meta) return null;
    return h(
      'button',
      {
        class: 'btn big',
        onclick: () => {
          try {
            const s = loadSlot('auto');
            if (s) cb.onStart(s);
          } catch (e) {
            toast(e instanceof Error ? e.message : 'Laden fehlgeschlagen.', 'error');
          }
        },
      },
      h('span', null, 'Fortsetzen'),
      h('small', null, `${meta.nation} · ${meta.season}`),
    );
  })();

  const loadList = h('div', { class: 'load-list' });
  for (const slot of SLOTS) {
    if (slot === 'auto') continue;
    const meta = slotMeta(slot);
    if (!meta) continue;
    loadList.append(
      h(
        'button',
        {
          class: 'btn small',
          onclick: () => {
            try {
              const s = loadSlot(slot);
              if (s) cb.onStart(s);
            } catch (e) {
              toast(e instanceof Error ? e.message : 'Laden fehlgeschlagen.', 'error');
            }
          },
        },
        `${slotLabel(slot)}: ${meta.nation}, ${meta.season}`,
      ),
    );
  }

  const panel = h(
    'div',
    { class: 'start-panel' },
    h(
      'div',
      { class: 'start-title' },
      h('h1', null, 'Dampf ', h('span', { class: 'amp' }, '&'), ' Krone'),
      h('p', null, 'Ein Strategiespiel über Kohle, Kapital und Kanonen im Zeitalter der Industrialisierung'),
    ),
    h(
      'div',
      { class: 'start-body' },
      form,
      h(
        'div',
        { class: 'start-side' },
        preview,
        h('p', { class: 'muted small' }, 'Vorschau der Karte – dein Reich ist kräftig hervorgehoben.'),
        h(
          'div',
          { class: 'start-buttons' },
          h('button', { class: 'btn primary big', onclick: start }, 'Neues Spiel beginnen'),
          continueBtn,
          loadList.children.length ? loadList : null,
          h(
            'div',
            { class: 'actions two' },
            h(
              'button',
              {
                class: 'btn',
                onclick: () =>
                  importFromFile()
                    .then((s) => cb.onStart(s))
                    .catch((e: Error) => toast(e.message, 'error')),
              },
              'Spielstand importieren',
            ),
            h('button', { class: 'btn', onclick: () => showHelp() }, 'Spielanleitung'),
          ),
        ),
      ),
    ),
    storageAvailable()
      ? null
      : h('p', { class: 'note warn' }, 'In dieser Umgebung können Spielstände nicht im Browser gespeichert werden. Nutze im Menü „Als Datei exportieren“, sofern verfügbar.'),
    h('footer', { class: 'start-footer muted small' }, 'Eigenständiges Spiel · läuft im Browser und als Windows-10/11-Anwendung'),
  );
  root.append(panel);
  renderNations();
  drawPreview();
}
