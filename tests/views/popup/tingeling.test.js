import assert from 'node:assert/strict';
import { initTingelingEasterEgg } from '../../../src/views/popup/modules/tingeling.js';
import { createEnvironment } from '../../helpers/environment.js';
import { tagged } from '../../helpers/support.js';

const test = tagged('popup');

function createHarness(t) {
  const rectangles = [];
  const texts = [];
  const textColors = [];
  const callbacks = new Map();
  let nextId = 0;
  const context = {
    fillStyle: '',
    clearRect() {
      rectangles.length = 0;
      texts.length = 0;
      textColors.length = 0;
    },
    fillRect(x, y, width, height) {
      rectangles.push({ color: this.fillStyle, x, y, width, height });
    },
    fillText(text) {
      texts.push(text);
      textColors.push(this.fillStyle);
    },
    beginPath() {},
    moveTo() {},
    lineTo() {},
    closePath() {},
    fill() {},
  };
  const env = createEnvironment(t, {
    elements: {
      '#tingeling-easter-egg': { hidden: true },
      '#tingeling-easter-egg-close': {},
      '#tingeling-easter-egg-canvas': {
        width: 296,
        height: 224,
        getContext: () => context,
      },
    },
    window: {
      requestAnimationFrame(callback) {
        callbacks.set(++nextId, callback);
        return nextId;
      },
      cancelAnimationFrame(id) {
        callbacks.delete(id);
      },
    },
  });
  initTingelingEasterEgg();
  return {
    env,
    rectangles,
    texts,
    textColors,
    callbacks,
    egg: env.$('#tingeling-easter-egg'),
    async reveal() {
      for (const key of 'TINGELING') {
        await env.window.emit('keydown', { key });
      }
    },
    frame(timestamp) {
      const [id, callback] = callbacks.entries().next().value;
      callbacks.delete(id);
      callback(timestamp);
    },
  };
}

test('typing tingeling starts drawing and closing cancels the animation', async (t) => {
  const h = createHarness(t);
  assert.equal(h.callbacks.size, 0);
  await h.reveal();

  assert.equal(h.egg.hidden, false);
  assert.ok(h.rectangles.length > 0);
  assert.equal(h.callbacks.size, 1);
  await h.reveal();
  assert.equal(h.callbacks.size, 1);
  await h.env.$('#tingeling-easter-egg-close').emit('click');
  assert.equal(h.egg.hidden, true);
  assert.equal(h.callbacks.size, 0);
});

test('modifier keys and a partial sequence do not reveal the easter egg', async (t) => {
  const h = createHarness(t);
  await h.env.window.emit('keydown', { key: 't', ctrlKey: true });
  await h.env.window.emit('keydown', { key: 'i' });
  await h.env.window.emit('keydown', { key: 'n' });

  assert.equal(h.egg.hidden, true);
  assert.equal(h.callbacks.size, 0);
});

test('the microphone remains inside the gripping hand through each dance pose', async (t) => {
  const h = createHarness(t);
  await h.reveal();
  for (const timestamp of [1000, 1300, 1600, 1900]) {
    h.frame(timestamp);
    const handle = h.rectangles.find(
      (rect) => rect.color === '#0d0f14' && rect.width === 6 && rect.height === 26
    );
    const hand = h.rectangles.find(
      (rect) => rect.color === '#ecc4a0' && rect.width === 12 && rect.height === 8
    );
    assert.ok(handle);
    assert.ok(hand);
    assert.equal(handle.x + handle.width / 2, hand.x + hand.width / 2);
    assert.ok(hand.y > handle.y && hand.y + hand.height < handle.y + handle.height);
  }
});

test('lyrics advance two lines at a time with each line highlighted in turn', async (t) => {
  const h = createHarness(t);
  const pages = [
    ['vacker och skir,', 'som sagornas fe'],
    ['men oberäknelig', 'dé é du mé'],
    ['jag har en önskan,', 'en önskan jag har'],
    ['en fråga som', 'kräver ett svar.'],
    ['tingeling tingeling -', 'betyder jag ingenting?'],
  ];
  await h.reveal();
  h.frame(100000);
  for (const [pageIndex, lines] of pages.entries()) {
    for (const [elapsed, activeLine] of [
      [0, 0],
      [1599, 0],
      [1600, 1],
      [3199, 1],
    ]) {
      h.frame(100000 + pageIndex * 3200 + elapsed);
      assert.deepEqual(h.texts, ['ROLF PIHLMAN', 'TINGELING', ...lines]);
      assert.deepEqual(
        h.textColors.slice(-2),
        [0, 1].map((line) => (line === activeLine ? '#fff4dc' : '#8b91a3'))
      );
      assert.equal(h.egg.hidden, false);
    }
  }
  await h.env.window.emit('pagehide');
  assert.equal(h.callbacks.size, 0);
});

test('the performance closes after the last line and can be started again', async (t) => {
  const h = createHarness(t);
  await h.reveal();
  h.frame(100000);
  h.frame(115999);
  assert.equal(h.egg.hidden, false);
  assert.deepEqual(h.texts.slice(-2), ['tingeling tingeling -', 'betyder jag ingenting?']);
  h.frame(116000);
  assert.equal(h.egg.hidden, true);
  assert.equal(h.callbacks.size, 0);
  await h.reveal();
  assert.equal(h.egg.hidden, false);
  assert.deepEqual(h.texts.slice(-2), ['vacker och skir,', 'som sagornas fe']);
  h.frame(200000);
  assert.equal(h.egg.hidden, false);
  assert.equal(h.callbacks.size, 1);
});

test('an unavailable drawing context reports an explicit error', async (t) => {
  const h = createHarness(t);
  const error = t.mock.method(console, 'error', () => {});
  h.env.$('#tingeling-easter-egg-canvas').getContext = () => null;
  await h.reveal();
  assert.equal(error.mock.callCount(), 1);
  assert.equal(h.callbacks.size, 0);
});
