export const origin = 'https://sitevision.example.test';
export const nodeId = '19.abcdef1234567890';
export const siteId = '2.abcdef1234567890';

export const pageContext = {
  pageId: nodeId,
  siteId,
  userIdentityId: '4.abcdef1234567890',
  userLocale: 'en',
  csrfToken: 'mock-csrf-token',
};

const properties = {
  'jcr:uuid': nodeId,
  'jcr:primaryType': 'sv:page',
  displayName: 'Welcome to Example',
  name: 'Welcome',
  URI: '/welcome.html',
  published: true,
  lastPublished: 1765886400000,
  lastModified: 1765972800000,
  robotsIndex: true,
};

const children = [
  {
    id: '19.abcdef1234567891',
    type: 'sv:page',
    properties: { displayName: 'About us', robotsIndex: true },
  },
  {
    id: '19.abcdef1234567892',
    type: 'sv:article',
    properties: { displayName: 'Latest news', robotsIndex: true },
  },
  {
    id: '19.abcdef1234567893',
    type: 'sv:page',
    properties: { displayName: 'Internal information', robotsIndex: false },
  },
];

export function siteResponse(url, method) {
  if (method !== 'GET') throw new Error(`Unexpected Sitevision method: ${method} ${url}`);
  const parsed = new URL(url);
  if (parsed.pathname === '/edit') {
    return { contentType: 'text/html', body: '<form class="sv-login-form"></form>' };
  }
  const match = parsed.pathname.match(/^\/rest-api\/1\/[01]\/([^/]+)\/(properties|nodes|search)$/);
  if (!match) throw new Error(`No Sitevision fixture for ${url}`);
  const [, id, endpoint] = match;
  let data;
  if (endpoint === 'properties' && id === nodeId) {
    data = properties;
  } else if (endpoint === 'nodes' && id === `${siteId}_indexRepository`) {
    data = [{ id: '7.abcdef1234567890', name: 'Online', type: 'sv:nodeIndex' }];
  } else if (endpoint === 'nodes' && id === nodeId) {
    data = children;
  } else if (endpoint === 'nodes' && children.some((child) => child.id === id)) {
    data = [];
  } else if (endpoint === 'search' && id === '7.abcdef1234567890') {
    data = [
      { id: nodeId, title: 'Welcome to Example', URI: '/welcome.html', svtype: 'page' },
      { id: children[0].id, title: 'About us', URI: '/about.html', svtype: 'page' },
    ];
  } else {
    throw new Error(`No Sitevision fixture for ${url}`);
  }
  return { contentType: 'application/json', body: JSON.stringify(data) };
}
