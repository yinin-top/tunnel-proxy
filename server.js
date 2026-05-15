/**
 * server.js — 运行在 Ubuntu 服务器（有外网）
 *
 * 外部用户 → Ubuntu:8080 → WebSocket隧道 → Windows客户端 → localhost:3001
 *
 * 启动:
 *   TUNNEL_PORT=8080 TUNNEL_TOKEN=mysecret node server.js
 */

const http = require('http');
const { URL } = require('url');
const { WebSocketServer, WebSocket } = require('ws');

const PORT = parseInt(process.env.TUNNEL_PORT || '9901', 10);
const TOKEN = process.env.TUNNEL_TOKEN || 'change-me';
const WS_PATH = '/__tunnel__';
const TARGET = process.env.TARGET_ORIGIN || 'http://localhost:3001';

const pending = new Map();
const wsPending = new Map();   // wsId → { socket, alive }
let seq = 0;
let wsSeq = 0;
let client = null;

// ── WebSocket tunnel ────────────────────────────────────
const wss = new WebSocketServer({ noServer: true });

const HEARTBEAT_MS = 30_000;

function handleClient(ws, req) {
  const url = new URL(req.url, `http://${req.headers.host}`);
  if (url.searchParams.get('token') !== TOKEN) {
    ws.close(4001, 'bad token');
    return;
  }
  if (client?.readyState === WebSocket.OPEN) client.close(4002, 'replaced');
  client = ws;
  console.log('[server] tunnel connected from', req.socket.remoteAddress);

  let alive = true;
  const hb = setInterval(() => {
    if (!alive) {
      console.log('[server] heartbeat timeout, closing tunnel');
      ws.terminate();
      return;
    }
    alive = false;
    ws.ping();
  }, HEARTBEAT_MS);

  ws.on('pong', () => { alive = true; });

  ws.on('message', (raw) => {
    alive = true;
    let msg;
    try { msg = JSON.parse(raw); } catch { return; }

    if (msg.type === 'response') {
      const entry = pending.get(msg.id);
      if (!entry) return;
      clearTimeout(entry.timer);
      pending.delete(msg.id);
      entry.callback(msg);
    }

    if (msg.type === 'ws-response') {
      const entry = wsPending.get(msg.id);
      if (!entry || entry.socket.destroyed) return;
      if (msg.data) {
        const buf = Buffer.from(msg.data, 'base64');
        entry.socket.write(msg.binary ? buf : buf.toString('utf8'));
      }
    }

    if (msg.type === 'ws-close') {
      const entry = wsPending.get(msg.id);
      if (entry && !entry.socket.destroyed) entry.socket.destroy();
      wsPending.delete(msg.id);
    }
  });

  ws.on('close', () => {
    clearInterval(hb);
    console.log('[server] tunnel disconnected');
    if (client === ws) client = null;
    for (const [id, { timer, callback }] of pending) {
      clearTimeout(timer);
      callback({ status: 502, headers: { 'content-type': 'text/plain' }, body: null });
    }
    pending.clear();
  });
}

wss.on('connection', handleClient);

// ── HTTP proxy ──────────────────────────────────────────
const server = http.createServer((req, res) => {
  if (req.url === '/__health__') {
    res.writeHead(200, { 'Content-Type': 'application/json' });
    return res.end(JSON.stringify({ ok: true, connected: !!client }));
  }

  if (!client || client.readyState !== WebSocket.OPEN) {
    res.writeHead(502, { 'Content-Type': 'text/html; charset=utf-8' });
    return res.end(`<!DOCTYPE html><html><head><meta charset="utf-8"></head>
      <body style="font-family:sans-serif;display:flex;justify-content:center;align-items:center;height:100vh;margin:0;background:#f5f5f5">
        <div style="text-align:center"><h2>隧道未连接</h2><p>Windows 客户端尚未连接，3秒后重试…</p></div>
        <script>setTimeout(()=>location.reload(),3000)</script>
      </body></html>`);
  }

  const id = String(++seq);
  const chunks = [];
  req.on('data', (c) => chunks.push(c));
  req.on('end', () => {
    const headers = { ...req.headers };
    headers['host'] = new URL(TARGET).host;
    headers['x-forwarded-for'] = req.socket.remoteAddress;

    const payload = {
      type: 'request', id,
      method: req.method,
      path: req.url,
      headers,
      body: chunks.length ? Buffer.concat(chunks).toString('base64') : undefined,
    };

    const timer = setTimeout(() => {
      pending.delete(id);
      if (!res.writableEnded) {
        res.writeHead(504);
        res.end('tunnel timeout');
      }
    }, 30_000);

    pending.set(id, {
      timer,
      callback: (msg) => {
        if (res.writableEnded) return;
        const body = msg.body ? Buffer.from(msg.body, 'base64') : null;
        const hdrs = { ...(msg.headers || {}) };
        if (body) hdrs['content-length'] = String(body.length);
        res.writeHead(msg.status || 502, hdrs);
        res.end(body);
      },
    });

    client.send(JSON.stringify(payload));
  });
});

server.on('upgrade', (req, socket, head) => {
  const url = new URL(req.url, `http://${req.headers.host}`);
  if (url.pathname === WS_PATH) {
    wss.handleUpgrade(req, socket, head, (ws) => wss.emit('connection', ws, req));
    return;
  }

  // 通过隧道代理 WebSocket 升级
  if (!client || client.readyState !== WebSocket.OPEN) {
    socket.destroy();
    return;
  }

  const wsId = String(++wsSeq);
  wsPending.set(wsId, { socket });

  // 发送原始 HTTP 升级请求到客户端（附带 head 中的首帧数据）
  const rawHeaders = req.rawHeaders;
  const payload = {
    type: 'ws-open',
    id: wsId,
    path: req.url,
    headers: rawHeaders,
  };
  if (head && head.length > 0) {
    payload.head = head.toString('base64');
  }
  client.send(JSON.stringify(payload));

  // 转发后续数据帧到隧道
  socket.on('data', (chunk) => {
    if (client?.readyState === WebSocket.OPEN) {
      client.send(JSON.stringify({
        type: 'ws-frame',
        id: wsId,
        data: chunk.toString('base64'),
      }));
    }
  });

  socket.on('close', () => {
    if (client?.readyState === WebSocket.OPEN) {
      client.send(JSON.stringify({ type: 'ws-close', id: wsId }));
    }
    wsPending.delete(wsId);
  });

  socket.on('error', () => {
    wsPending.delete(wsId);
  });
});

server.listen(PORT, '0.0.0.0', () => {
  console.log(`[server] listening on 0.0.0.0:${PORT}`);
  console.log(`[server] tunnel ws: ws://<host>:${PORT}${WS_PATH}?token=***`);
  console.log(`[server] target: ${TARGET}`);
});
