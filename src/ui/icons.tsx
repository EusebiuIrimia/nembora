import { RES, type Bag, type Res } from '../game/types';
import { look } from './skin';

export function ResIcon({ r, size = 20 }: { r: Res; size?: number }) {
  return <svg width={size} height={size} viewBox="0 0 24 24" aria-hidden="true"><path d={look(r).path} fill={look(r).color} stroke="rgba(30,20,50,.35)" stroke-width="1" stroke-linejoin="round" /></svg>;
}
export const Cost = ({ c, size = 14 }: { c: Partial<Bag>; size?: number }) => <span class="costo">{RES.flatMap((r) => Array.from({ length: c[r] ?? 0 }, (_, i) => <ResIcon key={r + i} r={r} size={size} />))}</span>;
const UI = {
  ponte: 'M2 16C6 9 18 9 22 16M2 12C7 5 17 5 22 12M7 8V12M12 7V11M17 8V12',
  strada: 'M8 3L4 21M16 3L20 21M12 4V7M12 10.500V13.500M12 17V20',
  nave: 'M3 15H21L18 20H6ZM12 15V3M12 4C17 5 18 9 17 12H12',
  aeronave: 'M3 9A9 5 0 0 1 21 9A9 5 0 0 1 3 9ZM9 14V17M15 14V17M8 17H16L15 20H9Z',
  borgo: 'M3 20V12L8 7L13 12V20ZM13 20H21V14L17 10L13 13.500M7 20V15H9V20',
  castello: 'M4 21V8H7V10.500H10V8H14V10.500H17V8H20V21ZM10 21V16H14V21M12 8V3L16 4.500L12 6',
  faro: 'M9 21L10 9H14L15 21ZM9 9H15V6L12 3L9 6ZM4 6L7 7M20 6L17 7M9.500 15H14.500',
  osservatorio: 'M4 21V14H20V21ZM5 14A7 7 0 0 1 19 14M12 10L17 4',
  vento: 'M3 9H14A3 3 0 1 0 11 6M3 13H18A3 3 0 1 1 15 16M3 17H9',
  scambio: 'M4 8H19L15 4M20 16H5L9 20',
  impostazioni: 'M4 7H13M17 7H20M4 17H7M11 17H20M15 4.500V9.500M9 14.500V19.500',
  registro: 'M6 4H18V20H6ZM9 8H15M9 12H15M9 16H13',
  musica: 'M9 18V5L19 3V16M9 18A2.500 2.500 0 1 1 4 18A2.500 2.500 0 0 1 9 18ZM19 16A2.500 2.500 0 1 1 14 16A2.500 2.500 0 0 1 19 16Z',
  muto: 'M9 18V5L19 3V16M9 18A2.500 2.500 0 1 1 4 18A2.500 2.500 0 0 1 9 18ZM19 16A2.500 2.500 0 1 1 14 16A2.500 2.500 0 0 1 19 16ZM3 3L21 21',
  mano: 'M5 7H14V20H5ZM9 4H19V16',
  chat: 'M4 5H20V16H11L6 20V16H4Z',
  aiuto: 'M9 9A3 3 0 1 1 12 12.500V14M12 17.500V18',
  centra: 'M4 9V4H9M15 4H20V9M20 15V20H15M9 20H4V15',
  esci: 'M10 4H5V20H10M9 12H20M16 8L20 12L16 16',
  link: 'M10 14L14 10M8 11L5.500 13.500A3.500 3.500 0 0 0 10.500 18.500L13 16M11 8L13.500 5.500A3.500 3.500 0 0 1 18.500 10.500L16 13',
  chiudi: 'M6 6L18 18M18 6L6 18',
} as const;
export type IconName = keyof typeof UI;
export function Icon({ n, size = 22 }: { n: IconName; size?: number }) {
  return <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d={UI[n]} /></svg>;
}
