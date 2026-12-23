import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import type { ComponentChildren } from 'preact';
import { isRes, RES, type LogEntry, type Action, type Bag, type Card, type Res, type View } from '../game/types';
import { bag, BREATH_COST, canAct, COST, has, legalFari, legalOsservatori, legalLinks, isLand, LIMIT, rate, stormVictims, total } from '../game/engine';
import { BoardScene, type Pick, type Place } from '../view/scene';
import type { Table } from './App';
import type { Shared } from './Room';
import type { Prefs } from './prefs';
import { cardInfo, COLORS, logText, objInfo } from './text';
import { REACTIONS } from '../net/protocol';
import { Cost, Icon, ResIcon, type IconName } from './icons';
import { bagText, getWorld, landName, piece, resName, seaName } from './skin';
import { hideTip, showTipAt, Tip } from './tip';
import { Chat, Log } from './Chat';
import { pips } from '../game/board';
import { SettingsSheet } from './Settings';
import { play, setTension } from './sound';
import { missingFor, waysToGet, type Way } from '../game/suggest';

type Build = 'ponte' | 'nave' | 'faro' | 'osservatorio';
type Sheet = 'impostazioni' | 'scambio' | 'soffio' | 'aiuto' | 'levante' | null;
const ICONS: Record<'nembora' | 'classica', Record<Build, IconName>> = {
  nembora: { ponte: 'ponte', nave: 'aeronave', faro: 'faro', osservatorio: 'osservatorio' },
  classica: { ponte: 'strada', nave: 'nave', faro: 'borgo', osservatorio: 'castello' },
};
const buildName = (b: Build) => piece(b).name;
const buildText = (b: Build) => ({
  ponte: `Collega due punti vicini, lungo la terra. Serve ad arrivare dove vuoi il prossimo ${buildName('faro').toLowerCase()}.`,
  nave: 'Prosegue il tuo percorso in mare aperto. Se arrivi accanto alla nebbia scopri l’isola: ricevi 2 delle sue risorse e un soffio, e lì ogni edificio raccoglie 1 risorsa in più.',
  faro: 'Vale 1 punto e raccoglie 1 risorsa da ogni terra che tocca. Va in fondo a un tuo collegamento.',
  osservatorio: `Prende il posto di ${piece('faro').un}: vale 2 punti e raccoglie il doppio.`,
}[b]);

export function GameScreen(p: Shared & { table: Table; prefs: Prefs; setPrefs: (p: Prefs) => void }) {
  const { table, session, prefs, lobby } = p, { view: v, board } = table, me = v.me, mine = v.players[v.you];
  const canvas = useRef<HTMLCanvasElement>(null), scene = useRef<BoardScene | null>(null);
  const [mode, setMode] = useState<Build | null>(null);
  const [sheet, setSheet] = useState<Sheet>(null);
  const [stormHex, setStormHex] = useState(-1);
  const [side, setSide] = useState<'chat' | 'registro' | null>(null);
  const [seen, setSeen] = useState(p.chat.length);
  const [splash, setSplash] = useState(0);
  const [gain, setGain] = useState<{ id: number; bag: Partial<Bag> } | null>(null);
  const wide = useWide();
  const [want, setWant] = useState<Build | 'vento' | null>(null);
  const [skip, setSkip] = useState(-1);
  const [draft, setDraft] = useState<{ give: Bag; get: Bag } | null>(null);
  const act = (a: Action) => session.send({ t: 'act', a });
  const active = !!mine && canAct(v, mine), myTurn = v.current === v.you;
  const setup = v.phase === 'setup' && myTurn, storming = v.phase === 'storm' && myTurn;

  // ---------- Mappa 3D ----------
  useEffect(() => {
    const s = (scene.current = new BoardScene(canvas.current!, prefs.quality, prefs.calm));
    if (import.meta.env.DEV) (window as unknown as { scena: BoardScene }).scena = s;
    return () => { s.dispose(); scene.current = null; };
  }, [prefs.quality, prefs.calm]);
  const drawn = useRef<{ scene: BoardScene | null; game: number }>({ scene: null, game: -1 });
  useEffect(() => {
    const s = scene.current!, same = drawn.current.scene === s && drawn.current.game === table.gameId;
    drawn.current = { scene: s, game: table.gameId };
    s.setBoard(board, !same); s.update(v, true);
  }, [board, prefs.quality, prefs.calm]);
  useEffect(() => scene.current?.update(v), [v]);

  const describe = (q: Place) => {
    if (q.kind === 'd') {
      const r = board.docks[q.id].res;
      return { title: 'Scalo', text: `Con un tuo edificio su uno dei due punti collegati cambi ${r ? bagText({ [r]: 2 }) : '3 risorse uguali'} con 1 risorsa a scelta.` };
    }
    if (q.kind === 'v') {
      const o = v.players[v.owner[q.id]];
      return { title: `${buildName(v.level[q.id] === 2 ? 'osservatorio' : 'faro')} di ${o.id === v.you ? 'te' : o.name}`, text: `Vale ${v.level[q.id]} ${v.level[q.id] === 2 ? 'punti' : 'punto'} e raccoglie ${v.level[q.id]} per ogni terra che tocca.` };
    }
    const h = board.hexes[q.id], hit = q.id === v.storm ? 'La tempesta è qui: non produce.' : undefined;
    if (h.terrain === 'ignota') return { title: landName('ignota'), text: `Arriva qui accanto con ${piece('nave').un} per scoprirla: riceverai 2 delle sue risorse e un soffio.` };
    if (!isRes(h.terrain)) return { title: landName(h.terrain), text: 'Non produce nulla.', note: hit };
    const who = [...new Set(h.v.map((x) => v.owner[x]).filter((o) => o >= 0))].map((o) => (o === v.you ? 'tu' : v.players[o].name));
    return { title: `${landName(h.terrain)}, numero ${h.num}`, text: `Dà ${resName(h.terrain).toLowerCase()} quando i dadi fanno ${h.num} (${pips(h.num)} volte su 36). ${who.length ? 'Ne riceve: ' + who.join(', ') + '.' : 'Nessuno ha costruito qui.'}${board.far?.includes(q.id) ? ' Isola ricca: ogni edificio raccoglie 1 risorsa in più.' : ''}`, note: hit };
  };
  const hover = useRef({ key: '', timer: undefined as ReturnType<typeof setTimeout> | undefined });
  useEffect(() => {
    const s = scene.current;
    if (!s) return;
    s.onHover = (q, x, y, touch) => {
      const key = q ? q.kind + q.id : '';
      if (key === hover.current.key && !touch) return;
      hover.current.key = key; clearTimeout(hover.current.timer); hideTip();
      if (!q) return;
      const open = () => showTipAt(x, y - 14, describe(q));
      if (touch) { open(); hover.current.timer = setTimeout(hideTip, 4000); } else hover.current.timer = setTimeout(open, 450);
    };
  }, [v, board, prefs.quality, prefs.calm]);
  const showPlace = (e: LogEntry) => { if (e.at) { const q = v.players[e.p!]; scene.current?.ping(e.at, COLORS[q.color].hex, q.name); } };

  const picks = useMemo<Pick>(() => {
    if (setup) return v.setupVertex < 0 ? { kind: 'v', ids: legalFari(board, v, v.you, true) } : { kind: 'e', ids: legalLinks(board, v, v.you, undefined, v.setupVertex) };
    if (storming) return { kind: 'h', ids: board.hexes.map((_, i) => i).filter((i) => i !== v.storm && isLand(board, v, i)) };
    if (!active || !mode) return null;
    if (mode === 'ponte' || mode === 'nave') return { kind: 'e', ids: legalLinks(board, v, v.you, mode) };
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
  useEffect(() => { if (!active) { setMode(null); setWant(null); setSheet((s) => (s === 'scambio' || s === 'soffio' || s === 'levante' ? null : s)); } }, [active]);
  useEffect(() => { if (!storming) setStormHex(-1); }, [storming]);
  useEffect(() => { if ((me?.freeBridges ?? 0) > 0) setMode((m) => (m === 'nave' || !canBuild('ponte') ? 'nave' : 'ponte')); }, [me?.freeBridges]);
  useEffect(() => { const esc = (e: KeyboardEvent) => { if (e.key === 'Escape') { setMode(null); setSheet(null); setStormHex(-1); } }; addEventListener('keydown', esc); return () => removeEventListener('keydown', esc); }, []);

  // ---------- Suoni ed effetti dal registro ----------
  const heard = useRef(v.log.at(-1)?.id ?? 0);
  useEffect(() => {
    const fresh = v.log.filter((e) => e.id > heard.current);
    heard.current = Math.max(heard.current, v.log.at(-1)?.id ?? 0);
    for (const e of fresh) {
      if (e.k === 'dadi') { play('dadi'); const n = e.dice![0] + e.dice![1]; scene.current?.pulse(n, v.storm); scene.current?.harvest(n, v); }
      else if (e.k === 'produce' && e.p === v.you) { play('risorse'); setGain({ id: e.id, bag: e.bag! }); }
      else if (e.k === 'faro' || e.k === 'ponte' || e.k === 'nave' || e.k === 'osservatorio') play('costruisci');
      else if (e.k === 'scopri') { play('scambio'); if (e.p === v.you) setGain({ id: e.id, bag: e.bag! }); }
      else if (e.k === 'tempesta') play('tempesta');
      if (e.at && (e.p !== v.you || e.k === 'scopri')) showPlace(e);
      if (e.k === 'scambio') play('scambio');
      else if (e.k === 'vince') play('vince');
    }
  }, [v]);
  const mustMove = v.phase !== 'over' && (v.phase === 'discard' ? !!mine?.mustDiscard : v.phase === 'main' && v.simultaneous ? active : myTurn);
  useEffect(() => { if (mustMove) { play('turno'); setSplash((n) => n + 1); } }, [mustMove]);
  useEffect(() => { if (!splash) return; const t = setTimeout(() => setSplash(0), 1500); return () => clearTimeout(t); }, [splash]);
  useEffect(() => { if (!gain) return; const t = setTimeout(() => setGain(null), 3200); return () => clearTimeout(t); }, [gain]);
  // Contano i punti che vedono tutti: la musica non tradisce le reliquie nascoste.
  const top = [...v.players].sort((a, b) => b.points - a.points)[0], share = v.phase === 'over' || v.phase === 'setup' ? 0 : top.points / v.settings.target;
  const tension = share >= 0.9 ? 1 : share >= 0.8 ? 0.6 : 0;
  useEffect(() => setTension(tension), [tension]);
  useEffect(() => () => setTension(0), []);
  useEffect(() => { if (tension) p.say(top.id === v.you ? `Sei a ${top.points} punti su ${v.settings.target}!` : `${top.name} è vicino alla vittoria: ${top.points} punti su ${v.settings.target}!`); }, [tension]);
  const chatOpen = wide || side === 'chat';
  useEffect(() => { if (chatOpen) setSeen(p.chat.length); }, [chatOpen, p.chat.length]);
  const unread = chatOpen ? 0 : Math.max(0, p.chat.length - seen);

  const status = v.phase === 'setup' ? (setup ? (v.setupVertex < 0 ? `Scegli dove posare ${piece('faro').un}` : 'Ora scegli da dove partire') : `${v.players[v.current].name} sta scegliendo dove iniziare`)
    : v.phase === 'roll' ? (myTurn ? 'Tocca a te tirare i dadi' : `${v.players[v.current].name} tira i dadi`)
      : v.phase === 'discard' ? 'Tempesta! Chi ha troppe risorse ne scarta metà'
        : v.phase === 'storm' ? (myTurn ? 'Scegli dove spostare la tempesta' : `${v.players[v.current].name} sposta la tempesta`)
          : v.phase === 'over' ? 'Partita finita'
            : v.simultaneous ? (active ? 'Tutti insieme: costruisci e scambia' : ((n) => `Pronto. ${n === 1 ? 'Manca 1 giocatore' : `Mancano ${n} giocatori`}`)(v.players.filter((q) => !q.ready).length))
              : myTurn ? 'È il tuo turno' : `Turno di ${v.players[v.current].name}`;
  const left = (b: Build) => (!mine ? 0 : b === 'ponte' ? mine.bridgesLeft : b === 'nave' ? mine.boatsLeft : b === 'faro' ? mine.farosLeft : mine.ossLeft);
  const builds: Build[] = v.settings.sea ? ['ponte', 'nave', 'faro', 'osservatorio'] : ['ponte', 'faro', 'osservatorio'];
  function canBuild(b: Build): boolean {
    if (!active || !me) return false;
    if (b === 'ponte' || b === 'nave') return left(b) > 0 && (me.freeBridges > 0 || has(me.hand, COST[b])) && legalLinks(board, v, v.you, b).length > 0;
    if (b === 'faro') return mine.farosLeft > 0 && has(me.hand, COST.faro) && legalFari(board, v, v.you).length > 0;
    return mine.ossLeft > 0 && has(me.hand, COST.osservatorio) && legalOsservatori(v, v.you).length > 0;
  };

  const lack = (c: Partial<Bag>) => (me ? bagText(Object.fromEntries(RES.map((r) => [r, Math.max(0, (c[r] ?? 0) - me.hand[r])]))) : '');
  const notNow = !active ? (v.phase === 'main' ? (v.simultaneous ? 'Ti sei dichiarato pronto.' : 'Aspetta il tuo turno.') : 'Si può dopo il tiro dei dadi.') : '';
  /** Perché un pulsante è spento, detto con parole semplici. */
  const why = (b: Build): string | undefined => {
    if (notNow) return notNow;
    if (canBuild(b)) return undefined;
    if (!mine) return undefined;
    if (left(b) < 1) return 'Hai finito questi pezzi.';
    const l = (b === 'ponte' || b === 'nave') && me?.freeBridges ? '' : lack(COST[b]);
    return l ? `Ti manca: ${l}.${lacks(b) ? ' Premi per vedere come ottenerlo.' : ''}` : b === 'faro' ? 'Nessun punto libero: allunga prima il tuo percorso.' : b === 'ponte' ? 'Non c’è spazio accanto al tuo percorso.' : b === 'nave' ? 'Prima raggiungi la costa: si salpa da un punto affacciato sul mare.' : `Ti serve ${piece('faro').un} da ampliare.`;
  };
  const ready = builds.filter(canBuild);
  // ---------- Scambio suggerito ----------
  const hasPlace = (b: Build) => left(b) > 0 && (b === 'ponte' || b === 'nave' ? legalLinks(board, v, v.you, b) : b === 'faro' ? legalFari(board, v, v.you) : legalOsservatori(v, v.you)).length > 0;
  const lacks = (b: Build) => active && !!me && !canBuild(b) && hasPlace(b);
  const rates = me ? bag(Object.fromEntries(RES.map((r) => [r, rate(board, v, v.you, r)]))) : bag();
  const ways = (b: Build | 'vento') => (me ? waysToGet(me.hand, COST[b], rates, v.bank, mine.breath) : []);
  // Da solo il gioco suggerisce solo quando non c'è altro da costruire e manca poco; su richiesta, sempre.
  const near = active && me && !ready.length && !mode && skip !== v.round && !v.trades.some((t) => t.from === v.you)
    ? (['osservatorio', 'faro', 'nave', 'ponte'] as Build[]).filter((b) => builds.includes(b) && lacks(b) && total(missingFor(me.hand, COST[b])) <= 2 && ways(b).length)
      .sort((a, b) => total(missingFor(me.hand, COST[a])) - total(missingFor(me.hand, COST[b])))[0] : undefined;
  const goal = active ? want ?? near : undefined, need = goal && me ? missingFor(me.hand, COST[goal]) : null;
  const take = (w: Way) => {
    act(w.kind === 'soffio' ? { t: 'breath', res: w.get } : w.kind === 'deposito' ? { t: 'bank', give: w.give, get: w.get } : { t: 'offer', give: w.give, get: w.get });
    if (w.kind === 'offerta') { setWant(null); setSkip(v.round); }
  };
  const hint = v.phase === 'setup' ? (setup ? (v.setupVertex < 0 ? 'Tocca un cerchio bianco: riceverai risorse dalle terre vicine' : 'Tocca una delle strisce bianche accanto') : 'Tra poco tocca a te')
    : v.phase === 'roll' ? 'Le terre con il numero uscito danno risorse a chi ha costruito accanto'
      : v.phase === 'storm' ? (myTurn ? 'La terra scelta non produce e prendi una risorsa a un vicino' : 'La terra colpita smetterà di produrre')
        : v.phase !== 'main' ? ''
          : !active ? (v.simultaneous ? 'Il giro finisce quando tutti sono pronti' : 'Intanto puoi rispondere alle offerte di scambio')
            : mode ? `Tocca un punto evidenziato per costruire ${piece(mode).un} (${picks?.ids.length ?? 0} possibili)`
              : ready.length ? `Puoi costruire: ${ready.map((b) => buildName(b).toLowerCase()).join(', ')}` : 'Niente da costruire: prova uno scambio o passa';
  const now = v.phase !== 'over' && !(v.simultaneous && v.phase === 'main') ? COLORS[v.players[v.current].color].hex : '#fff8e8';
  const news = v.log.filter((e) => e.k !== 'produce' || e.p === v.you).slice(-2);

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
              <Tip class="conti" title={q.name} text={`${q.handCount} risorse in mano, ${q.cardCount} carte Vento, ${q.breath} soffi. ${q.id === v.you && me ? me.points : q.points} punti su ${v.settings.target}.`} note={seat && !seat.online ? 'Non è collegato: gioca un bot.' : undefined}>
                <span class="mazzetto"><Icon n="mano" size={15} /><b key={q.handCount}>{q.handCount}</b></span><span class="mazzetto vento"><Icon n="vento" size={15} /><b key={q.cardCount}>{q.cardCount}</b></span>
              </Tip>
              {seat && p.reacts[seat.id] && <span class="reazione" key={p.reacts[seat.id].id}>{REACTIONS[p.reacts[seat.id].e]}</span>}
            </li>
          );
        })}
      </ol>

      <div class="stato" style={{ '--c': now }}>
        <Dice d={v.dice} />
        <div><p role="status">{status}</p>{hint && <small>{hint}</small>}</div>
        <Clock endsAt={v.phase === 'over' ? null : table.endsAt} />
      </div>

      <nav class="strumenti">
        {!wide && <><Tool n="chat" label="Chat" text="Scrivi agli altri giocatori." badge={unread} onClick={() => setSide(side === 'chat' ? null : 'chat')} />
          <Tool n="registro" label="Cosa succede" text="Tutte le mosse. Toccane una per vederla sulla mappa." onClick={() => setSide(side === 'registro' ? null : 'registro')} /></>}
        <Tool n={prefs.music ? 'musica' : 'muto'} label={prefs.music ? 'Spegni la musica' : 'Accendi la musica'} text="Il volume si regola nelle Impostazioni." onClick={() => p.setPrefs({ ...prefs, music: prefs.music ? 0 : prefs.lastMusic })} />
        <Tool n="centra" label="Centra la mappa" text="Torna a vedere tutte le isole." onClick={() => scene.current?.fit()} />
        <Tool n="aiuto" label="Regole" text="Come si gioca, costi e obiettivi." onClick={() => setSheet('aiuto')} />
        <Tool n="impostazioni" label="Impostazioni" text="Turni, tempo, grafica, musica e uscita." onClick={() => setSheet('impostazioni')} />
      </nav>

      {wide ? (
        <aside class="colonna">
          {v.objectives.length > 0 && (
            <ul class="obiettivi" aria-label="Obiettivi, 2 punti ciascuno">
              {v.objectives.map((o) => {
                const h = o.holder >= 0 ? v.players[o.holder] : null;
                return <li key={o.id} style={h ? { '--c': COLORS[h.color].hex } : {}} class={h ? 'preso' : ''}><Tip title={`${objInfo(o.id).name}, 2 punti`} text={objInfo(o.id).text + '.'} note={h ? `Ora è di ${h.id === v.you ? 'te' : h.name}: per prenderlo bisogna superare ${o.value}.` : 'Ancora libero.'}><b>{objInfo(o.id).name}</b><span>{h ? `${h.id === v.you ? 'Tuo' : h.name}, ${o.value}` : '+2 punti'}</span></Tip></li>;
              })}
            </ul>
          )}
          <Log v={v} onShow={showPlace} />
          <Chat chat={p.chat} session={session} react />
        </aside>
      ) : <ul class="notizie" aria-hidden="true">{news.map((e) => <li key={e.id}>{e.p !== undefined && <i class="pedina" style={{ background: COLORS[v.players[e.p].color].hex }} />}{logText(e, v)}</li>)}</ul>}
      {side && !wide && <aside class="fianco"><button class="icona" aria-label="Chiudi" onClick={() => setSide(null)}><Icon n="chiudi" size={18} /></button>{side === 'chat' ? <Chat chat={p.chat} session={session} react /> : <Log v={v} onShow={(e) => { setSide(null); showPlace(e); }} />}</aside>}
      {splash > 0 && <div class="tocca-a-te" key={splash} aria-hidden="true">{v.phase === 'discard' ? 'Scarta!' : v.simultaneous && v.phase === 'main' ? 'Tutti insieme!' : 'Tocca a te!'}</div>}

      <Trades v={v} act={act} active={active} />
      {p.net.s !== 'online' && !session.host && <p class="linea">{p.net.text ?? 'Mi ricollego…'}</p>}

      {me && mine && (
        <div class="plancia" style={{ '--c': COLORS[mine.color].hex }}>
          {goal && need && total(need) > 0 && (
            <div class="consiglio" role="group" aria-label="Scambio suggerito">
              <p>Per {goal === 'vento' ? 'una carta Vento' : piece(goal).un} ti manca <b>{bagText(need)}</b></p>
              {ways(goal).map((w) => (
                <button key={w.kind} class="primario" onClick={() => take(w)}>
                  {w.kind === 'soffio' ? <>Usa 3 soffi <ResIcon r={w.get} /></> : w.kind === 'deposito' ? <>Deposito: {w.n} <ResIcon r={w.give} /> per 1 <ResIcon r={w.get} /></> : <>Proponi <BagView b={w.give} /> per <BagView b={w.get} /></>}
                </button>
              ))}
              {!ways(goal).length && <span class="nota">Non hai nulla da cedere: aspetta il prossimo tiro.</span>}
              {ways(goal).some((w) => w.kind === 'offerta') && <button onClick={() => { const w = ways(goal).find((x) => x.kind === 'offerta') as Extract<Way, { kind: 'offerta' }>; setDraft({ give: w.give, get: w.get }); setSheet('scambio'); }}>Modifica</button>}
              <button class="icona" aria-label="Chiudi il suggerimento" onClick={() => { setWant(null); setSkip(v.round); }}><Icon n="chiudi" size={18} /></button>
            </div>
          )}
          <CardTray me={me} active={active} onPlay={(c) => (c === 'levante' ? setSheet('levante') : act({ t: 'card', card: c }))} />
          <div class="mano" aria-label="Le tue risorse">
            {RES.map((r) => <div key={r} class={'risorsa' + (me.hand[r] ? '' : ' vuota')} ><Tip title={resName(r)} text={`Arriva da: ${landName(r).toLowerCase()}. Serve per: ${([...builds, 'vento'] as const).filter((k) => r in COST[k]).map((k) => (k === 'vento' ? 'carta Vento' : buildName(k).toLowerCase())).join(', ')}.`}><ResIcon r={r} size={28} /><b key={me.hand[r]}>{me.hand[r]}</b><span>{resName(r)}</span></Tip>{gain?.bag[r] ? <em key={gain.id}>+{gain.bag[r]}</em> : null}</div>)}
          </div>
          <div class="comandi">
            {builds.map((b) => (
              <Tip key={b} title={buildName(b)} text={buildText(b)} cost={COST[b]} note={why(b)}>
                <button class={'costruisci' + (mode === b ? ' scelto' : canBuild(b) ? ' pronto' : lacks(b) ? ' manca' : '')} disabled={!canBuild(b) && !lacks(b)} aria-pressed={mode === b} onClick={() => { if (canBuild(b)) { setWant(null); setMode(mode === b ? null : b); } else { setMode(null); setWant(want === b ? null : b); } }}>
                  <Icon n={ICONS[getWorld()][b]} /><span>{buildName(b)}</span><Cost c={(b === 'ponte' || b === 'nave') && me.freeBridges ? {} : COST[b]} />
                </button>
              </Tip>
            ))}
            <Tip title="Compra una carta Vento" text={`Peschi una carta a caso dal mazzo: la giochi dal prossimo turno. Ne restano ${v.deckCount}.`} cost={COST.vento} note={notNow || (!v.deckCount ? 'Il mazzo è finito.' : lack(COST.vento) ? `Ti manca: ${lack(COST.vento)}.` : undefined)}>
              <button class={'costruisci compra' + (active && v.deckCount && has(me.hand, COST.vento) ? ' pronto' : active && v.deckCount ? ' manca' : '')} disabled={!active || !v.deckCount} onClick={() => { if (has(me.hand, COST.vento)) act({ t: 'buy' }); else { setMode(null); setWant(want === 'vento' ? null : 'vento'); } }}>
                <Icon n="vento" /><span>Compra</span><Cost c={COST.vento} />
              </button>
            </Tip>
            <Tip title="Scambia" text="Proponi uno scambio agli altri, oppure cambia le risorse al deposito." note={notNow || undefined}>
              <button class="costruisci" disabled={!active} onClick={() => { setDraft(null); setSheet('scambio'); }}><Icon n="scambio" /><span>Scambia</span></button>
            </Tip>
            <Tip title="Soffi" text="Ne ricevi uno quando un tiro non ti dà nulla. Con 3 soffi prendi una risorsa a scelta." note={notNow || (mine.breath < BREATH_COST ? `Ne hai ${mine.breath}, te ne mancano ${BREATH_COST - mine.breath}.` : undefined)}>
              <button class="costruisci" disabled={!active || mine.breath < BREATH_COST} onClick={() => setSheet('soffio')}>
                <span class="pallini">{Array.from({ length: BREATH_COST }, (_, i) => <i key={i} class={i < mine.breath ? 'pieno' : ''} />)}</span><span>Soffi {mine.breath}</span>
              </button>
            </Tip>
            {v.phase === 'roll' && myTurn ? <Tip class="ultimo" title="Tira i dadi" text="Le terre con il numero uscito producono. Con un 7 arriva la tempesta."><button class="primario grande invita" onClick={() => act({ t: 'roll' })}>Tira i dadi</button></Tip>
              : v.phase === 'main' && v.simultaneous && !active ? <Tip class="ultimo" title="Non ho finito" text="Torna a costruire e scambiare in questo giro."><button class="grande" onClick={() => act({ t: 'unready' })}>Non ho finito</button></Tip>
                : <Tip class="ultimo" title={v.simultaneous ? 'Sono pronto' : 'Fine turno'} text={v.simultaneous ? 'Il giro si chiude quando tutti sono pronti.' : 'Passa i dadi al giocatore dopo di te.'} note={notNow || undefined}><button class="primario grande" disabled={!active} onClick={() => act({ t: 'end' })}>{v.simultaneous ? 'Sono pronto' : 'Fine turno'}</button></Tip>}
          </div>
        </div>
      )}

      {sheet === 'impostazioni' && <SettingsSheet settings={v.nextSettings ?? lobby.settings} isHost={!!session.host} onSettings={(s) => session.host?.setSettings(s)} prefs={prefs} setPrefs={p.setPrefs} onLeave={p.leave} onClose={() => setSheet(null)} />}
      {sheet === 'aiuto' && <Help v={v} onClose={() => setSheet(null)} />}
      {sheet === 'scambio' && me && <TradeSheet v={v} hand={me.hand} rates={rates} init={draft} act={act} onClose={() => setSheet(null)} />}
      {sheet === 'soffio' && <Modal title="Usa 3 soffi" onClose={() => setSheet(null)}><p>Scegli la risorsa da prendere.</p><div class="riga">{RES.map((r) => <button key={r} disabled={!v.bank[r]} onClick={() => { act({ t: 'breath', res: r }); setSheet(null); }}><ResIcon r={r} />{resName(r)}</button>)}</div></Modal>}
      {sheet === 'levante' && <Levante v={v} onClose={() => setSheet(null)} act={act} />}
      {v.phase === 'discard' && !!mine?.mustDiscard && me && <Discard hand={me.hand} n={mine.mustDiscard} act={act} />}
      {stormHex >= 0 && storming && (
        <Modal title="A chi prendi una risorsa?" onClose={() => setStormHex(-1)}>
          <div class="riga">{stormVictims(board, v, stormHex, v.you).filter((q) => v.players[q].handCount).map((q) => <button key={q} onClick={() => { act({ t: 'storm', hex: stormHex, victim: q }); setStormHex(-1); }}><i class="pedina" style={{ background: COLORS[v.players[q].color].hex }} />{v.players[q].name}</button>)}</div>
        </Modal>
      )}
      {v.phase === 'over' && (
        <div class="velo finale"><section class="foglio" role="dialog" aria-label="Fine partita">
          <h2>{v.winner === v.you ? 'Hai vinto!' : `Vince ${v.players[v.winner].name}`}</h2>
          <Recap v={v} />
          <div class="riga">{session.host ? <button class="primario" onClick={() => session.host!.backToRoom()}>Nuova partita</button> : <p class="nota">Chi ospita può avviarne un’altra.</p>}<button onClick={p.leave}>Esci</button></div>
        </section></div>
      )}
    </div>
  );
}

const Tool = (p: { n: IconName; label: string; text: string; badge?: number; onClick: () => void }) => (
  <Tip title={p.label} text={p.text}><button class="icona" aria-label={p.label} onClick={p.onClick}><Icon n={p.n} />{p.badge ? <i class="nuovi">{p.badge}</i> : null}</button></Tip>
);
function useWide() {
  const q = useMemo(() => matchMedia('(min-width: 1280px)'), []), [w, set] = useState(q.matches);
  useEffect(() => { const f = () => set(q.matches); q.addEventListener('change', f); return () => q.removeEventListener('change', f); }, [q]);
  return w;
}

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
      <button type="button" aria-label={`Meno ${resName(r)}`} disabled={value <= 0} onClick={() => onChange(value - 1)}>−</button><b>{value}</b>
      <button type="button" aria-label={`Più ${resName(r)}`} disabled={value >= max} onClick={() => onChange(value + 1)}>+</button>
    </div>
  );
}

/** Le proprie carte Vento, sempre in vista: si leggono e si giocano da qui. */
function CardTray({ me, active, onPlay }: { me: NonNullable<View['me']>; active: boolean; onPlay: (c: Card) => void }) {
  const kinds = [...new Set([...me.cards, ...me.fresh])];
  return (
    <div class="tue-carte" aria-label="Le tue carte Vento">
      <span class="titolo"><Icon n="vento" size={18} />Le tue carte</span>
      {!kinds.length && <span class="nota">Nessuna, per ora.</span>}
      {kinds.map((c) => {
        const old = me.cards.filter((x) => x === c).length, n = old + me.fresh.filter((x) => x === c).length, info = cardInfo(c);
        const can = c !== 'reliquia' && active && old > 0 && !me.cardPlayed;
        const note = c === 'reliquia' ? undefined : can ? 'Premi per giocarla.' : !old ? 'Appena comprata: la giochi dal prossimo turno.' : me.cardPlayed ? 'Hai già giocato una carta in questo turno.' : 'La giochi nel tuo turno, dopo i dadi.';
        return <Tip key={c} title={info.name} text={info.text} note={note}><button class={`carta ${c}${can ? ' pronta' : ''}`} disabled={!can} onClick={() => onPlay(c)}>{info.name}{n > 1 && <b>×{n}</b>}</button></Tip>;
      })}
    </div>
  );
}

/** Classifica finale con qualche riconoscimento ricavato dai numeri della partita. */
function Recap({ v }: { v: View }) {
  const top = (a: number[]) => { const m = Math.max(...a); return m > 0 ? { who: v.players.filter((q) => a[q.id] === m).map((q) => (q.id === v.you ? 'tu' : q.name)).join(' e '), n: m } : null; };
  const prizes = ([['Raccolto più ricco', top(v.stats.made), 'risorse prodotte'], ['Più bersagliato', top(v.stats.lost), 'risorse perse'], ['Miglior mercante', top(v.stats.trades), 'scambi'], ['Grande esploratore', top(v.players.map((q) => q.found)), 'isole scoperte']] as const).filter((x) => x[1]);
  const max = Math.max(1, ...v.stats.rolls);
  return (
    <>
      <ol class="classifica">{[...v.players].sort((a, b) => b.points - a.points).map((q) => <li key={q.id}><i class="pedina" style={{ background: COLORS[q.color].hex }} /><span>{q.name}</span><b>{q.points}</b></li>)}</ol>
      <ul class="premi">{prizes.map(([t, w, u]) => <li key={t}><b>{t}</b><span>{w!.who}, {w!.n} {u}</span></li>)}</ul>
      <div><h3>Numeri usciti</h3><div class="tiri">{v.stats.rolls.slice(2).map((n, i) => <span key={i} title={`${i + 2}: ${n} volte`}><small>{n}</small><i style={{ height: `${(n / max) * 54}px` }} /><b>{i + 2}</b></span>)}</div></div>
    </>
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

function TradeSheet({ v, hand, rates, init, act, onClose }: { v: View; hand: Bag; rates: Bag; init: { give: Bag; get: Bag } | null; act: (a: Action) => void; onClose: () => void }) {
  const [give, setGive] = useState(init?.give ?? bag()), [get, setGet] = useState(init?.get ?? bag());
  const g = RES.filter((r) => give[r]), w = RES.filter((r) => get[r]);
  const ok = g.length > 0 && w.length > 0;
  const bank = g.length === 1 && w.length === 1 && total(get) === 1 && give[g[0]] === rates[g[0]] && v.bank[w[0]] > 0;
  return (
    <Modal title="Scambia" onClose={onClose}>
      <div class="scambio">
        <div><h3>Dai</h3>{RES.map((r) => <Stepper key={r} r={r} value={give[r]} max={get[r] ? 0 : hand[r]} onChange={(x) => setGive({ ...give, [r]: x })} />)}</div>
        <div><h3>Ricevi</h3>{RES.map((r) => <Stepper key={r} r={r} value={get[r]} max={give[r] ? 0 : 9} onChange={(x) => setGet({ ...get, [r]: x })} />)}</div>
      </div>
      <p class="nota">Con il deposito dai: {RES.map((r) => `${bagText({ [r]: rates[r] })}`).join(', ')} per 1 risorsa a scelta.</p>
      <div class="riga">
        <button class="primario" disabled={!ok} onClick={() => { act({ t: 'offer', give, get }); onClose(); }}>Proponi a tutti</button>
        <button disabled={!bank} onClick={() => { act({ t: 'bank', give: g[0], get: w[0] }); onClose(); }}>Cambia al deposito</button>
      </div>
    </Modal>
  );
}

const BagView = ({ b }: { b: Bag }) => <span class="sacca">{RES.filter((r) => b[r]).map((r) => <span key={r}>{b[r]}<ResIcon r={r} size={18} /></span>)}</span>;
function Trades({ v, act, active }: { v: View; act: (a: Action) => void; active: boolean }) {
  // Spariscono le offerte rifiutate e quelle che non si possono accettare perché manca la risorsa.
  const list = v.trades.filter((t) => v.you >= 0 && !t.no.includes(v.you) && !t.auto.includes(v.you));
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
              {!t.yes.length && <span class="nota">{t.dead ? 'Nessuno può o vuole accettare' : 'Aspetto risposte'}</span>}<button onClick={() => act({ t: 'cancel', id: t.id })}>Ritira</button></div>
              : said ? <span class="nota">Hai accettato, decide {q.name}</span>
                : <div class="riga"><button class="primario" disabled={!has(v.me!.hand, t.get)} onClick={() => act({ t: 'answer', id: t.id, yes: true })}>Accetta</button><button onClick={() => act({ t: 'answer', id: t.id, yes: false })}>Rifiuta</button></div>}
          </li>
        );
      })}
    </ul>
  );
}

function Help({ v, onClose }: { v: View; onClose: () => void }) {
  return (
    <Modal title="Come si gioca" onClose={onClose}>
      <div class="regole">
        <p>Vince chi arriva per primo a <b>{v.settings.target} punti</b>. {buildName('faro')} vale 1, {buildName('osservatorio').toLowerCase()} 2, ogni obiettivo 2, ogni reliquia 1.</p>
        <p><b>Produzione.</b> Quando esce il numero di una terra, ogni {buildName('faro').toLowerCase()} sui suoi angoli dà 1 risorsa e ogni {buildName('osservatorio').toLowerCase()} 2. Se non ricevi nulla prendi un soffio: 3 soffi valgono una risorsa a scelta.</p>
        <p><b>Costruzione.</b> Gli edifici vanno collegati al tuo percorso e distano almeno due tratti l’uno dall’altro. Hai {LIMIT.ponte} {piece('ponte').pl}, {LIMIT.faro} {piece('faro').pl} e {LIMIT.osservatorio} {piece('osservatorio').pl}.</p>
        {v.settings.sea && <p><b>{seaName()}.</b> Hai {LIMIT.nave} {piece('nave').pl}: proseguono il percorso dove non c’è terra, partendo dalla costa. Chi arriva per primo accanto a un’isola nella nebbia la scopre e riceve 2 delle sue risorse e un soffio. Le isole lontane sono ricche: ogni edificio vi raccoglie 1 risorsa in più, chiunque lo costruisca.</p>}
        <ul class="listino">{((v.settings.sea ? ['ponte', 'nave', 'faro', 'osservatorio', 'vento'] : ['ponte', 'faro', 'osservatorio', 'vento']) as (Build | 'vento')[]).map((k) => <li key={k}><Icon n={k === 'vento' ? k : ICONS[getWorld()][k]} /><span>{k === 'vento' ? 'Carta Vento' : buildName(k)}</span><Cost c={COST[k]} /></li>)}</ul>
        <p><b>Tempesta.</b> Con un 7 chi ha più di {v.settings.handLimit} risorse ne scarta metà. Chi ha tirato sposta la tempesta: la terra colpita non produce e uno dei vicini perde una risorsa, ma guadagna un soffio.</p>
        {v.objectives.length > 0 && <><p><b>Obiettivi di questa partita.</b> Chi li detiene li perde solo se viene superato.</p>
          <ul>{v.objectives.map((o) => <li key={o.id}><b>{objInfo(o.id).name}:</b> {objInfo(o.id).text.toLowerCase()}. {o.holder >= 0 ? `Ora è di ${v.players[o.holder].name} (${o.value}).` : 'Ancora libero.'}</li>)}</ul></>}
        <p><b>Scambi.</b> Proponi uno scambio a tutti, oppure usa il deposito: 4 per 1, meglio se hai un edificio accanto a uno scalo.</p>
        <p><b>Turni simultanei.</b> Si tira una volta per giro e poi giocano tutti insieme. La vittoria si controlla a fine giro e vince il punteggio più alto; in parità si gioca ancora.</p>
      </div>
    </Modal>
  );
}
