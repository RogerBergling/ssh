/**
 * Connection-flow diagram: inline SVG for the app and a .drawio export.
 * All labels are escaped; labels come from user input.
 */

import { buildJumpSpec, formatHostPort, normalizeConnection } from './builder.js';
import { sanitizeSingleLine } from './tokenizer.js';

let diagramSequence = 0;

function xmlEscape(value) {
  return String(value ?? '').replace(/[&<>"']/g, (character) => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&apos;',
  }[character]));
}

function truncate(value, max = 34) {
  const text = sanitizeSingleLine(value);
  return text.length > max ? `${text.slice(0, max - 1)}…` : text;
}

function effectiveState(stateInput) {
  return normalizeConnection(stateInput);
}

export function connectionDiagramModel(stateInput) {
  const state = effectiveState(stateInput);
  const nodes = [];
  const edges = [];
  const width = 980;
  const mainY = 70;
  const nodeHeight = 76;
  const clientX = 30;
  const clientWidth = 160;
  const routeGap = 190;
  const routeWidth = 160;
  const serverWidth = 190;
  const routeNodes = [];

  if (state.mode === 'tls') {
    routeNodes.push({
      id: 'tls',
      title: 'TLS gateway',
      sub: formatHostPort(state.tls.gatewayHost || '(gateway)', state.tls.gatewayPort),
      tag: 'sslh / socat / HAProxy',
      kind: 'gateway',
    });
  } else if (state.mode === 'jump') {
    routeNodes.push({
      id: 'jump',
      title: 'Jump host',
      sub: buildJumpSpec(state.jump) || '(jump)',
      tag: state.jump.identity ? 'nested ssh with key' : 'ProxyJump bastion',
      kind: 'jump',
    });
  } else if (state.mode === 'custom') {
    routeNodes.push({
      id: 'custom',
      title: 'Custom transport',
      sub: truncate(state.proxyCommand || '(ProxyCommand)', 36),
      tag: 'local command',
      kind: 'gateway',
    });
  }

  const serverX = 300 + routeNodes.length * routeGap;

  nodes.push({
    id: 'client',
    x: clientX, y: mainY, w: clientWidth, h: nodeHeight,
    title: 'You / laptop', sub: 'ssh client', tag: 'openssh', kind: 'client',
  });
  routeNodes.forEach((node, index) => {
    nodes.push({ ...node, x: 300 + index * routeGap, y: mainY, w: routeWidth, h: nodeHeight });
  });
  nodes.push({
    id: 'server',
    x: serverX, y: mainY, w: serverWidth, h: nodeHeight,
    title: 'SSH server',
    sub: truncate(`${state.destination.user ? `${state.destination.user}@` : ''}${state.destination.host || '(destination)'}${state.destination.port && state.destination.port !== '22' ? `:${state.destination.port}` : ''}`, 38),
    tag: 'sshd', kind: 'server',
  });

  let previous = 'client';
  let previousX = clientX + clientWidth;
  routeNodes.forEach((node) => {
    edges.push({
      id: `edge-${previous}-${node.id}`,
      from: previous,
      to: node.id,
      label: node.id === 'tls' ? 'TCP/TLS' : node.id === 'jump' ? 'SSH jump' : 'transport',
      dashed: false,
    });
    previous = node.id;
    previousX = node.x + node.w;
  });
  edges.push({
    id: `edge-${previous}-server`,
    from: previous,
    to: 'server',
    label: state.mode === 'tls' ? 'SSH inside TLS' : previous === 'client' ? 'SSH TCP 22' : 'SSH',
    dashed: false,
  });
  void previousX;

  const rows = state.forwards || [];
  const rowStart = 190;
  const rowGap = 104;
  rows.forEach((forward, index) => {
    const y = rowStart + index * rowGap;
    if (forward.type === 'remote') {
      nodes.push({
        id: `remote-listener-${index}`,
        x: serverX, y, w: serverWidth, h: 70,
        title: 'Remote listener', sub: `${forward.bind || 'default'}:${forward.port || '?'}`,
        tag: 'opened on server', kind: 'remote',
      });
      nodes.push({
        id: `local-service-${index}`,
        x: clientX, y, w: clientWidth, h: 70,
        title: 'Local service', sub: `${forward.targetHost || '?'}:${forward.targetPort || '?'}`,
        tag: 'on your machine', kind: 'target',
      });
      edges.push({
        id: `edge-remote-${index}`,
        from: `remote-listener-${index}`,
        to: `local-service-${index}`,
        label: `-R ${forward.bind || ''}:${forward.port} → ${forward.targetHost}:${forward.targetPort}`,
        dashed: true,
      });
    } else if (forward.type === 'dynamic') {
      nodes.push({
        id: `socks-${index}`,
        x: clientX, y, w: clientWidth + 20, h: 70,
        title: 'SOCKS5 listener', sub: `${forward.bind || 'default'}:${forward.port || '?'}`,
        tag: 'local proxy', kind: 'target',
      });
      nodes.push({
        id: `socks-exit-${index}`,
        x: serverX, y, w: serverWidth, h: 70,
        title: 'Any TCP target', sub: 'resolved from the server',
        tag: 'dynamic exit', kind: 'target',
      });
      edges.push({
        id: `edge-dynamic-${index}`,
        from: `socks-${index}`,
        to: `socks-exit-${index}`,
        label: `-D ${forward.port} through SSH`,
        dashed: true,
      });
    } else {
      nodes.push({
        id: `local-listener-${index}`,
        x: clientX, y, w: clientWidth, h: 70,
        title: 'Local listener', sub: `${forward.bind || 'default'}:${forward.port || '?'}`,
        tag: 'on your machine', kind: 'target',
      });
      nodes.push({
        id: `target-${index}`,
        x: serverX, y, w: serverWidth, h: 70,
        title: 'Target via server', sub: `${forward.targetHost || '?'}:${forward.targetPort || '?'}`,
        tag: 'server-side network', kind: 'target',
      });
      edges.push({
        id: `edge-local-${index}`,
        from: `local-listener-${index}`,
        to: `target-${index}`,
        label: `-L ${forward.bind || ''}:${forward.port} → ${forward.targetHost}:${forward.targetPort}`,
        dashed: true,
      });
    }
  });

  const height = Math.max(250, rowStart + Math.max(rows.length, 1) * rowGap + 35);
  return {
    width,
    height,
    nodes,
    edges,
    caption: rows.length === 0
      ? 'Solid lines show the SSH transport. Add a forward to see the tunnel path.'
      : 'Solid lines show the SSH transport. Dashed lines show forwarding paths that travel inside it.',
  };
}

function nodeById(model) {
  return new Map(model.nodes.map((node) => [node.id, node]));
}

export function renderConnectionDiagram(stateInput) {
  const model = connectionDiagramModel(stateInput);
  const sequence = ++diagramSequence;
  const markerId = `ssh-arrow-${sequence}`;
  const nodeMap = nodeById(model);
  const titleId = `ssh-diagram-title-${sequence}`;

  const edges = model.edges.map((edge) => {
    const from = nodeMap.get(edge.from);
    const to = nodeMap.get(edge.to);
    if (!from || !to) return '';
    const x1 = from.x + from.w;
    const y1 = from.y + from.h / 2;
    const x2 = to.x;
    const y2 = to.y + to.h / 2;
    const reverse = x2 < x1;
    const startX = reverse ? from.x : x1;
    const endX = reverse ? to.x + to.w : x2;
    const midX = (startX + endX) / 2;
    const labelX = midX;
    const labelY = y1 - 8;
    return `<g class="diagram-edge-group">
      <path class="diagram-edge ${edge.dashed ? 'dashed' : ''}" d="M ${startX} ${y1} C ${midX} ${y1}, ${midX} ${y2}, ${endX} ${y2}" marker-end="url(#${markerId})"/>
      <text class="diagram-edge-label" x="${labelX}" y="${labelY}" text-anchor="middle">${xmlEscape(edge.label)}</text>
    </g>`;
  }).join('');

  const nodes = model.nodes.map((node) => `<g class="diagram-node ${node.kind}">
      <rect x="${node.x}" y="${node.y}" width="${node.w}" height="${node.h}" rx="11"/>
      <text class="diagram-node-title" x="${node.x + 12}" y="${node.y + 26}">${xmlEscape(truncate(node.title, 24))}</text>
      <text class="diagram-node-sub" x="${node.x + 12}" y="${node.y + 46}">${xmlEscape(truncate(node.sub, 28))}</text>
      <text class="diagram-node-tag" x="${node.x + 12}" y="${node.y + 62}">${xmlEscape(truncate(node.tag, 30))}</text>
    </g>`).join('');

  return `<figure class="connection-diagram">
    <div class="diagram-scroll">
      <svg viewBox="0 0 ${model.width} ${model.height}" role="img" aria-labelledby="${titleId}" preserveAspectRatio="xMidYMid meet">
        <title id="${titleId}">SSH connection flow: client, ${xmlEscape(connectionDiagramModel(stateInput).edges.map((edge) => edge.label).join(', '))}, server and forwarding paths.</title>
        <defs>
          <marker id="${markerId}" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse">
            <path d="M 0 0 L 10 5 L 0 10 z" class="diagram-arrowhead"/>
          </marker>
        </defs>
        ${edges}
        ${nodes}
      </svg>
    </div>
    <figcaption>${xmlEscape(model.caption)}</figcaption>
  </figure>`;
}

/** Export the same model as an editable diagrams.net file. */
export function buildDrawioXml(stateInput, { name = 'SSH connection' } = {}) {
  const model = connectionDiagramModel(stateInput);
  const cells = [];
  cells.push('<mxCell id="0"/>');
  cells.push('<mxCell id="1" parent="0"/>');
  for (const node of model.nodes) {
    const style = [
      'rounded=1',
      'whiteSpace=wrap',
      'html=0',
      'fillColor=#0d1526',
      'strokeColor=#38bdf8',
      'fontColor=#e7eefb',
      'fontSize=12',
    ].join(';');
    const value = [node.title, node.sub, node.tag].filter(Boolean).join('\n');
    cells.push(`<mxCell id="${xmlEscape(node.id)}" value="${xmlEscape(value)}" style="${style};" vertex="1" parent="1"><mxGeometry x="${node.x}" y="${node.y}" width="${node.w}" height="${node.h}" as="geometry"/></mxCell>`);
  }
  for (const edge of model.edges) {
    const style = [
      'edgeStyle=orthogonalEdgeStyle',
      'rounded=0',
      'html=0',
      'strokeColor=#94a3b8',
      'fontColor=#c2cee2',
      edge.dashed ? 'dashed=1' : '',
    ].filter(Boolean).join(';');
    cells.push(`<mxCell id="${xmlEscape(edge.id)}" value="${xmlEscape(edge.label)}" style="${style};" edge="1" parent="1" source="${xmlEscape(edge.from)}" target="${xmlEscape(edge.to)}"><mxGeometry relative="1" as="geometry"/></mxCell>`);
  }
  return `<?xml version="1.0" encoding="UTF-8"?>
<mxfile host="app.diagrams.net" type="device">
  <diagram id="ssh-connection" name="${xmlEscape(name)}">
    <mxGraphModel dx="1200" dy="800" grid="1" gridSize="10" guides="1" tooltips="1" connect="1" arrows="1" fold="1" page="1" pageScale="1" pageWidth="${model.width}" pageHeight="${model.height}" math="0" shadow="0">
      <root>
        ${cells.join('\n        ')}
      </root>
    </mxGraphModel>
  </diagram>
</mxfile>
`;
}

export function diagramFilename(stateInput) {
  const state = effectiveState(stateInput);
  const host = sanitizeSingleLine(state.alias || state.destination.host || 'connection')
    .replace(/[^A-Za-z0-9._-]+/g, '-')
    .replace(/^-+|-+$/g, '') || 'connection';
  return `ssh-${host}-diagram.drawio`;
}
