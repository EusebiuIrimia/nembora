// Prova completa con due browser collegati via WebRTC: node tests/browser.mjs
// CHROME indica l'eseguibile di Chrome, BOTS quanti bot aggiungere.
// Usa un servizio d'incontro locale, quindi non dipende da quello pubblico.
import { chromium } from 'playwright-core';
import { createServer } from 'vite';
import { PeerServer } from 'peer';
import { mkdirSync } from 'node:fs';

const PORT = Number(process.env.PORT ?? 5199);
mkdirSync('.shots', { recursive: true });
Object.assign(process.env, { VITE_PEER_HOST: '127.0.0.1', VITE_PEER_PORT: String(PORT + 1), VITE_PEER_SECURE: 'false' });
PeerServer({ host: '127.0.0.1', port: PORT + 1, path: '/' });
const server = await createServer({ cacheDir: `node_modules/.vite-${PORT}`, server: { host: '127.0.0.1', port: PORT }, logLevel: 'error' });
await server.listen();
const url = `http://127.0.0.1:${PORT}/`;
const browser = await chromium.launch({
  executablePath: process.env.CHROME, args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--disable-features=WebRtcHideLocalIpsWithMdns'],
});
const errors = [], bots = Number(process.env.BOTS ?? 2);
const open = async (size, touch = false) => {
  const c = await browser.newContext({ viewport: size, hasTouch: touch });
  await c.addInitScript((q) => localStorage.getItem('nembora.prefs') ?? localStorage.setItem('nembora.prefs', JSON.stringify({ quality: q })), process.env.QUALITY ?? 'bassa');
  const p = await c.newPage();
  p.on('pageerror', (e) => errors.push(String(e)));
  p.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
  p.on('dialog', (d) => d.accept());
  return p;
};
const ok = (c, m) => { console.log(c ? 'ok  ' : 'NO  ', m); if (!c) process.exitCode = 1; };
const shot = (p, n) => p.screenshot({ path: `.shots/${bots}bot${process.env.SEA ? '-mare' : ''}-${n}.png`, timeout: 90000 });

try {
  const host = await open({ width: 1360, height: 800 });
  await host.goto(url);
  await shot(host, '1-inizio');
  await host.fill('input', 'Eu');
  await host.click('text=Crea una stanza');
  const link = await host.inputValue('.invito input');
  const guest = await open({ width: 390, height: 844 }, true);
  await guest.goto(link);
  await guest.fill('input', 'Amica');
  await guest.click('text=Entra nella partita');
  await host.waitForSelector('.posti >> text=Amica', { timeout: 20000 });
  ok(true, 'l’ospite entra dal link d’invito');
  for (let i = 0; i < bots; i++) await host.click('text=Aggiungi un bot');
  await host.click('label:has-text("Libero")');
  if (process.env.WORLD === 'classica') await host.click('label:has-text("Classica")');
  if (process.env.MAP) await host.click(`.mappe label:has-text("${process.env.MAP}")`);
  if (process.env.SEA) await host.click('fieldset:has-text("Espansione") label:has-text("Con")');
  await guest.fill('.chat input', 'Ciao a tutti'); await guest.click('.chat form button');
  await host.waitForSelector('.chat li >> text=Ciao a tutti', { timeout: 10000 });
  ok(true, 'la chat arriva all’altro giocatore');
  await shot(host, '2-stanza');
  await host.click('button:has-text("Inizia")');
  await guest.waitForSelector('.gioco canvas', { timeout: 20000 });
  ok(true, 'la partita parte su entrambi');

  // Ogni persona gioca cliccando davvero sulla mappa.
  const pickOne = (p) => p.evaluate(() => {
    const s = window.scena; if (!s?.hits.length) return null;
    s.camera.updateMatrixWorld();
    const all = s.hits.map((h) => h.position.clone().project(s.camera)).map((v) => [((v.x + 1) / 2) * innerWidth, ((1 - v.y) / 2) * innerHeight]);
    return all.find(([x, y]) => document.elementFromPoint(x, y)?.tagName === 'CANVAS') ?? null;
  });
  let advised = false;
  const step = async (p) => {
    if (!advised && await p.locator('.consiglio button.primario').count()) { advised = true; await shot(p, '7-consiglio'); }
    const st = await p.textContent('.stato p').catch(() => '');
    if (/^Scegli dove posare|^Ora scegli|^Scegli dove spostare/.test(st)) {
      const at = await pickOne(p); if (at) await p.mouse.click(...at);
      await p.waitForTimeout(250);
      await p.evaluate(() => document.querySelector('[role=dialog][aria-label^="A chi"] .riga button')?.click());
      return;
    }
    if (await p.locator('text=/^Scarta \\d+ risorse$/').count()) {
      for (const b of await p.locator('[aria-label^="Più"]').all()) while (await b.isEnabled({ timeout: 500 }).catch(() => false)) await b.click({ timeout: 500 }).catch(() => {});
      await p.locator('button.primario:has-text("Scarta")').click({ timeout: 1000 }).catch(() => {});
      return;
    }
    // Clic diretti: senza scheda grafica i controlli di stabilità di Playwright scadono.
    await p.evaluate(() => {
      [...document.querySelectorAll('.offerte button')].find((b) => b.textContent === 'Rifiuta')?.click();
      document.querySelector('.comandi .primario.grande:enabled')?.click();
    });
    await p.waitForTimeout(100);
  };
  const run = async (until, ms) => { const end = Date.now() + ms; while (Date.now() < end) { await step(host); await step(guest); if (await until()) return true; } return false; };
  const phase = async (p) => p.textContent('.stato p');
  ok(await run(async () => !/faro|ponte/.test(await phase(host)), 120000), 'piazzamento iniziale con clic sulla mappa');
  await shot(host, '3-partita'); await shot(guest, '4-telefono');
  await run(async () => false, 8000); await shot(host, '3b-dopo');
  await host.evaluate(() => document.querySelector('.reazioni button').click());
  await guest.waitForSelector('.reazione', { timeout: 5000 });
  ok(true, 'la reazione arriva all’altro giocatore');
  const a = await host.locator('.giocatori .nome').allTextContents(), b = await guest.locator('.giocatori .nome').allTextContents();
  ok(a.join() === b.join() && a.length === bots + 2, 'stessi giocatori sui due schermi: ' + a.join(', '));

  await host.waitForSelector('.chat li >> text=Ciao a tutti');
  await host.evaluate(() => { const b = document.querySelector('.comandi button:disabled').parentElement; b.dispatchEvent(new PointerEvent('pointerenter', { pointerType: 'mouse' })); });
  await host.waitForSelector('.spiega', { timeout: 5000 });
  ok(/Costa|Ti manca|Aspetta|Si può/.test(await host.textContent('.spiega')), 'spiegazione sui pulsanti: ' + await host.textContent('.spiega'));
  await shot(host, '3c-spiegazione'); await shot(guest, '4b-telefono');
  await host.evaluate(() => document.querySelector('.comandi button:disabled').parentElement.dispatchEvent(new PointerEvent('pointerleave', { pointerType: 'mouse' })));
  await host.click('[aria-label="Impostazioni"]');
  await host.click('[role=dialog] label:has-text("Simultanei")');
  await shot(host, '5-impostazioni');
  await host.click('[role=dialog] [aria-label="Chiudi"]');
  ok(await run(async () => /Tutti insieme|Pronto/.test(await phase(guest)), 60000), 'turni simultanei attivati durante la partita');
  await host.waitForTimeout(500);
  await shot(host, '6-simultanei');

  await run(async () => advised, 20000);
  ok(advised, 'il gioco suggerisce uno scambio quando manca qualcosa');
  await guest.reload();
  await guest.click('text=Entra nella partita');
  await guest.waitForSelector('.gioco canvas', { timeout: 20000 });
  ok(await guest.locator('.plancia').count() === 1, 'chi ricarica la pagina rientra al suo posto');
  await host.reload();
  await host.click('text=Riprendi la partita');
  await host.waitForSelector('.gioco canvas');
  ok(true, 'chi ospita riprende la partita dopo un ricaricamento');
  await guest.waitForFunction(() => !document.querySelector('.linea'), null, { timeout: 60000, polling: 500 });
  await host.waitForFunction(() => !document.querySelector('.assente'), null, { timeout: 60000, polling: 500 });
  ok(true, 'l’ospite si ricollega da solo a chi ospita');
} catch (e) { console.error(e); process.exitCode = 1; }
ok(errors.length === 0, 'nessun errore in console ' + [...new Set(errors)].slice(0, 5).join(' | '));
await browser.close(); await server.close(); process.exit();
