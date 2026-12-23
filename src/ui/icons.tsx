import type { Res } from '../game/types';

export const RES_COLOR: Record<Res, string> = { ambra: '#f08a24', rame: '#c8603a', lino: '#5f8df5', miele: '#f2b705', cristallo: '#9a7bf0' };
/** Sagome 24×24 disegnate per il gioco: usate sia nell'interfaccia sia sulle mongolfiere. */
export const resPath: Record<Res, string> = {
  ambra: 'M12 2C15.5 6.4 19 10 19 14.4A7 7 0 0 1 5 14.4C5 10 8.500 6.400 12 2Z',
  rame: 'M6.500 8H17.500L22 18H2ZM9 3.500H15L16.600 7H7.400Z',
  lino: 'M12 2C14.600 4 14.600 7.500 12 9.500C9.400 7.500 9.400 4 12 2ZM3.500 7.500C6.700 6.700 9.800 8.200 10.900 11.300C7.700 12.200 4.500 10.700 3.500 7.500ZM20.500 7.500C19.500 10.700 16.300 12.200 13.100 11.300C14.200 8.200 17.300 6.700 20.500 7.500ZM11.100 12H12.900V22H11.100Z',
  miele: 'M12 2L20.700 7V17L12 22L3.300 17V7Z',
  cristallo: 'M12 1.500L17.500 8L14.500 22.500H9.500L6.500 8Z',
};
export function ResIcon({ r, size = 20 }: { r: Res; size?: number }) {
  return <svg width={size} height={size} viewBox="0 0 24 24" aria-hidden="true"><path d={resPath[r]} fill={RES_COLOR[r]} stroke="rgba(30,20,50,.35)" stroke-width="1" stroke-linejoin="round" /></svg>;
}
const UI = {
  ponte: 'M2 16C6 9 18 9 22 16M2 12C7 5 17 5 22 12M7 8V12M12 7V11M17 8V12',
  faro: 'M9 21L10 9H14L15 21ZM9 9H15V6L12 3L9 6ZM4 6L7 7M20 6L17 7M9.500 15H14.500',
  osservatorio: 'M4 21V14H20V21ZM5 14A7 7 0 0 1 19 14M12 10L17 4',
  vento: 'M3 9H14A3 3 0 1 0 11 6M3 13H18A3 3 0 1 1 15 16M3 17H9',
  scambio: 'M4 8H19L15 4M20 16H5L9 20',
  impostazioni: 'M4 7H13M17 7H20M4 17H7M11 17H20M15 4.500V9.500M9 14.500V19.500',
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
