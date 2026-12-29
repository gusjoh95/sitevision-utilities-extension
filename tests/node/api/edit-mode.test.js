import assert from 'node:assert/strict';
import { editMode } from '../../../src/api/index.js';
import { createEnvironment } from '../helpers/environment.js';
import { tagged } from '../helpers/support.js';

const test = tagged('api');

test('edit URLs prefer the deepest node ID', async () => {
  const tab = { id: 42, url: 'https://example.test/edit/19.abc/properties/12.def/child/4.abc' };
  const info = await editMode.getEditInfo(tab);

  assert.equal(info.isEditMode, true);
  assert.deepEqual(info.nodes, ['4.abc', '12.def', '19.abc']);
  assert.equal(editMode.isEdit({ url: 'https://example.test/page' }), false);
});

test('editor state resolves a bare edit URL and matching view contexts without falling back', async (t) => {
  createEnvironment(t, {
    window: { editor: { appContext: { lastNode: { page: '19.abc', file: '12.def' } } } },
  });
  const nodesFor = async (path) =>
    (await editMode.getEditInfo({ id: 42, url: `https://example.test${path}` })).nodes;

  assert.deepEqual(await nodesFor('/edit'), ['19.abc']);
  assert.deepEqual(await nodesFor('/edit/19.abc/file'), ['12.def', '19.abc']);
  assert.deepEqual(await nodesFor('/edit/19.abc/template'), []);
});
