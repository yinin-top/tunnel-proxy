@echo off
chcp 65001 >nul 2>&1
REM ──────────────────────────────────────────────────────────
REM start-client.bat — 在 Windows 上运行
REM ──────────────────────────────────────────────────────────
REM 修改下面的配置:

set TUNNEL_SERVER=ws://47.116.178.15:9901/__tunnel__
set TUNNEL_TOKEN=my-secret-token-123
set LOCAL_PORT=3001

echo ========================================
echo  Tunnel Proxy Client
echo ========================================
echo  目标: http://localhost:%LOCAL_PORT%
echo  服务器: %TUNNEL_SERVER%
echo ========================================
echo.

node client.js
pause
