/**
 * client.js — 运行在 Windows 电脑（无外网，有到 Ubuntu 的内网连通性）
 *
 * 连接到 Ubuntu 的隧道服务器，将所有请求转发到 localhost:3001
 *
 * 启动:
 *   TUNNEL_SERVER=ws://ubuntu-ip:8080/__tunnel__ TUNNEL_TOKEN=mysecret node client.js
 */

const http = require('http');
const net = require('net');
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

    if (msg.type === 'ws-open') {
      handleWsOpen(msg);
    }
    if (msg.type === 'ws-frame') {
      handleWsFrame(msg);
    }
    if (msg.type === 'ws-close') {
      handleWsClose(msg);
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

// ── WebSocket tunnel proxy ────────────────────────────
const wsConns = new Map();  // wsId → net.Socket

function handleWsOpen(msg) {
  const { id, path: wsPath, headers: rawHeaders, head } = msg;

  // 重建 HTTP 升级请求行和头部
  const headerLines = [];
  for (let i = 0; i < rawHeaders.length; i += 2) {
    headerLines.push(`${rawHeaders[i]}: ${rawHeaders[i + 1]}`);
  }
  const httpRequest = `GET ${wsPath} HTTP/1.1\r\n${headerLines.join('\r\n')}\r\n\r\n`;

  const sock = net.connect(LOCAL_PORT, '127.0.0.1', () => {
    sock.write(httpRequest);
    // 如果服务端附带了首帧数据，连同升级请求一并发送
    if (head) {
      sock.write(Buffer.from(head, 'base64'));
    }
  });

  let upgraded = false;

  sock.on('data', (chunk) => {
    if (!upgraded) {
      // 检查 HTTP/1.1 101 响应头
      const str = chunk.toString('utf8');
      const headerEnd = str.indexOf('\r\n\r\n');
      if (headerEnd !== -1) {
        upgraded = true;
        // 发送完整 HTTP 响应头
        const headerPart = chunk.slice(0, headerEnd + 4);
        if (ws.readyState === WebSocket.OPEN) {
          ws.send(JSON.stringify({
            type: 'ws-response',
            id,
            data: headerPart.toString('base64'),
            binary: false,
          }));
        }
        // 发送剩余帧数据
        const rest = chunk.slice(headerEnd + 4);
        if (rest.length > 0 && ws.readyState === WebSocket.OPEN) {
          ws.send(JSON.stringify({
            type: 'ws-response',
            id,
            data: rest.toString('base64'),
            binary: true,
          }));
        }
      }
    } else {
      // 已升级，转发帧数据
      if (ws.readyState === WebSocket.OPEN) {
        ws.send(JSON.stringify({
          type: 'ws-response',
          id,
          data: chunk.toString('base64'),
          binary: true,
        }));
      }
    }
  });

  sock.on('close', () => {
    wsConns.delete(id);
    if (ws.readyState === WebSocket.OPEN) {
      ws.send(JSON.stringify({ type: 'ws-close', id }));
    }
  });

  sock.on('error', (err) => {
    console.error(`[ws-proxy] local ws error (${id}):`, err.message);
    wsConns.delete(id);
    if (ws.readyState === WebSocket.OPEN) {
      ws.send(JSON.stringify({ type: 'ws-close', id }));
    }
  });

  wsConns.set(id, sock);
}

function handleWsFrame(msg) {
  const sock = wsConns.get(msg.id);
  if (!sock || sock.destroyed) return;
  const buf = Buffer.from(msg.data, 'base64');
  sock.write(buf);
}

function handleWsClose(msg) {
  const sock = wsConns.get(msg.id);
  if (sock && !sock.destroyed) sock.destroy();
  wsConns.delete(msg.id);
}

// ── Start ───────────────────────────────────────────────
console.log(`[client] local target: http://localhost:${LOCAL_PORT}`);
connect();
