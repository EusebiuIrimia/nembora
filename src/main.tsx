import '@fontsource-variable/fredoka';
import { render } from 'preact';
import { App } from './ui/App';
import './ui/style.css';

// Il carattere serve anche alle etichette disegnate sulla mappa: prima si carica, poi si parte.
const go = () => render(<App />, document.getElementById('app')!);
Promise.race([document.fonts.load('700 40px "Fredoka Variable"', '0123456789:'), new Promise((r) => setTimeout(r, 1500))]).then(go, go);
