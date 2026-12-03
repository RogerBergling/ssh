import test from 'node:test';
import assert from 'node:assert/strict';

import { defaultConnection, normalizeConnection } from '../public/assets/js/ssh/builder.js';
import { buildDrawioXml, connectionDiagramModel, renderConnectionDiagram } from '../public/assets/js/ssh/diagram.js';

function state(overrides = {}) {
  return normalizeConnection({
    ...defaultConnection(),
    destination: { host: 'app.example.internal', port: '22', user: 'deploy', identity: '' },
    forwards: [
      { id: 'a', type: 'local', bind: '127.0.0.1', port: '3389', targetHost: '192.0.2.20', targetPort: '3389' },
      { id: 'b', type: 'remote', bind: '127.0.0.1', port: '9000', targetHost: 'localhost', targetPort: '9000' },
      { id: 'c', type: 'dynamic', bind: '127.0.0.1', port: '1080', targetHost: '', targetPort: '' },
    ],
    ...overrides,
  });
}

test('diagram model has transport and forwarding nodes', () => {
  const model = connectionDiagramModel(state());
  assert.ok(model.nodes.some((node) => node.id === 'client'));
  assert.ok(model.nodes.some((node) => node.id === 'server'));
  assert.ok(model.edges.some((edge) => edge.dashed));
  assert.equal(model.edges.filter((edge) => edge.dashed).length, 3);
});

test('SVG escapes hostile labels and never emits raw markup', () => {
  const hostile = normalizeConnection({
    ...defaultConnection(),
    destination: { host: '<script>alert(1)</script>', port: '22', user: '"><img src=x>', identity: '' },
    forwards: [{ id: 'x', type: 'local', bind: '127.0.0.1', port: '8080', targetHost: '<svg onload=alert(1)>', targetPort: '80' }],
  });
  const svg = renderConnectionDiagram(hostile);
  assert.equal(svg.includes('<script>alert(1)</script>'), false);
  assert.equal(svg.includes('<img src=x>'), false);
  assert.equal(svg.includes('<svg onload=alert(1)>'), false);
  assert.ok(svg.includes('&lt;script&gt;'));
  assert.match(svg, /^<figure class="connection-diagram">/);
});

test('draw.io export is well-formed enough for diagrams.net and escapes labels', () => {
  const xml = buildDrawioXml(state(), { name: 'SSH "review" <test>' });
  assert.match(xml, /^<\?xml version="1.0" encoding="UTF-8"\?>/);
  assert.match(xml, /<mxfile host="app\.diagrams\.net"/);
  assert.match(xml, /name="SSH &quot;review&quot; &lt;test&gt;"/);
  assert.match(xml, /edge="1"/);
  assert.equal(xml.includes('</mxfile>'), true);
});

test('TLS and jump routes add labelled gateway nodes', () => {
  const tls = connectionDiagramModel(state({
    mode: 'tls',
    tls: { gatewayHost: 'ssh.edge.example.com', gatewayPort: '443', serverName: 'ssh.edge.example.com', verify: true },
  }));
  assert.ok(tls.nodes.some((node) => node.id === 'tls'));
  assert.ok(tls.edges.some((edge) => edge.label === 'SSH inside TLS'));

  const jump = connectionDiagramModel(state({
    mode: 'jump',
    jump: { host: 'jump.example.com', port: '22', user: 'roger', identity: '' },
  }));
  assert.ok(jump.nodes.some((node) => node.id === 'jump'));
  assert.ok(jump.edges.some((edge) => edge.label === 'SSH jump'));
});
