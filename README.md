# Nembora

Un gioco da tavolo per il browser: isole sospese sopra le nuvole, ponti, fari e osservatori. Da 2 a 10 giocatori, con bot per completare il tavolo. Regole, nome, carte e grafica sono originali.

## Giocare

1. Chi ospita apre il sito, crea una stanza e manda il link d'invito agli amici.
2. Gli amici aprono il link, scrivono il nome ed entrano. Non ci sono account né elenchi di stanze.
3. Chi ospita sceglie le regole, aggiunge eventuali bot e inizia.

La partita gira nella scheda di chi ospita, che va tenuta aperta. Se si ricarica la pagina, il pulsante "Riprendi la partita" la recupera. Chi perde il collegamento rientra al suo posto; dopo 20 secondi un bot gioca per lui finché non torna.

Dal pannello Impostazioni chi ospita sceglie turni classici, simultanei o automatici (simultanei da 7 giocatori in su), anche a partita iniziata.

## Collegamento

I browser si parlano direttamente via WebRTC. Per trovarsi usano il servizio pubblico gratuito di [PeerJS](https://peerjs.com). Alcune reti aziendali o mobili bloccano i collegamenti diretti: in quel caso conviene provare un'altra rete.

Per usare un proprio PeerServer si compila con `VITE_PEER_HOST`, `VITE_PEER_PORT`, `VITE_PEER_PATH` e `VITE_PEER_SECURE`.

## Sviluppo

```sh
npm install
npm run dev      # gioco in locale
npm test         # regole, mappe e partite complete fra bot
npm run build    # sito statico in dist/
CHROME=/percorso/di/chrome node tests/browser.mjs   # due browser collegati via WebRTC
```

- `src/game`: regole, mappa e bot, senza dipendenze dal browser
- `src/net`: stanza di chi ospita e collegamenti
- `src/view`: mappa 3D (three.js, modelli generati dal codice)
- `src/ui`: schermate (Preact)
