import assert from 'node:assert/strict';
import test from 'node:test';
import { editMode } from '../../src/api/index.js';
import { preserveGlobals } from '../helpers/support.js';

test('edit URLs prefer the deepest node ID', async () => {
  const tab = { id: 42, url: 'https://example.test/edit/19.abc/properties/12.def/child/4.abc' };
  const info = await editMode.getEditInfo(tab);

  assert.equal(info.isEditMode, true);
  assert.deepEqual(info.nodes, ['4.abc', '12.def', '19.abc']);
  assert.equal(editMode.isEdit({ url: 'https://example.test/page' }), false);
});

test('editor state resolves a bare edit URL and matching view contexts without falling back', async (t) => {
  preserveGlobals(t, ['browser', 'window']);
  globalThis.window = {
    editor: { appContext: { lastNode: { page: '19.abc', file: '12.def' } } },
  };
  globalThis.browser = {
    scripting: {
      async executeScript({ func, args }) {
        return [{ result: await func(...args) }];
      },
    },
  };

  assert.deepEqual(
    (await editMode.getEditInfo({ id: 42, url: 'https://example.test/edit' })).nodes,
    ['19.abc']
  );
  assert.deepEqual(
    (await editMode.getEditInfo({ id: 42, url: 'https://example.test/edit/19.abc/file' })).nodes,
    ['12.def', '19.abc']
  );
  assert.deepEqual(
    (await editMode.getEditInfo({ id: 42, url: 'https://example.test/edit/19.abc/template' }))
      .nodes,
    []
  );
});
