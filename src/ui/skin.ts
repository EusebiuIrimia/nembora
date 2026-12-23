import { RES, type Bag, type Res, type Terrain, type World } from '../game/types';

/** Le regole conoscono solo cinque risorse astratte: nome, colore e disegno dipendono dall'ambientazione. */
interface Look { one: string; many: string; color: string; path: string; land: string }
const SKINS: Record<World, Record<Res, Look>> = {
  nembora: {
    ambra: { one: 'Ambra', many: 'Ambra', color: '#f08a24', land: 'Bosco d’ambra', path: 'M12 2C15.5 6.4 19 10 19 14.4A7 7 0 0 1 5 14.4C5 10 8.500 6.400 12 2Z' },
    rame: { one: 'Rame', many: 'Rame', color: '#c4532f', land: 'Cava di rame', path: 'M6.500 8H17.500L22 18H2ZM9 3.500H15L16.600 7H7.400Z' },
    lino: { one: 'Lino', many: 'Lino', color: '#4a7df0', land: 'Campi di lino', path: 'M12 2C14.600 4 14.600 7.500 12 9.500C9.400 7.500 9.400 4 12 2ZM3.500 7.500C6.700 6.700 9.800 8.200 10.900 11.300C7.700 12.200 4.500 10.700 3.500 7.500ZM20.500 7.500C19.500 10.700 16.300 12.200 13.100 11.300C14.200 8.200 17.300 6.700 20.500 7.500ZM11.100 12H12.900V22H11.100Z' },
    miele: { one: 'Miele', many: 'Miele', color: '#e6a800', land: 'Isola delle arnie', path: 'M12 2L20.700 7V17L12 22L3.300 17V7Z' },
    cristallo: { one: 'Cristallo', many: 'Cristallo', color: '#8d66ee', land: 'Vetta di cristallo', path: 'M12 1.500L17.500 8L14.500 22.500H9.500L6.500 8Z' },
  },
  classica: {
    ambra: { one: 'Legno', many: 'Legno', color: '#2f7d43', land: 'Pineta', path: 'M12 1.500L17.500 9H15L20 17H4L9 9H6.500ZM10.500 17.500H13.500V22.500H10.500Z' },
    lino: { one: 'Mattone', many: 'Mattoni', color: '#c4502f', land: 'Fornace', path: 'M2.500 5H11.300V11H2.500ZM12.700 5H21.500V11H12.700ZM7.500 12.500H16.500V18.500H7.500Z' },
    miele: { one: 'Pecora', many: 'Pecore', color: '#69a52d', land: 'Pascolo', path: 'M8 7.500A3.600 3.600 0 0 1 14 6A3.700 3.700 0 0 1 20 9A3.700 3.700 0 0 1 19 15.700V20.500H17V16.500H11V20.500H9V15.500A3.700 3.700 0 0 1 7 13.500A2.600 3 0 0 1 2 11.500A2.800 3 0 0 1 8 7.500Z' },
    rame: { one: 'Grano', many: 'Grano', color: '#dd9a10', land: 'Campi di grano', path: 'M12 1.500C14.300 3.700 14.300 6 12 8.200C9.700 6 9.700 3.700 12 1.500ZM5.500 6.500C9 6.500 11.200 8.700 11.200 12C7.700 12 5.500 9.800 5.500 6.500ZM18.500 6.500C15 6.500 12.800 8.700 12.800 12C16.300 12 18.500 9.800 18.500 6.500ZM5.500 12C9 12 11.200 14.200 11.200 17.500C7.700 17.500 5.500 15.300 5.500 12ZM18.500 12C15 12 12.800 14.200 12.800 17.500C16.300 17.500 18.500 15.300 18.500 12ZM11.200 17.500H12.800V22.500H11.200Z' },
    cristallo: { one: 'Pietra', many: 'Pietra', color: '#68758c', land: 'Picco di pietra', path: 'M2 20L5.500 11L9.500 13L14 4L19 10.500L22 20Z' },
  },
};

let world: World = 'nembora';
export const setWorld = (w: World | undefined) => { world = w === 'classica' ? w : 'nembora'; };
export const getWorld = () => world;
export const look = (r: Res) => SKINS[world][r];
export const resName = (r: Res) => look(r).many;
export const landName = (t: Terrain) => (t === 'vortice' ? 'Rovine mute' : t === 'ignota' ? 'Isola nella nebbia' : t === 'mare' ? 'Mare aperto' : look(t).land);
/** Nomi dei pezzi, con articolo e plurale per comporre le frasi. */
interface Piece { name: string; un: string; pl: string }
export type PieceId = 'ponte' | 'nave' | 'faro' | 'osservatorio';
const PIECES: Record<World, Record<PieceId, Piece>> = {
  nembora: {
    ponte: { name: 'Ponte', un: 'un ponte', pl: 'ponti' }, nave: { name: 'Aeronave', un: 'un’aeronave', pl: 'aeronavi' },
    faro: { name: 'Faro', un: 'un faro', pl: 'fari' }, osservatorio: { name: 'Osservatorio', un: 'un osservatorio', pl: 'osservatori' },
  },
  classica: {
    ponte: { name: 'Strada', un: 'una strada', pl: 'strade' }, nave: { name: 'Nave', un: 'una nave', pl: 'navi' },
    faro: { name: 'Borgo', un: 'un borgo', pl: 'borghi' }, osservatorio: { name: 'Castello', un: 'un castello', pl: 'castelli' },
  },
};
export const piece = (k: PieceId) => PIECES[world][k];
export const seaName = (w: World = world) => (w === 'classica' ? 'Oltremare' : 'Oltrevento');
export const bagText = (b: Partial<Bag>) =>
  RES.filter((r) => b[r]).map((r) => `${b[r]} ${(b[r] === 1 ? look(r).one : look(r).many).toLowerCase()}`).join(', ');
