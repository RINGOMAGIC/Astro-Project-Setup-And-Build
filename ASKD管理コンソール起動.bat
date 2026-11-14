@echo off
chcp 65001 >nul
title ASKD Local Publisher (127.0.0.1:4330)
cd /d "%~dp0"

echo ============================================================
echo   ASKD AI Report - Local Publisher Console
echo   Starting server at http://127.0.0.1:4330 ...
echo   (Close this window to stop the server)
echo ============================================================
echo.

start "" "http://127.0.0.1:4330"
node scripts/studio.mjs
pause
