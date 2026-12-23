import type { Action, Board, Settings, View } from '../game/types';

export interface Seat { id: string; name: string; color: number; bot: boolean; online: boolean; host: boolean }
export interface Lobby { code: string; seats: Seat[]; settings: Settings; started: boolean }
export type ToHost =
  | { t: 'hello'; token: string; name: string }
  | { t: 'profile'; name: string; color: number }
  | { t: 'act'; a: Action }
  | { t: 'chat'; text: string }
  | { t: 'react'; e: number }
  | { t: 'ping' };
export type ToClient =
  | { t: 'lobby'; you: string; lobby: Lobby }
  | { t: 'state'; view: View; seats: Seat[]; order: string[]; board?: Board; gameId: number; left: number | null }
  | { t: 'chat'; id: number; from: string; color: number; text: string }
  | { t: 'react'; seat: string; e: number }
  | { t: 'error'; text: string }
  | { t: 'refused'; text: string }
  | { t: 'pong' };
/** Reazioni rapide: in rete viaggia solo l'indice. */
export const REACTIONS = ['👏', '😂', '😱', '🤝', '😴', '🔥'];
export const MAX_PLAYERS = 10;
