import { inviteLink, type NetState, type Session } from '../net/session';
import { MAX_PLAYERS, type Lobby } from '../net/protocol';
import type { ChatLine } from './App';
import { COLORS } from './text';
import { Icon } from './icons';
import { MatchSettings } from './Settings';
import { Chat } from './Chat';

export interface Shared {
  session: Session; lobby: Lobby; me: string; net: { s: NetState; text?: string }; chat: ChatLine[];
  reacts: Record<string, { id: number; e: number }>;
  say: (t: string) => void; leave: () => void;
}

export function Room({ session, lobby, me, net, chat, say, leave }: Shared) {
  const { host } = session, mine = lobby.seats.find((s) => s.id === me), link = inviteLink(lobby.code);
  const share = async () => {
    try {
      if (navigator.share && matchMedia('(pointer: coarse)').matches) await navigator.share({ title: 'Nembora', text: 'Giochiamo a Nembora?', url: link });
      else { await navigator.clipboard.writeText(link); say('Link copiato'); }
    } catch (e) { if ((e as Error).name !== 'AbortError') say('Copia il link a mano dal riquadro'); }
  };
  return (
    <main class="stanza">
      <header><h1>Nembora</h1><button onClick={leave}><Icon n="esci" size={18} />{host ? 'Chiudi la stanza' : 'Esci'}</button></header>
      <div class="colonne">
        <div class="pila">
        <section class="foglio">
          <h2>Giocatori <small>{lobby.seats.length} di {MAX_PLAYERS}</small></h2>
          <ul class="posti">
            {lobby.seats.map((s) => (
              <li key={s.id}>
                <i class="pedina" style={{ background: COLORS[s.color].hex }} />
                <b>{s.name}</b><span>{s.bot ? 'bot' : s.host ? 'ospita' : ''}{s.id === me ? (s.host ? ', tu' : 'tu') : ''}</span>
                {host && !s.host && <button class="icona" aria-label={`Togli ${s.name}`} onClick={() => host.remove(s.id)}><Icon n="chiudi" size={18} /></button>}
              </li>
            ))}
          </ul>
          {mine && (
            <div class="colori" role="group" aria-label="Il tuo colore">
              {COLORS.map((c, i) => {
                const taken = lobby.seats.some((s) => s.color === i && s.id !== me);
                return <button key={i} title={c.name} aria-label={c.name} aria-pressed={i === mine.color} disabled={taken} style={{ background: c.hex }} onClick={() => session.send({ t: 'profile', name: mine.name, color: i })} />;
              })}
            </div>
          )}
          <div class="invito">
            <input readOnly value={link} aria-label="Link d’invito" onFocus={(e) => e.currentTarget.select()} />
            <button onClick={share}><Icon n="link" size={18} />Invita</button>
          </div>
          {net.s !== 'online' && <p class="nota">{net.text ?? 'Apro la stanza agli amici…'}</p>}
          {host ? (
            <div class="riga">
              <button onClick={() => host.addBot()} disabled={lobby.seats.length >= MAX_PLAYERS}>Aggiungi un bot</button>
              <button class="primario" disabled={lobby.seats.length < 2} onClick={() => host.start()}>Inizia</button>
            </div>
          ) : <p class="nota">Aspettiamo che chi ospita inizi la partita.</p>}
          {host && <p class="nota">La partita gira nella tua scheda: tienila aperta finché giocate.</p>}
        </section>
        <section class="foglio"><Chat chat={chat} session={session} /></section>
        </div>
        <section class="foglio"><h2>Impostazioni</h2><MatchSettings s={lobby.settings} isHost={!!host} inGame={false} players={lobby.seats.length} onChange={(s) => host?.setSettings(s)} /></section>
      </div>
    </main>
  );
}
