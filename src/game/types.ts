export const RES = ['ambra', 'rame', 'lino', 'miele', 'cristallo'] as const;
export type Res = (typeof RES)[number];
export type Bag = Record<Res, number>;
/** `mare` è lo spazio fra le terre (cielo in Nembora); `ignota` è una terra ancora coperta dalla nebbia. */
export type Terrain = Res | 'vortice' | 'mare' | 'ignota';
export const isRes = (t: Terrain): t is Res => t !== 'vortice' && t !== 'mare' && t !== 'ignota';

export interface Hex { q: number; r: number; x: number; y: number; terrain: Terrain; num: number; v: number[] }
export interface Vertex { x: number; y: number; hexes: number[]; edges: number[]; adj: number[]; dock: number }
export interface Edge { a: number; b: number; x: number; y: number; hexes: number[] }
/** Uno scalo: `res` null vuol dire cambio 3:1 con qualunque risorsa. */
export interface Dock { edge: number; res: Res | null }
export interface Board { hexes: Hex[]; vertices: Vertex[]; edges: Edge[]; docks: Dock[]; far?: number[] }

export const CARDS = ['scirocco', 'maestrale', 'levante', 'zefiro', 'reliquia'] as const;
export type Card = (typeof CARDS)[number];
export const OBJECTIVES = ['rotta', 'esploratore', 'venti', 'scali', 'costa', 'astronomo', 'navigatore'] as const;
export type Objective = (typeof OBJECTIVES)[number];

export type TurnMode = 'classici' | 'simultanei' | 'auto';
/** Ambientazione: cambia risorse, grafica e obiettivi, non i costi. */
export type World = 'nembora' | 'classica';
/** `casuale` cambia forma a ogni partita; le altre hanno forma fissa e risorse mischiate. */
export const MAPS = ['casuale', 'laguna', 'mezzaluna', 'trifoglio', 'stretto', 'serpente'] as const;
export type MapId = (typeof MAPS)[number];
export interface Settings {
  world: World;
  map: MapId;
  /** Espansione con navi e isole coperte dalla nebbia. */
  sea: boolean;
  turnMode: TurnMode;
  /** Secondi per turno; 0 = nessun limite. */
  timer: number;
  target: number;
  handLimit: number;
  objectives: number;
  botLevel: 'tranquillo' | 'esperto';
}
export const DEFAULT_SETTINGS: Settings = {
  world: 'nembora', map: 'casuale', sea: false,
  turnMode: 'auto', timer: 90, target: 10, handLimit: 8, objectives: 3, botLevel: 'esperto',
};

export interface Player {
  id: number; name: string; color: number; bot: boolean;
  hand: Bag; cards: Card[]; fresh: Card[]; playedCards: number; cardPlayed: boolean;
  breath: number; freeBridges: number; ready: boolean; mustDiscard: number;
  /** Isole scoperte. */
  found: number;
}
/** Numeri per il riassunto finale; gli elenchi sono per giocatore. */
export interface Stats { rolls: number[]; made: number[]; lost: number[]; trades: number[] }
export interface Trade { id: number; from: number; give: Bag; get: Bag; yes: number[]; no: number[];
  /** Chi non ha le risorse richieste: rifiuta da solo, e torna in gioco se le ottiene. */
  auto: number[];
  /** Solo nella vista: nessuno può più accettare. */
  dead?: boolean;
}
export type Phase = 'setup' | 'roll' | 'discard' | 'storm' | 'main' | 'over';

export interface LogEntry {
  id: number; k: string; p?: number; to?: number; n?: number; dice?: [number, number];
  bag?: Partial<Bag>; res?: Res; card?: Card; obj?: Objective;
  /** Dove è successo: vertice, lato o isola. */
  at?: { kind: 'v' | 'e' | 'h'; id: number };
  /** Se presente, i dettagli `res` e `card` li vedono solo questi giocatori. */
  only?: number[];
}

export interface Game {
  board: Board; settings: Settings; nextSettings: Settings | null; simultaneous: boolean;
  players: Player[]; phase: Phase; current: number; round: number;
  setupStep: number; setupVertex: number;
  storm: number; stormReturn: Phase;
  /** Per vertice: -1 libero, altrimenti il giocatore. */
  owner: number[]; level: number[]; bridges: number[];
  /** Per lato: vero se il collegamento è una nave. */
  boats: boolean[];
  /** Isole ancora nella nebbia. */
  hidden: number[];
  stats: Stats;
  bank: Bag; deck: Card[]; dice: [number, number] | null;
  objectives: { id: Objective; holder: number; value: number }[];
  trades: Trade[]; nextId: number; log: LogEntry[]; winner: number; rng: number;
}

export type Action =
  | { t: 'faro'; v: number } | { t: 'ponte'; e: number } | { t: 'osservatorio'; v: number }
  | { t: 'roll' } | { t: 'end' } | { t: 'unready' }
  | { t: 'discard'; bag: Bag } | { t: 'storm'; hex: number; victim: number }
  | { t: 'buy' } | { t: 'card'; card: Card; res?: Res[] }
  | { t: 'breath'; res: Res } | { t: 'bank'; give: Res; get: Res }
  | { t: 'offer'; give: Bag; get: Bag } | { t: 'answer'; id: number; yes: boolean }
  | { t: 'confirm'; id: number; with: number } | { t: 'cancel'; id: number };

/** Quello che un giocatore può vedere: le mani altrui restano solo conteggi. */
export interface PlayerView {
  id: number; name: string; color: number; bot: boolean; ready: boolean; mustDiscard: number;
  handCount: number; cardCount: number; playedCards: number; breath: number; points: number;
  found: number;
  bridgesLeft: number; boatsLeft: number; farosLeft: number; ossLeft: number;
}
export interface View extends Omit<Game, 'board' | 'players' | 'deck' | 'rng'> {
  you: number; deckCount: number; players: PlayerView[];
  me: { hand: Bag; cards: Card[]; fresh: Card[]; freeBridges: number; cardPlayed: boolean; points: number } | null;
}
