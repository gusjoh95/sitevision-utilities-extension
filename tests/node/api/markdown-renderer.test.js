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
      const target = node.target ? ` ${node.target} ${node.rel}` : '';
      const href = tag === 'a' ? ` href="${node.href}"${target}` : '';
      const className = node.className ? ` class="${node.className}"` : '';
      const id = node.id ? ` id="${node.id}"` : '';
      const role = node.hasAttribute('role') ? ` role="${node.getAttribute('role')}"` : '';
      const start = node.hasAttribute('start') ? ` start="${node.getAttribute('start')}"` : '';
      return `<${tag}${id}${href}${role}${className}${start}>${serialize(node.childNodes)}</${tag}>`;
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
    '<h1 id="title">Title</h1>' +
      '<p>First line continues here.</p>' +
      '<ul><li>One<ul><li>Nested<ul><li>Deeper</li></ul></li><li>Sibling</li></ul></li>' +
      '<li>Two</li></ul>' +
      '<p>After list</p>' +
      '<h6 id="small">Small</h6>' +
      '<p>####### Not a heading</p>'
  );
});

test('markdown list depth is capped one level below the previous item', (t) => {
  assert.equal(
    render(t, '- One\n      - Too deep\n- Two\n\n- New list'),
    '<ul><li>One<ul><li>Too deep</li></ul></li><li>Two</li></ul><ul><li>New list</li></ul>'
  );
});

test('markdown renders numbered lists and starts a new list when the marker type changes', (t) => {
  assert.equal(
    render(t, '1. Open\n  - Detail\n  1. Sub step\n2) Run\n- Bullet\n\n3. Resume'),
    '<ol><li>Open<ul><li>Detail</li></ul><ol><li>Sub step</li></ol></li><li>Run</li></ol>' +
      '<ul><li>Bullet</li></ul>' +
      '<ol start="3"><li>Resume</li></ol>'
  );
});

test('markdown renders block quotes, and GitHub alerts as note callouts', (t) => {
  assert.equal(
    render(
      t,
      'Intro\n> [!warning]\n> First\n> continues.\n>\n> Second\n\n> [!NOTE] inline\n\n> [!OTHER]\n> Plain `quote`'
    ),
    '<p>Intro</p>' +
      '<div role="note" class="callout callout--warning"><p class="callout-title">Warning</p>' +
      '<p>First continues.</p><p>Second</p></div>' +
      '<blockquote><p>[!NOTE] inline</p></blockquote>' +
      '<blockquote><p>[!OTHER] Plain <code>quote</code></p></blockquote>'
  );
});

test('markdown renders pipe tables only with a delimiter row', (t) => {
  assert.equal(
    render(
      t,
      'a | b\n\n| Name | **Value** |\n| :--- | --- |\n| One | `1` | extra |\n| Short |\nAfter'
    ),
    '<p>a | b</p>' +
      '<table><thead><tr><th>Name</th><th><strong>Value</strong></th></tr></thead>' +
      '<tbody><tr><td>One</td><td><code>1</code></td></tr><tr><td>Short</td><td></td></tr></tbody></table>' +
      '<p>After</p>'
  );
});

test('markdown renders nested inline spans and code verbatim', (t) => {
  assert.equal(
    render(t, 'A **bold ~~struck~~** and `**code**` end'),
    '<p>A <strong>bold <s>struck</s></strong> and <code>**code**</code> end</p>'
  );
});

test('markdown gives headings GitHub-style IDs and keeps section links on the page', (t) => {
  assert.equal(
    render(
      t,
      '## Online/Offline **model**\n## L\u00f6st & fast_1\n## Online/Offline model\n[Go](#onlineoffline-model)\n### [Standard](https://example.test) index'
    ),
    '<h2 id="onlineoffline-model">Online/Offline <strong>model</strong></h2>' +
      '<h2 id="l\u00f6st--fast_1">L\u00f6st & fast_1</h2>' +
      '<h2 id="onlineoffline-model-1">Online/Offline model</h2>' +
      '<p><a href="#onlineoffline-model">Go</a></p>' +
      '<h3 id="standard-index"><a href="https://example.test/" _blank noopener noreferrer>' +
      'Standard<span class="sr-only"> (opens in a new tab)</span></a> index</h3>'
  );
});

test('markdown links allow web and same-origin URLs only and announce new tabs', (t) => {
  const html = render(
    t,
    '[web](https://example.test/a) [page](../changelog/changelog.html) [script](javascript:alert(1)) [bad](http://)'
  );
  const extensionUrl = new URL('views/changelog/changelog.html', viewUrl('')).href;
  const newTab = '<span class="sr-only"> (opens in a new tab)</span>';

  assert.equal(
    html,
    `<p><a href="https://example.test/a" _blank noopener noreferrer>web${newTab}</a> ` +
      `<a href="${extensionUrl}" _blank noopener noreferrer>page${newTab}</a> script) bad</p>`
  );
});
