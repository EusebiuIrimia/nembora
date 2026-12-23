import type { Quality } from '../view/scene';
export interface Prefs { name: string; volume: number; music: number; lastMusic: number; quality: Quality; calm: boolean }
const KEY = 'nembora.prefs';
const small = () => matchMedia('(max-width: 760px)').matches;
export function loadPrefs(): Prefs {
  const base: Prefs = { name: '', volume: 0.5, music: 0.5, lastMusic: 0.5, quality: small() ? 'bassa' : 'alta', calm: matchMedia('(prefers-reduced-motion: reduce)').matches };
  try { return { ...base, ...JSON.parse(localStorage.getItem(KEY) ?? '{}') }; } catch { return base; }
}
export const savePrefs = (p: Prefs) => localStorage.setItem(KEY, JSON.stringify(p));
