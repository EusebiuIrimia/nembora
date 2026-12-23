import { Peer, type DataConnection, type PeerOptions } from 'peerjs';
import { Host, type Link, type Saved } from './host';
import type { ToClient, ToHost } from './protocol';

/** Senza 0/O e 1/I, così il codice si può dettare a voce. */
const ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const newCode = () => [...crypto.getRandomValues(new Uint8Array(8))].map((b) => ALPHABET[b % 32]).join('');
const peerId = (code: string) => 'nembora-' + code;
export const isCode = (c: string) => /^[A-HJ-NP-Z2-9]{8}$/.test(c);
export const inviteLink = (code: string) => `${location.origin}${location.pathname}#${code}`;

const SAVE = 'nembora.host';
const token = () => {
  let t = localStorage.getItem('nembora.token');
  if (!t) localStorage.setItem('nembora.token', (t = crypto.randomUUID()));
  return t;
};

/** Il servizio pubblico di PeerJS fa solo incontrare i browser; con VITE_PEER_HOST se ne può usare uno proprio. */
function options(): PeerOptions {
  const e = import.meta.env;
  return e.VITE_PEER_HOST
    ? { host: e.VITE_PEER_HOST, port: Number(e.VITE_PEER_PORT ?? 443), path: e.VITE_PEER_PATH ?? '/', secure: e.VITE_PEER_SECURE !== 'false' }
    : {};
}

export type NetState = 'connecting' | 'online' | 'offline' | 'refused';
export interface Session {
  host: Host | null;
  send(m: ToHost): void;
  leave(): void;
}
interface Events { message(m: ToClient): void; net(s: NetState, text?: string): void }

export const savedRoom = (): Saved | null => {
  try { return JSON.parse(localStorage.getItem(SAVE) ?? 'null'); } catch { return null; }
};
export const forgetRoom = () => localStorage.removeItem(SAVE);

/** Apre una stanza: la partita gira in questo browser e gli altri si collegano qui. */
export function openRoom(name: string, ev: Events, saved?: Saved): Session {
  const code = saved?.code ?? newCode();
  const host = new Host(code, (s) => { try { localStorage.setItem(SAVE, JSON.stringify(s)); } catch { /* memoria piena: si gioca lo stesso */ } }, saved);
  const me: Link = { send: (m) => ev.message(structuredClone(m)), close() {} };
  const myId = host.join(me, token(), name, true)!;
  let peer: Peer | null = null, closed = false, retry: ReturnType<typeof setTimeout> | undefined;

  const listen = () => {
    if (closed) return;
    ev.net('connecting');
    peer = new Peer(peerId(code), options());
    peer.on('open', () => ev.net('online'));
    peer.on('connection', accept);
    peer.on('disconnected', () => {
      // I collegamenti già aperti restano vivi; senza il servizio non entrano però nuovi amici.
      if (closed || peer!.destroyed) return;
      ev.net('connecting');
      clearTimeout(retry);
      retry = setTimeout(() => { if (!closed && peer && !peer.destroyed && peer.disconnected) peer.reconnect(); }, 3000);
    });
    peer.on('error', (e) => {
      if (closed) return;
      if (peer!.destroyed) {
        // Dopo un ricaricamento il servizio può tenere occupato il codice per un po'.
        ev.net('offline', e.type === 'unavailable-id' ? 'Sto riaprendo la stanza…' : 'Servizio di collegamento non raggiungibile, riprovo…');
        clearTimeout(retry);
        retry = setTimeout(listen, 4000);
      }
    });
  };
  const accept = (c: DataConnection) => {
    let id: string | null = null;
    const link: Link = { send: (m) => { if (c.open) c.send(m); }, close: () => setTimeout(() => c.close(), 300) };
    c.on('data', (d) => {
      const m = d as ToHost;
      if (id) host.receive(id, m);
      else if (m?.t === 'hello') id = host.join(link, m.token, m.name);
    });
    const gone = () => { if (id) host.left(id, link); };
    c.on('close', gone); c.on('error', gone);
  };
  listen();
  return {
    host,
    send: (m) => host.receive(myId, m),
    leave() { closed = true; clearTimeout(retry); host.stop(); setTimeout(() => peer?.destroy(), 400); forgetRoom(); },
  };
}

/** Entra nella stanza di un amico e si ricollega da solo se la linea cade. */
export function joinRoom(code: string, name: string, ev: Events): Session {
  let peer: Peer | null = null, conn: DataConnection | null = null, closed = false, heard = 0;
  let retry: ReturnType<typeof setTimeout> | undefined;

  const again = (text: string) => {
    if (closed) return;
    ev.net('offline', text);
    clearTimeout(retry);
    retry = setTimeout(connect, 2500);
  };
  const connect = () => {
    if (closed) return;
    peer?.destroy();
    ev.net('connecting');
    const p = (peer = new Peer(options()));
    heard = Date.now();
    p.on('open', () => {
      const c = (conn = p.connect(peerId(code), { reliable: true }));
      c.on('open', () => c.send({ t: 'hello', token: token(), name } satisfies ToHost));
      c.on('data', (d) => {
        const m = d as ToClient;
        heard = Date.now();
        if (m.t === 'refused') { closed = true; ev.net('refused', m.text); setTimeout(() => p.destroy(), 200); return; }
        ev.net('online');
        if (m.t !== 'pong') ev.message(m);
      });
      c.on('close', () => { if (peer === p) again('Collegamento perso, riprovo…'); });
    });
    p.on('error', (e) => {
      if (peer !== p) return;
      again(e.type === 'peer-unavailable' ? 'Nessuno sta ospitando questa stanza in questo momento, riprovo…' : 'Collegamento non riuscito, riprovo…');
    });
  };
  const beat = setInterval(() => {
    if (closed) return;
    if (conn?.open) conn.send({ t: 'ping' } satisfies ToHost);
    if (Date.now() - heard > 20000) { heard = Date.now(); again('Chi ospita non risponde, riprovo…'); }
  }, 5000);
  connect();
  return {
    host: null,
    send: (m) => { if (conn?.open) conn.send(m); },
    leave() { closed = true; clearInterval(beat); clearTimeout(retry); peer?.destroy(); },
  };
}
