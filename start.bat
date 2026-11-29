@echo off
chcp 65001 >nul
cd /d "%~dp0"
echo 正在启动 IP Detect 本地服务 (http://127.0.0.1:3876)...
start "" "http://127.0.0.1:3876"
npm start
pause
