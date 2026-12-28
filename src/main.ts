import './style.css';
import { Game } from './game/Game';

const canvas = document.getElementById('game-canvas') as HTMLCanvasElement;
const game = new Game(canvas);
// Exposed for automated smoke tests / debugging in the console.
(window as unknown as { __neonGame: Game }).__neonGame = game;
