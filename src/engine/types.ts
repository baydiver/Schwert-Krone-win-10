export type GoodId =
  | 'obst'
  | 'baumwolle'
  | 'fisch'
  | 'edelsteine'
  | 'papier'
  | 'kleidung'
  | 'moebel'
  | 'brennstoff'
  | 'getreide'
  | 'vieh'
  | 'holz'
  | 'kohle'
  | 'erz'
  | 'wolle'
  | 'bauholz'
  | 'stahl'
  | 'tuch'
  | 'maschinen'
  | 'waren'
  | 'erdoel'
  | 'konserven'
  | 'ruestung';

export type TerrainId = 'wasser' | 'acker' | 'weide' | 'steppe' | 'wald' | 'huegel' | 'gebirge' | 'sumpf';

export type BuildingId =
  | 'kraftwerk'
  | 'saegewerk'
  | 'stahlwerk'
  | 'weberei'
  | 'spinnerei'
  | 'papiermuehle'
  | 'raffinerie'
  | 'konservenfabrik'
  | 'maschinenfabrik'
  | 'manufaktur'
  | 'kleiderfabrik'
  | 'moebelfabrik'
  | 'waffenfabrik';

export type CivType = 'vermesser' | 'pioniere' | 'agrar' | 'forst' | 'bergbau' | 'erschliesser';

export type JobKind = 'erkunden' | 'ausbau' | 'trockenlegen' | 'bahn' | 'depot' | 'hafen' | 'konzession';

export type Deposit = 'gold' | 'oel' | 'reich' | 'edelstein';

export type UnitType = 'inf' | 'kav' | 'art';

export type TreatyType = 'handel' | 'pakt' | 'buendnis';

export type Stock = Record<GoodId, number>;

export interface Units {
  inf: number;
  kav: number;
  art: number;
}

export interface Tile {
  terrain: TerrainId;
  /** Provinz-ID, -1 für Wasser */
  province: number;
  /** Ausbaustufe 0–3 */
  level: number;
  rail: boolean;
  gold: boolean;
  /** Relative Geländehöhe 0–1 (für Reliefdarstellung) */
  height?: number;
  /** Feld liegt an einem Fluss (fruchtbare Aue) */
  river?: boolean;
  /** Verborgener Bodenschatz, bis das Feld erkundet ist */
  deposit?: Deposit;
  surveyed?: boolean;
  /** Erkundetes Ölfeld; mit Bohrturm (well) liefert es Erdöl */
  oil?: boolean;
  well?: boolean;
  /** Reiche Ader: +1 Ertrag */
  rich?: boolean;
  /** Erkundete Edelsteine (statt des Grundrohstoffs) */
  gems?: boolean;
  /** Sonderkultur: Obstgärten auf Ackerland, Baumwolle in der Steppe */
  crop?: 'obst' | 'baumwolle';
  /** Fischgründe (Meeresfeld vor der Küste, über Häfen befischt) */
  fish?: boolean;
  /** Konzession einer Großmacht auf einem Feld in einem Kleinstaat */
  concession?: number;
  /** Sammelstelle des Verkehrsnetzes */
  structure?: 'depot' | 'hafen';
  /** Seegebiet eines Wasserfeldes (offenes Meer); fehlt bei Binnenseen */
  sea?: number;
}

export type ShipType = 'kriegsschiff' | 'transporter';

/** Ein Seegebiet: zusammenhängende Meeresfelder, in denen Flotten operieren. */
export interface SeaZone {
  id: number;
  name: string;
  tiles: number[];
  /** Feld für Name und Flottensymbol */
  center: number;
  neighbors: number[];
  /** Küstenprovinzen an diesem Seegebiet */
  coast: number[];
}

export interface Fleet {
  id: number;
  owner: number;
  zone: number;
  ships: Record<ShipType, number>;
  /** Eingeschiffte Truppen */
  cargo: Units;
  /** Zielgebiet (Kurs) */
  dest: number | null;
  /** Provinz, in der die Truppen am Rundenende landen sollen */
  landing: number | null;
}

export interface NavalReport {
  turn: number;
  zone: number;
  zoneName: string;
  attacker: number;
  defender: number;
  attackerBefore: Record<ShipType, number>;
  defenderBefore: Record<ShipType, number>;
  attackerLost: Record<ShipType, number>;
  defenderLost: Record<ShipType, number>;
  /** Mit Transportern versenkte Truppen */
  troopsLost: number;
}

export interface Job {
  kind: JobKind;
  /** Zielfeld der Arbeit (bei Bahnbau: Endpunkt der Strecke) */
  target: number;
  /** Verbleibende Runden für das aktuelle Feld */
  left: number;
  /** Bahnbau: noch zu bauende Felder (das erste ist in Arbeit) */
  path?: number[];
  /** Kosten des aktuellen Abschnitts bereits bezahlt */
  paid: boolean;
}

export interface Civilian {
  id: number;
  owner: number;
  type: CivType;
  tile: number;
  job: Job | null;
  /** Hinweis für die Anzeige, z. B. warum eine Arbeit ruht */
  status?: string;
}

export interface Province {
  id: number;
  name: string;
  /** Nations-ID oder -1 für einen unabhängigen Kleinstaat */
  owner: number;
  tiles: number[];
  /** Feld, auf dem Name und Truppen angezeigt werden */
  center: number;
  neighbors: number[];
  fort: number;
  garrison: Units;
  /** Einfluss der Großmächte in einem unabhängigen Kleinstaat (0–100), Index = Nation */
  influence?: number[];
}

export interface TurnReport {
  delivered: Partial<Stock>;
  lostTransport: number;
  rawTotal: number;
  unconnected: number;
  produced: Partial<Stock>;
  consumedInputs: Partial<Stock>;
  laborUsed: number;
  laborTotal: number;
  foodNeed: number;
  foodEaten: number;
  starving: number;
  rations: number;
  rationsMissing: number;
  seaDelivered: number;
  seaLost: number;
  tradeCapacity: number;
  tradeVolume: number;
  partners: Record<string, number>;
  /** Mit Kleinstaaten gehandelte Einheiten (Index = Provinz-ID) */
  minorPartners: Record<string, number>;
  sold: Partial<Stock>;
  bought: Partial<Stock>;
  tradeIncome: number;
  tradeCost: number;
  taxes: number;
  goldIncome: number;
  upkeep: number;
  disbanded: number;
  popGrowth: number;
}

export interface AiPersonality {
  aggression: number; // 0..1
  industry: number; // 0..1
  greed: number; // 0..1 Expansion in Kleinstaaten
}

export interface Nation {
  id: number;
  name: string;
  title: string;
  color: string;
  capitalName: string;
  capital: number; // Provinz-ID
  capitalTile: number;
  isPlayer: boolean;
  alive: boolean;
  treasury: number;
  stock: Stock;
  workers: number;
  skilled: number;
  experts: number;
  rural: number;
  buildings: Record<BuildingId, number>;
  /** Gewünschte Produktion je Betrieb und Runde; -1 = maximal */
  production: Record<BuildingId, number>;
  trains: number;
  merchantShips: number;
  techs: string[];
  /** Gesandtschaften bei anderen Großmächten: 0 keine, 1 Gesandtschaft, 2 Botschaft (Index = Nation) */
  legations: number[];
  /** Provinz-IDs der Kleinstaaten mit eigener Gesandtschaft */
  minorLegations: number[];
  /** Nationen, mit denen nicht gehandelt wird */
  embargo: number[];
  /** Preisnachlass für Käufer (Index = Nation), 0, 10 oder 20 % */
  subsidy: number[];
  /** Heer war in der letzten Runde unzureichend versorgt */
  unsupplied: boolean;
  /** Alle Heimathäfen sind blockiert */
  blockaded?: boolean;
  /** Transportplan je Rohstoff: fehlt = automatisch, TRANSPORT_PRIORITY = Vorrang, Zahl ≥ 0 = Höchstmenge */
  transportPlan?: Partial<Record<GoodId, number>>;
  /** Bevorzugte Handelspartner (werden beim Handel zuerst bedient) */
  preferred?: number[];
  buy: Partial<Stock>;
  sell: Partial<Stock>;
  diploDone: number[];
  victories: number;
  ai: AiPersonality;
  report: TurnReport | null;
  history: { prestige: number[]; treasury: number[] };
  defeatedTurn?: number;
}

export interface MilitaryOrder {
  id: number;
  owner: number;
  from: number;
  to: number;
  units: Units;
}

export interface Treaty {
  a: number;
  b: number;
  type: TreatyType;
  since: number;
}

export type ProposalType = TreatyType | 'frieden';

export interface Proposal {
  id: number;
  from: number;
  to: number;
  type: ProposalType;
  turn: number;
}

export type LogKind = 'info' | 'econ' | 'diplo' | 'war' | 'battle' | 'tech';

export interface LogEntry {
  turn: number;
  kind: LogKind;
  text: string;
  /** Nationen, die das Ereignis betrifft (für Filterung) */
  nations: number[];
}

export interface BattleReport {
  turn: number;
  province: number;
  provinceName: string;
  attacker: number;
  defender: number;
  attackerBefore: Units;
  defenderBefore: Units;
  attackerLost: Units;
  defenderLost: Units;
  captured: boolean;
  /** Als taktische Schlacht ausgefochten */
  tactical?: boolean;
  /** Landung von See aus */
  landing?: boolean;
}

export interface MarketState {
  price: Record<GoodId, number>;
  history: Record<GoodId, number[]>;
}

export interface GameSettings {
  seed: number;
  size: 'klein' | 'mittel' | 'gross';
  nations: number;
  playerNation: number;
  difficulty: 0 | 1 | 2;
  maxTurns: number;
  /** Sieg per Kongress-Abstimmung (Standard: an) */
  congress?: boolean;
  /**
   * Aufnahmefähigkeit des Weltmarkts. Begrenzt: je Nation und Ware nur wenige Einheiten pro
   * Runde, der Rest braucht Handelspartner. Fehlt die Angabe (ältere Spielstände): frei.
   */
  market?: 'begrenzt' | 'frei';
  /** Startszenario (Standard: 1850 – Aufbruch) */
  scenario?: ScenarioId;
}

export type ScenarioId = 'aufbruch' | 'gruender' | 'wettruesten';

export interface CongressResult {
  turn: number;
  candidates: number[];
  /** Stimmen je Kandidat */
  votes: Record<number, number>;
  abstain: number;
  total: number;
  needed: number;
  winner: number | null;
  /** Schlusskongress am Ende der Epoche: einfache Mehrheit genügt */
  final?: boolean;
  ballots: Array<{ voter: string; nation: number; votes: number; for: number; split?: Record<number, number> }>;
}

export interface GameState {
  version: number;
  settings: GameSettings;
  turn: number;
  width: number;
  height: number;
  tiles: Tile[];
  provinces: Province[];
  nations: Nation[];
  player: number;
  relations: number[][];
  war: boolean[][];
  /** Runde, in der ein Krieg begonnen hat */
  warSince: number[][];
  /** Runde, bis zu der zwischen zwei Nationen Waffenstillstand herrscht */
  truce: number[][];
  treaties: Treaty[];
  proposals: Proposal[];
  orders: MilitaryOrder[];
  civilians: Civilian[];
  market: MarketState;
  log: LogEntry[];
  battles: BattleReport[];
  /** Flussläufe als Folge von Feldern (Quelle → Mündung) */
  rivers?: number[][];
  seaZones: SeaZone[];
  fleets: Fleet[];
  navalBattles: NavalReport[];
  /** Ergebnis des letzten Kongresses */
  congress?: CongressResult;
  /** Stimme des Spielers beim nächsten Kongress: Kandidat, null = Enthaltung, fehlt = nach Sympathie */
  playerVote?: number | null;
  rngState: number;
  nextId: number;
  gameOver: { winner: number; reason: string; playerWon: boolean } | null;
}
