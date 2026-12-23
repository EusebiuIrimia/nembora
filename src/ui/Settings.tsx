import { useState } from 'preact/hooks';
import { useMemo } from 'preact/hooks';
import { MAPS, type MapId, type Settings } from '../game/types';
import { islandCount, landShape } from '../game/board';
import { seaName } from './skin';
import type { Prefs } from './prefs';
import { Icon } from './icons';

function Choice<T extends string | number>(p: { label: string; hint?: string; value: T; options: [T, string][]; off?: boolean; onChange: (v: T) => void }) {
  return (
    <fieldset class="scelta" disabled={p.off}>
      <legend>{p.label}</legend>
      <div class="segmenti">
        {p.options.map(([v, t]) => (
          <label key={v} class={v === p.value ? 'attivo' : ''}><input type="radio" name={p.label} checked={v === p.value} onChange={() => p.onChange(v)} />{t}</label>
        ))}
      </div>
      {p.hint && <p class="nota">{p.hint}</p>}
    </fieldset>
  );
}

function Volume(p: { label: string; value: number; onChange: (v: number) => void }) {
  const n = Math.round(p.value * 100);
  return (
    <label class="volume"><span>{p.label}<b>{n ? `${n}%` : 'Muto'}</b></span>
      <input type="range" min="0" max="100" step="1" value={n} style={{ '--v': `${n}%` }} aria-valuetext={n ? `${n}%` : 'Muto'} onInput={(e) => p.onChange(Number(e.currentTarget.value) / 100)} />
    </label>
  );
}

const TURN_HINT = {
  classici: 'Un giocatore alla volta tira, scambia e costruisce.',
  simultanei: 'Un solo tiro per giro, poi tutti costruiscono e scambiano insieme.',
  auto: 'Classici fino a 6 giocatori, simultanei da 7 in su.',
};

const WORLD_HINT = {
  nembora: 'Ambra, rame, lino, miele e cristallo. Gli obiettivi cambiano a ogni partita.',
  classica: 'Baia del Vespro: legno, mattoni, pecore, pietra e grano. Borghi, strade e castelli sul mare, con tre obiettivi sempre uguali.',
};

const MAP_NAME: Record<MapId, string> = { casuale: 'Casuale', laguna: 'Laguna', mezzaluna: 'Mezzaluna', trifoglio: 'Trifoglio', stretto: 'Stretto', serpente: 'Serpente' };

/** Sagoma della mappa per il numero di giocatori attuale. */
function MapPreview({ map, players }: { map: MapId; players: number }) {
  const cells = useMemo(() => (map === 'casuale' ? [] : [...landShape(map, islandCount(players), { rng: 1 }).values()].map(([q, r]) => [Math.sqrt(3) * (q + r / 2), 1.5 * r])), [map, players]);
  if (!cells.length) return <svg viewBox="0 0 60 40" aria-hidden="true"><text x="30" y="30" text-anchor="middle" font-size="28" font-weight="600" fill="currentColor">?</text></svg>;
  const xs = cells.map((c) => c[0]), ys = cells.map((c) => c[1]), x = Math.min(...xs) - 1.2, y = Math.min(...ys) - 1.2;
  return (
    <svg viewBox={`${x} ${y} ${Math.max(...xs) - x + 1.2} ${Math.max(...ys) - y + 1.2}`} aria-hidden="true">
      {cells.map(([a, b], i) => <polygon key={i} fill="currentColor" points={Array.from({ length: 6 }, (_, k) => { const t = (Math.PI / 180) * (60 * k - 30); return `${a + Math.cos(t) * 0.9},${b + Math.sin(t) * 0.9}`; }).join(' ')} />)}
    </svg>
  );
}

export function MatchSettings({ s, onChange, isHost, inGame, players = 4 }: { s: Settings; onChange: (s: Settings) => void; isHost: boolean; inGame: boolean; players?: number }) {
  const set = (x: Partial<Settings>) => onChange({ ...s, ...x });
  const off = !isHost;
  return (
    <div class="impostazioni">
      {off && <p class="nota">Solo chi ospita può cambiare queste regole.</p>}
      {inGame && isHost && <p class="nota">Le modifiche valgono dal prossimo turno.</p>}
      <Choice label="Modalità" off={off || inGame} value={s.world} hint={WORLD_HINT[s.world]} options={[['nembora', 'Nembora'], ['classica', 'Classica']]} onChange={(world) => set({ world })} />
      <fieldset class="scelta" disabled={off || inGame}>
        <legend>Mappa</legend>
        <div class="mappe">
          {MAPS.map((m) => <label key={m} class={m === s.map ? 'attivo' : ''}><input type="radio" name="Mappa" checked={m === s.map} onChange={() => set({ map: m })} /><MapPreview map={m} players={Math.max(2, players)} />{MAP_NAME[m]}</label>)}
        </div>
        <p class="nota">{s.map === 'casuale' ? 'La forma cambia a ogni partita.' : 'La forma è sempre questa, le risorse si mischiano. Cresce con il numero di giocatori.'}</p>
      </fieldset>
      <Choice label={`Espansione ${seaName(s.world)}`} off={off || inGame} value={s.sea ? 'si' : 'no'} hint={SEA_HINT[s.world]} options={[['no', 'Senza'], ['si', 'Con']]} onChange={(v) => set({ sea: v === 'si' })} />
      <Choice label="Turni" off={off} value={s.turnMode} hint={TURN_HINT[s.turnMode]} options={[['auto', 'Automatici'], ['classici', 'Classici'], ['simultanei', 'Simultanei']]} onChange={(turnMode) => set({ turnMode })} />
      <Choice label="Tempo per turno" off={off} value={s.timer} options={[[0, 'Libero'], [45, '45 s'], [90, '90 s'], [150, '150 s']]} onChange={(timer) => set({ timer })} />
      <Choice label="Punti per vincere" off={off} value={s.target} options={[[8, '8'], [10, '10'], [12, '12'], [14, '14']]} onChange={(target) => set({ target })} />
      <Choice label="Risorse in mano al sicuro dalla tempesta" off={off} value={s.handLimit} options={[[7, '7'], [8, '8'], [10, '10'], [99, 'Tutte']]} onChange={(handLimit) => set({ handLimit })} />
      <Choice label="Obiettivi in gioco" off={off || inGame || s.world === 'classica'} value={s.world === 'classica' ? 3 : s.objectives} options={[[0, 'Nessuno'], [2, '2'], [3, '3'], [4, '4']]} onChange={(objectives) => set({ objectives })} />
      <Choice label="Bravura dei bot" off={off} value={s.botLevel} options={[['tranquillo', 'Tranquilli'], ['esperto', 'Esperti']]} onChange={(botLevel) => set({ botLevel })} />
    </div>
  );
}

const SEA_HINT = {
  nembora: 'Aeronavi per attraversare il cielo e scoprire isole nascoste nella nebbia.',
  classica: 'Navi per attraversare il mare e scoprire isole nascoste nella nebbia.',
};

export function SettingsSheet(p: { settings: Settings; onSettings: (s: Settings) => void; isHost: boolean; prefs: Prefs; setPrefs: (p: Prefs) => void; onLeave: () => void; onClose: () => void }) {
  const [sure, setSure] = useState(false);
  const [tab, setTab] = useState<'partita' | 'schermo'>('partita');
  return (
    <div class="velo" onClick={(e) => e.target === e.currentTarget && p.onClose()}>
      <section class="foglio" role="dialog" aria-label="Impostazioni">
        <header><h2>Impostazioni</h2><button class="icona" aria-label="Chiudi" onClick={p.onClose}><Icon n="chiudi" /></button></header>
        <div class="schede" role="tablist">
          <button role="tab" aria-selected={tab === 'partita'} onClick={() => setTab('partita')}>Partita</button>
          <button role="tab" aria-selected={tab === 'schermo'} onClick={() => setTab('schermo')}>Grafica e audio</button>
        </div>
        {tab === 'partita' ? <MatchSettings s={p.settings} onChange={p.onSettings} isHost={p.isHost} inGame /> : (
          <div class="impostazioni">
            <Choice label="Qualità grafica" value={p.prefs.quality} hint="Se il telefono si scalda o va a scatti, scegli Leggera." options={[['alta', 'Alta'], ['bassa', 'Leggera']]} onChange={(quality) => p.setPrefs({ ...p.prefs, quality })} />
            <Choice label="Animazioni" value={p.prefs.calm ? 'no' : 'si'} options={[['si', 'Attive'], ['no', 'Ridotte']]} onChange={(v) => p.setPrefs({ ...p.prefs, calm: v === 'no' })} />
            <Volume label="Musica" value={p.prefs.music} onChange={(music) => p.setPrefs({ ...p.prefs, music, lastMusic: music || p.prefs.lastMusic })} />
            <Volume label="Effetti sonori" value={p.prefs.volume} onChange={(volume) => p.setPrefs({ ...p.prefs, volume })} />
          </div>
        )}
        <footer class="riga">
          {sure
            ? <><p class="nota">{p.isHost ? 'Ospiti tu: la partita finisce per tutti.' : 'Un bot giocherà al tuo posto.'}</p><button class="primario" onClick={p.onLeave}>Esci davvero</button><button onClick={() => setSure(false)}>Resta</button></>
            : <button onClick={() => setSure(true)}><Icon n="esci" size={18} />Lascia la partita</button>}
        </footer>
      </section>
    </div>
  );
}
