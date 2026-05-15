@echo off
chcp 65001 >nul 2>&1
REM start-client.bat

set TUNNEL_SERVER=ws://47.116.178.15:9901/__tunnel__
set TUNNEL_TOKEN=my-secret-token-123
set LOCAL_PORT=3001

echo ========================================
echo  Tunnel Proxy Client
echo ========================================
echo  Target: http://localhost:%LOCAL_PORT%
echo  Server: %TUNNEL_SERVER%
echo ========================================
echo.

node client.js
pause
