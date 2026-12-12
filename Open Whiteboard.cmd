@echo off
setlocal
cd /d "%~dp0"
set "NODE=node"
if exist "runtime\node.exe" set "NODE=runtime\node.exe"
if /I "%~1"=="--check" (
  "%NODE%" board.mjs --daily
  exit /b
)
start "Whiteboard" /min "%NODE%" board.mjs --open
