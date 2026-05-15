/**
 * client.js — 运行在 Windows 电脑（无外网，有到 Ubuntu 的内网连通性）
 *
 * 连接到 Ubuntu 的隧道服务器，将所有请求转发到 localhost:3001
 *
 * 启动:
 *   TUNNEL_SERVER=ws://ubuntu-ip:8080/__tunnel__ TUNNEL_TOKEN=mysecret node client.js
 */

const http = require('http');
const WebSocket = require('ws');

const SERVER = process.env.TUNNEL_SERVER || 'ws://your-ubuntu-ip:8080/__tunnel__';
const TOKEN = process.env.TUNNEL_TOKEN || 'change-me';
const LOCAL_PORT = parseInt(process.env.LOCAL_PORT || '3001', 10);
const RECONNECT_MS = 3000;
const HEARTBEAT_MS = 25_000;

let ws;
let connected = false;
let hbTimer = null;

function connect() {
  const url = `${SERVER}?token=${encodeURIComponent(TOKEN)}`;
  console.log('[client] connecting to', SERVER, '…');
  ws = new WebSocket(url);

  ws.on('open', () => {
    connected = true;
    console.log('[client] tunnel established');
    startHeartbeat();
  });

  ws.on('message', async (raw) => {
    let msg;
    try { msg = JSON.parse(raw); } catch { return; }

    if (msg.type === 'request') {
      await handleRequest(msg);
    }
  });

  ws.on('pong', () => {
    // heartbeat ok
  });

  ws.on('close', (code, reason) => {
    connected = false;
    clearInterval(hbTimer);
    console.log(`[client] disconnected (code=${code}), reconnecting in ${RECONNECT_MS}ms…`);
    setTimeout(connect, RECONNECT_MS);
  });

  ws.on('error', (err) => {
    console.error('[client] error:', err.message);
  });
}

function startHeartbeat() {
  clearInterval(hbTimer);
  hbTimer = setInterval(() => {
    if (ws.readyState === WebSocket.OPEN) {
      ws.ping();
    }
  }, HEARTBEAT_MS);
}

async function handleRequest(msg) {
  const { id, method, path, headers, body } = msg;
  const startTime = Date.now();

  try {
    const resBody = body ? Buffer.from(body, 'base64') : undefined;

    const options = {
      hostname: '127.0.0.1',
      port: LOCAL_PORT,
      path,
      method,
      headers: {
        ...headers,
        host: `localhost:${LOCAL_PORT}`,
      },
      timeout: 25_000,
    };

    const result = await proxyRequest(options, resBody);
    const elapsed = Date.now() - startTime;

    // 如果body是二进制(图片、字体等)，用base64；文本直接传
    const respBody = result.body
      ? result.body.toString('base64')
      : undefined;

    const resp = {
      type: 'response',
      id,
      status: result.statusCode,
      headers: result.headers,
      body: respBody,
    };

    if (ws.readyState === WebSocket.OPEN) {
      ws.send(JSON.stringify(resp));
    }

    console.log(`[proxy] ${method} ${path} → ${result.statusCode} (${elapsed}ms)`);
  } catch (err) {
    console.error(`[proxy] ${method} ${path} ERROR:`, err.message);
    const resp = {
      type: 'response',
      id,
      status: 502,
      headers: { 'content-type': 'text/plain' },
      body: Buffer.from(`proxy error: ${err.message}`).toString('base64'),
    };
    if (ws.readyState === WebSocket.OPEN) {
      ws.send(JSON.stringify(resp));
    }
  }
}

function proxyRequest(options, body) {
  return new Promise((resolve, reject) => {
    const req = http.request(options, (res) => {
      const chunks = [];
      res.on('data', (c) => chunks.push(c));
      res.on('end', () => {
        resolve({
          statusCode: res.statusCode,
          headers: res.headers,
          body: Buffer.concat(chunks),
        });
      });
    });
    req.on('error', reject);
    req.on('timeout', () => {
      req.destroy();
      reject(new Error('upstream timeout'));
    });
    if (body) req.write(body);
    req.end();
  });
}

// ── Start ───────────────────────────────────────────────
console.log(`[client] local target: http://localhost:${LOCAL_PORT}`);
connect();
