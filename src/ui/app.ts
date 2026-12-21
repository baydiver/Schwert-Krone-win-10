import { costText } from '../engine/actions';
import { civiliansOf, jobOptions, orderJob, railPlan } from '../engine/civilians';
import { CIVILIANS, FISH_YIELD, GOODS, seasonName, unitCount } from '../engine/data';
import { hexDistance } from '../engine/hex';
import type { Result } from '../engine/diplomacy';
import { setCourse, setLanding } from '../engine/naval';
import { beginTurn, completeTurn, type TurnProgress } from '../engine/turn';
import { ranking } from '../engine/score';
import type { GameState, Units } from '../engine/types';
import { tileOwner, tileTerrainName, tileYield, nationName, railNetwork } from '../engine/world';
import { fmt, h, signed, clear, raw } from './dom';
import { miscIcon } from './icons';
import { closeAllModals, toast } from './modal';
import { MapRenderer, type MapMode } from './renderer';
import { getSetting, saveToSlot, setSetting } from './storage';
import { renderSelection } from './panels/selection';
import { renderIndustry } from './panels/industry';
import { renderTrade } from './panels/trade';
import { renderMilitary } from './panels/military';
import { renderDiplomacy } from './panels/diplomacy';
import { renderResearch } from './panels/research';
import { renderChronicle } from './panels/chronicle';
import { renderOverview } from './panels/overview';
import { showMenu, showHelp } from './menu';
import { showTurnReport, showGameOver } from './report';
import { runBattles } from './battleflow';
import { audio } from './audio';

export type TabId = 'auswahl' | 'industrie' | 'handel' | 'militaer' | 'diplomatie' | 'forschung' | 'chronik' | 'uebersicht';

export const TABS: Array<{ id: TabId; label: string; icon: Parameters<typeof miscIcon>[0]; key: string }> = [
  { id: 'auswahl', label: 'Karte', icon: 'scroll', key: '1' },
  { id: 'industrie', label: 'Industrie', icon: 'factory', key: '2' },
  { id: 'handel', label: 'Handel', icon: 'coin', key: '3' },
  { id: 'militaer', label: 'Militär', icon: 'swords', key: '4' },
  { id: 'diplomatie', label: 'Diplomatie', icon: 'handshake', key: '5' },
  { id: 'forschung', label: 'Erfindungen', icon: 'flask', key: '6' },
  { id: 'chronik', label: 'Chronik', icon: 'scroll', key: '7' },
  { id: 'uebersicht', label: 'Übersicht', icon: 'crown', key: '8' },
];

export interface OrderDraft {
  from: number;
  to: number;
  units: Units;
}

export class App {
  state: GameState | null = null;
  renderer: MapRenderer;
  tab: TabId = 'auswahl';
  selectedTile = -1;
  orderDraft: OrderDraft | null = null;
  logOnlyMine = true;
  onQuitToMenu: () => void = () => {};
  private topbar: HTMLElement;
  private tabNav: HTMLElement;
  private body: HTMLElement;
  private tooltip: HTMLElement;
  private banner: HTMLElement;
  private tools: HTMLElement;
  private scrollMemory = new Map<TabId, number>();

  constructor(private root: HTMLElement) {
    const canvas = h('canvas', { id: 'map' });
    this.tools = h('div', { class: 'map-tools' });
    this.banner = h('div', { class: 'map-banner hidden' });
    this.topbar = h('header', { id: 'topbar' });
    this.tabNav = h('nav', { class: 'tabs' });
    this.body = h('div', { class: 'tab-body' });
    this.tooltip = h('div', { id: 'tooltip', class: 'hidden' });
    const minimap = h('canvas', { class: 'minimap', title: 'Übersichtskarte – klicken oder ziehen, um dorthin zu springen' }) as HTMLCanvasElement;
    const mapWrap = h('main', { id: 'map-wrap' }, canvas, this.tools, this.banner, minimap);
    const sidebar = h('aside', { id: 'sidebar' }, this.tabNav, this.body);
    root.append(this.topbar, mapWrap, sidebar, this.tooltip);
    this.renderer = new MapRenderer(canvas, () => this.state, {
      onTileClick: (tile) => this.onTileClick(tile),
      onTileHover: (tile, ev) => this.onTileHover(tile, ev),
      onRightClick: () => this.cancelModes(),
    });
    this.renderer.mode = getSetting<MapMode>('mapMode', 'gelaende');
    this.renderer.showLabels = getSetting('labels', true);
    this.renderer.grid = getSetting('grid', true);
    this.renderer.attachMinimap(minimap);
    const reduceMotion = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;
    this.renderer.animations = getSetting('animations', !reduceMotion);
    this.renderer.railPreviewOk = (tile) => {
      const st = this.state;
      if (!st || st.tiles[tile].rail) return false;
      const plan = railPlan(st, st.player, tile);
      return !!plan && plan.length > 0;
    };
    this.bindKeys();
  }

  get player() {
    return this.state!.nations[this.state!.player];
  }

  start(s: GameState): void {
    closeAllModals();
    this.state = s;
    this.selectedTile = -1;
    this.orderDraft = null;
    this.renderer.selectedTile = -1;
    this.renderer.railMode = false;
    this.renderer.fleetMode = null;
    this.tab = 'auswahl';
    this.root.classList.remove('hidden');
    this.renderer.resize();
    this.renderer.zoom = 1;
    this.renderer.centerOn(this.player.capitalTile);
    this.refresh(true);
    audio.playMusic('map');
    if (s.gameOver) showGameOver(this);
  }

  /** Oberfläche neu aufbauen. `mapFull` erneuert auch die Kartenebene. */
  refresh(mapFull = false): void {
    if (!this.state) return;
    this.renderTopbar();
    this.renderTools();
    this.renderTabs();
    this.renderBody();
    this.renderer.invalidate(mapFull);
  }

  /** Ergebnis einer Aktion anzeigen und die Oberfläche aktualisieren. */
  act(r: Result, mapFull = true): void {
    audio.play(r.ok ? 'build' : 'error');
    toast(r.msg, r.ok ? 'ok' : 'error');
    if (r.ok) this.refresh(mapFull);
  }

  setTab(tab: TabId): void {
    if (tab !== this.tab) audio.play('click');
    this.scrollMemory.set(this.tab, this.body.scrollTop);
    this.tab = tab;
    this.renderTabs();
    this.renderBody();
    this.body.scrollTop = this.scrollMemory.get(tab) ?? 0;
  }

  select(tile: number, center = false): void {
    if (!this.state) return;
    const prevProv = this.selectedTile >= 0 ? this.state.tiles[this.selectedTile].province : -1;
    this.selectedTile = tile;
    this.renderer.selectedTile = tile;
    const prov = tile >= 0 ? this.state.tiles[tile].province : -1;
    if (prov !== prevProv) this.orderDraft = null;
    if (center && tile >= 0) this.renderer.centerOn(tile);
    this.scrollMemory.set(this.tab, this.body.scrollTop);
    this.tab = 'auswahl';
    this.refresh(false);
  }

  selectProvince(province: number): void {
    if (!this.state) return;
    this.select(this.state.provinces[province].center, true);
  }

  setRailMode(on: boolean): void {
    this.renderer.railMode = on;
    if (on) this.orderDraft = null;
    this.refresh(false);
  }

  /** Kursmodus: das nächste angeklickte Seegebiet wird Ziel der Flotte. */
  startFleetCourse(fleetId: number): void {
    this.renderer.fleetMode = this.renderer.fleetMode === fleetId ? null : fleetId;
    if (this.renderer.fleetMode !== null) this.renderer.railMode = false;
    this.refresh(false);
  }

  /** Springt zur nächsten eigenen Flotte (Taste F). */
  nextFleet(): void {
    const s = this.state!;
    const mine = s.fleets.filter((f) => f.owner === s.player);
    if (!mine.length) {
      toast('Du hast keine Flotte.', 'info');
      return;
    }
    const curZone = this.selectedTile >= 0 ? s.tiles[this.selectedTile].sea : undefined;
    const k = mine.findIndex((f) => f.zone === curZone);
    const next = mine[(k + 1) % mine.length];
    this.select(s.seaZones[next.zone].center, true);
  }

  cancelModes(): void {
    if (this.renderer.fleetMode !== null) {
      this.renderer.fleetMode = null;
      this.refresh(false);
      return;
    }
    if (this.renderer.railMode) {
      this.setRailMode(false);
      return;
    }
    if (this.selectedTile >= 0) this.select(-1);
  }

  private onTileClick(tile: number): void {
    const s = this.state;
    if (!s) return;
    if (this.renderer.railMode) {
      const r = this.orderRailTo(tile);
      toast(r.msg, r.ok ? 'ok' : 'error');
      if (r.ok) this.refresh(true);
      return;
    }
    if (this.renderer.fleetMode !== null) {
      const fleetId = this.renderer.fleetMode;
      const zone = s.tiles[tile].sea;
      let r: Result;
      if (zone !== undefined) r = setCourse(s, s.player, fleetId, zone);
      else if (s.tiles[tile].province >= 0) r = setLanding(s, s.player, fleetId, s.tiles[tile].province);
      else r = { ok: false, msg: 'Dort kann keine Flotte hinfahren.' };
      toast(r.msg, r.ok ? 'ok' : 'error');
      if (r.ok) this.renderer.fleetMode = null;
      this.refresh(false);
      return;
    }
    this.select(tile);
  }

  /** Bahnbau-Modus: die passendste Pionierkolonne baut eine Strecke bis zum Feld. */
  orderRailTo(tile: number): Result {
    const s = this.state!;
    const me = s.player;
    const pioneers = civiliansOf(s, me)
      .filter((c) => c.type === 'pioniere')
      .sort((a, b) => (a.job ? 1 : 0) - (b.job ? 1 : 0) || hexDistance(s.width, a.tile, tile) - hexDistance(s.width, b.tile, tile));
    if (pioneers.length === 0) return { ok: false, msg: 'Du hast keine Pionierkolonne. Stelle eine in der Industrieansicht auf.' };
    const idle = pioneers.filter((c) => !c.job);
    if (idle.length === 0) return { ok: false, msg: 'Alle Pionierkolonnen sind beschäftigt.' };
    const opt = jobOptions(s, idle[0], tile).find((o) => o.kind === 'bahn');
    if (!opt) return { ok: false, msg: tileOwner(s, tile) === me ? 'Hier liegt bereits eine Strecke.' : 'Bahnen können nur im eigenen Reich gebaut werden.' };
    if (!opt.check.ok) return opt.check;
    return orderJob(s, me, idle[0].id, tile, 'bahn');
  }

  /** Springt zur nächsten untätigen Kolonne (Taste N). */
  nextIdleCivilian(): void {
    const s = this.state!;
    const idle = civiliansOf(s, s.player).filter((c) => !c.job);
    if (idle.length === 0) {
      toast('Alle Kolonnen sind beschäftigt.', 'info');
      return;
    }
    const cur = idle.findIndex((c) => c.tile === this.selectedTile);
    const next = idle[(cur + 1) % idle.length];
    this.select(next.tile, true);
  }

  private onTileHover(tile: number, ev: PointerEvent | null): void {
    const s = this.state;
    const tip = this.tooltip;
    if (!s || tile < 0 || !ev) {
      tip.classList.add('hidden');
      return;
    }
    const t = s.tiles[tile];
    clear(tip);
    if (t.terrain === 'wasser') {
      const z = t.sea !== undefined ? s.seaZones[t.sea] : null;
      tip.appendChild(h('b', null, z ? z.name : 'Binnensee'));
      if (t.fish) tip.appendChild(h('div', null, `Fischgründe · ${FISH_YIELD} Fisch je Runde für einen angrenzenden Hafen`));
      if (z) {
        const owners = [...new Set(s.fleets.filter((f) => f.zone === z.id).map((f) => f.owner))];
        for (const o of owners) {
          const war = s.fleets.filter((f) => f.zone === z.id && f.owner === o).reduce((a, f) => a + f.ships.kriegsschiff, 0);
          const tr = s.fleets.filter((f) => f.zone === z.id && f.owner === o).reduce((a, f) => a + f.ships.transporter, 0);
          tip.appendChild(h('div', { class: 'muted' }, `${s.nations[o].name}: ${war} Kriegsschiffe${tr ? `, ${tr} Transporter` : ''}`));
        }
        if (this.renderer.fleetMode !== null) tip.appendChild(h('div', { class: 'ok' }, 'Klicken: Kurs hierher setzen'));
      }
    } else {
      const p = s.provinces[t.province];
      const owner = tileOwner(s, tile);
      tip.appendChild(h('b', null, p.name));
      tip.appendChild(h('span', { class: 'muted' }, ` · ${nationName(s, owner)}`));
      const y = tileYield(s, tile);
      const isCap = owner >= 0 && s.nations[owner].capitalTile === tile;
      let line = tileTerrainName(s, tile);
      if (isCap) line = `${s.nations[owner].capitalName} (Hauptstadt)`;
      else if (y) line += ` · ${y.good === 'gold' ? 'Gold' : GOODS[y.good].name} ${y.amount}/Runde`;
      if (t.level > 0) line += ` · Stufe ${t.level}`;
      if (t.rail) line += ' · Bahn';
      tip.appendChild(h('div', null, line));
      const units = unitCount(p.garrison);
      if (units > 0) tip.appendChild(h('div', { class: 'muted' }, `Truppen: ${units}${p.fort ? ` · Festung ${p.fort}` : ''}`));
      if (t.structure) tip.appendChild(h('div', null, t.structure === 'depot' ? 'Depot' : 'Hafen'));
      const civs = s.civilians.filter((c) => c.tile === tile);
      if (civs.length) tip.appendChild(h('div', { class: 'muted' }, `Kolonnen: ${civs.map((c) => CIVILIANS[c.type].short).join(', ')}`));
      if (this.renderer.railMode && owner === s.player && !t.rail) {
        const pioneer = civiliansOf(s, s.player).find((c) => c.type === 'pioniere');
        const opt = pioneer ? jobOptions(s, pioneer, tile).find((o) => o.kind === 'bahn') : undefined;
        tip.appendChild(
          h(
            'div',
            { class: opt && opt.check.ok ? 'ok' : 'bad' },
            opt ? (opt.check.ok ? `${opt.label}: ${costText(opt.cost)}, ${opt.turns} Runde(n)` : opt.check.msg) : 'Keine Pionierkolonne verfügbar',
          ),
        );
      }
    }
    tip.classList.remove('hidden');
    const pad = 16;
    let x = ev.clientX + pad;
    let y = ev.clientY + pad;
    const rect = tip.getBoundingClientRect();
    if (x + rect.width > window.innerWidth - 8) x = ev.clientX - rect.width - pad;
    if (y + rect.height > window.innerHeight - 8) y = ev.clientY - rect.height - pad;
    tip.style.left = `${x}px`;
    tip.style.top = `${y}px`;
  }

  private turnRunning = false;

  doEndTurn(): void {
    const s = this.state;
    if (!s || s.gameOver || this.turnRunning) return;
    const fromTurn = s.turn;
    this.turnRunning = true;
    document.body.classList.add('busy');
    const fail = (e: unknown) => {
      this.turnRunning = false;
      document.body.classList.remove('busy');
      console.error(e);
      toast('Beim Rundenwechsel ist ein Fehler aufgetreten.', 'error');
    };
    // Kurz verzögern, damit der Ladezustand gezeichnet wird
    setTimeout(() => {
      let tp: TurnProgress | null;
      try {
        tp = beginTurn(s);
      } catch (e) {
        fail(e);
        return;
      }
      if (!tp) {
        this.turnRunning = false;
        document.body.classList.remove('busy');
        return;
      }
      const progress = tp;
      runBattles(s, progress, {
        animations: this.renderer.animations,
        onBattle: (a) => {
          document.body.classList.remove('busy');
          this.renderer.centerOn(s.provinces[a.to].center);
        },
        done: () => {
          document.body.classList.add('busy');
          this.renderer.fleetMode = null;
          setTimeout(() => {
            try {
              completeTurn(s, progress);
              try {
                saveToSlot('auto', s);
              } catch {
                toast('Automatisches Speichern fehlgeschlagen.', 'error');
              }
            } catch (e) {
              fail(e);
              return;
            } finally {
              document.body.classList.remove('busy');
              this.turnRunning = false;
            }
            this.renderer.invalidate(true);
            this.refresh(true);
            this.renderer.playBattleEffects();
            if (s.navalBattles.some((b) => b.attacker === s.player || b.defender === s.player)) audio.play('bell');
            else audio.play('turn');
            if (s.gameOver) audio.play(s.gameOver.playerWon ? 'victory' : 'defeat');
            if (s.gameOver) showGameOver(this);
            else if (getSetting('turnReport', true)) showTurnReport(this, fromTurn);
          }, 20);
        },
      });
    }, 30);
  }

  private bindKeys(): void {
    window.addEventListener('keydown', (e) => {
      if (!this.state || this.root.classList.contains('hidden')) return;
      if (document.querySelector('.modal-overlay') || document.body.classList.contains('in-battle')) return;
      const target = e.target as HTMLElement;
      const tag = target?.tagName;
      if (tag === 'INPUT' || tag === 'SELECT' || tag === 'TEXTAREA') return;
      const step = 60;
      switch (e.key) {
        case 'ArrowLeft':
        case 'a':
        case 'A':
          this.renderer.pan(-step, 0);
          break;
        case 'ArrowRight':
        case 'd':
        case 'D':
          this.renderer.pan(step, 0);
          break;
        case 'ArrowUp':
        case 'w':
        case 'W':
          this.renderer.pan(0, -step);
          break;
        case 'ArrowDown':
        case 's':
        case 'S':
          this.renderer.pan(0, step);
          break;
        case '+':
          this.zoomCenter(1.2);
          break;
        case '-':
          this.zoomCenter(1 / 1.2);
          break;
        case 'b':
        case 'B':
          this.setRailMode(!this.renderer.railMode);
          break;
        case 'n':
        case 'N':
          this.nextIdleCivilian();
          break;
        case 'f':
        case 'F':
          this.nextFleet();
          break;
        case 'h':
        case 'H':
          this.renderer.centerOn(this.player.capitalTile);
          break;
        case 'Escape':
          this.cancelModes();
          break;
        case 'Enter':
          if (tag === 'BUTTON') return;
          this.doEndTurn();
          break;
        case 'F1':
          e.preventDefault();
          showHelp();
          break;
        default: {
          const tab = TABS.find((t) => t.key === e.key);
          if (tab) this.setTab(tab.id);
          return;
        }
      }
      e.preventDefault();
    });
  }

  private zoomCenter(f: number): void {
    const c = this.renderer.canvas;
    this.renderer.zoomAt(f, c.clientWidth / 2, c.clientHeight / 2);
  }

  // ------------------------------------------------------------------

  private renderTopbar(): void {
    const s = this.state!;
    const n = this.player;
    const rank = ranking(s);
    const place = rank.findIndex((r) => r.id === n.id) + 1;
    const myPrestige = rank.find((r) => r.id === n.id)?.prestige ?? 0;
    const r = n.report;
    const delta = r ? r.taxes + r.goldIncome + r.tradeIncome - r.tradeCost - r.upkeep : 0;
    clear(this.topbar);
    this.topbar.append(
      h('div', { class: 'brand' }, raw(miscIcon('crown', 22), 'ico'), h('span', null, 'Dampf & Krone')),
      h('div', { class: 'nation-badge' }, h('span', { class: 'flag', style: `background:${n.color}` }), h('b', null, n.title)),
      h('div', { class: 'stat', title: 'Datum' }, h('b', null, seasonName(s.turn)), h('small', null, `Runde ${s.turn + 1} / ${s.settings.maxTurns}`)),
      h(
        'div',
        { class: 'stat', title: 'Staatskasse (Veränderung in der letzten Runde)' },
        raw(miscIcon('coin', 18), 'ico'),
        h('b', null, `${fmt(n.treasury)} Taler`),
        r ? h('small', { class: delta >= 0 ? 'pos' : 'neg' }, signed(delta)) : null,
      ),
      h('div', { class: 'stat', title: 'Prestige und Rang' }, raw(miscIcon('crown', 18), 'ico'), h('b', null, fmt(myPrestige)), h('small', null, `Platz ${place} von ${rank.filter((x) => s.nations[x.id].alive).length}`)),
      (() => {
        const civs = civiliansOf(s, n.id);
        const idle = civs.filter((c) => !c.job).length;
        return h(
          'div',
          { class: 'stat clickable', title: 'Kolonnen ohne Auftrag – klicken oder Taste N springt zur nächsten', onclick: () => this.nextIdleCivilian() },
          h('b', null, `${idle} frei / ${civs.length}`),
          h('small', null, 'Kolonnen'),
        );
      })(),
      h('div', { class: 'spacer' }),
      h('button', { class: 'btn', onclick: () => showHelp(), title: 'Spielanleitung (F1)' }, 'Hilfe'),
      h('button', { class: 'btn', onclick: () => showMenu(this), title: 'Speichern, Laden, Einstellungen' }, 'Menü'),
      h(
        'button',
        { class: 'btn primary end-turn', disabled: !!s.gameOver, onclick: () => this.doEndTurn(), title: 'Runde beenden (Enter)' },
        s.gameOver ? 'Spiel beendet' : 'Runde beenden ▸',
      ),
    );
  }

  private renderTools(): void {
    const r = this.renderer;
    clear(this.tools);
    const modeBtn = (mode: MapMode, label: string, title: string) =>
      h(
        'button',
        {
          class: `btn small ${r.mode === mode ? 'active' : ''}`,
          title,
          onclick: () => {
            r.mode = mode;
            setSetting('mapMode', mode);
            this.renderTools();
            r.invalidate(true);
          },
        },
        label,
      );
    this.tools.append(
      h(
        'div',
        { class: 'seg' },
        modeBtn('gelaende', 'Gelände', 'Geländeansicht'),
        modeBtn('politisch', 'Politisch', 'Reiche farbig hervorheben'),
        modeBtn('erschliessung', 'Erschließung', 'Zeigt, welche deiner Rohstofffelder ans Bahnnetz angebunden sind'),
      ),
      h(
        'button',
        {
          class: `btn small ${r.railMode ? 'active rail' : ''}`,
          title: 'Bahnbau-Modus (B)',
          onclick: () => this.setRailMode(!r.railMode),
        },
        raw(miscIcon('rail', 14), 'ico'),
        ' Bahnbau',
      ),
      h(
        'button',
        {
          class: `btn small ${r.showLabels ? 'active' : ''}`,
          title: 'Namen ein-/ausblenden',
          onclick: () => {
            r.showLabels = !r.showLabels;
            setSetting('labels', r.showLabels);
            this.renderTools();
            r.invalidate();
          },
        },
        'Namen',
      ),
      h(
        'button',
        {
          class: `btn small ${r.grid ? 'active' : ''}`,
          title: 'Sechseckraster oder geschwungene Grenzen',
          onclick: () => {
            r.grid = !r.grid;
            setSetting('grid', r.grid);
            this.renderTools();
          },
        },
        'Raster',
      ),
      h(
        'button',
        {
          class: `btn small ${r.animations ? 'active' : ''}`,
          title: 'Züge, Rauch, Wasser und Wolken animieren',
          onclick: () => {
            r.animations = !r.animations;
            setSetting('animations', r.animations);
            this.renderTools();
          },
        },
        'Animation',
      ),
      h('button', { class: 'btn small', title: 'Zur Hauptstadt (H)', onclick: () => r.centerOn(this.player.capitalTile) }, 'Hauptstadt'),
      h('button', { class: 'btn small', title: 'Hineinzoomen (+)', onclick: () => this.zoomCenter(1.25) }, '+'),
      h('button', { class: 'btn small', title: 'Herauszoomen (−)', onclick: () => this.zoomCenter(0.8) }, '−'),
    );
    if (r.fleetMode !== null) {
      const s = this.state!;
      const f = s.fleets.find((x) => x.id === r.fleetMode);
      this.banner.className = 'map-banner';
      clear(this.banner);
      this.banner.append(
        h('b', null, 'Kurs setzen: '),
        `Klicke auf ein Seegebiet als Ziel der Flotte${f ? ` aus der ${s.seaZones[f.zone].name}` : ''}${f && unitCount(f.cargo) ? ' – oder auf eine feindliche Küstenprovinz am Ziel für eine Landung' : ''}. Rechtsklick oder Esc bricht ab.`,
      );
    } else if (r.railMode) {
      const s = this.state!;
      const net = railNetwork(s, s.player);
      let count = 0;
      for (let i = 0; i < s.tiles.length; i++) if (net[i]) count++;
      this.banner.className = 'map-banner';
      clear(this.banner);
      this.banner.append(
        h('b', null, 'Bahnbau: '),
        `Klicke auf ein Feld deines Reiches: eine freie Pionierkolonne baut die Strecke vom Netz (${count} ${count === 1 ? 'Feld' : 'Felder'}) bis dorthin, ein Feld pro Runde. Für die Sammlung der Rohstoffe braucht es zusätzlich ein Depot. Rechtsklick oder Esc beendet.`,
      );
    } else {
      this.banner.className = 'map-banner hidden';
    }
  }

  private renderTabs(): void {
    const s = this.state!;
    clear(this.tabNav);
    const proposals = s.proposals.filter((p) => p.to === s.player).length;
    const wars = s.nations.filter((o) => o.alive && s.war[s.player][o.id]).length;
    for (const t of TABS) {
      let badge: HTMLElement | null = null;
      if (t.id === 'diplomatie' && proposals > 0) badge = h('span', { class: 'badge' }, String(proposals));
      if (t.id === 'militaer' && wars > 0) badge = h('span', { class: 'badge war' }, '!');
      this.tabNav.appendChild(
        h(
          'button',
          { class: `tab ${this.tab === t.id ? 'active' : ''}`, onclick: () => this.setTab(t.id), title: `${t.label} (${t.key})` },
          raw(miscIcon(t.icon, 18), 'ico'),
          h('span', null, t.label),
          badge,
        ),
      );
    }
  }

  private renderBody(): void {
    const scroll = this.body.scrollTop;
    clear(this.body);
    let content: HTMLElement;
    switch (this.tab) {
      case 'auswahl':
        content = renderSelection(this);
        break;
      case 'industrie':
        content = renderIndustry(this);
        break;
      case 'handel':
        content = renderTrade(this);
        break;
      case 'militaer':
        content = renderMilitary(this);
        break;
      case 'diplomatie':
        content = renderDiplomacy(this);
        break;
      case 'forschung':
        content = renderResearch(this);
        break;
      case 'chronik':
        content = renderChronicle(this);
        break;
      case 'uebersicht':
        content = renderOverview(this);
        break;
    }
    this.body.appendChild(content);
    this.body.scrollTop = scroll;
  }
}
