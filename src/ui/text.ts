import type { Card, LogEntry, Objective, Res, Terrain, View } from '../game/types';
import { RES, type Bag } from '../game/types';

export const COLORS = [
  { name: 'Corallo', hex: '#f0523d', ink: '#fff' }, { name: 'Zaffiro', hex: '#2f6fed', ink: '#fff' },
  { name: 'Girasole', hex: '#f7c52b', ink: '#2b2300' }, { name: 'Smeraldo', hex: '#1fa463', ink: '#fff' },
  { name: 'Viola', hex: '#8a4fd8', ink: '#fff' }, { name: 'Neve', hex: '#f4f4ef', ink: '#26304a' },
  { name: 'Turchese', hex: '#25c4c9', ink: '#06302f' }, { name: 'Rosa', hex: '#f78fc0', ink: '#4a0d2b' },
  { name: 'Notte', hex: '#2b3350', ink: '#fff' }, { name: 'Lime', hex: '#a9d62c', ink: '#23300a' },
];
export const RES_NAME: Record<Res, string> = { ambra: 'Ambra', rame: 'Rame', lino: 'Lino', miele: 'Miele', cristallo: 'Cristallo' };
export const TERRAIN_NAME: Record<Terrain, string> = { ambra: 'Bosco d’ambra', rame: 'Cava di rame', lino: 'Campi di lino', miele: 'Isola delle arnie', cristallo: 'Vetta di cristallo', vortice: 'Rovine mute' };
export const CARD_INFO: Record<Card, { name: string; text: string }> = {
  scirocco: { name: 'Scirocco', text: 'Spinge la tempesta sull’isola di chi è in testa e gli prende una risorsa.' },
  maestrale: { name: 'Maestrale', text: 'Costruisci due ponti gratis in questo turno.' },
  levante: { name: 'Levante', text: 'Prendi due risorse a scelta dal deposito.' },
  zefiro: { name: 'Zefiro', text: 'Ricevi 4 soffi.' },
  reliquia: { name: 'Reliquia', text: 'Vale 1 punto. Resta segreta fino alla fine.' },
};
export const OBJ_INFO: Record<Objective, { name: string; text: string }> = {
  rotta: { name: 'Grande rotta', text: 'La fila di ponti più lunga, almeno 5' },
  esploratore: { name: 'Esploratore', text: 'Edifici su più isole diverse, almeno 8' },
  venti: { name: 'Signore dei venti', text: 'Più carte Vento giocate, almeno 3' },
  scali: { name: 'Capitano di porto', text: 'Più scali controllati, almeno 2' },
  costa: { name: 'Guardiano del bordo', text: 'Più edifici sul bordo dell’arcipelago, almeno 4' },
  astronomo: { name: 'Astronomo', text: 'Più osservatori costruiti, almeno 2' },
};
export const bagText = (b: Partial<Bag>) => RES.filter((r) => b[r]).map((r) => `${b[r]} ${RES_NAME[r].toLowerCase()}`).join(', ');

export function logText(e: LogEntry, v: View): string {
  const n = (i?: number) => (i === undefined ? '' : i === v.you ? 'Tu' : v.players[i].name);
  const you = e.p === v.you, w = (tu: string, altri: string) => `${n(e.p)} ${you ? tu : altri}`;
  switch (e.k) {
    case 'dadi': return `${w('hai tirato', 'ha tirato')} ${e.dice![0] + e.dice![1]}`;
    case 'produce': return `${w('ricevi', 'riceve')} ${bagText(e.bag!)}`;
    case 'faro': return w('hai costruito un faro', 'ha costruito un faro');
    case 'ponte': return w('hai costruito un ponte', 'ha costruito un ponte');
    case 'osservatorio': return w('hai costruito un osservatorio', 'ha costruito un osservatorio');
    case 'scarta': return `${w('hai scartato', 'ha scartato')} ${e.n} risorse`;
    case 'tempesta': return w('hai spostato la tempesta', 'ha spostato la tempesta');
    case 'ruba': return `${w('hai preso', 'ha preso')} ${e.res ? '1 ' + RES_NAME[e.res].toLowerCase() : 'una risorsa'} a ${e.to === v.you ? 'te' : n(e.to)}`;
    case 'compra': return `${w('hai comprato', 'ha comprato')} ${e.card ? CARD_INFO[e.card].name : 'una carta Vento'}`;
    case 'carta': return `${w('hai giocato', 'ha giocato')} ${CARD_INFO[e.card!].name}`;
    case 'soffio': return `${w('hai usato i soffi per', 'ha usato i soffi per')} ${bagText(e.bag!)}`;
    case 'banca': return `${w('hai cambiato', 'ha cambiato')} ${e.n} ${RES_NAME[e.res!].toLowerCase()} con ${bagText(e.bag!)}`;
    case 'scambio': return `${w('hai scambiato', 'ha scambiato')} con ${e.to === v.you ? 'te' : n(e.to)}`;
    case 'obiettivo': return `${w('conquisti', 'conquista')} l’obiettivo ${OBJ_INFO[e.obj!].name}`;
    case 'vince': return `${w('hai vinto', 'ha vinto')} con ${e.n} punti`;
    default: return '';
  }
}
