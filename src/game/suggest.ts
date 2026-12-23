import { RES, type Bag, type Res } from './types';
import { bag, BREATH_COST, total } from './engine';

export type Way =
  | { kind: 'soffio'; get: Res }
  | { kind: 'deposito'; give: Res; n: number; get: Res }
  | { kind: 'offerta'; give: Bag; get: Bag };

export const missingFor = (hand: Bag, cost: Partial<Bag>) => bag(Object.fromEntries(RES.map((r) => [r, Math.max(0, (cost[r] ?? 0) - hand[r])])));

/** I modi per ottenere ciò che manca senza toccare le risorse già utili alla costruzione, dal più sicuro. */
export function waysToGet(hand: Bag, cost: Partial<Bag>, rates: Bag, bank: Bag, breath: number): Way[] {
  const need = missingFor(hand, cost), n = total(need), out: Way[] = [];
  if (!n) return out;
  const spare = bag(Object.fromEntries(RES.map((r) => [r, Math.max(0, hand[r] - (cost[r] ?? 0))])));
  const get = RES.filter((r) => need[r] && bank[r] > 0).sort((a, b) => bank[a] - bank[b])[0];
  if (get && breath >= BREATH_COST) out.push({ kind: 'soffio', get });
  const pay = RES.filter((r) => spare[r] >= rates[r]).sort((a, b) => rates[a] - rates[b] || spare[b] - spare[a])[0];
  if (get && pay) out.push({ kind: 'deposito', give: pay, n: rates[pay], get });
  // Agli altri si propone uno scambio alla pari, cedendo per primo ciò che abbonda.
  const give = bag(), left = { ...spare };
  for (let i = 0; i < n; i++) {
    const r = [...RES].sort((a, b) => left[b] - left[a])[0];
    if (left[r] > 0) { left[r]--; give[r]++; }
  }
  if (total(give)) out.push({ kind: 'offerta', give, get: need });
  return out;
}
