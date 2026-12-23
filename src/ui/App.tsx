import { useCallback, useEffect, useRef, useState } from 'preact/hooks';
import type { Board, View } from '../game/types';
import { isCode, joinRoom, openRoom, savedRoom, type NetState, type Session } from '../net/session';
import type { Lobby, Seat, ToClient } from '../net/protocol';
import { Room } from './Room';
import { GameScreen } from './GameScreen';
import { loadPrefs, savePrefs, type Prefs } from './prefs';
import { setMusic, setVolume } from './sound';
import { setWorld } from './skin';
import { TipLayer } from './tip';

export interface ChatLine { id: number; from: string; color: number; text: string }
export interface Table { view: View; board: Board; seats: Seat[]; order: string[]; gameId: number; endsAt: number | null }

export function App() {
  const [prefs, setPrefsState] = useState<Prefs>(loadPrefs);
  const [session, setSession] = useState<Session | null>(null);
  const [net, setNet] = useState<{ s: NetState; text?: string }>({ s: 'connecting' });
  const [lobby, setLobby] = useState<Lobby | null>(null);
  const [me, setMe] = useState('');
  const [table, setTable] = useState<Table | null>(null);
  const [chat, setChat] = useState<ChatLine[]>([]);
  const [toast, setToast] = useState<{ id: number; text: string } | null>(null);
  const [reacts, setReacts] = useState<Record<string, { id: number; e: number }>>({});
  const board = useRef<Board | null>(null);
  const seq = useRef(0);

  const setPrefs = (p: Prefs) => { setPrefsState(p); savePrefs(p); };
  useEffect(() => { setVolume(prefs.volume); setMusic(prefs.music); document.documentElement.classList.toggle('calmo', prefs.calm); }, [prefs]);
  const say = useCallback((text: string) => setToast({ id: ++seq.current, text }), []);
  useEffect(() => { if (!toast) return; const t = setTimeout(() => setToast(null), 3200); return () => clearTimeout(t); }, [toast]);

  const events = {
    message(m: ToClient) {
      if (m.t === 'lobby') { setLobby(m.lobby); setMe(m.you); if (!m.lobby.started) setTable(null); }
      else if (m.t === 'state') {
        if (m.board) board.current = m.board;
        if (board.current) setTable({ view: m.view, board: board.current, seats: m.seats, order: m.order, gameId: m.gameId, endsAt: m.left === null ? null : Date.now() + m.left });
      } else if (m.t === 'chat') setChat((c) => (c.some((x) => x.id === m.id) ? c : [...c.slice(-99), { id: m.id, from: m.from, color: m.color, text: m.text }]));
      else if (m.t === 'react') {
        const id = ++seq.current;
        setReacts((x) => ({ ...x, [m.seat]: { id, e: m.e } }));
        setTimeout(() => setReacts((x) => { if (x[m.seat]?.id !== id) return x; const { [m.seat]: _gone, ...rest } = x; return rest; }), 3500);
      } else if (m.t === 'error') say(m.text);
    },
    net(s: NetState, text?: string) { setNet({ s, text }); },
  };
  const begin = (make: () => Session) => { board.current = null; setChat([]); setTable(null); setLobby(null); setNet({ s: 'connecting' }); setSession(make()); };
  const leave = () => {
    session?.leave(); setSession(null); setLobby(null); setTable(null);
    history.replaceState(null, '', location.pathname);
  };

  const invite = location.hash.slice(1).toUpperCase();
  const saved = session ? null : savedRoom();
  // Chi ospita e ricarica la pagina ritrova la partita dal pulsante "Riprendi".
  useEffect(() => {
    if (session?.host) history.replaceState(null, '', location.pathname);
  }, [session]);
  useEffect(() => {
    if (!table || table.view.phase === 'over') return;
    const warn = (e: BeforeUnloadEvent) => e.preventDefault();
    if (session?.host) addEventListener('beforeunload', warn);
    return () => removeEventListener('beforeunload', warn);
  }, [session, table?.view.phase === 'over', !table]);

  // Prima di disegnare le schermate: nomi, icone e colori delle risorse dipendono dalla modalità.
  setWorld(table?.view.settings.world ?? lobby?.settings.world);
  const shared = { prefs, setPrefs, session: session!, lobby: lobby!, me, net, chat, reacts, say, leave };
  return (
    <>
      {!session || !lobby
        ? <Welcome prefs={prefs} setPrefs={setPrefs} invite={isCode(invite) ? invite : ''} net={session ? net : null} canResume={!!saved?.game && saved.game.phase !== 'over'}
            onCreate={(n) => begin(() => openRoom(n, events))} onResume={(n) => begin(() => openRoom(n, events, saved!))}
            onJoin={(c, n) => begin(() => joinRoom(c, n, events))} onCancel={leave} />
        : table ? <GameScreen {...shared} table={table} /> : <Room {...shared} />}
      {session && net.s === 'refused' && lobby && <div class="velo"><div class="foglio stretto"><h2>Fuori dalla stanza</h2><p>{net.text}</p><button class="primario" onClick={leave}>Torna all’inizio</button></div></div>}
      <TipLayer />
      <div class="avviso" role="status" aria-live="polite">{toast && <span key={toast.id}>{toast.text}</span>}</div>
    </>
  );
}

function Welcome(p: {
  prefs: Prefs; setPrefs: (p: Prefs) => void; invite: string; net: { s: NetState; text?: string } | null; canResume: boolean;
  onCreate: (n: string) => void; onResume: (n: string) => void; onJoin: (c: string, n: string) => void; onCancel: () => void;
}) {
  const [name, setName] = useState(p.prefs.name);
  const go = (f: (n: string) => void) => { const n = name.trim() || 'Ospite'; p.setPrefs({ ...p.prefs, name: n }); f(n); };
  return (
    <main class="benvenuto">
      <img src="./icona.svg" alt="" width="92" height="92" />
      <h1>Nembora</h1>
      <p class="motto">Isole sospese, ponti e fari. Da 2 a 10 amici.</p>
      {p.net ? (
        <div class="foglio stretto">
          <h2>{p.net.s === 'refused' ? 'Non puoi entrare' : 'Entro nella stanza…'}</h2>
          <p>{p.net.text ?? 'Sto cercando chi ospita.'}</p>
          <button onClick={p.onCancel}>Annulla</button>
        </div>
      ) : (
        <form class="foglio stretto" onSubmit={(e) => { e.preventDefault(); go(p.invite ? (n) => p.onJoin(p.invite, n) : p.canResume ? p.onResume : p.onCreate); }}>
          <label>Il tuo nome<input value={name} maxLength={16} autocomplete="nickname" autofocus onInput={(e) => setName(e.currentTarget.value)} /></label>
          {p.invite ? <button class="primario">Entra nella partita</button>
            : p.canResume ? <><button class="primario">Riprendi la partita</button><button type="button" onClick={() => go(p.onCreate)}>Crea una stanza nuova</button></>
              : <button class="primario">Crea una stanza</button>}
          {p.invite ? null : <p class="nota">Per giocare con gli amici crea una stanza e manda loro il link d’invito.</p>}
        </form>
      )}
    </main>
  );
}
