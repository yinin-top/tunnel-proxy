#!/bin/bash
# ──────────────────────────────────────────────────────────
# start-server.sh — 在 Ubuntu 服务器上运行
# ──────────────────────────────────────────────────────────
# 修改下面的配置:
export TUNNEL_PORT=9901
export TUNNEL_TOKEN="your-secret-token-here"

echo "启动隧道服务器..."
echo "外部访问地址: http://<ubuntu-ip>:${TUNNEL_PORT}"
echo ""

node server.js
