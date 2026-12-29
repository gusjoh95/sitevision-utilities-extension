import assert from 'node:assert/strict';
import { createSearchHarness } from '../../helpers/search.js';
import { deferred, tagged } from '../../helpers/support.js';

const test = tagged('search');

test('an in-flight search deduplicates submission and queues a version change', async (t) => {
  const h = await createSearchHarness(t);
  await h.start();
  const tabAccess = deferred();
  h.env.hooks.beforeTabAccess = () => tabAccess.promise;
  const pendingSearch = h.submit();
  try {
    const requestCount = h.requests.length;
    assert.equal(h.submitButton.disabled, false);
    assert.equal(h.sortFieldset.disabled, false);
    await h.submit();
    await h.changeVersion('0');
    assert.equal(h.requests.length, requestCount);
  } finally {
    tabAccess.resolve();
    await pendingSearch;
  }
  assert.equal(h.requests.length, 4);
  assert.equal(h.requests.at(-1).url.pathname, '/rest-api/1/0/303.online-v1/search');
  assert.equal(h.submitButton.disabled, false);
  assert.equal(h.sortFieldset.disabled, false);
});

test('automatic refresh starts only after a successful search, including empty results', async (t) => {
  const h = await createSearchHarness(t);
  await h.start();
  h.query.value = 'title:one';
  await h.query.emit('input');
  await h.query.emit('change');
  h.index.value = '303.custom';
  await h.index.emit('change');
  h.limit.value = '50';
  await h.limit.emit('change');
  assert.equal(h.requests.length, 1);

  h.state.searchResponse = [];
  await h.submit();
  assert.equal(h.results.textContent, '[]');
  const requestCount = h.requests.length;
  await h.query.emit('change');
  assert.equal(h.requests.length, requestCount);

  h.query.value = 'title:two';
  await h.query.emit('input');
  assert.equal(h.requests.length, requestCount);
  assert.equal(h.badge.textContent, h.env.message('search_badgeStale'));
  await h.query.emit('change');
  assert.equal(h.requests.length, requestCount + 1);
  assert.ok(h.timers.delays.includes(150), 'text commits are debounced by 150 ms');
  assert.equal(h.searchOptions().query, 'title:two');
  assert.equal(h.badge.textContent, h.env.message('search_badgeCurrent'));
});

test('a first in-flight search marks later edits as unsent and refreshes after success', async (t) => {
  const h = await createSearchHarness(t);
  await h.start();
  const started = deferred();
  const release = deferred();
  let executions = 0;
  h.env.hooks.beforeExecute = () => {
    if (++executions === 1) {
      started.resolve();
      return release.promise;
    }
  };
  const pending = h.submit();
  try {
    await started.promise;
    assert.equal(h.badge.textContent, h.env.message('search_badgeSearching'));
    assert.equal(h.badge.classList.contains('badge-running'), true);
    h.query.value = 'title:edited';
    await h.query.emit('input');
    assert.equal(h.badge.textContent, h.env.message('search_badgeUnsent'));
    await h.query.emit('change');
  } finally {
    release.resolve();
    await pending;
  }
  assert.equal(executions, 2);
  assert.equal(h.searchOptions().query, 'title:edited');
  assert.equal(h.badge.textContent, h.env.message('search_badgeCurrent'));
});

test('invalid drafts retain results without searching and valid sort changes refresh them', async (t) => {
  const h = await createSearchHarness(t);
  await h.start();
  await h.submit();
  const previous = h.results.textContent;
  const requestCount = h.requests.length;

  h.query.value = ' ';
  await h.query.emit('input');
  await h.query.emit('change');
  assert.equal(h.requests.length, requestCount);
  assert.equal(h.query.validityMessage, '');
  assert.equal(h.results.textContent, previous);
  assert.equal(h.badge.textContent, h.env.message('search_badgeStale'));
  assert.equal(h.copyResults.disabled, false);

  h.query.value = '*:*';
  await h.query.emit('input');
  await h.addSort.emit('click');
  const [row] = h.sortRows;
  await row.direction.emit('click');
  assert.equal(h.requests.length, requestCount);
  assert.ok(!row.field.validityMessage);
  assert.equal(h.badge.textContent, h.env.message('search_badgeStale'));

  row.field.value = 'modified';
  await row.field.emit('input');
  assert.equal(h.requests.length, requestCount);
  await row.field.emit('change');
  assert.equal(h.requests.length, requestCount + 1);
  assert.deepEqual(h.searchOptions().sortFields, [{ name: 'modified', desc: true }]);
  await row.direction.emit('click');
  assert.equal(h.requests.length, requestCount + 2);
  assert.equal(h.searchOptions().sortFields[0].desc, false);
  await row.removeButton.emit('click');
  assert.equal(h.requests.length, requestCount + 3);
  assert.equal('sortFields' in h.searchOptions(), false);
  assert.equal(h.badge.textContent, h.env.message('search_badgeCurrent'));
});

test('index, version and limit refresh using current field values', async (t) => {
  const h = await createSearchHarness(t);
  await h.start();
  await h.submit();
  h.index.value = '303.custom';
  await h.index.emit('change');
  assert.equal(h.requests.at(-1).url.pathname, '/rest-api/1/1/303.custom/search');

  h.state.indexResponse = h.state.indexResponse.filter((node) => node.id !== '303.custom');
  const beforeVersion = h.requests.length;
  await h.changeVersion('0');
  assert.equal(h.requests.length, beforeVersion + 2);
  assert.equal(h.requests.at(-2).url.pathname, '/rest-api/1/0/2.abc_indexRepository/nodes');
  assert.equal(h.requests.at(-1).url.pathname, '/rest-api/1/0/303.online-v1/search');

  h.filter.value = '+svtype:page';
  await h.filter.emit('input');
  h.limit.value = '100';
  await h.limit.emit('change');
  assert.equal(h.searchOptions().limit, 100);
  assert.equal(h.searchOptions().filterQuery, '+svtype:page');
  const requestCount = h.requests.length;
  await h.filter.emit('change');
  assert.equal(h.requests.length, requestCount);
});

test('a text commit followed immediately by submit, index or version change is coalesced', async (t) => {
  const h = await createSearchHarness(t);
  await h.start();
  await h.submit();

  h.query.value = 'title:submit';
  await h.query.emit('input');
  let count = h.requests.length;
  let commit = h.query.emit('change');
  await h.submit();
  await commit;
  assert.equal(h.requests.length, count + 1);
  assert.equal(h.searchOptions().query, 'title:submit');

  h.query.value = 'title:index';
  await h.query.emit('input');
  count = h.requests.length;
  commit = h.query.emit('change');
  h.index.value = '303.custom';
  await h.index.emit('change');
  await commit;
  assert.equal(h.requests.length, count + 1);
  assert.equal(h.requests.at(-1).url.pathname, '/rest-api/1/1/303.custom/search');
  assert.equal(h.searchOptions().query, 'title:index');

  h.query.value = 'title:version';
  await h.query.emit('input');
  count = h.requests.length;
  commit = h.query.emit('change');
  await h.changeVersion('0');
  await commit;
  assert.equal(h.requests.length, count + 2);
  assert.equal(h.requests.at(-1).url.pathname, '/rest-api/1/0/303.custom/search');
  assert.equal(h.searchOptions().query, 'title:version');
});

test('a text commit during index loading does not cancel the queued refresh', async (t) => {
  const h = await createSearchHarness(t);
  await h.start();
  await h.submit();
  const started = deferred();
  const release = deferred();
  let executions = 0;
  h.env.hooks.beforeExecute = () => {
    if (++executions === 1) {
      started.resolve();
      return release.promise;
    }
  };
  const pending = h.changeVersion('0');
  try {
    await started.promise;
    h.query.value = 'title:edited';
    await h.query.emit('change');
  } finally {
    release.resolve();
    await pending;
  }
  assert.equal(executions, 2);
  assert.equal(h.searchOptions().query, 'title:edited');
  assert.equal(h.requests.at(-1).url.pathname, '/rest-api/1/0/303.online-v1/search');
});

test('queued changes replace obsolete searches and a submit does not duplicate them', async (t) => {
  const h = await createSearchHarness(t);
  await h.start();
  await h.submit();
  const previous = h.results.textContent;
  const firstStarted = deferred();
  const secondStarted = deferred();
  const firstRelease = deferred();
  const secondRelease = deferred();
  let executions = 0;
  h.env.hooks.beforeExecute = () => {
    executions++;
    if (executions === 1) {
      firstStarted.resolve();
      return firstRelease.promise;
    }
    if (executions === 2) {
      secondStarted.resolve();
      return secondRelease.promise;
    }
  };
  h.query.value = 'title:first';
  await h.query.emit('input');
  const pending = h.query.emit('change');
  try {
    await firstStarted.promise;
    await h.submit();
    h.query.value = 'title:latest';
    await h.query.emit('input');
    await h.query.emit('change');
    await h.submit();
    h.state.searchResponse = [{ title: 'obsolete' }];
    firstRelease.resolve();
    await secondStarted.promise;
    assert.equal(h.results.textContent, previous);
    assert.equal(h.badge.textContent, h.env.message('search_badgeSearching'));
    h.state.searchResponse = [{ title: 'latest' }];
  } finally {
    firstRelease.resolve();
    secondRelease.resolve();
    await pending;
  }
  assert.equal(executions, 2);
  assert.equal(h.searchOptions().query, 'title:latest');
  assert.deepEqual(JSON.parse(h.results.textContent), [{ title: 'latest' }]);
  assert.equal(h.badge.textContent, h.env.message('search_badgeCurrent'));
});

test('a queued manual submit can refresh an already displayed query', async (t) => {
  const h = await createSearchHarness(t);
  await h.start();
  await h.submit();
  const before = h.requests.length;
  const originalQuery = h.query.value;
  const started = deferred();
  const release = deferred();
  h.env.hooks.beforeExecute = () => {
    started.resolve();
    return release.promise;
  };

  h.query.value = 'title:obsolete';
  await h.query.emit('input');
  const pending = h.submit();
  try {
    await started.promise;
    h.query.value = originalQuery;
    await h.query.emit('input');
    await h.submit();
    h.state.searchResponse = [{ title: 'refreshed' }];
  } finally {
    release.resolve();
    await pending;
  }

  assert.equal(h.requests.length, before + 2);
  assert.equal(h.searchOptions().query, originalQuery);
  assert.deepEqual(JSON.parse(h.results.textContent), [{ title: 'refreshed' }]);
  assert.equal(h.badge.textContent, h.env.message('search_badgeCurrent'));
});

test('queued refreshes use committed values and ignore later drafts', async (t) => {
  const h = await createSearchHarness(t);
  await h.start();
  await h.submit();

  h.query.value = 'title:blurred';
  await h.query.emit('input');
  const textCommit = h.query.emit('change');
  h.query.value = 'title:draft';
  await h.query.emit('input');
  await textCommit;
  assert.equal(h.searchOptions().query, 'title:blurred');

  const started = deferred();
  const release = deferred();
  let executions = 0;
  h.env.hooks.beforeExecute = () => {
    if (++executions === 1) {
      started.resolve();
      return release.promise;
    }
  };
  h.query.value = 'title:first';
  await h.query.emit('input');
  const pending = h.query.emit('change');
  try {
    await started.promise;
    h.query.value = 'title:queued';
    await h.query.emit('input');
    await h.query.emit('change');
    h.query.value = 'title:draft';
    await h.query.emit('input');
  } finally {
    release.resolve();
    await pending;
  }
  assert.equal(executions, 2);
  assert.equal(h.searchOptions().query, 'title:queued');
  assert.equal(h.badge.textContent, h.env.message('search_badgeStale'));
});

test('a failed obsolete search keeps current results when the form is reverted', async (t) => {
  const h = await createSearchHarness(t);
  await h.start();
  await h.submit();
  const previous = h.results.textContent;
  const previousStatus = h.status.textContent;
  const requestCount = h.requests.length;
  const started = deferred();
  const release = deferred();
  h.env.hooks.beforeExecute = () => {
    started.resolve();
    return release.promise;
  };
  const original = h.query.value;
  h.query.value = 'title:obsolete';
  await h.query.emit('input');
  const pending = h.query.emit('change');
  try {
    await started.promise;
    h.query.value = original;
    await h.query.emit('input');
    await h.query.emit('change');
    h.state.responseStatus = 503;
  } finally {
    release.resolve();
    await pending;
  }
  assert.equal(h.requests.length, requestCount + 1);
  assert.equal(h.results.textContent, previous);
  assert.equal(h.status.textContent, previousStatus);
  assert.equal(h.error.textContent, '');
  assert.equal(h.badge.textContent, h.env.message('search_badgeCurrent'));
});
