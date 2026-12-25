@echo off
setlocal
cd /d "%~dp0"
node.exe server.mjs --start
if errorlevel 1 goto finish
node.exe agent-guides.mjs
:finish
pause
