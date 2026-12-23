import { useEffect, useRef, useState } from 'preact/hooks';
import type { LogEntry, View } from '../game/types';
import type { Session } from '../net/session';
import type { ChatLine } from './App';
import { COLORS, logText } from './text';

function useBottom(dep: unknown) {
  const ref = useRef<HTMLUListElement>(null);
  useEffect(() => { if (ref.current) ref.current.scrollTop = ref.current.scrollHeight; }, [dep]);
  return ref;
}
const Dot = ({ c }: { c: number }) => <i class="pedina" style={{ background: COLORS[c].hex }} />;

export function Chat({ chat, session }: { chat: ChatLine[]; session: Session }) {
  const [text, setText] = useState(''), list = useBottom(chat.length);
  return (
    <div class="chat">
      <h2>Chat</h2>
      <ul ref={list} aria-live="polite">
        {!chat.length && <li class="nota">Scrivi qualcosa: lo leggono tutti i giocatori della stanza.</li>}
        {chat.map((c) => <li key={c.id}><Dot c={c.color} /><span><b>{c.from}</b> {c.text}</span></li>)}
      </ul>
      <form onSubmit={(e) => { e.preventDefault(); if (text.trim()) session.send({ t: 'chat', text }); setText(''); }}>
        <input value={text} maxLength={200} placeholder="Scrivi a tutti" aria-label="Messaggio" onInput={(e) => setText(e.currentTarget.value)} /><button>Invia</button>
      </form>
    </div>
  );
}

/** Il registro: ogni riga con un luogo si può toccare per vederlo sulla mappa. */
export function Log({ v, onShow }: { v: View; onShow: (e: LogEntry) => void }) {
  const list = useBottom(v.log.at(-1)?.id);
  return (
    <div class="registro">
      <h2>Cosa succede</h2>
      <ul ref={list}>
        {v.log.map((e) => (
          <li key={e.id} class={e.k === 'dadi' ? 'giro' : ''}>
            {e.p !== undefined && <Dot c={v.players[e.p].color} />}
            {e.at ? <button onClick={() => onShow(e)}>{logText(e, v)}</button> : <span>{logText(e, v)}</span>}
          </li>
        ))}
      </ul>
    </div>
  );
}
