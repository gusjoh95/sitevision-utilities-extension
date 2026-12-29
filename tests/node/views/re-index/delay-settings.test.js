import assert from 'node:assert/strict';
import { i18n } from '../../../../src/api/index.js';
import { bindDelaySettings } from '../../../../src/views/re-index/modules/delaySettings.js';
import { FakeElement } from '../../helpers/dom.js';
import { createEnvironment } from '../../helpers/environment.js';
import { tagged } from '../../helpers/support.js';

const test = tagged('re-index');

class FakeNumberInput extends FakeElement {
  constructor(value) {
    super('input', { value: String(value) });
  }

  get valueAsNumber() {
    return this.value.trim() === '' ? NaN : Number(this.value);
  }
}

async function createDelaySettings(t, { reindex = '', api = '' } = {}) {
  const env = createEnvironment(t);
  await i18n.initialize();
  const buttons = {
    ok: new FakeElement('button'),
    cancel: new FakeElement('button'),
  };
  const dialog = new FakeElement('dialog', {
    selectors: {
      h2: new FakeElement('h2'),
      p: new FakeElement('p'),
      'button[value="ok"]': buttons.ok,
      'button[value="cancel"]': buttons.cancel,
    },
  });
  const reindexInput = new FakeNumberInput(reindex);
  const apiInput = new FakeNumberInput(api);
  const settings = bindDelaySettings({
    reindexDelayInput: reindexInput,
    apiDelayInput: apiInput,
    lowDelayWarning: dialog,
    defaultReindexDelayMs: 125,
    defaultApiDelayMs: 125,
  });

  return {
    env,
    dialog,
    buttons,
    reindexInput,
    apiInput,
    ...settings,
    async change(input, value) {
      input.value = String(value);
      await input.emit('change');
    },
  };
}

test('the warning dialog is localized', async (t) => {
  const { env, dialog, buttons } = await createDelaySettings(t);

  assert.equal(dialog.querySelector('h2').textContent, env.message('reindex_lowDelayWarning'));
  assert.equal(dialog.querySelector('p').textContent, env.message('reindex_lowDelayWarningText'));
  assert.equal(buttons.ok.textContent, env.message('common_ok'));
  assert.equal(buttons.cancel.textContent, env.message('common_cancel'));
});

test('delay inputs start from their defaults or stored values, rounded up to 25 ms', async (t) => {
  const h = await createDelaySettings(t, { reindex: '', api: '110' });

  assert.equal(h.reindexInput.value, '125');
  assert.equal(h.getReindexDelayMs(), 125);
  assert.equal(h.apiInput.value, '125');
  assert.equal(h.getApiDelayMs(), 125);
});

test('a stored delay below 100 ms is kept without confirmation', async (t) => {
  const h = await createDelaySettings(t, { reindex: '50' });

  assert.equal(h.getReindexDelayMs(), 50);
  assert.equal(h.dialog.modalCount, undefined);
});

test('changed delays are normalized without confirmation at 100 ms or more', async (t) => {
  const h = await createDelaySettings(t);

  await h.change(h.reindexInput, 101);
  assert.equal(h.reindexInput.value, '125');
  assert.equal(h.getReindexDelayMs(), 125);

  await h.change(h.reindexInput, 100);
  assert.equal(h.getReindexDelayMs(), 100);

  await h.change(h.reindexInput, 9999999);
  assert.equal(h.reindexInput.value, '60000');
  assert.equal(h.getReindexDelayMs(), 60000);

  await h.change(h.apiInput, '');
  assert.equal(h.apiInput.value, '125');
  assert.equal(h.getApiDelayMs(), 125);
  assert.equal(h.dialog.modalCount, undefined);
});

test('a delay below 100 ms is only applied once the warning is confirmed', async (t) => {
  const h = await createDelaySettings(t);

  await h.change(h.reindexInput, 30);
  assert.equal(h.dialog.modalCount, 1);
  assert.equal(h.getReindexDelayMs(), 125);

  await h.dialog.close('ok');
  assert.equal(h.getReindexDelayMs(), 50);
  assert.equal(h.reindexInput.value, '50');
});

test('cancelling the warning restores the last accepted delay and asks again next time', async (t) => {
  const h = await createDelaySettings(t);

  await h.change(h.reindexInput, 30);
  await h.dialog.close('cancel');
  assert.equal(h.getReindexDelayMs(), 125);
  assert.equal(h.reindexInput.value, '125');

  await h.change(h.reindexInput, 30);
  assert.equal(h.dialog.modalCount, 2);
});

test('closing the warning without a choice keeps the last accepted delay', async (t) => {
  const h = await createDelaySettings(t);

  await h.change(h.reindexInput, 30);
  await h.dialog.close();

  assert.equal(h.getReindexDelayMs(), 125);
  assert.equal(h.reindexInput.value, '125');
});

test('one confirmation covers both delay inputs', async (t) => {
  const h = await createDelaySettings(t);

  await h.change(h.reindexInput, 30);
  await h.dialog.close('ok');
  await h.change(h.apiInput, 30);

  assert.equal(h.dialog.modalCount, 1);
  assert.equal(h.getApiDelayMs(), 50);
  assert.equal(h.apiInput.value, '50');
});

test('binding fails clearly when the warning dialog is incomplete', async (t) => {
  createEnvironment(t);

  assert.throws(
    () =>
      bindDelaySettings({
        reindexDelayInput: new FakeNumberInput(''),
        apiDelayInput: new FakeNumberInput(''),
        lowDelayWarning: new FakeElement('dialog'),
        defaultReindexDelayMs: 125,
        defaultApiDelayMs: 125,
      }),
    /Low-delay dialog is missing a required element\./
  );
});
