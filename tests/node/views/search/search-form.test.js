import assert from 'node:assert/strict';
import { i18n } from '../../../../src/api/index.js';
import { createSearchHarness } from '../../helpers/search.js';
import { ANY, tagged } from '../../helpers/support.js';

const test = tagged('search');

test('search uses lowercase Standard Index fields by default', async (t) => {
  const h = await createSearchHarness(t);
  await h.start();

  const initialOptions = JSON.parse(new URL(h.requestUrl.href).searchParams.get('json'));
  assert.deepEqual(initialOptions.fields, ['id', 'name', 'title', 'url', 'svtype', 'modified']);
  assert.ok(initialOptions.fields.every((field) => field === field.toLowerCase()));
});

test('search console loads searchable indexes and sends queries through the target tab', async (t) => {
  const h = await createSearchHarness(t);
  await h.start();
  assert.equal(h.resultStatus.hidden, true);
  assert.equal(h.requests[0].url.pathname, '/rest-api/1/1/2.abc_indexRepository/nodes');
  assert.deepEqual(
    h.index.options.slice(1).map((option) => option.value),
    ['303.custom', '303.online-v1', '301.user-v1']
  );
  assert.equal(h.index.value, '303.online-v1');
  assert.equal(h.submitButton.disabled, false);
  const initialRequestUrl = new URL(h.requestUrl.href);
  assert.equal(initialRequestUrl.pathname, '/rest-api/1/1/303.online-v1/search');
  assert.deepEqual(JSON.parse(initialRequestUrl.searchParams.get('json')), {
    query: '*:*',
    limit: 25,
    fields: ['id', 'name', 'title', 'url', 'svtype', 'modified'],
  });

  h.query.value = '+name.analyzed:(test & more)';
  h.filter.value = '  +svtype:page  ';
  h.fields.value = ' id, title, URI, , svtype, ';
  await h.query.emit('input');
  await h.filter.emit('input');
  await h.fields.emit('input');
  await h.submit();
  const search = h.requests.at(-1);
  assert.equal(h.requestUrl.href, search.url.href);
  assert.equal(search.url.pathname, '/rest-api/1/1/303.online-v1/search');
  assert.equal(search.url.searchParams.get('format'), 'json');
  assert.deepEqual(h.searchOptions(), {
    query: h.query.value,
    filterQuery: '+svtype:page',
    fields: ['id', 'title', 'URI', 'svtype'],
    limit: 25,
  });

  assert.equal(search.headers['X-Requested-With'], 'Sitevision-Utilities-Extension');
  assert.deepEqual(JSON.parse(h.results.textContent), h.state.searchResponse);
  assert.match(h.status.textContent, h.env.messagePattern('search_results', 1, ANY));
  assert.equal(h.copyResults.disabled, false);
  const resultStatus = h.status.textContent;
  await h.copyResults.emit('click');
  assert.equal(h.env.clipboard.writes.at(-1), h.results.textContent);
  assert.equal(h.status.textContent, resultStatus);

  h.limit.value = '50';
  await h.limit.emit('change');
  assert.equal(JSON.parse(new URL(h.requestUrl.href).searchParams.get('json')).limit, 50);
  await h.submit();
  assert.equal(h.searchOptions().limit, 50);
});

test('search reports clipboard errors', async (t) => {
  const h = await createSearchHarness(t);
  await h.start();
  await h.submit();
  const resultStatus = h.status.textContent;
  let shouldFail = true;
  t.mock.method(navigator.clipboard, 'writeText', async () => {
    if (shouldFail) throw new Error('Clipboard unavailable');
  });

  await h.copyResults.emit('click');
  assert.equal(h.copyError.textContent, h.errorMessage('Clipboard unavailable'));
  assert.equal(h.status.textContent, resultStatus);
  assert.equal(h.error.textContent, '');
  await h.env.emitRuntimeMessage({ type: 'TARGET_LOST', tabId: 42, reason: 'closed' });
  const targetWarning = h.error.textContent;
  shouldFail = false;
  await h.copyResults.emit('click');
  assert.equal(h.copyError.textContent, '');
  assert.equal(h.error.textContent, targetWarning);
});

test('sorting validates fields and preserves rule order, direction and removal', async (t) => {
  const h = await createSearchHarness(t);
  await h.start();
  await h.addSort.emit('click');
  await h.addSort.emit('click');
  const [first, second] = h.sortRows;
  first.field.value = ' lastModified.sortable ';
  await first.direction.emit('click');
  second.field.value = '   ';
  const requestCount = h.requests.length;
  await h.submit();
  assert.equal(h.requests.length, requestCount);
  assert.equal(second.field.validityMessage, h.env.message('search_sortFieldRequired'));

  second.field.value = 'name.sortable';
  await second.field.emit('input');
  assert.equal(second.field.validityMessage, '');
  await h.submit();
  assert.equal(h.requestUrl.href, h.requests.at(-1).url.href);
  assert.deepEqual(h.searchOptions().sortFields, [
    { name: 'lastModified.sortable', desc: true },
    { name: 'name.sortable', desc: false },
  ]);
  await first.direction.emit('click');
  await h.submit();
  assert.deepEqual(h.searchOptions().sortFields, [
    { name: 'lastModified.sortable', desc: false },
    { name: 'name.sortable', desc: false },
  ]);
  await first.removeButton.emit('click');
  await h.submit();
  assert.deepEqual(h.searchOptions().sortFields, [{ name: 'name.sortable', desc: false }]);
  await second.removeButton.emit('click');
  await h.submit();
  assert.equal(h.sortRows.length, 0);
  assert.equal('sortFields' in h.searchOptions(), false);
});

test('new sort rows use the selected language', async (t) => {
  const h = await createSearchHarness(t);
  h.env.setLocale('sv');
  await i18n.initialize();
  await h.start();
  await h.addSort.emit('click');
  const [row] = h.sortRows;
  assert.equal(row.fieldLabel.textContent, h.env.message('search_sortField'));
  assert.equal(row.direction.getAttribute('aria-label'), h.env.message('search_sortDescending'));
  assert.equal(row.removeButton.getAttribute('aria-label'), h.env.message('search_removeSort'));
});

test('search omits empty optional fields and reports returned hits against the selected limit', async (t) => {
  const h = await createSearchHarness(t);
  await h.start();
  h.filter.value = ' ';
  h.fields.value = ' , ';
  h.state.searchResponse = Array.from({ length: 25 }, (_, id) => ({ id: String(id) }));
  await h.submit();
  assert.deepEqual(h.searchOptions(), { query: '*:*', limit: 25 });
  assert.match(h.status.textContent, h.env.messagePattern('search_resultsAtLimit', 25, ANY));

  for (const limit of [100, 500]) {
    h.limit.value = String(limit);
    const requestCount = h.requests.length;
    await h.submit();
    assert.equal(h.requests.length, requestCount + 1);
    assert.equal(h.searchOptions().limit, limit);
    assert.match(h.status.textContent, h.env.messagePattern('search_results', 25, ANY));
  }
  h.state.searchResponse = [];
  await h.submit();
  assert.equal(h.results.textContent, '[]');
  assert.equal(h.resultStatus.hidden, false);
  assert.equal(h.badge.textContent, h.env.message('search_badgeCurrent'));
  assert.equal(h.badge.classList.contains('badge-success'), true);
  assert.match(h.status.textContent, h.env.messagePattern('search_results', 0, ANY));
});

test('search rejects invalid responses and retains previous results as stale', async (t) => {
  const h = await createSearchHarness(t);
  await h.start();
  await h.submit();
  const previous = h.results.textContent;
  h.state.searchResponse = { unexpected: 'object' };
  await h.submit();
  assert.equal(h.error.textContent, h.errorMessage(h.env.message('search_invalidResults')));
  assert.equal(h.results.textContent, previous);
  assert.equal(h.badge.textContent, h.env.message('search_badgeStale'));
  assert.equal(h.badge.classList.contains('badge-warn'), true);
  assert.equal(h.status.textContent, '');
});

test('search validates query and limit and supports keyboard submission', async (t) => {
  const h = await createSearchHarness(t);
  await h.start();
  const requestCount = h.requests.length;
  h.query.value = ' ';
  await h.submit();
  assert.equal(h.requests.length, requestCount);
  assert.equal(h.query.validityMessage, h.env.message('search_queryRequired'));
  h.query.value = '*:*';
  await h.query.emit('input');
  assert.equal(h.query.validityMessage, '');
  h.limit.value = '501';
  await h.submit();
  assert.equal(h.requests.length, requestCount);
  assert.equal(h.limit.validityMessage, h.env.message('search_invalidLimit'));
  h.limit.value = '10';
  await h.limit.emit('change');
  assert.equal(h.limit.validityMessage, '');

  for (const modifier of ['ctrlKey', 'metaKey']) {
    const event = await h.query.emit('keydown', { key: 'Enter', [modifier]: true });
    assert.equal(event.defaultPrevented, true);
  }
  assert.equal(h.shortcutSubmissions.mock.callCount(), 2);
});

test('search displays HTTP failures and retains previous results until a successful refresh', async (t) => {
  const h = await createSearchHarness(t);
  await h.start();
  await h.submit();
  const previous = h.results.textContent;
  for (const [status, messageKey] of [
    [400, 'search_badRequest'],
    [403, 'search_accessDenied'],
    [404, 'search_notFound'],
  ]) {
    h.state.responseStatus = status;
    await h.submit();
    assert.equal(
      h.error.textContent,
      h.errorMessage(`${h.env.message(messageKey)} (HTTP ${status})`)
    );
    assert.equal(h.results.textContent, previous);
    assert.equal(h.badge.textContent, h.env.message('search_badgeStale'));
    assert.equal(h.submitButton.disabled, false);
  }
  h.state.responseStatus = 200;
  h.index.value = '303.custom';
  await h.index.emit('change');
  assert.equal(h.error.textContent, '');
  assert.equal(h.badge.textContent, h.env.message('search_badgeCurrent'));
});
