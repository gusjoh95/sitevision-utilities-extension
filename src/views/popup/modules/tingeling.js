import { dom } from '../../../api/index.js';

const sequence = 'tingeling';
const lyrics = [
  'vacker och skir,',
  'som sagornas fe',
  'men oberäknelig',
  'dé é du mé',
  'jag har en önskan,',
  'en önskan jag har',
  'en fråga som',
  'kräver ett svar.',
  'tingeling tingeling -',
  'betyder jag ingenting?',
];
const lyricLineDuration = 1600;

/** @param {CanvasRenderingContext2D} context
 * @param {string} text
 * @param {number} x
 * @param {number} y
 * @param {string} [color]
 */
function drawPixelText(context, text, x, y, color = '#f4d35e') {
  context.fillStyle = color;
  context.font = 'bold 12px monospace';
  context.fillText(text, x, y);
}

/** @param {CanvasRenderingContext2D} context
 * @param {number} beat
 * @param {number} elapsed
 */
function drawRolf(context, beat, elapsed) {
  const bob = beat % 2 === 0 ? 2 : 0;
  const lean = beat % 4 < 2 ? -2 : 2;
  const x = 136 + lean;
  const y = 38 + bob;
  const micX = x + 20;
  const micY = y + 47;

  context.fillStyle = '#10131b';
  context.fillRect(0, 145, 296, 31);

  context.fillStyle = '#30384d';
  context.fillRect(24, 150, 248, 8);
  context.fillStyle = '#59627a';
  for (let x = 28; x < 268; x += 16) {
    context.fillRect(x, 150, 8, 8);
  }

  // Swept-back hair, rectangular glasses, tan jacket and navy shirt from the reference.
  context.fillStyle = '#76513b';
  context.fillRect(x - 26, y + 4, 54, 38);
  context.fillRect(x - 30, y + 12, 8, 24);
  context.fillRect(x + 24, y + 10, 8, 28);
  context.fillStyle = '#a77a53';
  context.fillRect(x - 22, y, 46, 18);
  context.fillRect(x - 14, y - 6, 26, 10);
  context.fillRect(x - 6, y - 10, 12, 8);
  context.fillRect(x + 16, y + 2, 14, 12);
  context.fillStyle = '#cfaa7a';
  context.fillRect(x - 18, y + 2, 6, 10);
  context.fillRect(x - 6, y - 4, 6, 14);
  context.fillRect(x + 8, y, 6, 12);

  context.fillStyle = '#ecc4a0';
  context.fillRect(x - 18, y + 20, 38, 34);
  context.fillRect(x - 12, y + 54, 24, 10);
  context.fillStyle = '#c89575';
  context.fillRect(x - 18, y + 42, 4, 10);
  context.fillRect(x + 16, y + 38, 4, 14);
  context.fillRect(x, y + 36, 4, 8);

  context.fillStyle = '#161c28';
  context.fillRect(x - 20, y + 28, 42, 3);
  context.fillRect(x - 18, y + 28, 17, 12);
  context.fillRect(x + 4, y + 28, 17, 12);
  context.fillStyle = '#c7c9b9';
  context.fillRect(x - 15, y + 31, 11, 6);
  context.fillRect(x + 7, y + 31, 11, 6);
  context.fillStyle = '#34302b';
  context.fillRect(x - 10, y + 32, 3, 4);
  context.fillRect(x + 11, y + 32, 3, 4);
  context.fillStyle = '#703c37';
  context.fillRect(x - 5, y + 47, 14, beat % 2 === 0 ? 6 : 3);

  context.fillStyle = '#b79b6c';
  context.fillRect(x - 30, y + 62, 62, 40);
  context.fillRect(x - 38, y + 66, 12, 30);
  context.fillRect(x + 26, y + 64, 12, 28);
  context.fillRect(x + 18, y + 62, 20, 12);
  context.fillStyle = '#26344b';
  context.fillRect(x - 16, y + 62, 34, 40);
  context.fillStyle = '#172437';
  context.fillRect(x - 8, y + 60, 8, 10);
  context.fillRect(x + 2, y + 60, 8, 10);
  context.fillStyle = '#d2b889';
  context.fillRect(x - 22, y + 62, 6, 34);
  context.fillRect(x + 18, y + 74, 6, 26);
  context.fillStyle = '#52657a';
  for (let row = 0; row < 4; row++) {
    context.fillRect(x - 8, y + 74 + row * 6, 2, 2);
    context.fillRect(x + 6, y + 76 + row * 6, 2, 2);
  }

  context.fillStyle = '#ecc4a0';
  context.fillRect(x - 38, y + 94, 12, 10);
  context.fillStyle = '#1c2a40';
  context.fillRect(x - 22, y + 102, 18, 8);
  context.fillRect(x + 6, y + 102, 18, 8);

  // The gripping hand and microphone share the same moving anchor.
  context.fillStyle = '#0d0f14';
  context.fillRect(micX, micY + 8, 6, 26);
  context.fillStyle = '#b6bbc7';
  context.fillRect(micX - 3, micY, 12, 10);
  context.fillStyle = '#eff1e7';
  context.fillRect(micX - 1, micY + 1, 4, 6);
  context.fillStyle = '#ecc4a0';
  context.fillRect(micX - 3, micY + 16, 12, 8);
  context.fillStyle = '#c89575';
  context.fillRect(micX - 1, micY + 19, 8, 2);

  context.fillStyle = '#e85d75';
  context.fillRect(18 + Math.floor((elapsed / 300) % 80), 38, 4, 4);
  context.fillRect(270 - Math.floor((elapsed / 360) % 70), 62, 4, 4);
  context.fillStyle = '#58a6ff';
  context.fillRect(48 + Math.floor((elapsed / 420) % 50), 92, 4, 4);
  context.fillRect(248 - Math.floor((elapsed / 460) % 60), 24, 4, 4);

  drawPixelText(context, 'ROLF PIHLMAN', 18, 168, '#f4d35e');
  drawPixelText(context, 'TINGELING', 206, 168, '#ff88aa');
  context.fillStyle = '#10131b';
  context.fillRect(0, 176, 296, 48);
  const activeLine = Math.floor(elapsed / lyricLineDuration);
  const firstLine = Math.floor(activeLine / 2) * 2;
  context.textAlign = 'center';
  lyrics.slice(firstLine, firstLine + 2).forEach((line, index) => {
    drawPixelText(
      context,
      line,
      148,
      194 + index * 18,
      firstLine + index === activeLine ? '#fff4dc' : '#8b91a3'
    );
  });
  context.textAlign = 'start';
}

/** @param {HTMLCanvasElement} canvas
 * @param {() => void} onComplete
 * @returns {(() => void) | null}
 */
function startTingelingCanvas(canvas, onComplete) {
  if (typeof canvas.getContext !== 'function') {
    console.error('Tingeling animation requires a canvas element.');
    return null;
  }

  const context = canvas.getContext('2d');
  if (!context) {
    console.error('Could not initialize the Tingeling 2D canvas.');
    return null;
  }
  const drawingContext = context;

  /** @type {number | null} */
  let frameId = null;
  /** @type {number | null} */
  let startedAt = null;

  /** @param {number} timestamp */
  const draw = (timestamp) => {
    startedAt ??= timestamp;
    const elapsed = timestamp - startedAt;
    if (elapsed >= lyrics.length * lyricLineDuration) {
      onComplete();
      return;
    }
    drawingContext.clearRect(0, 0, canvas.width, canvas.height);

    drawingContext.fillStyle = '#171b26';
    drawingContext.fillRect(0, 0, canvas.width, canvas.height);

    drawingContext.fillStyle = '#232b43';
    drawingContext.fillRect(0, 0, 296, 24);
    drawingContext.fillStyle = '#343f60';
    drawingContext.fillRect(0, 24, 296, 8);

    drawingContext.fillStyle = '#f4d35e';
    drawingContext.globalAlpha = 0.12;
    drawingContext.beginPath();
    drawingContext.moveTo(148, 24);
    drawingContext.lineTo(88, 145);
    drawingContext.lineTo(208, 145);
    drawingContext.closePath();
    drawingContext.fill();
    drawingContext.globalAlpha = 1;

    drawRolf(drawingContext, Math.floor(elapsed / 300) % 4, elapsed);

    if (typeof window.requestAnimationFrame === 'function') {
      frameId = window.requestAnimationFrame(draw);
    }
  };

  draw(0);
  startedAt = null;
  return () => {
    if (frameId !== null && typeof window.cancelAnimationFrame === 'function') {
      window.cancelAnimationFrame(frameId);
    }
  };
}

/** Initializes the hidden Tingeling easter egg. */
export function initTingelingEasterEgg() {
  const egg = dom.getRequiredElement('#tingeling-easter-egg');
  const closeButton = dom.getRequiredElement('#tingeling-easter-egg-close');
  const canvas = /** @type {HTMLCanvasElement} */ (
    dom.getRequiredElement('#tingeling-easter-egg-canvas')
  );
  let typed = '';
  /** @type {(() => void) | null} */
  let stopAnimation = null;

  function reveal() {
    egg.hidden = false;
    stopAnimation?.();
    stopAnimation = startTingelingCanvas(canvas, hide);
  }

  function hide() {
    egg.hidden = true;
    stopAnimation?.();
    stopAnimation = null;
  }

  window.addEventListener('keydown', (event) => {
    if (event.ctrlKey || event.metaKey || event.altKey || typeof event.key !== 'string') {
      return;
    }

    if (event.key.length !== 1) {
      return;
    }

    typed = (typed + event.key.toLocaleLowerCase()).slice(-sequence.length);
    if (typed === sequence) {
      reveal();
      typed = '';
    }
  });

  closeButton.addEventListener('click', () => {
    hide();
  });
  window.addEventListener('pagehide', hide);
}
