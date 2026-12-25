@echo off
setlocal
cd /d "%~dp0"
node.exe server.mjs --stop
if errorlevel 1 pause

