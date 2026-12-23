import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import type { ComponentChildren } from 'preact';
import { RES, type Action, type Bag, type Card, type Res, type View } from '../game/types';
import { bag, BREATH_COST, canAct, COST, has, legalFari, legalOsservatori, legalPonti, LIMIT, rate, stormVictims, total } from '../game/engine';
import { BoardScene, type Pick } from '../view/scene';
import type { Table } from './App';
import type { Shared } from './Room';
import type { Prefs } from './prefs';
import { CARD_INFO, COLORS, logText, OBJ_INFO, RES_NAME } from './text';
import { Icon, ResIcon, type IconName } from './icons';
import { SettingsSheet } from './Settings';
import { play } from './sound';

type Build = 'ponte' | 'faro' | 'osservatorio';
type Sheet = 'impostazioni' | 'scambio' | 'carte' | 'soffio' | 'aiuto' | 'levante' | null;
const BUILD_NAME: Record<Build, string> = { ponte: 'Ponte', faro: 'Faro', osservatorio: 'Osservatorio' };

export function GameScreen(p: Shared & { table: Table; prefs: Prefs; setPrefs: (p: Prefs) => void }) {
  const { table, session, prefs, lobby } = p, { view: v, board } = table, me = v.me, mine = v.players[v.you];
  const canvas = useRef<HTMLCanvasElement>(null), scene = useRef<BoardScene | null>(null);
  const [mode, setMode] = useState<Build | null>(null);
  const [sheet, setSheet] = useState<Sheet>(null);
  const [stormHex, setStormHex] = useState(-1);
  const [side, setSide] = useState(false);
  const act = (a: Action) => session.send({ t: 'act', a });
  const active = !!mine && canAct(v, mine), myTurn = v.current === v.you;
  const setup = v.phase === 'setup' && myTurn, storming = v.phase === 'storm' && myTurn;

  // ---------- Mappa 3D ----------
  useEffect(() => {
    const s = (scene.current = new BoardScene(canvas.current!, prefs.quality, prefs.calm));
    if (import.meta.env.DEV) (window as unknown as { scena: BoardScene }).scena = s;
    s.setBoard(board); s.update(v);
    return () => { s.dispose(); scene.current = null; };
  }, [board, prefs.quality, prefs.calm]);
  useEffect(() => scene.current?.update(v), [v]);

  const picks = useMemo<Pick>(() => {
    if (setup) return v.setupVertex < 0 ? { kind: 'v', ids: legalFari(board, v, v.you, true) } : { kind: 'e', ids: legalPonti(board, v, v.you, v.setupVertex) };
    if (storming) return { kind: 'h', ids: board.hexes.map((_, i) => i).filter((i) => i !== v.storm) };
    if (!active || !mode) return null;
    if (mode === 'ponte') return { kind: 'e', ids: legalPonti(board, v, v.you) };
    return { kind: 'v', ids: mode === 'faro' ? legalFari(board, v, v.you) : legalOsservatori(v, v.you) };
  }, [v, mode, board]);
  useEffect(() => {
    const s = scene.current;
    if (!s) return;
    s.setPicks(picks);
    s.onPick = (kind, id) => {
      if (kind === 'h') {
        const vs = stormVictims(board, v, id, v.you).filter((q) => v.players[q].handCount > 0);
        if (vs.length < 2) act({ t: 'storm', hex: id, victim: vs[0] ?? -1 }); else setStormHex(id);
      } else if (kind === 'e') { act({ t: 'ponte', e: id }); if (!setup && (me?.freeBridges ?? 0) < 2) setMode(null); }
      else { act({ t: setup || mode === 'faro' ? 'faro' : 'osservatorio', v: id }); setMode(null); }
    };
  }, [picks, prefs.quality, prefs.calm, board]);
  useEffect(() => { if (!active) { setMode(null); setSheet((s) => (s === 'scambio' || s === 'soffio' || s === 'levante' ? null : s)); } }, [active]);
  useEffect(() => { if (!storming) setStormHex(-1); }, [storming]);
  useEffect(() => { if ((me?.freeBridges ?? 0) > 0) setMode('ponte'); }, [me?.freeBridges]);
  useEffect(() => { const esc = (e: KeyboardEvent) => { if (e.key === 'Escape') { setMode(null); setSheet(null); setStormHex(-1); } }; addEventListener('keydown', esc); return () => removeEventListener('keydown', esc); }, []);

  // ---------- Suoni ed effetti dal registro ----------
  const heard = useRef(v.log.at(-1)?.id ?? 0);
  useEffect(() => {
    const fresh = v.log.filter((e) => e.id > heard.current);
    heard.current = Math.max(heard.current, v.log.at(-1)?.id ?? 0);
    for (const e of fresh) {
      if (e.k === 'dadi') { play('dadi'); scene.current?.pulse(e.dice![0] + e.dice![1], v.storm); }
      else if (e.k === 'produce' && e.p === v.you) play('risorse');
      else if (e.k === 'faro' || e.k === 'ponte' || e.k === 'osservatorio') play('costruisci');
      else if (e.k === 'tempesta') play('tempesta');
      else if (e.k === 'scambio') play('scambio');
      else if (e.k === 'vince') play('vince');
    }
  }, [v]);
  const mustMove = v.phase !== 'over' && (v.phase === 'discard' ? !!mine?.mustDiscard : v.phase === 'main' && v.simultaneous ? active : myTurn);
  useEffect(() => { if (mustMove) play('turno'); }, [mustMove]);

  const status = v.phase === 'setup' ? (setup ? (v.setupVertex < 0 ? 'Scegli dove posare un faro' : 'Ora scegli il ponte') : `${v.players[v.current].name} sta posando il faro`)
    : v.phase === 'roll' ? (myTurn ? 'Tocca a te tirare i dadi' : `${v.players[v.current].name} tira i dadi`)
      : v.phase === 'discard' ? 'Tempesta! Chi ha troppe risorse ne scarta metà'
        : v.phase === 'storm' ? (myTurn ? 'Scegli dove spostare la tempesta' : `${v.players[v.current].name} sposta la tempesta`)
          : v.phase === 'over' ? 'Partita finita'
            : v.simultaneous ? (active ? 'Tutti insieme: costruisci e scambia' : `Pronto. Mancano ${v.players.filter((q) => !q.ready).length} giocatori`)
              : myTurn ? 'È il tuo turno' : `Turno di ${v.players[v.current].name}`;
  const canBuild = (b: Build) => {
    if (!active || !me) return false;
    if (b === 'ponte') return mine.bridgesLeft > 0 && (me.freeBridges > 0 || has(me.hand, COST.ponte)) && legalPonti(board, v, v.you).length > 0;
    if (b === 'faro') return mine.farosLeft > 0 && has(me.hand, COST.faro) && legalFari(board, v, v.you).length > 0;
    return mine.ossLeft > 0 && has(me.hand, COST.osservatorio) && legalOsservatori(v, v.you).length > 0;
  };

  return (
    <div class="gioco">
      <div class="mappa"><canvas ref={canvas} aria-label="Mappa dell’arcipelago" /></div>

      <ol class="giocatori" aria-label="Giocatori">
        {v.players.map((q) => {
          const seat = table.seats.find((s) => s.id === table.order[q.id]), c = COLORS[q.color];
          const turn = v.phase !== 'over' && (v.simultaneous && v.phase === 'main' ? !q.ready : q.id === v.current);
          return (
            <li key={q.id} class={(turn ? 'tocca ' : '') + (q.id === v.you ? 'io ' : '') + (seat && !seat.online ? 'assente' : '')} style={{ '--c': c.hex, '--i': c.ink }}>
              <span class="punti" title="Punti">{q.id === v.you && me ? me.points : q.points}</span>
              <span class="nome">{q.name}</span>
              <span class="conti" title="Risorse, carte Vento e soffi">
                <span class="mazzetto">{q.handCount}</span><span class="mazzetto vento">{q.cardCount}</span><span class="soffi">{q.breath}</span>
              </span>
            </li>
          );
        })}
      </ol>

      <div class="stato">
        <Dice d={v.dice} />
        <p role="status">{status}</p>
        <Clock endsAt={v.phase === 'over' ? null : table.endsAt} />
      </div>

      {v.objectives.length > 0 && (
        <ul class="obiettivi" aria-label="Obiettivi, 2 punti ciascuno">
          {v.objectives.map((o) => {
            const h = o.holder >= 0 ? v.players[o.holder] : null;
            return <li key={o.id} title={OBJ_INFO[o.id].text} style={h ? { '--c': COLORS[h.color].hex } : {}} class={h ? 'preso' : ''}><b>{OBJ_INFO[o.id].name}</b><span>{h ? `${h.id === v.you ? 'Tuo' : h.name}, ${o.value}` : OBJ_INFO[o.id].text}</span></li>;
          })}
        </ul>
      )}

      <nav class="strumenti">
        <Tool n="impostazioni" label="Impostazioni" onClick={() => setSheet('impostazioni')} />
        <Tool n="chat" label="Registro e chat" onClick={() => setSide(!side)} />
        <Tool n="centra" label="Centra la mappa" onClick={() => scene.current?.fit()} />
        <Tool n="aiuto" label="Regole" onClick={() => setSheet('aiuto')} />
      </nav>

      {side && <Side {...p} v={v} onClose={() => setSide(false)} />}
      <Trades v={v} act={act} active={active} />
      {p.net.s !== 'online' && !session.host && <p class="linea">{p.net.text ?? 'Mi ricollego…'}</p>}

      {me && mine && (
        <div class="plancia" style={{ '--c': COLORS[mine.color].hex }}>
          <div class="mano" aria-label="Le tue risorse">
            {RES.map((r) => <div key={r} class={'risorsa' + (me.hand[r] ? '' : ' vuota')} title={RES_NAME[r]}><ResIcon r={r} size={26} /><b key={me.hand[r]}>{me.hand[r]}</b><span>{RES_NAME[r]}</span></div>)}
          </div>
          <div class="comandi">
            {(['ponte', 'faro', 'osservatorio'] as Build[]).map((b) => (
              <button key={b} class={'costruisci' + (mode === b ? ' scelto' : '')} disabled={!canBuild(b)} aria-pressed={mode === b} onClick={() => setMode(mode === b ? null : b)}>
                <Icon n={b} /><span>{BUILD_NAME[b]}</span><Cost c={b === 'ponte' && me.freeBridges ? {} : COST[b]} />
              </button>
            ))}
            <button class="costruisci" onClick={() => setSheet('carte')}>
              <Icon n="vento" /><span>Vento {me.cards.length + me.fresh.length > 0 && `(${me.cards.length + me.fresh.length})`}</span><Cost c={COST.vento} />
            </button>
            <button class="costruisci" disabled={!active} onClick={() => setSheet('scambio')}><Icon n="scambio" /><span>Scambia</span></button>
            <button class="costruisci" disabled={!active || mine.breath < BREATH_COST} onClick={() => setSheet('soffio')} title="Quando non produci nulla ricevi un soffio">
              <span class="pallini">{Array.from({ length: BREATH_COST }, (_, i) => <i key={i} class={i < mine.breath ? 'pieno' : ''} />)}</span><span>Soffi {mine.breath}</span>
            </button>
            {v.phase === 'roll' && myTurn ? <button class="primario grande" onClick={() => act({ t: 'roll' })}>Tira i dadi</button>
              : v.phase === 'main' && v.simultaneous && !active ? <button class="grande" onClick={() => act({ t: 'unready' })}>Aspetta, non ho finito</button>
                : <button class="primario grande" disabled={!active} onClick={() => act({ t: 'end' })}>{v.simultaneous ? 'Sono pronto' : 'Fine turno'}</button>}
          </div>
        </div>
      )}

      {sheet === 'impostazioni' && <SettingsSheet settings={v.nextSettings ?? lobby.settings} isHost={!!session.host} onSettings={(s) => session.host?.setSettings(s)} prefs={prefs} setPrefs={p.setPrefs} onLeave={p.leave} onClose={() => setSheet(null)} />}
      {sheet === 'aiuto' && <Help v={v} onClose={() => setSheet(null)} />}
      {sheet === 'scambio' && me && <TradeSheet v={v} hand={me.hand} rates={bag(Object.fromEntries(RES.map((r) => [r, rate(board, v, v.you, r)])))} act={act} onClose={() => setSheet(null)} />}
      {sheet === 'soffio' && <Modal title="Usa 3 soffi" onClose={() => setSheet(null)}><p>Scegli la risorsa da prendere.</p><div class="riga">{RES.map((r) => <button key={r} disabled={!v.bank[r]} onClick={() => { act({ t: 'breath', res: r }); setSheet(null); }}><ResIcon r={r} />{RES_NAME[r]}</button>)}</div></Modal>}
      {sheet === 'levante' && <Levante v={v} onClose={() => setSheet(null)} act={act} />}
      {sheet === 'carte' && me && (
        <Modal title="Carte Vento" onClose={() => setSheet(null)}>
          {me.cards.length + me.fresh.length === 0 && <p>Non hai ancora carte. Comprane una per 1 cristallo e 1 miele.</p>}
          <ul class="carte">
            {[...me.cards.map((c) => [c, false] as const), ...me.fresh.map((c) => [c, true] as const)].map(([c, fresh], i) => (
              <li key={i}><Icon n="vento" size={28} /><b>{CARD_INFO[c].name}</b><p>{CARD_INFO[c].text}</p>
                {c !== 'reliquia' && <button disabled={fresh || !active || me.cardPlayed} onClick={() => { if (c === 'levante') setSheet('levante'); else { act({ t: 'card', card: c as Card }); setSheet(null); } }}>{fresh ? 'Dal prossimo turno' : 'Gioca'}</button>}</li>
            ))}
          </ul>
          {me.cardPlayed && <p class="nota">Hai già giocato una carta in questo turno.</p>}
          <button class="primario" disabled={!active || !v.deckCount || !has(me.hand, COST.vento)} onClick={() => act({ t: 'buy' })}>Compra una carta <Cost c={COST.vento} /></button>
          <p class="nota">Nel mazzo ne restano {v.deckCount}.</p>
        </Modal>
      )}
      {v.phase === 'discard' && !!mine?.mustDiscard && me && <Discard hand={me.hand} n={mine.mustDiscard} act={act} />}
      {stormHex >= 0 && storming && (
        <Modal title="A chi prendi una risorsa?" onClose={() => setStormHex(-1)}>
          <div class="riga">{stormVictims(board, v, stormHex, v.you).filter((q) => v.players[q].handCount).map((q) => <button key={q} onClick={() => { act({ t: 'storm', hex: stormHex, victim: q }); setStormHex(-1); }}><i class="pedina" style={{ background: COLORS[v.players[q].color].hex }} />{v.players[q].name}</button>)}</div>
        </Modal>
      )}
      {v.phase === 'over' && (
        <div class="velo finale"><section class="foglio" role="dialog" aria-label="Fine partita">
          <h2>{v.winner === v.you ? 'Hai vinto!' : `Vince ${v.players[v.winner].name}`}</h2>
          <ol class="classifica">{[...v.players].sort((a, b) => b.points - a.points).map((q) => <li key={q.id}><i class="pedina" style={{ background: COLORS[q.color].hex }} /><span>{q.name}</span><b>{q.points}</b></li>)}</ol>
          <div class="riga">{session.host ? <button class="primario" onClick={() => session.host!.backToRoom()}>Nuova partita</button> : <p class="nota">Chi ospita può avviarne un’altra.</p>}<button onClick={p.leave}>Esci</button></div>
        </section></div>
      )}
    </div>
  );
}

const Tool = (p: { n: IconName; label: string; onClick: () => void }) => <button class="icona" aria-label={p.label} title={p.label} onClick={p.onClick}><Icon n={p.n} /></button>;
const Cost = ({ c }: { c: Partial<Bag> }) => <span class="costo">{RES.flatMap((r) => Array.from({ length: c[r] ?? 0 }, (_, i) => <ResIcon key={r + i} r={r} size={14} />))}</span>;

function Modal(p: { title: string; onClose?: () => void; children: ComponentChildren }) {
  return (
    <div class="velo" onClick={(e) => e.target === e.currentTarget && p.onClose?.()}>
      <section class="foglio" role="dialog" aria-label={p.title}>
        <header><h2>{p.title}</h2>{p.onClose && <button class="icona" aria-label="Chiudi" onClick={p.onClose}><Icon n="chiudi" /></button>}</header>
        {p.children}
      </section>
    </div>
  );
}

const PIPS = [[], [4], [0, 8], [0, 4, 8], [0, 2, 6, 8], [0, 2, 4, 6, 8], [0, 2, 3, 5, 6, 8]];
function Dice({ d }: { d: [number, number] | null }) {
  if (!d) return null;
  return <div class="dadi" key={d.join()} aria-label={`Dadi: ${d[0] + d[1]}`}>{d.map((n, i) => <span key={i} class="dado">{Array.from({ length: 9 }, (_, k) => <i key={k} class={PIPS[n].includes(k) ? 'on' : ''} />)}</span>)}<b>{d[0] + d[1]}</b></div>;
}

function Clock({ endsAt }: { endsAt: number | null }) {
  const [, tick] = useState(0);
  useEffect(() => { if (endsAt === null) return; const t = setInterval(() => tick((x) => x + 1), 500); return () => clearInterval(t); }, [endsAt === null]);
  if (endsAt === null) return null;
  const s = Math.max(0, Math.ceil((endsAt - Date.now()) / 1000));
  return <span class={'orologio' + (s <= 10 ? ' poco' : '')}>{Math.floor(s / 60)}:{String(s % 60).padStart(2, '0')}</span>;
}

function Stepper({ value, max, r, onChange }: { value: number; max: number; r: Res; onChange: (n: number) => void }) {
  return (
    <div class="passi"><ResIcon r={r} size={24} />
      <button type="button" aria-label={`Meno ${RES_NAME[r]}`} disabled={value <= 0} onClick={() => onChange(value - 1)}>−</button><b>{value}</b>
      <button type="button" aria-label={`Più ${RES_NAME[r]}`} disabled={value >= max} onClick={() => onChange(value + 1)}>+</button>
    </div>
  );
}

function Discard({ hand, n, act }: { hand: Bag; n: number; act: (a: Action) => void }) {
  const [b, set] = useState(bag);
  return (
    <Modal title={`Scarta ${n} risorse`}>
      <p>La tempesta ha colpito e hai troppe risorse in mano.</p>
      <div class="passi-lista">{RES.map((r) => <Stepper key={r} r={r} value={b[r]} max={total(b) >= n ? b[r] : hand[r]} onChange={(x) => set({ ...b, [r]: x })} />)}</div>
      <button class="primario" disabled={total(b) !== n} onClick={() => act({ t: 'discard', bag: b })}>Scarta {total(b)} di {n}</button>
    </Modal>
  );
}

function Levante({ v, act, onClose }: { v: View; act: (a: Action) => void; onClose: () => void }) {
  const [b, set] = useState(bag);
  const list = RES.flatMap((r) => Array<Res>(b[r]).fill(r));
  return (
    <Modal title="Levante" onClose={onClose}><p>Prendi due risorse dal deposito.</p>
      <div class="passi-lista">{RES.map((r) => <Stepper key={r} r={r} value={b[r]} max={list.length >= 2 ? b[r] : v.bank[r]} onChange={(x) => set({ ...b, [r]: x })} />)}</div>
      <button class="primario" disabled={list.length !== 2} onClick={() => { act({ t: 'card', card: 'levante', res: list }); onClose(); }}>Prendi</button>
    </Modal>
  );
}

function TradeSheet({ v, hand, rates, act, onClose }: { v: View; hand: Bag; rates: Bag; act: (a: Action) => void; onClose: () => void }) {
  const [give, setGive] = useState(bag), [get, setGet] = useState(bag);
  const g = RES.filter((r) => give[r]), w = RES.filter((r) => get[r]);
  const ok = g.length > 0 && w.length > 0;
  const bank = g.length === 1 && w.length === 1 && total(get) === 1 && give[g[0]] === rates[g[0]] && v.bank[w[0]] > 0;
  return (
    <Modal title="Scambia" onClose={onClose}>
      <div class="scambio">
        <div><h3>Dai</h3>{RES.map((r) => <Stepper key={r} r={r} value={give[r]} max={get[r] ? 0 : hand[r]} onChange={(x) => setGive({ ...give, [r]: x })} />)}</div>
        <div><h3>Ricevi</h3>{RES.map((r) => <Stepper key={r} r={r} value={get[r]} max={give[r] ? 0 : 9} onChange={(x) => setGet({ ...get, [r]: x })} />)}</div>
      </div>
      <p class="nota">Con il deposito dai: {RES.map((r) => `${rates[r]} ${RES_NAME[r].toLowerCase()}`).join(', ')} per 1 risorsa a scelta.</p>
      <div class="riga">
        <button class="primario" disabled={!ok} onClick={() => { act({ t: 'offer', give, get }); onClose(); }}>Proponi a tutti</button>
        <button disabled={!bank} onClick={() => { act({ t: 'bank', give: g[0], get: w[0] }); onClose(); }}>Cambia al deposito</button>
      </div>
    </Modal>
  );
}

const BagView = ({ b }: { b: Bag }) => <span class="sacca">{RES.filter((r) => b[r]).map((r) => <span key={r}>{b[r]}<ResIcon r={r} size={18} /></span>)}</span>;
function Trades({ v, act, active }: { v: View; act: (a: Action) => void; active: boolean }) {
  // Le offerte già rifiutate spariscono, così in dieci non si riempie lo schermo.
  const list = v.trades.filter((t) => v.you >= 0 && !t.no.includes(v.you));
  if (!list.length || !v.me) return null;
  return (
    <ul class="offerte" aria-label="Offerte di scambio">
      {list.map((t) => {
        const own = t.from === v.you, q = v.players[t.from], said = t.yes.includes(v.you);
        return (
          <li key={t.id} style={{ '--c': COLORS[q.color].hex }}>
            <b>{own ? 'La tua offerta' : q.name}</b>
            <div class="patto"><span>{own ? 'dai' : 'ricevi'} <BagView b={t.give} /></span><span>{own ? 'per' : 'dai'} <BagView b={t.get} /></span></div>
            {own ? <div class="riga">{t.yes.map((y) => <button key={y} class="primario" disabled={!active} onClick={() => act({ t: 'confirm', id: t.id, with: y })}>Scambia con {v.players[y].name}</button>)}
              {!t.yes.length && <span class="nota">{t.no.length >= v.players.length - 1 ? 'Nessuno accetta' : 'Aspetto risposte'}</span>}<button onClick={() => act({ t: 'cancel', id: t.id })}>Ritira</button></div>
              : said ? <span class="nota">Hai accettato, decide {q.name}</span>
                : <div class="riga"><button class="primario" disabled={!has(v.me!.hand, t.get)} onClick={() => act({ t: 'answer', id: t.id, yes: true })}>Accetta</button><button onClick={() => act({ t: 'answer', id: t.id, yes: false })}>Rifiuta</button></div>}
          </li>
        );
      })}
    </ul>
  );
}

function Side({ v, chat, session, onClose }: Shared & { v: View; onClose: () => void }) {
  const [text, setText] = useState(''), end = useRef<HTMLLIElement>(null);
  useEffect(() => end.current?.scrollIntoView({ block: 'nearest' }), [v.log.at(-1)?.id, chat.length]);
  return (
    <aside class="fianco">
      <header><h2>Registro</h2><button class="icona" aria-label="Chiudi" onClick={onClose}><Icon n="chiudi" size={18} /></button></header>
      <ul>{v.log.map((e) => <li key={e.id}>{e.p !== undefined && <i class="pedina" style={{ background: COLORS[v.players[e.p].color].hex }} />}{logText(e, v)}</li>)}</ul>
      <h2>Chat</h2>
      <ul>{chat.map((c) => <li key={c.id}><i class="pedina" style={{ background: COLORS[c.color].hex }} /><span><b>{c.from}</b> {c.text}</span></li>)}<li ref={end} /></ul>
      <form onSubmit={(e) => { e.preventDefault(); if (text.trim()) session.send({ t: 'chat', text }); setText(''); }}><input value={text} maxLength={200} placeholder="Scrivi a tutti" aria-label="Messaggio" onInput={(e) => setText(e.currentTarget.value)} /><button>Invia</button></form>
    </aside>
  );
}

function Help({ v, onClose }: { v: View; onClose: () => void }) {
  return (
    <Modal title="Come si gioca" onClose={onClose}>
      <div class="regole">
        <p>Vince chi arriva per primo a <b>{v.settings.target} punti</b>. Un faro vale 1, un osservatorio 2, ogni obiettivo 2, ogni reliquia 1.</p>
        <p><b>Produzione.</b> Quando esce il numero di un’isola, ogni faro sui suoi angoli dà 1 risorsa e ogni osservatorio 2. Se non ricevi nulla prendi un soffio: 3 soffi valgono una risorsa a scelta.</p>
        <p><b>Costruzione.</b> I fari vanno collegati ai tuoi ponti e distano almeno due ponti l’uno dall’altro. Hai {LIMIT.ponte} ponti, {LIMIT.faro} fari e {LIMIT.osservatorio} osservatori.</p>
        <ul class="listino">{(['ponte', 'faro', 'osservatorio', 'vento'] as const).map((k) => <li key={k}><Icon n={k} /><span>{k === 'vento' ? 'Carta Vento' : BUILD_NAME[k]}</span><Cost c={COST[k]} /></li>)}</ul>
        <p><b>Tempesta.</b> Con un 7 chi ha più di {v.settings.handLimit} risorse ne scarta metà. Chi ha tirato sposta la tempesta: l’isola colpita non produce e uno dei vicini perde una risorsa, ma guadagna un soffio.</p>
        {v.objectives.length > 0 && <><p><b>Obiettivi di questa partita.</b> Chi li detiene li perde solo se viene superato.</p>
          <ul>{v.objectives.map((o) => <li key={o.id}><b>{OBJ_INFO[o.id].name}:</b> {OBJ_INFO[o.id].text.toLowerCase()}. {o.holder >= 0 ? `Ora è di ${v.players[o.holder].name} (${o.value}).` : 'Ancora libero.'}</li>)}</ul></>}
        <p><b>Scambi.</b> Proponi uno scambio a tutti, oppure usa il deposito: 4 per 1, meglio se hai un faro accanto a una mongolfiera.</p>
        <p><b>Turni simultanei.</b> Si tira una volta per giro e poi giocano tutti insieme. La vittoria si controlla a fine giro e vince il punteggio più alto; in parità si gioca ancora.</p>
      </div>
    </Modal>
  );
}
