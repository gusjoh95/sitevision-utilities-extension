import assert from 'node:assert/strict';
import { markdownRenderer } from '../../../src/api/index.js';
import { FakeElement } from '../helpers/dom.js';
import { createEnvironment, viewUrl } from '../helpers/environment.js';
import { tagged } from '../helpers/support.js';

const test = tagged('api');

/** Serializes rendered nodes as compact HTML-like markup for comparison. */
function serialize(nodes) {
  return nodes
    .map((node) => {
      if (!(node instanceof FakeElement)) return node.textContent;
      const tag = node.tagName.toLowerCase();
      const href = tag === 'a' ? ` href="${node.href}" ${node.target} ${node.rel}` : '';
      return `<${tag}${href}>${serialize(node.childNodes)}</${tag}>`;
    })
    .join('');
}

function render(t, markdown) {
  const env = createEnvironment(t, { url: viewUrl('views/docs/docs.html') });
  env.document.baseURI = env.window.location.href;
  return serialize(markdownRenderer.renderMarkdown(markdown).children);
}

test('markdown renders headings, paragraphs, and nested lists', (t) => {
  const markdown = [
    '# Title',
    'First line',
    'continues here.',
    '',
    '- One',
    '  - Nested',
    '    - Deeper',
    '  - Sibling',
    '* Two',
    'After list',
    '###### Small',
    '####### Not a heading',
  ].join('\r\n');

  assert.equal(
    render(t, markdown),
    '<h1>Title</h1>' +
      '<p>First line continues here.</p>' +
      '<ul><li>One<ul><li>Nested<ul><li>Deeper</li></ul></li><li>Sibling</li></ul></li>' +
      '<li>Two</li></ul>' +
      '<p>After list</p>' +
      '<h6>Small</h6>' +
      '<p>####### Not a heading</p>'
  );
});

test('markdown list depth is capped one level below the previous item', (t) => {
  assert.equal(
    render(t, '- One\n      - Too deep\n- Two\n\n- New list'),
    '<ul><li>One<ul><li>Too deep</li></ul></li><li>Two</li></ul><ul><li>New list</li></ul>'
  );
});

test('markdown renders nested inline spans and code verbatim', (t) => {
  assert.equal(
    render(t, 'A **bold ~~struck~~** and `**code**` end'),
    '<p>A <strong>bold <del>struck</del></strong> and <code>**code**</code> end</p>'
  );
});

test('markdown links allow web and same-origin URLs only', (t) => {
  const html = render(
    t,
    '[web](https://example.test/a) [page](../changelog/changelog.html) [script](javascript:alert(1)) [bad](http://)'
  );
  const extensionUrl = new URL('views/changelog/changelog.html', viewUrl('')).href;

  assert.equal(
    html,
    '<p><a href="https://example.test/a" _blank noopener noreferrer>web</a> ' +
      `<a href="${extensionUrl}" _blank noopener noreferrer>page</a> script) bad</p>`
  );
});
