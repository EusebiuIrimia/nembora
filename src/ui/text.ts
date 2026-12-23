import type { Card, LogEntry, Objective, View } from '../game/types';
import { bagText, piece } from './skin';

export const COLORS = [
  { name: 'Corallo', hex: '#f0523d', ink: '#fff' }, { name: 'Zaffiro', hex: '#2f6fed', ink: '#fff' },
  { name: 'Girasole', hex: '#f7c52b', ink: '#2b2300' }, { name: 'Smeraldo', hex: '#1fa463', ink: '#fff' },
  { name: 'Viola', hex: '#8a4fd8', ink: '#fff' }, { name: 'Neve', hex: '#f4f4ef', ink: '#26304a' },
  { name: 'Turchese', hex: '#25c4c9', ink: '#06302f' }, { name: 'Rosa', hex: '#f78fc0', ink: '#4a0d2b' },
  { name: 'Notte', hex: '#2b3350', ink: '#fff' }, { name: 'Lime', hex: '#a9d62c', ink: '#23300a' },
];
/** Nomi e testi si leggono al momento, perché i pezzi si chiamano in modo diverso nelle due modalità. */
export const cardInfo = (c: Card): { name: string; text: string } => ({
  scirocco: { name: 'Scirocco', text: 'Spinge la tempesta sull’isola di chi è in testa e gli prende una risorsa.' },
  maestrale: { name: 'Maestrale', text: `Costruisci gratis due collegamenti (${piece('ponte').pl} o ${piece('nave').pl}) in questo turno.` },
  levante: { name: 'Levante', text: 'Prendi due risorse a scelta dal deposito.' },
  zefiro: { name: 'Zefiro', text: 'Ricevi 4 soffi.' },
  reliquia: { name: 'Reliquia', text: 'Vale 1 punto. Resta segreta fino alla fine e non va giocata.' },
})[c];
export const objInfo = (o: Objective): { name: string; text: string } => ({
  rotta: { name: 'Grande rotta', text: 'Il percorso più lungo senza interruzioni, almeno 5 tratti' },
  esploratore: { name: 'Esploratore', text: 'Edifici su più terre diverse, almeno 8' },
  venti: { name: 'Signore dei venti', text: 'Più carte Vento giocate, almeno 3' },
  scali: { name: 'Capitano di porto', text: 'Più scali controllati, almeno 2' },
  costa: { name: 'Guardiano del bordo', text: 'Più edifici affacciati sul vuoto o sul mare, almeno 4' },
  astronomo: { name: piece('osservatorio').name === 'Castello' ? 'Castellano' : 'Astronomo', text: `Più ${piece('osservatorio').pl} costruiti, almeno 2` },
  navigatore: { name: 'Navigatore', text: 'Più isole scoperte nella nebbia, almeno 2' },
})[o];

export function logText(e: LogEntry, v: View): string {
  const n = (i?: number) => (i === undefined ? '' : i === v.you ? 'Tu' : v.players[i].name);
  const you = e.p === v.you, w = (tu: string, altri: string) => `${n(e.p)} ${you ? tu : altri}`;
  switch (e.k) {
    case 'dadi': return `${w('hai tirato', 'ha tirato')} ${e.dice![0] + e.dice![1]}`;
    case 'produce': return `${w('ricevi', 'riceve')} ${bagText(e.bag!)}`;
    case 'faro': case 'ponte': case 'nave': case 'osservatorio': return `${w('hai costruito', 'ha costruito')} ${piece(e.k).un}`;
    case 'scopri': return `${w('hai scoperto', 'ha scoperto')} un’isola: ${bagText(e.bag!) || 'nulla in deposito'} e 1 soffio`;
    case 'scarta': return `${w('hai scartato', 'ha scartato')} ${e.n} risorse`;
    case 'tempesta': return w('hai spostato la tempesta', 'ha spostato la tempesta');
    case 'ruba': return `${w('hai preso', 'ha preso')} ${e.res ? bagText({ [e.res]: 1 }) : 'una risorsa'} a ${e.to === v.you ? 'te' : n(e.to)}`;
    case 'compra': return `${w('hai comprato', 'ha comprato')} ${e.card ? cardInfo(e.card).name : 'una carta Vento'}`;
    case 'carta': return `${w('hai giocato', 'ha giocato')} ${cardInfo(e.card!).name}`;
    case 'soffio': return `${w('hai usato i soffi per', 'ha usato i soffi per')} ${bagText(e.bag!)}`;
    case 'banca': return `${w('hai cambiato', 'ha cambiato')} ${bagText({ [e.res!]: e.n })} con ${bagText(e.bag!)}`;
    case 'scambio': return `${w('hai scambiato', 'ha scambiato')} con ${e.to === v.you ? 'te' : n(e.to)}`;
    case 'obiettivo': return `${w('conquisti', 'conquista')} l’obiettivo ${objInfo(e.obj!).name}`;
    case 'vince': return `${w('hai vinto', 'ha vinto')} con ${e.n} punti`;
    default: return '';
  }
}
