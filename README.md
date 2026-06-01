# Tunnel Proxy / 隧道代理

A lightweight WebSocket reverse tunnel proxy that exposes your local development server to the public internet through a relay server.

一个轻量级的 WebSocket 反向隧道代理，通过中继服务器将本地开发服务器暴露到公网。

---

## How It Works / 工作原理

```
Public Users ──► Ubuntu Server (public IP:9901) ──► WebSocket Tunnel ──► Your Machine (localhost:3001)
公网用户   ──► Ubuntu 服务器 (公网 IP:9901)  ──► WebSocket 隧道   ──► 你的电脑 (localhost:3001)
```

1. **Server** (`server.js`) runs on a public-facing machine (e.g. Ubuntu cloud server), listening on a specified port.
2. **Client** (`client.js`) runs on your local machine, connects to the server via WebSocket tunnel.
3. All incoming HTTP/WebSocket requests to the server are forwarded through the tunnel to your local service.

1. **服务端** (`server.js`) 运行在有公网 IP 的服务器上（如 Ubuntu 云服务器），监听指定端口。
2. **客户端** (`client.js`) 运行在你的本地电脑上，通过 WebSocket 隧道连接到服务端。
3. 所有到达服务端的 HTTP/WebSocket 请求都会通过隧道转发到你的本地服务。

---

## Features / 特性

- ✅ Zero-config HTTP reverse proxy / 零配置 HTTP 反向代理
- ✅ WebSocket proxy support (Vite HMR compatible) / 支持 WebSocket 代理（兼容 Vite HMR）
- ✅ Token-based authentication / 基于 Token 的认证
- ✅ Auto-reconnect on disconnect / 断线自动重连
- ✅ Heartbeat keep-alive (ping/pong) / 心跳保活 (ping/pong)
- ✅ Health check endpoint (`/__health__`) / 健康检查端点
- ✅ Single dependency (`ws`) / 仅一个依赖
- ✅ No Nginx required / 无需 Nginx

---

## Quick Start / 快速开始

### Prerequisites / 前置要求

- [Node.js](https://nodejs.org/) >= 14
- A public server (e.g. Ubuntu cloud VPS) / 一台公网服务器（如 Ubuntu 云 VPS）

### 1. Install / 安装

```bash
git clone https://github.com/YOUR_USERNAME/tunnel-proxy.git
cd tunnel-proxy
npm install
```

### 2. Start Server (on your public machine) / 启动服务端（在公网服务器上）

**Linux / macOS:**

```bash
export TUNNEL_PORT=9901
export TUNNEL_TOKEN="your-secret-token-here"
node server.js
```

Or use the script / 或使用脚本：

```bash
# Edit start-server.sh to set your token
# 编辑 start-server.sh 设置你的 token
bash start-server.sh
```

**Windows (via WSL or SSH):**

```bash
TUNNEL_PORT=9901 TUNNEL_TOKEN="your-secret-token-here" node server.js
```

### 3. Start Client (on your local machine) / 启动客户端（在本地电脑上）

**Windows:**

```bat
:: Edit start-client.bat to set your server IP and token
:: 编辑 start-client.bat 设置服务器 IP 和 token
start-client.bat
```

**Linux / macOS:**

```bash
export TUNNEL_SERVER="ws://your-server-ip:9901/__tunnel__"
export TUNNEL_TOKEN="your-secret-token-here"
export LOCAL_PORT=3001
node client.js
```

### 4. Access / 访问

Open `http://your-server-ip:9901` in your browser — you'll see your local app!

在浏览器中打开 `http://你的服务器IP:9901` — 你将看到本地应用！

---

## Configuration / 配置

### Server / 服务端

| Variable / 变量 | Default / 默认值 | Description / 说明 |
|---|---|---|
| `TUNNEL_PORT` | `9901` | Listening port / 监听端口 |
| `TUNNEL_TOKEN` | `change-me` | Authentication token / 认证 Token |
| `TARGET_ORIGIN` | `http://localhost:3001` | Target origin for host header rewrite / 目标源，用于 Host 头重写 |

### Client / 客户端

| Variable / 变量 | Default / 默认值 | Description / 说明 |
|---|---|---|
| `TUNNEL_SERVER` | — | Server WebSocket URL / 服务端 WebSocket 地址 |
| `TUNNEL_TOKEN` | `change-me` | Must match server token / 必须与服务端一致 |
| `LOCAL_PORT` | `3001` | Local service port / 本地服务端口 |

---

## Health Check / 健康检查

```bash
curl http://your-server-ip:9901/__health__
```

Response / 响应：

```json
{ "ok": true, "connected": true }
```

---

## Use Cases / 使用场景

- Expose local dev server to the internet for testing / 将本地开发服务器暴露到公网进行测试
- Webhook development and debugging / Webhook 开发与调试
- Share localhost with teammates / 与团队成员共享本地服务
- Mobile device testing against local backend / 移动端联调本地后端

---

## License / 许可证

MIT
